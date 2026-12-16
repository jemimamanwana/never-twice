import { confluencePageFromApi, jiraCommentFromApi, jiraIssueFromApi } from '../src/ingest/api';
import { extractConfluencePage, type ConfluencePageInput } from '../src/ingest/confluence';
import { extractJiraIssue } from '../src/ingest/jira';
import { precedentId, upsertSource } from '../src/ledger/ingest';
import { MemoryStore } from '../src/ledger/store';
import type { Precedent } from '../src/shared/types';
import { allSeedIssues, pageByTitle, seedPages } from './fixtures/seed';

const ingestPage = (store: MemoryStore, pg: ConfluencePageInput, now?: string) =>
  upsertSource(store, `confluence:${pg.id}`, extractConfluencePage(pg), now);

async function ingestAll(store: MemoryStore) {
  const totals = { created: 0, updated: 0, unchanged: 0, removed: 0, superseded: 0, redated: 0, retained: 0 };
  for (const pg of seedPages()) {
    const r = await ingestPage(store, pg);
    for (const k of Object.keys(totals) as (keyof typeof totals)[]) totals[k] += r[k];
  }
  for (const { issue, comments } of allSeedIssues()) {
    const r = await upsertSource(store, `jira:${issue.key}`, extractJiraIssue(issue, comments));
    for (const k of Object.keys(totals) as (keyof typeof totals)[]) totals[k] += r[k];
  }
  return totals;
}

const find = (store: MemoryStore, statement: string) => [...store.items.values()].find((p) => p.statement === statement)!;

describe('idempotent ingestion', () => {
  it('creates once, then a full re-run writes nothing', async () => {
    const store = new MemoryStore();
    const first = await ingestAll(store);
    expect(first).toMatchObject({ created: 36, updated: 0, removed: 0 });
    const snapshot = structuredClone([...store.items.entries()]);
    expect(await ingestAll(store)).toEqual({ created: 0, updated: 0, unchanged: 36, removed: 0, superseded: 0, redated: 0, retained: 0 });
    expect([...store.items.entries()]).toEqual(snapshot);
  });

  it('updates an edited fragment in place, keeping id and createdAt', async () => {
    const store = new MemoryStore();
    const pg = pageByTitle('ADR-009');
    await ingestPage(store, pg, '2026-12-01T00:00:00.000Z');
    const before = [...store.items.values()][0];

    const edited = structuredClone(pg);
    const list = (edited.adf as any).content.find((n: any) => n.type === 'decisionList');
    list.content[0].content = [{ type: 'text', text: 'All inbound webhooks must carry an HMAC-SHA512 signature.' }];
    const r = await ingestPage(store, edited, '2026-12-02T00:00:00.000Z');

    expect(r).toMatchObject({ created: 0, updated: 1, unchanged: 1 });
    const after = (await store.get(before.id))!;
    expect(after.statement).toMatch(/SHA512/);
    expect(after.createdAt).toBe('2026-12-01T00:00:00.000Z');
    expect(after.updatedAt).toBe('2026-12-02T00:00:00.000Z');
  });

  it('removes fragments that disappeared from the source, but never manual precedents', async () => {
    const store = new MemoryStore();
    const pg = pageByTitle('ADR-013');
    await ingestPage(store, pg);
    const manual = { ...[...store.items.values()][0], id: 'p_manual', source: { ...[...store.items.values()][0].source, type: 'manual' as const, id: `confluence:${pg.id}#manual` } };
    await store.put(manual);

    const r = await upsertSource(store, `confluence:${pg.id}`, []);
    expect(r.removed).toBe(2);
    expect([...store.items.keys()]).toEqual(['p_manual']);
  });

  it('ids are deterministic from the fragment key', async () => {
    const store = new MemoryStore();
    const pg = pageByTitle('ADR-007');
    await ingestPage(store, pg);
    const c = extractConfluencePage(pg)[0];
    expect(await store.get(precedentId(c.source.id))).toBeDefined();
  });

  it('keeps a status set by the ledger (e.g. an override) when the source changes', async () => {
    const store = new MemoryStore();
    const pg = pageByTitle('ADR-005');
    await ingestPage(store, pg);
    const p = [...store.items.values()][0];
    await store.put({ ...p, status: 'superseded' });

    const edited = structuredClone(pg);
    (edited.adf as any).content.find((n: any) => n.type === 'decisionList').content[0].content = [{ type: 'text', text: 'Never store card data on device.' }];
    await ingestPage(store, edited);
    expect((await store.get(p.id))!.status).toBe('superseded');
  });

  it('rejects candidates that belong to a different source', async () => {
    const pg = pageByTitle('ADR-007');
    await expect(upsertSource(new MemoryStore(), 'confluence:other', extractConfluencePage(pg))).rejects.toThrow(/not from/);
  });
});

describe('supersession', () => {
  const primaryRule = 'All ledger reads and writes go to the primary.';
  const replicaRule = 'Reporting and analytics reads go to a Postgres read replica.';

  it.each([
    ['older ADR first', ['ADR-011', 'ADR-015']],
    ['newer ADR first', ['ADR-015', 'ADR-011']],
  ])('links ADR-015 to the one ADR-011 statement it replaces (%s)', async (_label, order) => {
    const store = new MemoryStore();
    for (const t of order) await ingestPage(store, pageByTitle(t));
    const old = find(store, primaryRule);
    expect(old.status).toBe('superseded');
    expect(find(store, replicaRule).supersedes).toBe(old.id);
    expect(find(store, 'The ledger uses Postgres, not MongoDB.').status).toBe('active');
  });

  it('is stable on re-ingest', async () => {
    const store = new MemoryStore();
    await ingestPage(store, pageByTitle('ADR-011'));
    await ingestPage(store, pageByTitle('ADR-015'));
    const r = await ingestPage(store, pageByTitle('ADR-015'));
    expect(r.superseded).toBe(0);
  });

  it('does not supersede on a weak quote match', async () => {
    const store = new MemoryStore();
    await ingestPage(store, pageByTitle('ADR-011'));
    const newer = structuredClone(pageByTitle('ADR-015'));
    const sup = (newer.adf as any).content.find((n: any) => JSON.stringify(n).includes('Supersedes'));
    sup.content[1].text = 'ADR-011 (in part: "Dashboards use teal buttons")';
    await ingestPage(store, newer);
    expect([...store.items.values()].filter((p: Precedent) => p.status === 'superseded')).toEqual([]);
  });
});

describe('REST adapters', () => {
  it('maps a Confluence v2 page with an ADF string body', () => {
    const input = confluencePageFromApi(
      { id: 42, title: 'ADR-1: X', authorId: 'a1', createdAt: '2026-01-01T00:00:00Z', _links: { webui: '/spaces/KPENG/pages/42/ADR-1' },
        body: { atlas_doc_format: { value: '{"type":"doc","content":[]}' } } },
      { siteUrl: 'https://x.atlassian.net', spaceKey: 'KPENG' },
    );
    expect(input).toMatchObject({ id: '42', url: 'https://x.atlassian.net/wiki/spaces/KPENG/pages/42/ADR-1', spaceKey: 'KPENG', adf: { type: 'doc' } });
  });

  it('maps a Jira v3 issue and comment, tolerating missing optional fields', () => {
    const issue = jiraIssueFromApi(
      { key: 'PAY-9', fields: { summary: 'S', project: { key: 'PAY' }, components: [{ name: 'ledger' }], labels: ['incident'],
        status: { statusCategory: { key: 'done' } }, created: '2026-01-01', assignee: { accountId: 'u1', displayName: 'U One' } } },
      'https://x.atlassian.net',
    );
    expect(issue).toMatchObject({ key: 'PAY-9', url: 'https://x.atlassian.net/browse/PAY-9', components: ['ledger'], statusCategory: 'done', resolved: null, assignee: { accountId: 'u1' } });
    expect(jiraIssueFromApi({ key: 'PAY-1', fields: {} }, 'https://x').projectKey).toBe('PAY');
    expect(jiraCommentFromApi({ id: 7, body: { type: 'doc', content: [] }, created: 'c' }).author.accountId).toBe('unknown');
  });
});

describe('document dates', () => {
  const inc12 = (store: MemoryStore) => [...store.items.values()].filter((p) => p.docRef === 'INC-12');

  it.each([['postmortem first', false], ['incident issue first', true]])('dates the INC-12 issue and its thread from the postmortem (%s)', async (_, issueFirst) => {
    const store = new MemoryStore();
    const pm = pageByTitle('Postmortem INC-12');
    const pay1 = allSeedIssues().find(({ issue }) => issue.key === 'PAY-1')!;
    const steps = [
      () => ingestPage(store, pm),
      () => upsertSource(store, 'jira:PAY-1', extractJiraIssue(pay1.issue, pay1.comments)),
    ];
    for (const step of issueFirst ? steps.reverse() : steps) await step();
    const fromIssue = inc12(store).filter((p) => p.source.id.startsWith('jira:PAY-1#'));
    expect(fromIssue.length).toBeGreaterThan(1); // the incident lesson and the decision in its comments
    expect(new Set(inc12(store).map((p) => p.decidedAt.slice(0, 10)))).toEqual(new Set(['2026-03-02']));
    // Re-ingesting the issue doesn't flip the dates back.
    const again = await upsertSource(store, 'jira:PAY-1', extractJiraIssue(pay1.issue, pay1.comments));
    expect(again).toMatchObject({ updated: 0, redated: 0 });
  });

  it('keeps timestamp dates when the document has no Date line', async () => {
    const store = new MemoryStore();
    const pay2 = allSeedIssues().find(({ issue }) => issue.key === 'PAY-2')!;
    await upsertSource(store, 'jira:PAY-2', extractJiraIssue(pay2.issue, pay2.comments));
    const ps = [...store.items.values()];
    expect(ps.length).toBeGreaterThan(0);
    expect(ps.every((p) => p.dateInferred && p.decidedAt === pay2.comments[0].created)).toBe(true);
  });
});
