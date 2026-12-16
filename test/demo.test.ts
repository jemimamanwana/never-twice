// "Load the demo company" against an in-memory Jira + Confluence: empty-project rule, idempotent re-runs,
// team-managed projects (no components), resuming after a crash, and Clear demo.
import { clearDemo, DEMO_LABEL, DEMO_SIZE, DemoError, freshState, loadDemo, parseTarget, type DemoClient, type DemoState } from '../src/demo/load';
import { extractConfluencePage } from '../src/ingest/confluence';
import { extractJiraIssue } from '../src/ingest/jira';
import { jiraIssueFromApi } from '../src/ingest/api';
import { upsertSource } from '../src/ledger/ingest';
import { MemoryStore } from '../src/ledger/store';
import { issues } from '../src/demo/issues';

function memory(o: { components?: string[]; foreign?: number; failAfter?: number } = {}) {
  const issues = new Map<string, { fields: any; comments: unknown[] }>();
  const pages = new Map<string, { title: string; adf: unknown }>();
  let n = 0, p = 0, calls = 0;
  const tick = () => { if (o.failAfter !== undefined && ++calls > o.failAfter) throw new Error('timeout'); };
  const client: DemoClient = {
    projectCounts: async (k) => (k === 'NOPE' ? null : { total: issues.size + (o.foreign ?? 0), demo: [...issues.values()].filter((i) => i.fields.labels.includes(DEMO_LABEL)).length }),
    demoIssues: async () => Object.fromEntries([...issues].map(([key, i]) => [i.fields.labels.find((l: string) => l.startsWith('seed-')).slice(5), key])),
    issueTypes: async () => ({ Task: '1', Bug: '2', Story: '3' }),
    components: async () => o.components ?? [],
    createIssue: async (fields) => { tick(); const key = `KPDEMO-${++n}`; issues.set(key, { fields, comments: [] }); return key; },
    addComment: async (key, body) => { tick(); issues.get(key)!.comments.push(body); },
    transition: async () => true,
    deleteIssue: async (key) => void issues.delete(key),
    spaceId: async (k) => (k === 'KPDEMO' ? 's1' : null),
    findPage: async (_s, title) => [...pages].find(([, v]) => v.title === title)?.[0] ?? null,
    createPage: async (_s, title, adf) => { tick(); const id = String(9000 + ++p); pages.set(id, { title, adf }); return id; },
    deletePage: async (id) => void pages.delete(id),
  };
  return { client, issues, pages };
}

const target = { projectKey: 'KPDEMO', spaceKey: 'KPDEMO' };
const comments = issues.reduce((s, i) => s + (i.comments?.length ?? 0), 0);

describe('Load the demo company', () => {
  it('validates the target keys', () => {
    expect(parseTarget({ projectKey: ' kpdemo ', spaceKey: 'KPDEMO' })).toEqual(target);
    expect(() => parseTarget({ projectKey: 'bad key', spaceKey: 'X' })).toThrow(DemoError);
    expect(() => parseTarget({ projectKey: 'OK', spaceKey: '' })).toThrow(/space/);
  });

  it('writes every page, issue and comment once, and a re-run writes nothing', async () => {
    const m = memory();
    let s: DemoState = freshState(target);
    const save = async (x: DemoState) => void (s = structuredClone(x));
    let clock = 1000;
    await loadDemo(m.client, s, save, () => (clock += 50));
    expect(s.state).toBe('loaded');
    expect(m.pages.size).toBe(DEMO_SIZE.pages);
    expect(m.issues.size).toBe(DEMO_SIZE.issues);
    expect([...m.issues.values()].reduce((x, i) => x + i.comments.length, 0)).toBe(comments);
    expect(s.runs).toHaveLength(1);
    await loadDemo(m.client, s, save, () => (clock += 50));
    expect(m.issues.size).toBe(DEMO_SIZE.issues);
    expect(m.pages.size).toBe(DEMO_SIZE.pages);
    expect([...m.issues.values()].reduce((x, i) => x + i.comments.length, 0)).toBe(comments);
    expect(s.runs).toHaveLength(2);
  });

  it('refuses a project that already has work of its own, and an unknown project or space', async () => {
    await expect(loadDemo(memory({ foreign: 3 }).client, freshState(target), async () => {})).rejects.toThrow(/already has 3 work items/);
    await expect(loadDemo(memory().client, freshState({ ...target, projectKey: 'NOPE' }), async () => {})).rejects.toThrow(/Couldn’t open project NOPE/);
    await expect(loadDemo(memory().client, freshState({ ...target, spaceKey: 'NONE' }), async () => {})).rejects.toThrow(/space NONE/);
  });

  it('team-managed (no components): component names become labels; company-managed: real components', async () => {
    const team = memory();
    await loadDemo(team.client, freshState(target), async () => {});
    const first = [...team.issues.values()][0]!.fields;
    expect(first.components).toBeUndefined();
    expect(first.labels).toEqual(expect.arrayContaining([DEMO_LABEL, 'payments-gateway']));
    const company = memory({ components: ['Payments-Gateway', 'ledger'] });
    await loadDemo(company.client, freshState(target), async () => {});
    expect([...company.issues.values()][0]!.fields.components).toEqual([{ name: 'Payments-Gateway' }]);
  });

  it('resumes after a crash without duplicating anything', async () => {
    const m = memory({ failAfter: 20 });
    let s = freshState(target);
    const save = async (x: DemoState) => void (s = structuredClone(x));
    await expect(loadDemo(m.client, s, save)).rejects.toThrow('timeout');
    expect(m.issues.size + m.pages.size).toBeGreaterThan(0);
    // The site recovers; the same stores, the saved state, run again.
    m.client.createIssue = async (fields) => { const key = `KPDEMO-R${m.issues.size + 1}`; m.issues.set(key, { fields, comments: [] }); return key; };
    m.client.addComment = async (key, body) => void m.issues.get(key)!.comments.push(body);
    m.client.createPage = async (_s, title, adf) => { const id = `R${m.pages.size}`; m.pages.set(id, { title, adf }); return id; };
    await loadDemo(m.client, s, save);
    expect(m.issues.size).toBe(DEMO_SIZE.issues);
    expect(m.pages.size).toBe(DEMO_SIZE.pages);
    expect([...m.issues.values()].reduce((x, i) => x + i.comments.length, 0)).toBe(comments);
  });

  it('Clear demo deletes exactly what was loaded', async () => {
    const m = memory();
    let s = freshState(target);
    const save = async (x: DemoState) => void (s = structuredClone(x));
    await loadDemo(m.client, s, save);
    const removed = await clearDemo(m.client, s, save);
    expect(removed).toHaveLength(DEMO_SIZE.issues + DEMO_SIZE.pages);
    expect(m.issues.size + m.pages.size).toBe(0);
    expect(s).toMatchObject({ state: 'cleared', issues: {}, pages: {} });
  });

  it('the loaded content builds the same guardrails as the seed (INC-12 is a sev-1 lesson)', async () => {
    const m = memory();
    await loadDemo(m.client, freshState(target), async () => {});
    const ledger = new MemoryStore();
    for (const [id, pg] of m.pages) {
      await upsertSource(ledger, `confluence:${id}`, extractConfluencePage({ id, title: pg.title, url: `https://x/${id}`, spaceKey: 'KPDEMO', adf: pg.adf as any, authorId: 'app', authorName: 'Never Twice', createdAt: '2026-12-16T00:00:00.000Z' }));
    }
    for (const [key, i] of m.issues) {
      const issue = jiraIssueFromApi({ key, id: key, fields: { ...i.fields, project: { key: 'KPDEMO' }, status: { statusCategory: { key: 'new' } }, created: '2026-12-16T00:00:00.000Z' } }, 'https://x');
      await upsertSource(ledger, `jira:${key}`, extractJiraIssue(issue, []));
    }
    const inc12 = [...ledger.items.values()].filter((p) => p.guardrail?.incident === 'INC-12');
    expect(inc12.length).toBeGreaterThan(0);
    expect(inc12.some((p) => p.guardrail!.severity === 'sev-1')).toBe(true);
  });
});
