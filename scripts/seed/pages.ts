// Confluence space KPENG for the fictional fintech "Kopano Pay". Every page opens with a notice
// saying the company is invented (DEMO_NOTICE).
// Decision dates live in the page content ("Date:" field), because Confluence does not let
// us backdate page creation. Extractors must read the field, not the page's createdAt.
import { bullets, decisions, DEMO_NOTICE, doc, field, h, infoPanel, p, text, type Block } from './adf.js';
import type { Who } from './personas.js';

export type SeedPage = { title: string; body: Block };

export const SPACE = {
  key: 'KPENG',
  name: 'Kopano Pay Engineering (fictional demo)',
  description: 'Decisions, ADRs, postmortems and meeting notes for Kopano Pay engineering. Kopano Pay is a fictional company, made up to demonstrate the Never Twice app.',
};

/** The notice goes first, before the "Status:"/"Date:" fields the extractors read. */
const withNotice = (pg: SeedPage): SeedPage => ({
  ...pg,
  body: { ...pg.body, content: [infoPanel(p(DEMO_NOTICE)), ...((pg.body.content as Block[]) ?? [])] },
});

export const pages = (who: Who): SeedPage[] => content(who).map(withNotice);

const content = (who: Who): SeedPage[] => [
  {
    title: 'ADR-007: No client-side automatic payment retries',
    body: doc(
      field('Status', 'Accepted'),
      field('Date', '14 Mar 2026'),
      field('Deciders', [who('thandi'), text(', '), who('kagiso')]),
      field('Components', 'payments-gateway, mobile-app'),
      field('Guards against', 'Retry without idempotency key, duplicate charge'),
      h(2, 'Context'),
      p('On 2 Mar 2026 the checkout client retried card authorisations automatically when the gateway timed out. Some of those first attempts had in fact succeeded, so customers were charged twice (see Postmortem INC-12).'),
      h(2, 'Decision'),
      decisions('adr-007', [
        'We do not retry card payments automatically on the client, including on timeout.',
        'Any retry must happen server-side, through the payments-gateway, and only with an idempotency key.',
      ]),
      h(2, 'Rationale'),
      p('A timeout does not tell us whether the charge went through. Blind retries cause duplicate charges, refunds, chargebacks and support load. Server-side retries with idempotency keys let the acquirer de-duplicate.'),
      h(2, 'Consequences'),
      bullets([
        'Mobile and web show "We are checking your payment" instead of retrying.',
        'payments-gateway owns retry policy and reconciliation.',
      ]),
    ),
  },
  {
    title: 'Postmortem INC-12: Duplicate card charges',
    body: doc(
      field('Incident', 'INC-12'),
      field('Date', '2 Mar 2026'),
      field('Severity', 'SEV-1'),
      field('Impact', '1,312 customers charged twice; R 418,920 refunded'),
      field('Incident lead', who('thandi')),
      field('Components', 'payments-gateway, mobile-app'),
      field('Incident type', 'Duplicate charge, caused by a retry without idempotency key'),
      field('Knock-on effects', 'Chargeback spike, reconciliation break, settlement delay'),
      h(2, 'Summary'),
      p('For 47 minutes, 1,312 customers were charged twice for a single purchase. Total duplicated value: R 418,920. All duplicates were refunded within 3 days. Chargebacks on the affected cards spiked the following week, and merchant settlement ran a day late while finance cleared the reconciliation break.'),
      h(2, 'Timeline'),
      bullets([
        '09:02 Acquirer latency rises; authorisation calls start timing out after 8s.',
        '09:04 Client auto-retry fires on timeout; many first attempts had succeeded.',
        '09:31 Support sees a spike in "charged twice" tickets.',
        '09:49 Auto-retry disabled by feature flag; duplicates stop.',
      ]),
      h(2, 'Root cause'),
      p('Root cause: automatic retry on timeout in the checkout client, without an idempotency key. The gateway treated each retry as a new charge.'),
      h(2, 'Lessons learned'),
      bullets([
        'Idempotency keys are required on every charge request.',
        'Never retry a payment without an idempotency key. A timeout is an unknown outcome, not a failure.',
        'Retry behaviour must sit behind a feature flag so it can be switched off in minutes.',
      ]),
      h(2, 'Action items'),
      bullets(['Remove client auto-retry (done).', 'Add idempotency keys to the gateway API (done).', 'Write ADR on retries (ADR-007).']),
    ),
  },
  {
    title: 'ADR-009: All webhooks must be signed (HMAC)',
    body: doc(
      field('Status', 'Accepted'),
      field('Date', '28 Jan 2026'),
      field('Deciders', [who('lerato'), text(', '), who('thandi')]),
      field('Components', 'payments-gateway, notifications'),
      field('Guards against', 'Webhook signature failure, forged settlement events'),
      h(2, 'Context'),
      p('Partners notify us of settlement and refund events by webhook. An unsigned endpoint lets anyone forge a "payment settled" event.'),
      h(2, 'Decision'),
      decisions('adr-009', [
        'All inbound webhooks must carry an HMAC-SHA256 signature, verified before any processing.',
        'We do not accept unsigned webhooks from any partner, including during onboarding or in a pilot.',
      ]),
      h(2, 'Rationale'),
      p('Webhook payloads move money state. Signature checks are cheap; a forged settlement is not.'),
      h(2, 'Consequences'),
      bullets(['Partner onboarding includes a shared-secret exchange.', 'Requests failing verification get 401 and an alert.']),
    ),
  },
  {
    title: 'ADR-011: Use Postgres over MongoDB for the ledger',
    body: doc(
      field('Status', 'Partially superseded by ADR-015'),
      field('Date', '9 Dec 2025'),
      field('Deciders', [who('kagiso'), text(', '), who('thandi')]),
      field('Components', 'ledger'),
      field('Guards against', 'Reconciliation break'),
      h(2, 'Context'),
      p('The ledger needs double-entry integrity, multi-row transactions and strong consistency. We compared Postgres 16 and MongoDB 7.'),
      h(2, 'Decision'),
      decisions('adr-011', [
        'The ledger uses Postgres, not MongoDB.',
        'All ledger reads and writes go to the primary.',
      ]),
      h(2, 'Rationale'),
      p('Serializable transactions and foreign keys give us balance invariants for free. The team already runs Postgres in production.'),
    ),
  },
  {
    title: 'ADR-015: Read replicas for reporting',
    body: doc(
      field('Status', 'Accepted'),
      field('Date', '20 Aug 2026'),
      field('Deciders', [who('kagiso')]),
      field('Supersedes', 'ADR-011 (in part: "All ledger reads go to the primary")'),
      field('Components', 'ledger'),
      h(2, 'Context'),
      p('Month-end reporting queries were slowing ledger writes on the primary.'),
      h(2, 'Decision'),
      decisions('adr-015', [
        'Reporting and analytics reads go to a Postgres read replica.',
        'Balance checks and anything that moves money still read from the primary.',
      ]),
      h(2, 'Rationale'),
      p('Reports tolerate a few seconds of lag; balance checks do not.'),
    ),
  },
  {
    title: 'ADR-003: Store money as integer minor units',
    body: doc(
      field('Status', 'Accepted'),
      field('Date', '3 Nov 2025'),
      field('Deciders', [who('kagiso')]),
      field('Components', 'ledger, payments-gateway'),
      field('Guards against', 'Reconciliation break'),
      h(2, 'Decision'),
      decisions('adr-003', ['Amounts are stored and sent as integer minor units (cents) with an ISO 4217 currency code. Never use floats for money.']),
      h(2, 'Rationale'),
      p('Floating point rounding errors showed up in fee calculations during the pilot.'),
    ),
  },
  {
    title: 'ADR-005: No card data stored on the device',
    body: doc(
      field('Status', 'Accepted'),
      field('Date', '19 Jan 2026'),
      field('Deciders', [who('neo'), text(', '), who('lerato')]),
      field('Components', 'mobile-app'),
      field('Guards against', 'PCI scope change'),
      h(2, 'Decision'),
      decisions('adr-005', [
        'The mobile app never stores PAN, CVV or expiry on the device, not even encrypted.',
        'Saved cards use gateway tokens only.',
      ]),
      h(2, 'Rationale'),
      p('Keeps the app out of PCI DSS scope and removes a whole class of breach.'),
    ),
  },
  {
    // Deliberately no decision macro: tests the "we agreed" pattern fallback.
    title: 'ADR-012: SMS is for transactional messages only',
    body: doc(
      field('Status', 'Accepted'),
      field('Date', '5 May 2026'),
      field('Components', 'notifications'),
      h(2, 'Context'),
      p('Marketing asked to send promotions by SMS. SMS costs R 0.35 per message and our sender ID is registered for transactional use.'),
      h(2, 'Outcome'),
      p([text('In the review on 5 May, '), who('amara'), text(' and the notifications team agreed: SMS is used only for OTPs and payment receipts. Going forward, marketing messages go by push or email, never SMS.')]),
    ),
  },
  {
    title: 'ADR-013: Gateway changes ship behind feature flags',
    body: doc(
      field('Status', 'Accepted'),
      field('Date', '24 Mar 2026'),
      field('Components', 'payments-gateway'),
      p([text('After INC-12 we agreed that every behaviour change in the payments-gateway ships behind a feature flag, default off, with a named owner. '), who('thandi'), text(' owns the flag registry.')]),
      p('Do not merge gateway changes without a kill switch.'),
    ),
  },
  {
    title: 'Meeting notes 2026-04-22: Payments sync',
    body: doc(
      field('Date', '22 Apr 2026'),
      field('Attendees', [who('thandi'), text(', '), who('kagiso'), text(', '), who('amara')]),
      h(2, 'Notes'),
      bullets([
        'Refund batch job hit acquirer rate limits on 18 Apr.',
        'Discussed moving refunds to a queue; out of scope this quarter.',
      ]),
      h(2, 'Decisions'),
      decisions('mtg-0422', ['Refund batches are capped at 500 refunds per run.', 'Refund jobs run outside 08:00–20:00 SAST.']),
    ),
  },
  {
    title: 'Meeting notes 2026-06-10: Architecture review',
    body: doc(
      field('Date', '10 Jun 2026'),
      field('Attendees', [who('thandi'), text(', '), who('lerato'), text(', '), who('neo')]),
      h(2, 'Notes'),
      p('Checkout p95 latency is 2.4s; most of it is a synchronous fraud-score call to a partner API.'),
      p('Going forward, checkout must not call partner APIs synchronously. Fraud scoring moves to an async pre-check with a cached score.'),
      p('Lerato raised that the partner sandbox still allows plain HTTP. We will not allow non-TLS partner endpoints in any environment.'),
    ),
  },
  {
    title: 'Postmortem INC-19: Push notification storm',
    body: doc(
      field('Incident', 'INC-19'),
      field('Date', '30 Jul 2026'),
      field('Severity', 'SEV-2'),
      field('Impact', 'About 80,000 customers got the same push 4 times'),
      field('Incident lead', who('amara')),
      field('Components', 'notifications, mobile-app'),
      h(2, 'Summary'),
      p('A consumer restart replayed 3 hours of events. About 80,000 customers got the same "payment received" push 4 times.'),
      h(2, 'Root cause'),
      p('Root cause: the notification consumer had no de-duplication by event id, and offsets were committed only every 10 minutes.'),
      h(2, 'Lessons learned'),
      bullets([
        'Notification sends must be de-duplicated by event id.',
        'Do not replay notification topics without a dry-run first.',
        'Rate-limit pushes to 3 per customer per minute.',
      ]),
    ),
  },
  {
    // Noise: a real-looking page with no decisions, so the engine must not treat every page as a precedent.
    title: 'Dashboard refresh: colour and layout ideas',
    body: doc(
      field('Date', '2 Oct 2026'),
      field('Owner', who('neo')),
      p('Collecting ideas for the merchant dashboard refresh. Nothing decided yet.'),
      bullets(['Try the new brand teal for primary actions.', 'Dark mode for the transactions table?', 'Bigger numbers on the revenue card.']),
    ),
  },
];
