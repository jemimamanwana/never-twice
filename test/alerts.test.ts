import { MemoryAlertStore, overrideAlert, reconcile, setState } from '../src/alerts/service';
import { checkWorkItem } from '../src/engine/engine';
import { DEFAULT_SETTINGS } from '../src/engine/settings';
import { IndexingStore } from '../src/ledger/indexingStore';
import { EVAL_NOW, seedLedger } from './fixtures/engine';

const retry = {
  key: 'PAY-41', projectKey: 'PAY', labels: [], components: ['payments-gateway'], linkedIssueKeys: [],
  summary: 'Add automatic retry for failed card payments on timeout',
  description: 'Conversion drops when the acquirer times out. Retry the charge automatically from the checkout client, up to 3 times.',
};
const issue = { key: 'PAY-41', url: 'https://kopano.atlassian.net/browse/PAY-41', summary: retry.summary, projectKey: 'PAY', components: ['payments-gateway'] };

async function setup() {
  const s = await seedLedger();
  const alerts = new MemoryAlertStore();
  const check = async () => reconcile(alerts, 'PAY-41', await checkWorkItem(retry, s.deps, DEFAULT_SETTINGS, EVAL_NOW));
  return { ...s, alerts, check };
}

it('stores one open alert per document, and a re-check with no changes writes nothing', async () => {
  const { alerts, check } = await setup();
  const first = await check();
  expect(first.map((a) => a.id)).toEqual(expect.arrayContaining(['PAY-41#ADR-007', 'PAY-41#INC-12']));
  expect(first.every((a) => a.state === 'open')).toBe(true);
  const put = jest.spyOn(alerts, 'put');
  await check();
  expect(put).not.toHaveBeenCalled();
});

it('acknowledge and dismiss stick across re-checks', async () => {
  const { alerts, check } = await setup();
  await check();
  await setState(alerts, 'PAY-41', 'PAY-41#ADR-007', 'acknowledged', 'acc-neo');
  await setState(alerts, 'PAY-41', 'PAY-41#INC-12', 'dismissed', 'acc-neo', 'different flow');
  const again = await check();
  expect(again.find((a) => a.id === 'PAY-41#ADR-007')!.state).toBe('acknowledged');
  expect(again.find((a) => a.id === 'PAY-41#INC-12')).toMatchObject({ state: 'dismissed', resolution: { by: 'acc-neo', note: 'different flow' } });
});

it('rejects actions on an alert that belongs to another issue', async () => {
  const { alerts, check } = await setup();
  await check();
  await expect(setState(alerts, 'PAY-99', 'PAY-41#ADR-007', 'dismissed', 'x')).rejects.toThrow(/not found/);
});

it('removes open alerts that stop matching, keeps resolved ones as history', async () => {
  const { alerts, check, deps } = await setup();
  await check();
  await setState(alerts, 'PAY-41', 'PAY-41#INC-12', 'acknowledged', 'acc-neo');
  const after = await reconcile(alerts, 'PAY-41', await checkWorkItem({ ...retry, summary: 'Dark mode', description: 'Follow system setting.' }, deps, DEFAULT_SETTINGS, EVAL_NOW));
  expect(after.map((a) => [a.id, a.state])).toEqual([['PAY-41#INC-12', 'acknowledged']]);
});

describe('override with new decision', () => {
  it('records a superseding decision and the old document does not resurface on this issue', async () => {
    const { alerts, check, ledger, index } = await setup();
    await check();
    const indexing = new IndexingStore(ledger);
    const old = (await alerts.get('PAY-41#ADR-007'))!;
    const r = await overrideAlert(
      { alerts, ledger: indexing }, issue, 'PAY-41#ADR-007',
      { statement: 'Clients may retry card payments once on timeout, reusing the same idempotency key.', rationale: 'Acquirer now dedupes by key.' },
      { accountId: 'acc-neo', displayName: 'Neo Sithole' }, '2026-12-07T09:00:00.000Z',
    );
    await index.apply(indexing.takeChanges());

    expect(r.superseded).toMatchObject({ id: old.precedentId, status: 'superseded' });
    expect(r.decision).toMatchObject({ kind: 'decision', status: 'active', supersedes: old.precedentId, decidedBy: ['acc-neo'], deciderNames: ['Neo Sithole'], relatedIssueKeys: ['PAY-41'] });
    expect(r.decision.source).toMatchObject({ type: 'manual', url: issue.url });
    expect(r.decision.tags).toContain('adr-007');
    expect((await ledger.get(old.precedentId))!.status).toBe('superseded');

    const again = await check();
    const adr7 = again.filter((a) => a.id === 'PAY-41#ADR-007');
    expect(adr7).toHaveLength(1);
    expect(adr7[0]).toMatchObject({ state: 'overridden', precedentId: old.precedentId });
    // The new decision was made on this issue, so it doesn't alert here either.
    expect(again.some((a) => a.precedentId === r.decision.id)).toBe(false);
  });

  it('the new decision is searchable and alerts on other issues', async () => {
    const { alerts, check, ledger, index, deps } = await setup();
    await check();
    const indexing = new IndexingStore(ledger);
    const r = await overrideAlert({ alerts, ledger: indexing }, issue, 'PAY-41#ADR-007', { statement: 'Clients may retry card payments once on timeout, reusing the same idempotency key.' }, { accountId: 'acc-neo' });
    await index.apply(indexing.takeChanges());
    const other = await checkWorkItem({ ...retry, key: 'PAY-50' }, deps, DEFAULT_SETTINGS, EVAL_NOW);
    expect(other.some((m) => m.precedent.id === r.decision.id)).toBe(true);
    expect(other.some((m) => m.precedent.id === r.superseded.id)).toBe(false);
  });

  it('refuses an empty decision or a second override', async () => {
    const { alerts, check, ledger } = await setup();
    await check();
    await expect(overrideAlert({ alerts, ledger }, issue, 'PAY-41#ADR-007', { statement: 'ok' }, { accountId: 'a' })).rejects.toThrow(/sentence/);
    await overrideAlert({ alerts, ledger }, issue, 'PAY-41#ADR-007', { statement: 'Clients may retry once with the same key.' }, { accountId: 'a' });
    await expect(overrideAlert({ alerts, ledger }, issue, 'PAY-41#ADR-007', { statement: 'Clients may retry twice with the same key.' }, { accountId: 'a' })).rejects.toThrow(/Already/);
    await expect(setState(alerts, 'PAY-41', 'PAY-41#ADR-007', 'acknowledged', 'a')).rejects.toThrow(/overridden/);
  });
});

it('overriding the merged INC-12 card also retires the decision from its thread', async () => {
  const { alerts, check, ledger } = await setup();
  const first = await check();
  const inc = first.find((a) => a.id === 'PAY-41#INC-12')!;
  expect(inc.supporting).toHaveLength(1);
  const thread = (await ledger.get(inc.supporting![0].precedentId))!;
  expect(thread.statement).toBe('No client-side retries for card payments, ever.');
  await overrideAlert({ alerts, ledger }, issue, inc.id, { statement: 'Retries are allowed only server-side with idempotency keys.' }, { accountId: 'a' });
  expect((await ledger.get(thread.id))!.status).toBe('superseded');
  expect((await ledger.get(inc.precedentId))!.status).toBe('superseded');
});
