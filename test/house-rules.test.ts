// The house rules (src/shared/copy.ts HOUSE_RULES), one describe block per rule, each against the code
// that enforces it. If a rule changes, its wording in copy.ts and the README changes with it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ActionError, recordDecision } from '../src/actions/core';
import { MemoryAlertStore, overrideAlert, setState, type StoredAlert } from '../src/alerts/service';
import { MemoryActivityStore } from '../src/activity/log';
import { runMergeCheck, type PrClient } from '../apps/bitbucket/src/check';
import { extractConfluencePage } from '../src/ingest/confluence';
import { DEFAULT_SCOPE, issueInScope, scopedIssueReader } from '../src/ingest/scope';
import { upsertSource } from '../src/ledger/ingest';
import { MemoryStore } from '../src/ledger/store';
import { HOUSE_RULES, actions } from '../src/shared/copy';
import { gateDecision } from '../src/signoff/gate';
import { authorize, type Approver } from '../src/signoff/policy';
import type { Guardrail } from '../src/shared/types';
import { pageByTitle } from './fixtures/seed';

const SEV1: Guardrail = { incident: 'INC-12', severity: 'sev-1', incidentTypes: ['duplicate-charge'], owner: { accountIds: ['acc-thandi'], names: ['Thandi Mokoena'] }, triggerTerms: [] };
const SEV2: Guardrail = { ...SEV1, incident: 'INC-19', severity: 'sev-2' };
const APPROVERS: Approver[] = [
  { accountId: 'acc-thandi', role: 'Payments Engineering Lead' },
  { accountId: 'acc-lerato', role: 'Head of Payments' },
  { accountId: 'acc-neo', role: 'Risk & Compliance' },
];
const REASON = 'Server-side retry reusing the same idempotency key; reviewed with the gateway team.';

it('lists six house rules, each covered below', () => {
  expect(HOUSE_RULES).toHaveLength(6);
});

describe(HOUSE_RULES[0], () => {
  it('stops the guardrail’s owner, even when they are an approver', () => {
    for (const action of ['override', 'acknowledge', 'dismiss'] as const) {
      const r = authorize(action, { actorId: 'acc-thandi', approvers: APPROVERS, guardrail: SEV1, reason: REASON });
      expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/You own INC-12/) });
    }
  });

  it('stops the reporter or assignee of the work, even when they are an approver', () => {
    const r = authorize('override', { actorId: 'acc-lerato', approvers: APPROVERS, guardrail: SEV1, reason: REASON, causedBy: ['acc-dev', 'acc-lerato'] });
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/your work/) });
  });

  it('holds with no approvers configured', () => {
    expect(authorize('override', { actorId: 'acc-thandi', approvers: [], guardrail: SEV1, reason: REASON })).toMatchObject({ ok: false });
  });

  it('lets another approver sign off', () => {
    expect(authorize('override', { actorId: 'acc-neo', approvers: APPROVERS, guardrail: SEV1, reason: REASON, causedBy: ['acc-dev'] })).toEqual({ ok: true, role: 'Risk & Compliance' });
  });

  it('only applies to sev-1, and never stops anyone reopening an alert', () => {
    expect(authorize('acknowledge', { actorId: 'acc-thandi', approvers: APPROVERS, guardrail: SEV2, reason: REASON })).toMatchObject({ ok: true });
    expect(authorize('reopen', { actorId: 'acc-thandi', approvers: APPROVERS, guardrail: SEV1 })).toMatchObject({ ok: true });
  });

  it('the Bitbucket check never counts the pull request author’s own approval', async () => {
    const rules = {
      version: 1, generatedAt: '', site: '', approvers: [{ accountId: 'acc-dev', role: 'Head of Payments' }], protectedPaths: [],
      guardrails: [{ id: 'INC-12', kind: 'incident', title: 't', statement: 's', severity: 'sev-1', incidentTypes: ['retry-without-idempotency'], checkers: ['retry-without-idempotency'], url: '' }],
    };
    const diff = readFileSync(join(__dirname, 'fixtures', 'diffs', 'node_axios_retry.diff'), 'utf8');
    const client: PrClient = {
      pullRequest: async () => ({ id: 1, author: { account_id: 'acc-dev' }, destination: { commit: { hash: 'main' } }, participants: [{ approved: true, user: { account_id: 'acc-dev' } }] }),
      diff: async () => diff, rulesAt: async () => JSON.stringify(rules), comments: async () => [], comment: async () => {},
    };
    expect((await runMergeCheck('on-merge', client)).success).toBe(false);
  });
});

describe(HOUSE_RULES[1], () => {
  const manifest = readFileSync(join(__dirname, '..', 'manifest.yml'), 'utf8');
  const section = (name: string) => manifest.slice(manifest.indexOf(`\n  ${name}:`) + 1).split(/\n  [a-z]/)[0];

  it('exposes no action that signs off, overrides, acknowledges or dismisses', () => {
    const keys = [...section('action').matchAll(/- key: ([\w-]+)/g)].map((m) => m[1]);
    expect(keys.length).toBeGreaterThan(0);
    for (const k of keys) expect(k).not.toMatch(/sign|override|acknowledge|dismiss|approve|resolve/);
  });

  it('only reads, except record-decision, which Rovo runs as a CREATE action', () => {
    const verbs = [...section('action').matchAll(/- key: ([\w-]+)[\s\S]*?actionVerb: (\w+)/g)].map((m) => [m[1], m[2]]);
    for (const [key, verb] of verbs) expect(verb).toBe(key === 'record-decision' ? 'CREATE' : 'GET');
  });

  it('refuses to retire an incident guardrail through record-decision', async () => {
    const ledger = new MemoryStore();
    const pm = pageByTitle('Postmortem INC-12');
    await upsertSource(ledger, `confluence:${pm.id}`, extractConfluencePage(pm));
    const before = [...ledger.items.values()].map((p) => p.status);
    const run = recordDecision(
      { statement: 'Card payments may be retried automatically on timeout.', supersedes: 'INC-12' },
      { ledger, getIssue: async () => null, siteUrl: 'https://example.atlassian.net' },
      { accountId: 'acc-dev' },
    );
    await expect(run).rejects.toThrow(ActionError);
    await expect(run).rejects.toThrow(actions.agentCantSignOff('INC-12'));
    expect([...ledger.items.values()].map((p) => p.status)).toEqual(before);
  });

  it('can still supersede what the caller can see, and nothing they can’t', async () => {
    const ledger = new MemoryStore();
    await upsertSource(ledger, 'confluence:1000', extractConfluencePage(pageByTitle('ADR-007')));
    const d = { ledger, getIssue: async () => null, siteUrl: 'https://example.atlassian.net' };
    const hidden = recordDecision({ statement: 'Gateway retries reuse the idempotency key.', supersedes: 'ADR-007' }, { ...d, visible: async () => [] }, { accountId: 'a' });
    await expect(hidden).rejects.toThrow(/Couldn't find/);
    const r: any = await recordDecision({ statement: 'Gateway retries reuse the idempotency key.', supersedes: 'ADR-007' }, { ...d, visible: async (ps) => ps }, { accountId: 'a' });
    expect(r.superseded.length).toBeGreaterThan(0);
  });
});

describe(HOUSE_RULES[2], () => {
  it('needs a written reason to override or acknowledge', () => {
    for (const reason of ['', '   ', 'fine']) {
      expect(authorize('override', { actorId: 'u', approvers: [], reason })).toMatchObject({ ok: false });
      expect(authorize('acknowledge', { actorId: 'u', approvers: [], reason })).toMatchObject({ ok: false });
    }
  });

  it('keeps the activity log append-only: no way to edit or delete an event', () => {
    const methods = Object.getOwnPropertyNames(MemoryActivityStore.prototype).filter((m) => m !== 'constructor').sort();
    expect(methods).toEqual(['append', 'list']);
    const kvsStore = readFileSync(join(__dirname, '..', 'src', 'forge', 'activity.ts'), 'utf8');
    expect(kvsStore).not.toMatch(/kvs\.delete|\.delete\(/);
  });

  it('freezes an overridden alert: it can’t be reopened, acknowledged or dismissed afterwards', async () => {
    const ledger = new MemoryStore();
    await upsertSource(ledger, 'confluence:1000', extractConfluencePage(pageByTitle('ADR-007')));
    const p = [...ledger.items.values()][0]!;
    const alerts = new MemoryAlertStore();
    const a: StoredAlert = { id: 'PAY-41#ADR-007', issueKey: 'PAY-41', precedentId: p.id, type: 'conflict', score: 0.8, reasons: [], state: 'open', createdAt: '', updatedAt: '' };
    await alerts.put(a);
    const issue = { key: 'PAY-41', url: 'u', summary: 's', projectKey: 'PAY', components: [] };
    await overrideAlert({ alerts, ledger }, issue, a.id, { statement: 'Gateway retries reuse the key.', rationale: REASON }, { accountId: 'acc-neo' });
    for (const s of ['open', 'acknowledged', 'dismissed'] as const) {
      await expect(setState(alerts, 'PAY-41', a.id, s, 'acc-neo', REASON)).rejects.toThrow(/overridden/);
    }
    expect((await alerts.get(a.id))!.resolution).toMatchObject({ by: 'acc-neo', reason: REASON });
  });
});

describe(HOUSE_RULES[3], () => {
  const inc12 = () => extractConfluencePage(pageByTitle('Postmortem INC-12'));

  it('keeps an incident guardrail when its postmortem disappears', async () => {
    const store = new MemoryStore();
    await upsertSource(store, 'confluence:1001', inc12());
    const lessons = [...store.items.values()].filter((p) => p.guardrail);
    expect(lessons.length).toBeGreaterThan(0);
    const r = await upsertSource(store, 'confluence:1001', []);
    expect(r.retained).toBe(lessons.length);
    for (const l of lessons) expect(store.items.get(l.id)).toMatchObject({ status: 'active' });
  });

  it('retires a reworded lesson by the newer one, which supersedes it', async () => {
    const store = new MemoryStore();
    const first = inc12();
    await upsertSource(store, 'confluence:1001', first);
    const old = [...store.items.values()].find((p) => p.guardrail)!;
    const reworded = first.map((c) => (c.guardrail && c.source.id === old.source.id
      ? { ...c, statement: `${c.statement} Reworded after review.`, source: { ...c.source, id: `${c.source.id}x`, contentHash: 'changed' } }
      : c));
    await upsertSource(store, 'confluence:1001', reworded);
    expect(store.items.get(old.id)).toMatchObject({ status: 'superseded' });
    const newer = [...store.items.values()].find((p) => p.source.id === `${old.source.id}x`)!;
    expect(newer).toMatchObject({ status: 'active', supersedes: old.id });
  });

  it('still removes ordinary statements that vanished (they are not guardrails)', async () => {
    const store = new MemoryStore();
    const pg = pageByTitle('ADR-013');
    await upsertSource(store, `confluence:${pg.id}`, extractConfluencePage(pg));
    expect((await upsertSource(store, `confluence:${pg.id}`, [])).removed).toBeGreaterThan(0);
  });
});

describe(HOUSE_RULES[4], () => {
  it('never calls the reader for an issue outside the scope', async () => {
    const read = jest.fn(async (k: string) => ({ key: k }));
    const scoped = scopedIssueReader(DEFAULT_SCOPE, read);
    expect(await scoped('HR-7')).toBeNull();
    expect(await scoped('PAYROLL-1')).toBeNull(); // a prefix of an in-scope key is still another project
    expect(read).not.toHaveBeenCalled();
    expect(await scoped('PAY-41')).toEqual({ key: 'PAY-41' });
  });

  it('matches whole project keys only', () => {
    expect(issueInScope(DEFAULT_SCOPE, 'PAY-1')).toBe(true);
    expect(issueInScope(DEFAULT_SCOPE, 'PAYX-1')).toBe(false);
    expect(issueInScope({ spaceKeys: [], projectKeys: [] }, 'PAY-1')).toBe(false);
  });

  it('checks scope before any read in the resolvers, the panel badge and the gate', () => {
    const index = readFileSync(join(__dirname, '..', 'src', 'index.ts'), 'utf8');
    for (const fn of ['getPanel', 'setAlertState', 'overrideAlert', 'requestSignoff']) {
      const body = index.slice(index.indexOf(`resolver.define('${fn}'`)).split('resolver.define(')[1]!;
      expect(body.indexOf('issueInScope')).toBeGreaterThan(-1);
      expect(body.indexOf('issueInScope')).toBeLessThan(body.indexOf('userCan'));
    }
    const app = readFileSync(join(__dirname, '..', 'src', 'forge', 'app.ts'), 'utf8');
    const check = app.slice(app.indexOf('export async function checkIssue'));
    expect(check.indexOf('issueInScope')).toBeLessThan(check.indexOf('getIssue'));
  });
});

describe(HOUSE_RULES[5], () => {
  it('the gate only blocks on open repeat-incident or conflict alerts, never on its own errors', () => {
    expect(gateDecision('indeterminate', [])).toEqual({ result: true });
    const index = readFileSync(join(__dirname, '..', 'src', 'index.ts'), 'utf8');
    expect(index.slice(index.indexOf('export async function validateTransition'))).toMatch(/catch \(e\) \{[\s\S]*?return \{ result: true \}/);
  });

  it('the merge check passes with a message when the guardrails file is broken', async () => {
    const client: PrClient = {
      pullRequest: async () => ({ id: 1, destination: { commit: { hash: 'main' } } }),
      diff: async () => '', rulesAt: async () => '{not json', comments: async () => [], comment: async () => {},
    };
    expect(await runMergeCheck('on-merge', client)).toMatchObject({ success: true });
  });
});
