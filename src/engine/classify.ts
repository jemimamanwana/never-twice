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
  | { kind: 'prohibits'; concept: Set<string>; clause: string; action?: string }
  | { kind: 'only'; subject: Set<string>; allowed: Set<string>; clause: string }
  | { kind: 'requires'; subject: Set<string>; required: Set<string>; clause: string };

function clauses(text: string): string[] {
  return splitSentences(text.endsWith('.') ? text : `${text}.`).flatMap((s) => s.split(/;/)).map((s) => s.trim()).filter(Boolean);
}

type ReadClause = { text: string; raw: string[]; clean: string[]; toks: string[][] };
let lastText: string | undefined;
let lastRead: ReadClause[] = [];

/**
 * A work item's clauses, split into words and tokenised once. Every candidate in one check is judged
 * against the same text, so this is the hot path; a one-entry cache is enough.
 */
function readText(text: string): ReadClause[] {
  if (text === lastText) return lastRead;
  lastRead = clauses(text).map((c) => {
    const raw = c.split(/\s+/);
    return { text: c, raw, clean: raw.map((w) => w.replace(/^[^\w-]+|[^\w-]+$/g, '')), toks: raw.map((w) => tokenize(w)) };
  });
  lastText = text;
  return lastRead;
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

/** Cues followed by a verb ("do not retry", "never store"); the rest ("no X", "not X") by a noun phrase. */
const VERB_CUE = /^(do not|don['’]t|never|must not|mustn['’]t|shall not|may not|will not|won['’]t|cannot|can['’]t|stop|stopped|no longer)$/i;
/** Verbs too general to be what a rule is about ("never use floats": the rule is about floats). */
const LIGHT = new Set(['use', 'using', 'be', 'have', 'do', 'make', 'allow', 'let', 'get', 'put', 'take', 'give', 'any'].flatMap((w) => tokenize(w)));
/** Words that end a noun phrase: "no client-side retries for card payments" is about retries. */
const NP_END = /^(for|on|in|from|with|to|of|without|during|including|unless|except|even|by|at|via|when|if|after|before|that|which|above|below|over|under|beyond|than|per|into|onto|across|within|between|through|until|while|because|as)$/i;

/**
 * The one word a prohibition is about: the verb after a verb cue, else the head of the noun phrase
 * after "no"/"not". Shared nouns around it (card, payment, webhook) set the scene; the action is
 * what makes work a violation. Undefined when no such word can be read.
 */
export function actionOf(cue: string, ruled: string): string | undefined {
  const words = ruled.split(/[\s,]+/).filter(Boolean);
  if (VERB_CUE.test(cue.trim())) {
    for (const w of words) {
      const t = tokenize(w)[0];
      if (t && !LIGHT.has(t)) return t;
    }
    return undefined;
  }
  const np: string[] = [];
  for (const w of words) {
    if (NP_END.test(w)) break;
    np.push(w);
  }
  const ts = tokenize(np.join(' '));
  return ts[ts.length - 1];
}

/** "X must Y", "X shall Y", "X always Y", "X needs to Y", "X requires Y". */
const MUST = /\b(must|shall|always|needs? to|has to|have to|requires?)\b/i;
/** "Y is required on X", "Y are mandatory for X". */
const REQUIRED = /\b(?:is|are)\s+(required|mandatory)\b/i;
/** Where a required phrase stops: "must carry a verified signature, checked before…" requires the signature. */
const PHRASE_END = /^(for|on|in|from|to|of|during|including|unless|except|even|by|at|via|when|if|after|before|that|which|so|because|while|until|and|or)$/i;

const phrase = (text: string) => {
  const out: string[] = [];
  for (const w of text.split(/\s+/).filter(Boolean)) {
    if (PHRASE_END.test(w.replace(/[^\w]/g, ''))) break;
    out.push(w);
    if (/[,]$/.test(w)) break;
  }
  return new Set(tokenize(out.join(' ')).filter((t) => !LIGHT.has(t)));
};

/** An obligation: what the rule requires (`required`) and of what (`subject`). */
function requirementOf(c: string): Rule | undefined {
  const r = REQUIRED.exec(c);
  if (r) {
    const after = c.slice(r.index + r[0].length).trim();
    // "Card data is required to be encrypted" reads like "must be encrypted".
    if (/^to\b/i.test(after)) {
      const subject = new Set(tokenize(c.slice(0, r.index))), required = phrase(after.slice(2));
      return subject.size && required.size ? { kind: 'requires', subject, required, clause: c } : undefined;
    }
    const required = new Set(tokenize(c.slice(0, r.index)).filter((t) => !LIGHT.has(t)));
    const subject = new Set(tokenize(after.split(CLAUSE_END)[0]));
    return subject.size && required.size ? { kind: 'requires', subject, required, clause: c } : undefined;
  }
  const m = MUST.exec(c);
  if (!m) return undefined;
  const subject = new Set(tokenize(c.slice(0, m.index)));
  const required = phrase(c.slice(m.index + m[0].length).split(CLAUSE_END)[0]);
  return subject.size && required.size ? { kind: 'requires', subject, required, clause: c } : undefined;
}

/** Taking a requirement away: "remove the second approver", "without a signature", "skip verification". */
const REMOVES = /^(remov\w*|delet\w*|disabl\w*|skip\w*|bypass\w*|drop\w*|strip\w*|without|no longer|turn(?:ing|s|ed)?\s+off|switch(?:ing|es|ed)?\s+off|relax\w*|waiv\w*)$/i;
/** Swapping one control for another is not taking it away. */
const REPLACES = /\b(replac\w*|swap\w*|upgrad\w*|rotat\w*|instead|in favou?r of)\b/i;

/**
 * Does the work take away something a rule requires, for what the rule covers? The terms it hits,
 * or null. "Disable signature verification on payout callbacks" against "payout callbacks must
 * carry a verified signature".
 */
export function removesRequirement(rule: Extract<Rule, { kind: 'requires' }>, issueText: string, issueTerms: Set<string>, where: Set<string>): string[] | null {
  const subject = [...rule.subject].filter((t) => !where.has(t) && issueTerms.has(t));
  if (!subject.length) return null;
  for (const { text: c, clean: words, toks } of readText(issueText)) {
    if (REPLACES.test(c)) continue;
    for (let i = 0; i < words.length; i++) {
      const two = `${words[i]} ${words[i + 1] ?? ''}`;
      if (!REMOVES.test(words[i]) && !REMOVES.test(two)) continue;
      const after = toks.slice(i + 1, i + 1 + ALIGN_WINDOW).flat();
      const hit = after.filter((t) => rule.required.has(t) && !where.has(t));
      if (hit.length) return [...new Set([...hit, ...subject])];
    }
  }
  return null;
}

/**
 * Parsed rules by precedent text. Rules depend only on the title and statement, and the same few
 * hundred precedents are judged against every work item, so parsing them once matters (the backtest
 * judges thousands of candidates per project). Bounded: cleared when it grows past the cap.
 */
const RULE_CACHE = new Map<string, Rule[]>();
const RULE_CACHE_MAX = 20_000;

/** The rules a precedent states, read from its statement and title. */
export function rulesOf(p: Pick<Precedent, 'title' | 'statement'>): Rule[] {
  const key = `${p.title}\u0000${p.statement}`;
  const hit = RULE_CACHE.get(key);
  if (hit) return hit;
  const rules = parseRules(p);
  if (RULE_CACHE.size >= RULE_CACHE_MAX) RULE_CACHE.clear();
  RULE_CACHE.set(key, rules);
  return rules;
}

function parseRules(p: Pick<Precedent, 'title' | 'statement'>): Rule[] {
  const rules: Rule[] = [];
  for (const c of [...clauses(p.statement), ...clauses(p.title)].map(withoutCitations).filter(Boolean)) {
    const neg = PROHIBITION.exec(c);
    if (neg) {
      const rest = c.slice(neg.index + neg[0].length);
      const end = rest.search(CLAUSE_END);
      const ruled = end < 0 ? rest : rest.slice(0, end);
      const concept = new Set(tokenize(ruled));
      const action = actionOf(neg[0], ruled);
      if (concept.size) rules.push({ kind: 'prohibits', concept, clause: c, ...(action && concept.has(action) ? { action } : {}) });
      continue;
    }
    const req = requirementOf(c);
    if (req) {
      rules.push(req);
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
  for (const { raw: words, toks } of readText(issueText)) {
    for (let i = 0; i < words.length; i++) {
      if (!toks[i].some((t) => terms.has(t))) continue;
      const before = words.slice(Math.max(0, i - ALIGN_WINDOW), i).join(' ');
      if (ALIGNED.test(before)) return true;
      // "No card data", "never on timeout": a bare negation right before the concept word.
      if (NEGATION_BEFORE.test(words.slice(Math.max(0, i - 2), i).join(' ') + ' ')) return true;
    }
  }
  return false;
}

/**
 * Words that mean the work prevents what an incident did ("Stop duplicate pushes", "Skip events
 * already sent", "Reject repeated charges"). Kept narrow on purpose: removal verbs ("remove the
 * duplicate check") and broad ones ("fix", "verify", "limit") are left out, because they also
 * appear in work that brings the incident back.
 */
const PREVENTIVE = /^(stop\w*|prevent\w*|avoid\w*|de-?dup\w*|reject\w*|suppress\w*|detect\w*)$/i;
/** "without dedup", "disable deduplication": a preventive word that is itself switched off. */
const UNDONE = /^(without|no|not|never|skip\w*|disabl\w*|remov\w*|bypass\w*|drop\w*|turn\w*|switch\w*|delet\w*|stop\w*)$/i;

/**
 * True when the work's wording right before an incident's matched words is preventive: a fix, not a
 * repeat. A preventive word counts only when nothing right before it undoes it.
 */
export function isRemediation(issueText: string, terms: Set<string>): boolean {
  for (const { clean: words, toks } of readText(issueText)) {
    for (let i = 0; i < words.length; i++) {
      if (!toks[i].some((t) => terms.has(t))) continue;
      for (let j = Math.max(0, i - ALIGN_WINDOW); j <= i; j++) {
        if (!PREVENTIVE.test(words[j])) continue;
        const undone = words.slice(Math.max(0, j - 2), j).some((w) => UNDONE.test(w));
        if (!undone) return true;
      }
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
  const rules = rulesOf(p);
  // Taking away what a rule requires is a conflict even if the same work seems to comply with another rule.
  for (const rule of rules) {
    if (rule.kind !== 'requires') continue;
    const hit = removesRequirement(rule, issueText, issueTerms, where);
    if (hit) return { type: 'conflict', terms: hit, rule };
  }
  for (const rule of rules) {
    if (rule.kind === 'requires') continue;
    if (rule.kind === 'prohibits') {
      const hit = what(rule.concept);
      if (!hit.length) continue;
      // One shared noun isn't a violation ("dashboard cards" vs "do not retry card payments"):
      // the work must name the ruled-out action, or share at least two of the rule's words.
      const decisive = !rule.action || hit.includes(rule.action) || hit.length >= Math.min(2, rule.concept.size);
      if (!decisive) continue;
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
