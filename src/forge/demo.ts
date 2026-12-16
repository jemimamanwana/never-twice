// Forge glue for "Load the demo company": the DemoClient over Jira and Confluence REST, as the app.
// The admin chose the project and space on the settings page (adminOnly checks they are a Jira admin).
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import type { DemoClient, DemoState } from '../demo/load';
import { DEMO_LABEL } from '../demo/load';

const STATE_KEY = 'demo:state';
export const loadDemoState = async () => (await kvs.get<DemoState>(STATE_KEY)) ?? null;
export const saveDemoState = (s: DemoState) => kvs.set(STATE_KEY, s);

type Route = ReturnType<typeof route>;
const JSON_HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' };

/** One request as the app, retrying on 429 with Retry-After (seeding is bursty). */
async function call(product: 'jira' | 'confluence', path: Route, init: { method?: string; body?: unknown } = {}, attempt = 0): Promise<Response> {
  const app = api.asApp();
  const opts = { method: init.method ?? 'GET', headers: JSON_HEADERS, ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}) };
  const res = (product === 'jira' ? await app.requestJira(path, opts) : await app.requestConfluence(path, opts)) as unknown as Response;
  if (res.status === 429 && attempt < 5) {
    await new Promise((r) => setTimeout(r, Number(res.headers.get('retry-after') ?? 2 ** attempt) * 1000));
    return call(product, path, init, attempt + 1);
  }
  return res;
}

async function ok<T = any>(res: Response, what: string): Promise<T> {
  if (!res.ok) throw new Error(`${what}: HTTP ${res.status}`);
  const raw = await res.text();
  return (raw ? JSON.parse(raw) : undefined) as T;
}

async function count(jql: string): Promise<number | null> {
  const res = await call('jira', route`/rest/api/3/search/approximate-count`, { method: 'POST', body: { jql } });
  return res.ok ? Number((await res.json()).count ?? 0) : null;
}

export const forgeDemoClient = (): DemoClient => ({
  async projectCounts(projectKey) {
    const project = await call('jira', route`/rest/api/3/project/${projectKey}`);
    if (!project.ok) return null;
    const [total, demo] = await Promise.all([count(`project = "${projectKey}"`), count(`project = "${projectKey}" AND labels = "${DEMO_LABEL}"`)]);
    return total === null || demo === null ? null : { total, demo };
  },

  async demoIssues(projectKey) {
    const out: Record<string, string> = {};
    let next: string | undefined;
    do {
      const jql = `project = "${projectKey}" AND labels = "${DEMO_LABEL}"`;
      const path = next
        ? route`/rest/api/3/search/jql?jql=${jql}&fields=labels&maxResults=100&nextPageToken=${next}`
        : route`/rest/api/3/search/jql?jql=${jql}&fields=labels&maxResults=100`;
      const page = await ok(await call('jira', path), 'search demo issues');
      for (const i of page.issues ?? []) {
        const id = (i.fields?.labels as string[] | undefined)?.find((l) => l.startsWith('seed-'))?.slice(5);
        if (id) out[id] = i.key;
      }
      next = page.nextPageToken;
    } while (next);
    return out;
  },

  async issueTypes(projectKey) {
    const meta = await ok(await call('jira', route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes?maxResults=50`), 'issue types');
    const types: any[] = (meta.issueTypes ?? meta.values ?? []).filter((t: any) => !t.subtask);
    const byName = Object.fromEntries(types.map((t) => [String(t.name).toLowerCase(), String(t.id)]));
    const fallback = byName.task ?? types[0]?.id;
    if (!fallback) throw new Error(`No usable issue types in ${projectKey}`);
    return { Task: byName.task ?? fallback, Bug: byName.bug ?? fallback, Story: byName.story ?? fallback };
  },

  async components(projectKey) {
    const res = await call('jira', route`/rest/api/3/project/${projectKey}/components`);
    return res.ok ? ((await res.json()) as { name: string }[]).map((c) => c.name) : [];
  },

  async createIssue(fields) {
    return (await ok(await call('jira', route`/rest/api/3/issue`, { method: 'POST', body: { fields } }), 'create issue')).key;
  },

  async addComment(key, body) {
    await ok(await call('jira', route`/rest/api/3/issue/${key}/comment`, { method: 'POST', body: { body } }), 'comment');
  },

  async transition(key, category) {
    const { transitions } = await ok(await call('jira', route`/rest/api/3/issue/${key}/transitions`), 'transitions');
    const t = (transitions as any[]).find((x) => x.to?.statusCategory?.key === category);
    if (!t) return false;
    return (await call('jira', route`/rest/api/3/issue/${key}/transitions`, { method: 'POST', body: { transition: { id: t.id } } })).ok;
  },

  async deleteIssue(key) {
    const res = await call('jira', route`/rest/api/3/issue/${key}?deleteSubtasks=true`, { method: 'DELETE' });
    if (!res.ok && res.status !== 404) throw new Error(`delete ${key}: HTTP ${res.status}`);
  },

  async spaceId(spaceKey) {
    const res = await call('confluence', route`/wiki/api/v2/spaces?keys=${spaceKey}`);
    return res.ok ? ((await res.json()).results?.[0]?.id ?? null) : null;
  },

  async findPage(spaceId, title) {
    const res = await call('confluence', route`/wiki/api/v2/pages?space-id=${spaceId}&title=${title}&status=current`);
    return res.ok ? ((await res.json()).results?.[0]?.id ?? null) : null;
  },

  async createPage(spaceId, title, adf) {
    const body = { spaceId, status: 'current', title, body: { representation: 'atlas_doc_format', value: JSON.stringify(adf) } };
    return String((await ok(await call('confluence', route`/wiki/api/v2/pages`, { method: 'POST', body }), 'create page')).id);
  },

  async deletePage(id) {
    const res = await call('confluence', route`/wiki/api/v2/pages/${id}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 404) throw new Error(`delete page ${id}: HTTP ${res.status}`);
  },
});
