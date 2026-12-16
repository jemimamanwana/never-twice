// "Load the demo company": the fictional Kopano Pay (pages, incidents, issues, comments) written into an
// EMPTY Jira project and a Confluence space the admin picks, on any site. Platform-free: the Forge
// client lives in src/forge/demo.ts, tests use a memory client.
//
// - Idempotent. What was created is recorded in DemoState, and anything already there (by seed label or
//   page title) is reused, so a re-run after a crash or a timeout finishes the job without duplicates.
// - Refuses a project that already has work in it: the demo never mixes with real work.
// - Works in team- and company-managed projects. Components are set when the project has them; their
//   names are always written as labels too, so the engine still sees them as tags.
// - "Clear demo" deletes only what the load created, nothing else.
import { doc, p, text } from './adf';
import { COMPONENTS, issues as seedIssues, type SeedIssue } from './issues';
import { PERSONAS, makeWho, type PersonaId } from './personas';
import { pages as seedPages } from './pages';

export const DEMO_LABEL = 'never-twice-demo';
const PROJECT_KEY = /^[A-Z][A-Z0-9_]{0,254}$/;
const SPACE_KEY = /^~?[A-Za-z0-9_]{1,255}$/;

export type DemoTarget = { projectKey: string; spaceKey: string };

export type DemoState = DemoTarget & {
  state: 'queued' | 'loading' | 'loaded' | 'clearing' | 'cleared' | 'failed';
  issues: Record<string, string>; // seed id → issue key
  comments: Record<string, number>; // seed id → comments posted
  pages: Record<string, string>; // title → page id
  error?: string;
  startedAt?: string;
  finishedAt?: string;
  /** Load times of completed runs in ms, newest last (at most 10). */
  runs: number[];
};

export interface DemoClient {
  /** Issues in the project, and how many of them carry the demo label. Null if the project can't be read. */
  projectCounts(projectKey: string): Promise<{ total: number; demo: number } | null>;
  /** Demo issues already in the project, by seed id (from the `seed-<id>` label). */
  demoIssues(projectKey: string): Promise<Record<string, string>>;
  issueTypes(projectKey: string): Promise<Record<SeedIssue['type'], string>>;
  /** Component names the project has. Empty for team-managed projects. */
  components(projectKey: string): Promise<string[]>;
  createIssue(fields: Record<string, unknown>): Promise<string>;
  addComment(key: string, body: unknown): Promise<void>;
  /** Moves an issue to a status in the category; false if the workflow (or a gate) doesn't allow it. */
  transition(key: string, category: 'indeterminate' | 'done'): Promise<boolean>;
  deleteIssue(key: string): Promise<void>;
  spaceId(spaceKey: string): Promise<string | null>;
  findPage(spaceId: string, title: string): Promise<string | null>;
  createPage(spaceId: string, title: string, adf: unknown): Promise<string>;
  deletePage(id: string): Promise<void>;
}

export class DemoError extends Error {}

export function parseTarget(input: unknown): DemoTarget {
  const o = (input ?? {}) as Record<string, unknown>;
  const projectKey = String(o.projectKey ?? '').trim().toUpperCase();
  const spaceKey = String(o.spaceKey ?? '').trim();
  if (!PROJECT_KEY.test(projectKey)) throw new DemoError('Give the key of an empty Jira project, e.g. KPDEMO');
  if (!SPACE_KEY.test(spaceKey)) throw new DemoError('Give the key of a Confluence space, e.g. KPDEMO');
  return { projectKey, spaceKey };
}

export const freshState = (t: DemoTarget): DemoState => ({ ...t, state: 'queued', issues: {}, comments: {}, pages: {}, runs: [] });

const STATUS_CATEGORY = { todo: undefined, progress: 'indeterminate', done: 'done' } as const;

/** Checked before queueing, so the admin hears "pick an empty project" at once, not minutes later. */
export async function preflight(c: DemoClient, t: DemoTarget) {
  const counts = await c.projectCounts(t.projectKey);
  if (!counts) throw new DemoError(`Couldn’t open project ${t.projectKey}. Check the key, and that the app can see it.`);
  if (counts.total > counts.demo) {
    throw new DemoError(`${t.projectKey} already has ${counts.total - counts.demo} work item${counts.total - counts.demo === 1 ? '' : 's'} of its own. Pick an empty project, so the demo never mixes with real work.`);
  }
  if (!(await c.spaceId(t.spaceKey))) throw new DemoError(`Couldn’t open space ${t.spaceKey}. Create it first, or check the key.`);
}

/**
 * Writes the demo company. `save` is called after every step, so progress survives a timeout and a
 * re-run continues where this one stopped.
 */
export async function loadDemo(c: DemoClient, s: DemoState, save: (s: DemoState) => Promise<void>, now = () => Date.now()): Promise<DemoState> {
  const t0 = now();
  await preflight(c, s);
  s.state = 'loading';
  await save(s);

  const spaceId = (await c.spaceId(s.spaceKey))!;
  const who = makeWho({}); // personas stay names: we never invent account ids
  for (const pg of seedPages(who)) {
    if (s.pages[pg.title]) continue;
    s.pages[pg.title] = (await c.findPage(spaceId, pg.title)) ?? (await c.createPage(spaceId, pg.title, pg.body));
    await save(s);
  }

  const [types, components, existing] = await Promise.all([c.issueTypes(s.projectKey), c.components(s.projectKey), c.demoIssues(s.projectKey)]);
  const have = new Set(components.map((x) => x.toLowerCase()));
  for (const i of seedIssues) {
    let key = s.issues[i.id] ?? existing[i.id];
    if (!key) {
      key = await c.createIssue({
        project: { key: s.projectKey }, summary: i.summary, issuetype: { id: types[i.type] },
        labels: [DEMO_LABEL, `seed-${i.id}`, i.component, ...(i.labels ?? [])],
        ...(have.has(i.component) ? { components: [{ name: components.find((x) => x.toLowerCase() === i.component)! }] } : {}),
        description: doc(p(i.description)),
      });
      s.issues[i.id] = key;
      await save(s);
      const cat = STATUS_CATEGORY[i.status];
      if (cat) await c.transition(key, cat); // a refused transition leaves the issue in To Do, which is fine for a demo
    }
    s.issues[i.id] = key;
    const want = i.comments ?? [];
    for (let n = s.comments[i.id] ?? 0; n < want.length; n++) {
      await c.addComment(key, commentAdf(who, want[n]!.by, want[n]!.text));
      s.comments[i.id] = n + 1;
      await save(s);
    }
  }

  s.state = 'loaded';
  s.finishedAt = new Date(now()).toISOString();
  s.runs = [...s.runs, now() - t0].slice(-10);
  delete s.error;
  await save(s);
  return s;
}

const commentAdf = (who: ReturnType<typeof makeWho>, by: PersonaId, t: string) => doc(p([who(by), text(`: ${t}`)]));

/** Deletes what loadDemo created (issues by recorded key, pages by recorded id). Returns the source keys removed. */
export async function clearDemo(c: DemoClient, s: DemoState, save: (s: DemoState) => Promise<void>): Promise<string[]> {
  s.state = 'clearing';
  await save(s);
  const removed: string[] = [];
  for (const [id, key] of Object.entries(s.issues)) {
    await c.deleteIssue(key);
    removed.push(`jira:${key}`);
    delete s.issues[id];
    delete s.comments[id];
    await save(s);
  }
  for (const [title, id] of Object.entries(s.pages)) {
    await c.deletePage(id);
    removed.push(`confluence:${id}`);
    delete s.pages[title];
    await save(s);
  }
  s.state = 'cleared';
  await save(s);
  return removed;
}

/** For the admin page: what the demo contains, so the button can say it before anyone clicks. */
export const DEMO_SIZE = { pages: seedPages(makeWho({})).length, issues: seedIssues.length, people: Object.keys(PERSONAS).length, components: COMPONENTS.length };
