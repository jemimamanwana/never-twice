// The demo story as data: PAY-41 checked against the seed ledger, INC-12 acknowledged by the Head
// of Payments, ADR-007 overridden. Shared by the evidence and prepare-evidence tests.
import { MemoryAlertStore, overrideAlert, reconcile, setState, type StoredAlert } from '../../src/alerts/service';
import { MemoryActivityStore, newEvent, precedentIdsOf, withHistory } from '../../src/activity/log';
import { checkWorkItem } from '../../src/engine/engine';
import { DEFAULT_SETTINGS } from '../../src/engine/settings';
import type { Precedent } from '../../src/shared/types';
import { EVAL_NOW, seedLedger } from './engine';

export const SITE = 'https://kopano.atlassian.net';
export const ME = { accountId: 'acc-hop', name: 'Lerato Nkosi' };

/** PAY-41 checked, INC-12 acknowledged by the Head of Payments, ADR-007 overridden: the demo story. */
export async function story() {
  const { ledger, deps } = await seedLedger();
  const alerts = new MemoryAlertStore();
  const log = new MemoryActivityStore();
  const item = { summary: 'Add automatic retry for failed card payments on timeout', description: 'Retry the charge automatically from the checkout client, up to 3 times.', projectKey: 'PAY', labels: [], components: ['payments-gateway'], linkedIssueKeys: [] };
  const raised = await reconcile(alerts, 'PAY-41', await checkWorkItem(item, deps, DEFAULT_SETTINGS, EVAL_NOW), '2026-12-10T09:00:00.000Z');
  for (const a of raised) await log.append(newEvent({ type: 'alert-raised', at: a.createdAt, issueKey: 'PAY-41', alertId: a.id, alertType: a.type, precedentIds: precedentIdsOf(a) }));
  const inc = raised.find((a) => a.type === 'repeat-incident')!;
  await log.append(newEvent({ type: 'gate-blocked', at: '2026-12-10T09:05:00.000Z', issueKey: 'PAY-41', alertId: inc.id, alertType: inc.type, precedentIds: precedentIdsOf(inc), note: 'indeterminate' }));
  await setState(alerts, 'PAY-41', inc.id, 'acknowledged', ME.accountId, 'Server-side only, same idempotency key on every attempt.', '2026-12-10T10:00:00.000Z', { role: 'Head of Payments', name: ME.name });
  await log.append(newEvent({ type: 'acknowledged', at: '2026-12-10T10:00:00.000Z', issueKey: 'PAY-41', alertId: inc.id, alertType: inc.type, precedentIds: precedentIdsOf(inc), by: ME.accountId, name: ME.name, role: 'Head of Payments', reason: 'Server-side only, same idempotency key on every attempt.' }));
  const adr7 = raised.find((a) => a.id.endsWith('#ADR-007'))!;
  // Overridden before the log existed: the event must be rebuilt from the alert store.
  await overrideAlert({ alerts, ledger }, { key: 'PAY-41', url: `${SITE}/browse/PAY-41`, summary: item.summary, projectKey: 'PAY', components: [] }, adr7.id,
    { statement: 'Server-side retries are allowed when every attempt reuses one idempotency key.', rationale: 'The gateway now dedupes on the key; INC-12 cannot recur.' },
    { accountId: ME.accountId, displayName: ME.name, role: 'Head of Payments' }, '2026-12-11T08:00:00.000Z');
  const precedents = [...(ledger as any).items.values()] as Precedent[];
  const stored = [...alerts.items.values()] as StoredAlert[];
  return { precedents, alerts: stored, events: withHistory(await log.list(), stored), log };
}

