// Found with the Rovo agent on the dev site, 20 Dec 2026: asked who must approve an exception to the
// INC-12 guardrail, it named ADR-007's deciders (Thandi Mokoena, Kagiso Dube) instead of the approver
// configured in Never Twice settings (Head of Payments). The deciders were the only people the
// actions returned. Now every card and evidence summary carries the configured rule, and the prompt
// says to answer from it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkPrecedent, type ActionDeps } from '../src/actions/core';
import { prepareEvidence } from '../src/actions/evidence';
import { DEFAULT_SETTINGS } from '../src/engine/settings';
import { exceptionRuleFor, type Approver } from '../src/signoff/policy';
import { EVAL_NOW, seedLedger } from './fixtures/engine';
import { ME, SITE, story } from './fixtures/story';

const HEAD: Approver = { accountId: 'acc-head-of-payments', role: 'Head of Payments', name: 'Naledi Khumalo' };
const DECIDERS = /Thandi|Kagiso/;

async function deps(approvers: Approver[]): Promise<ActionDeps> {
  const s = await seedLedger();
  return { engine: s.deps, ledger: s.ledger, settings: DEFAULT_SETTINGS, now: EVAL_NOW, visible: async (ps) => ps, getIssue: async () => null, getComments: async () => [], approvers };
}

const RETRY = 'Add automatic retry for failed card payments on timeout in the checkout client';

describe('who may approve an exception', () => {
  it('a sev-1 guardrail names the configured approver, never its deciders', () => {
    const r = exceptionRuleFor('INC-12', 'sev-1', [HEAD], ['Kagiso Dube']);
    expect(r).toMatchObject({ approvalRequired: true, approvers: [{ role: 'Head of Payments', name: 'Naledi Khumalo' }] });
    expect(r.rule).toContain('sign-off from Head of Payments (Naledi Khumalo)');
    expect(r.rule).toContain('not its approvers');
    expect(r.rule).toContain('Kagiso Dube'); // only as someone who may NOT sign off
    expect(r.rule).toMatch(/Nobody who caused or owns the incident \(Kagiso Dube/);
  });

  it('lists several roles, and a role without a name', () => {
    const r = exceptionRuleFor('INC-12', 'sev-1', [HEAD, { accountId: 'acc-risk', role: 'Risk & Compliance' }]);
    expect(r.rule).toContain('Head of Payments (Naledi Khumalo) or Risk & Compliance');
    expect(r.approvers).toEqual([{ role: 'Head of Payments', name: 'Naledi Khumalo' }, { role: 'Risk & Compliance' }]);
  });

  it('matches the panel when nobody is configured, or the guardrail is not sev-1', () => {
    expect(exceptionRuleFor('INC-12', 'sev-1', [])).toMatchObject({ approvalRequired: false, approvers: [], rule: expect.stringContaining('no approvers are set') });
    expect(exceptionRuleFor('ADR-009', undefined, [HEAD])).toMatchObject({ approvalRequired: false, approvers: [], rule: expect.stringContaining('needs no named approver') });
  });

  it('check-precedent: the INC-12 card carries the Head of Payments as approver, separate from ADR-007’s deciders', async () => {
    const r: any = await checkPrecedent({ text: RETRY }, await deps([HEAD]));
    const inc = r.results.find((x: any) => x.type === 'repeat-incident');
    expect(inc.ref).toBe('INC-12');
    expect(inc.exception).toMatchObject({ approvalRequired: true, approvers: [{ role: 'Head of Payments', name: 'Naledi Khumalo' }] });
    expect(inc.exception.approvers.map((a: any) => a.name).join()).not.toMatch(DECIDERS);
    const adr = r.results.find((x: any) => x.ref === 'ADR-007');
    expect(adr.decidedBy).toEqual(['Thandi Mokoena', 'Kagiso Dube']); // still cited as who decided
    expect(adr.exception.approvers.map((a: any) => a.name ?? '').join()).not.toMatch(DECIDERS);
  });

  it('prepare-evidence: the INC-12 summary says who may approve the next exception', async () => {
    const s = await story();
    const out: any = prepareEvidence({ ref: 'INC-12' }, { precedents: s.precedents, alerts: s.alerts, events: s.events, site: SITE, generatedBy: ME, now: new Date('2026-12-15T00:00:00.000Z') }, `${SITE}/hq`, [HEAD]);
    const g = out.guardrails[0];
    expect(g.exception.approvers).toEqual([{ role: 'Head of Payments', name: 'Naledi Khumalo' }]);
    expect(g.exception.rule).toContain('Head of Payments (Naledi Khumalo)');
    expect(g.exception.rule).toContain('not its approvers');
  });
});

describe('the agent prompt', () => {
  const prompt = readFileSync(join(__dirname, '..', 'resources', 'agent', 'prompt.txt'), 'utf8');

  it('takes approvers only from the exception field, never from the deciders', () => {
    expect(prompt).toMatch(/Who may approve an exception comes only from the "exception" field/);
    expect(prompt).toMatch(/"decidedBy" wrote the guardrail; they are never its approvers/);
  });

  it('gives the safer retry path in a fixed order: prohibited, server-side with the same key, never on timeout', () => {
    const a = prompt.indexOf('Client-side automatic retries stay prohibited (ADR-007).');
    const b = prompt.indexOf('only on the server, reusing the same idempotency key');
    const c = prompt.indexOf('never a blind retry on a timeout');
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
  });
});
