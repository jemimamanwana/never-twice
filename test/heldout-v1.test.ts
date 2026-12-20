// The first held-out set, retired. It was run once on 20 Dec 2026 against the frozen engine
// (3/5 caught, 3/5 false positives: README, "Held-out eval"), and the engine was then changed using
// what it showed. So it is no longer an evaluation and gives no score: it is a regression test that
// pins what the engine now does on each case, so later changes are seen. New held-out sets go in eval/.
// Regenerate the pinned outcomes on purpose only: npx tsx scripts/pin-heldout-v1.ts
import { readFileSync } from 'node:fs';
import { V1_EXPECTED, v1Outcomes } from './fixtures/heldout-v1';

it('retired held-out v1: the engine still does what it did when the set was retired', async () => {
  expect(await v1Outcomes()).toEqual(JSON.parse(readFileSync(V1_EXPECTED, 'utf8')));
});
