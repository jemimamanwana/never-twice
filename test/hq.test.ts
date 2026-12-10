// Precedent HQ: alert stats, filter parsing (untrusted page input) and the ledger browser.
import type { StoredAlert } from '../src/alerts/service';
import { alertStats, browse, facets, matchesFilter, parseFilter, recentAlerts } from '../src/hq/hq';
import { seedLedger } from './fixtures/engine';

const alert = (over: Partial<StoredAlert>): StoredAlert => ({
  id: Math.random().toString(36), issueKey: 'PAY-41', precedentId: 'p', type: 'conflict', score: 0.8, reasons: [], state: 'open',
  createdAt: '2026-12-08T10:00:00.000Z', updatedAt: '2026-12-08T10:00:00.000Z', ...over,
});

describe('alert stats', () => {
  it('counts raised, caught and overrides', () => {
    const s = alertStats([
      alert({ type: 'conflict', state: 'open' }),
      alert({ type: 'repeat-incident', state: 'acknowledged' }),
      alert({ type: 'conflict', state: 'overridden', issueKey: 'PAY-42' }),
      alert({ type: 'conflict', state: 'dismissed', issueKey: 'PAY-43' }),
      alert({ type: 'related', state: 'open', issueKey: 'PAY-43' }),
    ]);
    expect(s).toMatchObject({ raised: 5, issues: 3, caught: 3, overrides: 1 });
    expect(s.byType).toEqual({ conflict: 3, 'repeat-incident': 1, related: 1 });
    expect(s.byState).toEqual({ open: 2, acknowledged: 1, overridden: 1, dismissed: 1 });
  });

  it('is all zeros on a fresh install', () => {
    expect(alertStats([])).toMatchObject({ raised: 0, issues: 0, caught: 0, overrides: 0 });
  });

  it('lists recent alerts newest first', () => {
    const r = recentAlerts([alert({ createdAt: '2026-12-01T00:00:00Z', issueKey: 'A-1' }), alert({ createdAt: '2026-12-09T00:00:00Z', issueKey: 'B-1' })], 1);
    expect(r.map((a) => a.issueKey)).toEqual(['B-1']);
  });
});

describe('filter parsing', () => {
  it('keeps known values and normalises the project', () => {
    expect(parseFilter({ kind: 'lesson', status: 'superseded', project: ' pay ', query: ' retries ' })).toEqual({ kind: 'lesson', status: 'superseded', project: 'PAY', query: 'retries' });
  });

  it('ignores unknown or hostile values instead of matching nothing', () => {
    expect(parseFilter({ kind: 'admin', status: { $ne: 1 }, project: 'PAY; DROP', query: 42 })).toEqual({});
    expect(parseFilter(null)).toEqual({});
    expect(parseFilter({ query: 'x'.repeat(500) }).query).toHaveLength(200);
  });
});

describe('ledger browser', () => {
  it('filters by kind and status, newest first', async () => {
    const { ledger } = await seedLedger();
    const all = [...ledger.items.values()];
    const lessons = browse(all, { kind: 'lesson' });
    expect(lessons.length).toBeGreaterThan(0);
    expect(lessons.every((r) => r.kind === 'lesson')).toBe(true);
    const dates = browse(all, {}).map((r) => r.decidedAt);
    expect(dates).toEqual([...dates].sort().reverse());
  });

  it('names what replaced a superseded decision', async () => {
    const { ledger } = await seedLedger();
    const rows = browse([...ledger.items.values()], { status: 'superseded' });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.find((r) => r.ref === 'ADR-011')?.supersededBy).toBe('ADR-015');
  });

  it('matches a project through scope or related issues', async () => {
    const { ledger } = await seedLedger();
    const all = [...ledger.items.values()];
    expect(all.some((p) => matchesFilter(p, { project: 'PAY' }))).toBe(true);
    expect(all.filter((p) => matchesFilter(p, { project: 'NOPE' }))).toEqual([]);
    expect(facets(all).spaces).toContain('KPENG');
  });
});
