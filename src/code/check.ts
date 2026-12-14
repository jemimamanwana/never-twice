// One entry point for both apps: diff text + rules → explained findings.
import { runCheckers } from './checkers';
import { parseDiff } from './diff';
import { explainFindings, type Explained, type RulesFile } from './rules';

export const MAX_DIFF_CHARS = 500_000;

export function checkDiff(diff: string, rules: RulesFile): { files: number; findings: Explained[]; truncated: boolean } {
  const truncated = diff.length > MAX_DIFF_CHARS;
  const files = parseDiff(truncated ? diff.slice(0, MAX_DIFF_CHARS) : diff);
  const findings = runCheckers(files, { disabled: rules.disabled, protectedPaths: rules.protectedPaths });
  return { files: files.length, findings: explainFindings(findings, rules), truncated };
}
