// Alerts on an issue: re-checking keeps what people already decided about each alert, and
// "Override with new decision" turns the disagreement into a recorded, superseding decision.
import { groupOf, type Match } from '../engine/engine';
import { buildCandidate, sha } from '../ingest/candidate';
import { precedentId } from '../ledger/ingest';
import type { LedgerStore } from '../ledger/store';
import { shortTitle } from '../shared/text';
import type { Alert, AlertState, Precedent, Resolution } from '../shared/types';

export type StoredAlert = Alert & {
  /** Plain-English sentence for the card. Optional: alerts stored before it existed lack it. */
  verdict?: string;
  /** Other evidence from the same document, e.g. the decision taken in an incident's thread. */
  supporting?: { precedentId: string; type: Alert['type']; reasons: string[] }[];
  /** Set when someone asked an approver to sign this alert off (a Jira comment mentions them). */
  signoff?: { requestedBy: string; requestedAt: string; commentId?: string };
  createdAt: string;
  updatedAt: string;
};

export interface AlertStore {
  listByIssue(issueKey: string): Promise<StoredAlert[]>;
  get(id: string): Promise<StoredAlert | undefined>;
  put(a: StoredAlert): Promise<void>;
  delete(id: string): Promise<void>;
}

/** One alert per issue and document, so a decision taken on "ADR-007" covers all of ADR-007's statements. */
export const alertId = (issueKey: string, group: string) => `${issueKey}#${group}`;
const RESOLVED: AlertState[] = ['dismissed', 'overridden'];

/**
 * Stores the current matches for an issue, one alert per document. Acknowledged alerts keep their
 * state but follow the latest evidence; dismissed and overridden ones are frozen as they were
 * resolved, so a re-check can't resurface the same document. Open alerts that no longer match
 * are removed; resolved ones stay as history.
 */
export async function reconcile(store: AlertStore, issueKey: string, matches: Match[], now = new Date().toISOString()): Promise<StoredAlert[]> {
  const existing = new Map((await store.listByIssue(issueKey)).map((a) => [a.id, a]));
  const out: StoredAlert[] = [];
  for (const m of matches) {
    const id = alertId(issueKey, groupOf(m.precedent));
    const prev = existing.get(id);
    existing.delete(id);
    if (prev && RESOLVED.includes(prev.state)) {
      out.push(prev);
      continue;
    }
    const next: StoredAlert = {
      id, issueKey, precedentId: m.precedent.id, type: m.type, score: m.score, verdict: m.verdict, reasons: m.reasons,
      ...(m.supporting?.length ? { supporting: m.supporting.map((s) => ({ precedentId: s.precedent.id, type: s.type, reasons: s.reasons })) } : {}),
      state: prev?.state ?? 'open', resolution: prev?.resolution,
      ...(prev?.signoff ? { signoff: prev.signoff } : {}),
      createdAt: prev?.createdAt ?? now, updatedAt: now,
    };
    const evidence = (a: StoredAlert) => JSON.stringify([a.precedentId, a.type, a.score, a.verdict, a.reasons, a.supporting ?? []]);
    const same = prev && evidence(prev) === evidence(next);
    if (!same) await store.put(next);
    out.push(same ? prev! : next);
  }
  for (const a of existing.values()) {
    if (a.state === 'open') await store.delete(a.id);
    else out.push(a);
  }
  return out;
}

/** Fetches an alert and checks it belongs to the issue the user is looking at. */
async function owned(store: AlertStore, issueKey: string, id: string) {
  const a = await store.get(id);
  if (!a || a.issueKey !== issueKey) throw new Error('Alert not found on this issue');
  return a;
}

/** `extra` carries the approver role and a display name; `by` is always the context accountId. */
export async function setState(
  store: AlertStore, issueKey: string, id: string, state: Extract<AlertState, 'acknowledged' | 'dismissed' | 'open'>, by: string, note = '',
  now = new Date().toISOString(), extra: Pick<Resolution, 'role' | 'name'> = {},
) {
  const a = await owned(store, issueKey, id);
  if (a.state === 'overridden') throw new Error('This alert was overridden by a new decision');
  const resolution: Resolution | undefined = state === 'open' ? undefined : { by, note, at: now, ...pick(extra) };
  const next: StoredAlert = { ...a, state, resolution, updatedAt: now };
  await store.put(next);
  return next;
}

/** Records that an approver was asked; the alert stays open (and the gate closed) until they act. */
export async function recordSignoffRequest(store: AlertStore, issueKey: string, id: string, by: string, commentId?: string, now = new Date().toISOString()) {
  const a = await owned(store, issueKey, id);
  if (a.state !== 'open') throw new Error('Only open alerts need sign-off');
  const next: StoredAlert = { ...a, signoff: { requestedBy: by, requestedAt: now, ...(commentId ? { commentId } : {}) }, updatedAt: now };
  await store.put(next);
  return next;
}

const pick = (x: Pick<Resolution, 'role' | 'name' | 'reason'>) => ({
  ...(x.role ? { role: x.role } : {}), ...(x.name ? { name: x.name } : {}), ...(x.reason ? { reason: x.reason } : {}),
});

export type OverrideInput = { statement: string; rationale?: string };
export type IssueInfo = { key: string; url: string; summary: string; projectKey: string; components: string[] };
/** `role` is the approver role at the time, if any. Identity is `accountId` from the invocation context. */
export type Actor = { accountId: string; displayName?: string; role?: string };

/**
 * The team decided differently: record the new decision (a manual precedent from this issue), mark
 * the old one superseded, and close the alert as overridden. The ledger store should be an
 * IndexingStore so the BM25 index picks up both changes.
 */
export async function overrideAlert(
  deps: { alerts: AlertStore; ledger: LedgerStore },
  issue: IssueInfo, id: string, input: OverrideInput, actor: Actor, now = new Date().toISOString(),
): Promise<{ alert: StoredAlert; decision: Precedent; superseded: Precedent }> {
  const statement = input.statement.trim();
  if (statement.length < 10) throw new Error('Write the new decision in a sentence or two');
  if (statement.length > 1000) throw new Error('Keep the decision under 1000 characters');
  const a = await owned(deps.alerts, issue.key, id);
  if (a.state === 'overridden') throw new Error('Already overridden');
  const old = await deps.ledger.get(a.precedentId);
  if (!old) throw new Error('The precedent behind this alert no longer exists');

  const sourceKey = `manual:${issue.key}`;
  const c = buildCandidate({
    kind: 'decision',
    title: shortTitle(statement),
    statement,
    rationale: input.rationale?.trim() || undefined,
    scope: { projectKeys: [issue.projectKey], components: issue.components, spaceKeys: old.scope.spaceKeys },
    decidedBy: [actor.accountId],
    deciderNames: actor.displayName ? [actor.displayName] : [],
    decidedAt: now,
    confidence: 1,
    sourceKey,
    fragment: 'o' + sha(`${old.id}|${now}`, 10),
    sourceType: 'manual',
    url: issue.url,
    sourceTitle: `${issue.key}: ${issue.summary}`,
    excerpt: statement,
    extraTags: old.docRef ? [old.docRef] : [],
    relatedIssueKeys: [issue.key],
  });
  const decision: Precedent = { ...c, id: precedentId(c.source.id), status: 'active', supersedes: old.id, createdAt: now, updatedAt: now };
  const superseded: Precedent = { ...old, status: 'superseded', updatedAt: now };
  await deps.ledger.put(decision);
  await deps.ledger.put(superseded);
  // A merged card's supporting evidence (the decision taken in an incident's thread) is overridden with it.
  for (const s of a.supporting ?? []) {
    const p = await deps.ledger.get(s.precedentId);
    if (p && p.status === 'active') await deps.ledger.put({ ...p, status: 'superseded', updatedAt: now });
  }

  const resolution: Resolution = {
    by: actor.accountId, note: statement, at: now,
    ...pick({ role: actor.role, name: actor.displayName, reason: input.rationale?.trim() || undefined }),
  };
  const alert: StoredAlert = { ...a, state: 'overridden', resolution, updatedAt: now };
  await deps.alerts.put(alert);
  return { alert, decision, superseded };
}

export class MemoryAlertStore implements AlertStore {
  readonly items = new Map<string, StoredAlert>();
  async listByIssue(k: string) {
    return [...this.items.values()].filter((a) => a.issueKey === k).map((a) => structuredClone(a));
  }
  async get(id: string) {
    const a = this.items.get(id);
    return a && structuredClone(a);
  }
  async put(a: StoredAlert) {
    this.items.set(a.id, structuredClone(a));
  }
  async delete(id: string) {
    this.items.delete(id);
  }
}

/**
 * Panel order. Open work first; within it, what would repeat an incident outranks a decision
 * conflict, which outranks background reading. Score breaks ties.
 */
const STATE_ORDER = { open: 0, acknowledged: 1, overridden: 2, dismissed: 3 } as const;
const TYPE_ORDER = { 'repeat-incident': 0, conflict: 1, related: 2 } as const;
export const panelOrder = (a: Pick<StoredAlert, 'state' | 'type' | 'score'>, b: Pick<StoredAlert, 'state' | 'type' | 'score'>) =>
  STATE_ORDER[a.state] - STATE_ORDER[b.state] || TYPE_ORDER[a.type] - TYPE_ORDER[b.type] || b.score - a.score;
