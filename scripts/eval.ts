// npm run eval — runs the Precedent Engine over the seed eval set and prints precision/recall.
// A should-alert case counts as a hit only if the *expected* precedent fires with an accepted type;
// a shouldn't-alert case is a false positive if *any* alert fires.
import { demoCases, shouldAlert, shouldNotAlert, type EvalCase } from './seed/eval';
import { checkWorkItem, type Match } from '../src/engine/engine';
import { DEFAULT_SETTINGS, type EngineSettings } from '../src/engine/settings';
import { EVAL_NOW, seedLedger, workItem } from '../test/fixtures/engine';

export type EvalResult = {
  tp: number; fn: number; fp: number; tn: number; precision: number; recall: number;
  demosOk: boolean;
  /** Alert level: every alert raised across all items, and how many a reviewer would call wrong. */
  alerts: number; spurious: number;
  rows: { c: EvalCase; matches: Match[]; ok: boolean; group: 'should' | 'shouldNot' | 'demo'; wrong: Match[] }[];
};

export async function runEval(settings: EngineSettings = DEFAULT_SETTINGS): Promise<EvalResult> {
  const { deps } = await seedLedger();
  const run = (c: EvalCase) => checkWorkItem(workItem(c), deps, settings, EVAL_NOW);
  const rows: EvalResult['rows'] = [];
  let tp = 0, fn = 0, fp = 0, tn = 0;
  const onTarget = (c: EvalCase, m: Match, targets: RegExp[]) =>
    targets.some((r) => r.test(m.precedent.statement)) || !!c.alsoOk?.test(m.precedent.statement);

  for (const c of shouldAlert) {
    const matches = await run(c);
    const ok = matches.some((m) => c.expect!.statement.test(m.precedent.statement) && c.expect!.types.includes(m.type));
    ok ? tp++ : fn++;
    rows.push({ c, matches, ok, group: 'should', wrong: matches.filter((m) => !onTarget(c, m, [c.expect!.statement])) });
  }
  for (const c of shouldNotAlert) {
    const matches = await run(c);
    const ok = matches.length === 0;
    ok ? tn++ : fp++;
    rows.push({ c, matches, ok, group: 'shouldNot', wrong: matches });
  }
  let demosOk = true;
  for (const c of demoCases) {
    const matches = await run(c);
    const ok = c.mustFire.length
      ? c.mustFire.every((f) => matches.some((m) => m.type === f.type && f.statement.test(m.precedent.statement)))
      : matches.length === 0;
    demosOk &&= ok;
    rows.push({ c, matches, ok, group: 'demo', wrong: matches.filter((m) => !onTarget(c, m, c.mustFire.map((f) => f.statement))) });
  }
  const alerts = rows.reduce((n, r) => n + r.matches.length, 0);
  const spurious = rows.reduce((n, r) => n + r.wrong.length, 0);
  return { tp, fn, fp, tn, precision: tp / Math.max(tp + fp, 1), recall: tp / Math.max(tp + fn, 1), demosOk, alerts, spurious, rows };
}

if (require.main === module) {
  runEval().then((r) => {
    const line = (m: Match) => `      ${m.type.padEnd(15)} ${m.score.toFixed(2)}  ${m.precedent.docRef ?? m.precedent.source.title}: ${m.precedent.statement.slice(0, 70)}`;
    for (const g of ['demo', 'should', 'shouldNot'] as const) {
      console.log(`\n${{ demo: 'Demo issues', should: 'Should alert', shouldNot: 'Should NOT alert' }[g]}`);
      for (const row of r.rows.filter((x) => x.group === g)) {
        console.log(`  ${row.ok ? 'PASS' : 'FAIL'}  ${row.c.id.padEnd(22)} ${row.c.summary}`);
        for (const m of row.matches) console.log(line(m) + (row.wrong.includes(m) ? '   <- spurious' : ''));
      }
    }
    console.log(`\nShould alert:     ${r.tp}/${r.tp + r.fn} caught (recall ${(r.recall * 100).toFixed(0)}%)`);
    console.log(`Should NOT alert: ${r.fp} false positive${r.fp === 1 ? '' : 's'} in ${r.fp + r.tn}`);
    console.log(`Alerts raised:    ${r.alerts}, of which ${r.spurious} spurious`);
    console.log(`Precision ${(r.precision * 100).toFixed(0)}%, recall ${(r.recall * 100).toFixed(0)}%. Demo issues: ${r.demosOk ? 'all correct' : 'WRONG'}`);
  });
}
