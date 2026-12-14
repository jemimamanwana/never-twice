// The guardrails file (.nevertwice/guardrails.json): what the Bitbucket merge check enforces, exported
// from the Jira app's ledger. Also the shape check-diff builds in memory. Platform-free and shared by
// both apps, so it must not import the engine or anything Forge.
import { CHECKERS, CHECKER_TYPES, type CheckerId, type Finding, type ProtectedPath } from './checkers';
import { incidentTypePhrase, type IncidentTypeId } from '../shared/payments';

export const RULES_PATH = '.nevertwice/guardrails.json';
export const RULES_VERSION = 1;

export type RuleGuardrail = {
  /** "INC-12", "ADR-007". */
  id: string;
  kind: 'incident' | 'decision';
  title: string;
  statement: string;
  severity?: 'sev-1' | 'sev-2' | 'sev-3';
  impact?: string;
  incidentTypes: IncidentTypeId[];
  checkers: CheckerId[];
  /** Link back to the guardrail's source (postmortem, ADR, incident issue). */
  url: string;
};

export type RuleApprover = { accountId: string; role: string; name?: string };

export type RulesFile = {
  version: number;
  generatedAt: string;
  /** The Jira site the guardrails came from. */
  site: string;
  approvers: RuleApprover[];
  guardrails: RuleGuardrail[];
  protectedPaths: ProtectedPath[];
  disabled?: CheckerId[];
};

const SEVERITIES = new Set(['sev-1', 'sev-2', 'sev-3']);
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Validates a guardrails file read from a repo (untrusted: anyone with write access can edit it). */
export function parseRules(json: unknown): RulesFile {
  const o = (json ?? {}) as Record<string, unknown>;
  if (o.version !== RULES_VERSION) throw new Error(`${RULES_PATH}: unsupported version (expected ${RULES_VERSION})`);
  const list = (v: unknown) => (Array.isArray(v) ? v.slice(0, 200) : []);
  const checkers = (v: unknown) => list(v).filter((c): c is CheckerId => CHECKERS.includes(c as CheckerId));
  return {
    version: RULES_VERSION,
    generatedAt: str(o.generatedAt, 40),
    site: str(o.site, 200),
    approvers: list(o.approvers)
      .map((a: any) => ({ accountId: str(a?.accountId, 128), role: str(a?.role, 60), ...(str(a?.name, 100) ? { name: str(a?.name, 100) } : {}) }))
      .filter((a) => a.accountId && a.role),
    guardrails: list(o.guardrails)
      .map((g: any): RuleGuardrail => ({
        id: str(g?.id, 60), kind: g?.kind === 'incident' ? 'incident' : 'decision', title: str(g?.title, 200), statement: str(g?.statement, 1000),
        ...(SEVERITIES.has(g?.severity) ? { severity: g.severity } : {}),
        ...(str(g?.impact, 300) ? { impact: str(g?.impact, 300) } : {}),
        incidentTypes: list(g?.incidentTypes).filter((t): t is IncidentTypeId => typeof t === 'string').slice(0, 10),
        checkers: checkers(g?.checkers),
        url: /^https:\/\//.test(str(g?.url, 500)) ? str(g?.url, 500) : '',
      }))
      .filter((g) => g.id && g.checkers.length),
    protectedPaths: list(o.protectedPaths)
      .map((p: any) => ({ glob: str(p?.glob, 200), ...(str(p?.reason, 200) ? { reason: str(p?.reason, 200) } : {}) }))
      .filter((p) => p.glob),
    disabled: checkers(o.disabled),
  };
}

const SEV_RANK: Record<string, number> = { 'sev-1': 0, 'sev-2': 1, 'sev-3': 2 };

/** Incidents first (by severity), then decisions: the order a finding cites its guardrails in. */
export function sortGuardrails(gs: RuleGuardrail[]): RuleGuardrail[] {
  return [...gs].sort((a, b) =>
    (a.kind === b.kind ? 0 : a.kind === 'incident' ? -1 : 1) || (SEV_RANK[a.severity ?? ''] ?? 3) - (SEV_RANK[b.severity ?? ''] ?? 3) || a.id.localeCompare(b.id));
}

export const orList = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} or ${xs[xs.length - 1]}`);

/** "This would repeat INC-12 (sev-1, duplicate charges to customers)." */
export function headline(g: RuleGuardrail): string {
  if (g.kind === 'incident') {
    const type = g.incidentTypes[0];
    const what = [g.severity, type && incidentTypePhrase(type)].filter(Boolean).join(', ');
    return `This would repeat ${g.id}${what ? ` (${what})` : ''}.`;
  }
  return `This goes against ${g.id}: ${g.title.replace(/[.\s]+$/, '')}.`;
}

export type Explained = Finding & {
  /** Guardrails this finding breaks, lead first. Empty for a protected path with no matching guardrail. */
  guardrails: RuleGuardrail[];
  message: string;
};

/**
 * One sentence per finding, in the voice of the panel:
 * "This would repeat INC-12 (sev-1, duplicate charges to customers). Retry added around a payment call
 *  without an idempotency key in src/charge.ts:42. Needs sign-off from Head of Payments."
 */
export function explainFindings(findings: Finding[], rules: Pick<RulesFile, 'guardrails' | 'approvers'>): Explained[] {
  const roles = [...new Set(rules.approvers.map((a) => a.role))];
  return findings.map((f) => {
    const types = new Set(CHECKER_TYPES[f.checker]);
    const gs = sortGuardrails(rules.guardrails.filter((g) => g.checkers.includes(f.checker) || g.incidentTypes.some((t) => types.has(t))));
    const lead = gs[0];
    const where = `${f.what} in ${f.file}:${f.line}.`;
    const signoff = roles.length ? ` Needs sign-off from ${orList(roles)}.` : '';
    const message = `${lead ? `${headline(lead)} ` : ''}${where}${signoff}`;
    return { ...f, guardrails: gs, message };
  });
}
