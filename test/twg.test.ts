// Teamwork Graph enrichment: response parsing, the fallback guarantees, and how its people and
// goals merge into the ledger-first answers (CLAUDE.md §5 Tier 3).
import { checkPrecedent, explainWhy, whoKnows, type ActionDeps } from '../src/actions/core';
import { DEFAULT_SETTINGS } from '../src/engine/settings';
import {
  NO_TWG, cloudIdOf, goalsIn, graphTwg, issueAri, nodesOf, pageAri, peopleIn, safeTwg, within, type Twg, type TwgTarget,
} from '../src/twg/enrich';
import { EVAL_NOW, seedLedger } from './fixtures/engine';
import { ACCOUNTS, allSeedIssues } from './fixtures/seed';

const CLOUD = '11111111-2222-3333-4444-555555555555';
const user = (accountId: string, name: string) => ({ id: `ari:cloud:identity::user/${accountId}`, data: { __typename: 'AtlassianUser', accountId, name } });
const rows = (...values: any[]) => ({ customQuery: { edges: values.map((value) => ({ node: { columns: [{ key: 'x', value }] } })) } });

async function setup(twg?: Twg) {
  const s = await seedLedger();
  const issues = allSeedIssues();
  const deps: ActionDeps = {
    engine: s.deps, ledger: s.ledger, settings: DEFAULT_SETTINGS, now: EVAL_NOW,
    visible: async (ps) => ps,
    getIssue: async (key) => {
      const i = issues.findIndex((x) => x.issue.key === key);
      if (i < 0) return null;
      const x = issues[i].issue;
      return { id: String(10000 + i), key, fields: { summary: x.summary, description: x.description, project: { key: x.projectKey }, components: x.components.map((name) => ({ name })), labels: x.labels, assignee: x.assignee } };
    },
    getComments: async (key) => issues.find((x) => x.issue.key === key)?.comments.map((c) => ({ author: c.author })) ?? [],
    ...(twg ? { twg, cloudId: CLOUD } : {}),
  };
  return deps;
}

const fakeTwg = (people: (t: TwgTarget) => { accountId: string; name: string }[], goals = false): Twg & { calls: TwgTarget[] } => {
  const calls: TwgTarget[] = [];
  return {
    calls,
    peopleFor: async (ts) => { calls.push(...ts); return ts.flatMap((t) => people(t).map((p) => ({ ...p, via: t.label }))); },
    goalsFor: async (aris) => new Map(goals ? aris.map((a) => [a, [{ id: 'goal-1', name: 'Reduce payment failures 30%', url: 'https://home.example/goal/1' }]]) : []),
  };
};

describe('TWG response parsing', () => {
  it('reads single and list-valued columns', () => {
    const data = rows(user('a1', 'Ann'), { __typename: 'CypherQueryResultListNode', nodes: [user('b2', 'Ben')] });
    expect(nodesOf(data)).toHaveLength(2);
    expect(peopleIn(data)).toEqual([{ accountId: 'a1', name: 'Ann' }, { accountId: 'b2', name: 'Ben' }]);
  });

  it('keeps goals with a name and drops archived ones', () => {
    const g = (id: string, name: string, archived = false) => ({ id, data: { __typename: 'AtlassianGoal', id, name, url: `https://g/${id}`, archived } });
    expect(goalsIn(rows(g('g1', 'Fewer failures'), g('g2', 'Old goal', true)))).toEqual([{ id: 'g1', name: 'Fewer failures', url: 'https://g/g1' }]);
  });

  it('treats empty, null and malformed data as nothing', () => {
    expect(peopleIn(null)).toEqual([]);
    expect(peopleIn({ customQuery: { edges: [{ node: null }] } })).toEqual([]);
    expect(peopleIn(rows({ id: 'x', data: { __typename: 'AtlassianUser', name: 'No account' } }))).toEqual([]);
  });
});

describe('TWG addressing', () => {
  it('builds issue and page ARIs', () => {
    expect(issueAri(CLOUD, '10001')).toBe(`ari:cloud:jira:${CLOUD}:issue/10001`);
    expect(pageAri(CLOUD, '98304')).toBe(`ari:cloud:confluence:${CLOUD}:page/98304`);
  });

  it('finds the cloudId in the context or the install ARI', () => {
    expect(cloudIdOf({ cloudId: CLOUD })).toBe(CLOUD);
    expect(cloudIdOf({ installContext: `ari:cloud:jira::site/${CLOUD}` })).toBe(CLOUD);
    expect(cloudIdOf({})).toBeUndefined();
    expect(cloudIdOf(undefined)).toBeUndefined();
  });
});

describe('TWG fallback', () => {
  it('within() resolves to the fallback on timeout and on rejection', async () => {
    expect(await within(new Promise(() => {}), 10, 'slow')).toBe('slow');
    expect(await within(Promise.reject(new Error('x')), 1000, 'failed')).toBe('failed');
    expect(await within(Promise.resolve('ok'), 1000, 'no')).toBe('ok');
  });

  it('safeTwg turns throws and hangs into empty results', async () => {
    const throwing: Twg = { peopleFor: () => { throw new Error('preview outage'); }, goalsFor: async () => { throw new Error('x'); } };
    const t = safeTwg(throwing, 50);
    expect(await t.peopleFor([{ ari: 'a', label: 'A' }])).toEqual([]);
    expect((await t.goalsFor(['a'])).size).toBe(0);
    const hanging = safeTwg({ peopleFor: () => new Promise(() => {}), goalsFor: () => new Promise(() => {}) }, 20);
    expect(await hanging.peopleFor([{ ari: 'a', label: 'A' }])).toEqual([]);
  });

  it('graphTwg skips unregistered queries and picks the key by target kind', async () => {
    const seen: string[] = [];
    const run = async (key: string) => { seen.push(key); return rows(user('a1', 'Ann')); };
    expect(await graphTwg(run, {}).peopleFor([{ ari: pageAri(CLOUD, '1'), label: 'ADR-007' }])).toEqual([]);
    expect(seen).toEqual([]);
    const twg = graphTwg(run, { pagePeople: 'kp', issuePeople: 'ki' });
    const out = await twg.peopleFor([{ ari: pageAri(CLOUD, '1'), label: 'ADR-007' }, { ari: issueAri(CLOUD, '2'), label: 'PAY-1' }]);
    expect(seen.sort()).toEqual(['ki', 'kp']);
    expect(out.map((p) => p.via).sort()).toEqual(['ADR-007', 'PAY-1']);
  });

  it('graphTwg drops a failing query without losing the others', async () => {
    const run = async (key: string) => { if (key === 'kp') throw new Error('QUERY_NOT_FOUND'); return rows(user('a1', 'Ann')); };
    const out = await graphTwg(run, { pagePeople: 'kp', issuePeople: 'ki' }).peopleFor([{ ari: pageAri(CLOUD, '1'), label: 'P' }, { ari: issueAri(CLOUD, '2'), label: 'I' }]);
    expect(out).toEqual([{ accountId: 'a1', name: 'Ann', via: 'I' }]);
  });
});

describe('who-knows with Teamwork Graph', () => {
  it('without TWG, or with TWG failing, gives exactly the ledger answer', async () => {
    const base: any = await whoKnows({ topic: 'payment retries' }, await setup());
    const broken = safeTwg({ peopleFor: async () => { throw new Error('down'); }, goalsFor: async () => new Map() }, 50);
    const withBroken: any = await whoKnows({ topic: 'payment retries' }, await setup(broken));
    expect(withBroken).toEqual(base);
    const withNone: any = await whoKnows({ topic: 'payment retries' }, await setup(NO_TWG));
    expect(withNone).toEqual(base);
  });

  it('asks the graph about the pages and issues behind the answer', async () => {
    const twg = fakeTwg(() => []);
    await whoKnows({ topic: 'payment retries' }, await setup(twg));
    expect(twg.calls.some((t) => t.ari.startsWith(`ari:cloud:confluence:${CLOUD}:page/`))).toBe(true);
    expect(twg.calls.some((t) => t.ari.startsWith(`ari:cloud:jira:${CLOUD}:issue/`))).toBe(true);
    expect(new Set(twg.calls.map((t) => t.ari)).size).toBe(twg.calls.length);
  });

  it('adds graph-only people below the deciders, labelled, with a note', async () => {
    const r: any = await whoKnows({ topic: 'payment retries' }, await setup(fakeTwg(() => [{ accountId: 'acc-zola', name: 'Zola Dube' }])));
    expect(r.people[0].name).toBe('Thandi Mokoena');
    const zola = r.people.find((p: any) => p.name === 'Zola Dube');
    expect(zola?.from).toBe('teamwork-graph');
    expect(zola.evidence[0]).toMatch(/\(Teamwork Graph\)$/);
    expect(r.note).toMatch(/only from Teamwork Graph/);
  });

  it('merges a graph person into the ledger person with the same account', async () => {
    const r: any = await whoKnows({ topic: 'payment retries' }, await setup(fakeTwg(() => [{ accountId: ACCOUNTS.thandi, name: 'T. Mokoena' }])));
    const thandi = r.people.filter((p: any) => /Mokoena/.test(p.name));
    expect(thandi).toHaveLength(1);
    expect(thandi[0].name).toBe('Thandi Mokoena');
    expect(thandi[0].from).toBe('ledger+teamwork-graph');
    expect(r.note).toBeUndefined();
  });
});

describe('goals from Teamwork Graph', () => {
  it('check-precedent tags precedents whose work supports a goal', async () => {
    const r: any = await checkPrecedent({ text: 'Add automatic retry for failed card payments on timeout in the checkout client' }, await setup(fakeTwg(() => [], true)));
    const tagged = r.results.filter((x: any) => x.supportsGoals);
    expect(tagged.length).toBeGreaterThan(0);
    expect(tagged[0].supportsGoals[0]).toEqual({ name: 'Reduce payment failures 30%', url: 'https://home.example/goal/1', from: 'teamwork-graph' });
  });

  it('without TWG there is no goals field at all', async () => {
    const r: any = await checkPrecedent({ text: 'Add automatic retry for failed card payments on timeout in the checkout client' }, await setup());
    expect(r.results.some((x: any) => 'supportsGoals' in x)).toBe(false);
  });

  it('explain-why only tags current decisions', async () => {
    const r: any = await explainWhy({ topic: 'Postgres for the ledger' }, await setup(fakeTwg(() => [], true)));
    for (const t of r.timeline) if (t.supportsGoals) expect(t.status).toBe('active');
  });
});
