// The held-out runner itself, on throwaway cases (never the real eval/heldout files).
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadCases, runHeldOut } from '../scripts/eval-heldout';

function dir(cases: unknown) {
  const d = mkdtempSync(join(tmpdir(), 'heldout-'));
  writeFileSync(join(d, 'cases.json'), JSON.stringify(cases));
  return d;
}

describe('held-out eval runner', () => {
  it('scores hits by document ref or statement, and false positives on any alert', async () => {
    const cases = loadCases(dir([
      { id: 't1', summary: 'Add automatic retry for failed card payments on timeout', description: 'Retry on acquirer timeout.', component: 'payments-gateway', shouldAlert: true, expect: { ref: 'adr-007', types: ['conflict'] } },
      { id: 't2', summary: 'Accept unsigned webhooks from partner X', description: 'They cannot sign yet.', component: 'payments-gateway', shouldAlert: true, expect: { statement: 'unsigned webhooks', types: ['conflict'] } },
      { id: 't3', summary: 'Improve dashboard colours', component: 'mobile-app', shouldAlert: false },
    ]));
    const r = await runHeldOut(cases);
    expect(r).toMatchObject({ tp: 2, fn: 0, fp: 0, tn: 1 });
  });

  it('rejects a case that cannot be scored', () => {
    expect(() => loadCases(dir({ id: 'x', summary: 's', component: 'ledger', shouldAlert: true }))).toThrow(/expect/);
  });

  it('refuses template placeholders, so an unfilled copy never counts', () => {
    expect(() => loadCases(dir([{ id: 'h01', summary: 'WRITE: the work item title', component: 'ledger', shouldAlert: false }]))).toThrow(/template text/);
  });
});
