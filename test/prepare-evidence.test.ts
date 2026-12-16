// prepare-evidence (Rovo/MCP) and the guardrail context shown in HQ: ledger first, Teamwork Graph
// added and labelled, and nothing lost when the graph is off or failing.
import { evidenceRequest, hqEvidenceUrl, prepareEvidence } from '../src/actions/evidence';
import { ActionError, guardrailContext } from '../src/actions/core';
import { docOf } from '../src/code/export';
import { NO_TWG, graphTwg, safeTwg, workItemsIn, type Twg } from '../src/twg/enrich';
import type { Precedent } from '../src/shared/types';
import { ME, SITE, story } from './fixtures/story';

const HQ = `${SITE}/jira/apps/app-1/env-1`;
const NOW = new Date('2026-12-15T00:00:00.000Z');

async function history() {
  const s = await story();
  return { precedents: s.precedents, alerts: s.alerts, events: s.events, site: SITE, generatedBy: ME, now: NOW };
}

describe('prepare-evidence', () => {
  it('scopes by guardrail, by issue, or by dates, and refuses to guess', () => {
    expect(evidenceRequest({ ref: ' adr 007 ' }).scope).toEqual({ kind: 'guardrail', ref: 'ADR-007' });
    expect(evidenceRequest({ issueKey: 'pay-41' }, NOW)).toMatchObject({ issueKey: 'PAY-41', scope: { kind: 'range', to: NOW.toISOString() } });
    expect(evidenceRequest({ from: '2026-11-01', to: '2026-11-30' }).scope).toEqual({ kind: 'range', from: '2026-11-01T00:00:00.000Z', to: '2026-11-30T23:59:59.999Z' });
    expect(() => evidenceRequest({})).toThrow(ActionError);
    expect(() => evidenceRequest({ from: '2026-12-01', to: '2026-11-01' })).toThrow(/YYYY-MM-DD/);
    expect(() => evidenceRequest({ issueKey: 'not a key' })).toThrow(/isn't a Jira issue key/);
  });

  it('links to the HQ Evidence tab with the guardrail picked', () => {
    expect(hqEvidenceUrl(`${HQ}/`, evidenceRequest({ ref: 'INC-12' }))).toBe(`${HQ}/evidence?ref=INC-12`);
    expect(hqEvidenceUrl(HQ, evidenceRequest({ from: '2026-11-01', to: '2026-11-30' }))).toBe(`${HQ}/evidence?from=2026-11-01&to=2026-11-30`);
  });

  it('summarises one guardrail: incident, controls with deciders, what it caught, and who signed off', async () => {
    const out: any = prepareEvidence({ ref: 'INC-12' }, await history(), HQ);
    expect(out.found).toBe(1);
    const g = out.guardrails[0];
    expect(g).toMatchObject({ ref: 'INC-12', kind: 'incident', incident: { id: 'INC-12', severity: 'sev-1' } });
    expect(g.caught).toEqual({ alertsRaised: 1, gateBlocks: 1, issues: ['PAY-41'] });
    expect(g.exceptions).toContainEqual(expect.objectContaining({
      what: 'acknowledged', issueKey: 'PAY-41', by: ME.name, role: 'Head of Payments', reason: 'Server-side only, same idempotency key on every attempt.',
    }));
    expect(g.controls.every((c: any) => c.source && c.decided)).toBe(true);
    expect(out.pack.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(out.download).toBe(`${HQ}/evidence?ref=INC-12`);
  });

  it('answers "who signed off on this exception?" for the issue in view, newest first', async () => {
    const out: any = prepareEvidence({ issueKey: 'PAY-41' }, await history(), HQ);
    const all = out.guardrails.flatMap((g: any) => g.exceptions);
    expect(all.length).toBeGreaterThanOrEqual(2);
    expect(all.every((e: any) => e.issueKey === 'PAY-41')).toBe(true);
    expect(all.find((e: any) => e.what === 'overridden')).toMatchObject({ by: expect.any(String), role: 'Head of Payments' });
    const refs = out.guardrails.map((g: any) => g.ref);
    expect(refs).toEqual(expect.arrayContaining(['INC-12', 'ADR-007']));
  });

  it('says plainly when nothing is recorded, instead of an empty list', async () => {
    const out: any = prepareEvidence({ issueKey: 'PAY-2' }, await history(), HQ);
    expect(out).toMatchObject({ found: 0, message: expect.stringContaining('No guardrail activity is recorded on PAY-2') });
  });

  it('reports an unknown guardrail as something the agent can relay', async () => {
    const h = await history();
    expect(() => prepareEvidence({ ref: 'ADR-999' }, h, HQ)).toThrow(/ADR-999.*Check the reference/);
  });
});

// ---------- guardrail context ----------

const issue = (key: string, id: string, assignee?: string) => ({ id, key, fields: { summary: `Summary of ${key}`, ...(assignee ? { assignee: { displayName: assignee, accountId: `acc-${assignee}` } } : {}) } });

async function adr007() {
  const { precedents } = await story();
  return precedents.filter((p) => docOf(p) === 'ADR-007' && p.status === 'active') as Precedent[];
}

describe('guardrail context', () => {
  const getIssue = async (k: string) => (k.startsWith('PAY-') ? issue(k, k.slice(4), 'Sipho Dlamini') : null);

  it('answers from the ledger alone when Teamwork Graph is off', async () => {
    const ps = await adr007();
    const ctx = await guardrailContext(ps, { twg: NO_TWG, cloudId: 'c', getIssue, siteUrl: SITE });
    expect(ctx.teamworkGraph).toBe('off');
    expect(ctx.people.length).toBeGreaterThan(0);
    expect([...ctx.people, ...ctx.relatedWork].every((x) => x.from === 'ledger')).toBe(true);
  });

  it('adds graph work and people, each labelled, and marks overlaps', async () => {
    const ps = await adr007();
    const twg: Twg = {
      peopleFor: async (ts) => ts.slice(0, 1).map((t) => ({ accountId: 'acc-new', name: 'Naledi Mokoena', via: t.label })),
      goalsFor: async () => new Map(),
      relatedWorkFor: async (ts) => [{ key: 'PAY-77', summary: 'Gateway idempotency keys', via: ts[0]!.label }],
    };
    const ctx = await guardrailContext(ps, { twg, cloudId: 'c', getIssue, siteUrl: SITE });
    expect(ctx.teamworkGraph).toBe('used');
    expect(ctx.relatedWork.find((w) => w.key === 'PAY-77')).toMatchObject({ from: 'teamwork-graph', url: `${SITE}/browse/PAY-77` });
    expect(ctx.people.find((p) => p.name === 'Naledi Mokoena')).toMatchObject({ from: 'teamwork-graph' });
    // Ledger evidence is listed before what only the graph knew.
    expect(ctx.relatedWork[ctx.relatedWork.length - 1]!.from).toBe('teamwork-graph');
  });

  it('falls back to the ledger result when the graph throws or hangs', async () => {
    const ps = await adr007();
    const ledgerOnly = await guardrailContext(ps, { twg: NO_TWG, cloudId: 'c', getIssue, siteUrl: SITE });
    const broken = safeTwg({ peopleFor: async () => { throw new Error('preview outage'); }, goalsFor: async () => new Map(), relatedWorkFor: () => new Promise(() => {}) }, 20);
    const ctx = await guardrailContext(ps, { twg: broken, cloudId: 'c', getIssue, siteUrl: SITE });
    expect(ctx.teamworkGraph).toBe('empty');
    expect(ctx.relatedWork).toEqual(ledgerOnly.relatedWork);
    expect(ctx.people).toEqual(ledgerOnly.people);
  });
});

describe('TWG related work', () => {
  it('reads work items from customQuery rows and skips other node types', () => {
    const data = { customQuery: { edges: [
      { node: { columns: [{ key: 'other', value: { id: 'x', data: { __typename: 'JiraWorkItem', key: 'PAY-7', summary: 'Sign webhooks', webUrl: 'https://s/browse/PAY-7' } } }] } },
      { node: { columns: [{ key: 'other', value: { id: 'y', data: { __typename: 'AtlassianUser', accountId: 'a', name: 'N' } } }] } },
    ] } };
    expect(workItemsIn(data)).toEqual([{ key: 'PAY-7', summary: 'Sign webhooks', url: 'https://s/browse/PAY-7' }]);
  });

  it('uses the page or issue query by target, dedupes, and is empty without keys', async () => {
    const calls: string[] = [];
    const run = async (key: string) => {
      calls.push(key);
      return { customQuery: { edges: [{ node: { columns: [{ key: 'item', value: { id: '1', data: { __typename: 'JiraWorkItem', key: 'PAY-9' } } }] } }] } };
    };
    const targets = [{ ari: 'ari:cloud:confluence:c:page/1', label: 'ADR-009' }, { ari: 'ari:cloud:jira:c:issue/2', label: 'PAY-2' }];
    expect(await graphTwg(run, {}).relatedWorkFor!(targets)).toEqual([]);
    const out = await graphTwg(run, { pageRelated: 'kp', issueRelated: 'ki' }).relatedWorkFor!(targets);
    expect(calls.sort()).toEqual(['ki', 'kp']);
    expect(out).toEqual([{ key: 'PAY-9', via: 'ADR-009' }]);
  });
});
