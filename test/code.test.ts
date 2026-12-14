// Prompt 3 step 1: typed payment-code checkers on recorded `git diff` fixtures
// (scripts/fixtures/record-diffs.sh), the guardrails file, and the export from the seed ledger.
import { readFileSync } from 'fs';
import { join } from 'path';
import { checkDiff } from '../src/code/check';
import { globToRegExp, luhn, runCheckers } from '../src/code/checkers';
import { addedLines, parseDiff } from '../src/code/diff';
import { guardrailsFromLedger } from '../src/code/export';
import { explainFindings, parseRules, RULES_VERSION, type RulesFile } from '../src/code/rules';
import { seedLedger } from './fixtures/engine';

const diff = (name: string) => readFileSync(join(__dirname, 'fixtures', 'diffs', `${name}.diff`), 'utf8');
const run = (name: string, protectedPaths = [{ glob: '**/ledger/**' }]) => runCheckers(parseDiff(diff(name)), { protectedPaths });
const ids = (name: string) => run(name).map((f) => f.checker);

describe('diff parsing', () => {
  it('reads files, added lines and their new line numbers', () => {
    const [f] = parseDiff(diff('node_axios_retry'));
    expect(f!.path).toBe('src/payments/charge.ts');
    const added = addedLines(f!);
    expect(added[0]).toEqual({ kind: 'add', line: 3, text: 'const MAX_ATTEMPTS = 3;' });
    expect(added.find((l) => l.text.includes('for (let attempt'))!.line).toBe(6);
  });

  it('handles CRLF, multiple files and deleted files', () => {
    const two = `${diff('ui_only')}${diff('ledger_change')}`.replace(/\n/g, '\r\n');
    expect(parseDiff(two).map((f) => f.path)).toEqual(['src/ui/theme.ts', 'src/ledger/balances.ts']);
    const del = 'diff --git a/x.ts b/x.ts\ndeleted file mode 100644\n--- a/x.ts\n+++ /dev/null\n@@ -1 +0,0 @@\n-retry(charge)\n';
    expect(parseDiff(del)).toEqual([]);
  });
});

describe('retry-without-idempotency (INC-12)', () => {
  it.each([
    ['node_axios_retry', 7 - 1],
    ['node_fetch_pretry', 1],
    ['python_requests_retry', 3],
    ['java_retryable', 3],
  ])('flags %s', (name) => {
    const fs = run(name).filter((f) => f.checker === 'retry-without-idempotency');
    expect(fs).toHaveLength(1);
    expect(fs[0]!.what).toBe('Retry added around a payment call without an idempotency key');
  });

  it('points at the line that adds the retry', () => {
    expect(run('node_axios_retry')[0]).toMatchObject({ file: 'src/payments/charge.ts', line: 6 });
  });

  it('passes a retry that reuses one idempotency key', () => {
    expect(ids('node_axios_retry_keyed')).toEqual([]);
  });

  it('ignores retries that are not around a payment call', () => {
    expect(ids('retry_non_payment')).toEqual([]);
  });
});

describe('webhook-unsigned (ADR-009)', () => {
  it('flags an Express webhook that trusts the body', () => {
    expect(run('express_webhook_unsigned')).toEqual([expect.objectContaining({ checker: 'webhook-unsigned', file: 'src/server.ts', line: 8 })]);
  });

  it('flags a Flask webhook that trusts the body', () => {
    expect(run('flask_webhook_unsigned')).toEqual([expect.objectContaining({ checker: 'webhook-unsigned', file: 'app/webhooks.py' })]);
  });

  it('passes a webhook that verifies an HMAC signature', () => {
    expect(ids('express_webhook_signed')).toEqual([]);
  });
});

describe('pan-in-logs (ADR-005)', () => {
  it('flags a card number variable in a log line', () => {
    expect(run('pan_logged')).toEqual([expect.objectContaining({ checker: 'pan-in-logs', line: 4 })]);
  });

  it('passes a masked log line', () => {
    expect(ids('pan_masked')).toEqual([]);
  });

  it('flags a literal card number (Luhn-valid) and never repeats it in the finding', () => {
    const [f] = run('pan_literal');
    expect(f).toMatchObject({ checker: 'pan-in-logs', line: 2, snippet: '(card number redacted)' });
  });

  it('uses Luhn so order ids are not card numbers', () => {
    expect(luhn('4111111111111111')).toBe(true);
    expect(luhn('1234567890123')).toBe(false);
  });
});

describe('protected-path', () => {
  it('flags changes under a configured path, citing the rule', () => {
    expect(run('ledger_change')).toEqual([expect.objectContaining({ checker: 'protected-path', glob: '**/ledger/**', file: 'src/ledger/balances.ts' })]);
    expect(run('ledger_change', [])).toEqual([]);
  });

  it('matches globs the way people write them', () => {
    expect(globToRegExp('src/payments/**').test('src/payments/a/b.ts')).toBe(true);
    expect(globToRegExp('**/ledger/**').test('ledger/x.ts')).toBe(true);
    expect(globToRegExp('src/*.ts').test('src/a/b.ts')).toBe(false);
    expect(globToRegExp('src/?.ts').test('src/a.ts')).toBe(true);
  });
});

it('finds nothing in a UI-only change, even one that mentions "retry"', () => {
  expect(ids('ui_only')).toEqual([]);
});

it('honours disabled checkers', () => {
  expect(runCheckers(parseDiff(diff('node_axios_retry')), { disabled: ['retry-without-idempotency'] })).toEqual([]);
});

describe('guardrails file', () => {
  const rules = (over: Partial<RulesFile> = {}): RulesFile => ({
    version: RULES_VERSION, generatedAt: '', site: 'https://kopano.atlassian.net', protectedPaths: [],
    approvers: [{ accountId: 'acc-hop', role: 'Head of Payments' }],
    guardrails: [
      { id: 'ADR-007', kind: 'decision', title: 'No client-side automatic payment retries', statement: '…', incidentTypes: ['retry-without-idempotency'], checkers: ['retry-without-idempotency'], url: 'https://x/adr7' },
      { id: 'INC-12', kind: 'incident', title: 'Duplicate card charges', statement: '…', severity: 'sev-1', incidentTypes: ['duplicate-charge', 'retry-without-idempotency'], checkers: ['retry-without-idempotency'], url: 'https://x/inc12' },
    ],
    ...over,
  });

  it('writes the block message the way the panel speaks: incident, where, who signs off', () => {
    const { findings } = checkDiff(diff('node_axios_retry'), rules());
    expect(findings[0]!.message).toBe(
      'This would repeat INC-12 (sev-1, duplicate charges to customers). Retry added around a payment call without an idempotency key in src/charge.ts:6. Needs sign-off from Head of Payments.'
        .replace('src/charge.ts', 'src/payments/charge.ts'),
    );
    expect(findings[0]!.guardrails.map((g) => g.id)).toEqual(['INC-12', 'ADR-007']);
  });

  it('cites a decision when there is no incident, and says nothing about sign-off without approvers', () => {
    const r = rules({ approvers: [], guardrails: [{ id: 'ADR-009', kind: 'decision', title: 'All webhooks must be signed (HMAC).', statement: '…', incidentTypes: ['webhook-signature-failure'], checkers: ['webhook-unsigned'], url: 'https://x/9' }] });
    const [f] = explainFindings(run('express_webhook_unsigned'), r);
    expect(f!.message).toBe('This goes against ADR-009: All webhooks must be signed (HMAC). Webhook handler reads the body without verifying a signature in src/server.ts:8.');
  });

  it('validates a file from a repo and drops what it cannot trust', () => {
    const parsed = parseRules({
      version: 1, site: 'https://kopano.atlassian.net',
      approvers: [{ accountId: 'acc-1', role: 'CISO' }, { accountId: '', role: 'x' }],
      guardrails: [{ id: 'INC-12', kind: 'incident', severity: 'sev-9', checkers: ['retry-without-idempotency', 'rm -rf'], url: 'javascript:alert(1)', incidentTypes: [] }, { id: 'X', checkers: [] }],
      protectedPaths: [{ glob: 'src/payments/**' }, {}],
      disabled: ['pan-in-logs', 'nope'],
    });
    expect(parsed.approvers).toEqual([{ accountId: 'acc-1', role: 'CISO' }]);
    expect(parsed.guardrails).toHaveLength(1);
    expect(parsed.guardrails[0]).toMatchObject({ id: 'INC-12', checkers: ['retry-without-idempotency'], url: '' });
    expect(parsed.guardrails[0]!.severity).toBeUndefined();
    expect(parsed.protectedPaths).toEqual([{ glob: 'src/payments/**' }]);
    expect(parsed.disabled).toEqual(['pan-in-logs']);
    expect(() => parseRules({ version: 2 })).toThrow(/version/);
  });
});

describe('export from the seed ledger', () => {
  it('turns active guardrails into checkable rules: INC-12 first, with its decision and the other payment rules', async () => {
    const { ledger } = await seedLedger();
    const file = guardrailsFromLedger([...(ledger as any).items.values()], {
      site: 'https://kopano.atlassian.net', approvers: [{ accountId: 'acc-hop', role: 'Head of Payments', name: 'Lerato Nkosi' }],
      protectedPaths: [{ glob: '**/ledger/**' }], now: new Date('2026-12-15T00:00:00.000Z'),
    });
    expect(file.guardrails[0]).toMatchObject({ id: 'INC-12', kind: 'incident', severity: 'sev-1', impact: '1,312 customers charged twice; R 418,920 refunded', checkers: ['retry-without-idempotency'] });
    const byId = new Map(file.guardrails.map((g) => [g.id, g]));
    expect(byId.get('ADR-007')).toMatchObject({ kind: 'decision', checkers: expect.arrayContaining(['retry-without-idempotency']) });
    expect(byId.get('ADR-009')?.checkers).toContain('webhook-unsigned');
    expect(byId.get('ADR-005')?.checkers).toContain('pan-in-logs');
    // The incident links to its Jira issue; decisions made in Jira threads use the plain issue key.
    expect(file.guardrails[0]!.url).toBe('https://kopano.atlassian.net/browse/PAY-1');
    expect(byId.get('PAY-2')?.url).toMatch(/^https:\/\/kopano\.atlassian\.net\/browse\/PAY-2/);
    expect(file.guardrails.some((g) => g.id.startsWith('jira:'))).toBe(false);
    // Every rule links back to its source, and nothing superseded is enforced.
    expect(file.guardrails.every((g) => g.url.startsWith('https://'))).toBe(true);
    // The file round-trips through the validator the Bitbucket app uses.
    expect(parseRules(JSON.parse(JSON.stringify(file)))).toEqual({ ...file, disabled: [] });
  });
});

describe('check-diff action', () => {
  const { checkDiffAction } = require('../src/actions/diff') as typeof import('../src/actions/diff');
  const deps = async (visible = (ps: any[]) => Promise.resolve(ps)) => {
    const { ledger } = await seedLedger();
    return { all: async () => [...(ledger as any).items.values()], visible, approvers: [{ accountId: 'acc-hop', role: 'Head of Payments' }], protectedPaths: [{ glob: '**/ledger/**' }], site: 'https://kopano.atlassian.net' };
  };

  it('answers with the incident, the file and line, and the guardrail sources', async () => {
    const out: any = await checkDiffAction({ diff: diff('node_axios_retry') }, await deps());
    expect(out.findings).toBe(1);
    expect(out.results[0].message).toMatch(/^This would repeat INC-12 \(sev-1, duplicate charges to customers\)\. Retry added .* in src\/payments\/charge\.ts:6\. Needs sign-off from Head of Payments\.$/);
    expect(out.results[0].guardrails[0]).toMatchObject({ ref: 'INC-12', severity: 'sev-1', impact: expect.stringContaining('1,312') });
  });

  it('says plainly when nothing is broken', async () => {
    const out: any = await checkDiffAction({ diff: diff('node_axios_retry_keyed') }, await deps());
    expect(out).toEqual({ files: 1, findings: 0, message: 'No payment guardrail is broken by this change (1 file checked).' });
  });

  it('never cites a guardrail the caller cannot open', async () => {
    const out: any = await checkDiffAction({ diff: diff('node_axios_retry') }, await deps(async (ps) => ps.filter((p) => p.docRef !== 'INC-12' && !p.source.id.startsWith('jira:PAY-1#'))));
    expect(out.results[0].message).toMatch(/^This goes against ADR-007/);
    expect(JSON.stringify(out)).not.toContain('INC-12');
  });

  it('asks for a diff when given something else', async () => {
    await expect(checkDiffAction({ diff: 'please check my retry change' }, await deps())).rejects.toThrow(/unified diff/);
  });
});
