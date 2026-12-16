// Idempotent ledger writes. Re-ingesting a source with unchanged content writes nothing;
// changed fragments are updated in place (same id); fragments that disappeared are removed,
// except incident guardrails, which are only ever retired by a newer one (see retireGuardrail).

import { sha } from '../ingest/candidate';
import { tokenize } from '../shared/text';
import type { Candidate, Precedent } from '../shared/types';
import type { LedgerStore } from './store';

export type IngestResult = { created: number; updated: number; unchanged: number; removed: number; superseded: number; redated: number; retained: number };

/** Deterministic id from the fragment key, so concurrent ingests of the same source converge. */
export const precedentId = (sourceFragmentId: string) => 'p_' + sha(sourceFragmentId, 20);

export async function upsertSource(store: LedgerStore, sourceKey: string, candidates: Candidate[], now = new Date().toISOString()): Promise<IngestResult> {
  const res: IngestResult = { created: 0, updated: 0, unchanged: 0, removed: 0, superseded: 0, redated: 0, retained: 0 };
  const existing = new Map((await store.listBySource(sourceKey)).map((p) => [p.source.id, p]));
  const written: Precedent[] = [];
  const keep = new Set<string>();

  for (const c of candidates) {
    if (!c.source.id.startsWith(`${sourceKey}#`)) throw new Error(`candidate ${c.source.id} is not from ${sourceKey}`);
    if (keep.has(c.source.id)) continue; // same sentence twice in one source: one precedent
    keep.add(c.source.id);
    const prev = existing.get(c.source.id);
    if (prev && prev.source.contentHash === c.source.contentHash) {
      res.unchanged++;
      written.push(prev);
      continue;
    }
    const p: Precedent = {
      ...c,
      id: prev?.id ?? precedentId(c.source.id),
      // The document can declare a status; otherwise keep what the ledger knows (e.g. superseded via an override).
      status: c.status ?? prev?.status ?? 'active',
      supersedes: prev?.supersedes,
      createdAt: prev?.createdAt ?? now,
      updatedAt: now,
    };
    await store.put(p);
    written.push(p);
    prev ? res.updated++ : res.created++;
  }

  for (const [fragId, p] of existing) {
    if (keep.has(fragId) || p.source.type === 'manual') continue;
    if (p.guardrail) {
      res.retained += await retireGuardrail(store, p, written, now);
      continue;
    }
    await store.delete(p.id);
    res.removed++;
  }

  res.superseded += await resolveSupersessions(store, written, now);
  res.redated += await resolveDocDates(store, written, now);
  return res;
}

/**
 * House rule: a guardrail is retired only by a newer decision, never deleted. When an incident lesson
 * disappears from its source (the postmortem was reworded, or the page was deleted), it stays in the
 * ledger. If the same source now carries a lesson for the same incident, that newer lesson supersedes
 * it; otherwise it stays active until someone records a decision that replaces it.
 * Returns 1 when the lesson was kept (superseded or not).
 */
export async function retireGuardrail(store: LedgerStore, gone: Precedent, written: Precedent[], now: string): Promise<number> {
  const newer = written.find((w) => w.guardrail?.incident === gone.guardrail!.incident && w.id !== gone.id);
  if (newer && gone.status === 'active') {
    await store.put({ ...gone, status: 'superseded', updatedAt: now });
    if (!newer.supersedes) {
      const fresh = (await store.get(newer.id)) ?? newer;
      await store.put({ ...fresh, supersedes: gone.id, updatedAt: now });
    }
  }
  return 1;
}

/**
 * A precedent dated from a timestamp takes the content date of its document instead: the PAY-1
 * incident issue was filed (or seeded, or migrated) long after the 2 Mar outage its postmortem's
 * "Date:" line records. Runs whenever either side is (re)ingested, so order doesn't matter.
 */
export async function resolveDocDates(store: LedgerStore, justWritten: Precedent[], now: string): Promise<number> {
  let changed = 0;
  for (const ref of new Set(justWritten.map((p) => p.docRef).filter((r): r is string => !!r))) {
    const docs = await store.listByDocRef(ref);
    const date = docs.filter((p) => !p.dateInferred).map((p) => p.decidedAt).sort()[0];
    if (!date) continue;
    for (const p of docs) {
      if (!p.dateInferred || p.decidedAt === date) continue;
      await store.put({ ...p, decidedAt: date, updatedAt: now });
      changed++;
    }
  }
  return changed;
}

const overlap = (a: string, b: string) => {
  const A = new Set(tokenize(a));
  const B = new Set(tokenize(b));
  const inter = [...A].filter((t) => B.has(t)).length;
  return inter / (new Set([...A, ...B]).size || 1);
};

const MIN_QUOTE_MATCH = 0.3;

/**
 * Links "Supersedes: ADR-011 (in part: '…')" to the specific older statement it replaces.
 * Runs in both directions: when the newer page is ingested, and when the older page is
 * (re)ingested after it, so ingestion order doesn't matter.
 */
export async function resolveSupersessions(store: LedgerStore, justWritten: Precedent[], now: string): Promise<number> {
  let changed = 0;
  const groups = new Map<string, Precedent[]>(); // key: newer source + referenced doc
  const add = (ps: Precedent[]) => {
    for (const p of ps) {
      if (!p.supersedesRef) continue;
      const k = `${p.source.id.split('#')[0]}|${p.supersedesRef.doc}`;
      const g = groups.get(k) ?? [];
      if (!g.some((x) => x.id === p.id)) g.push(p);
      groups.set(k, g);
    }
  };
  add(justWritten);
  for (const ref of new Set(justWritten.map((p) => p.docRef).filter((r): r is string => !!r))) {
    add(await store.listBySupersedesDoc(ref));
  }

  for (const newer of groups.values()) {
    const ref = newer[0].supersedesRef!;
    const newerSource = newer[0].source.id.split('#')[0];
    const olds = (await store.listByDocRef(ref.doc)).filter((o) => o.source.id.split('#')[0] !== newerSource);
    if (!olds.length) continue;

    let pairs: [Precedent, Precedent][] = [];
    if (ref.quote) {
      const target = olds.map((o) => [o, overlap(ref.quote!, o.statement)] as const).sort((a, b) => b[1] - a[1])[0];
      if (!target || target[1] < MIN_QUOTE_MATCH) continue; // never supersede on a weak guess
      const by = newer.map((n) => [n, overlap(n.statement, target[0].statement)] as const).sort((a, b) => b[1] - a[1])[0][0];
      pairs = [[by, target[0]]];
    } else {
      pairs = olds.map((o) => [newer[0], o]); // whole document superseded
    }

    for (const [n, o] of pairs) {
      const freshNew = (await store.get(n.id)) ?? n;
      const freshOld = (await store.get(o.id)) ?? o;
      if (freshOld.status === 'active') {
        await store.put({ ...freshOld, status: 'superseded', updatedAt: now });
        changed++;
      }
      if (!freshNew.supersedes) await store.put({ ...freshNew, supersedes: freshOld.id, updatedAt: now });
    }
  }
  return changed;
}
