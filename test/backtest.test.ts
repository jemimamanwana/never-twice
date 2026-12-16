// Re-scores the frozen backtest sample (300 held-out cases from the Public Jira Dataset, with the
// ledgers they were checked against) through the real engine. If an engine change moves any alert,
// rank or score, this fails, and the published evidence (docs/EVIDENCE.md) has to be regenerated
// with `npm run evidence` rather than quietly going stale.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { rankAt, runProject, shownAt, type Case, type CaseResult, type GuardrailSource } from '../scripts/evidence/backtest';

type Expected = { positive: boolean; rank: number | null; shown: [string, string, number][]; engine: [string, string, number][]; keyword: CaseResult['keyword'] };
type Fixture = {
  summary: { threshold: number; positives: number; negatives: number; recall1: number; recall5: number; falseAlert: number };
  projects: { id: string; project: string; guardrails: GuardrailSource[]; cases: Case[] }[];
  expected: Record<string, Expected>;
};

const root = join(__dirname, '..');
const fixture: Fixture = JSON.parse(gunzipSync(readFileSync(join(root, 'test', 'fixtures', 'backtest-sample.json.gz'))).toString('utf8'));
const evidence = JSON.parse(readFileSync(join(root, 'docs', 'evidence.json'), 'utf8'));
const t = fixture.summary.threshold;

describe('backtest on the frozen Public Jira Dataset sample', () => {
  let results: { id: string; r: CaseResult }[] = [];

  beforeAll(async () => {
    for (const p of fixture.projects) {
      const rs = await runProject(p.project, p.guardrails, p.cases);
      results.push(...rs.map((r) => ({ id: p.id, r })));
    }
  }, 300_000);

  it('covers the 300 frozen cases, half repeats and half negatives', () => {
    expect(results).toHaveLength(Object.keys(fixture.expected).length);
    expect(results.filter((x) => x.r.positive)).toHaveLength(fixture.summary.positives);
    expect(results.filter((x) => !x.r.positive)).toHaveLength(fixture.summary.negatives);
  });

  it('gives every case the same alerts, in the same order, with the same scores', () => {
    const drift: string[] = [];
    for (const { id, r } of results) {
      const want = fixture.expected[`${id}:${r.key}`];
      const got = shownAt(r, t).map((m) => [m.key, m.type, m.score]);
      if (JSON.stringify(got) !== JSON.stringify(want.shown)) drift.push(`${id}:${r.key}`);
    }
    expect(drift).toEqual([]);
  });

  it('keeps every candidate below the threshold too, so any scoring change is caught', () => {
    const drift: string[] = [];
    for (const { id, r } of results) {
      const got = r.engine.map((m) => [m.key, m.type, m.score]);
      if (JSON.stringify(got) !== JSON.stringify(fixture.expected[`${id}:${r.key}`].engine)) drift.push(`${id}:${r.key}`);
    }
    expect(drift).toEqual([]);
  });

  it('ranks the original bug where it did, for the engine and the keyword baseline', () => {
    for (const { id, r } of results) {
      const want = fixture.expected[`${id}:${r.key}`];
      const rank = rankAt(r, t);
      expect([`${id}:${r.key}`, Number.isFinite(rank) ? rank : null]).toEqual([`${id}:${r.key}`, want.rank]);
      expect(r.keyword).toEqual(want.keyword);
    }
  });

  it('reproduces the sample recall@1, recall@5 and false-alert rate published in docs/evidence.json', () => {
    const pos = results.filter((x) => x.r.positive).map((x) => x.r);
    const neg = results.filter((x) => !x.r.positive).map((x) => x.r);
    const got = {
      recall1: pos.filter((r) => rankAt(r, t) <= 1).length / pos.length,
      recall5: pos.filter((r) => rankAt(r, t) <= 5).length / pos.length,
      falseAlert: neg.filter((r) => shownAt(r, t).length > 0).length / neg.length,
    };
    expect(got).toEqual({ recall1: fixture.summary.recall1, recall5: fixture.summary.recall5, falseAlert: fixture.summary.falseAlert });
    expect(evidence.frozenSample).toEqual(fixture.summary);
    expect(evidence.study2.test.engine.threshold).toBe(t);
  });
});
