import { runEval } from '../scripts/eval';
import { Bm25Index, buildIndex, termsOf } from '../src/engine/bm25';
import { isAligned, judge, rulesOf } from '../src/engine/classify';
import { checkWorkItem, distinctWords, formatDate, groupOf, sourceLabel } from '../src/engine/engine';
import { MemoryKeyValue, ShardedIndexStore } from '../src/engine/indexStore';
import { DEFAULT_SETTINGS, LARGE_LEDGER, SMALL_LEDGER, alertThresholdFor, parseSettings } from '../src/engine/settings';
import { workItemFromApi } from '../src/ingest/api';
import { demoCases } from '../scripts/seed/eval';
import { tokenize } from '../src/shared/text';
import type { Precedent } from '../src/shared/types';
import { EVAL_NOW, seedLedger, workItem } from './fixtures/engine';

const P = (statement: string, title = statement, components: string[] = []) => ({ title, statement, scope: { components, projectKeys: [], spaceKeys: [] } });

describe('BM25 index', () => {
  it('add then remove leaves the index exactly as before', async () => {
    const { ledger } = await seedLedger();
    const all = [...ledger.items.values()];
    const idx = buildIndex(all.slice(1));
    const before = structuredClone({ meta: idx.meta, postings: idx.postings });
    idx.add(all[0].id, termsOf(all[0]));
    idx.remove(all[0].id, termsOf(all[0]));
    const clean = (p: Record<string, Record<string, number>>) => Object.fromEntries(Object.entries(p).filter(([, v]) => Object.keys(v).length));
    expect(idx.meta).toEqual(before.meta);
    expect(clean(idx.postings)).toEqual(clean(before.postings));
  });

  it('normalised text score is 1 for a query containing all of a precedent’s terms', () => {
    const p = { id: 'x', title: 'No client retries', statement: 'We do not retry card payments.' } as Precedent;
    const idx = buildIndex([p, { id: 'y', title: 'Other', statement: 'Ledger uses Postgres.' } as Precedent]);
    const hit = idx.search(new Set(termsOf(p).keys())).get('x')!;
    expect(hit.raw / idx.selfScore('x', termsOf(p))).toBeCloseTo(1);
  });

  it('the sharded store gives the same scores as an in-memory index, from a partial load', async () => {
    const { ledger, index } = await seedLedger();
    const full = buildIndex([...ledger.items.values()]);
    const q = new Set(tokenize('automatic retry card payment timeout'));
    const partial = (await index.loadFor(q))!;
    expect(Object.keys(partial.postings).length).toBeLessThan(Object.keys(full.postings).length);
    const scores = (i: Bm25Index) => [...i.search(q)].map(([id, h]) => [id, h.raw.toFixed(6)]).sort();
    expect(scores(partial)).toEqual(scores(full));
  });

  it('incremental updates and a full rebuild converge', async () => {
    const { ledger, kv } = await seedLedger();
    const rebuilt = new ShardedIndexStore(new MemoryKeyValue());
    await rebuilt.rebuild([...ledger.items.values()]);
    const q = new Set(tokenize('webhook unsigned partner mongodb ledger sms'));
    const a = (await new ShardedIndexStore(kv).loadFor(q))!;
    const b = (await rebuilt.loadFor(q))!;
    expect(a.meta).toEqual(b.meta);
    expect([...a.search(q)].sort()).toEqual([...b.search(q)].sort());
  });

  it('returns null before anything is indexed', async () => {
    expect(await new ShardedIndexStore(new MemoryKeyValue()).loadFor(['x'])).toBeNull();
  });
});

describe('conflict classifier', () => {
  it('reads what a prohibition rules out', () => {
    const [r] = rulesOf(P('The ledger uses Postgres, not MongoDB.'));
    expect(r).toMatchObject({ kind: 'prohibits' });
    expect([...(r as any).concept]).toEqual(['mongodb']);
  });

  it('reads "only" restrictions with their allowed uses', () => {
    const [r] = rulesOf(P('SMS is used only for OTPs and payment receipts.'));
    expect(r.kind).toBe('only');
    expect([...(r as any).allowed]).toEqual(['otp', 'payment', 'receipt']);
  });

  it.each([
    ['Remove auto-retry from the checkout client', 'retry', true],
    ['Poll payment status instead of retrying', 'retry', true],
    ['Reject any webhook without a valid signature', 'webhook', true],
    ['Offline history. No card data on the device', 'card', true],
    ['Retry the charge automatically from the checkout client', 'retry', false],
    ['Partner X cannot sign webhooks yet. Accept unsigned webhooks during the pilot', 'webhook', false],
    // "block" acts on "cards", not on the synchronous partner call the rule is about
    ['Block risky cards before authorisation by calling the fraud partner synchronously', 'call partner', false],
  ])('aligned with the rule? %s', (text, concept, aligned) => {
    expect(isAligned(text, new Set(tokenize(concept)))).toBe(aligned);
  });

  it('component words never make a conflict on their own', () => {
    const p = P('Any retry must happen server-side, through the payments-gateway, and only with an idempotency key.', 'x', ['payments-gateway']);
    const text = 'Ship the acquirer routing change in the payments-gateway';
    expect(judge(p, text, new Set(tokenize(text))).type).toBe('none');
  });

  it('an "only" rule is respected when the issue uses an allowed purpose', () => {
    const p = P('SMS is used only for OTPs and payment receipts.');
    const ok = 'OTP SMS delivery failures on one network';
    const bad = 'Send promo campaigns by SMS';
    expect(judge(p, ok, new Set(tokenize(ok))).type).toBe('aligned');
    expect(judge(p, bad, new Set(tokenize(bad))).type).toBe('conflict');
  });
});

describe('engine', () => {
  it('explains the retry demo with matched words, scope, decider and date', async () => {
    const { deps } = await seedLedger();
    const item = workItem({ id: 'demo-retry', origin: 'demo', component: 'payments-gateway', summary: 'Add automatic retry for failed card payments on timeout', description: 'Retry the charge automatically from the checkout client, up to 3 times.' });
    const ms = await checkWorkItem(item, deps, DEFAULT_SETTINGS, EVAL_NOW);
    // The repeat incident leads (product rule); the ADR-007 conflict is still raised and explained.
    expect(ms[0]).toMatchObject({ type: 'repeat-incident', precedent: { docRef: 'INC-12' } });
    const top = ms.find((m) => m.precedent.docRef === 'ADR-007')!;
    expect(top.type).toBe('conflict');
    expect(top.verdict).toBe('This work goes against ADR-007, a decision the team already made.');
    expect(top.reasons[0]).toMatch(/^Proposes what ADR-007 rules out: .*“retry”/);
    expect(top.reasons).toContain('Same component: payments-gateway');
    // Deciders and date are shown once, on the card, not again as a reason.
    expect(top.reasons.some((r) => /^(Decided|Learned)/.test(r))).toBe(false);
  });

  it('shows INC-12 as one card: the incident, dated from the postmortem, with the decision from its thread', async () => {
    const { deps } = await seedLedger();
    const item = workItem({ id: 'demo-retry', origin: 'demo', component: 'payments-gateway', summary: 'Add automatic retry for failed card payments on timeout', description: 'Conversion drops when the acquirer times out. Retry the charge automatically from the checkout client, up to 3 times.' });
    const ms = await checkWorkItem(item, deps, DEFAULT_SETTINGS, EVAL_NOW);
    const inc = ms.filter((m) => groupOf(m.precedent) === 'INC-12');
    expect(inc).toHaveLength(1);
    expect(ms.some((m) => groupOf(m.precedent) === 'jira:PAY-1')).toBe(false);
    expect(inc[0].type).toBe('repeat-incident');
    expect(inc[0].precedent.decidedAt.slice(0, 10)).toBe('2026-03-02');
    expect(inc[0].supporting?.map((s) => [s.type, s.precedent.statement])).toEqual([['conflict', 'No client-side retries for card payments, ever.']]);
    expect(inc[0].verdict).toBe('This would repeat INC-12 (sev-1, duplicate charges to customers), and the team decided afterwards not to do it again.');
    expect(sourceLabel(inc[0].precedent)).toBe('PAY-1 · INC-12: Duplicate card charges after gateway timeouts');
  });

  it('collapses word variants and keeps source labels free of repeated keys', () => {
    expect(distinctWords(['automatically', 'client', 'automatic', 'payments', 'payment', 'card'])).toEqual(['automatic', 'client', 'payment', 'card']);
    expect(distinctWords(['on', 'one'])).toEqual(['on', 'one']);
    expect(distinctWords(['retries', 'retry', 'charging', 'charge', 'charged'])).toEqual(['retry', 'charge']);
    expect(distinctWords(['card', 'care', 'ledger', 'led'])).toEqual(['card', 'care', 'ledger', 'led']);
  });

  it('never alerts an issue against decisions recorded on that same issue', async () => {
    const { deps } = await seedLedger();
    // PAY-1 is the INC-12 incident itself; its comments hold "No client-side retries…".
    const item = { key: 'PAY-1', projectKey: 'PAY', summary: 'INC-12: Duplicate card charges after gateway timeouts', description: 'Customers charged twice when card authorisation timed out and the client retried.', labels: ['incident'], components: ['payments-gateway'], linkedIssueKeys: [] };
    const matches = await checkWorkItem(item, deps, DEFAULT_SETTINGS, EVAL_NOW);
    expect(matches.every((m) => !m.precedent.relatedIssueKeys.includes('PAY-1'))).toBe(true);
  });

  it('never alerts on superseded decisions', async () => {
    const { deps, ledger } = await seedLedger();
    const superseded = [...ledger.items.values()].filter((p) => p.status === 'superseded');
    expect(superseded.map((p) => p.statement)).toEqual(['All ledger reads and writes go to the primary.']);
    const item = { projectKey: 'PAY', summary: 'All ledger reads and writes go to the primary', description: '', labels: [], components: ['ledger'], linkedIssueKeys: [] };
    const matches = await checkWorkItem(item, deps, DEFAULT_SETTINGS, EVAL_NOW);
    expect(matches.some((m) => m.precedent.status !== 'active')).toBe(false);
  });

  it('one alert per document, capped by maxAlerts', async () => {
    const { deps } = await seedLedger();
    const item = workItem({ id: 'demo-retry', origin: 'demo', component: 'payments-gateway', summary: 'Add automatic retry for failed card payments on timeout', description: 'Retry the charge automatically from the checkout client.' });
    const all = await checkWorkItem(item, deps, DEFAULT_SETTINGS, EVAL_NOW);
    const groups = all.map((m) => m.precedent.docRef ?? m.precedent.source.id.split('#')[0]);
    expect(new Set(groups).size).toBe(groups.length);
    expect(await checkWorkItem(item, deps, { ...DEFAULT_SETTINGS, maxAlerts: 1 }, EVAL_NOW)).toHaveLength(1);
  });

  it('raising the threshold only ever removes alerts', async () => {
    const lo = await runEval({ ...DEFAULT_SETTINGS, alertThreshold: 0.3 });
    const hi = await runEval({ ...DEFAULT_SETTINGS, alertThreshold: 0.6 });
    expect(hi.alerts).toBeLessThanOrEqual(lo.alerts);
  });

  it('matches components whatever their case (Jira returns "Payments-Gateway", the ledger stores lowercase)', async () => {
    const { deps } = await seedLedger();
    const retry = workItem(demoCases.find((c) => c.id === 'demo-retry')!);
    const shout = { ...retry, components: retry.components.map((c) => c.toUpperCase()) };
    expect(retry.components.length).toBeGreaterThan(0);
    const [a, b] = await Promise.all([checkWorkItem(retry, deps, DEFAULT_SETTINGS, EVAL_NOW), checkWorkItem(shout, deps, DEFAULT_SETTINGS, EVAL_NOW)]);
    expect(b.map((m) => [m.precedent.id, m.score, m.signals.scope])).toEqual(a.map((m) => [m.precedent.id, m.score, m.signals.scope]));
    expect(a.some((m) => m.reasons.some((r) => r.startsWith('Same component')))).toBe(true);
  });

  it('workItemFromApi lowercases component names like the ledger does', () => {
    const item = workItemFromApi({ key: 'PAY-41', fields: { summary: 's', components: [{ name: 'Payments-Gateway' }] } });
    expect(item.components).toEqual(['payments-gateway']);
  });

  it('formats dates the way reasons show them', () => {
    expect(formatDate('2026-03-14T00:00:00.000Z')).toBe('14 Mar 2026');
    expect(formatDate('nope')).toBe('');
  });
});

describe('settings', () => {
  it('fills defaults and rejects out-of-range values', () => {
    expect(parseSettings({ alertThreshold: '0.5' })).toEqual({ ...DEFAULT_SETTINGS, alertThreshold: 0.5 });
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(() => parseSettings({ minTextScore: 2 })).toThrow(/between 0 and 1/);
    expect(() => parseSettings({ maxAlerts: 'x' })).toThrow();
  });
});

describe('alert threshold scales with ledger size', () => {
  const t = (n: number) => alertThresholdFor(DEFAULT_SETTINGS, n);
  it('uses the small-ledger threshold for the demo ledger and the large one for thousands of entries', () => {
    expect(t(0)).toBe(DEFAULT_SETTINGS.alertThreshold);
    expect(t(36)).toBe(DEFAULT_SETTINGS.alertThreshold);
    expect(t(SMALL_LEDGER)).toBe(DEFAULT_SETTINGS.alertThreshold);
    expect(t(LARGE_LEDGER)).toBeCloseTo(DEFAULT_SETTINGS.largeLedgerThreshold, 10);
    expect(t(50_000)).toBeCloseTo(DEFAULT_SETTINGS.largeLedgerThreshold, 10);
  });
  it('rises steadily in between', () => {
    const xs = [100, 150, 300, 600, 999, 1000].map(t);
    xs.slice(1).forEach((x, i) => expect(x).toBeGreaterThan(xs[i]));
    expect(t(316)).toBeCloseTo((DEFAULT_SETTINGS.alertThreshold + DEFAULT_SETTINGS.largeLedgerThreshold) / 2, 2);
  });
  it('never goes below the small-ledger threshold an admin set', () => {
    expect(alertThresholdFor({ alertThreshold: 0.9, largeLedgerThreshold: 0.5 }, 5000)).toBe(0.9);
  });
  it('is applied by the engine from the index size', async () => {
    const { deps } = await seedLedger();
    const retry = workItem(demoCases.find((c) => c.id === 'demo-retry')!);
    // The demo ledger is small, so the 0.40 threshold applies: INC-12 (0.82) and ADR-007 both alert.
    const ms = await checkWorkItem(retry, deps, DEFAULT_SETTINGS, EVAL_NOW);
    expect(ms.map((m) => m.precedent.docRef)).toEqual(expect.arrayContaining(['INC-12', 'ADR-007']));
    // Pretend the same index belongs to a large ledger: only matches at 0.87 or above survive.
    const big = { ...deps, loadIndex: async (ts: Set<string>) => { const i = await deps.loadIndex(ts); if (i) i.meta.N = 5000; return i; } };
    const large = await checkWorkItem(retry, big, DEFAULT_SETTINGS, EVAL_NOW);
    expect(large.every((m) => m.score >= DEFAULT_SETTINGS.largeLedgerThreshold)).toBe(true);
  });
});

describe('eval (CLAUDE.md §4): the numbers in the README', () => {
  it('demo issues behave exactly as the video needs', async () => {
    expect((await runEval()).demosOk).toBe(true);
  });

  it('catches 10/10 should-alert items with 0 false positives and no spurious alerts', async () => {
    const r = await runEval();
    expect({ tp: r.tp, fp: r.fp, spurious: r.spurious }).toEqual({ tp: 10, fp: 0, spurious: 0 });
  });
});
