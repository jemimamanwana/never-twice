// check-diff: payment-code checkers on a diff, cited against the ledger's guardrails. Platform-free;
// the Forge wrapper supplies the ledger, the caller's visibility filter and the settings.
import { checkDiff } from '../code/check';
import type { ProtectedPath } from '../code/checkers';
import { guardrailsFromLedger } from '../code/export';
import type { RuleApprover } from '../code/rules';
import type { Precedent } from '../shared/types';
import { ActionError } from './core';

export type DiffDeps = {
  all(): Promise<Precedent[]>;
  /** Drops precedents whose source the caller can't open: a finding never cites what they can't see. */
  visible(ps: Precedent[]): Promise<Precedent[]>;
  approvers: RuleApprover[];
  protectedPaths: ProtectedPath[];
  site: string;
};

export async function checkDiffAction(input: { diff?: unknown }, deps: DiffDeps) {
  const diff = typeof input.diff === 'string' ? input.diff : '';
  if (!/^(diff --git |--- |\+\+\+ |@@ )/m.test(diff)) {
    throw new ActionError('Paste a unified diff (the output of `git diff`), e.g. `git diff main...HEAD`.');
  }
  const rules = guardrailsFromLedger(await deps.visible(await deps.all()), deps);
  const { files, findings, truncated } = checkDiff(diff, rules);
  const note = truncated ? ' Only the first 500,000 characters were checked.' : '';
  if (!findings.length) {
    return { files, findings: 0, message: `No payment guardrail is broken by this change (${files} file${files === 1 ? '' : 's'} checked).${note}` };
  }
  return {
    files,
    findings: findings.length,
    results: findings.map((f) => ({
      message: f.message,
      checker: f.checker, file: f.file, line: f.line, snippet: f.snippet,
      guardrails: f.guardrails.slice(0, 3).map((g) => ({
        ref: g.id, kind: g.kind, title: g.title, statement: g.statement,
        ...(g.severity ? { severity: g.severity } : {}), ...(g.impact ? { impact: g.impact } : {}), source: g.url,
      })),
    })),
    ...(note ? { note: note.trim() } : {}),
  };
}
