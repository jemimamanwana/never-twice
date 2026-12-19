// Bugs found on the dev site, 19 Dec 2026, with the demo company loaded next to the real Kopano Pay:
// 1. An override on a demo work item (KPDEMO-41) merged the real and demo INC-12 into one card, wrote
//    its ADR into the real space (KPENG), and could retire the real guardrail.
// 2. The demo's INC-12 incident issue (KPDEMO-1) alerted that it would repeat INC-12: itself.
// 3. HQ counted 0 gate blocks: the activity log was read from a year-2000 start, capped at 240 months.
import { overrideAlert, MemoryAlertStore, type StoredAlert } from '../src/alerts/service';
import { linkToPage, placeAdr } from '../src/adr/page';
import { ACTIVITY_EPOCH, monthPrefixes } from '../src/activity/log';
import { alertsCiting, planDemoClear, demoScopeOf, isDemoIssue, isDemoPrecedent, sameSide } from '../src/demo/scope';
import { planRestore } from '../src/demo/reset';
import type { DemoState } from '../src/demo/load';
import { checkWorkItem, ownIncidentOf, type EngineDeps, type WorkItem } from '../src/engine/engine';
import { MemoryKeyValue, ShardedIndexStore } from '../src/engine/indexStore';
import { DEFAULT_SETTINGS } from '../src/engine/settings';
import { extractConfluencePage } from '../src/ingest/confluence';
import { extractJiraIssue } from '../src/ingest/jira';
import { upsertSource } from '../src/ledger/ingest';
import { IndexingStore } from '../src/ledger/indexingStore';
import { MemoryStore, sourceKeyOf } from '../src/ledger/store';
import type { Precedent } from '../src/shared/types';
import { demoCases } from '../scripts/seed/eval';
import { EVAL_NOW, workItem } from './fixtures/engine';
import { allSeedIssues, seedPages } from './fixtures/seed';

const SITE_STATEMENT = 'Payment retries are permitted only through the server using a persistent idempotency key. Client-side automatic retries remain prohibited.';
const demoKey = (k: string) => k.replace(/^PAY-/, 'KPDEMO-');
const demoPageId = (id: string) => `9${id}`;

/** The real Kopano Pay (KPENG, PAY) and the demo company's copy (KPDEMO), in one ledger, as on the site. */
async function twoCompanies() {
  const ledger = new MemoryStore();
  const indexing = new IndexingStore(ledger);
  const at = '2026-12-06T10:00:00.000Z';
  const state: DemoState = { projectKey: 'KPDEMO', spaceKey: 'KPDEMO', state: 'loaded', issues: {}, comments: {}, pages: {}, runs: [] };
  for (const pg of seedPages()) {
    await upsertSource(indexing, `confluence:${pg.id}`, extractConfluencePage(pg), at);
    const copy = { ...pg, id: demoPageId(pg.id), spaceKey: 'KPDEMO' };
    await upsertSource(indexing, `confluence:${copy.id}`, extractConfluencePage(copy), at);
    state.pages[pg.title] = copy.id;
  }
  for (const { issue, comments } of allSeedIssues()) {
    await upsertSource(indexing, `jira:${issue.key}`, extractJiraIssue(issue, comments), at);
    const copy = { ...issue, key: demoKey(issue.key), projectKey: 'KPDEMO', url: issue.url.replace(issue.key, demoKey(issue.key)) };
    await upsertSource(indexing, `jira:${copy.key}`, extractJiraIssue(copy, comments), at);
    state.issues[issue.key] = copy.key;
  }
  const index = new ShardedIndexStore(new MemoryKeyValue());
  await index.apply(indexing.takeChanges());
  const d = demoScopeOf(state);
  const depsFor = (issueKey: string): EngineDeps => ({
    loadIndex: (t) => index.loadFor(t),
    getPrecedent: async (id) => {
      const p = await ledger.get(id);
      return p && sameSide(d, issueKey, p) ? p : undefined;
    },
  });
  /** As the app ran before the fix: one ledger for both companies. */
  const unsealed: EngineDeps = { loadIndex: (t) => index.loadFor(t), getPrecedent: (id) => ledger.get(id) };
  /** Writes through the index, as overrides do in production. */
  const write = async (ps: Precedent[]) => {
    for (const p of ps) await indexing.put(p);
    await index.apply(indexing.takeChanges());
  };
  return { ledger, state, d, depsFor, unsealed, write };
}

const retry = (key: string, projectKey: string): WorkItem => ({ ...workItem(demoCases.find((c) => c.id === 'demo-retry')! as any), key, projectKey });
const idsOf = (m: { precedent: Precedent; supporting?: { precedent: Precedent }[] }) => [m.precedent, ...(m.supporting ?? []).map((s) => s.precedent)];

describe('bug 1: the demo company is sealed off from the real one', () => {
  it('checks a demo work item only against demo guardrails, lead and supporting evidence alike', async () => {
    const { d, depsFor } = await twoCompanies();
    const ms = await checkWorkItem(retry('KPDEMO-41', 'KPDEMO'), depsFor('KPDEMO-41'), DEFAULT_SETTINGS, EVAL_NOW);
    expect(ms.map((m) => [m.type, m.precedent.docRef])).toEqual([['repeat-incident', 'INC-12'], ['conflict', 'ADR-007']]);
    for (const p of ms.flatMap(idsOf)) expect(isDemoPrecedent(d, p)).toBe(true);
  });

  it('checks real work only against real guardrails', async () => {
    const { d, depsFor } = await twoCompanies();
    const ms = await checkWorkItem(retry('PAY-41', 'PAY'), depsFor('PAY-41'), DEFAULT_SETTINGS, EVAL_NOW);
    expect(ms.map((m) => m.precedent.docRef)).toEqual(['INC-12', 'ADR-007']);
    for (const p of ms.flatMap(idsOf)) expect(isDemoPrecedent(d, p)).toBe(false);
  });

  it('an override on demo work retires only the demo copy; the real INC-12 still alerts on PAY-41', async () => {
    const { ledger, depsFor } = await twoCompanies();
    const [inc] = await checkWorkItem(retry('KPDEMO-41', 'KPDEMO'), depsFor('KPDEMO-41'), DEFAULT_SETTINGS, EVAL_NOW);
    const alerts = new MemoryAlertStore();
    const a: StoredAlert = {
      id: 'KPDEMO-41#INC-12', issueKey: 'KPDEMO-41', precedentId: inc!.precedent.id, type: inc!.type, score: inc!.score, reasons: [], state: 'open',
      supporting: inc!.supporting?.map((s) => ({ precedentId: s.precedent.id, type: s.type, reasons: [] })), createdAt: '', updatedAt: '',
    };
    await alerts.put(a);
    await overrideAlert({ alerts, ledger }, { key: 'KPDEMO-41', url: 'u', summary: 's', projectKey: 'KPDEMO', components: [] }, a.id,
      { statement: 'Gateway retries reuse the idempotency key.', rationale: 'Controlled demo approval with a reason.' }, { accountId: 'acc-approver' });
    const after = await checkWorkItem(retry('PAY-41', 'PAY'), depsFor('PAY-41'), DEFAULT_SETTINGS, EVAL_NOW);
    expect(after[0]).toMatchObject({ type: 'repeat-incident', precedent: { docRef: 'INC-12', status: 'active' } });
    expect(after[0]!.supporting?.length).toBe(1);
  });

  it('without a target space, an ADR for a Jira-only incident falls back to the team’s ADR space: why demo work names its own', async () => {
    const { ledger, d } = await twoCompanies();
    const all = [...ledger.items.values()];
    const demoIncident = all.find((p) => sourceKeyOf(p) === 'jira:KPDEMO-1' && p.guardrail)!;
    expect(placeAdr([demoIncident], all)?.spaceKey).toBe('KPENG');
    expect(placeAdr([demoIncident], all, d!.spaceKey)?.spaceKey).toBe('KPDEMO');
    expect(isDemoIssue(d, 'KPDEMO-41')).toBe(true);
    expect(isDemoIssue(d, 'PAY-41')).toBe(false);
  });

  it('partitions nothing when no demo company is loaded, or after it is cleared', () => {
    expect(demoScopeOf(null)).toBeNull();
    expect(demoScopeOf({ projectKey: 'KPDEMO', spaceKey: 'KPDEMO', state: 'cleared', issues: {}, comments: {}, pages: {}, runs: [] })).toBeNull();
  });
});

describe('Clear demo and the demo reset undo demo-made decisions', () => {
  /** The site as it was after the bug: a decision made on KPDEMO-41 that retired the REAL INC-12. */
  async function leaked() {
    const t = await twoCompanies();
    const all = [...t.ledger.items.values()];
    const real = all.find((p) => sourceKeyOf(p) === 'jira:PAY-1' && p.guardrail)!;
    const alerts = new MemoryAlertStore();
    const a: StoredAlert = { id: 'KPDEMO-41#INC-12', issueKey: 'KPDEMO-41', precedentId: real.id, type: 'repeat-incident', score: 0.9, reasons: [], state: 'open', createdAt: '', updatedAt: '' };
    await alerts.put(a);
    // Word for word as ADR-016 reads on the site.
    const r = await overrideAlert({ alerts, ledger: t.ledger }, { key: 'KPDEMO-41', url: 'u', summary: 'Add automatic retry for failed card payments on timeout', projectKey: 'KPDEMO', components: [] }, a.id,
      { statement: SITE_STATEMENT, rationale: 'Controlled demo approval to verify the governance and audit workflow. Idempotency controls must prevent duplicate customer charges.' }, { accountId: 'acc-approver' });
    const adr16 = linkToPage(r.decision, 'ADR-016', { url: 'https://x.atlassian.net/wiki/spaces/KPENG/pages/5668884/ADR-016', title: 'ADR-016' }, r.decision.updatedAt);
    await t.write([adr16, (await t.ledger.get(real.id))!]);
    return { ...t, real, decision: adr16 };
  }

  it('Clear demo removes the decision made on KPDEMO-41 and its ADR page, and makes the real INC-12 active again', async () => {
    const { ledger, d, real, decision } = await leaked();
    expect((await ledger.get(real.id))!.status).toBe('superseded');
    const plan = planDemoClear([...ledger.items.values()], d);
    expect(plan.remove.map((p) => p.id)).toEqual([decision.id]);
    expect(plan.restore.map((p) => [p.id, p.status])).toEqual([[real.id, 'active']]);
    expect(plan.pages).toEqual(['5668884']);
  });

  // As reported: "PAY-41 now shows 3 guardrails (1 repeat + 2 conflicts) instead of 2".

  it('reproduces the leak: unsealed, the demo-made ADR-016 is a third card on PAY-41', async () => {
    const r = await leaked();
    const before = await checkWorkItem(retry('PAY-41', 'PAY'), r.unsealed, DEFAULT_SETTINGS, EVAL_NOW);
    expect(before.map((m) => [m.type, m.precedent.docRef, sourceKeyOf(m.precedent)])).toEqual([
      ['repeat-incident', 'INC-12', 'jira:KPDEMO-1'], // the demo copy led the real PAY-41's card
      ['conflict', 'ADR-007', 'confluence:1000'],
      ['conflict', 'ADR-016', 'manual:KPDEMO-41'],
    ]);
  });

  it('sealed, PAY-41 shows exactly INC-12 + ADR-007 even while ADR-016 is still in the ledger', async () => {
    const r = await leaked();
    const ms = await checkWorkItem(retry('PAY-41', 'PAY'), r.depsFor('PAY-41'), DEFAULT_SETTINGS, EVAL_NOW);
    expect(ms.map((m) => [m.type, m.precedent.docRef])).toEqual([['repeat-incident', 'INC-12'], ['conflict', 'ADR-007']]);
  });

  it('Clear demo deletes every card citing ADR-016, on any work item and in any state', async () => {
    const { decision } = await leaked();
    const card = (id: string, issueKey: string, precedentId: string, state: StoredAlert['state'], supporting?: string): StoredAlert => ({
      id, issueKey, precedentId, type: 'conflict', score: 0.5, reasons: [], state, createdAt: '', updatedAt: '',
      ...(supporting ? { supporting: [{ precedentId: supporting, type: 'conflict' as const, reasons: [] }] } : {}),
    });
    const alerts = [
      card('PAY-41#ADR-016', 'PAY-41', decision.id, 'acknowledged'),
      card('PAY-41#ADR-007', 'PAY-41', 'p-adr7', 'open'),
      card('PAY-41#INC-12', 'PAY-41', 'p-inc12', 'open', 'p-inc12-thread'),
      card('PAY-9#X', 'PAY-9', 'p-x', 'open', decision.id),
    ];
    expect(alertsCiting(alerts, [decision]).map((a) => a.id)).toEqual(['PAY-41#ADR-016', 'PAY-9#X']);
    expect(alertsCiting(alerts, [])).toEqual([]);
  });

  it('the reset leaves PAY-41 with exactly INC-12 + ADR-007: it removes ADR-016 and the re-check finds the two', async () => {
    const r = await leaked();
    const plan = planRestore([...r.ledger.items.values()]);
    expect(plan.remove.map((p) => p.docRef)).toEqual(['ADR-016']);
    for (const p of plan.remove) await r.ledger.delete(p.id);
    await r.write(plan.restore);
    const ms = await checkWorkItem(retry('PAY-41', 'PAY'), r.unsealed, DEFAULT_SETTINGS, EVAL_NOW);
    expect(ms.map((m) => [m.type, m.precedent.docRef])).toEqual([['repeat-incident', 'INC-12'], ['conflict', 'ADR-007']]);
    // and with the demo sealed off (or cleared, as the reset does next), both cards are the real ones
    const sealed = await checkWorkItem(retry('PAY-41', 'PAY'), r.depsFor('PAY-41'), DEFAULT_SETTINGS, EVAL_NOW);
    expect(sealed.map((m) => sourceKeyOf(m.precedent))).toEqual(['jira:PAY-1', 'confluence:1000']);
  });

  it('Clear demo never touches real decisions', async () => {
    const { ledger, d } = await twoCompanies();
    expect(planDemoClear([...ledger.items.values()], d)).toEqual({ remove: [], restore: [], pages: [] });
  });

  it('the demo reset restores the real INC-12 too', async () => {
    const { ledger, real } = await leaked();
    expect(planRestore([...ledger.items.values()]).restore.map((p) => p.id)).toContain(real.id);
  });
});

describe('bug 2: an incident never alerts against itself', () => {
  const incidentIssue = () => {
    const { issue } = allSeedIssues().find(({ issue }) => /^INC-12\b/.test(issue.summary))!;
    const text: string[] = [];
    const walk = (n: any) => { if (n?.text) text.push(n.text); (n?.content ?? []).forEach(walk); };
    walk(issue.description);
    return { issue, description: text.join('\n') };
  };

  it('reads the incident a work item records from its summary', () => {
    expect(ownIncidentOf({ summary: 'INC-12: Duplicate card charges' })).toBe('INC-12');
    expect(ownIncidentOf({ summary: 'Add retry for INC-12 follow-up' })).toBeUndefined();
  });

  it('the demo copy of the INC-12 issue raises no INC-12 alert, from either copy', async () => {
    const { depsFor } = await twoCompanies();
    const { issue, description } = incidentIssue();
    for (const [key, projectKey] of [['KPDEMO-1', 'KPDEMO'], ['PAY-1', 'PAY']] as const) {
      const item: WorkItem = { key, projectKey, summary: issue.summary, description, labels: issue.labels, components: issue.components, linkedIssueKeys: [] };
      for (const deps of [depsFor(key), depsFor('UNSCOPED-1')]) {
        const ms = await checkWorkItem(item, deps, DEFAULT_SETTINGS, EVAL_NOW);
        expect(ms.flatMap(idsOf).filter((p) => p.docRef === 'INC-12' || p.guardrail?.incident === 'INC-12')).toEqual([]);
      }
    }
  });
});

describe('bug 3: gate blocks are read back from the activity log', () => {
  it('reads this month when asked for everything since 2000 (it used to stop at 2019)', () => {
    const ps = monthPrefixes('2000-01-01T00:00:00.000Z', '2026-12-20T00:00:00.000Z');
    expect(ps.at(-1)).toBe('act:2026-12');
    expect(ps.length).toBe(240);
  });

  it('starts default reads at the epoch, a handful of months instead of 240 queries', () => {
    expect(monthPrefixes(ACTIVITY_EPOCH, '2026-12-20T00:00:00.000Z')).toEqual(['act:2026-11', 'act:2026-12']);
  });
});
