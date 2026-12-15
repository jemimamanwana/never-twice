// Ledger → guardrails file. Jira-app side only (it reads Precedents); the result is what HQ's
// "Export guardrails for Bitbucket" downloads and what check-diff checks against.
import { CHECKERS, CHECKER_TYPES, type CheckerId, type ProtectedPath } from './checkers';
import { RULES_VERSION, sortGuardrails, type RuleApprover, type RuleGuardrail, type RulesFile } from './rules';
import { mergeGuardrails } from '../ingest/guardrail';
import { incidentTypesOf } from '../shared/payments';
import { sourceKeyOf } from '../ledger/store';
import type { Precedent } from '../shared/types';

/** The Jira work item a precedent came from ("PAY-1"), if it came from Jira. */
export const jiraKey = (p: Precedent) => sourceKeyOf(p).match(/^(?:jira|manual):([A-Z][A-Z0-9_]+-\d+)$/)?.[1];

/** One entry per document (INC-12 is one guardrail, however many lessons it has); a Jira thread is its key. */
export const docOf = (p: Precedent) => p.guardrail?.incident ?? p.docRef ?? jiraKey(p) ?? sourceKeyOf(p);

/**
 * Where a rule links back to: the Jira incident for an incident (people act on the issue, the
 * postmortem is one click from it), the source comment or issue for a Jira decision, else the page.
 */
function linkOf(group: Precedent[], lead: Precedent, incident: boolean, site: string): string {
  const fromJira = group.find((p) => jiraKey(p) && (!incident || p.guardrail));
  if (fromJira) return incident ? `${site.replace(/\/+$/, '')}/browse/${jiraKey(fromJira)}` : fromJira.source.url;
  return lead.source.url;
}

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
      incidentTypes: types, checkers, url: linkOf(group, lead, incident, o.site),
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
