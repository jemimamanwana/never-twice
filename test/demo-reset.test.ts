// "Reset for another take" (development only): undo overrides of the demo guardrails, nothing else.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MemoryAlertStore, overrideAlert, type StoredAlert } from '../src/alerts/service';
import { linkToPage } from '../src/adr/page';
import { pageIdOf, planRestore, resetEnabled } from '../src/demo/reset';
import { extractConfluencePage } from '../src/ingest/confluence';
import { upsertSource } from '../src/ledger/ingest';
import { MemoryStore } from '../src/ledger/store';
import { pageByTitle } from './fixtures/seed';

const REASON = 'Partner contract signed; idempotency keys verified in staging.';

async function ledgerWith(...titles: string[]) {
  const ledger = new MemoryStore();
  for (const t of titles) {
    const cs = extractConfluencePage(pageByTitle(t));
    await upsertSource(ledger, cs[0]!.source.id.split('#')[0]!, cs);
  }
  return ledger;
}

async function override(ledger: MemoryStore, ref: string, issueKey = 'PAY-41') {
  const p = [...ledger.items.values()].find((x) => x.docRef === ref && x.status === 'active')!;
  const alerts = new MemoryAlertStore();
  const a: StoredAlert = { id: `${issueKey}#${ref}`, issueKey, precedentId: p.id, type: 'conflict', score: 0.8, reasons: [], state: 'open', createdAt: '', updatedAt: '' };
  await alerts.put(a);
  const r = await overrideAlert({ alerts, ledger }, { key: issueKey, url: 'u', summary: 's', projectKey: 'PAY', components: [] }, a.id,
    { statement: 'Gateway retries reuse the idempotency key.', rationale: REASON }, { accountId: 'acc-hop' });
  // publishAdr links the decision to its generated page.
  await ledger.put(linkToPage(r.decision, 'ADR-016', { url: 'https://x.atlassian.net/wiki/spaces/KPENG/pages/98765/ADR-016', title: 'ADR-016' }, r.decision.updatedAt));
  return r;
}

describe('demo reset', () => {
  it('is off unless NT_DEMO_RESET is exactly "on"', () => {
    expect(resetEnabled(undefined)).toBe(false);
    expect(resetEnabled('')).toBe(false);
    expect(resetEnabled('true')).toBe(false);
    expect(resetEnabled(' ON ')).toBe(true);
  });

  it('undoes an override of ADR-007: removes the decision, its ADR page, and makes ADR-007 active again', async () => {
    const ledger = await ledgerWith('ADR-007');
    const r = await override(ledger, 'ADR-007');
    const plan = planRestore([...ledger.items.values()]);
    expect(plan.remove.map((p) => p.id)).toEqual([r.decision.id]);
    expect(plan.restore.map((p) => p.id)).toContain(r.superseded.id);
    expect(plan.restore.every((p) => p.status === 'active')).toBe(true);
    expect(plan.pages).toEqual(['98765']);
  });

  it('leaves the ledger alone when nothing was overridden', async () => {
    const ledger = await ledgerWith('ADR-007', 'Postmortem INC-12');
    expect(planRestore([...ledger.items.values()])).toEqual({ remove: [], restore: [], pages: [] });
  });

  it('never touches guardrails outside the demo set, or real supersessions in the content', async () => {
    const ledger = await ledgerWith('ADR-011', 'ADR-015', 'ADR-009');
    const before = [...ledger.items.values()].filter((p) => p.status === 'superseded').map((p) => p.id);
    await override(ledger, 'ADR-011', 'PAY-50');
    const plan = planRestore([...ledger.items.values()]);
    expect(plan.remove).toEqual([]);
    expect(plan.restore.filter((p) => before.includes(p.id))).toEqual([]);
  });

  it('reads the page id from Confluence URLs', () => {
    expect(pageIdOf('https://x.atlassian.net/wiki/spaces/KPENG/pages/123456/ADR-016+Title')).toBe('123456');
    expect(pageIdOf('https://x.atlassian.net/wiki/spaces/KPENG/pages/123456')).toBe('123456');
    expect(pageIdOf('https://x.atlassian.net/browse/PAY-41')).toBeUndefined();
  });

  it('keeps the activity log out of it: the reset never deletes events (house rule)', () => {
    const src = ['src/forge/reset.ts', 'src/demo/reset.ts'].map((f) => readFileSync(join(__dirname, '..', f), 'utf8')).join('\n');
    expect(src).not.toMatch(/activityStore|act:/);
  });
});
