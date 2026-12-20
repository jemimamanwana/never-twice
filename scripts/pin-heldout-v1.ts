// Pins what the engine does on the retired held-out v1 cases (test/heldout-v1.test.ts). Not a score.
import { writeFileSync } from 'node:fs';
import { V1_EXPECTED, v1Outcomes } from '../test/fixtures/heldout-v1';

v1Outcomes().then((o) => writeFileSync(V1_EXPECTED, `${JSON.stringify(o, null, 2)}\n`));
