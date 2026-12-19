// Wires the platform-free core (ingest, ledger, engine, alerts) to Forge storage and product APIs.
import { kvs } from '@forge/kvs';
import { reconcile, type StoredAlert } from '../alerts/service';
import { checkWorkItem, type EngineDeps } from '../engine/engine';
import { ShardedIndexStore } from '../engine/indexStore';
import { DEFAULT_SETTINGS, parseSettings, type EngineSettings } from '../engine/settings';
import { workItemFromApi } from '../ingest/api';
import { mergeGuardrails } from '../ingest/guardrail';
import { DEFAULT_SCOPE, issueInScope, parseScope, type IngestScope } from '../ingest/scope';
import { parseApprovers, type Approver } from '../signoff/policy';
import { DEFAULT_PROTECTED_PATHS, type ProtectedPath } from '../code/checkers';
import { newEvent, precedentIdsOf } from '../activity/log';
import { logActivity } from './activity';
import type { Guardrail, Precedent } from '../shared/types';
import type { AtlassianClient } from '../ingest/sources';
import { IndexingStore } from '../ledger/indexingStore';
import { forgeClient } from './client';
import { forgeKeyValue, KvsAlertStore } from './kvsAlerts';
import { KvsLedgerStore } from './kvsStore';
import { formatDate, refOf } from '../engine/engine';
import { repeatRisk } from '../writeback/risk';
import { COMMENTED, guardrailCommentBody, type CommentItem } from '../writeback/comment';
import { announce, notYetCommented, postGuardrailComment, setRepeatRisk } from './writeback';
import { demoScopeOf, isDemoIssue, sameSide } from '../demo/scope';
import { loadDemoState } from './demo';

const SETTINGS_KEY = 'settings';
const SCOPE_KEY = 'ingest-scope';
const APPROVERS_KEY = 'approvers';
const CODE_RULES_KEY = 'code-rules';

export { DEFAULT_PROTECTED_PATHS };

export function parseProtectedPaths(input: unknown): ProtectedPath[] {
  const raw = typeof input === 'string' ? input.split(/[\n,]/) : Array.isArray(input) ? input.map((x: any) => (typeof x === 'string' ? x : x?.glob)) : null;
  if (!raw) throw new Error('Protected paths must be a list of globs');
  const globs = [...new Set(raw.map((g) => String(g ?? '').trim()).filter(Boolean))];
  if (globs.length > 30) throw new Error('At most 30 protected paths');
  for (const g of globs) if (g.length > 200 || !/^[\w.*?/\-]+$/.test(g)) throw new Error(`"${g.slice(0, 40)}" isn't a path glob (letters, digits, / . - _ * ?)`);
  return globs.map((glob) => ({ glob }));
}

export async function loadProtectedPaths(): Promise<ProtectedPath[]> {
  const v = (await kvs.get(CODE_RULES_KEY)) as { protectedPaths?: unknown } | undefined;
  if (!v) return DEFAULT_PROTECTED_PATHS;
  try {
    return parseProtectedPaths(v.protectedPaths ?? []);
  } catch {
    return DEFAULT_PROTECTED_PATHS;
  }
}

export async function saveProtectedPaths(input: unknown) {
  const protectedPaths = parseProtectedPaths(input);
  await kvs.set(CODE_RULES_KEY, { protectedPaths });
  return protectedPaths;
}

export const ledgerStore = () => new KvsLedgerStore();
export const indexStore = () => new ShardedIndexStore(forgeKeyValue);
export const alertStore = () => new KvsAlertStore();

export async function loadSettings(): Promise<EngineSettings> {
  try {
    return parseSettings(await kvs.get(SETTINGS_KEY));
  } catch {
    return DEFAULT_SETTINGS; // a bad stored value must never stop alerts
  }
}

export async function saveSettings(input: unknown) {
  const s = parseSettings(input);
  await kvs.set(SETTINGS_KEY, s);
  return s;
}

/** Spaces and projects Precedent reads. Never stored means the defaults (KPENG, PAY). */
export async function loadScope(): Promise<IngestScope> {
  try {
    return parseScope(await kvs.get(SCOPE_KEY));
  } catch {
    // A bad stored value falls back to the narrow default, never to "read everything".
    return { ...DEFAULT_SCOPE };
  }
}

export async function saveScope(input: unknown) {
  const s = parseScope(input);
  await kvs.set(SCOPE_KEY, s);
  return s;
}

/** Who can sign off sev-1 guardrails. Empty (the default) means anyone can, with a reason. */
export async function loadApprovers(): Promise<Approver[]> {
  try {
    return parseApprovers((await kvs.get(APPROVERS_KEY)) ?? []);
  } catch {
    return []; // a bad stored list must not lock everyone out
  }
}

export async function saveApprovers(input: unknown) {
  const list = parseApprovers(input);
  await kvs.set(APPROVERS_KEY, list);
  return list;
}

/** The guardrail behind an alert: its lead precedent and supporting evidence, merged (postmortem + issue). */
export async function alertGuardrail(a: Pick<StoredAlert, 'precedentId' | 'supporting'>, get: (id: string) => Promise<Precedent | undefined> = (id) => ledgerStore().get(id)): Promise<Guardrail | undefined> {
  const ps = await Promise.all([a.precedentId, ...(a.supporting ?? []).map((s) => s.precedentId)].map(get));
  return mergeGuardrails(ps.map((p) => p?.guardrail));
}

/** Runs ledger writes through an IndexingStore and applies the resulting changes to the BM25 index. */
export async function withIndexing<T>(fn: (store: IndexingStore) => Promise<T>): Promise<T> {
  const store = new IndexingStore(ledgerStore());
  const out = await fn(store);
  await indexStore().apply(store.takeChanges());
  return out;
}

/** Index rebuilt from the ledger: after every rescan, and the first time anything needs it. */
export async function rebuildIndex() {
  const all = await ledgerStore().listAll();
  await indexStore().rebuild(all);
  return all.length;
}

export function makeEngineDeps(): EngineDeps {
  const ledger = ledgerStore();
  const index = indexStore();
  return {
    async loadIndex(terms) {
      const idx = await index.loadFor(terms);
      if (idx) return idx;
      // Installed before the index existed (or storage was wiped): build it once from the ledger.
      await rebuildIndex();
      return index.loadFor(terms);
    },
    getPrecedent: (id) => ledger.get(id),
  };
}

/** The demo company and the team's real work never see each other's guardrails (src/demo/scope.ts). */
export async function engineDepsFor(issueKey: string): Promise<EngineDeps> {
  const d = demoScopeOf(await loadDemoState());
  const base = makeEngineDeps();
  if (!d) return base;
  return {
    ...base,
    async getPrecedent(id) {
      const p = await base.getPrecedent(id);
      return p && sameSide(d, issueKey, p) ? p : undefined;
    },
  };
}

/** Where an ADR for a decision made on this work item goes: the demo space for demo work, else the default. */
export async function adrSpaceFor(issueKey?: string): Promise<string | undefined> {
  const d = demoScopeOf(await loadDemoState());
  return issueKey && isDemoIssue(d, issueKey) ? d!.spaceKey : undefined;
}

/**
 * Checks an issue against the ledger and stores the resulting alerts. Null if the issue can't be read,
 * or is outside the admin's scope (house rule: out-of-scope projects are never read).
 */
export async function checkIssue(issueKey: string, client: AtlassianClient = forgeClient()): Promise<StoredAlert[] | null> {
  if (!issueInScope(await loadScope(), issueKey)) return null;
  const json = await client.getIssue(issueKey);
  if (!json) return null;
  const matches = await checkWorkItem(workItemFromApi(json), await engineDepsFor(issueKey), await loadSettings());
  const prior = await alertStore().listByIssue(issueKey);
  const before = new Set(prior.map((a) => a.id));
  const alerts = await reconcile(alertStore(), issueKey, matches);
  const raised = alerts.filter((x) => !before.has(x.id));
  for (const a of raised) {
    await logActivity(newEvent({ type: 'alert-raised', at: a.createdAt, issueKey, alertId: a.id, alertType: a.type, precedentIds: precedentIdsOf(a) }));
  }
  await writeBack(issueKey, json.id, alerts, raised);
  // Only a real change pings open screens: the panel re-checks on every load, and must not loop.
  const sig = (xs: StoredAlert[]) => JSON.stringify(xs.map((a) => [a.id, a.type, a.state]).sort());
  if (sig(prior) !== sig(alerts)) await announce(issueKey);
  return alerts;
}

/** The "Repeat risk" field, and one comment for guardrails that just fired. Best effort. */
async function writeBack(issueKey: string, issueId: string | number | undefined, alerts: StoredAlert[], raised: StoredAlert[]) {
  await setRepeatRisk(issueKey, issueId, repeatRisk(alerts));
  const fresh = raised.filter((a) => a.state === 'open' && COMMENTED.includes(a.type));
  if (!fresh.length) return;
  const ids = await notYetCommented(fresh.map((a) => a.id));
  if (!ids.length) return;
  const items: CommentItem[] = [];
  for (const a of fresh.filter((x) => ids.includes(x.id))) {
    const p = await ledgerStore().get(a.precedentId);
    if (!p) continue;
    const by = p.deciderNames.filter(Boolean).slice(0, 2).join(' and ');
    items.push({
      type: a.type, ref: refOf(p), statement: p.statement,
      decided: [formatDate(p.decidedAt), by && `by ${by}`].filter(Boolean).join(' '),
      guardrail: await alertGuardrail(a),
    });
  }
  const body = guardrailCommentBody(items, (await loadApprovers()).map((x) => x.role));
  if (body) await postGuardrailComment(issueKey, body, ids);
}
