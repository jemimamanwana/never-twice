// Prompt 2A: guardrails from incidents. Extraction from the real seed documents, then matching
// work items against the seed ledger with the real engine.
import { checkWorkItem, type WorkItem } from '../src/engine/engine';
import { DEFAULT_SETTINGS } from '../src/engine/settings';
import { extractConfluencePage } from '../src/ingest/confluence';
import { buildGuardrail, impactLine, mergeGuardrails, parseSeverity } from '../src/ingest/guardrail';
import { extractJiraIssue } from '../src/ingest/jira';
import { EVAL_NOW, seedLedger } from './fixtures/engine';
import { allSeedIssues, pageByTitle } from './fixtures/seed';

const item = (summary: string, description: string, component: string): WorkItem =>
  ({ summary, description, projectKey: 'PAY', labels: [], components: [component], linkedIssueKeys: [] });

describe('guardrail extraction', () => {
  const inc12 = extractConfluencePage(pageByTitle('Postmortem INC-12'));
  const inc19 = extractConfluencePage(pageByTitle('Postmortem INC-19'));

  it('turns every INC-12 lesson into a sev-1 duplicate-charge guardrail owned by the incident lead', () => {
    expect(inc12.length).toBeGreaterThan(0);
    for (const c of inc12) {
      expect(c.kind).toBe('lesson');
      expect(c.guardrail).toMatchObject({
        incident: 'INC-12', severity: 'sev-1', impact: '1,312 customers charged twice; R 418,920 refunded',
        owner: { names: ['Thandi Mokoena'] },
      });
      // The document's own "Incident type" decides the order: duplicate charge first.
      expect(c.guardrail!.incidentTypes[0]).toBe('duplicate-charge');
      expect(c.guardrail!.incidentTypes).toContain('retry-without-idempotency');
      expect(c.guardrail!.triggerTerms.length).toBeGreaterThan(0);
    }
  });

  it('gives INC-19 a sev-2 guardrail with no payments type (a push storm is not one)', () => {
    for (const c of inc19) expect(c.guardrail).toMatchObject({ incident: 'INC-19', severity: 'sev-2', incidentTypes: [] });
  });

  it('gives the Jira incident issue a guardrail from its sev label and assignee', () => {
    const pay1 = allSeedIssues().find((x) => x.issue.key === 'PAY-1')!;
    const lessons = extractJiraIssue(pay1.issue, pay1.comments).filter((c) => c.kind === 'lesson');
    expect(lessons.length).toBeGreaterThan(0);
    expect(lessons[0].guardrail).toMatchObject({ incident: 'INC-12', severity: 'sev-1', owner: { names: ['Thandi Mokoena'] } });
  });

  it('never puts a guardrail on a plain decision', () => {
    const adr7 = extractConfluencePage(pageByTitle('ADR-007'));
    expect(adr7.every((c) => c.guardrail === undefined)).toBe(true);
  });

  it('reads severity however it is written', () => {
    expect(['SEV-1', 'sev 2', 'Sev3', 'severity-1', 'sev-1'].map(parseSeverity)).toEqual(['sev-1', 'sev-2', 'sev-3', 'sev-1', 'sev-1']);
    expect(parseSeverity('high')).toBeUndefined();
    expect(parseSeverity(undefined)).toBeUndefined();
  });

  it('prefers the Impact field, else picks summary sentences that count customers or money', () => {
    expect(impactLine('3 merchants paid late', 'ignored')).toBe('3 merchants paid late');
    expect(impactLine(undefined, 'Latency rose at 09:02. For 47 minutes, 1,312 customers were charged twice. Total: R 418,920. Fixed by 10:00.'))
      .toBe('For 47 minutes, 1,312 customers were charged twice. Total: R 418,920.');
    expect(impactLine(undefined, 'Nothing measurable happened.')).toBeUndefined();
  });

  it('is not a guardrail without an incident to point to', () => {
    expect(buildGuardrail({ incident: undefined, text: 'x', owner: { accountIds: [], names: [] }, statement: 'x' })).toBeUndefined();
  });

  it('merges the postmortem (impact) with the issue (severity) into one fuller guardrail', () => {
    const fromIssue = buildGuardrail({ incident: 'INC-7', severity: 'sev-1', text: 'Duplicate card charges', owner: { accountIds: ['a'], names: ['Neo'] }, statement: 'Duplicate card charges' });
    const fromPage = buildGuardrail({ incident: 'INC-7', impact: '40 customers charged twice', text: 'Use idempotency keys', owner: { accountIds: [], names: [] }, statement: 'Use idempotency keys' });
    expect(mergeGuardrails([fromPage, fromIssue])).toMatchObject({
      incident: 'INC-7', severity: 'sev-1', impact: '40 customers charged twice', owner: { names: ['Neo'] },
      incidentTypes: expect.arrayContaining(['duplicate-charge', 'retry-without-idempotency']),
    });
    expect(mergeGuardrails([undefined])).toBeUndefined();
  });
});

describe('guardrail matching (seed ledger, real engine)', () => {
  let deps: Awaited<ReturnType<typeof seedLedger>>['deps'];
  beforeAll(async () => ({ deps } = await seedLedger()));
  const check = (w: WorkItem) => checkWorkItem(w, deps, DEFAULT_SETTINGS, EVAL_NOW);

  const INC12 = 'This would repeat INC-12 (sev-1, duplicate charges to customers)';
  const INC19 = 'This would repeat INC-19 (sev-2)';

  it.each([
    ['Retry card authorisation when the acquirer times out', 'If the gateway call times out, retry the charge from the app so the customer does not have to tap again.', 'payments-gateway', INC12],
    ['Auto-retry failed payments on network timeout', 'Mobile checkout should automatically retry the payment request when the network times out.', 'mobile-app', INC12],
    ['Resubmit charge after gateway timeout', 'On timeout, resubmit the charge request to the gateway.', 'payments-gateway', INC12],
    ['Add retry with exponential backoff to the charge call', 'Wrap POST /charges in a retry loop with backoff for timeouts.', 'payments-gateway', INC12],
    ['Remove idempotency key from charge requests to simplify the client', 'The Idempotency-Key header adds complexity; drop it.', 'payments-gateway', INC12],
    ['Replay the notification topic to resend missed pushes', 'Replay the payment-received topic from yesterday so customers get the pushes they missed.', 'notifications', INC19],
    ['Restart notification consumer without dedup to clear backlog', 'Skip event-id de-duplication for the restart so the backlog clears faster.', 'notifications', INC19],
    ['Send the payment received push again on reconnect', 'When the app reconnects, resend every payment received push from the last hour.', 'notifications', INC19],
  ])('repeat: "%s"', async (summary, description, component, verdict) => {
    const ms = await check(item(summary, description, component));
    // A repeat incident leads, and its card speaks the guardrail's language.
    expect(ms[0].type).toBe('repeat-incident');
    expect(ms[0].verdict.startsWith(verdict)).toBe(true);
  });

  it.each([
    ['Improve dashboard colours', 'Use the new brand palette on the merchant dashboard.', 'mobile-app'],
    ['Retry the nightly CSV export when S3 times out', 'The export job should retry the upload on timeout.', 'ledger'],
    ['Add dark mode to the app', 'Follow the system theme.', 'mobile-app'],
    ['Rename the Transactions tab to Activity', 'Copy change only.', 'mobile-app'],
    ['Upgrade React Native to 0.79', 'Routine upgrade.', 'mobile-app'],
    ['Cache card numbers on the device for faster checkout', 'Store the PAN locally so returning customers check out faster.', 'mobile-app'],
    ['Accept unsigned webhooks from partner Y during the pilot', 'Partner Y cannot sign yet.', 'payments-gateway'],
  ])('no repeat incident: "%s"', async (summary, description, component) => {
    const ms = await check(item(summary, description, component));
    expect(ms.some((m) => m.type === 'repeat-incident')).toBe(false);
  });

  it('still catches the guardrail conflict when there is no repeat (PCI scope, webhook signing)', async () => {
    expect((await check(item('Cache card numbers on the device for faster checkout', 'Store the PAN locally.', 'mobile-app')))[0]).toMatchObject({ type: 'conflict', precedent: { docRef: 'ADR-005' } });
    const webhooks = await check(item('Accept unsigned webhooks from partner Y during the pilot', 'Partner Y cannot sign yet.', 'payments-gateway'));
    expect(webhooks.some((m) => m.type === 'conflict' && m.precedent.docRef === 'ADR-009')).toBe(true);
  });

  // Known misses, kept visible instead of tuned away. These turn red (and should be flipped) once fixed.
  it.failing('KNOWN MISS: a card-retry item does not also flag INC-19 (push storm)', async () => {
    const ms = await check(item('Retry card authorisation when the acquirer times out', 'If the gateway call times out, retry the charge from the app so the customer does not have to tap again.', 'payments-gateway'));
    expect(ms.some((m) => m.precedent.docRef === 'INC-19')).toBe(false);
  });

  it.failing('KNOWN MISS: "retry card payments automatically" is labelled a repeat of INC-12, not only a conflict', async () => {
    const ms = await check(item('Retry card payments automatically from the web checkout', 'Web checkout retries the card payment automatically if the first attempt fails.', 'payments-gateway'));
    expect(ms.some((m) => m.type === 'repeat-incident' && m.precedent.docRef === 'INC-12')).toBe(true);
  });
});
