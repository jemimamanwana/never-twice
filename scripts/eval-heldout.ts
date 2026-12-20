// npm run eval:heldout — the engine against eval/heldout/*.json, cases the engine wasn't tuned on.
// Prints totals only unless --verbose, so running it doesn't expose the cases to whoever tunes the engine.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkWorkItem, refOf, type Match } from '../src/engine/engine';
import { DEFAULT_SETTINGS } from '../src/engine/settings';
import type { AlertType } from '../src/shared/types';
import { EVAL_NOW, seedLedger } from '../test/fixtures/engine';

export type HeldOutCase = {
  id: string; summary: string; description?: string; component: string; shouldAlert: boolean;
  expect?: { ref?: string; statement?: string; types: AlertType[] };
};

const DIR = join(__dirname, '..', 'eval', 'heldout');
/** The single-file form, eval/heldout.json, read as well as the folder (copy eval/heldout.template.json). */
const FILE = join(__dirname, '..', 'eval', 'heldout.json');

export function loadCases(dir = DIR, file: string | null = dir === DIR ? FILE : null): HeldOutCase[] {
  const inDir = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => join(dir, f)) : [];
  if (file && !existsSync(file) && dir !== DIR) throw new Error(`No such file: ${file}`);
  const paths = [...inDir, ...(file && existsSync(file) ? [file] : [])];
  const cases = paths.flatMap((f) => {
    const v = JSON.parse(readFileSync(f, 'utf8'));
    return (Array.isArray(v) ? v : [v]) as HeldOutCase[];
  });
  for (const c of cases) {
    if (JSON.stringify(c).includes('WRITE:')) throw new Error(`Case ${c.id ?? '?'}: still has template text ("WRITE: ..."). Fill it in or delete it.`);
    if (!c.id || !c.summary || !c.component || typeof c.shouldAlert !== 'boolean') throw new Error(`Case ${c.id ?? '?'}: needs id, summary, component, shouldAlert`);
    if (c.shouldAlert && !(c.expect?.types?.length && (c.expect.ref || c.expect.statement))) throw new Error(`Case ${c.id}: shouldAlert needs expect.ref or expect.statement, and expect.types`);
  }
  return cases;
}

const hits = (c: HeldOutCase, m: Match) => {
  const e = c.expect!;
  const refOk = e.ref ? [refOf(m.precedent), m.precedent.docRef, ...(m.supporting ?? []).map((s) => refOf(s.precedent))].some((r) => r?.toUpperCase() === e.ref!.toUpperCase()) : true;
  const stOk = e.statement ? [m, ...(m.supporting ?? [])].some((x) => x.precedent.statement.toLowerCase().includes(e.statement!.toLowerCase())) : true;
  return refOk && stOk && e.types.includes(m.type);
};

export async function runHeldOut(cases = loadCases()) {
  const { deps } = await seedLedger();
  const rows = [];
  for (const c of cases) {
    const matches = await checkWorkItem(
      { key: c.id.toUpperCase(), projectKey: 'PAY', summary: c.summary, description: c.description ?? '', labels: [], components: [c.component], linkedIssueKeys: [] },
      deps, DEFAULT_SETTINGS, EVAL_NOW,
    );
    const ok = c.shouldAlert ? matches.some((m) => hits(c, m)) : matches.length === 0;
    rows.push({ c, matches, ok });
  }
  const pos = rows.filter((r) => r.c.shouldAlert), neg = rows.filter((r) => !r.c.shouldAlert);
  const tp = pos.filter((r) => r.ok).length, fp = neg.filter((r) => !r.ok).length;
  return { rows, tp, fn: pos.length - tp, fp, tn: neg.length - fp, precision: tp / Math.max(tp + fp, 1), recall: tp / Math.max(pos.length, 1) };
}

if (require.main === module) {
  // npm run eval:heldout -- --file eval/heldout-v2.json scores just that file.
  const at = process.argv.indexOf('--file');
  const only = at > 0 ? process.argv[at + 1] : undefined;
  const cases = only ? loadCases(join(__dirname, '..', 'eval', '.none'), only) : loadCases();
  if (!cases.length) {
    console.log('No held-out cases yet. Copy eval/heldout.template.json to eval/heldout.json and fill it in (see eval/heldout/README.md).');
    process.exit(0);
  }
  runHeldOut(cases).then((r) => {
    if (process.argv.includes('--verbose')) {
      for (const row of r.rows) {
        console.log(`${row.ok ? 'PASS' : 'FAIL'}  ${row.c.id.padEnd(8)} ${row.c.shouldAlert ? 'should   ' : 'shouldn\'t'} ${row.c.summary}`);
        for (const m of row.matches) console.log(`        ${m.type.padEnd(15)} ${m.score.toFixed(2)}  ${refOf(m.precedent)}`);
      }
      console.log('');
    }
    console.log(`Held-out (${r.rows.length} cases, engine frozen before they were written)`);
    console.log(`Should alert:     ${r.tp}/${r.tp + r.fn} caught (recall ${(r.recall * 100).toFixed(0)}%)`);
    console.log(`Should NOT alert: ${r.fp} false positive${r.fp === 1 ? '' : 's'} in ${r.fp + r.tn}`);
    console.log(`Precision ${(r.precision * 100).toFixed(0)}%`);
  });
}
