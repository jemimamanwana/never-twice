// Seeds the Kopano Pay demo story into a Jira + Confluence dev site.
//   npm run seed                      create/update everything
//   npm run seed -- --dry-run         read-only: show what would change
//   npm run seed -- --with-demo-issues   also create the §7 demo trigger issues (rehearsal only)
// Idempotent: pages are matched by title and updated only when their content hash changes;
// issues are matched by a `seed-<id>` label; comment progress is kept in an issue property.
import { existsSync } from 'node:fs';
import { doc, hashOf, p, text, type Block } from './adf.js';
import { COMPONENTS, PROJECT, demoIssues, issues, type SeedIssue } from './issues.js';
import { PERSONAS, makeWho, parsePersonaAccounts, type PersonaId } from './personas.js';
import { SPACE, pages } from './pages.js';

const SEED_LABEL = 'precedent-seed';
const PROP_KEY = 'precedent-seed';
const args = new Set(process.argv.slice(2));
const DRY = args.has('--dry-run');
const WITH_DEMO = args.has('--with-demo-issues');

if (existsSync('.env')) process.loadEnvFile('.env');
const env = (k: string) => {
  const v = process.env[k]?.trim();
  if (!v) {
    console.error(`Missing ${k}. Copy .env.example to .env and fill it in.`);
    process.exit(1);
  }
  return v;
};
const SITE = env('ATLASSIAN_SITE').replace(/^https?:\/\//, '').replace(/\/+$/, '');
const AUTH = 'Basic ' + Buffer.from(`${env('ATLASSIAN_EMAIL')}:${env('ATLASSIAN_API_TOKEN')}`).toString('base64');
const accounts = parsePersonaAccounts(process.env.SEED_PERSONA_ACCOUNTS);
const who = makeWho(accounts);

const stats = { created: 0, updated: 0, unchanged: 0, skipped: 0 };
const log = (msg: string) => console.log(`${DRY ? '[dry] ' : ''}${msg}`);

class HttpError extends Error {
  constructor(public status: number, public method: string, public path: string, public body: string) {
    super(`${method} ${path} -> ${status}: ${body.slice(0, 500)}`);
  }
}

async function api<T = any>(method: string, path: string, body?: unknown, attempt = 0): Promise<T> {
  const res = await fetch(`https://${SITE}${path}`, {
    method,
    headers: { Authorization: AUTH, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  // Atlassian rate-limits bursts; honour Retry-After instead of failing the whole seed.
  if (res.status === 429 && attempt < 5) {
    const wait = Number(res.headers.get('retry-after') ?? 2 ** attempt) * 1000;
    await new Promise((r) => setTimeout(r, wait));
    return api(method, path, body, attempt + 1);
  }
  const raw = await res.text();
  if (!res.ok) throw new HttpError(res.status, method, path, raw);
  return (raw ? JSON.parse(raw) : undefined) as T;
}

/** Writes go through here so --dry-run never mutates the site. */
async function write<T = any>(method: string, path: string, body?: unknown): Promise<T | undefined> {
  if (DRY) return undefined;
  return api<T>(method, path, body);
}

const q = (o: Record<string, string | number | undefined>) =>
  '?' + Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&');

// ---------------------------------------------------------------- Confluence

async function ensureSpace(): Promise<string | undefined> {
  const found = await api('GET', `/wiki/api/v2/spaces${q({ keys: SPACE.key, 'description-format': 'plain' })}`);
  const existing = found.results?.[0];
  if (existing) {
    // Older seeds named the space without the "fictional demo" label; bring it up to date.
    if (existing.name !== SPACE.name || existing.description?.plain?.value !== SPACE.description) {
      log(`update space ${SPACE.key} name and description`);
      stats.updated++;
      // v2 has no space update; v1 does.
      await write('PUT', `/wiki/rest/api/space/${SPACE.key}`, { name: SPACE.name, description: { plain: { value: SPACE.description, representation: 'plain' } } });
    } else stats.unchanged++;
    return existing.id;
  }
  log(`create space ${SPACE.key}`);
  stats.created++;
  if (DRY) return undefined;
  const description = { value: SPACE.description, representation: 'plain' };
  try {
    return (await api('POST', '/wiki/api/v2/spaces', { key: SPACE.key, name: SPACE.name, description })).id;
  } catch (e) {
    // v2 space creation is only available on RBAC tenants; v1 works everywhere else.
    if (!(e instanceof HttpError) || ![400, 403, 404, 501].includes(e.status)) throw e;
    await api('POST', '/wiki/rest/api/space', { key: SPACE.key, name: SPACE.name, description: { plain: description } });
    return (await api('GET', `/wiki/api/v2/spaces${q({ keys: SPACE.key })}`)).results[0].id;
  }
}

async function upsertPage(spaceId: string | undefined, title: string, adf: Block) {
  const hash = hashOf({ title, adf });
  const body = { representation: 'atlas_doc_format', value: JSON.stringify(adf) };
  const existing = spaceId
    ? (await api('GET', `/wiki/api/v2/pages${q({ 'space-id': spaceId, title, status: 'current' })}`)).results?.[0]
    : undefined;

  if (!existing) {
    log(`create page "${title}"`);
    stats.created++;
    const created = await write('POST', '/wiki/api/v2/pages', { spaceId, status: 'current', title, body });
    if (created) await write('POST', `/wiki/api/v2/pages/${created.id}/properties`, { key: PROP_KEY, value: { hash } });
    return;
  }

  const prop = (await api('GET', `/wiki/api/v2/pages/${existing.id}/properties${q({ key: PROP_KEY })}`)).results?.[0];
  if (prop?.value?.hash === hash) {
    stats.unchanged++;
    return;
  }
  log(`update page "${title}"`);
  stats.updated++;
  const current = await api('GET', `/wiki/api/v2/pages/${existing.id}`);
  await write('PUT', `/wiki/api/v2/pages/${existing.id}`, {
    id: existing.id, status: 'current', title, body,
    version: { number: current.version.number + 1, message: 'Seed update' },
  });
  if (prop) await write('PUT', `/wiki/api/v2/pages/${existing.id}/properties/${prop.id}`, { key: PROP_KEY, value: { hash }, version: { number: prop.version.number + 1 } });
  else await write('POST', `/wiki/api/v2/pages/${existing.id}/properties`, { key: PROP_KEY, value: { hash } });
}

// ---------------------------------------------------------------- Jira

async function ensureProject(): Promise<boolean> {
  try {
    const existing = await api('GET', `/rest/api/3/project/${PROJECT.key}`);
    if (existing.name !== PROJECT.name || (existing.description ?? '') !== PROJECT.description) {
      log(`update project ${PROJECT.key} name and description`);
      stats.updated++;
      await write('PUT', `/rest/api/3/project/${PROJECT.key}`, { name: PROJECT.name, description: PROJECT.description });
    }
    return true;
  } catch (e) {
    if (!(e instanceof HttpError) || e.status !== 404) throw e;
  }
  log(`create project ${PROJECT.key} (company-managed Kanban, so components are available)`);
  stats.created++;
  if (DRY) return false;
  const me = await api('GET', '/rest/api/3/myself');
  await api('POST', '/rest/api/3/project', {
    key: PROJECT.key, name: PROJECT.name, description: PROJECT.description, projectTypeKey: 'software',
    projectTemplateKey: 'com.pyxis.greenhopper.jira:gh-simplified-kanban-classic',
    leadAccountId: me.accountId, assigneeType: 'UNASSIGNED',
  });
  return true;
}

async function ensureComponents() {
  const have = new Set((await api<any[]>('GET', `/rest/api/3/project/${PROJECT.key}/components`)).map((c) => c.name));
  for (const name of COMPONENTS) {
    if (have.has(name)) continue;
    log(`create component ${name}`);
    stats.created++;
    await write('POST', '/rest/api/3/component', { name, project: PROJECT.key });
  }
}

async function issueTypeIds(): Promise<Record<string, string>> {
  const meta = await api('GET', `/rest/api/3/issue/createmeta/${PROJECT.key}/issuetypes${q({ maxResults: 50 })}`);
  const types: any[] = (meta.issueTypes ?? []).filter((t: any) => !t.subtask);
  const byName = Object.fromEntries(types.map((t) => [t.name.toLowerCase(), t.id]));
  const fallback = byName.task ?? types[0]?.id;
  if (!fallback) throw new Error(`No usable issue types in ${PROJECT.key}`);
  return { Task: byName.task ?? fallback, Bug: byName.bug ?? fallback, Story: byName.story ?? fallback };
}

async function existingSeedIssues(): Promise<Map<string, { key: string; statusCategory: string }>> {
  const out = new Map<string, { key: string; statusCategory: string }>();
  let nextPageToken: string | undefined;
  do {
    const page = await api('GET', `/rest/api/3/search/jql${q({
      jql: `project = ${PROJECT.key} AND labels = ${SEED_LABEL}`, fields: 'labels,status', maxResults: 100, nextPageToken,
    })}`);
    for (const i of page.issues ?? []) {
      const seedId = (i.fields.labels as string[]).find((l) => l.startsWith('seed-'))?.slice(5);
      if (seedId) out.set(seedId, { key: i.key, statusCategory: i.fields.status.statusCategory.key });
    }
    nextPageToken = page.nextPageToken;
  } while (nextPageToken);
  return out;
}

const commentAdf = (by: PersonaId, t: string) => doc(p([who(by), text(`: ${t}`)]));

async function createIssue(s: SeedIssue, types: Record<string, string>): Promise<string | undefined> {
  const fields: Record<string, unknown> = {
    project: { key: PROJECT.key }, summary: s.summary, issuetype: { id: types[s.type] },
    components: [{ name: s.component }], labels: [SEED_LABEL, `seed-${s.id}`, ...(s.labels ?? [])],
    description: doc(p(s.description)),
  };
  if (s.assignee && accounts[s.assignee]) fields.assignee = { accountId: accounts[s.assignee] };
  try {
    return (await write('POST', '/rest/api/3/issue', { fields }))?.key;
  } catch (e) {
    // A mapped persona may not be assignable in PAY yet; keep the issue, drop the assignee.
    if (!(e instanceof HttpError) || e.status !== 400 || !fields.assignee) throw e;
    console.warn(`  ! ${s.id}: assignee rejected, creating unassigned (${e.body.slice(0, 120)})`);
    delete fields.assignee;
    return (await write('POST', '/rest/api/3/issue', { fields }))?.key;
  }
}

async function seedComments(key: string, s: SeedIssue) {
  const want = s.comments ?? [];
  if (!want.length) return;
  let done = 0;
  try {
    done = (await api('GET', `/rest/api/3/issue/${key}/properties/${PROP_KEY}`)).value?.commentsDone ?? 0;
  } catch (e) {
    if (!(e instanceof HttpError) || e.status !== 404) throw e;
  }
  for (let n = done; n < want.length; n++) {
    log(`  comment ${key} #${n + 1}`);
    await write('POST', `/rest/api/3/issue/${key}/comment`, { body: commentAdf(want[n].by, want[n].text) });
    // Record progress after each comment so a crash mid-way never duplicates comments.
    await write('PUT', `/rest/api/3/issue/${key}/properties/${PROP_KEY}`, { commentsDone: n + 1 });
  }
}

async function seedStatus(key: string, s: SeedIssue, current: string) {
  const target = { todo: 'new', progress: 'indeterminate', done: 'done' }[s.status];
  if (target === 'new' || current === target) return;
  const { transitions } = await api('GET', `/rest/api/3/issue/${key}/transitions`);
  const t = (transitions as any[]).find((x) => x.to?.statusCategory?.key === target);
  if (!t) return console.warn(`  ! ${key}: no transition to a "${target}" status`);
  log(`  transition ${key} -> ${t.to.name}`);
  await write('POST', `/rest/api/3/issue/${key}/transitions`, { transition: { id: t.id } });
}

async function seedIssues(list: SeedIssue[]) {
  const types = await issueTypeIds();
  const existing = await existingSeedIssues();
  for (const s of list) {
    let key = existing.get(s.id)?.key;
    let status = existing.get(s.id)?.statusCategory ?? 'new';
    if (key) stats.unchanged++;
    else {
      log(`create issue ${s.id}: ${s.summary}`);
      stats.created++;
      key = await createIssue(s, types);
      if (!key) continue; // dry run
    }
    await seedComments(key, s);
    await seedStatus(key, s, status);
  }
}

// ---------------------------------------------------------------- main

async function main() {
  console.log(`Seeding Kopano Pay into ${SITE}${DRY ? ' (dry run, no writes)' : ''}`);
  const mapped = Object.keys(accounts);
  console.log(mapped.length
    ? `Personas mapped to real accounts: ${mapped.join(', ')}`
    : `No SEED_PERSONA_ACCOUNTS: ${Object.values(PERSONAS).map((x) => x.name).join(', ')} appear as names only.`);

  const spaceId = await ensureSpace();
  for (const pg of pages(who)) await upsertPage(spaceId, pg.title, pg.body);

  if (await ensureProject()) {
    await ensureComponents();
    await seedIssues(WITH_DEMO ? [...issues, ...demoIssues] : issues);
  }

  console.log(`\nDone. created ${stats.created}, updated ${stats.updated}, unchanged ${stats.unchanged}.`);
  console.log(`Confluence: https://${SITE}/wiki/spaces/${SPACE.key}`);
  console.log(`Jira:       https://${SITE}/jira/software/c/projects/${PROJECT.key}/issues`);
}

main().catch((e) => {
  console.error(`\nSeed failed: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
