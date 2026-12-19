// Forge entry points. Handlers named in manifest.yml as index.<export>.
import api, { route } from '@forge/api';
import { Queue, type AsyncEvent } from '@forge/events';
import { kvs } from '@forge/kvs';
import Resolver, { type Request } from '@forge/resolver';
import { alertId, overrideAlert, recordSignoffRequest, setState } from './alerts/service';
import { refOf } from './engine/engine';
import { panelView } from './panel/view';
import { adrSpaceFor, alertGuardrail, alertStore, checkIssue, ledgerStore, loadApprovers, loadProtectedPaths, loadScope, loadSettings, makeEngineDeps, rebuildIndex, saveApprovers, saveProtectedPaths, saveScope, saveSettings, withIndexing } from './forge/app';
import { docOf, guardrailsFromLedger } from './code/export';
import { issueAsUser, userVisibility } from './forge/asUser';
import { twgFor } from './forge/twg';
import { issueVisibility, myName, visibleHistory } from './forge/history';
import { adrWriterAsUser } from './forge/adr';
import { publishAdr } from './adr/publish';
import { explainWhy, goalsFor, guardrailContext, rank } from './actions/core';
import { alertStats, browse, facets, parseFilter, recentAlerts } from './hq/hq';
import { KvsAlertStore } from './forge/kvsAlerts';
import { forgeClient } from './forge/client';
import { issueInScope, projectOfIssueKey, spaceInScope } from './ingest/scope';
import { ingestConfluencePage, ingestJiraIssue, rescanAll } from './ingest/sources';
import { sourceKeyOf } from './ledger/store';
import { gateDecision, GATED_CATEGORIES, type GateAlert } from './signoff/gate';
import { authorize, needsSignoff, rolesOf } from './signoff/policy';
import { signoffComment } from './signoff/comment';
import { newEvent, precedentIdsOf, withHistory, type ActivityEvent } from './activity/log';
import { activityStore, logActivity } from './forge/activity';
import { buildPack, markdownFile, type PackScope } from './evidence/pack';
import { guardrailRows, activityRows } from './hq/activity';
import { incidentDesk } from './hq/desk';
import { liveKeyOf } from './forge/writeback';
import type { Guardrail } from './shared/types';
import type { Precedent } from './shared/types';
import { clearDemo, DEMO_SIZE, DemoError, freshState, loadDemo, parseTarget, preflight } from './demo/load';
import { forgeDemoClient, loadDemoState, saveDemoState } from './forge/demo';
import { deleteGeneratedPages, demoResetEnabled, loadResetStatus, runDemoReset, saveResetStatus } from './forge/reset';
import { alertsCiting, demoScopeOf, planDemoClear } from './demo/scope';

const RESCAN_QUEUE = 'rescan-queue';
const STATUS_KEY = 'rescan:status';
const ADMIN_MODULE = 'precedent-settings';

type RescanStatus = {
  state: 'queued' | 'running' | 'done' | 'failed';
  trigger: 'manual' | 'scheduled';
  queuedAt?: string; startedAt?: string; finishedAt?: string;
  totals?: Awaited<ReturnType<typeof rescanAll>>;
  indexed?: number;
  error?: string;
};

const setStatus = (s: RescanStatus) => kvs.set(STATUS_KEY, s);

// ---------- triggers ----------

/**
 * Self-generated events are dropped here as well as by `filter.ignoreSelf` in the manifest,
 * because ignoreSelf only covers Jira events. Without the check a future write by the app
 * (auto-generated ADR pages) could loop through ingestion.
 */
const isSelf = (event: any) => event?.selfGenerated === true;

export async function onJiraEvent(event: any) {
  if (isSelf(event)) return;
  const key: string | undefined = event?.issue?.key;
  if (!key) return;
  // Out-of-scope issues are neither ingested nor checked: the scope is what the admin asked us to read.
  const scope = await loadScope();
  if (!issueInScope(scope, key)) return;
  const t0 = Date.now();
  const client = forgeClient();
  // Ingest first (a comment may record a decision), then check the issue against the ledger.
  const r = await withIndexing((store) => ingestJiraIssue(client, store, key, scope));
  const alerts = await checkIssue(key, client);
  const open = alerts?.filter((a) => a.state === 'open').map((a) => `${a.type}:${a.id.split('#')[1]}`) ?? [];
  console.log(`jira ${event.eventType} ${key}`, JSON.stringify(r), `alerts=[${open.join(', ')}]`, `ms=${Date.now() - t0}`);
}

export async function onConfluenceEvent(event: any) {
  if (isSelf(event)) return;
  const content = event?.content;
  if (!content?.id || (content.type && content.type !== 'page')) return;
  const scope = await loadScope();
  // The event usually names the space, which saves a fetch; ingestion checks it again after fetching.
  const eventSpace: string | undefined = content.space?.key;
  if (eventSpace && !spaceInScope(scope, eventSpace)) return;
  const r = await withIndexing((store) => ingestConfluencePage(forgeClient(), store, String(content.id), scope));
  if (r.outOfScope) return;
  console.log(`confluence ${event.eventType} ${content.id}`, JSON.stringify(r));
}

// ---------- rescan ----------

async function runRescan(trigger: RescanStatus['trigger']) {
  const startedAt = new Date().toISOString();
  await setStatus({ state: 'running', trigger, startedAt });
  try {
    const totals = await rescanAll(forgeClient(), ledgerStore(), {
      scope: await loadScope(),
      onProgress: (t) => setStatus({ state: 'running', trigger, startedAt, totals: t }),
    });
    // A full rebuild rather than incremental updates: cheaper for a whole-site pass, and it heals
    // any postings lost to concurrent trigger updates.
    const indexed = await rebuildIndex();
    await setStatus({ state: 'done', trigger, startedAt, finishedAt: new Date().toISOString(), totals, indexed });
    console.log('rescan done', JSON.stringify(totals), `indexed=${indexed}`, `ms=${Date.now() - Date.parse(startedAt)}`);
  } catch (e) {
    await setStatus({ state: 'failed', trigger, startedAt, finishedAt: new Date().toISOString(), error: String(e) });
    throw e;
  }
}

/** Queue consumer (timeoutSeconds 900): the manual Rescan button lands here, and so do the demo company jobs. */
export async function rescanConsumer(event: AsyncEvent<{ trigger?: RescanStatus['trigger']; demo?: 'load' | 'clear'; reset?: true }>) {
  if (event.body?.reset) return runReset();
  if (event.body?.demo) return runDemo(event.body.demo);
  await runRescan(event.body?.trigger ?? 'manual');
}

// ---------- the demo company ----------

/**
 * Load: writes Kopano Pay into the chosen project and space, adds both to the scope, then rescans
 * (the app's own writes don't fire its triggers). Clear: deletes what the load created and removes
 * its entries and alerts from the ledger. This is the one place ledger entries are deleted outright:
 * they are fictional demo data, never a team's real guardrails.
 */
async function runDemo(job: 'load' | 'clear') {
  const s = await loadDemoState();
  if (!s) return;
  const t0 = Date.now();
  try {
    if (job === 'load') {
      s.startedAt = new Date().toISOString();
      await loadDemo(forgeDemoClient(), s, saveDemoState);
      const scope = await loadScope();
      await saveScope({ projectKeys: [...new Set([...scope.projectKeys, s.projectKey])], spaceKeys: [...new Set([...scope.spaceKeys, s.spaceKey])] });
      await runRescan('manual');
    } else {
      // Decisions made on demo work items go with the demo, with their ADR pages; anything real they
      // retired (before demo isolation existed) is active again.
      const plan = planDemoClear(await ledgerStore().listAll(), demoScopeOf(s));
      await deleteGeneratedPages(plan.pages);
      const citing = alertsCiting(plan.remove.length ? await new KvsAlertStore().listAll() : [], plan.remove);
      for (const a of citing) await alertStore().delete(a.id);
      const recheck = new Set(citing.map((a) => a.issueKey));
      for (const p of plan.remove) await ledgerStore().delete(p.id);
      for (const p of plan.restore) await ledgerStore().put(p);
      if (plan.remove.length) console.log(`demo clear: ${plan.remove.length} demo decisions removed, ${plan.restore.length} real precedents restored, ${plan.pages.length} ADR pages`);
      const removed = await clearDemo(forgeDemoClient(), s, saveDemoState);
      const ledger = ledgerStore();
      for (const key of removed) {
        for (const p of await ledger.listBySource(key)) await ledger.delete(p.id);
        if (key.startsWith('jira:')) {
          for (const a of await alertStore().listByIssue(key.slice(5))) await alertStore().delete(a.id);
          recheck.delete(key.slice(5));
        }
      }
      await rebuildIndex();
      // Real work items that showed a demo decision are checked again against the real ledger.
      for (const key of recheck) await checkIssue(key).catch((e) => console.error(`demo clear: recheck ${key} failed`, e));
    }
    console.log(`demo ${job} ${s.projectKey}/${s.spaceKey} done`, `ms=${Date.now() - t0}`);
  } catch (e) {
    await saveDemoState({ ...((await loadDemoState()) ?? s), state: 'failed', error: e instanceof DemoError ? e.message : 'Stopped part-way. Run it again to finish; nothing is created twice.' });
    console.error(`demo ${job} failed`, e);
  }
}

/** Development only (NT_DEMO_RESET=on): undo takes, re-raise PAY-41, then clear a loaded demo company. */
async function runReset() {
  const startedAt = new Date().toISOString();
  await saveResetStatus({ state: 'running', startedAt });
  try {
    const summary = await runDemoReset();
    const s = await loadDemoState();
    if (s && s.state !== 'cleared') {
      await saveDemoState({ ...s, state: 'clearing', startedAt: new Date().toISOString() });
      await runDemo('clear');
    }
    await saveResetStatus({ state: 'done', startedAt, finishedAt: new Date().toISOString(), summary });
    console.log('demo reset done', JSON.stringify(summary), `ms=${Date.now() - Date.parse(startedAt)}`);
  } catch (e) {
    await saveResetStatus({ state: 'failed', startedAt, finishedAt: new Date().toISOString(), error: e instanceof Error ? e.message : String(e) });
    console.error('demo reset failed', e);
  }
}

/** scheduledTrigger, daily. */
export async function rescan() {
  await runRescan('scheduled');
}

// ---------- issue badge (jira:issueContext dynamicProperties) ----------

export async function contextBadge(payload: any) {
  const key: string | undefined = payload?.extension?.issue?.key ?? payload?.context?.extension?.issue?.key;
  let open = 0;
  try {
    if (key) open = (await checkIssue(key))?.filter((a) => a.state === 'open').length ?? 0;
  } catch (e) {
    console.error('badge check failed', e); // the badge must render even if the check fails
  }
  return { status: { type: 'badge', value: { label: String(open) } } };
}

// ---------- resolver (Custom UI) ----------

/** The issue comes from the module context, never from the payload, so a page can't act on other issues. */
function issueKeyOf(req: Request): string {
  const key = (req.context as any)?.extension?.issue?.key;
  if (!key) throw new Error('This action needs an issue');
  return key;
}

/** Writes happen as the app; this makes sure the person asking can actually see the issue. */
async function userCanSee(issueKey: string) {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary,project,components,reporter,assignee`);
  if (!res.ok) throw new Error('You don’t have access to this issue');
  return res.json();
}

/** Acting on an alert changes what the gate lets through, so it needs Edit issues, not just Browse. */
async function userCanEdit(issueKey: string) {
  const issue = await userCanSee(issueKey);
  const res = await api.asUser().requestJira(route`/rest/api/3/mypermissions?issueKey=${issueKey}&permissions=EDIT_ISSUES`, { headers: { Accept: 'application/json' } });
  const ok = res.ok && (await res.json())?.permissions?.EDIT_ISSUES?.havePermission === true;
  if (!ok) throw new Error('You need permission to edit this work item to act on its guardrails');
  return issue;
}

/** The people whose work this is: they can't sign off a sev-1 guardrail on it (house rule). */
const causedBy = (issue: any): string[] =>
  [issue?.fields?.reporter?.accountId, issue?.fields?.assignee?.accountId].filter((x): x is string => typeof x === 'string');

/** Shown instead of alerts on an issue outside the admin's scope. Nothing about the issue is read. */
const outOfScope = (issueKey: string) => ({
  issueKey, checkedAt: new Date().toISOString(), alerts: [], outOfScope: { project: projectOfIssueKey(issueKey) },
});

type Person = { name: string; avatarUrl?: string };

async function people(ps: Precedent[]): Promise<Map<string, Person[]>> {
  // Names written in the content win (deciders aren't always accounts). Otherwise look the accounts up.
  const ids = [...new Set(ps.filter((p) => !p.deciderNames.length).flatMap((p) => p.decidedBy))].slice(0, 20);
  const users = new Map<string, Person>();
  await Promise.all(ids.map(async (id) => {
    const res = await api.asApp().requestJira(route`/rest/api/3/user?accountId=${id}`);
    if (res.ok) {
      const u = await res.json();
      users.set(id, { name: u.displayName, avatarUrl: u.avatarUrls?.['48x48'] });
    }
  }));
  return new Map(ps.map((p) => [p.id, p.deciderNames.length ? p.deciderNames.map((name) => ({ name })) : p.decidedBy.map((id) => users.get(id)).filter((x): x is Person => !!x)]));
}

async function panelData(issueKey: string, context: unknown) {
  const accountId: string | undefined = (context as any)?.accountId;
  const [alerts, approvers] = [(await checkIssue(issueKey)) ?? [], await loadApprovers()];
  const ledger = ledgerStore();
  const ids = [...new Set(alerts.flatMap((a) => [a.precedentId, ...(a.supporting ?? []).map((s) => s.precedentId)]))];
  const stored = (await Promise.all(ids.map((id) => ledger.get(id)))).filter((p): p is Precedent => !!p);
  // Only evidence the viewer can open themselves: the ledger was built as the app.
  const precedents = await userVisibility()(stored);
  const byId = new Map(precedents.map((p) => [p.id, p]));
  const deciders = await people(precedents);
  // Teamwork Graph goals the work behind each alert supports. Optional: {} when TWG is off or fails.
  const goals = await goalsFor(
    alerts.filter((a) => byId.has(a.precedentId)).map((a) => ({
      id: a.precedentId,
      ps: [a.precedentId, ...(a.supporting ?? []).map((s) => s.precedentId)].map((id) => byId.get(id)).filter((p): p is Precedent => !!p),
    })),
    { ...twgFor(context), getIssue: issueAsUser },
  );
  // Guardrails merged per card from what the viewer may see (lead + supporting).
  const guardrails = new Map(await Promise.all(alerts.filter((a) => byId.has(a.precedentId)).map(async (a) => [a.id, await alertGuardrail(a, async (id) => byId.get(id))] as const)));
  // liveKey: the opaque id the panel matches against Realtime pings (see forge/writeback.ts).
  return { ...panelView({ issueKey, alerts, byId, guardrails, deciders, goals, approvers, accountId }), liveKey: liveKeyOf(issueKey) };
}

const resolver = new Resolver();

resolver.define('getPanel', async (req) => {
  const key = issueKeyOf(req);
  if (!issueInScope(await loadScope(), key)) return outOfScope(key);
  await userCanSee(key);
  return panelData(key, req.context);
});

resolver.define('setAlertState', async (req) => {
  const key = issueKeyOf(req);
  if (!issueInScope(await loadScope(), key)) throw new Error('This work item is outside the projects Never Twice reads');
  const issue = await userCanEdit(key);
  const { group, state, note } = (req.payload ?? {}) as { group?: string; state?: string; note?: string };
  if (!group || !['acknowledged', 'dismissed', 'open'].includes(state ?? '')) throw new Error('Unknown action');
  const id = alertId(key, group);
  const alert = await alertStore().get(id);
  if (!alert || alert.issueKey !== key) throw new Error('Alert not found on this issue');
  const action = state === 'acknowledged' ? 'acknowledge' : state === 'dismissed' ? 'dismiss' : 'reopen';
  const reason = typeof note === 'string' ? note.trim() : '';
  // Identity only from the invocation context; the payload says what, never who.
  const ok = authorize(action, { actorId: req.context.accountId, approvers: await loadApprovers(), guardrail: await alertGuardrail(alert), reason, causedBy: causedBy(issue) });
  if (!ok.ok) throw new Error(ok.error);
  const name = await myName();
  const saved = reason.slice(0, 500) || (action === 'dismiss' ? 'Not relevant' : '');
  await setState(alertStore(), key, id, state as 'acknowledged' | 'dismissed' | 'open', req.context.accountId!, saved, undefined, { role: ok.role, name });
  await logActivity(newEvent({
    type: action === 'acknowledge' ? 'acknowledged' : action === 'dismiss' ? 'dismissed' : 'reopened',
    issueKey: key, alertId: id, alertType: alert.type, precedentIds: precedentIdsOf(alert), by: req.context.accountId!,
    ...(name ? { name } : {}), ...(ok.role ? { role: ok.role } : {}), ...(saved && action !== 'reopen' ? { reason: saved } : {}),
  }));
  return panelData(key, req.context);
});

resolver.define('overrideAlert', async (req) => {
  const key = issueKeyOf(req);
  if (!issueInScope(await loadScope(), key)) throw new Error('This work item is outside the projects Never Twice reads');
  const issue = await userCanEdit(key);
  const { group, statement, rationale } = (req.payload ?? {}) as { group?: string; statement?: string; rationale?: string };
  if (!group || typeof statement !== 'string') throw new Error('Write the new decision first');
  const t0 = Date.now();
  const existing = await alertStore().get(alertId(key, group));
  if (!existing || existing.issueKey !== key) throw new Error('Alert not found on this issue');
  const ok = authorize('override', {
    actorId: req.context.accountId, approvers: await loadApprovers(), guardrail: await alertGuardrail(existing), reason: typeof rationale === 'string' ? rationale : '',
    causedBy: causedBy(issue),
  });
  if (!ok.ok) throw new Error(ok.error);
  const displayName = await myName();
  const site = await forgeClient().siteUrl();
  const adr = await withIndexing(async (ledger) => {
    const r = await overrideAlert(
      { alerts: alertStore(), ledger },
      { key, url: `${site}/browse/${key}`, summary: issue.fields?.summary ?? '', projectKey: issue.fields?.project?.key ?? key.split('-')[0], components: (issue.fields?.components ?? []).map((c: any) => c.name) },
      alertId(key, group),
      { statement, rationale: typeof rationale === 'string' ? rationale.slice(0, 2000) : undefined },
      { accountId: req.context.accountId!, displayName, role: ok.role },
    );
    // The decision is saved; the ADR page is a bonus that must not fail the override.
    return publishAdr(
      { decision: r.decision, superseded: [r.superseded], issue: { key, url: `${site}/browse/${key}`, summary: issue.fields?.summary ?? '' }, deciderName: displayName },
      { ledger, writer: adrWriterAsUser(site), known: () => ledgerStore().listAll(), spaceKey: await adrSpaceFor(key) },
    );
  });
  await logActivity(newEvent({
    type: 'overridden', issueKey: key, alertId: existing.id, alertType: existing.type, precedentIds: precedentIdsOf(existing),
    by: req.context.accountId!, ...(displayName ? { name: displayName } : {}), ...(ok.role ? { role: ok.role } : {}),
    note: statement.slice(0, 1000), ...(typeof rationale === 'string' && rationale.trim() ? { reason: rationale.trim().slice(0, 1000) } : {}),
  }));
  if (!adr.ok) console.warn(`override ${key}: no ADR page`, adr.reason);
  const data = { ...(await panelData(key, req.context)), adr: adr.ok ? { ref: adr.ref, url: adr.url } : { error: adr.reason } };
  console.log(`override ${key} ${group}`, `ms=${Date.now() - t0}`);
  return data;
});

resolver.define('requestSignoff', async (req) => {
  const key = issueKeyOf(req);
  if (!issueInScope(await loadScope(), key)) throw new Error('This work item is outside the projects Never Twice reads');
  await userCanSee(key);
  const { group } = (req.payload ?? {}) as { group?: string };
  if (!group) throw new Error('Unknown alert');
  const id = alertId(key, group);
  const alert = await alertStore().get(id);
  if (!alert || alert.issueKey !== key) throw new Error('Alert not found on this issue');
  if (alert.state !== 'open') throw new Error('Only open alerts need sign-off');
  const approvers = await loadApprovers();
  if (!approvers.length) throw new Error('No approvers are set yet. An admin can add them in Never Twice settings.');
  const g = await alertGuardrail(alert);
  // Posted as the person asking (asUser), so the comment is theirs and Jira's permissions apply.
  const body = signoffComment({ approvers, ref: g?.incident ?? group, verdict: alert.verdict, issueKey: key });
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${key}/comment`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ body }),
  });
  if (!res.ok) throw new Error('Couldn’t post the sign-off request. Check you can comment on this issue.');
  const comment = await res.json();
  await recordSignoffRequest(alertStore(), key, id, req.context.accountId!, comment?.id ? String(comment.id) : undefined);
  await logActivity(newEvent({ type: 'signoff-requested', issueKey: key, alertId: id, alertType: alert.type, precedentIds: precedentIdsOf(alert), by: req.context.accountId! }));
  return panelData(key, req.context);
});

resolver.define('getLedgerStats', async (req) => {
  await adminOnly(req);
  const all = await ledgerStore().listAll();
  const count = (f: (p: (typeof all)[number]) => string) =>
    all.reduce<Record<string, number>>((m, p) => ((m[f(p)] = (m[f(p)] ?? 0) + 1), m), {});
  return {
    total: all.length,
    byKind: count((p) => p.kind),
    byStatus: count((p) => p.status),
    bySourceType: count((p) => p.source.type),
    bySource: count((p) => (p.source.type === 'confluence' ? `space:${p.scope.spaceKeys[0] ?? '?'}` : `project:${p.scope.projectKeys[0] ?? '?'}`)),
    sources: new Set(all.map(sourceKeyOf)).size,
    status: (await kvs.get<RescanStatus>(STATUS_KEY)) ?? null,
  };
});

// ---------- Never Twice HQ (global page) ----------

resolver.define('getHq', async () => {
  const [alerts, all] = await Promise.all([new KvsAlertStore().listAll(), ledgerStore().listAll()]);
  // Counts are aggregate; the recent list names issues and decisions, so it shows only what the viewer can open.
  const canSeeIssue = issueVisibility();
  const recent = [];
  for (const a of recentAlerts(alerts, 20)) {
    if (recent.length >= 8) break;
    if (!(await canSeeIssue(a.issueKey))) continue;
    const p = all.find((x) => x.id === a.precedentId);
    recent.push({ issueKey: a.issueKey, type: a.type, state: a.state, verdict: a.verdict, at: a.createdAt, ref: p ? refOf(p) : undefined });
  }
  const count = (f: (p: Precedent) => string) => all.reduce<Record<string, number>>((m, p) => ((m[f(p)] = (m[f(p)] ?? 0) + 1), m), {});
  return {
    alerts: alertStats(alerts),
    recent,
    ledger: { total: all.length, byKind: count((p) => p.kind), byStatus: count((p) => p.status) },
    facets: facets(await userVisibility()(all)),
    siteUrl: await forgeClient().siteUrl(),
  };
});

resolver.define('getGuardrails', async () => {
  const h = await visibleHistory();
  return { rows: guardrailRows(h.precedents, h.alerts, h.events), siteUrl: await forgeClient().siteUrl() };
});

resolver.define('getActivity', async () => {
  const h = await visibleHistory();
  return { rows: activityRows(h.events, h.precedents), siteUrl: await forgeClient().siteUrl() };
});

/** The Incident Desk dashboard gadget: only what the viewer can open, like HQ. */
resolver.define('getDesk', async () => {
  const h = await visibleHistory();
  return { ...incidentDesk(h.alerts, h.events, h.precedents), siteUrl: await forgeClient().siteUrl() };
});

/** Related work and people for one guardrail: ledger first, Teamwork Graph added and labelled. Loaded when a row is opened. */
resolver.define('getGuardrailContext', async (req) => {
  const ref = typeof (req.payload as any)?.ref === 'string' ? (req.payload as any).ref.trim().slice(0, 120) : '';
  if (!ref) throw new Error('Pick a guardrail');
  const ps = (await userVisibility()(await ledgerStore().listAll())).filter((p) => docOf(p) === ref);
  if (!ps.length) return { ref, relatedWork: [], people: [], teamworkGraph: 'off' };
  return { ref, ...(await guardrailContext(ps, { ...twgFor(req.context), getIssue: issueAsUser, siteUrl: await forgeClient().siteUrl() })) };
});

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Evidence pack for one guardrail ({ ref }) or a date range ({ from, to } as YYYY-MM-DD, inclusive). */
resolver.define('exportEvidence', async (req) => {
  const p = (req.payload ?? {}) as { ref?: unknown; from?: unknown; to?: unknown };
  let scope: PackScope;
  if (typeof p.ref === 'string' && p.ref.trim()) {
    scope = { kind: 'guardrail', ref: p.ref.trim().slice(0, 120) };
  } else if (typeof p.from === 'string' && typeof p.to === 'string' && DAY.test(p.from) && DAY.test(p.to) && p.from <= p.to) {
    scope = { kind: 'range', from: `${p.from}T00:00:00.000Z`, to: `${p.to}T23:59:59.999Z` };
  } else {
    throw new Error('Pick a guardrail, or a start and end date');
  }
  if (!req.context.accountId) throw new Error('Sign in to export an evidence pack');
  const h = await visibleHistory();
  const pack = buildPack({
    scope, precedents: h.precedents, alerts: h.alerts, events: h.events,
    site: await forgeClient().siteUrl(), generatedBy: { accountId: req.context.accountId, ...(await myName().then((n) => (n ? { name: n } : {}))) },
  });
  const stem = `never-twice-evidence-${scope.kind === 'guardrail' ? scope.ref.replace(/[^\w.-]+/g, '_') : `${p.from}_to_${p.to}`}`;
  console.log(`evidence pack ${scope.kind} guardrails=${pack.data.guardrails.length}`);
  return { stem, json: JSON.stringify(pack, null, 2) + '\n', markdown: markdownFile(pack), sha256: pack.sha256, guardrails: pack.data.guardrails.length };
});

resolver.define('browseLedger', async (req) => {
  const f = parseFilter(req.payload);
  let ps: Precedent[];
  if (f.query) {
    const deps = { engine: makeEngineDeps(), ledger: ledgerStore(), settings: await loadSettings(), visible: userVisibility(), getIssue: issueAsUser, getComments: async () => [] };
    ps = (await rank(f.query, deps, { statuses: ['active', 'superseded', 'revoked'], limit: 100, min: 0.25 })).map((r) => r.precedent);
  } else {
    ps = await userVisibility()(await ledgerStore().listAll());
  }
  const rows = browse(ps, f);
  // A query keeps its relevance order; browsing is newest first.
  if (f.query) {
    const order = new Map(ps.map((p, i) => [p.id, i]));
    rows.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  }
  return { rows, total: rows.length };
});

// ---------- Decision Timeline (Confluence macro) ----------

resolver.define('getTimeline', async (req) => {
  // The topic comes from the macro's saved config, not the page script.
  const topic = (req.context as any)?.extension?.config?.topic;
  if (typeof topic !== 'string' || !topic.trim()) return { topic: '', found: 0, timeline: [] };
  const { twg, cloudId } = twgFor(req.context);
  return explainWhy({ topic }, {
    engine: makeEngineDeps(), ledger: ledgerStore(), settings: await loadSettings(),
    visible: userVisibility(), getIssue: issueAsUser, getComments: async () => [], twg, cloudId,
  });
});

/**
 * Settings resolvers: called from the admin page AND by a Jira administrator. The module key alone
 * says where the call came from, not who made it, so the caller's global permission is checked too.
 */
async function adminOnly(req: Request) {
  if (req.context.moduleKey !== ADMIN_MODULE) throw new Error('Only available on the Never Twice settings page');
  const res = await api.asUser().requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`, { headers: { Accept: 'application/json' } });
  if (!res.ok || (await res.json())?.permissions?.ADMINISTER?.havePermission !== true) throw new Error('Only Jira administrators can change Never Twice settings');
}

resolver.define('getSettings', async (req) => {
  await adminOnly(req);
  return loadSettings();
});

resolver.define('saveSettings', async (req) => {
  await adminOnly(req);
  return saveSettings(req.payload);
});

resolver.define('getScope', async (req) => {
  await adminOnly(req);
  return loadScope();
});

resolver.define('saveScope', async (req) => {
  await adminOnly(req);
  return saveScope(req.payload);
});

resolver.define('getApprovers', async (req) => {
  await adminOnly(req);
  return loadApprovers();
});

/** User search for the approver picker, as the admin (asUser), so only people they can see come back. */
resolver.define('searchUsers', async (req) => {
  await adminOnly(req);
  const query = String((req.payload as { query?: unknown })?.query ?? '').trim().slice(0, 100);
  if (query.length < 2) return [];
  const res = await api.asUser().requestJira(route`/rest/api/3/user/search?query=${query}&maxResults=8`, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error('Couldn’t search users just now');
  const users = (await res.json()) as { accountId: string; accountType?: string; displayName?: string; active?: boolean }[];
  return users.filter((u) => u.accountType === 'atlassian' && u.active !== false).map((u) => ({ accountId: u.accountId, name: u.displayName ?? u.accountId }));
});

resolver.define('saveApprovers', async (req) => {
  await adminOnly(req);
  return saveApprovers(req.payload);
});

resolver.define('getProtectedPaths', async (req) => {
  await adminOnly(req);
  return loadProtectedPaths();
});

resolver.define('saveProtectedPaths', async (req) => {
  await adminOnly(req);
  return saveProtectedPaths((req.payload as { globs?: unknown })?.globs);
});

/** .nevertwice/guardrails.json for the Bitbucket merge check: active guardrails the admin can open. */
resolver.define('exportGuardrails', async (req) => {
  await adminOnly(req);
  const [all, approvers, protectedPaths, site] = await Promise.all([ledgerStore().listAll(), loadApprovers(), loadProtectedPaths(), forgeClient().siteUrl()]);
  return guardrailsFromLedger(await userVisibility()(all), { site, approvers, protectedPaths });
});

resolver.define('getDemo', async (req) => {
  await adminOnly(req);
  return { state: await loadDemoState(), size: DEMO_SIZE, ...(demoResetEnabled() ? { reset: (await loadResetStatus()) ?? { state: 'idle' } } : {}) };
});

/** Development only: the button exists only where NT_DEMO_RESET=on, and the job checks again. */
resolver.define('resetDemoTakes', async (req) => {
  await adminOnly(req);
  if (!demoResetEnabled()) throw new Error('Demo reset is off in this environment');
  const prev = await loadResetStatus();
  if (prev && ['queued', 'running'].includes(prev.state) && Date.now() - Date.parse(prev.startedAt) < 20 * 60_000) return { reset: prev };
  const status = { state: 'queued' as const, startedAt: new Date().toISOString() };
  await saveResetStatus(status);
  await new Queue({ key: RESCAN_QUEUE }).push({ body: { reset: true } });
  return { reset: status };
});

resolver.define('loadDemoCompany', async (req) => {
  await adminOnly(req);
  const target = parseTarget(req.payload);
  const prev = await loadDemoState();
  if (prev && ['queued', 'loading', 'clearing'].includes(prev.state) && Date.now() - Date.parse(prev.startedAt ?? '') < 20 * 60_000) return { state: prev, size: DEMO_SIZE };
  try {
    await preflight(forgeDemoClient(), target);
  } catch (e) {
    throw new Error(e instanceof DemoError ? e.message : 'Couldn’t check that project and space just now');
  }
  // A re-run into the same place resumes; a new place starts a fresh record.
  const same = prev && prev.projectKey === target.projectKey && prev.spaceKey === target.spaceKey && prev.state !== 'cleared';
  const s = { ...(same ? prev! : freshState(target)), state: 'queued' as const, startedAt: new Date().toISOString() };
  await saveDemoState(s);
  await new Queue({ key: RESCAN_QUEUE }).push({ body: { demo: 'load' } });
  return { state: s, size: DEMO_SIZE };
});

resolver.define('clearDemoCompany', async (req) => {
  await adminOnly(req);
  const s = await loadDemoState();
  if (!s || s.state === 'cleared') throw new Error('There is no demo company to clear');
  await saveDemoState({ ...s, state: 'clearing', startedAt: new Date().toISOString() });
  await new Queue({ key: RESCAN_QUEUE }).push({ body: { demo: 'clear' } });
  return { state: await loadDemoState(), size: DEMO_SIZE };
});

resolver.define('startRescan', async (req) => {
  await adminOnly(req);
  const current = await kvs.get<RescanStatus>(STATUS_KEY);
  // A consumer killed at its 900 s timeout never writes 'failed', so a stale run doesn't block a new one.
  const since = Date.parse(current?.startedAt ?? current?.queuedAt ?? '') || 0;
  const busy = (current?.state === 'queued' || current?.state === 'running') && Date.now() - since < 20 * 60_000;
  if (busy) return current;
  const status: RescanStatus = { state: 'queued', trigger: 'manual', queuedAt: new Date().toISOString() };
  await setStatus(status);
  await new Queue({ key: RESCAN_QUEUE }).push({ body: { trigger: 'manual' } });
  return status;
});

export const handler = resolver.getDefinitions();

/** Display name of the caller, for the record. Identity itself is always context.accountId. */
// ---------- Jira workflow gate (jira:workflowValidator) ----------

async function statusCategory(statusId: string): Promise<string | undefined> {
  const res = await api.asApp().requestJira(route`/rest/api/3/status/${statusId}`, { headers: { Accept: 'application/json' } });
  return res.ok ? (await res.json())?.statusCategory?.key : undefined;
}

/**
 * Blocks a transition to an In Progress- or Done-category status while the issue has an open
 * repeat-incident or conflict alert. Re-checks the issue first, so a transition right after creation
 * (before the trigger has run) is still caught. House rule: Never Twice never blocks work because
 * of its own failure; on any error the transition is allowed and the error is logged.
 */
export async function validateTransition(args: any) {
  const t0 = Date.now();
  const key: string | undefined = args?.issue?.key;
  const to: string | undefined = args?.transition?.to?.id;
  try {
    if (!key || !to) return { result: true };
    const category = await statusCategory(String(to));
    if (!category || !GATED_CATEGORIES.has(category)) return { result: true };
    if (!issueInScope(await loadScope(), key)) return { result: true };
    const [alerts, approvers] = await Promise.all([checkIssue(key), loadApprovers()]);
    const view: GateAlert[] = await Promise.all((alerts ?? []).map(async (a) => {
      const g = await alertGuardrail(a);
      return { type: a.type, state: a.state, ref: g?.incident ?? a.id.slice(a.id.indexOf('#') + 1), verdict: a.verdict, needsSignoff: needsSignoff(g, approvers), roles: rolesOf(approvers) };
    }));
    const out = gateDecision(category, view);
    if (!out.result) {
      for (const a of (alerts ?? []).filter((x) => x.state === 'open' && x.type !== 'related')) {
        await logActivity(newEvent({ type: 'gate-blocked', issueKey: key, alertId: a.id, alertType: a.type, precedentIds: precedentIdsOf(a), note: category, ...(args?.user?.accountId ? { by: String(args.user.accountId) } : {}) }));
      }
    }
    console.log(`gate ${key} -> ${category}: ${out.result ? 'allowed' : 'blocked'}`, `ms=${Date.now() - t0}`);
    return out;
  } catch (e) {
    console.error(`gate ${key} failed open`, e);
    return { result: true };
  }
}

// ---------- Rovo actions (also the MCP tools) ----------

export { checkDiffAction, checkPrecedentAction, explainWhyAction, prepareEvidenceAction, recordDecisionAction, searchDecisionsAction, whoKnowsAction } from './actions/forge';
