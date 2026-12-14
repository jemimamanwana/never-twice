import { panelOrder } from '../src/alerts/service';
import { extractConfluencePage } from '../src/ingest/confluence';
import { extractJiraIssue } from '../src/ingest/jira';
import { INCIDENT_TYPES, incidentTypeLabel, incidentTypesIn, incidentTypesOf } from '../src/shared/payments';
import { isGeneratedPage, GENERATED_MARKER } from '../src/adr/page';
import { DEMO_NOTICE } from '../scripts/seed/adf';
import { allSeedIssues, pageByTitle, seedPages } from './fixtures/seed';

const seedLedger = () => [
  ...seedPages().flatMap((p) => extractConfluencePage(p)),
  ...allSeedIssues().flatMap(({ issue, comments }) => extractJiraIssue(issue, comments)),
];
const typesOfDoc = (docRef: string) => new Set(seedLedger().filter((p) => p.docRef === docRef).flatMap((p) => incidentTypesOf(p)));

describe('payments incident types', () => {
  it('has the seven types, each with a readable label', () => {
    expect(INCIDENT_TYPES.map((t) => t.label)).toEqual([
      'Duplicate charge', 'Retry without idempotency key', 'Webhook signature failure', 'Chargeback spike',
      'Reconciliation break', 'Settlement delay', 'PCI scope change',
    ]);
    expect(incidentTypeLabel('pci-scope-change')).toBe('PCI scope change');
  });

  it.each([
    ['Customers were charged twice for one purchase', 'duplicate-charge'],
    ['Duplicate card charges after gateway timeouts', 'duplicate-charge'],
    ['Every POST /charges must carry an idempotency key', 'retry-without-idempotency'],
    ['Retry failed card payments on timeout', 'retry-without-idempotency'],
    ['Accept unsigned webhooks from partner X', 'webhook-signature-failure'],
    ['Verify the HMAC on every inbound webhook', 'webhook-signature-failure'],
    ['Chargebacks doubled after the release', 'chargeback-spike'],
    ['Ledger failed to reconcile with the acquirer file', 'reconciliation-break'],
    ['Merchant settlement ran a day late', 'settlement-delay'],
    ['Charges stuck in unknown state are never settled', 'settlement-delay'],
    ['This puts us in PCI scope', 'pci-scope-change'],
    ['Cache card details on the phone for faster checkout', 'pci-scope-change'],
  ])('"%s" → %s', (text, id) => {
    expect(incidentTypesIn(text)).toContain(id);
  });

  it.each([
    'Improve dashboard colours',
    'Retry the nightly report export', // a retry, but not of a payment
    'Webhook for build notifications', // a webhook, no signing involved
    'Settle the argument about tabs vs spaces',
  ])('labels nothing in "%s"', (text) => {
    expect(incidentTypesIn(text)).toEqual([]);
  });

  it('labels the demo guardrails the way the story tells them', () => {
    expect(typesOfDoc('INC-12')).toEqual(new Set(['duplicate-charge', 'retry-without-idempotency']));
    expect(typesOfDoc('ADR-007')).toEqual(new Set(['retry-without-idempotency']));
    expect(typesOfDoc('ADR-009')).toEqual(new Set(['webhook-signature-failure']));
    expect(typesOfDoc('ADR-005')).toEqual(new Set(['pci-scope-change']));
    // Not payments incidents: no chip rather than a wrong one.
    expect(typesOfDoc('ADR-012')).toEqual(new Set());
    expect(typesOfDoc('INC-19')).toEqual(new Set());
  });

  it('ignores the rationale, so a passing mention ("…refunds, chargebacks…") is not a label', () => {
    const p = { title: 'No client-side retries', statement: 'We do not retry on the client.', source: { title: 'ADR-007' } };
    expect(incidentTypesOf({ ...p, rationale: 'Blind retries cause chargebacks' } as any)).not.toContain('chargeback-spike');
  });
});

describe('panel order', () => {
  const a = (type: any, state: any, score: number) => ({ type, state, score });

  it('puts repeat incidents first, then conflicts, then related, for open alerts', () => {
    const sorted = [a('related', 'open', 0.9), a('conflict', 'open', 0.8), a('repeat-incident', 'open', 0.5)].sort(panelOrder);
    expect(sorted.map((x) => x.type)).toEqual(['repeat-incident', 'conflict', 'related']);
  });

  it('keeps open work above handled work, whatever the type', () => {
    const sorted = [a('repeat-incident', 'dismissed', 0.9), a('related', 'open', 0.1), a('conflict', 'acknowledged', 0.9)].sort(panelOrder);
    expect(sorted.map((x) => `${x.state}:${x.type}`)).toEqual(['open:related', 'acknowledged:conflict', 'dismissed:repeat-incident']);
  });

  it('breaks ties within a type by score', () => {
    const sorted = [a('conflict', 'open', 0.4), a('conflict', 'open', 0.7)].sort(panelOrder);
    expect(sorted.map((x) => x.score)).toEqual([0.7, 0.4]);
  });
});

describe('rename safety', () => {
  it('still recognises ADR pages written before the rename as our own', () => {
    expect(GENERATED_MARKER).toBe('Recorded with Never Twice');
    expect(isGeneratedPage('Recorded with Precedent · 9 Dec 2026')).toBe(true);
    expect(isGeneratedPage('Recorded with Never Twice · 14 Dec 2026')).toBe(true);
    expect(isGeneratedPage('Recorded with something else · 14 Dec 2026')).toBe(false);
  });
});

describe('demo labelling', () => {
  it('every seed page opens with the fictional-company notice', () => {
    for (const pg of seedPages()) {
      const first = (pg.adf as any).content[0];
      expect(first.type).toBe('panel');
      expect(JSON.stringify(first)).toContain(DEMO_NOTICE);
    }
  });

  it('the notice itself never becomes a precedent', () => {
    expect(seedLedger().some((p) => /fictional|demo content/i.test(p.statement))).toBe(false);
    expect(seedLedger()).toHaveLength(36);
  });

  it('INC-12 names its incident type and knock-on effects in payments terms', () => {
    const text = JSON.stringify(pageByTitle('Postmortem INC-12').adf);
    for (const t of ['Duplicate charge', 'retry without idempotency key', 'Chargeback spike', 'reconciliation break', 'settlement delay']) {
      expect(text.toLowerCase()).toContain(t.toLowerCase());
    }
  });
});
