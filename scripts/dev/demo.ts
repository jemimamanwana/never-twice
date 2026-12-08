// npx tsx scripts/dev/demo.ts [caseId] — the alerts the engine raises for one eval case, as the panel gets them.
import { checkWorkItem } from '../../src/engine/engine';
import { DEFAULT_SETTINGS } from '../../src/engine/settings';
import { demoCases, shouldAlert, shouldNotAlert } from '../seed/eval';
import { EVAL_NOW, seedLedger, workItem } from '../../test/fixtures/engine';
(async () => {
  const id = process.argv[2] ?? 'demo-retry';
  const c = [...demoCases, ...shouldAlert, ...shouldNotAlert].find((x: any) => x.id === id)!;
  const { deps } = await seedLedger();
  const ms = await checkWorkItem(workItem(c as any), deps, DEFAULT_SETTINGS, EVAL_NOW);
  for (const m of ms) console.log(JSON.stringify({ type: m.type, score: m.score, src: m.precedent.source.title, doc: m.precedent.docRef, at: m.precedent.decidedAt.slice(0, 10), st: m.precedent.statement, reasons: m.reasons, ...(m as any).verdict ? { verdict: (m as any).verdict } : {}, ...(m as any).supporting ? { supporting: (m as any).supporting.map((s: any) => s.precedent.statement) } : {} }, null, 1));
})();
