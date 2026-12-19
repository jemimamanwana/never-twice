// Writing back into Jira: the "Repeat risk" field value, the comment posted when a guardrail fires,
// the Incident Desk gadget's numbers, and the extractor ignoring our own comment.
import type { StoredAlert } from '../src/alerts/service';
import type { ActivityEvent } from '../src/activity/log';
import { incidentDesk } from '../src/hq/desk';
import { extractJiraIssue } from '../src/ingest/jira';
import { commentLines, GUARDRAIL_MARKER, guardrailCommentBody, isGuardrailComment } from '../src/writeback/comment';
import { repeatRisk, RISK_VALUES } from '../src/writeback/risk';
import type { Precedent } from '../src/shared/types';
import { issueBySeedId } from './fixtures/seed';

const alert = (over: Partial<StoredAlert>): StoredAlert => ({
  id: Math.random().toString(36), issueKey: 'PAY-41', precedentId: 'p-adr7', type: 'conflict', score: 0.8, reasons: [], state: 'open',
  createdAt: '2026-12-18T10:00:00.000Z', updatedAt: '2026-12-18T10:00:00.000Z', ...over,
});

describe('Repeat risk field', () => {
  it('is the strongest live alert, repeat-incident first', () => {
    expect(repeatRisk([alert({ type: 'related' }), alert({ type: 'repeat-incident' }), alert({ type: 'conflict' })])).toBe('repeat-incident');
    expect(repeatRisk([alert({ type: 'related' }), alert({ type: 'conflict' })])).toBe('conflict');
    expect(repeatRisk([alert({ type: 'related' })])).toBe('related');
  });

  it('is none with no alerts, so checked-and-clean work items are searchable too', () => {
    expect(repeatRisk([])).toBe('none');
  });

  it('keeps acknowledged risks: accepted with a reason is not removed', () => {
    expect(repeatRisk([alert({ type: 'repeat-incident', state: 'acknowledged' })])).toBe('repeat-incident');
  });

  it('drops dismissed and overridden alerts', () => {
    expect(repeatRisk([alert({ type: 'repeat-incident', state: 'dismissed' }), alert({ type: 'conflict', state: 'overridden' })])).toBe('none');
  });

  it('only ever writes one of the four values the manifest suggests', () => {
    expect(RISK_VALUES).toEqual(['none', 'related', 'conflict', 'repeat-incident']);
  });
});

describe('the comment posted when a guardrail fires', () => {
  const incident = {
    type: 'repeat-incident' as const, ref: 'INC-12', statement: 'Every charge carries an idempotency key',
    guardrail: { incident: 'INC-12', severity: 'sev-1' as const, impact: '1,312 customers charged twice', incidentTypes: [], owner: { accountIds: [], names: [] }, triggerTerms: [] },
  };
  const decision = { type: 'conflict' as const, ref: 'ADR-007', statement: 'No client-side automatic payment retries.', decided: '14 Mar 2026 by Thandi Mokoena' };

  it('names the incident, its severity and the money, then the lesson', () => {
    expect(commentLines([incident], [])[0]).toBe('Never Twice: this would repeat INC-12 (sev-1, 1,312 customers charged twice). The lesson: Every charge carries an idempotency key.');
  });

  it('puts the repeat incident before the decision conflict', () => {
    const lines = commentLines([decision, incident], ['Head of Payments']);
    expect(lines[0]).toMatch(/would repeat INC-12/);
    expect(lines[1]).toBe('Never Twice: this goes against ADR-007, decided 14 Mar 2026 by Thandi Mokoena. The decision: No client-side automatic payment retries.');
  });

  it('asks the configured approver roles to sign off', () => {
    expect(commentLines([incident], ['Head of Payments']).at(-1)).toBe('Sign-off needed from Head of Payments, or change the work so it no longer matches.');
    expect(commentLines([incident], ['Head of Payments', 'CISO', 'Head of Payments']).at(-1)).toMatch(/^Sign-off needed from Head of Payments or CISO,/);
  });

  it('points to the panel when no approvers are set', () => {
    expect(commentLines([incident], []).at(-1)).toMatch(/^Acknowledge it with a reason in the Never Twice panel/);
  });

  it('posts nothing for related alerts', () => {
    expect(guardrailCommentBody([{ type: 'related', ref: 'ADR-015', statement: 'Read replicas for reporting.' }], [])).toBeNull();
  });

  it('clips long statements and stays calm: no exclamation marks', () => {
    const lines = commentLines([{ ...decision, statement: 'x '.repeat(400) }], []);
    expect(lines[0]!.length).toBeLessThan(420);
    expect(lines.join(' ')).not.toMatch(/!/);
  });

  it('ends with the marker, in italics', () => {
    const body = guardrailCommentBody([incident], [])!;
    const last = body.content.at(-1)!.content[0] as { text: string; marks?: { type: string }[] };
    expect(last.text).toBe(GUARDRAIL_MARKER);
    expect(last.marks).toEqual([{ type: 'em' }]);
    expect(isGuardrailComment(`foo ${GUARDRAIL_MARKER}`)).toBe(true);
  });

  it('is never ingested as a team decision', () => {
    const { issue, comments } = issueBySeedId('pay-001');
    const body = guardrailCommentBody([decision], [])!;
    const ours = { id: '99999', author: { accountId: 'app', displayName: 'Never Twice' }, created: '2026-12-19T10:00:00.000Z', body };
    const without = extractJiraIssue(issue, comments);
    const withOurs = extractJiraIssue(issue, [...comments, ours as any]);
    expect(withOurs.map((c) => c.source.id)).toEqual(without.map((c) => c.source.id));
  });
});

describe('the Incident Desk', () => {
  const now = new Date('2026-12-19T12:00:00.000Z');
  const p = (id: string, docRef: string) => ({ id, docRef, source: { title: docRef } } as unknown as Precedent);
  const precedents = [p('p-inc12', 'INC-12'), p('p-adr7', 'ADR-007'), p('p-adr9', 'ADR-009')];
  const ev = (over: Partial<ActivityEvent>): ActivityEvent => ({ id: Math.random().toString(36), at: '2026-12-18T10:00:00.000Z', type: 'alert-raised', issueKey: 'PAY-41', precedentIds: ['p-inc12'], ...over });

  it('lists open repeat-incident alerts, newest first, with their incident', () => {
    const d = incidentDesk([
      alert({ type: 'repeat-incident', precedentId: 'p-inc12', issueKey: 'PAY-41', createdAt: '2026-12-10T00:00:00Z' }),
      alert({ type: 'repeat-incident', precedentId: 'p-inc12', issueKey: 'PAY-50', createdAt: '2026-12-18T00:00:00Z' }),
      alert({ type: 'repeat-incident', state: 'acknowledged', issueKey: 'PAY-51' }),
      alert({ type: 'conflict', issueKey: 'PAY-52' }),
    ], [], precedents, now);
    expect(d.openRepeats.count).toBe(2);
    expect(d.openRepeats.items.map((i) => [i.issueKey, i.ref])).toEqual([['PAY-50', 'INC-12'], ['PAY-41', 'INC-12']]);
  });

  it('counts guardrails that caught something in the last 7 days, by distinct work item, skipping related and dismissed', () => {
    const dismissed = alert({ id: 'a-dis', state: 'dismissed' });
    const d = incidentDesk([dismissed], [
      ev({ issueKey: 'PAY-41', alertType: 'repeat-incident' }),
      ev({ issueKey: 'PAY-41', alertType: 'repeat-incident' }),
      ev({ issueKey: 'PAY-50', alertType: 'repeat-incident' }),
      ev({ issueKey: 'PAY-41', alertType: 'conflict', precedentIds: ['p-adr7'] }),
      ev({ issueKey: 'PAY-60', alertType: 'related', precedentIds: ['p-adr9'] }),
      ev({ issueKey: 'PAY-61', alertType: 'conflict', precedentIds: ['p-adr9'], alertId: 'a-dis' }),
      ev({ issueKey: 'PAY-70', alertType: 'conflict', precedentIds: ['p-adr9'], at: '2026-12-01T00:00:00Z' }),
    ], precedents, now);
    expect(d.caughtThisWeek).toEqual([{ ref: 'INC-12', issues: 2 }, { ref: 'ADR-007', issues: 1 }]);
  });

  it('shows sign-off requests still waiting on an open alert', () => {
    const d = incidentDesk([
      alert({ issueKey: 'PAY-41', precedentId: 'p-inc12', signoff: { requestedBy: 'u1', requestedAt: '2026-12-18T09:00:00Z' } }),
      alert({ issueKey: 'PAY-42', state: 'acknowledged', signoff: { requestedBy: 'u1', requestedAt: '2026-12-18T09:00:00Z' } }),
    ], [], precedents, now);
    expect(d.pendingSignoffs).toEqual({ count: 1, items: [{ issueKey: 'PAY-41', ref: 'INC-12', at: '2026-12-18T09:00:00Z' }] });
  });

  it('counts days since a repeat-incident risk last went ahead with a reason', () => {
    const d = incidentDesk([], [
      ev({ type: 'acknowledged', alertType: 'repeat-incident', issueKey: 'PAY-41', at: '2026-12-15T08:00:00Z' }),
      ev({ type: 'overridden', alertType: 'conflict', precedentIds: ['p-adr7'], at: '2026-12-19T08:00:00Z' }),
    ], precedents, now);
    expect(d.lastWentAhead).toEqual({ days: 4, issueKey: 'PAY-41', ref: 'INC-12', at: '2026-12-15T08:00:00Z' });
  });

  it('says so when no repeat-incident risk ever went ahead', () => {
    expect(incidentDesk([], [], precedents, now).lastWentAhead).toBeNull();
  });
});
