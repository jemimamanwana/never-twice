// Turns an incident lesson into a guardrail: which incident, how bad, what it cost, what kind of
// payments failure, and who owns it. Pure: extractors pass in what they read from the document.
import { incidentTypesIn } from '../shared/payments';
import { topTerms } from '../shared/text';
import type { Guardrail, Severity } from '../shared/types';
import { splitSentences } from './patterns';

/** "SEV-1", "sev 2", "Sev3", a "sev-1" label… → 'sev-1'. Anything else → undefined. */
export function parseSeverity(text: string | undefined): Severity | undefined {
  const m = text?.match(/\bsev(?:erity)?[\s-]*([1-3])\b/i);
  return m ? (`sev-${m[1]}` as Severity) : undefined;
}

// A count of customers/payments/charges, or an amount of money in a common currency notation.
const PEOPLE = /\b\d[\d,.\s]*\s*(customers?|users?|merchants?|cardholders?|payments?|charges?|transactions?)\b/i;
const MONEY = /(\b(R|ZAR|USD|EUR|GBP|KES|NGN)\s?\d[\d,.\s]*\d|[$€£]\s?\d[\d,.]*\d?)/;

/**
 * The impact line. A document's own "Impact:" field wins; otherwise the summary sentences that
 * count customers or name an amount (at most two, so the card stays readable).
 */
export function impactLine(field: string | undefined, summary: string | undefined): string | undefined {
  const own = field?.trim();
  if (own) return own.slice(0, 200);
  const hits = splitSentences(summary ?? '').filter((s) => PEOPLE.test(s) || MONEY.test(s)).slice(0, 2);
  return hits.length ? hits.join(' ').slice(0, 200) : undefined;
}

export type GuardrailInput = {
  incident: string | undefined;
  severity?: string;
  impact?: string;
  /** The document's own "Incident type" text, if any: it decides the order of types. */
  declaredType?: string;
  /** Title + statement of the lesson, used when the document declares no type. */
  text: string;
  owner: { accountIds: string[]; names: string[] };
  statement: string;
};

/** Null without an incident reference: a lesson nobody can point to isn't a guardrail. */
export function buildGuardrail(g: GuardrailInput): Guardrail | undefined {
  if (!g.incident) return undefined;
  const declared = incidentTypesIn(g.declaredType ?? '');
  const inferred = incidentTypesIn(g.text);
  const incidentTypes = [...new Set([...declared, ...inferred])];
  const severity = parseSeverity(g.severity);
  return {
    incident: g.incident,
    ...(severity ? { severity } : {}),
    ...(g.impact ? { impact: g.impact } : {}),
    incidentTypes,
    owner: { accountIds: [...g.owner.accountIds], names: [...g.owner.names] },
    triggerTerms: topTerms(g.statement, 6),
  };
}

/**
 * The fullest guardrail among several precedents of one incident: the postmortem knows the impact,
 * the Jira issue may know only the severity label. Fields are filled from the first that has them.
 */
export function mergeGuardrails(gs: (Guardrail | undefined)[]): Guardrail | undefined {
  const list = gs.filter((g): g is Guardrail => !!g);
  if (!list.length) return undefined;
  const first = <K extends keyof Guardrail>(k: K) => list.find((g) => g[k] !== undefined && (!Array.isArray(g[k]) || (g[k] as unknown[]).length))?.[k];
  return {
    incident: list[0].incident,
    ...(first('severity') ? { severity: first('severity') } : {}),
    ...(first('impact') ? { impact: first('impact') } : {}),
    incidentTypes: [...new Set(list.flatMap((g) => g.incidentTypes))],
    owner: list.find((g) => g.owner.names.length || g.owner.accountIds.length)?.owner ?? { accountIds: [], names: [] },
    triggerTerms: [...new Set(list.flatMap((g) => g.triggerTerms))].slice(0, 12),
  };
}
