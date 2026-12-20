// What the engine does on each retired held-out v1 case: alert type and guardrail, in order.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkWorkItem, refOf } from '../../src/engine/engine';
import { DEFAULT_SETTINGS } from '../../src/engine/settings';
import { EVAL_NOW, seedLedger } from './engine';

export const V1_CASES = join(__dirname, 'heldout-v1.json');
export const V1_EXPECTED = join(__dirname, 'heldout-v1.expected.json');

export async function v1Outcomes(): Promise<Record<string, string[]>> {
  const cases = JSON.parse(readFileSync(V1_CASES, 'utf8'));
  const { deps } = await seedLedger();
  const out: Record<string, string[]> = {};
  for (const c of cases) {
    const ms = await checkWorkItem({ key: c.id.toUpperCase(), projectKey: 'PAY', summary: c.summary, description: c.description ?? '', labels: [], components: [c.component], linkedIssueKeys: [] }, deps, DEFAULT_SETTINGS, EVAL_NOW);
    out[c.id] = ms.map((m) => `${m.type} ${refOf(m.precedent)}`);
  }
  return out;
}
