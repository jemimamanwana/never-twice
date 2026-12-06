import { extractJiraIssue, isIncident } from '../src/ingest/jira';
import { allSeedIssues, issueBySeedId } from './fixtures/seed';

const extract = (id: string, mapped = false) => {
  const { issue, comments } = issueBySeedId(id, mapped);
  return extractJiraIssue(issue, comments);
};

describe('decisions made in comment threads', () => {
  it('extracts the in-thread decision and credits the speaker, not the token user', () => {
    const d = extract('pay-001').find((c) => c.kind === 'decision')!;
    expect(d.statement).toBe('No client-side retries for card payments, ever.');
    expect(d.deciderNames).toEqual(['Thandi Mokoena']);
    expect(d.decidedBy).toEqual(['acc-seed']);
    expect(d.source.type).toBe('jira-comment');
    expect(d.source.url).toMatch(/\/browse\/PAY-1\?focusedCommentId=/);
    expect(d.scope).toEqual({ projectKeys: ['PAY'], components: ['payments-gateway'], spaceKeys: [] });
    expect(d.relatedIssueKeys).toContain('PAY-1');
  });

  it('uses a leading @mention as the decider when accounts are mapped', () => {
    expect(extract('pay-007', true)[0].decidedBy).toEqual(['acc-lerato']);
  });

  it('strips lead-ins so the statement reads as the rule', () => {
    expect(extract('pay-007').map((c) => c.statement)).toEqual(['No unsigned webhooks, even for pilots.']);
    expect(extract('pay-026').map((c) => c.statement)).toEqual(['SMS is transactional only (ADR-012).']);
  });

  it('keeps cited ADRs as tags but does not claim the comment belongs to that ADR', () => {
    const c = extract('pay-026')[0];
    expect(c.docRef).toBeUndefined();
    expect(c.tags).toContain('adr-012');
  });

  it('never mines descriptions: they are proposals, the text we check against the ledger', () => {
    // pay-002's description says "must carry an Idempotency-Key"; only its comment is a decision.
    expect(extract('pay-002').map((c) => c.statement)).toEqual(['Requests without an Idempotency-Key are rejected with 400.']);
    expect(extract('pay-034')).toEqual([]);
  });
});

describe('incidents', () => {
  it('detects incidents by label or INC- summary', () => {
    expect(isIncident(issueBySeedId('pay-001').issue)).toBe(true);
    expect(isIncident(issueBySeedId('pay-034').issue)).toBe(false);
  });

  it('turns a resolved incident into a lesson with the root cause from comments', () => {
    const lesson = extract('pay-001').find((c) => c.source.type === 'jira-issue')!;
    expect(lesson).toMatchObject({ kind: 'lesson', statement: 'Duplicate card charges after gateway timeouts', docRef: 'INC-12', deciderNames: ['Thandi Mokoena'] });
    expect(lesson.rationale).toBe('Root cause: client retry on timeout with no idempotency key.');
    expect(lesson.tags).toEqual(expect.arrayContaining(['incident', 'sev-1']));
  });

  it('reads "Lesson:" comments on incidents as lessons', () => {
    const l = extract('pay-023').find((c) => c.source.type === 'jira-comment')!;
    expect(l).toMatchObject({ kind: 'lesson', docRef: 'INC-19', confidence: 0.75 });
    expect(l.statement).toMatch(/^Every send is de-duplicated by event id/);
  });

  it('does not create an incident lesson until the incident is resolved', () => {
    const { issue, comments } = issueBySeedId('pay-001');
    const open = extractJiraIssue({ ...issue, statusCategory: 'indeterminate' }, comments);
    expect(open.some((c) => c.source.type === 'jira-issue')).toBe(false);
  });
});

it('extracts a small, precise set from the 40 seed issues', () => {
  const all = allSeedIssues().flatMap(({ issue, comments }) => extractJiraIssue(issue, comments));
  expect(all).toHaveLength(11);
  expect(new Set(all.map((c) => c.source.id)).size).toBe(all.length);
  expect(all.every((c) => c.statement.length > 10 && c.source.excerpt.length <= 500)).toBe(true);
});
