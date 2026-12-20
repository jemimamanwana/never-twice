// Rule-based conflict classification (CLAUDE.md §4). Everything here is explainable: each rule
// yields the exact words that triggered it, which become the alert's reasons.
import { splitSentences } from '../ingest/patterns';
import { tokenize } from '../shared/text';
import type { Precedent } from '../shared/types';

/** Words that make a precedent a prohibition. The clause after the cue is what it rules out. */
const PROHIBITION = /\b(do not|don['’]t|never|must not|mustn['’]t|shall not|may not|will not|won['’]t|cannot|can['’]t|not|no|no longer|removed|deprecated|stop|stopped|forbidden|banned)\b/i;
/** "X ... only for Y": X is restricted to Y. */
const ONLY = /\bonly\b/i;
const CLAUSE_END = /[.;:!?]/;

export type Rule =
  | { kind: 'prohibits'; concept: Set<string>; clause: string }
  | { kind: 'only'; subject: Set<string>; allowed: Set<string>; clause: string };

function clauses(text: string): string[] {
  return splitSentences(text.endsWith('.') ? text : `${text}.`).flatMap((s) => s.split(/;/)).map((s) => s.trim()).filter(Boolean);
}

/**
 * A document reference inside a rule is a citation, not part of what the rule allows or forbids:
 * "SMS is transactional only (ADR-012)" restates ADR-012; it doesn't restrict SMS to "adr".
 * Removes "(ADR-012)", "(see INC-12, PAY-7)" and bare "ADR-012"-style keys before a rule is read.
 */
export const withoutCitations = (clause: string) =>
  clause
    .replace(/\(\s*(?:see\s+|per\s+|cf\.?\s+)?[A-Z][A-Z0-9]+-\d+(?:\s*[,/&]\s*[A-Z][A-Z0-9]+-\d+)*\s*\)/g, ' ')
    .replace(/\b[A-Z][A-Z0-9]+-\d+\b/g, ' ')
    .replace(/\s+([.,;:!?])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();

/** The rules a precedent states, read from its statement and title. */
export function rulesOf(p: Pick<Precedent, 'title' | 'statement'>): Rule[] {
  const rules: Rule[] = [];
  for (const c of [...clauses(p.statement), ...clauses(p.title)].map(withoutCitations).filter(Boolean)) {
    const neg = PROHIBITION.exec(c);
    if (neg) {
      const rest = c.slice(neg.index + neg[0].length);
      const end = rest.search(CLAUSE_END);
      const concept = new Set(tokenize(end < 0 ? rest : rest.slice(0, end)));
      if (concept.size) rules.push({ kind: 'prohibits', concept, clause: c });
      continue;
    }
    const only = ONLY.exec(c);
    if (only) {
      const subject = new Set(tokenize(c.slice(0, only.index)));
      const allowed = new Set(tokenize(c.slice(only.index + only[0].length)));
      // "Saved cards use gateway tokens only" has nothing after "only" to compare against: not checkable.
      if (subject.size && allowed.size) rules.push({ kind: 'only', subject, allowed, clause: c });
    }
  }
  return rules;
}

/**
 * Verbs that mean the issue works *with* a prohibition rather than against it ("Remove auto-retry",
 * "Reject unsigned webhooks", "Poll instead of retrying"). Bare negations are handled separately,
 * because "Partner X cannot sign webhooks yet" describes a problem, not compliance.
 */
const ALIGNED = /\b(remov\w*|delet\w*|disabl\w*|stop\w*|prevent\w*|reject\w*|block\w*|verif\w*|enforc\w*|forbid\w*|ban|bans|banning|deprecat\w*|instead of|rather than|get rid of|clean up|kill)\b/i;
const NEGATION_BEFORE = /\b(no|never|not|without|avoid|avoiding)\s+(\w+\s+){0,1}$/i;

/** How close (in words) a complying verb must be to the word it acts on: "reject any webhook", not
 * "block risky cards before authorisation by calling the partner". */
const ALIGN_WINDOW = 4;

/** True when the issue's own wording around `terms` already complies with the rule. */
export function isAligned(issueText: string, terms: Set<string>): boolean {
  for (const s of clauses(issueText)) {
    const words = s.split(/\s+/);
    for (let i = 0; i < words.length; i++) {
      if (!tokenize(words[i]).some((t) => terms.has(t))) continue;
      const before = words.slice(Math.max(0, i - ALIGN_WINDOW), i).join(' ');
      if (ALIGNED.test(before)) return true;
      // "No card data", "never on timeout": a bare negation right before the concept word.
      if (NEGATION_BEFORE.test(words.slice(Math.max(0, i - 2), i).join(' ') + ' ')) return true;
    }
  }
  return false;
}

export type Verdict =
  | { type: 'conflict'; terms: string[]; rule: Rule }
  | { type: 'aligned'; terms: string[] }
  | { type: 'none' };

/** Does the issue propose something the precedent rules out? */
export function judge(p: Pick<Precedent, 'title' | 'statement' | 'scope'>, issueText: string, issueTerms: Set<string>): Verdict {
  let aligned: string[] | null = null;
  // Component names ("payments-gateway") say where a rule applies, not what it rules out; scope is scored separately.
  const where = new Set(p.scope.components.flatMap((c) => tokenize(c)));
  const what = (ts: Set<string>) => [...ts].filter((t) => !where.has(t) && issueTerms.has(t));
  for (const rule of rulesOf(p)) {
    if (rule.kind === 'prohibits') {
      const hit = what(rule.concept);
      if (!hit.length) continue;
      if (isAligned(issueText, new Set(hit))) aligned ??= hit;
      else return { type: 'conflict', terms: hit, rule };
    } else {
      const hit = what(rule.subject);
      if (!hit.length) continue;
      const usesAllowed = [...rule.allowed].some((t) => issueTerms.has(t));
      if (usesAllowed || isAligned(issueText, new Set(hit))) aligned ??= hit;
      else return { type: 'conflict', terms: hit, rule };
    }
  }
  return aligned ? { type: 'aligned', terms: aligned } : { type: 'none' };
}
