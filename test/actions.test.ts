// The Rovo actions against the seed ledger: the questions from the demo script (CLAUDE.md §8).
import { checkPrecedent, explainWhy, recordDecision, searchDecisions, whoKnows, ActionError, type ActionDeps } from '../src/actions/core';
import { checkWorkItem, refOf } from '../src/engine/engine';
import { DEFAULT_SETTINGS } from '../src/engine/settings';
import { IndexingStore } from '../src/ledger/indexingStore';
import type { Precedent } from '../src/shared/types';
import { EVAL_NOW, seedLedger } from './fixtures/engine';
import { allSeedIssues, SITE } from './fixtures/seed';

function issueJson(key: string, summary = '', description = '') {
  const s = allSeedIssues().find((x) => x.issue.key === key);
  if (!s) return { key, fields: { summary, description, project: { key: key.split('-')[0] }, components: [{ name: 'payments-gateway' }], labels: [] } };
  return {
    key,
    fields: {
      summary: s.issue.summary, description: s.issue.description, project: { key: s.issue.projectKey },
      components: s.issue.components.map((name) => ({ name })), labels: s.issue.labels, assignee: s.issue.assignee,
    },
  };
}

async function setup(opts: { hidden?: (p: Precedent) => boolean; extraIssues?: Record<string, any> } = {}) {
  const s = await seedLedger();
  const getIssue = async (key: string) => opts.extraIssues?.[key] ?? (allSeedIssues().some((x) => x.issue.key === key) ? issueJson(key) : null);
  const deps: ActionDeps = {
    engine: s.deps, ledger: s.ledger, settings: DEFAULT_SETTINGS, now: EVAL_NOW,
    visible: async (ps) => ps.filter((p) => !opts.hidden?.(p)),
    getIssue,
    getComments: async (key) => allSeedIssues().find((x) => x.issue.key === key)?.comments.map((c) => ({ author: c.author })) ?? [],
  };
  return { ...s, deps };
}

describe('search-decisions', () => {
  it('finds the retry decision with its receipt', async () => {
    const { deps } = await setup();
    const r: any = await searchDecisions({ query: 'automatic payment retries' }, deps);
    expect(r.found).toBeGreaterThan(0);
    expect(r.results[0]).toMatchObject({ ref: 'ADR-007', decided: '14 Mar 2026', decidedBy: ['Thandi Mokoena', 'Kagiso Dube'] });
    expect(r.results[0].source.url).toMatch(/^https:\/\//);
  });

  it('says plainly when nothing is recorded', async () => {
    const { deps } = await setup();
    const r: any = await searchDecisions({ query: 'kubernetes autoscaling' }, deps);
    expect(r).toMatchObject({ found: 0 });
    expect(r.message).toMatch(/No recorded decision/);
  });

  it('never returns what the caller cannot see', async () => {
    const { deps } = await setup({ hidden: (p) => p.docRef === 'ADR-007' });
    const r: any = await searchDecisions({ query: 'automatic payment retries' }, deps);
    expect(r.results?.some((x: any) => x.ref === 'ADR-007') ?? false).toBe(false);
  });

  it('rejects an empty query', async () => {
    const { deps } = await setup();
    await expect(searchDecisions({ query: '  ' }, deps)).rejects.toBeInstanceOf(ActionError);
  });
});

describe('check-precedent', () => {
  it('checks free text before an issue exists', async () => {
    const { deps } = await setup();
    const r: any = await checkPrecedent({ text: 'Add automatic retry for failed card payments on timeout in the checkout client' }, deps);
    expect(r.alerts).toBeGreaterThan(0);
    expect(r.results.map((x: any) => x.ref)).toContain('ADR-007');
    expect(r.results.find((x: any) => x.ref === 'ADR-007').verdict).toMatch(/goes against ADR-007/);
  });

  it('checks an issue by key, and gives the same answer as the panel', async () => {
    const summary = 'Accept unsigned webhooks from partner X for faster onboarding';
    const description = 'Partner X cannot sign webhooks yet. Accept unsigned webhooks during their pilot so onboarding is faster.';
    const { deps } = await setup({ extraIssues: { 'PAY-77': issueJson('PAY-77', summary, description) } });
    const r: any = await checkPrecedent({ issueKey: 'pay-77' }, deps);
    const panel = await checkWorkItem({ key: 'PAY-77', projectKey: 'PAY', summary, description, labels: [], components: ['payments-gateway'], linkedIssueKeys: [] }, deps.engine, DEFAULT_SETTINGS, EVAL_NOW);
    expect(r.results.map((x: any) => x.ref)).toEqual(panel.map((m) => refOf(m.precedent)));
    expect(r.results).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'conflict', ref: 'ADR-009' })]));
  });

  it('answers "no conflict" for unrelated work, and explains a missing or unreadable issue', async () => {
    const { deps } = await setup();
    expect(await checkPrecedent({ text: 'Improve dashboard colours' }, deps)).toMatchObject({ alerts: 0 });
    await expect(checkPrecedent({ issueKey: 'PAY-999' }, deps)).rejects.toThrow(/may not have access/);
    await expect(checkPrecedent({ issueKey: 'not a key' }, deps)).rejects.toThrow(/issue key/);
    await expect(checkPrecedent({}, deps)).rejects.toThrow(/issue key or describe/);
  });
});

describe('record-decision', () => {
  it('records a decision that supersedes a document, searchable at once', async () => {
    const { deps, ledger, index } = await setup();
    const indexing = new IndexingStore(ledger);
    const r: any = await recordDecision(
      { title: 'Server-side retries with idempotency keys', statement: 'Card payments may be retried once by the gateway, server-side only, reusing the same idempotency key.', supersedes: 'ADR-007', issueKey: 'PAY-4' },
      { ledger: indexing, getIssue: deps.getIssue, siteUrl: SITE },
      { accountId: 'acc-neo', displayName: 'Neo Sithole' }, '2026-12-07T09:00:00.000Z',
    );
    await index.apply(indexing.takeChanges());
    expect(r.recorded).toMatchObject({ status: 'active', decidedBy: ['Neo Sithole'], decided: '7 Dec 2026' });
    expect(r.superseded.map((x: any) => x.ref)).toEqual(expect.arrayContaining(['ADR-007']));
    expect([...ledger.items.values()].filter((p) => p.docRef === 'ADR-007').every((p) => p.status === 'superseded')).toBe(true);
    const s: any = await searchDecisions({ query: 'server-side retry idempotency key gateway' }, deps);
    expect(s.results.map((x: any) => x.statement)).toContain('Card payments may be retried once by the gateway, server-side only, reusing the same idempotency key.');
  });

  it('refuses vague input and unknown documents', async () => {
    const { deps, ledger } = await setup();
    const d = { ledger, getIssue: deps.getIssue, siteUrl: SITE };
    await expect(recordDecision({ statement: 'ok' }, d, { accountId: 'a' })).rejects.toThrow(/sentence/);
    await expect(recordDecision({ statement: 'We use Rust for the fees service.', supersedes: 'ADR-404' }, d, { accountId: 'a' })).rejects.toThrow(/ADR-404/);
  });
});

describe('explain-why', () => {
  it('tells the Postgres story oldest first, superseded part included', async () => {
    const { deps } = await setup();
    const r: any = await explainWhy({ topic: 'Postgres for the ledger' }, deps);
    const refs = r.timeline.map((t: any) => t.ref);
    expect(refs).toEqual(expect.arrayContaining(['ADR-011', 'ADR-015']));
    expect(refs.indexOf('ADR-011')).toBeLessThan(refs.indexOf('ADR-015'));
    const old = r.timeline.find((t: any) => t.status === 'superseded');
    expect(old).toMatchObject({ ref: 'ADR-011', supersededBy: { ref: 'ADR-015' } });
    expect(r.current.length).toBeGreaterThan(0);
  });

  it('says when there is no recorded decision', async () => {
    const { deps } = await setup();
    expect(await explainWhy({ topic: 'GraphQL federation' }, deps)).toMatchObject({ found: 0 });
  });
});

describe('who-knows', () => {
  it('ranks people from the ledger alone, with evidence', async () => {
    const { deps } = await setup();
    const r: any = await whoKnows({ topic: 'webhooks' }, deps);
    expect(r.people.length).toBeGreaterThan(0);
    expect(r.people[0].evidence.length).toBeGreaterThan(0);
    expect(r.people.every((p: any) => p.from === 'ledger')).toBe(true);
    expect(r.people.map((p: any) => p.name)).toContain('Lerato Nkosi');
  });

  it('puts the deciders of the retry decisions on top for payment retries', async () => {
    const { deps } = await setup();
    const r: any = await whoKnows({ topic: 'payment retries' }, deps);
    expect(r.people[0].name).toBe('Thandi Mokoena');
  });
});
