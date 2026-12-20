// The five Rovo actions (CLAUDE.md §5 Tier 2), platform-free so they're tested against the seed
// ledger. Forge wiring (inputs, user context, permission filtering) lives in ./forge.ts.
//
// Every result carries receipts: the source link, who decided and when. When nothing matches, the
// result says so plainly, so the agent can answer "no recorded decision" instead of guessing.
import { termsOf } from '../engine/bm25';
import { checkWorkItem, formatDate, refOf, sourceLabel, type EngineDeps, type Match, type WorkItem } from '../engine/engine';
import type { EngineSettings } from '../engine/settings';
import { buildCandidate, sha } from '../ingest/candidate';
import { workItemFromApi } from '../ingest/api';
import { precedentId } from '../ledger/ingest';
import { sourceKeyOf, type LedgerStore } from '../ledger/store';
import type { AdrResult } from '../adr/publish';
import { NO_TWG, issueAri, pageAri, type Twg, type TwgGoal, type TwgTarget } from '../twg/enrich';
import { docRefs, shortTitle, tokenize } from '../shared/text';
import { actions as say } from '../shared/copy';
import type { Precedent, PrecedentStatus } from '../shared/types';
import { mergeGuardrails } from '../ingest/guardrail';
import { exceptionRuleFor, type Approver } from '../signoff/policy';

export interface ActionDeps {
  engine: EngineDeps;
  ledger: LedgerStore;
  settings: EngineSettings;
  /** Drops precedents whose source page or issue the caller can't open. */
  visible(ps: Precedent[]): Promise<Precedent[]>;
  /** Reads an issue as the caller: null if it doesn't exist or they can't see it. */
  getIssue(key: string): Promise<any | null>;
  getComments(key: string): Promise<any[]>;
  /** Teamwork Graph enrichment, as the caller. Optional: answers never depend on it. */
  twg?: Twg;
  cloudId?: string;
  now?: Date;
  /** The approver list from Never Twice settings: who may approve an exception to a sev-1 guardrail. */
  approvers?: Approver[];
}

export class ActionError extends Error {}

const ISSUE_KEY = /^[A-Z][A-Z0-9_]+-\d+$/;
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** A precedent as the agent sees it: enough to quote and cite, nothing internal. */
export function cite(p: Precedent) {
  return {
    ref: refOf(p),
    kind: p.kind,
    status: p.status,
    title: p.title,
    statement: p.statement,
    ...(p.rationale ? { rationale: p.rationale } : {}),
    decided: formatDate(p.decidedAt),
    decidedBy: p.deciderNames,
    source: { label: sourceLabel(p), url: p.source.url },
  };
}

/** Issue keys behind a precedent: its own issue if it came from Jira, then its related issues. */
const issueKeysOf = (p: Precedent) => {
  const sk = sourceKeyOf(p);
  return [...(sk.startsWith('jira:') ? [sk.slice('jira:'.length)] : []), ...p.relatedIssueKeys];
};

/**
 * Goals the work behind each answer supports, from the Teamwork Graph: the issues behind the first
 * few precedents and their supporting evidence (an epic linked to a goal is the usual path).
 * Keyed by the main precedent's id. Bounded and optional.
 */
export async function goalsFor(groups: { id: string; ps: Precedent[] }[], deps: Pick<ActionDeps, 'twg' | 'cloudId' | 'getIssue'>): Promise<Map<string, TwgGoal[]>> {
  const out = new Map<string, TwgGoal[]>();
  if (!deps.twg || deps.twg === NO_TWG || !deps.cloudId) return out;
  const cloudId = deps.cloudId;
  const byAri = new Map<string, string[]>(); // issue ARI -> main precedent ids
  await Promise.all(groups.slice(0, 4).map(async ({ id, ps }) => {
    for (const key of [...new Set(ps.flatMap(issueKeysOf))].slice(0, 3)) {
      const json = await deps.getIssue(key).catch(() => null);
      if (!json?.id) continue;
      const ari = issueAri(cloudId, String(json.id));
      byAri.set(ari, [...(byAri.get(ari) ?? []), id]);
    }
  }));
  const goals = await deps.twg.goalsFor([...byAri.keys()]);
  for (const [ari, gs] of goals) {
    for (const id of byAri.get(ari) ?? []) {
      const seen = out.get(id) ?? [];
      out.set(id, [...seen, ...gs.filter((g) => !seen.some((s) => s.id === g.id))]);
    }
  }
  return out;
}

const withGoals = (goals: Map<string, TwgGoal[]>, id: string) => {
  const gs = goals.get(id);
  return gs?.length ? { supportsGoals: gs.map((g) => ({ name: g.name, ...(g.url ? { url: g.url } : {}), from: 'teamwork-graph' as const })) } : {};
};

// ---------- retrieval ----------

export type Ranked = { precedent: Precedent; relevance: number };

/**
 * Ranks the ledger for a free-text topic. A question is short and a precedent may be long, so
 * relevance blends how much of the question the precedent covers (most of the weight) with how much
 * of the precedent the question covers. Words like "why did we" are stopwords and drop out.
 */
export async function rank(
  query: string, deps: ActionDeps,
  opts: { statuses?: PrecedentStatus[]; project?: string; limit?: number; min?: number } = {},
): Promise<Ranked[]> {
  const terms = new Set([...tokenize(query), ...docRefs(query).map((r) => r.toLowerCase())]);
  if (!terms.size) return [];
  const idx = await deps.engine.loadIndex(terms);
  if (!idx) return [];
  const qWeight = [...terms].reduce((a, t) => a + idx.idf(t), 0) || 1;
  const hits = [...idx.search(terms)]
    .map(([id, h]) => ({ id, h, q: h.matched.reduce((a, t) => a + idx.idf(t), 0) / qWeight }))
    .sort((x, y) => y.q - x.q || y.h.raw - x.h.raw)
    .slice(0, 40);
  const statuses = opts.statuses ?? ['active'];
  const out: Ranked[] = [];
  for (const { id, h, q } of hits) {
    const p = await deps.engine.getPrecedent(id);
    if (!p || !statuses.includes(p.status)) continue;
    const self = idx.selfScore(id, termsOf(p));
    let relevance = 0.7 * q + 0.3 * (self > 0 ? Math.min(1, h.raw / self) : 0);
    // A document named in the question ("ADR-011") is what the question is about.
    if (p.docRef && terms.has(p.docRef.toLowerCase())) relevance = Math.max(relevance, 0.9);
    if (opts.project && p.scope.projectKeys.length && !p.scope.projectKeys.includes(opts.project)) relevance *= 0.6;
    if (relevance >= (opts.min ?? 0.3)) out.push({ precedent: p, relevance: Math.round(relevance * 100) / 100 });
  }
  out.sort((a, b) => b.relevance - a.relevance);
  const visible = new Set((await deps.visible(out.map((r) => r.precedent))).map((p) => p.id));
  return out.filter((r) => visible.has(r.precedent.id)).slice(0, opts.limit ?? 8);
}

// ---------- search-decisions ----------

export async function searchDecisions(input: { query?: unknown; project?: unknown }, deps: ActionDeps) {
  const query = clean(input.query, 300);
  if (!query) throw new ActionError('Say what to search for, e.g. "payment retries".');
  const project = clean(input.project, 20).toUpperCase() || undefined;
  const ranked = await rank(query, deps, { project, statuses: ['active', 'superseded'], limit: 6 });
  if (!ranked.length) return { query, found: 0, message: `No recorded decision matches "${query}". Offer to record one.` };
  return {
    query,
    found: ranked.length,
    results: ranked.map((r) => ({ ...cite(r.precedent), relevance: r.relevance })),
    ...(ranked.some((r) => r.precedent.status !== 'active') ? { note: 'Superseded decisions are history, not current policy. Say so when citing them.' } : {}),
  };
}

// ---------- check-precedent ----------

/**
 * Who may approve an exception to a card's guardrail. The same merged guardrail the panel and the
 * gate use, so the agent never answers differently from the button that enforces it.
 */
function exceptionOf(m: Match, approvers: Approver[]) {
  const g = mergeGuardrails([m.precedent, ...(m.supporting ?? []).map((s) => s.precedent)].map((p) => p.guardrail));
  return exceptionRuleFor(g?.incident ?? refOf(m.precedent), g?.severity, approvers, g?.owner.names ?? []);
}

function explain(m: Match, approvers: Approver[] = []) {
  return {
    type: m.type,
    verdict: m.verdict,
    ...cite(m.precedent),
    reasons: m.reasons,
    ...(m.supporting?.length ? { supporting: m.supporting.map((s) => ({ type: s.type, ...cite(s.precedent) })) } : {}),
    exception: exceptionOf(m, approvers),
  };
}

export async function checkPrecedent(input: { issueKey?: unknown; text?: unknown }, deps: ActionDeps) {
  const key = clean(input.issueKey, 40).toUpperCase();
  const text = clean(input.text, 4000);
  let item: WorkItem;
  if (key) {
    if (!ISSUE_KEY.test(key)) throw new ActionError(`"${key}" doesn't look like an issue key (e.g. PAY-41).`);
    const json = await deps.getIssue(key);
    if (!json) throw new ActionError(`Couldn't open ${key}. It may not exist, or you may not have access to it.`);
    item = workItemFromApi(json);
    if (text) item.description = `${item.description}\n${text}`;
  } else if (text) {
    item = { projectKey: '', summary: text, description: '', labels: [], components: [], linkedIssueKeys: [] };
  } else {
    throw new ActionError('Give an issue key or describe the planned work.');
  }
  const matches = await checkWorkItem(item, deps.engine, deps.settings, deps.now);
  const visible = new Set((await deps.visible(matches.flatMap((m) => [m.precedent, ...(m.supporting ?? []).map((s) => s.precedent)]))).map((p) => p.id));
  const shown = matches.filter((m) => visible.has(m.precedent.id)).map((m) => ({ ...m, supporting: m.supporting?.filter((s) => visible.has(s.precedent.id)) }));
  const checked = key || 'the described work';
  if (!shown.length) return { checked, alerts: 0, message: say.nothingFound(checked) };
  const goals = await goalsFor(shown.map((m) => ({ id: m.precedent.id, ps: [m.precedent, ...(m.supporting ?? []).map((x) => x.precedent)] })), deps);
  return { checked, alerts: shown.length, results: shown.map((m) => ({ ...explain(m, deps.approvers), ...withGoals(goals, m.precedent.id) })) };
}

// ---------- record-decision ----------

export type Actor = { accountId: string; displayName?: string };

/** Ids of the active precedents a "supersedes" value names: a document ("ADR-007") or a precedent id. */
async function resolveSupersedes(value: string, ledger: LedgerStore): Promise<Precedent[]> {
  const doc = docRefs(value)[0];
  if (doc) return (await ledger.listByDocRef(doc)).filter((p) => p.status === 'active');
  const p = await ledger.get(value);
  return p && p.status === 'active' ? [p] : [];
}

/**
 * Records a decision from chat. The ledger store should be an IndexingStore so the new decision is
 * searchable at once. Superseding marks every active statement of the named document as superseded.
 */
export async function recordDecision(
  input: { title?: unknown; statement?: unknown; rationale?: unknown; issueKey?: unknown; supersedes?: unknown },
  deps: Pick<ActionDeps, 'ledger' | 'getIssue'> & Partial<Pick<ActionDeps, 'visible'>> & {
    siteUrl: string;
    /** Writes the ADR page and re-points the entry at it. Optional; a failure never loses the decision. */
    publish?: (d: { decision: Precedent; superseded: Precedent[]; issue?: { key: string; url: string; summary: string }; deciderName?: string }) => Promise<AdrResult>;
  },
  actor: Actor, now = new Date().toISOString(),
) {
  const statement = clean(input.statement, 1000);
  if (statement.length < 10) throw new ActionError('Write the decision itself in a sentence or two.');
  const title = clean(input.title, 120) || shortTitle(statement);
  const rationale = clean(input.rationale, 2000) || undefined;
  const key = clean(input.issueKey, 40).toUpperCase();
  const supersedesValue = clean(input.supersedes, 100);

  let issue: { url: string; summary: string; projectKey: string; components: string[] } | undefined;
  if (key) {
    if (!ISSUE_KEY.test(key)) throw new ActionError(`"${key}" doesn't look like an issue key (e.g. PAY-41).`);
    const json = await deps.getIssue(key);
    if (!json) throw new ActionError(`Couldn't open ${key}. It may not exist, or you may not have access to it.`);
    const f = json.fields ?? {};
    issue = { url: `${deps.siteUrl}/browse/${key}`, summary: f.summary ?? '', projectKey: f.project?.key ?? key.split('-')[0], components: (f.components ?? []).map((c: any) => String(c.name).toLowerCase()) };
  }
  const found = supersedesValue ? await resolveSupersedes(supersedesValue, deps.ledger) : [];
  // Only what the caller can open themselves can be superseded by them.
  const olds = deps.visible ? await deps.visible(found) : found;
  if (supersedesValue && !olds.length) throw new ActionError(`Couldn't find an active decision called "${supersedesValue}" to supersede.`);
  // House rule: the agent can't sign off. Retiring an incident guardrail is a sign-off, so it happens
  // in the Jira panel, by an approver, with a reason; never through chat.
  const guarded = olds.filter((o) => o.guardrail);
  if (guarded.length) throw new ActionError(say.agentCantSignOff([...new Set(guarded.map((o) => o.guardrail!.incident))].join(', ')));

  const sourceKey = `manual:${key || 'chat'}`;
  const c = buildCandidate({
    kind: 'decision', title, statement, rationale,
    scope: { projectKeys: issue ? [issue.projectKey] : [], components: issue?.components ?? [], spaceKeys: [...new Set(olds.flatMap((o) => o.scope.spaceKeys))] },
    decidedBy: [actor.accountId], deciderNames: actor.displayName ? [actor.displayName] : [], decidedAt: now,
    confidence: 1, sourceKey, fragment: 'r' + sha(`${statement}|${now}`, 10), sourceType: 'manual',
    url: issue?.url ?? deps.siteUrl, sourceTitle: issue ? `${key}: ${issue.summary}` : `Recorded in chat: ${title}`, excerpt: statement,
    extraTags: [...new Set(olds.map((o) => o.docRef).filter((d): d is string => !!d))],
    relatedIssueKeys: key ? [key] : [],
    ...(olds[0]?.docRef ? { supersedesRef: { doc: olds[0].docRef } } : {}),
  });
  const decision: Precedent = { ...c, id: precedentId(c.source.id), status: 'active', ...(olds[0] ? { supersedes: olds[0].id } : {}), createdAt: now, updatedAt: now };
  await deps.ledger.put(decision);
  for (const o of olds) await deps.ledger.put({ ...o, status: 'superseded', updatedAt: now });
  const adr = deps.publish
    ? await deps.publish({ decision, superseded: olds, ...(issue ? { issue: { key, url: issue.url, summary: issue.summary } } : {}), deciderName: actor.displayName })
    : undefined;
  const recorded = adr?.ok ? adr.decision : decision;
  const page = adr?.ok ? ` The ADR page is ${adr.ref}: ${adr.url}` : adr ? ` (${adr.reason})` : '';
  return {
    recorded: cite(recorded),
    ...(olds.length ? { superseded: olds.map(cite) } : {}),
    ...(adr?.ok ? { adrPage: { ref: adr.ref, title: adr.title, url: adr.url } } : {}),
    message: (olds.length
      ? `Recorded. ${refOf(olds[0])} is now marked superseded, and new work is checked against this decision.`
      : 'Recorded. New work is checked against this decision from now on.') + page,
  };
}

// ---------- explain-why ----------

/**
 * The history of a topic: the matching decisions, every statement of their documents, and what
 * superseded what, oldest first. Superseded entries stay in, because the "why" lives in the chain.
 */
export async function explainWhy(input: { topic?: unknown }, deps: ActionDeps) {
  const topic = clean(input.topic, 300);
  if (!topic) throw new ActionError('Say which decision or topic to explain, e.g. "Postgres for the ledger".');
  const ranked = await rank(topic, deps, { statuses: ['active', 'superseded', 'revoked'], limit: 6, min: 0.35 });
  if (!ranked.length) return { topic, found: 0, message: `No recorded decision about "${topic}". Offer to record one.` };

  const byId = new Map(ranked.map((r) => [r.precedent.id, r.precedent]));
  const docs = [...new Set(ranked.map((r) => r.precedent.docRef).filter((d): d is string => !!d))];
  for (const d of docs) for (const p of await deps.ledger.listByDocRef(d)) byId.set(p.id, p);
  // Follow supersession pointers both ways, a few hops: the decision that replaced this one, and the one it replaced.
  for (let hop = 0; hop < 3; hop++) {
    for (const p of [...byId.values()]) {
      if (p.supersedes && !byId.has(p.supersedes)) {
        const older = await deps.ledger.get(p.supersedes);
        if (older) byId.set(older.id, older);
      }
    }
    for (const d of new Set([...byId.values()].map((p) => p.docRef).filter((x): x is string => !!x))) {
      for (const p of await deps.ledger.listBySupersedesDoc(d)) byId.set(p.id, p);
    }
  }
  const all = await deps.visible([...byId.values()]);
  const supersededBy = new Map<string, Precedent>();
  for (const p of all) if (p.supersedes) supersededBy.set(p.supersedes, p);
  const goals = await goalsFor(all.filter((p) => p.status === 'active').map((p) => ({ id: p.id, ps: [p] })), deps);

  const timeline = all
    .sort((a, b) => a.decidedAt.localeCompare(b.decidedAt) || refOf(a).localeCompare(refOf(b)))
    .slice(0, 12)
    .map((p) => {
      const by = supersededBy.get(p.id);
      return { ...cite(p), ...withGoals(goals, p.id), ...(by ? { supersededBy: { ref: refOf(by), statement: by.statement, decided: formatDate(by.decidedAt) } } : {}) };
    });
  return {
    topic,
    current: timeline.filter((t) => t.status === 'active').map((t) => `${t.ref}: ${t.statement}`),
    timeline,
  };
}

// ---------- who-knows ----------

type Expert = { name: string; accountId?: string; score: number; evidence: string[]; ledger: boolean; graph: boolean };

/**
 * People ranked by involvement in the matching precedents, from the ledger alone: deciders count
 * most, then assignees and commenters on the issues behind those precedents. Teamwork Graph only
 * ever adds to this list, at a lower weight and labelled as such; it is never needed for an answer.
 */
export async function whoKnows(input: { topic?: unknown }, deps: ActionDeps) {
  const topic = clean(input.topic, 300);
  if (!topic) throw new ActionError('Say which topic, e.g. "webhooks" or "payment retries".');
  const ranked = await rank(topic, deps, { statuses: ['active', 'superseded'], limit: 8, min: 0.35 });
  if (!ranked.length) return { topic, found: 0, message: `No recorded decisions about "${topic}", so no one stands out. Offer to record one.` };

  const people = new Map<string, Expert>();
  const credit = (name: string | undefined, accountId: string | undefined, score: number, why: string, from: 'ledger' | 'graph' = 'ledger') => {
    if (!name || name === 'Unknown') return;
    // Same person by account first (names can differ between the content and the profile), then by name.
    const k = (accountId && [...people].find(([, e]) => e.accountId === accountId)?.[0]) || name.toLowerCase();
    const e = people.get(k) ?? { name, score: 0, evidence: [], ledger: false, graph: false };
    e.accountId ??= accountId;
    e.score += score;
    e[from] = true;
    if (!e.evidence.includes(why) && e.evidence.length < 4) e.evidence.push(why);
    people.set(k, e);
  };

  const issues = new Map<string, number>(); // issue key -> best relevance
  for (const { precedent: p, relevance } of ranked) {
    const ref = refOf(p);
    // Names only: decidedBy falls back to the page or comment author when the text names deciders
    // without mentions, so pairing it with deciderNames would hand one person's account to another.
    // Real accountIds arrive below, from assignees and commenters.
    p.deciderNames.forEach((n) => credit(n, undefined, 3 * relevance, `${p.kind === 'lesson' ? 'Lesson from' : 'Decided'} ${ref} (${formatDate(p.decidedAt)})`));
    for (const k of p.relatedIssueKeys.slice(0, 3)) issues.set(k, Math.max(issues.get(k) ?? 0, relevance));
  }
  // Bounded: a handful of issue reads per question.
  const top = [...issues].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const targets: (TwgTarget & { rel: number })[] = [];
  await Promise.all(top.map(async ([key, rel]) => {
    const json = await deps.getIssue(key);
    if (!json) return;
    if (deps.cloudId && json.id) targets.push({ ari: issueAri(deps.cloudId, String(json.id)), label: key, rel });
    const a = json.fields?.assignee;
    if (a?.displayName) credit(a.displayName, a.accountId, 2 * rel, `Assignee on ${key}`);
    const comments = await deps.getComments(key);
    for (const c of comments.slice(0, 20)) credit(c.author?.displayName, c.author?.accountId, rel, `Discussed ${key}`);
  }));


  // Teamwork Graph: people connected to the pages and issues behind the answer (created, owns,
  // updated, assigned...). Already permission-filtered for the caller; empty on any failure.
  let graphAdded = 0;
  if (deps.twg && deps.twg !== NO_TWG && deps.cloudId) {
    const cloudId = deps.cloudId;
    for (const { precedent: p, relevance } of ranked.slice(0, 4)) {
      const sk = sourceKeyOf(p);
      if (sk.startsWith('confluence:')) targets.push({ ari: pageAri(cloudId, sk.slice('confluence:'.length)), label: p.docRef ?? p.source.title, rel: relevance });
    }
    const unique = [...new Map(targets.map((t) => [t.ari, t])).values()];
    const relOf = new Map(unique.map((t) => [t.label, t.rel]));
    const before = new Set(people.keys());
    for (const g of await deps.twg.peopleFor(unique)) {
      credit(g.name, g.accountId, 0.5 * (relOf.get(g.via) ?? 0.5), `Worked on ${g.via} (Teamwork Graph)`, 'graph');
    }
    graphAdded = [...people.keys()].filter((k) => !before.has(k)).length;
  }

  const ranking = [...people.values()].sort((a, b) => b.score - a.score).slice(0, 5)
    .map((e) => ({
      name: e.name, ...(e.accountId ? { accountId: e.accountId } : {}), score: Math.round(e.score * 100) / 100, evidence: e.evidence,
      from: e.ledger && e.graph ? ('ledger+teamwork-graph' as const) : e.graph ? ('teamwork-graph' as const) : ('ledger' as const),
    }));
  return {
    topic, people: ranking, basedOn: ranked.slice(0, 4).map((r) => cite(r.precedent)),
    ...(graphAdded ? { note: `${graphAdded} ${graphAdded === 1 ? 'person comes' : 'people come'} only from Teamwork Graph activity on these sources; say so when naming them.` } : {}),
  };
}

// ---------- guardrail context (HQ, evidence) ----------

type From = 'ledger' | 'teamwork-graph' | 'ledger+teamwork-graph';
const merge = (a: From | undefined, b: From): From => (!a || a === b ? b : 'ledger+teamwork-graph');

export type GuardrailContext = {
  relatedWork: { key: string; summary?: string; url?: string; from: From; via?: string }[];
  people: { name: string; accountId?: string; why: string[]; from: From }[];
  /** used: TWG added something; empty: it answered with nothing new; off: no keys, no user, or an error. */
  teamworkGraph: 'used' | 'empty' | 'off';
};

/**
 * Work items and people around one guardrail (all precedents sharing a document ref). The ledger
 * answers on its own: the issues behind the precedents and the people who decided them or own that
 * work. Teamwork Graph only adds to it, and every addition is labelled so the UI can say so.
 */
export async function guardrailContext(
  ps: Precedent[], deps: Pick<ActionDeps, 'twg' | 'cloudId' | 'getIssue'> & { siteUrl: string },
): Promise<GuardrailContext> {
  const site = deps.siteUrl.replace(/\/+$/, '');
  const work = new Map<string, GuardrailContext['relatedWork'][number]>();
  const people = new Map<string, GuardrailContext['people'][number]>();
  const credit = (name: string | undefined, accountId: string | undefined, why: string, from: 'ledger' | 'teamwork-graph') => {
    if (!name || name === 'Unknown') return;
    const k = (accountId && [...people].find(([, e]) => e.accountId === accountId)?.[0]) || name.toLowerCase();
    const e = people.get(k) ?? { name, why: [], from };
    e.accountId ??= accountId;
    e.from = merge(people.has(k) ? e.from : undefined, from);
    if (!e.why.includes(why) && e.why.length < 3) e.why.push(why);
    people.set(k, e);
  };

  for (const p of ps) p.deciderNames.forEach((n) => credit(n, undefined, `${p.kind === 'lesson' ? 'Lesson from' : 'Decided'} ${refOf(p)}`, 'ledger'));

  // Bounded: the first few issues behind the guardrail, read as the viewer (null when they can't).
  const keys = [...new Set(ps.flatMap(issueKeysOf))].slice(0, 6);
  const targets: TwgTarget[] = [];
  await Promise.all(keys.map(async (key) => {
    const json = await deps.getIssue(key).catch(() => null);
    if (!json) return;
    work.set(key, { key, ...(json.fields?.summary ? { summary: String(json.fields.summary) } : {}), url: `${site}/browse/${key}`, from: 'ledger' });
    const a = json.fields?.assignee;
    if (a?.displayName) credit(a.displayName, a.accountId, `Assignee on ${key}`, 'ledger');
    if (deps.cloudId && json.id) targets.push({ ari: issueAri(deps.cloudId, String(json.id)), label: key });
  }));

  if (!deps.twg || deps.twg === NO_TWG || !deps.cloudId) {
    return { relatedWork: [...work.values()], people: [...people.values()], teamworkGraph: 'off' };
  }
  for (const p of ps.slice(0, 3)) {
    const sk = sourceKeyOf(p);
    if (sk.startsWith('confluence:')) targets.push({ ari: pageAri(deps.cloudId, sk.slice('confluence:'.length)), label: refOf(p) });
  }
  const unique = [...new Map(targets.map((t) => [t.ari, t])).values()];
  const [graphPeople, graphWork] = await Promise.all([
    deps.twg.peopleFor(unique),
    deps.twg.relatedWorkFor ? deps.twg.relatedWorkFor(unique) : Promise.resolve([]),
  ]);
  for (const w of graphWork) {
    const seen = work.get(w.key);
    if (seen) seen.from = merge(seen.from, 'teamwork-graph');
    else work.set(w.key, { key: w.key, ...(w.summary ? { summary: w.summary } : {}), url: w.url ?? `${site}/browse/${w.key}`, from: 'teamwork-graph', via: w.via });
  }
  for (const g of graphPeople) credit(g.name, g.accountId, `Worked on ${g.via}`, 'teamwork-graph');
  const added = [...work.values(), ...people.values()].some((x) => x.from !== 'ledger');
  return {
    // Ledger evidence first, then what only the graph knew.
    relatedWork: [...work.values()].sort((a, b) => Number(a.from === 'teamwork-graph') - Number(b.from === 'teamwork-graph')).slice(0, 12),
    people: [...people.values()].sort((a, b) => Number(a.from === 'teamwork-graph') - Number(b.from === 'teamwork-graph')).slice(0, 8),
    teamworkGraph: added ? 'used' : 'empty',
  };
}
