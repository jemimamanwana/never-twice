// The backtest core: replays one project's history through the real Never Twice code. Nothing here
// reimplements the matcher. Fixed bugs go through the product's own Jira extractor and ledger write
// (extractJiraIssue → upsertSource), into the product's BM25 index, and each case is checked with
// the product's checkWorkItem, exactly as the issue panel would.
//
// No lookahead: events are replayed in time order. A case created at time t is checked against a
// ledger holding only the bugs fixed before t, and an index whose document frequencies are those of
// that ledger. "Now" for recency is the case's creation time.
//
// Imported by test/backtest.test.ts, which re-scores a frozen sample in CI.
import { Bm25Index, termsOf } from '../../src/engine/bm25';
import { checkWorkItem, type EngineDeps, type WorkItem } from '../../src/engine/engine';
import { DEFAULT_SETTINGS, type EngineSettings } from '../../src/engine/settings';
import { extractJiraIssue } from '../../src/ingest/jira';
import { upsertSource } from '../../src/ledger/ingest';
import { MemoryStore } from '../../src/ledger/store';
import { tokenize } from '../../src/shared/text';
import type { AlertType, Precedent } from '../../src/shared/types';
import { KEY_RE, rng } from './lib';

/** A fixed bug as a guardrail source. */
export type GuardrailSource = { key: string; fixedAt: number; created: number; summary: string; labels: string[]; components: string[] };

/** An issue to check: a repeat (with the fixed bugs it repeats) or a negative (originals empty). */
export type Case = {
  key: string; created: number; summary: string; description: string; labels: string[]; components: string[];
  originals: string[]; kinds?: string[]; mentionsOriginal?: boolean;
};

export type Ranked = { key: string; type: AlertType; score: number };

export type CaseResult = {
  key: string;
  positive: boolean;
  originals: string[];
  kinds?: string[];
  mentionsOriginal?: boolean;
  /** Guardrails in the ledger when this case was created. */
  pool: number;
  /** The engine's full candidate list with the alert threshold at 0, in the engine's own order. */
  engine: Ranked[];
  /** Keyword-overlap baseline: the original's score and rank, and the best score of any guardrail. */
  keyword: { top: number; orig: number; rank: number };
  ms: number;
};

/** Engine settings for the backtest run: the shipped defaults, except the one threshold, which is applied afterwards. */
export const RUN_SETTINGS: EngineSettings = { ...DEFAULT_SETTINGS, alertThreshold: 0, largeLedgerThreshold: 0, maxAlerts: 40 };

/** Text the matcher sees: Jira keys stripped, so "dup of FOO-12" can't hand the engine the answer. */
export const clean = (s: string) => s.replace(KEY_RE, ' ');

/** A fixed bug through the product's ingestion: a resolved incident on a Jira issue becomes a lesson. */
export async function precedentOf(g: GuardrailSource, project: string): Promise<Precedent | undefined> {
  const issue = {
    key: g.key, url: `https://jira.example/browse/${g.key}`, summary: g.summary, description: null, projectKey: project,
    components: g.components,
    // The backtest treats every fixed bug as an incident, as a team that labels them would.
    labels: [...g.labels, 'incident'],
    statusCategory: 'done', created: new Date(g.created).toISOString(), resolved: new Date(g.fixedAt).toISOString(), assignee: null,
  };
  const store = new MemoryStore(); // one source per store: upsertSource's lookups scan the whole store
  await upsertSource(store, `jira:${g.key}`, extractJiraIssue(issue, []), issue.resolved);
  return [...store.items.values()].find((p) => p.kind === 'lesson');
}

export function workItemOf(c: Case, project: string): WorkItem {
  // As workItemFromApi builds it from the REST API, but with keys stripped and no links (the links are the answer).
  return { key: c.key, projectKey: project, summary: clean(c.summary), description: clean(c.description), labels: c.labels, components: c.components, linkedIssueKeys: [] };
}

export async function runProject(project: string, guardrails: GuardrailSource[], cases: Case[], onCase?: (r: CaseResult) => void): Promise<CaseResult[]> {
  const gs = guardrails.filter((g) => g.summary.trim()).sort((a, b) => a.fixedAt - b.fixedAt || a.key.localeCompare(b.key));
  const cs = [...cases].sort((a, b) => a.created - b.created || a.key.localeCompare(b.key));
  const idx = new Bm25Index();
  const byId = new Map<string, Precedent>();
  const keyOf = new Map<string, string>();
  // Keyword baseline: plain overlap, same tokenizer, no BM25 and no signals.
  const kwTerms: Set<string>[] = [];
  const kwKeys: string[] = [];
  const kwPostings = new Map<string, number[]>();
  const out: CaseResult[] = [];

  let gi = 0;
  for (const c of cs) {
    while (gi < gs.length && gs[gi].fixedAt < c.created) {
      const g = gs[gi++];
      const p = await precedentOf(g, project);
      if (!p) continue;
      idx.add(p.id, termsOf(p));
      byId.set(p.id, p);
      keyOf.set(p.id, g.key);
      const ts = new Set(tokenize(g.summary));
      const n = kwKeys.length;
      kwKeys.push(g.key);
      kwTerms.push(ts);
      for (const t of ts) (kwPostings.get(t) ?? kwPostings.set(t, []).get(t)!).push(n);
    }

    const item = workItemOf(c, project);
    const deps: EngineDeps = { loadIndex: async () => (idx.meta.N ? idx : null), getPrecedent: async (id) => byId.get(id) };
    const t0 = performance.now();
    const matches = await checkWorkItem(item, deps, RUN_SETTINGS, new Date(c.created));
    const took = performance.now() - t0;

    const q = new Set(tokenize(`${item.summary}. ${item.description}`));
    const shared = new Map<number, number>();
    for (const t of q) for (const n of kwPostings.get(t) ?? []) shared.set(n, (shared.get(n) ?? 0) + 1);
    const scoreOf = (n: number) => (shared.get(n) ?? 0) / Math.max(kwTerms[n].size, 1);
    let top = 0;
    for (const n of shared.keys()) top = Math.max(top, scoreOf(n));
    let kw = { top, orig: 0, rank: Infinity };
    const rand = rng(`keyword-ties:${project}:${c.key}`); // per case: re-scoring a subset gives the same ranks
    for (const o of c.originals) {
      const n = kwKeys.indexOf(o);
      if (n < 0) continue;
      const s = scoreOf(n);
      if (s === 0) continue;
      let gt = 0, eq = 0;
      for (const m of shared.keys()) if (m !== n) { const v = scoreOf(m); if (v > s) gt++; else if (v === s) eq++; }
      const rank = gt + 1 + Math.floor(rand() * (eq + 1)); // ties broken at random, seeded
      if (rank < kw.rank) kw = { top, orig: s, rank };
    }

    const r: CaseResult = {
      key: c.key, positive: c.originals.length > 0, originals: c.originals, ...(c.kinds ? { kinds: c.kinds } : {}),
      ...(c.mentionsOriginal !== undefined ? { mentionsOriginal: c.mentionsOriginal } : {}),
      pool: kwKeys.length,
      engine: matches.map((m) => ({ key: keyOf.get(m.precedent.id)!, type: m.type, score: m.score })),
      keyword: { ...kw, rank: Number.isFinite(kw.rank) ? kw.rank : -1 },
      ms: Math.round(took * 100) / 100,
    };
    out.push(r);
    onCase?.(r);
  }
  return out;
}

/** What the panel would show at alert threshold t: the engine's order, filtered, capped at maxAlerts. */
export const shownAt = (r: CaseResult, t: number, max = DEFAULT_SETTINGS.maxAlerts) => r.engine.filter((m) => m.score >= t).slice(0, max);

/** 1-based rank of the best-placed original among the alerts shown at t, or Infinity. */
export function rankAt(r: CaseResult, t: number) {
  const shown = shownAt(r, t);
  const i = shown.findIndex((m) => r.originals.includes(m.key));
  return i < 0 ? Infinity : i + 1;
}

export const keywordRank = (r: CaseResult, t: number) => (r.keyword.rank > 0 && r.keyword.orig >= t ? r.keyword.rank : Infinity);
export const keywordAlerts = (r: CaseResult, t: number) => r.keyword.top > 0 && r.keyword.top >= t;
