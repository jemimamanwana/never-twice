// Jira project PAY for Kopano Pay. Each issue has a stable seed id, written as a label
// (`seed-<id>`), which is how the seed finds it again on re-runs.
import type { PersonaId } from './personas.js';

export const PROJECT = {
  key: 'PAY',
  // The name shows in every issue's breadcrumb, so every Jira demo screen says the company is invented.
  name: 'Kopano Pay (fictional demo)',
  description: 'Kopano Pay is a fictional company, invented to demonstrate the Never Twice app. Any resemblance to a real business is a coincidence.',
};
export const COMPONENTS = ['payments-gateway', 'ledger', 'notifications', 'mobile-app'] as const;
export type Component = (typeof COMPONENTS)[number];

export type SeedComment = { by: PersonaId; text: string };
export type SeedIssue = {
  id: string;
  summary: string;
  type: 'Task' | 'Bug' | 'Story';
  component: Component;
  status: 'todo' | 'progress' | 'done';
  assignee?: PersonaId;
  labels?: string[];
  description: string;
  comments?: SeedComment[];
};

export const issues: SeedIssue[] = [
  // --- payments-gateway ---
  { id: 'pay-001', summary: 'INC-12: Duplicate card charges after gateway timeouts', type: 'Bug', component: 'payments-gateway', status: 'done', assignee: 'thandi', labels: ['incident', 'sev-1'],
    description: 'Customers charged twice when card authorisation timed out and the client retried. See Confluence: Postmortem INC-12.',
    comments: [
      { by: 'thandi', text: 'Auto-retry disabled via flag at 09:49. Refunds running.' },
      { by: 'kagiso', text: 'Root cause confirmed: client retry on timeout with no idempotency key.' },
      { by: 'thandi', text: 'We decided: no client-side retries for card payments, ever. Writing it up as ADR-007.' },
    ] },
  { id: 'pay-002', summary: 'Add idempotency keys to the charge API', type: 'Story', component: 'payments-gateway', status: 'done', assignee: 'thandi', labels: ['inc-12-followup'],
    description: 'Every POST /charges must carry an Idempotency-Key header; the gateway stores keys for 24h.',
    comments: [{ by: 'thandi', text: 'Going forward, requests without an Idempotency-Key are rejected with 400.' }] },
  { id: 'pay-003', summary: 'Remove auto-retry from checkout client', type: 'Task', component: 'mobile-app', status: 'done', assignee: 'neo', labels: ['inc-12-followup'],
    description: 'Delete RetryInterceptor from the checkout flow. Show a "checking your payment" state instead.' },
  { id: 'pay-004', summary: 'Server-side retry with idempotency for acquirer 5xx', type: 'Story', component: 'payments-gateway', status: 'done', assignee: 'thandi',
    description: 'Retry up to 2 times on acquirer 502/503 only, reusing the same idempotency key. Never on timeout.',
    comments: [{ by: 'kagiso', text: 'Agreed with the 2-retry cap. Timeouts go to reconciliation, not retry.' }] },
  { id: 'pay-005', summary: 'Payment status reconciliation job for unknown outcomes', type: 'Story', component: 'payments-gateway', status: 'progress', assignee: 'kagiso',
    description: 'Every 2 minutes, query the acquirer for charges in UNKNOWN state and settle them.' },
  { id: 'pay-006', summary: 'Verify HMAC signatures on partner webhooks', type: 'Story', component: 'payments-gateway', status: 'done', assignee: 'lerato', labels: ['security'],
    description: 'Implements ADR-009. Reject any webhook without a valid X-Kopano-Signature.' },
  { id: 'pay-007', summary: 'Partner Zuri onboarding: webhook secret exchange', type: 'Task', component: 'payments-gateway', status: 'done', assignee: 'lerato',
    description: 'Exchange HMAC secret with Zuri before enabling settlement webhooks.',
    comments: [
      { by: 'thandi', text: 'Zuri asked if they could start unsigned and add signing later.' },
      { by: 'lerato', text: 'No. We agreed in ADR-009: no unsigned webhooks, even for pilots. Sent them our signing guide.' },
    ] },
  { id: 'pay-008', summary: 'Rotate webhook signing secrets every 90 days', type: 'Task', component: 'payments-gateway', status: 'todo', assignee: 'lerato', labels: ['security'],
    description: 'Support two active secrets during rotation.' },
  { id: 'pay-009', summary: 'Feature flag registry for gateway behaviour', type: 'Story', component: 'payments-gateway', status: 'done', assignee: 'thandi',
    description: 'Every gateway behaviour change ships behind a flag with an owner (ADR-013).' },
  { id: 'pay-010', summary: 'Gateway timeout raised from 8s to 15s', type: 'Task', component: 'payments-gateway', status: 'done', assignee: 'thandi',
    description: 'Acquirer p99 is 11s at peak.',
    comments: [{ by: 'thandi', text: 'Behind flag gw.timeout.15s, per ADR-013.' }] },
  { id: 'pay-011', summary: 'Move fraud scoring to async pre-check', type: 'Story', component: 'payments-gateway', status: 'progress', assignee: 'lerato',
    description: 'Per the 10 Jun architecture review: checkout must not call partner APIs synchronously.' },
  { id: 'pay-012', summary: 'Refund batch hits acquirer rate limit', type: 'Bug', component: 'payments-gateway', status: 'done', assignee: 'kagiso',
    description: 'Refund job sent 3,000 refunds in one burst on 18 Apr and got 429s.',
    comments: [{ by: 'kagiso', text: 'Decided in payments sync: cap batches at 500 and run outside business hours.' }] },
  { id: 'pay-013', summary: 'Support 3-D Secure 2.2 challenge flow', type: 'Story', component: 'payments-gateway', status: 'todo', assignee: 'thandi',
    description: 'Required by the acquirer from Q1 2027.' },

  // --- ledger ---
  { id: 'pay-014', summary: 'Ledger schema v1 in Postgres', type: 'Story', component: 'ledger', status: 'done', assignee: 'kagiso',
    description: 'Double-entry tables: accounts, journal_entries, postings. Implements ADR-011.' },
  { id: 'pay-015', summary: 'Spike: MongoDB for transaction history?', type: 'Task', component: 'ledger', status: 'done', assignee: 'kagiso',
    description: 'Product asked whether history could live in MongoDB for flexible queries.',
    comments: [{ by: 'kagiso', text: 'Closing. ADR-011 already settled this: the ledger stays in Postgres. JSONB covers the flexible fields.' }] },
  { id: 'pay-016', summary: 'Month-end reports slow down ledger writes', type: 'Bug', component: 'ledger', status: 'done', assignee: 'kagiso',
    description: 'Reporting queries on the primary pushed write p95 to 900ms on 31 Jul.',
    comments: [{ by: 'kagiso', text: 'Going forward reporting reads go to a read replica. Writing ADR-015.' }] },
  { id: 'pay-017', summary: 'Provision Postgres read replica for reporting', type: 'Task', component: 'ledger', status: 'done', assignee: 'kagiso',
    description: 'Implements ADR-015.' },
  { id: 'pay-018', summary: 'Fee calculation off by one cent on split payments', type: 'Bug', component: 'ledger', status: 'done', assignee: 'kagiso',
    description: 'A float slipped into fee splitting.',
    comments: [{ by: 'kagiso', text: 'Fixed. Reminder: ADR-003, money is integer minor units, never floats.' }] },
  { id: 'pay-019', summary: 'Nightly balance invariant check', type: 'Story', component: 'ledger', status: 'done', assignee: 'kagiso',
    description: 'Sum of postings per journal entry must be zero. Alert on any mismatch.' },
  { id: 'pay-020', summary: 'Multi-currency support (ZAR, BWP, NAD)', type: 'Story', component: 'ledger', status: 'progress', assignee: 'kagiso',
    description: 'Add currency to accounts; amounts stay integer minor units per ADR-003.' },
  { id: 'pay-021', summary: 'Archive journal entries older than 7 years', type: 'Task', component: 'ledger', status: 'todo', assignee: 'kagiso',
    description: 'Regulatory retention is 5 years; keep 7 to be safe.' },
  { id: 'pay-022', summary: 'Ledger export API for accounting partner', type: 'Story', component: 'ledger', status: 'todo', assignee: 'kagiso',
    description: 'Read from the reporting replica (ADR-015).' },

  // --- notifications ---
  { id: 'pay-023', summary: 'INC-19: Customers received the same push 4 times', type: 'Bug', component: 'notifications', status: 'done', assignee: 'amara', labels: ['incident', 'sev-2'],
    description: 'Consumer restart replayed 3 hours of events. See Confluence: Postmortem INC-19.',
    comments: [
      { by: 'amara', text: 'Root cause: no de-dup by event id in the notification consumer.' },
      { by: 'amara', text: 'Lesson: every send is de-duplicated by event id, and we rate-limit to 3 pushes per customer per minute.' },
    ] },
  { id: 'pay-024', summary: 'De-duplicate notification sends by event id', type: 'Story', component: 'notifications', status: 'done', assignee: 'amara', labels: ['inc-19-followup'],
    description: 'Redis set of sent event ids with a 48h TTL.' },
  { id: 'pay-025', summary: 'Per-customer push rate limit', type: 'Story', component: 'notifications', status: 'done', assignee: 'amara', labels: ['inc-19-followup'],
    description: 'Max 3 pushes per customer per minute.' },
  { id: 'pay-026', summary: 'Send promo campaigns by SMS', type: 'Story', component: 'notifications', status: 'done', assignee: 'amara',
    description: 'Marketing request for the Heritage Day campaign.',
    comments: [{ by: 'amara', text: "Won't do. We agreed SMS is transactional only (ADR-012). Campaign goes by push and email instead." }] },
  { id: 'pay-027', summary: 'Payment receipt emails', type: 'Story', component: 'notifications', status: 'done', assignee: 'amara',
    description: 'Send a receipt email within 1 minute of settlement.' },
  { id: 'pay-028', summary: 'Sign outbound merchant webhooks', type: 'Story', component: 'notifications', status: 'progress', assignee: 'lerato', labels: ['security'],
    description: 'Mirror ADR-009 for webhooks we send: HMAC-SHA256 with per-merchant secrets.' },
  { id: 'pay-029', summary: 'Notification preferences page', type: 'Story', component: 'notifications', status: 'todo', assignee: 'amara',
    description: 'Let customers mute marketing push while keeping receipts.' },
  { id: 'pay-030', summary: 'OTP SMS delivery failures on one network', type: 'Bug', component: 'notifications', status: 'done', assignee: 'amara',
    description: 'Fail over to the secondary SMS provider after 2 failures.' },

  // --- mobile-app ---
  { id: 'pay-031', summary: 'Saved cards via gateway tokens', type: 'Story', component: 'mobile-app', status: 'done', assignee: 'neo', labels: ['security'],
    description: 'Store only gateway tokens on device (ADR-005).' },
  { id: 'pay-032', summary: 'Cache card details for faster checkout', type: 'Story', component: 'mobile-app', status: 'done', assignee: 'neo',
    description: 'Proposal to cache PAN + expiry in the keychain.',
    comments: [
      { by: 'lerato', text: 'This breaks ADR-005 and pulls the app into PCI scope.' },
      { by: 'neo', text: 'Agreed, closing. Tokens only. Will speed up the token lookup instead.' },
    ] },
  { id: 'pay-033', summary: '"Checking your payment" state after timeout', type: 'Story', component: 'mobile-app', status: 'done', assignee: 'neo', labels: ['inc-12-followup'],
    description: 'Poll payment status instead of retrying (ADR-007).' },
  { id: 'pay-034', summary: 'Checkout crash on Android 9 when camera permission denied', type: 'Bug', component: 'mobile-app', status: 'done', assignee: 'neo',
    description: 'Card scanner did not handle permission denial.' },
  { id: 'pay-035', summary: 'Biometric confirmation for payments over R 5,000', type: 'Story', component: 'mobile-app', status: 'progress', assignee: 'neo',
    description: 'Face ID / fingerprint before confirming large payments.' },
  { id: 'pay-036', summary: 'Offline mode for transaction history', type: 'Story', component: 'mobile-app', status: 'todo', assignee: 'neo',
    description: 'Cache the last 50 transactions. No card data (ADR-005).' },
  { id: 'pay-037', summary: 'Dark mode for the app', type: 'Story', component: 'mobile-app', status: 'todo', assignee: 'neo',
    description: 'Follow system setting.' },
  { id: 'pay-038', summary: 'Upgrade React Native to 0.78', type: 'Task', component: 'mobile-app', status: 'progress', assignee: 'neo',
    description: 'Needed for the new architecture and Android 15 targets.' },
  { id: 'pay-039', summary: 'Accessibility pass on checkout screens', type: 'Story', component: 'mobile-app', status: 'todo', assignee: 'neo',
    description: 'Screen reader labels and 44pt tap targets.' },
  { id: 'pay-040', summary: 'Merchant dashboard: export transactions to CSV', type: 'Story', component: 'ledger', status: 'todo', assignee: 'kagiso',
    description: 'Reads from the reporting replica.' },
];

/**
 * The §7 demo trigger issues. Not created by default: they are created live in the video.
 * `npm run seed -- --with-demo-issues` creates them for a rehearsal.
 */
export const demoIssues: SeedIssue[] = [
  { id: 'demo-retry', summary: 'Add automatic retry for failed card payments on timeout', type: 'Story', component: 'payments-gateway', status: 'todo',
    description: 'Conversion drops when the acquirer times out. Retry the charge automatically from the checkout client, up to 3 times.' },
  { id: 'demo-webhook', summary: 'Accept unsigned webhooks from partner X for faster onboarding', type: 'Story', component: 'payments-gateway', status: 'todo',
    description: 'Partner X cannot sign webhooks yet. Accept unsigned webhooks during their pilot so onboarding is faster.' },
  { id: 'demo-colours', summary: 'Improve dashboard colours', type: 'Task', component: 'mobile-app', status: 'todo',
    description: 'Use the new brand teal for primary actions and improve contrast on the revenue card.' },
];
