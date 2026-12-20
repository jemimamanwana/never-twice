// The Precedent Engine (CLAUDE.md §4): BM25 retrieval plus structured signals, then a rule-based
// classifier. Every alert carries the reasons that produced it.
//
//   score = 0.55·text + 0.15·tagOverlap + 0.15·scopeMatch + 0.10·recency/status + 0.05·linkProximity
import { sourceKeyOf } from '../ledger/store';
import { docRefs, issueKeys, tokenize, tokenizeSurface } from '../shared/text';
import { mergeGuardrails } from '../ingest/guardrail';
import { incidentTypePhrase } from '../shared/payments';
import type { AlertType, Guardrail, Precedent } from '../shared/types';
import { termsOf, type Bm25Index } from './bm25';
import { isRemediation, judge } from './classify';
import { alertThresholdFor, type EngineSettings } from './settings';

export type WorkItem = {
  key?: string;
  projectKey: string;
  summary: string;
  description: string;
  labels: string[];
  components: string[];
  linkedIssueKeys: string[];
};

export type Signals = { text: number; tag: number; scope: number; recency: number; link: number };

export type Match = {
  precedent: Precedent;
  type: AlertType;
  score: number;
  /** One plain-English sentence: what this means for the work item. */
  verdict: string;
  reasons: string[];
  signals: Signals;
  matchedTerms: string[];
  /** Other evidence from the same document with a different verdict, e.g. the decision taken in an incident's thread. */
  supporting?: Match[];
};

export interface EngineDeps {
  /** The index with (at least) the postings for `terms`, or null when nothing is indexed yet. */
  loadIndex(terms: Set<string>): Promise<Bm25Index | null>;
  getPrecedent(id: string): Promise<Precedent | undefined>;
}

const W = { text: 0.55, tag: 0.15, scope: 0.15, recency: 0.1, link: 0.05 };
const STATUS_WEIGHT = { active: 1, superseded: 0.2, revoked: 0 } as const;
// Product priority: a repeat incident outranks a decision conflict (it decides what survives maxAlerts too).
const TYPE_RANK: Record<AlertType, number> = { 'repeat-incident': 3, conflict: 2, related: 1 };
/** Candidates fetched from the ledger after BM25 ranking. Plenty: the gates below discard most. */
const CANDIDATES = 40;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const formatDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

const quote = (ws: string[]) => ws.map((w) => `“${w}”`).join(' + ');

/** How the issue reads to the engine: stems, the user's own words for them, and structural refs. */
export function analyse(item: WorkItem) {
  const text = `${item.summary}. ${item.description}`;
  const surface = new Map<string, string>();
  for (const { stem, word } of tokenizeSurface(text)) if (!surface.has(stem)) surface.set(stem, word);
  const features = new Set<string>([
    ...surface.keys(),
    ...item.labels.map((l) => l.toLowerCase()),
    ...item.components.map((c) => c.toLowerCase()),
    ...docRefs(text).map((r) => r.toLowerCase()),
  ]);
  const refs = new Set([...docRefs(text), ...issueKeys(text), ...item.linkedIssueKeys]);
  return { text, terms: new Set(surface.keys()), surface, features, refs };
}

/** The incident a work item is the record of: "INC-12: Duplicate card charges" is INC-12. */
export const ownIncidentOf = (item: Pick<WorkItem, 'summary'>) => item.summary.match(/^\s*(INC-\d+)\b/i)?.[1]?.toUpperCase();

/**
 * A precedent recorded from this very issue (or overriding an alert on it) must not alert on it. Nor
 * may an incident's own record alert against that incident, from any source: the postmortem, the
 * incident issue, or a copy of either (e.g. the demo company's).
 */
const isOwn = (p: Precedent, item: Pick<WorkItem, 'key' | 'summary'>) => {
  const key = item.key;
  if (key && (p.relatedIssueKeys.includes(key) || [`jira:${key}`, `manual:${key}`].includes(sourceKeyOf(p)))) return true;
  const own = ownIncidentOf(item);
  return !!own && (p.guardrail?.incident?.toUpperCase() === own || p.docRef?.toUpperCase() === own);
};

function scopeSignal(p: Precedent, item: WorkItem): { value: number; reason?: string } {
  // Ledger components are stored lowercased; compare the same way whatever the caller passed.
  const comp = item.components.find((c) => p.scope.components.includes(c.toLowerCase()));
  if (comp) return { value: 1, reason: `Same component: ${comp}` };
  if (p.scope.projectKeys.includes(item.projectKey)) return { value: 0.6, reason: `Same project: ${item.projectKey}` };
  // Space-wide decisions (meeting notes, ADRs without components) apply everywhere, weakly.
  if (!p.scope.components.length && !p.scope.projectKeys.length) return { value: 0.3 };
  return { value: 0 };
}

function recencySignal(p: Precedent, now: Date) {
  const t = Date.parse(p.decidedAt);
  const years = Number.isNaN(t) ? 1 : Math.max(0, (now.getTime() - t) / (365.25 * 864e5));
  // Old decisions still count (half-life of two years, floor of half weight): precedent ages slowly.
  return STATUS_WEIGHT[p.status] * (0.5 + 0.5 * 2 ** (-years / 2));
}

function tagSignal(p: Precedent, features: Set<string>) {
  if (!p.tags.length) return 0;
  const hits = p.tags.filter((t) => features.has(t)).length;
  return Math.min(1, hits / Math.min(p.tags.length, 4));
}

function linkSignal(p: Precedent, refs: Set<string>): { value: number; reason?: string } {
  if (p.docRef && refs.has(p.docRef)) return { value: 1, reason: `Mentions ${p.docRef}` };
  const k = p.relatedIssueKeys.find((x) => refs.has(x));
  return k ? { value: 1, reason: `Linked to ${k}` } : { value: 0 };
}

/** Share of a clause's IDF weight that the issue's terms cover (0..1). */
function coverage(clause: string, terms: Set<string>, idx: Bm25Index) {
  const ts = [...new Set(tokenize(clause))];
  const total = ts.reduce((a, t) => a + idx.idf(t), 0);
  return total ? ts.filter((t) => terms.has(t)).reduce((a, t) => a + idx.idf(t), 0) / total : 0;
}

/** Alerts are per document: one ADR, incident, page or issue, however many statements it holds. */
export const groupOf = (p: Precedent) => p.docRef ?? sourceKeyOf(p);

const jiraKeyOf = (p: Precedent) => sourceKeyOf(p).match(/^(?:jira|manual):(.+)$/)?.[1];

/** Short name for a precedent's document in sentences: "ADR-007", "INC-12", "PAY-14", or the page title. */
export const refOf = (p: Precedent) => p.docRef ?? jiraKeyOf(p) ?? p.source.title;

/**
 * The source as an evidence card shows it, without repeating keys: "PAY-1 · INC-12: Duplicate card charges",
 * "ADR-007: No client-side automatic payment retries", "ADR-015 · Read replicas for reporting".
 */
export function sourceLabel(p: Precedent) {
  const key = jiraKeyOf(p);
  if (key) {
    const t = p.source.title;
    return `${key} · ${t.startsWith(key) ? t.slice(key.length).replace(/^\s*[:\-–]\s*/, '') : t}`;
  }
  return p.docRef && !p.source.title.includes(p.docRef) ? `${p.docRef} · ${p.source.title}` : p.source.title;
}

/** "automatic" and "automatically", "payment" and "payments": one word to a reader, two stems to the tokenizer. */
// Short words keep their ending: "one" isn't "on".
const root = (w: string) => (w.length < 5 ? w.toLowerCase() : w.toLowerCase().replace(/ies$/, 'y').replace(/(ing|ed|ly|es|s)$/, '').replace(/e$/, ''));
const sameWord = (a: string, b: string) => {
  const [x, y] = [root(a), root(b)];
  return x === y || (Math.min(x.length, y.length) >= 4 && (x.startsWith(y) || y.startsWith(x)));
};

/** Surface words with variants collapsed to the shortest form. */
export function distinctWords(ws: string[]) {
  const out: string[] = [];
  for (const w of ws) {
    const i = out.findIndex((k) => sameWord(k, w));
    if (i < 0) out.push(w);
    else if (w.length < out[i].length) out[i] = w;
  }
  return out;
}

/** "This would repeat INC-12 (sev-1, duplicate charges to customers)." */
export function repeatVerdict(g: Guardrail): string {
  const what = [g.severity, g.incidentTypes[0] && incidentTypePhrase(g.incidentTypes[0])].filter(Boolean).join(', ');
  return `This would repeat ${g.incident}${what ? ` (${what})` : ''}.`;
}

function verdictOf(p: Precedent, type: AlertType, v: ReturnType<typeof judge>) {
  const ref = refOf(p);
  if (type === 'repeat-incident') {
    return p.guardrail ? repeatVerdict(p.guardrail) : `This looks like what caused ${p.docRef ?? 'a past incident'}, so the same failure could happen again.`;
  }
  if (type === 'conflict' && v.type === 'conflict') {
    return v.rule.kind === 'only'
      ? `${ref} only allows ${[...v.rule.allowed].join(', ')} here, and this work goes beyond that.`
      : `This work goes against ${ref}, a decision the team already made.`;
  }
  if (v.type === 'aligned') return `This looks consistent with ${ref}; it's shown for context.`;
  return `${ref} covers the same ground. Worth reading before you start.`;
}

/** Scores one candidate; returns null when it doesn't clear the gates. */
function evaluate(p: Precedent, hit: { raw: number; matched: string[] }, idx: Bm25Index, a: ReturnType<typeof analyse>, item: WorkItem, s: EngineSettings, threshold: number, now: Date): Match | null {
  if (p.status !== 'active' || isOwn(p, item)) return null;
  const self = idx.selfScore(p.id, termsOf(p));
  const verdict = judge(p, a.text, a.terms);
  // A conflict is about the clause that rules something out ("Never use floats for money"), so a
  // multi-sentence statement isn't allowed to dilute it: score against that clause too.
  const clauseText = verdict.type === 'conflict' ? coverage(verdict.rule.clause, a.terms, idx) : 0;
  const text = Math.max(self > 0 ? Math.min(1, hit.raw / self) : 0, clauseText);
  if (text < s.minTextScore) return null;
  const isLesson = p.kind === 'lesson';
  const repeat = isLesson && text >= s.repeatIncidentText && verdict.type !== 'aligned';
  const conflict = !repeat && verdict.type === 'conflict';
  // One decisive word is enough for a conflict ("MongoDB" against "Postgres, not MongoDB"); a plain match needs more.
  // Component names are scored by the scope signal; counting "payments" + "gateway" as two matched words would double-count it.
  const where = new Set([...item.components, ...p.scope.components].flatMap((c) => tokenize(c)));
  const content = hit.matched.filter((t) => !where.has(t));
  if (!conflict && content.length < s.minMatchedTerms) return null;

  const scope = scopeSignal(p, item);
  const link = linkSignal(p, a.refs);
  const signals: Signals = { text, tag: tagSignal(p, a.features), scope: scope.value, recency: recencySignal(p, now), link: link.value };
  const score = W.text * signals.text + W.tag * signals.tag + W.scope * signals.scope + W.recency * signals.recency + W.link * signals.link;
  if (score < threshold) return null;

  const words = (stems: string[]) =>
    distinctWords([...stems].sort((x, y) => idx.idf(y) - idx.idf(x)).map((t) => a.surface.get(t) ?? t)).slice(0, 4);
  const reasons: string[] = [];
  let shown: string[] = [];
  if (conflict && verdict.type === 'conflict') {
    shown = words(verdict.terms);
    reasons.push(
      verdict.rule.kind === 'only'
        ? `${refOf(p)} limits ${quote(shown)} to: ${[...verdict.rule.allowed].join(', ')}`
        : verdict.rule.kind === 'requires'
          ? `Takes away what ${refOf(p)} requires: ${quote(shown)}`
          : `Proposes what ${refOf(p)} rules out: ${quote(shown)}`,
    );
  }
  // Words already named in the rule above aren't repeated.
  const more = words(hit.matched).filter((w) => !shown.some((k) => sameWord(k, w)));
  if (more.length) reasons.push(`${shown.length ? 'Also matches' : 'Matches'} ${quote(more)}`);
  if (repeat) reasons.push(`Resembles ${p.docRef ?? 'a past incident'}`);
  if (verdict.type === 'aligned') reasons.push(`Looks consistent with ${refOf(p)}`);
  if (scope.reason) reasons.push(scope.reason);
  if (link.reason) reasons.push(link.reason);

  const type: AlertType = repeat ? 'repeat-incident' : conflict ? 'conflict' : 'related';
  return { precedent: p, type, score: Math.round(score * 1000) / 1000, verdict: verdictOf(p, type, verdict), reasons, signals, matchedTerms: hit.matched };
}

/** Checks one work item against the ledger. One alert per document (ADR, incident, page or issue). */
export async function checkWorkItem(item: WorkItem, deps: EngineDeps, s: EngineSettings, now = new Date()): Promise<Match[]> {
  const a = analyse(item);
  if (!a.terms.size) return [];
  const idx = await deps.loadIndex(a.terms);
  if (!idx) return [];

  const threshold = alertThresholdFor(s, idx.meta.N);
  const ranked = [...idx.search(a.terms)].sort((x, y) => y[1].raw - x[1].raw).slice(0, CANDIDATES);
  const precedents = await Promise.all(ranked.map(([id]) => deps.getPrecedent(id)));

  const groups = new Map<string, Match[]>();
  ranked.forEach(([, hit], i) => {
    const p = precedents[i];
    if (!p) return; // index ahead of or behind the ledger: skip, the next rebuild fixes it
    const m = evaluate(p, hit, idx, a, item, s, threshold, now);
    if (!m) return;
    const g = groups.get(groupOf(p)) ?? [];
    g.push(m);
    groups.set(groupOf(p), g);
  });
  return [...groups.values()].map((g) => merge(asFix(g, a.text))).sort((x, y) => TYPE_RANK[y.type] - TYPE_RANK[x.type] || y.score - x.score).slice(0, s.maxAlerts);
}

/**
 * Work that prevents what an incident did reads like the incident. Judged per incident (over every
 * word its records matched, since one record may carry the preventive wording and another not):
 * the repeat warnings become "related", labelled a fix, so the work is shown but never blocked.
 */
function asFix(ms: Match[], text: string): Match[] {
  const repeats = ms.filter((m) => m.type === 'repeat-incident');
  if (!repeats.length || !isRemediation(text, new Set(repeats.flatMap((m) => m.matchedTerms)))) return ms;
  return ms.map((m) => {
    if (m.type !== 'repeat-incident') return m;
    const ref = m.precedent.docRef ?? 'a past incident';
    return {
      ...m, type: 'related' as const,
      verdict: `This looks like a fix for ${ref}. Check it prevents a repeat rather than bringing one back.`,
      reasons: [...m.reasons.filter((r) => !r.startsWith('Resembles ')), `Looks like a fix for ${ref}`],
    };
  });
}

/**
 * One card per document. An incident's card leads with the incident (repeat-incident) and carries
 * the strongest decision taken in its thread as supporting evidence, rather than showing two cards.
 */
const LEAD: Record<AlertType, number> = { 'repeat-incident': 3, conflict: 2, related: 1 };
function merge(ms: Match[]): Match {
  const byLead = [...ms].sort((x, y) => LEAD[y.type] - LEAD[x.type] || y.score - x.score);
  const lead = byLead[0];
  // An incident's card names the incident the way its fullest record does (postmortem impact, issue severity).
  const guardrail = lead.type === 'repeat-incident' ? mergeGuardrails(ms.map((m) => m.precedent.guardrail)) : undefined;
  const leadVerdict = guardrail ? repeatVerdict(guardrail) : lead.verdict;
  const support = byLead.find((m) => m.type !== lead.type && m.type !== 'related');
  if (!support) return { ...lead, verdict: leadVerdict };
  const verdict = lead.type === 'repeat-incident' && support.type === 'conflict'
    ? guardrail
      ? `${leadVerdict.slice(0, -1)}, and the team decided afterwards not to do it again.`
      : `This looks like what caused ${lead.precedent.docRef ?? 'a past incident'}, and the team decided afterwards not to do it again.`
    : leadVerdict;
  return { ...lead, verdict, score: Math.max(lead.score, support.score), supporting: [support] };
}
