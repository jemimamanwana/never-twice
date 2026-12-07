// npx tsx scripts/dev/explain.ts "<summary>" "<description>" [component] — every candidate's signals, gated or not.
import { analyse } from '../../src/engine/engine';
import { termsOf } from '../../src/engine/bm25';
import { judge } from '../../src/engine/classify';
import { seedLedger } from '../../test/fixtures/engine';
(async () => {
  const [summary, description = '', component = ''] = process.argv.slice(2);
  const { deps } = await seedLedger();
  const a = analyse({ summary, description, projectKey: 'PAY', labels: [], components: [component], linkedIssueKeys: [] });
  const idx = (await deps.loadIndex(a.terms))!;
  const rows = [...idx.search(a.terms)].map(([id, h]) => ({ id, h })).sort((x, y) => y.h.raw - x.h.raw).slice(0, 8);
  for (const { id, h } of rows) {
    const p = (await deps.getPrecedent(id))!;
    const text = h.raw / idx.selfScore(id, termsOf(p));
    console.log(text.toFixed(2), h.matched.join(','), '|', judge(p, a.text, a.terms).type, '|', p.status, '|', p.statement.slice(0, 80));
  }
})();
