// Teamwork Graph enrichment, platform-free. The ledger answers every question on its own; this
// layer only adds people and goals around the sources behind an answer. Every call is optional
// and bounded: an error, a timeout, an empty result or no user context all mean "no enrichment".

export type TwgTarget = { ari: string; label: string };
export type TwgPerson = { accountId: string; name: string; via: string };
export type TwgGoal = { id: string; name: string; url?: string };
export type TwgWorkItem = { key: string; summary?: string; url?: string; via: string };

/** What the graph can tell us. Implementations must never throw (see safeTwg). */
export interface Twg {
  peopleFor(targets: TwgTarget[]): Promise<TwgPerson[]>;
  goalsFor(issueAris: string[]): Promise<Map<string, TwgGoal[]>>;
  /** Work items linked to these issues or pages. Optional: older doubles and NO_TWG simply have none. */
  relatedWorkFor?(targets: TwgTarget[]): Promise<TwgWorkItem[]>;
}

export const NO_TWG: Twg = { peopleFor: async () => [], goalsFor: async () => new Map(), relatedWorkFor: async () => [] };

export const issueAri = (cloudId: string, issueId: string) => `ari:cloud:jira:${cloudId}:issue/${issueId}`;
export const pageAri = (cloudId: string, pageId: string) => `ari:cloud:confluence:${cloudId}:page/${pageId}`;

/** The cloudId of an invocation: `cloudId` when the platform passes it, else from the install ARI. */
export function cloudIdOf(context: any): string | undefined {
  if (typeof context?.cloudId === 'string' && context.cloudId) return context.cloudId;
  const m = /site\/([0-9a-f-]{36})/.exec(String(context?.installContext ?? ''));
  return m?.[1];
}

/** Resolves to `fallback` instead of rejecting or hanging past `ms`. */
export function within<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(fallback), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, () => { clearTimeout(t); resolve(fallback); });
  });
}

/** Wraps any Twg so a failure or slow call degrades to "nothing found". */
export function safeTwg(twg: Twg, ms = 3000): Twg {
  return {
    peopleFor: (t) => (t.length ? within(Promise.resolve().then(() => twg.peopleFor(t)), ms, []) : Promise.resolve([])),
    goalsFor: (a) => (a.length ? within(Promise.resolve().then(() => twg.goalsFor(a)), ms, new Map()) : Promise.resolve(new Map())),
    relatedWorkFor: (t) => (t.length && twg.relatedWorkFor ? within(Promise.resolve().then(() => twg.relatedWorkFor!(t)), ms, []) : Promise.resolve([])),
  };
}

// ---------- customQuery response parsing ----------

/** Nodes of every column in a `customQuery` response, single or list valued. */
export function nodesOf(data: any): { id?: string; data?: any }[] {
  const out: { id?: string; data?: any }[] = [];
  for (const edge of data?.customQuery?.edges ?? []) {
    for (const col of edge?.node?.columns ?? []) {
      const v = col?.value;
      if (!v) continue;
      if (Array.isArray(v.nodes)) out.push(...v.nodes);
      else if (v.data || v.id) out.push(v);
    }
  }
  return out;
}

export function peopleIn(data: any): { accountId: string; name: string }[] {
  return nodesOf(data)
    .map((n) => n.data)
    .filter((d) => d?.__typename === 'AtlassianUser' && d.accountId && d.name)
    .map((d) => ({ accountId: String(d.accountId), name: String(d.name) }));
}

export function workItemsIn(data: any): Omit<TwgWorkItem, 'via'>[] {
  return nodesOf(data)
    .map((n) => n.data)
    .filter((d) => d?.__typename === 'JiraWorkItem' && d.key)
    .map((d) => ({ key: String(d.key), ...(d.summary ? { summary: String(d.summary) } : {}), ...(d.webUrl ? { url: String(d.webUrl) } : {}) }));
}

export function goalsIn(data: any): TwgGoal[] {
  return nodesOf(data)
    .map((n) => n.data)
    .filter((d) => d?.__typename === 'AtlassianGoal' && d.name && !d.archived)
    .map((d) => ({ id: String(d.id), name: String(d.name), ...(d.url ? { url: String(d.url) } : {}) }));
}

/** The GraphQL text for every persisted query: one shape covers people and goals. */
export const CUSTOM_QUERY = `query precedent_customQuery($queryKey: String!, $queryParams: CypherRequestParams) {
  customQuery(queryKey: $queryKey, queryParams: $queryParams, first: 25) {
    edges { node { columns { key value {
      __typename
      ... on CypherQueryResultNode { id data { __typename
        ... on AtlassianUser { accountId name }
        ... on AtlassianGoal { id name url archived }
        ... on JiraWorkItem { key summary webUrl } } }
      ... on CypherQueryResultListNode { nodes { id data { __typename
        ... on AtlassianUser { accountId name }
        ... on AtlassianGoal { id name url archived }
        ... on JiraWorkItem { key summary webUrl } } } }
    } } } }
  }
}`;

export type RunQuery = (queryKey: string, params: Record<string, string>) => Promise<any>;

/**
 * A Twg over persisted queries. `run` returns the GraphQL `data` (or throws); missing keys mean
 * the queries haven't been registered yet, which is simply no enrichment.
 */
export function graphTwg(run: RunQuery, keys: { issuePeople?: string; pagePeople?: string; issueGoals?: string; issueRelated?: string; pageRelated?: string }): Twg {
  const one = async <T>(key: string | undefined, id: string, pick: (d: any) => T[]): Promise<T[]> => {
    if (!key) return [];
    try { return pick(await run(key, { id })); } catch { return []; }
  };
  return {
    async peopleFor(targets) {
      const per = await Promise.all(targets.map(async (t) => {
        const key = t.ari.includes(':confluence:') ? keys.pagePeople : keys.issuePeople;
        return (await one(key, t.ari, peopleIn)).map((p) => ({ ...p, via: t.label }));
      }));
      return per.flat();
    },
    async relatedWorkFor(targets) {
      const per = await Promise.all(targets.map(async (t) => {
        const key = t.ari.includes(':confluence:') ? keys.pageRelated : keys.issueRelated;
        return (await one(key, t.ari, workItemsIn)).map((w) => ({ ...w, via: t.label }));
      }));
      // One row per work item; the first source that led to it is enough to explain it.
      const first = new Map<string, TwgWorkItem>();
      for (const w of per.flat()) if (!first.has(w.key)) first.set(w.key, w);
      return [...first.values()];
    },
    async goalsFor(aris) {
      const out = new Map<string, TwgGoal[]>();
      await Promise.all(aris.map(async (a) => {
        const goals = await one(keys.issueGoals, a, goalsIn);
        if (goals.length) out.set(a, goals);
      }));
      return out;
    },
  };
}
