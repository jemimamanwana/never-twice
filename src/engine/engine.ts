// The Precedent Engine (CLAUDE.md §4): BM25 retrieval plus structured signals, then a rule-based
// classifier. Every alert carries the reasons that produced it.
//
//   score = 0.55·text + 0.15·tagOverlap + 0.15·scopeMatch + 0.10·recency/status + 0.05·linkProximity
import { sourceKeyOf } from '../ledger/store';
import { docRefs, issueKeys, tokenize, tokenizeSurface } from '../shared/text';
import type { AlertType, Precedent } from '../shared/types';
import { termsOf, type Bm25Index } from './bm25';
import { judge } from './classify';
import type { EngineSettings } from './settings';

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
  reasons: string[];
  signals: Signals;
  matchedTerms: string[];
};

export interface EngineDeps {
  /** The index with (at least) the postings for `terms`, or null when nothing is indexed yet. */
  loadIndex(terms: Set<string>): Promise<Bm25Index | null>;
  getPrecedent(id: string): Promise<Precedent | undefined>;
}

const W = { text: 0.55, tag: 0.15, scope: 0.15, recency: 0.1, link: 0.05 };
const STATUS_WEIGHT = { active: 1, superseded: 0.2, revoked: 0 } as const;
const TYPE_RANK: Record<AlertType, number> = { conflict: 2, 'repeat-incident': 2, related: 1 };
/** Candidates fetched from the ledger after BM25 ranking. Plenty: the gates below discard most. */
const CANDIDATES = 40;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const formatDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

const names = (xs: string[]) => (xs.length <= 2 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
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

/** A precedent recorded from this very issue (or overriding an alert on it) must not alert on it. */
const isOwn = (p: Precedent, key?: string) =>
  !!key && (p.relatedIssueKeys.includes(key) || [`jira:${key}`, `manual:${key}`].includes(sourceKeyOf(p)));

function scopeSignal(p: Precedent, item: WorkItem): { value: number; reason?: string } {
  const comp = item.components.find((c) => p.scope.components.includes(c));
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

const label = (p: Precedent) => p.docRef ?? p.source.title;

function decidedReason(p: Precedent) {
  const when = formatDate(p.decidedAt);
  const verb = p.kind === 'lesson' ? 'Learned' : 'Decided';
  if (p.deciderNames.length) return `${verb} by ${names(p.deciderNames)}${when ? `, ${when}` : ''}`;
  return when ? `${verb} ${when}` : undefined;
}

/** Scores one candidate; returns null when it doesn't clear the gates. */
function evaluate(p: Precedent, hit: { raw: number; matched: string[] }, idx: Bm25Index, a: ReturnType<typeof analyse>, item: WorkItem, s: EngineSettings, now: Date): Match | null {
  if (p.status !== 'active' || isOwn(p, item.key)) return null;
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
  if (score < s.alertThreshold) return null;

  const words = (stems: string[]) => [...stems].sort((x, y) => idx.idf(y) - idx.idf(x)).slice(0, 4).map((t) => a.surface.get(t) ?? t);
  const reasons: string[] = [`Matches ${quote(words(hit.matched))}`];
  if (repeat) reasons.push(`Resembles ${label(p)}: ${p.source.title.replace(/^(Postmortem\s+)?(INC-\d+:\s*)?/i, '')}`);
  if (conflict && verdict.type === 'conflict') {
    reasons.push(
      verdict.rule.kind === 'only'
        ? `${label(p)} limits ${quote(words(verdict.terms))} to: ${[...verdict.rule.allowed].join(', ')}`
        : `Proposes what ${label(p)} rules out: ${quote(words(verdict.terms))}`,
    );
  }
  if (verdict.type === 'aligned') reasons.push(`Looks consistent with ${label(p)}`);
  if (scope.reason) reasons.push(scope.reason);
  if (link.reason) reasons.push(link.reason);
  const decided = decidedReason(p);
  if (decided) reasons.push(decided);

  const type: AlertType = repeat ? 'repeat-incident' : conflict ? 'conflict' : 'related';
  return { precedent: p, type, score: Math.round(score * 1000) / 1000, reasons, signals, matchedTerms: hit.matched };
}

/** Checks one work item against the ledger. One alert per document (ADR, incident, page or issue). */
export async function checkWorkItem(item: WorkItem, deps: EngineDeps, s: EngineSettings, now = new Date()): Promise<Match[]> {
  const a = analyse(item);
  if (!a.terms.size) return [];
  const idx = await deps.loadIndex(a.terms);
  if (!idx) return [];

  const ranked = [...idx.search(a.terms)].sort((x, y) => y[1].raw - x[1].raw).slice(0, CANDIDATES);
  const precedents = await Promise.all(ranked.map(([id]) => deps.getPrecedent(id)));

  const best = new Map<string, Match>();
  ranked.forEach(([, hit], i) => {
    const p = precedents[i];
    if (!p) return; // index ahead of or behind the ledger: skip, the next rebuild fixes it
    const m = evaluate(p, hit, idx, a, item, s, now);
    if (!m) return;
    const group = groupOf(p);
    const cur = best.get(group);
    if (!cur || TYPE_RANK[m.type] > TYPE_RANK[cur.type] || (TYPE_RANK[m.type] === TYPE_RANK[cur.type] && m.score > cur.score)) best.set(group, m);
  });
  return [...best.values()].sort((x, y) => TYPE_RANK[y.type] - TYPE_RANK[x.type] || y.score - x.score).slice(0, s.maxAlerts);
}
