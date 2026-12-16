// The replay's back end: the same resolver functions the Forge app defines in src/index.ts, answered in
// the browser from the real engine over the fictional Kopano Pay ledger. Nothing leaves the page.
//
// What differs from the live app, on purpose:
// - Storage is memory. A reload starts over.
// - The visitor is "You", the Head of Payments (an approver). The demo work items were raised by
//   "Sam (engineer)", so the visitor may sign off; Thandi Mokoena owns INC-12 and could not.
// - Links to Confluence and Jira can't open (the demo site is private); the page says where they'd go.
import { MemoryAlertStore, alertId, overrideAlert, reconcile, recordSignoffRequest, setState, type StoredAlert } from '../../../src/alerts/service';
import { guardrailContext } from '../../../src/actions/core';
import { MemoryActivityStore, newEvent, precedentIdsOf, withHistory } from '../../../src/activity/log';
import { checkDiff } from '../../../src/code/check';
import { DEFAULT_PROTECTED_PATHS } from '../../../src/code/checkers';
import { docOf, guardrailsFromLedger } from '../../../src/code/export';
import { checkWorkItem, refOf, type EngineDeps, type WorkItem } from '../../../src/engine/engine';
import { MemoryKeyValue, ShardedIndexStore } from '../../../src/engine/indexStore';
import { DEFAULT_SETTINGS } from '../../../src/engine/settings';
import { buildPack, markdownFile, type PackScope } from '../../../src/evidence/pack';
import { alertStats, facets, recentAlerts } from '../../../src/hq/hq';
import { activityRows, guardrailRows } from '../../../src/hq/activity';
import { extractConfluencePage } from '../../../src/ingest/confluence';
import { mergeGuardrails } from '../../../src/ingest/guardrail';
import { extractJiraIssue } from '../../../src/ingest/jira';
import { upsertSource } from '../../../src/ledger/ingest';
import { IndexingStore } from '../../../src/ledger/indexingStore';
import { MemoryStore } from '../../../src/ledger/store';
import { panelView, type Person } from '../../../src/panel/view';
import { authorize, type Approver } from '../../../src/signoff/policy';
import { demoIssues } from '../../../src/demo/issues';
import type { Precedent } from '../../../src/shared/types';
import { allSeedIssues, seedPages, SITE } from '../../../test/fixtures/seed';

export const YOU = { accountId: 'replay-you', name: 'You (replay)' };
const ENGINEER = 'replay-engineer';
const APPROVERS: Approver[] = [{ accountId: YOU.accountId, role: 'Head of Payments', name: YOU.name }];
/** "Now" for recency, fixed like the eval, so the replay matches the published numbers. */
const NOW = new Date('2026-12-07T00:00:00.000Z');
const SEEDED_AT = '2026-12-06T10:00:00.000Z';

export type ReplayIssue = { key: string; summary: string; description: string; component: string };

/** The three demo work items from the video, plus whatever the visitor writes. */
export const PRESETS: ReplayIssue[] = demoIssues.map((d, i) => ({ key: `PAY-${41 + i}`, summary: d.summary, description: d.description, component: d.component }));

const ledger = new MemoryStore();
const kv = new MemoryKeyValue();
const index = new ShardedIndexStore(kv);
const alerts = new MemoryAlertStore();
const activity = new MemoryActivityStore();
const issueMeta = new Map<string, { summary: string; assignee?: { accountId?: string; displayName: string } }>();
let current: ReplayIssue = PRESETS[0]!;

const deps: EngineDeps = { loadIndex: (t) => index.loadFor(t), getPrecedent: (id) => ledger.get(id) };

const ready = (async () => {
  const indexing = new IndexingStore(ledger);
  for (const pg of seedPages()) await upsertSource(indexing, `confluence:${pg.id}`, extractConfluencePage(pg), SEEDED_AT);
  for (const { issue, comments } of allSeedIssues()) {
    await upsertSource(indexing, `jira:${issue.key}`, extractJiraIssue(issue, comments), SEEDED_AT);
    issueMeta.set(issue.key, { summary: issue.summary, ...(issue.assignee ? { assignee: { displayName: issue.assignee.displayName } } : {}) });
  }
  await index.apply(indexing.takeChanges());
  // The demo work items are checked once at start, as the trigger would on the live site.
  for (const p of PRESETS) await check(p);
})();

const workItem = (i: ReplayIssue): WorkItem => ({
  key: i.key, projectKey: 'PAY', summary: i.summary, description: i.description, labels: [], components: [i.component], linkedIssueKeys: [],
});

async function check(i: ReplayIssue): Promise<StoredAlert[]> {
  issueMeta.set(i.key, { summary: i.summary });
  const matches = await checkWorkItem(workItem(i), deps, DEFAULT_SETTINGS, NOW);
  const before = new Set((await alerts.listByIssue(i.key)).map((a) => a.id));
  const out = await reconcile(alerts, i.key, matches);
  for (const a of out.filter((x) => !before.has(x.id))) {
    await activity.append(newEvent({ type: 'alert-raised', at: a.createdAt, issueKey: i.key, alertId: a.id, alertType: a.type, precedentIds: precedentIdsOf(a) }));
  }
  return out;
}

const all = async () => [...ledger.items.values()];
const deciders = (ps: Precedent[]) => new Map<string, Person[]>(ps.map((p) => [p.id, p.deciderNames.map((name) => ({ name }))]));

async function panel() {
  const list = await check(current);
  const ids = [...new Set(list.flatMap((a) => [a.precedentId, ...(a.supporting ?? []).map((s) => s.precedentId)]))];
  const ps = (await Promise.all(ids.map((id) => ledger.get(id)))).filter((p): p is Precedent => !!p);
  const byId = new Map(ps.map((p) => [p.id, p]));
  const guardrails = new Map(list.map((a) => [a.id, mergeGuardrails([a.precedentId, ...(a.supporting ?? []).map((s) => s.precedentId)].map((id) => byId.get(id)?.guardrail))]));
  return panelView({ issueKey: current.key, alerts: list, byId, guardrails, deciders: deciders(ps), approvers: APPROVERS, accountId: YOU.accountId, now: NOW });
}

async function guardrailOf(a: StoredAlert) {
  const ps = await Promise.all([a.precedentId, ...(a.supporting ?? []).map((s) => s.precedentId)].map((id) => ledger.get(id)));
  return mergeGuardrails(ps.map((p) => p?.guardrail));
}

async function ownAlert(group: unknown) {
  if (typeof group !== 'string' || !group) throw new Error('Unknown alert');
  const a = await alerts.get(alertId(current.key, group));
  if (!a) throw new Error('Alert not found on this issue');
  return a;
}

async function history() {
  const ps = await all();
  const list = [...alerts.items.values()];
  return { precedents: ps, alerts: list, events: withHistory(activity.events, list) };
}

type Handler = (payload: any) => Promise<unknown>;

export const handlers: Record<string, Handler> = {
  // ---------- issue panel ----------
  getPanel: () => panel(),

  async setAlertState({ group, state, note }) {
    if (!['acknowledged', 'dismissed', 'open'].includes(state)) throw new Error('Unknown action');
    const a = await ownAlert(group);
    const action = state === 'acknowledged' ? 'acknowledge' : state === 'dismissed' ? 'dismiss' : 'reopen';
    const reason = typeof note === 'string' ? note.trim() : '';
    const ok = authorize(action, { actorId: YOU.accountId, approvers: APPROVERS, guardrail: await guardrailOf(a), reason, causedBy: [ENGINEER] });
    if (!ok.ok) throw new Error(ok.error);
    const saved = reason.slice(0, 500) || (action === 'dismiss' ? 'Not relevant' : '');
    await setState(alerts, current.key, a.id, state, YOU.accountId, saved, undefined, { role: ok.role, name: YOU.name });
    await activity.append(newEvent({
      type: action === 'acknowledge' ? 'acknowledged' : action === 'dismiss' ? 'dismissed' : 'reopened',
      issueKey: current.key, alertId: a.id, alertType: a.type, precedentIds: precedentIdsOf(a), by: YOU.accountId, name: YOU.name,
      ...(ok.role ? { role: ok.role } : {}), ...(saved && action !== 'reopen' ? { reason: saved } : {}),
    }));
    return panel();
  },

  async overrideAlert({ group, statement, rationale }) {
    if (typeof statement !== 'string') throw new Error('Write the new decision first');
    const a = await ownAlert(group);
    const ok = authorize('override', { actorId: YOU.accountId, approvers: APPROVERS, guardrail: await guardrailOf(a), reason: typeof rationale === 'string' ? rationale : '', causedBy: [ENGINEER] });
    if (!ok.ok) throw new Error(ok.error);
    const indexing = new IndexingStore(ledger);
    await overrideAlert({ alerts, ledger: indexing }, { key: current.key, url: `${SITE}/browse/${current.key}`, summary: current.summary, projectKey: 'PAY', components: [current.component] },
      a.id, { statement, rationale: typeof rationale === 'string' ? rationale.slice(0, 2000) : undefined }, { accountId: YOU.accountId, displayName: YOU.name, role: ok.role });
    await index.apply(indexing.takeChanges());
    await activity.append(newEvent({
      type: 'overridden', issueKey: current.key, alertId: a.id, alertType: a.type, precedentIds: precedentIdsOf(a), by: YOU.accountId, name: YOU.name,
      ...(ok.role ? { role: ok.role } : {}), note: statement.slice(0, 1000), ...(typeof rationale === 'string' && rationale.trim() ? { reason: rationale.trim().slice(0, 1000) } : {}),
    }));
    return { ...(await panel()), adr: { error: 'In the live app an ADR page is written to Confluence here; the replay keeps it in memory.' } };
  },

  async requestSignoff({ group }) {
    const a = await ownAlert(group);
    if (a.state !== 'open') throw new Error('Only open alerts need sign-off');
    await recordSignoffRequest(alerts, current.key, a.id, YOU.accountId);
    await activity.append(newEvent({ type: 'signoff-requested', issueKey: current.key, alertId: a.id, alertType: a.type, precedentIds: precedentIdsOf(a), by: YOU.accountId, name: YOU.name }));
    return panel();
  },

  // ---------- HQ ----------
  async getHq() {
    const ps = await all();
    const list = [...alerts.items.values()];
    const count = (f: (p: Precedent) => string) => ps.reduce<Record<string, number>>((m, p) => ((m[f(p)] = (m[f(p)] ?? 0) + 1), m), {});
    return {
      alerts: alertStats(list),
      recent: recentAlerts(list, 8).map((a) => ({ issueKey: a.issueKey, type: a.type, state: a.state, verdict: a.verdict, at: a.createdAt, ref: (() => { const p = ledger.items.get(a.precedentId); return p ? refOf(p) : undefined; })() })),
      ledger: { total: ps.length, byKind: count((p) => p.kind), byStatus: count((p) => p.status) },
      facets: facets(ps),
      siteUrl: SITE,
    };
  },
  async getGuardrails() {
    const h = await history();
    return { rows: guardrailRows(h.precedents, h.alerts, h.events), siteUrl: SITE };
  },
  async getActivity() {
    const h = await history();
    return { rows: activityRows(h.events, h.precedents), siteUrl: SITE };
  },
  async getGuardrailContext({ ref }) {
    const ps = (await all()).filter((p) => docOf(p) === ref);
    const getIssue = async (key: string) => {
      const m = issueMeta.get(key);
      return m ? { id: key, key, fields: { summary: m.summary, assignee: m.assignee ?? null } } : null;
    };
    return { ref, ...(await guardrailContext(ps, { getIssue, siteUrl: SITE })) };
  },
  async exportEvidence({ ref, from, to }) {
    let scope: PackScope;
    if (typeof ref === 'string' && ref.trim()) scope = { kind: 'guardrail', ref: ref.trim() };
    else if (typeof from === 'string' && typeof to === 'string' && from <= to) scope = { kind: 'range', from: `${from}T00:00:00.000Z`, to: `${to}T23:59:59.999Z` };
    else throw new Error('Pick a guardrail, or a start and end date');
    const h = await history();
    const pack = buildPack({ scope, ...h, site: SITE, generatedBy: { accountId: YOU.accountId, name: YOU.name } });
    const stem = `never-twice-evidence-${scope.kind === 'guardrail' ? scope.ref.replace(/[^\w.-]+/g, '_') : `${from}_to_${to}`}`;
    return { stem, json: JSON.stringify(pack, null, 2) + '\n', markdown: markdownFile(pack), sha256: pack.sha256, guardrails: pack.data.guardrails.length };
  },
};

export async function invoke(name: string, payload: any = {}) {
  await ready;
  const h = handlers[name];
  if (!h) throw new Error(`${name} isn't part of the replay`);
  return h(payload ?? {});
}

// ---------- the replay's own controls ----------

/** Points the issue panel at another work item; the next getPanel checks it. */
export function setIssue(i: ReplayIssue) {
  current = { ...i, key: i.key || 'PAY-99' };
}
export const currentIssue = () => current;

/** "Try a diff": the merge-check checkers against the ledger's active guardrails. */
export async function tryDiff(diff: string) {
  await ready;
  const rules = guardrailsFromLedger(await all(), { site: SITE, approvers: APPROVERS, protectedPaths: DEFAULT_PROTECTED_PATHS });
  return checkDiff(diff, rules);
}
