// Prompt 3 step 2: the Bitbucket merge check (apps/bitbucket) against a fake PR client and recorded diffs.
import { readFileSync } from 'fs';
import { join } from 'path';
import { blockComment, commentFooter, linkedKeys, runMergeCheck, type PrClient, type PullRequest } from '../apps/bitbucket/src/check';
import { checkDiff } from '../src/code/check';
import { RULES_VERSION, type RulesFile } from '../src/code/rules';

const diff = (name: string) => readFileSync(join(__dirname, 'fixtures', 'diffs', `${name}.diff`), 'utf8');

const RULES: RulesFile = {
  version: RULES_VERSION, generatedAt: '2026-12-15T00:00:00.000Z', site: 'https://kopano.atlassian.net',
  approvers: [{ accountId: 'acc-hop', role: 'Head of Payments', name: 'Lerato Nkosi' }],
  guardrails: [{
    id: 'INC-12', kind: 'incident', title: 'Duplicate card charges', statement: 'Never retry a payment without an idempotency key.',
    severity: 'sev-1', impact: '1,312 customers charged twice; R 418,920 refunded', incidentTypes: ['duplicate-charge', 'retry-without-idempotency'],
    checkers: ['retry-without-idempotency'], url: 'https://kopano.atlassian.net/wiki/x/inc12',
  }],
  protectedPaths: [],
};

const pr = (over: Partial<PullRequest> = {}): PullRequest => ({
  id: 7, title: 'PAY-41: retry card payments on timeout', description: '', author: { account_id: 'acc-dev' },
  source: { branch: { name: 'feature/PAY-41-retry' }, commit: { hash: 'abc123def4567890' } },
  destination: { branch: { name: 'main' }, commit: { hash: 'main0000' } },
  participants: [], ...over,
});

function fake(o: { pr?: PullRequest; diff?: string; rules?: unknown; comments?: string[] } = {}) {
  const posted: string[] = [];
  const asked: string[] = [];
  const client: PrClient = {
    pullRequest: async () => o.pr ?? pr(),
    diff: async () => o.diff ?? diff('node_axios_retry'),
    rulesAt: async (c) => { asked.push(c); return o.rules === null ? null : typeof o.rules === 'string' ? o.rules : JSON.stringify(o.rules ?? RULES); },
    comments: async () => [...(o.comments ?? []), ...posted],
    comment: async (m) => { posted.push(m); },
  };
  return { client, posted, asked };
}

describe('Bitbucket merge check', () => {
  it('blocks a retry without an idempotency key, citing INC-12, and comments once per commit', async () => {
    const f = fake();
    const r = await runMergeCheck('on-code-pushed', f.client);
    expect(r.success).toBe(false);
    expect(r.message).toBe('Blocked: This would repeat INC-12 (sev-1, duplicate charges to customers). Retry added around a payment call without an idempotency key in src/payments/charge.ts:6. Needs sign-off from Head of Payments.');
    expect(f.posted).toHaveLength(1);
    expect(f.posted[0]).toContain('[INC-12 ↗](https://kopano.atlassian.net/wiki/x/inc12)');
    expect(f.posted[0]).toContain('Impact last time: 1,312 customers charged twice; R 418,920 refunded.');
    expect(f.posted[0]).toContain('[PAY-41](https://kopano.atlassian.net/browse/PAY-41)');
    await runMergeCheck('on-code-pushed', f.client);
    expect(f.posted).toHaveLength(1);
  });

  it('reads the rules from the target branch, never the PR branch', async () => {
    const f = fake();
    await runMergeCheck('on-merge', f.client);
    expect(f.asked).toEqual(['main0000']);
  });

  it('re-checks quietly on merge and on review changes (no comment)', async () => {
    for (const t of ['on-merge', 'on-reviewer-status-changed']) {
      const f = fake();
      expect((await runMergeCheck(t, f.client)).success).toBe(false);
      expect(f.posted).toEqual([]);
    }
  });

  it('passes once a listed approver approves, and says who signed off', async () => {
    const f = fake({ pr: pr({ participants: [{ approved: true, user: { account_id: 'acc-hop', display_name: 'Lerato Nkosi' } }] }) });
    const r = await runMergeCheck('on-reviewer-status-changed', f.client);
    expect(r).toEqual({ success: true, message: expect.stringMatching(/^Signed off by Lerato Nkosi \(Head of Payments\)\. This would repeat INC-12/) });
  });

  it('does not count approvals from people who are not listed, or from the author', async () => {
    const others = pr({ author: { account_id: 'acc-hop' }, participants: [
      { approved: true, user: { account_id: 'acc-hop' } }, { approved: true, user: { account_id: 'acc-random' } }, { approved: false, user: { account_id: 'acc-x' } },
    ] });
    expect((await runMergeCheck('on-merge', fake({ pr: others }).client)).success).toBe(false);
  });

  it('passes the fixed change (same idempotency key on every attempt)', async () => {
    const r = await runMergeCheck('on-code-pushed', fake({ diff: diff('node_axios_retry_keyed') }).client);
    expect(r).toEqual({ success: true, message: 'No payment guardrail is broken (1 file checked).' });
  });

  it('passes with a hint when the target branch has no guardrails file, or a broken one', async () => {
    expect(await runMergeCheck('on-merge', fake({ rules: null }).client)).toEqual({ success: true, message: expect.stringMatching(/^No \.nevertwice\/guardrails\.json on main/) });
    expect(await runMergeCheck('on-merge', fake({ rules: '{nope' }).client)).toEqual({ success: true, message: expect.stringMatching(/^Couldn't read .* Not blocking/) });
  });

  it('keeps the check message short and points at the comment for the rest', async () => {
    const two = `${diff('node_axios_retry')}${diff('pan_logged')}`;
    const r = await runMergeCheck('on-merge', fake({ diff: two }).client);
    expect(r.message).toMatch(/\(\+1 more, see the Never Twice comment\)$/);
    expect(r.message.length).toBeLessThanOrEqual(900);
  });

  it('links Jira work from the title and branch, but not the guardrails themselves', () => {
    expect(linkedKeys(pr({ title: 'PAY-41 and INC-12', source: { branch: { name: 'PAY-50-x' } } }), RULES)).toEqual(['PAY-41', 'PAY-50']);
  });

  it('tells people how to get unblocked when no approvers are listed', () => {
    const rules = { ...RULES, approvers: [] };
    const md = blockComment(checkDiff(diff('node_axios_retry'), rules).findings, pr(), rules);
    expect(md).toContain('this check can only pass on a fix');
    expect(md.endsWith(commentFooter('abc123def4567890'))).toBe(true);
  });
});
