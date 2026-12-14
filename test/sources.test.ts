// End-to-end over REST-shaped JSON: what the Forge client returns on the dev site after the seed.
import { toEntity } from '../src/ledger/entity';
import { MemoryStore } from '../src/ledger/store';
import { DEFAULT_SCOPE } from '../src/ingest/scope';
import { ingestConfluencePage, ingestJiraIssue, rescanAll, type AtlassianClient } from '../src/ingest/sources';
import { allSeedIssues, SITE, seedPages } from './fixtures/seed';

const SPACE_ID = '98304';
// A second space and project full of decision-shaped content that must stay out of a scoped ledger.
const OTHER_SPACE_ID = '777';

function pageJson(pg: ReturnType<typeof seedPages>[number]) {
  return {
    id: pg.id, title: pg.title, spaceId: SPACE_ID, status: 'current', authorId: pg.authorId, createdAt: pg.createdAt,
    _links: { webui: `/spaces/KPENG/pages/${pg.id}` },
    body: { atlas_doc_format: { value: JSON.stringify(pg.adf), representation: 'atlas_doc_format' } },
  };
}

function issueJson({ issue, comments }: ReturnType<typeof allSeedIssues>[number], truncate = false) {
  const apiComments = comments.map((c) => ({ id: c.id, author: c.author, body: c.body, created: c.created }));
  return {
    key: issue.key,
    fields: {
      summary: issue.summary, description: issue.description, project: { key: issue.projectKey },
      components: issue.components.map((name) => ({ name })), labels: issue.labels,
      status: { statusCategory: { key: issue.statusCategory } }, created: issue.created, resolutiondate: issue.resolved,
      assignee: issue.assignee,
      // Jira can truncate the embedded comment list; the client must then fetch the rest.
      comment: { comments: truncate ? apiComments.slice(0, 1) : apiComments, total: apiComments.length },
    },
    _comments: apiComments,
  };
}

type FakeOpts = {
  pageSize?: number;
  truncateFirst?: boolean;
  /** Adds copies of every seed page (space OTHER) and issue (project OPS) that would extract precedents if read. */
  noise?: boolean;
  /** Simulates an API that ignores the space-id filter and the project JQL. */
  ignoreFilters?: boolean;
};

function fakeClient(opts: FakeOpts = {}) {
  const pages = seedPages().map(pageJson);
  const issues = allSeedIssues().map((x, i) => issueJson(x, opts.truncateFirst && x.comments.length > 1 && i < 5));
  if (opts.noise) {
    pages.push(...pages.map((p) => ({ ...p, id: `9${p.id}`, spaceId: OTHER_SPACE_ID, _links: { webui: `/spaces/OTHER/pages/9${p.id}` } })));
    issues.push(...issues.map((i) => ({ ...i, key: i.key.replace(/^PAY-/, 'OPS-'), fields: { ...i.fields, project: { key: 'OPS' } } })));
  }
  const size = opts.pageSize ?? 5;
  const calls = { getComments: 0, getIssue: 0, getPage: 0, listPages: 0, searchIssues: 0, jql: [] as string[] };
  const deleted = new Set<string>();
  const client: AtlassianClient = {
    siteUrl: async () => SITE,
    getPage: async (id) => (calls.getPage++, deleted.has(id) ? null : pages.find((p) => p.id === id) ?? null),
    listPages: async (cursor, spaceIds) => {
      calls.listPages++;
      const from = spaceIds && !opts.ignoreFilters ? pages.filter((p) => spaceIds.includes(p.spaceId)) : pages;
      const at = Number(cursor ?? 0);
      return { results: from.slice(at, at + size), cursor: at + size < from.length ? String(at + size) : undefined };
    },
    spaceKey: async (id) => (id === SPACE_ID ? 'KPENG' : id === OTHER_SPACE_ID ? 'OTHER' : id),
    spaceIdOf: async (key) => (key === 'KPENG' ? SPACE_ID : key === 'OTHER' ? OTHER_SPACE_ID : null),
    getIssue: async (key) => (calls.getIssue++, issues.find((i) => i.key === key) ?? null),
    getComments: async (key) => (calls.getComments++, issues.find((i) => i.key === key)!._comments),
    searchIssues: async (jql, token) => {
      calls.searchIssues++;
      calls.jql.push(jql);
      const projects = /project in \(([^)]*)\)/.exec(jql)?.[1].match(/[A-Z][A-Z0-9_]*/g);
      const from = projects && !opts.ignoreFilters ? issues.filter((i) => projects.includes(i.fields.project.key)) : issues;
      const at = Number(token ?? 0);
      return { issues: from.slice(at, at + size), nextPageToken: at + size < from.length ? String(at + size) : undefined };
    },
  };
  return { client, calls, deleted };
}

describe('rescanAll over REST-shaped data', () => {
  it('lands the same 36 precedents as the extractor tests, across paginated results', async () => {
    const store = new MemoryStore();
    const progress: number[] = [];
    const t = await rescanAll(fakeClient().client, store, { onProgress: (x) => void progress.push(x.confluence.sources + x.jira.sources) });
    expect(t.confluence).toMatchObject({ created: 25, sources: 13, errors: 0 });
    expect(t.jira).toMatchObject({ created: 11, sources: 40, errors: 0 });
    expect(store.items.size).toBe(36);
    expect(progress.length).toBeGreaterThan(2);
    expect([...store.items.values()].every((p) => p.source.url.startsWith(SITE))).toBe(true);
  });

  it('a second rescan writes nothing', async () => {
    const store = new MemoryStore();
    const { client } = fakeClient();
    await rescanAll(client, store);
    const t = await rescanAll(client, store);
    expect(t.confluence.created + t.confluence.updated + t.jira.created + t.jira.updated).toBe(0);
    expect(t.confluence.unchanged + t.jira.unchanged).toBe(36);
  });

  it('fetches comments separately only when Jira truncated the embedded list', async () => {
    const { client, calls } = fakeClient({ truncateFirst: true });
    const store = new MemoryStore();
    await rescanAll(client, store);
    expect(calls.getComments).toBeGreaterThan(0);
    expect(store.items.size).toBe(36);
  });

  it('respects the caps and counts a failing source without aborting', async () => {
    const { client } = fakeClient();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const broken = { ...client, spaceKey: async () => { throw new Error('boom'); } };
    const t = await rescanAll(broken, new MemoryStore(), { maxIssues: 7 });
    expect(t.confluence.errors).toBe(13);
    expect(t.jira.sources).toBe(7);
  });
});

describe('trigger-path ingestion', () => {
  it('ingests one page and one issue by id/key', async () => {
    const { client } = fakeClient();
    const store = new MemoryStore();
    const adr7 = seedPages().find((p) => p.title.startsWith('ADR-007'))!;
    expect((await ingestConfluencePage(client, store, adr7.id)).created).toBe(2);
    expect((await ingestJiraIssue(client, store, 'PAY-1')).created).toBeGreaterThan(0);
  });

  it('removes the precedents of a page that was deleted', async () => {
    const { client, deleted } = fakeClient();
    const store = new MemoryStore();
    const adr7 = seedPages().find((p) => p.title.startsWith('ADR-007'))!;
    await ingestConfluencePage(client, store, adr7.id);
    deleted.add(adr7.id);
    expect((await ingestConfluencePage(client, store, adr7.id)).removed).toBe(2);
    expect(store.items.size).toBe(0);
  });
});

describe('ingest scope', () => {
  const sourcesOf = (store: MemoryStore) => new Set([...store.items.values()].map((p) => p.source.id.split('#')[0]));

  it('a scoped rescan reads only KPENG and PAY: still exactly 36 precedents on a noisy site', async () => {
    const { client, calls } = fakeClient({ noise: true });
    const store = new MemoryStore();
    const t = await rescanAll(client, store, { scope: DEFAULT_SCOPE });
    expect(store.items.size).toBe(36);
    expect(t.confluence).toMatchObject({ created: 25, sources: 13, skipped: 0 });
    expect(t.jira).toMatchObject({ created: 11, sources: 40, skipped: 0 });
    expect([...sourcesOf(store)].every((k) => k.startsWith('confluence:') || k.startsWith('jira:PAY-'))).toBe(true);
    expect([...new Set(calls.jql)]).toEqual(['project in ("PAY") AND updated >= -3650d ORDER BY updated DESC']);
  });

  it('the noise really would flood an unscoped ledger (guards the test above)', async () => {
    const store = new MemoryStore();
    await rescanAll(fakeClient({ noise: true }).client, store);
    expect(store.items.size).toBe(72);
  });

  it('checks every source again when the API ignores the filters', async () => {
    const store = new MemoryStore();
    const t = await rescanAll(fakeClient({ noise: true, ignoreFilters: true }).client, store, { scope: DEFAULT_SCOPE });
    expect(store.items.size).toBe(36);
    expect(t.confluence.skipped).toBe(13);
    expect(t.jira.skipped).toBe(40);
    expect([...sourcesOf(store)].some((k) => k.startsWith('jira:OPS-') || k.startsWith('confluence:9'))).toBe(false);
  });

  it('an empty list turns a product off without querying it', async () => {
    const { client, calls } = fakeClient({ noise: true });
    const store = new MemoryStore();
    await rescanAll(client, store, { scope: { spaceKeys: [], projectKeys: ['PAY'] } });
    expect(calls.listPages).toBe(0);
    expect(store.items.size).toBe(11);

    const other = fakeClient({ noise: true });
    const store2 = new MemoryStore();
    await rescanAll(other.client, store2, { scope: { spaceKeys: ['KPENG'], projectKeys: [] } });
    expect(other.calls.searchIssues).toBe(0);
    expect(store2.items.size).toBe(25);
  });

  it('a space that does not exist means no Confluence pages, never all of them', async () => {
    const { client, calls } = fakeClient({ noise: true });
    const store = new MemoryStore();
    await rescanAll(client, store, { scope: { spaceKeys: ['NOPE'], projectKeys: [] } });
    expect(calls.listPages).toBe(0);
    expect(store.items.size).toBe(0);
  });

  it('can widen to another space and project', async () => {
    const store = new MemoryStore();
    await rescanAll(fakeClient({ noise: true }).client, store, { scope: { spaceKeys: ['KPENG', 'OTHER'], projectKeys: ['PAY', 'OPS'] } });
    expect(store.items.size).toBe(72);
  });

  it('the issue trigger path ignores an out-of-scope issue before fetching it', async () => {
    const { client, calls } = fakeClient({ noise: true });
    const store = new MemoryStore();
    const r = await ingestJiraIssue(client, store, 'OPS-1', DEFAULT_SCOPE);
    expect(r.outOfScope).toBe(true);
    expect(calls.getIssue).toBe(0);
    expect(store.items.size).toBe(0);
    expect((await ingestJiraIssue(client, store, 'PAY-1', DEFAULT_SCOPE)).created).toBeGreaterThan(0);
  });

  it('the page trigger path ignores a page from another space and leaves the ledger alone', async () => {
    const { client } = fakeClient({ noise: true });
    const store = new MemoryStore();
    const adr7 = seedPages().find((p) => p.title.startsWith('ADR-007'))!;
    await ingestConfluencePage(client, store, adr7.id, DEFAULT_SCOPE);
    const before = store.items.size;
    const r = await ingestConfluencePage(client, store, `9${adr7.id}`, DEFAULT_SCOPE);
    expect(r).toMatchObject({ outOfScope: true, created: 0, removed: 0 });
    expect(store.items.size).toBe(before);
  });

  it('still removes the precedents of a deleted in-scope page', async () => {
    const { client, deleted } = fakeClient();
    const store = new MemoryStore();
    const adr7 = seedPages().find((p) => p.title.startsWith('ADR-007'))!;
    await ingestConfluencePage(client, store, adr7.id, DEFAULT_SCOPE);
    deleted.add(adr7.id);
    expect((await ingestConfluencePage(client, store, adr7.id, DEFAULT_SCOPE)).removed).toBe(2);
  });
});

describe('custom entity mapping', () => {
  it('omits empty optional attributes (the store rejects empty strings) and keeps the doc whole', async () => {
    const store = new MemoryStore();
    await rescanAll(fakeClient().client, store);
    for (const p of store.items.values()) {
      const e = toEntity(p);
      expect(Object.values(e).every((v) => v !== '' && v !== undefined)).toBe(true);
      expect(e.sourceKey).toMatch(/^(confluence|jira):/);
      expect(e.doc).toBe(p);
    }
    const adr15 = [...store.items.values()].find((p) => p.supersedesRef)!;
    expect(toEntity(adr15).supersedesDoc).toBe('ADR-011');
  });
});
