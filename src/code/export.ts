// Ledger → guardrails file. Jira-app side only (it reads Precedents); the result is what HQ's
// "Export guardrails for Bitbucket" downloads and what check-diff checks against.
import { CHECKERS, CHECKER_TYPES, type CheckerId, type ProtectedPath } from './checkers';
import { RULES_VERSION, sortGuardrails, type RuleApprover, type RuleGuardrail, type RulesFile } from './rules';
import { mergeGuardrails } from '../ingest/guardrail';
import { incidentTypesOf } from '../shared/payments';
import type { Precedent } from '../shared/types';

/** One entry per document (INC-12 is one guardrail, however many lessons it has). */
const docOf = (p: Precedent) => p.guardrail?.incident ?? p.docRef ?? p.source.id.split('#')[0]!;

export function guardrailsFromLedger(
  ps: Precedent[],
  o: { site: string; approvers: RuleApprover[]; protectedPaths: ProtectedPath[]; now?: Date },
): RulesFile {
  const groups = new Map<string, Precedent[]>();
  for (const p of ps) {
    if (p.status !== 'active') continue;
    const k = docOf(p);
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }
  const guardrails: RuleGuardrail[] = [];
  for (const [id, group] of groups) {
    const g = mergeGuardrails(group.map((p) => p.guardrail));
    const types = [...new Set([...(g?.incidentTypes ?? []), ...group.flatMap((p) => incidentTypesOf(p))])];
    const checkers = CHECKERS.filter((c): c is CheckerId => CHECKER_TYPES[c].some((t) => types.includes(t)));
    if (!checkers.length) continue;
    // Lead with the lesson that carries the guardrail, else the most confident statement.
    const lead = [...group].sort((a, b) => Number(!!b.guardrail) - Number(!!a.guardrail) || b.confidence - a.confidence)[0]!;
    const incident = !!g && group.some((p) => p.kind === 'lesson');
    guardrails.push({
      id, kind: incident ? 'incident' : 'decision',
      title: lead.title, statement: lead.statement,
      ...(g?.severity ? { severity: g.severity } : {}),
      ...(g?.impact ? { impact: g.impact } : {}),
      incidentTypes: types, checkers, url: lead.source.url,
    });
  }
  return {
    version: RULES_VERSION,
    generatedAt: (o.now ?? new Date()).toISOString(),
    site: o.site,
    approvers: o.approvers.map((a) => ({ accountId: a.accountId, role: a.role, ...(a.name ? { name: a.name } : {}) })),
    guardrails: sortGuardrails(guardrails),
    protectedPaths: o.protectedPaths,
  };
}
