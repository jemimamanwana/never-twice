// Prompt 4A/4B: activity history, HQ guardrail and activity rows, evidence packs and their hash check.
import { execFileSync } from 'child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { MemoryAlertStore, overrideAlert, reconcile, setState, type StoredAlert } from '../src/alerts/service';
import { MemoryActivityStore, monthPrefixes, newEvent, precedentIdsOf, withHistory } from '../src/activity/log';
import { checkWorkItem } from '../src/engine/engine';
import { DEFAULT_SETTINGS } from '../src/engine/settings';
import { buildPack, canonical, hashOf, markdownFile, PACK_FORMAT } from '../src/evidence/pack';
import { activityRows, guardrailRows } from '../src/hq/activity';
import type { Precedent } from '../src/shared/types';
import { EVAL_NOW, seedLedger } from './fixtures/engine';

const ROOT = join(__dirname, '..');
const SITE = 'https://kopano.atlassian.net';
const ME = { accountId: 'acc-hop', name: 'Lerato Nkosi' };

/** PAY-41 checked, INC-12 acknowledged by the Head of Payments, ADR-007 overridden: the demo story. */
async function story() {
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

describe('activity history', () => {
  it('keeps logged events and rebuilds what the alert store proves happened', async () => {
    const { events } = await story();
    const override = events.find((e) => e.type === 'overridden')!;
    expect(override).toMatchObject({ rebuilt: true, by: 'acc-hop', role: 'Head of Payments', reason: 'The gateway now dedupes on the key; INC-12 cannot recur.', at: '2026-12-11T08:00:00.000Z' });
    expect(events.filter((e) => e.type === 'acknowledged')).toHaveLength(1); // logged, not duplicated by a rebuilt copy
    expect(events.map((e) => e.at)).toEqual([...events.map((e) => e.at)].sort());
  });

  it('rebuilds a raise for alerts stored before the log existed', () => {
    const a = { id: 'PAY-9#ADR-009', issueKey: 'PAY-9', precedentId: 'p9', type: 'conflict', score: 1, reasons: [], state: 'open', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '' } as StoredAlert;
    expect(withHistory([], [a])).toEqual([expect.objectContaining({ type: 'alert-raised', issueKey: 'PAY-9', at: '2026-11-01T00:00:00.000Z', rebuilt: true })]);
  });

  it('reads only the months a range covers', () => {
    expect(monthPrefixes('2026-11-20T00:00:00Z', '2027-01-03T00:00:00Z')).toEqual(['act:2026-11', 'act:2026-12', 'act:2027-01']);
  });
});

describe('HQ tabs', () => {
  it('lists guardrails with how often each caught something, incidents first', async () => {
    const { precedents, alerts, events } = await story();
    const rows = guardrailRows(precedents, alerts, events);
    expect(rows[0]).toMatchObject({ ref: 'INC-12', kind: 'incident', severity: 'sev-1', caughtJira: 1, blocks: 1, projects: expect.arrayContaining(['PAY']) });
    expect(rows[0]!.incidentTypes).toContain('Duplicate charge');
    // The override superseded the ADR-007 statement it matched; ADR-007's other statements stay in force.
    expect(rows.find((r) => r.ref === 'ADR-007')).toMatchObject({ kind: 'decision' });
    expect(rows.find((r) => r.ref === 'ADR-009')).toMatchObject({ caughtJira: 0, blocks: 0 });
  });

  it('shows activity newest first, with who, role and why', async () => {
    const { precedents, events } = await story();
    const rows = activityRows(events, precedents);
    expect(rows[0]).toMatchObject({ type: 'overridden', issueKey: 'PAY-41', who: 'Lerato Nkosi', role: 'Head of Payments', refs: ['ADR-007'] });
    expect(rows.find((r) => r.type === 'gate-blocked')).toMatchObject({ refs: ['INC-12'], note: 'indeterminate' });
  });

  it('drops events about precedents the viewer cannot open', async () => {
    const { precedents, events } = await story();
    const rows = activityRows(events, precedents.filter((p) => p.docRef !== 'ADR-007' && !p.supersedes));
    expect(rows.some((r) => r.refs.includes('ADR-007'))).toBe(false);
  });
});

describe('evidence pack', () => {
  const now = new Date('2026-12-15T12:00:00.000Z');

  it('frames one guardrail for an audit: incident, control, evidence of operation, exceptions approved', async () => {
    const s = await story();
    const pack = buildPack({ scope: { kind: 'guardrail', ref: 'INC-12' }, ...s, site: SITE, generatedBy: ME, now });
    const g = pack.data.guardrails[0]!;
    expect(g).toMatchObject({ ref: 'INC-12', kind: 'incident', incident: { id: 'INC-12', severity: 'sev-1', impact: '1,312 customers charged twice; R 418,920 refunded' } });
    expect(g.operation.map((e) => [e.type, e.issueKey, e.outcome ?? ''])).toEqual([['alert-raised', 'PAY-41', 'acknowledged'], ['gate-blocked', 'PAY-41', '']]);
    expect(g.exceptions).toEqual([expect.objectContaining({ type: 'acknowledged', name: 'Lerato Nkosi', role: 'Head of Payments', reason: 'Server-side only, same idempotency key on every attempt.' })]);
    for (const h of ['### 1. Incident', '### 2. Control', '### 3. Evidence of operation', '### 4. Exceptions approved']) expect(pack.markdown).toContain(h);
    expect(pack.markdown).toContain('| 10 Dec 2026, 10:00 UTC | [PAY-41](https://kopano.atlassian.net/browse/PAY-41) | Acknowledged | Lerato Nkosi | Head of Payments |');
    expect(pack.data.bitbucket.included).toBe(false);
  });

  it('shows the supersession chain and the override with approver, role and reason', async () => {
    const s = await story();
    const pack = buildPack({ scope: { kind: 'guardrail', ref: 'ADR-007' }, ...s, site: SITE, generatedBy: ME, now });
    const g = pack.data.guardrails[0]!;
    expect(g.chain.map((c) => c.status)).toEqual(['superseded', 'active']);
    expect(g.exceptions).toEqual([expect.objectContaining({ type: 'overridden', role: 'Head of Payments', reason: 'The gateway now dedupes on the key; INC-12 cannot recur.', note: expect.stringMatching(/^Server-side retries/) })]);
    expect(pack.markdown).toContain('Supersession chain (oldest first):');
  });

  it('covers a date range: only what happened in it', async () => {
    const s = await story();
    const day10 = buildPack({ scope: { kind: 'range', from: '2026-12-10T00:00:00.000Z', to: '2026-12-10T23:59:59.999Z' }, ...s, site: SITE, generatedBy: ME, now });
    expect(day10.data.guardrails.map((g) => g.ref)).toEqual(expect.arrayContaining(['INC-12']));
    expect(day10.data.guardrails.flatMap((g) => g.exceptions).some((e) => e.type === 'overridden')).toBe(false);
    const empty = buildPack({ scope: { kind: 'range', from: '2025-01-01T00:00:00.000Z', to: '2025-01-31T23:59:59.999Z' }, ...s, site: SITE, generatedBy: ME, now });
    expect(empty.data.guardrails).toEqual([]);
    expect(empty.markdown).toContain('No guardrail had recorded activity in this scope.');
  });

  it('refuses a guardrail the caller cannot open', async () => {
    const s = await story();
    expect(() => buildPack({ scope: { kind: 'guardrail', ref: 'ADR-404' }, ...s, site: SITE, generatedBy: ME, now })).toThrow(/No guardrail/);
  });

  it('hashes canonical JSON, so key order never changes the hash', () => {
    expect(canonical({ b: 1, a: [2, { d: undefined, c: 'x' }] })).toBe('{"a":[2,{"c":"x"}],"b":1}');
    const p = { format: PACK_FORMAT, generatedAt: 'x', generatedBy: ME, site: SITE, scope: { kind: 'guardrail' as const, ref: 'INC-12' }, data: { guardrails: [], bitbucket: { included: false as const, note: '' } }, markdown: '#' };
    const { markdown, ...rest } = p;
    expect(hashOf(p)).toBe(hashOf(JSON.parse(JSON.stringify({ markdown, ...rest }))));
  });

  it('verifies with scripts/verify-pack.mjs, and catches any edit to the data or the Markdown', async () => {
    const s = await story();
    const pack = buildPack({ scope: { kind: 'guardrail', ref: 'INC-12' }, ...s, site: SITE, generatedBy: ME, now });
    const dir = mkdtempSync(join(tmpdir(), 'nt-pack-'));
    const json = join(dir, 'evidence.json');
    const md = join(dir, 'evidence.md');
    writeFileSync(json, JSON.stringify(pack, null, 2));
    writeFileSync(md, markdownFile(pack));
    const verify = (...files: string[]) => {
      try {
        return { ok: true, out: execFileSync(process.execPath, [join(ROOT, 'scripts', 'verify-pack.mjs'), ...files], { encoding: 'utf8', stdio: 'pipe' }) };
      } catch (e: any) {
        return { ok: false, out: String(e.stderr) };
      }
    };
    expect(verify(json, md)).toEqual({ ok: true, out: expect.stringContaining(`VERIFIED: ${PACK_FORMAT}`) });

    const edited = JSON.parse(readFileSync(json, 'utf8'));
    edited.data.guardrails[0].exceptions[0].role = 'Intern';
    writeFileSync(json, JSON.stringify(edited));
    expect(verify(json)).toEqual({ ok: false, out: expect.stringContaining('hash mismatch') });

    writeFileSync(json, JSON.stringify(pack));
    writeFileSync(md, markdownFile(pack).replace('Lerato Nkosi', 'Someone Else'));
    expect(verify(json, md)).toEqual({ ok: false, out: expect.stringContaining('text differs') });
  });
});
