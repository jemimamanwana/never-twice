// Prompt 2B/2C: the Jira workflow gate and sign-off with authority.
import { MemoryAlertStore, overrideAlert, reconcile, recordSignoffRequest, setState, type StoredAlert } from '../src/alerts/service';
import { extractJiraIssue } from '../src/ingest/jira';
import { MemoryStore } from '../src/ledger/store';
import { isSignoffComment, signoffComment, SIGNOFF_MARKER } from '../src/signoff/comment';
import { gateDecision, type GateAlert } from '../src/signoff/gate';
import { authorize, needsSignoff, openSignoff, parseApprovers, rolesOf, type Approver } from '../src/signoff/policy';
import { panelView } from '../src/panel/view';
import { panel as panelCopy } from '../src/shared/copy';
import type { Guardrail, Precedent } from '../src/shared/types';
import { allSeedIssues } from './fixtures/seed';

const SEV1: Guardrail = { incident: 'INC-12', severity: 'sev-1', incidentTypes: ['duplicate-charge'], owner: { accountIds: [], names: [] }, triggerTerms: [] };
const SEV2: Guardrail = { ...SEV1, incident: 'INC-19', severity: 'sev-2' };
const APPROVERS: Approver[] = [
  { accountId: '557058:head-of-payments', role: 'Head of Payments', name: 'Lerato Nkosi' },
  { accountId: '557058:risk-compliance', role: 'Risk & Compliance' },
];
const REASON = 'Server-side retry with the same idempotency key; reviewed with Thandi.';

const repeat: GateAlert = { type: 'repeat-incident', state: 'open', ref: 'INC-12', verdict: 'This would repeat INC-12 (sev-1, duplicate charges to customers).' };
const conflict: GateAlert = { type: 'conflict', state: 'open', ref: 'ADR-007', verdict: 'This work goes against ADR-007, a decision the team already made.' };

describe('Jira workflow gate', () => {
  it('lets work move within To Do, whatever the alerts', () => {
    expect(gateDecision('new', [repeat, conflict])).toEqual({ result: true });
    expect(gateDecision(undefined, [repeat])).toEqual({ result: true });
  });

  it('blocks In Progress on an open repeat incident, naming it and how to resolve', () => {
    const r = gateDecision('indeterminate', [repeat]);
    expect(r.result).toBe(false);
    if (r.result) return;
    expect(r.errorMessage).toContain('This would repeat INC-12 (sev-1, duplicate charges to customers).');
    expect(r.errorMessage).toMatch(/acknowledge each alert with a reason, or override it with a new decision/);
  });

  it('blocks Done on an open conflict', () => {
    expect(gateDecision('done', [conflict]).result).toBe(false);
  });

  it('opens once every blocking alert is acknowledged, overridden or dismissed', () => {
    const handled = (['acknowledged', 'overridden', 'dismissed'] as const).map((state, i) => ({ ...(i % 2 ? conflict : repeat), state }));
    expect(gateDecision('done', handled)).toEqual({ result: true });
  });

  it('never blocks on related alerts: they are reading, not a stop', () => {
    expect(gateDecision('indeterminate', [{ type: 'related', state: 'open', ref: 'ADR-015' }])).toEqual({ result: true });
  });

  it('lists repeat incidents before conflicts and caps the message at three', () => {
    const many = [conflict, { ...conflict, ref: 'ADR-009', verdict: undefined }, { ...conflict, ref: 'ADR-005', verdict: undefined }, repeat];
    const r = gateDecision('done', many);
    if (r.result) throw new Error('expected a block');
    expect(r.errorMessage.indexOf('INC-12')).toBeLessThan(r.errorMessage.indexOf('ADR-007'));
    expect(r.errorMessage).toContain('(+1 more)');
  });

  it('says whose sign-off a sev-1 guardrail needs', () => {
    const r = gateDecision('indeterminate', [{ ...repeat, needsSignoff: true, roles: rolesOf(APPROVERS) }]);
    if (r.result) throw new Error('expected a block');
    expect(r.errorMessage).toContain('Needs sign-off from Head of Payments or Risk & Compliance.');
  });
});

describe('sign-off authority', () => {
  it('requires a written reason to acknowledge or override', () => {
    expect(authorize('acknowledge', { actorId: 'u1', approvers: [], reason: 'ok' })).toMatchObject({ ok: false, error: expect.stringMatching(/why/) });
    expect(authorize('override', { actorId: 'u1', approvers: [], reason: '' })).toMatchObject({ ok: false });
    expect(authorize('acknowledge', { actorId: 'u1', approvers: [], reason: REASON })).toEqual({ ok: true });
  });

  it('lets only listed approvers sign off a sev-1 guardrail; others are told to request sign-off', () => {
    for (const action of ['acknowledge', 'dismiss', 'override'] as const) {
      const r = authorize(action, { actorId: '557058:engineer', approvers: APPROVERS, guardrail: SEV1, reason: REASON });
      expect(r).toEqual({ ok: false, error: 'INC-12 is a sev-1 guardrail. Only an approver (Head of Payments or Risk & Compliance) can sign it off. Use “Request sign-off” to ask one.' });
    }
  });

  it('records the approver role when an approver signs off', () => {
    expect(authorize('override', { actorId: '557058:head-of-payments', approvers: APPROVERS, guardrail: SEV1, reason: REASON })).toEqual({ ok: true, role: 'Head of Payments' });
  });

  it('does not restrict sev-2 guardrails or sites with no approvers configured', () => {
    expect(authorize('acknowledge', { actorId: 'u1', approvers: APPROVERS, guardrail: SEV2, reason: REASON })).toEqual({ ok: true });
    expect(authorize('override', { actorId: 'u1', approvers: [], guardrail: SEV1, reason: REASON })).toEqual({ ok: true });
    expect(needsSignoff(SEV1, [])).toBe(false);
    expect(needsSignoff(SEV1, APPROVERS)).toBe(true);
  });

  it('says on the card when a sev-1 guardrail is open to anyone because no approvers are set', () => {
    expect(openSignoff(SEV1, [])).toBe(true);
    expect(openSignoff(SEV1, APPROVERS)).toBe(false);
    expect(openSignoff(SEV2, [])).toBe(false);
    expect(openSignoff(undefined, [])).toBe(false);
    const p = { id: 'p1' } as Precedent;
    const alert = { id: 'PAY-41#INC-12', issueKey: 'PAY-41', precedentId: 'p1', type: 'repeat-incident', score: 0.7, reasons: [], state: 'open' } as unknown as StoredAlert;
    const view = (approvers: Approver[], g: Guardrail) => panelView({
      issueKey: 'PAY-41', alerts: [alert], byId: new Map([['p1', { ...p, kind: 'lesson', status: 'active', title: 't', statement: 's', decidedAt: '2026-03-14', source: { type: 'confluence', url: 'u', id: 'i', title: 't', excerpt: '', contentHash: 'h' }, tags: [], scope: { projectKeys: [], components: [], spaceKeys: [] }, decidedBy: [], deciderNames: [], relatedIssueKeys: [], confidence: 1, createdAt: '', updatedAt: '' } as Precedent]]),
      guardrails: new Map([[alert.id, g]]), deciders: new Map(), approvers,
    }).alerts[0]!;
    expect(view([], SEV1)).toMatchObject({ needsSignoff: false, openSignoff: true });
    expect(view(APPROVERS, SEV1)).toMatchObject({ needsSignoff: true, openSignoff: false });
    expect(view([], SEV2)).toMatchObject({ needsSignoff: false, openSignoff: false });
  });

  it('keeps separation of duties with no approvers set: no sign-off on a guardrail you own or work you caused', () => {
    const owned: Guardrail = { ...SEV1, owner: { accountIds: ['557058:thandi'], names: ['Thandi Mokoena'] } };
    for (const action of ['acknowledge', 'override', 'dismiss'] as const) {
      expect(authorize(action, { actorId: '557058:thandi', approvers: [], guardrail: owned, reason: REASON }).ok).toBe(false);
      expect(authorize(action, { actorId: '557058:dev', approvers: [], guardrail: owned, reason: REASON, causedBy: ['557058:dev'] }).ok).toBe(false);
      expect(authorize(action, { actorId: '557058:other', approvers: [], guardrail: owned, reason: REASON, causedBy: ['557058:dev'] }).ok).toBe(true);
    }
    expect(authorize('acknowledge', { actorId: '557058:other', approvers: [], guardrail: owned, reason: 'fine' }).ok).toBe(false);
    const copy = panelCopy.openSignoff('INC-12');
    expect(copy).toMatch(/No sev-1 approvers are set/);
    expect(copy).toMatch(/reporter or assignee/);
    expect(copy).toMatch(/Never Twice settings/);
  });

  it('lets anyone reopen, and nobody act without an identity from the context', () => {
    expect(authorize('reopen', { actorId: 'u1', approvers: APPROVERS, guardrail: SEV1 })).toEqual({ ok: true });
    expect(authorize('acknowledge', { actorId: undefined, approvers: [], reason: REASON })).toMatchObject({ ok: false });
  });

  it('validates the approver list from the admin page', () => {
    expect(parseApprovers([{ accountId: '557058:abc', role: '  Head   of Payments ' }, { accountId: '557058:abc', role: 'CISO' }]))
      .toEqual([{ accountId: '557058:abc', role: 'CISO' }]);
    expect(() => parseApprovers([{ accountId: 'x y', role: 'CISO' }])).toThrow(/user search/);
    expect(() => parseApprovers([{ accountId: '557058:abc', role: '' }])).toThrow(/role/);
    expect(() => parseApprovers('nope')).toThrow(/list/);
    expect(() => parseApprovers(Array.from({ length: 21 }, (_, i) => ({ accountId: `557058:user${i}`, role: 'CISO' })))).toThrow(/At most 20/);
  });
});

describe('sign-off records', () => {
  const alert = (over: Partial<StoredAlert> = {}): StoredAlert => ({
    id: 'PAY-41#INC-12', issueKey: 'PAY-41', precedentId: 'p_inc', type: 'repeat-incident', score: 0.8, reasons: [], state: 'open',
    createdAt: '2026-12-15T00:00:00.000Z', updatedAt: '2026-12-15T00:00:00.000Z', ...over,
  });

  it('stores who acknowledged, in what role, and why', async () => {
    const store = new MemoryAlertStore();
    await store.put(alert());
    const a = await setState(store, 'PAY-41', 'PAY-41#INC-12', 'acknowledged', '557058:head-of-payments', REASON, '2026-12-15T10:00:00.000Z', { role: 'Head of Payments', name: 'Lerato Nkosi' });
    expect(a.resolution).toEqual({ by: '557058:head-of-payments', note: REASON, at: '2026-12-15T10:00:00.000Z', role: 'Head of Payments', name: 'Lerato Nkosi' });
  });

  it('stores the approver role and reason on an override', async () => {
    const alerts = new MemoryAlertStore();
    const ledger = new MemoryStore();
    const old = { id: 'p_inc', kind: 'lesson', status: 'active', title: 'x', statement: 'Never retry without a key.', tags: [], scope: { projectKeys: [], components: [], spaceKeys: [] },
      source: { type: 'confluence', url: 'u', id: 'confluence:1#a', title: 't', excerpt: 'e', contentHash: 'h' }, decidedBy: [], deciderNames: [], decidedAt: '2026-03-02T00:00:00.000Z',
      relatedIssueKeys: [], confidence: 1, createdAt: 'x', updatedAt: 'x', docRef: 'INC-12' } as Precedent;
    await ledger.put(old);
    await alerts.put(alert());
    const issue = { key: 'PAY-41', url: 'u', summary: 's', projectKey: 'PAY', components: [] };
    const r = await overrideAlert({ alerts, ledger }, issue, 'PAY-41#INC-12', { statement: 'Retries allowed server-side with the same idempotency key.', rationale: REASON },
      { accountId: '557058:head-of-payments', displayName: 'Lerato Nkosi', role: 'Head of Payments' });
    expect(r.alert.resolution).toMatchObject({ by: '557058:head-of-payments', role: 'Head of Payments', reason: REASON, name: 'Lerato Nkosi' });
  });

  it('records a sign-off request only on an open alert, and a re-check keeps it', async () => {
    const store = new MemoryAlertStore();
    await store.put(alert());
    await recordSignoffRequest(store, 'PAY-41', 'PAY-41#INC-12', '557058:engineer', '10001', '2026-12-15T11:00:00.000Z');
    expect((await store.get('PAY-41#INC-12'))!.signoff).toEqual({ requestedBy: '557058:engineer', requestedAt: '2026-12-15T11:00:00.000Z', commentId: '10001' });
    const p = { id: 'p_inc', docRef: 'INC-12', source: { id: 'confluence:1#a' } } as Precedent;
    const [again] = await reconcile(store, 'PAY-41', [{ precedent: p, type: 'repeat-incident', score: 0.9, verdict: 'v', reasons: ['r'], signals: {} as any, matchedTerms: [] }]);
    expect(again.signoff?.commentId).toBe('10001');
    await setState(store, 'PAY-41', 'PAY-41#INC-12', 'dismissed', 'u');
    await expect(recordSignoffRequest(store, 'PAY-41', 'PAY-41#INC-12', 'u')).rejects.toThrow(/open/);
  });

  it('writes a comment that mentions the approvers and that ingestion ignores', () => {
    const body = signoffComment({ approvers: APPROVERS, ref: 'INC-12', verdict: repeat.verdict, issueKey: 'PAY-41' });
    const mentions = JSON.stringify(body).match(/"type":"mention"/g) ?? [];
    expect(mentions).toHaveLength(2);
    expect(JSON.stringify(body)).toContain(SIGNOFF_MARKER);
    expect(isSignoffComment(`x ${SIGNOFF_MARKER}`)).toBe(true);

    // On the incident issue, where every comment sentence is mined: the request adds nothing to the ledger.
    const pay1 = allSeedIssues().find((x) => x.issue.key === 'PAY-1')!;
    const before = extractJiraIssue(pay1.issue, pay1.comments).length;
    const withRequest = [...pay1.comments, { id: '999', author: { accountId: 'u', displayName: 'Engineer' }, body: body as any, created: '2026-12-15T11:00:00.000Z' }];
    expect(extractJiraIssue(pay1.issue, withRequest)).toHaveLength(before);
  });
});
