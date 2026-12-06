// End-to-end over REST-shaped JSON: what the Forge client returns on the dev site after the seed.
import { toEntity } from '../src/ledger/entity';
import { MemoryStore } from '../src/ledger/store';
import { ingestConfluencePage, ingestJiraIssue, rescanAll, type AtlassianClient } from '../src/ingest/sources';
import { allSeedIssues, SITE, seedPages } from './fixtures/seed';

const SPACE_ID = '98304';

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

function fakeClient(opts: { pageSize?: number; truncateFirst?: boolean } = {}) {
  const pages = seedPages().map(pageJson);
  const issues = allSeedIssues().map((x, i) => issueJson(x, opts.truncateFirst && x.comments.length > 1 && i < 5));
  const size = opts.pageSize ?? 5;
  const calls = { getComments: 0 };
  const deleted = new Set<string>();
  const client: AtlassianClient = {
    siteUrl: async () => SITE,
    getPage: async (id) => (deleted.has(id) ? null : pages.find((p) => p.id === id) ?? null),
    listPages: async (cursor) => {
      const at = Number(cursor ?? 0);
      return { results: pages.slice(at, at + size), cursor: at + size < pages.length ? String(at + size) : undefined };
    },
    spaceKey: async (id) => (id === SPACE_ID ? 'KPENG' : id),
    getIssue: async (key) => issues.find((i) => i.key === key) ?? null,
    getComments: async (key) => (calls.getComments++, issues.find((i) => i.key === key)!._comments),
    searchIssues: async (_jql, token) => {
      const at = Number(token ?? 0);
      return { issues: issues.slice(at, at + size), nextPageToken: at + size < issues.length ? String(at + size) : undefined };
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
