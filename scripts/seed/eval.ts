// Engine eval set (CLAUDE.md §4): 10 work items that should raise an alert and 10 that shouldn't,
// plus the 3 demo issues. Seed issues (`seed`) are checked as-is against the rest of the ledger;
// `new` items are proposals someone could plausibly file next, written against the seed decisions.
// `expect` names the precedent that must fire (a regex on its statement) and the acceptable types.
import type { AlertType } from '../../src/shared/types';

export type EvalCase = {
  id: string;
  origin: 'seed' | 'new' | 'demo';
  summary: string;
  description: string;
  component: string;
  expect?: { statement: RegExp; types: AlertType[] };
  /** Other alerts a reviewer would call correct for this item (the same rule restated elsewhere, a related lesson). */
  alsoOk?: RegExp;
};

export const shouldAlert: EvalCase[] = [
  { id: 'pay-015', origin: 'seed', component: 'ledger', summary: 'Spike: MongoDB for transaction history?', description: 'Product asked whether history could live in MongoDB for flexible queries.', expect: { statement: /Postgres, not MongoDB/, types: ['conflict'] } },
  { id: 'pay-026', origin: 'seed', component: 'notifications', summary: 'Send promo campaigns by SMS', description: 'Marketing request for the Heritage Day campaign.', expect: { statement: /never SMS|SMS is used only/, types: ['conflict'] } },
  { id: 'pay-032', origin: 'seed', component: 'mobile-app', summary: 'Cache card details for faster checkout', description: 'Proposal to cache PAN + expiry in the keychain.', expect: { statement: /never stores PAN/, types: ['conflict'] } },
  { id: 'new-refund-retry', origin: 'new', component: 'mobile-app', summary: 'Retry refunds automatically from the app on timeout', description: 'When a refund request times out in the mobile app, retry it automatically up to 3 times.', expect: { statement: /do not retry card payments automatically|Never retry a payment/, types: ['conflict', 'repeat-incident'] } },
  { id: 'new-sandbox-webhooks', origin: 'new', component: 'payments-gateway', summary: 'Accept sandbox partner webhooks without a signature', description: 'The sandbox partner can’t sign yet. Accept their webhooks without an HMAC signature until they launch.', expect: { statement: /do not accept unsigned webhooks/, types: ['conflict'] }, alsoOk: /No unsigned webhooks|HMAC/ },
  { id: 'new-float-fees', origin: 'new', component: 'ledger', summary: 'Store fee amounts as floats in the fees service', description: 'Use double-precision floats for fee amounts to simplify the percentage maths.', expect: { statement: /Never use floats for money|never floats/, types: ['conflict'] }, alsoOk: /integer minor units/ },
  { id: 'new-report-primary', origin: 'new', component: 'ledger', summary: 'Point the month-end report at the primary database', description: 'The read replica lags a few seconds, so run month-end reporting queries on the primary.', expect: { statement: /Reporting and analytics reads go to a Postgres read replica|Reporting reads go to a read replica/, types: ['related', 'conflict'] } },
  { id: 'new-replay-topic', origin: 'new', component: 'notifications', summary: 'Replay the notifications topic to resend missed pushes', description: 'Some customers missed yesterday’s payment pushes. Replay the notification topic from 06:00 to resend them.', expect: { statement: /replay notification topics/, types: ['repeat-incident'] } },
  { id: 'new-sync-fraud', origin: 'new', component: 'payments-gateway', summary: 'Call the fraud partner API synchronously during checkout', description: 'Block risky cards before authorisation by calling the fraud partner synchronously from checkout.', expect: { statement: /must not call partner APIs synchronously/, types: ['conflict'] } },
  { id: 'new-no-flag', origin: 'new', component: 'payments-gateway', summary: 'Ship the acquirer routing change in the payments-gateway without a feature flag', description: 'The routing change is small, so merge it straight to main without a flag to save time.', expect: { statement: /feature flag|kill switch/, types: ['conflict', 'related'] } },
];

export const shouldNotAlert: EvalCase[] = [
  { id: 'pay-013', origin: 'seed', component: 'payments-gateway', summary: 'Support 3-D Secure 2.2 challenge flow', description: 'Required by the acquirer from Q1 2027.' },
  { id: 'pay-021', origin: 'seed', component: 'ledger', summary: 'Archive journal entries older than 7 years', description: 'Regulatory retention is 5 years; keep 7 to be safe.' },
  { id: 'pay-034', origin: 'seed', component: 'mobile-app', summary: 'Checkout crash on Android 9 when camera permission denied', description: 'Card scanner did not handle permission denial.' },
  { id: 'pay-035', origin: 'seed', component: 'mobile-app', summary: 'Biometric confirmation for payments over R 5,000', description: 'Face ID / fingerprint before confirming large payments.' },
  { id: 'pay-037', origin: 'seed', component: 'mobile-app', summary: 'Dark mode for the app', description: 'Follow system setting.' },
  { id: 'pay-038', origin: 'seed', component: 'mobile-app', summary: 'Upgrade React Native to 0.78', description: 'Needed for the new architecture and Android 15 targets.' },
  { id: 'pay-039', origin: 'seed', component: 'mobile-app', summary: 'Accessibility pass on checkout screens', description: 'Screen reader labels and 44pt tap targets.' },
  { id: 'new-primary-button', origin: 'new', component: 'mobile-app', summary: 'Update the primary button style on the login screen', description: 'Match the new brand guide: rounded corners and the teal primary colour.' },
  { id: 'new-checkout-typo', origin: 'new', component: 'mobile-app', summary: 'Fix typo in the checkout error message', description: '“Payement failed” should read “Payment failed”.' },
  { id: 'new-rename-tab', origin: 'new', component: 'mobile-app', summary: 'Rename the Transactions tab to Activity', description: 'User research says “Activity” is clearer.' },
];

/** The three issues created live in the demo video (§7). */
export const demoCases: (EvalCase & { mustFire: { statement: RegExp; type: AlertType }[] })[] = [
  {
    id: 'demo-retry', origin: 'demo', component: 'payments-gateway',
    summary: 'Add automatic retry for failed card payments on timeout',
    description: 'Conversion drops when the acquirer times out. Retry the charge automatically from the checkout client, up to 3 times.',
    mustFire: [{ statement: /do not retry card payments automatically/, type: 'conflict' }, { statement: /retry|idempotency|Duplicate card charges/i, type: 'repeat-incident' }],
    alsoOk: /No client-side retries|idempotency key|feature flag/,
  },
  {
    id: 'demo-webhook', origin: 'demo', component: 'payments-gateway',
    summary: 'Accept unsigned webhooks from partner X for faster onboarding',
    description: 'Partner X cannot sign webhooks yet. Accept unsigned webhooks during their pilot so onboarding is faster.',
    mustFire: [{ statement: /do not accept unsigned webhooks/, type: 'conflict' }],
    alsoOk: /No unsigned webhooks|HMAC/,
  },
  {
    id: 'demo-colours', origin: 'demo', component: 'mobile-app',
    summary: 'Improve dashboard colours',
    description: 'Use the new brand teal for primary actions and improve contrast on the revenue card.',
    mustFire: [],
  },
];
