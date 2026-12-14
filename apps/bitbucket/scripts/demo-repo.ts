// Creates the fictional demo repo "kopano-checkout" in a Bitbucket workspace, with the guardrails file
// on main and two pull requests: one that Never Twice blocks (retry without an idempotency key) and one
// that passes (same retry, one idempotency key). Idempotent: existing repo/branches/PRs are reused.
//
// Usage (from the repo root):
//   npx tsx apps/bitbucket/scripts/demo-repo.ts --rules path/to/guardrails.json
// .env needs BITBUCKET_WORKSPACE, ATLASSIAN_EMAIL and BITBUCKET_API_TOKEN (an Atlassian API token with
// Bitbucket scopes: admin:repository, write:repository, read:pullrequest, write:pullrequest).
import { readFileSync, readdirSync, statSync } from 'fs';
import { join, relative } from 'path';
import { parseRules } from '../../../src/code/rules';

process.loadEnvFile('.env');
const WS = process.env.BITBUCKET_WORKSPACE;
const TOKEN = process.env.BITBUCKET_API_TOKEN;
const EMAIL = process.env.ATLASSIAN_EMAIL;
const SLUG = 'kopano-checkout';
const DEMO = join(__dirname, '..', 'demo');
const rulesArg = process.argv[process.argv.indexOf('--rules') + 1];

if (!WS || !TOKEN || !EMAIL) throw new Error('Set BITBUCKET_WORKSPACE, ATLASSIAN_EMAIL and BITBUCKET_API_TOKEN in .env');
if (!process.argv.includes('--rules') || !rulesArg) throw new Error('Pass --rules <file> (Never Twice HQ → settings → Export guardrails for Bitbucket)');

const rulesText = readFileSync(rulesArg, 'utf8');
const rules = parseRules(JSON.parse(rulesText)); // refuse a file the merge check couldn't read
if (!rules.guardrails.length) throw new Error('The guardrails file has no checkable guardrails');

const auth = 'Basic ' + Buffer.from(`${EMAIL}:${TOKEN}`).toString('base64');
const api = (p: string) => `https://api.bitbucket.org/2.0/repositories/${WS}/${SLUG}${p}`;

async function call(method: string, url: string, body?: unknown, form?: FormData) {
  const res = await fetch(url, {
    method, headers: { Authorization: auth, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: form ?? (body ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  return { status: res.status, ok: res.ok, json: text ? (() => { try { return JSON.parse(text); } catch { return text; } })() : null };
}

const filesIn = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? filesIn(p) : [p];
});

async function commit(branch: string, dir: string, message: string, extra: Record<string, string> = {}, parent?: string) {
  const form = new FormData();
  for (const f of filesIn(dir)) form.append(relative(dir, f).replace(/\\/g, '/'), readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  for (const [k, v] of Object.entries(extra)) form.append(k, v);
  form.append('message', message);
  form.append('branch', branch);
  if (parent) form.append('parents', parent);
  const r = await call('POST', api('/src'), undefined, form);
  if (!r.ok) throw new Error(`commit to ${branch}: HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`);
}

/** Branch head, or null if missing or the token can't read the repo (then we just commit again). */
async function branchHead(name: string): Promise<string | null> {
  const r = await call('GET', api(`/refs/branches/${encodeURIComponent(name)}`));
  return r.ok ? r.json.target.hash : null;
}

async function pullRequest(branch: string, title: string, description: string) {
  const open = await call('GET', api(`/pullrequests?q=${encodeURIComponent(`source.branch.name="${branch}" AND state="OPEN"`)}`));
  const existing = open.ok ? open.json.values?.[0] : undefined;
  if (existing) return existing.links.html.href as string;
  const r = await call('POST', api('/pullrequests'), { title, description, source: { branch: { name: branch } }, destination: { branch: { name: 'main' } } });
  if (!r.ok) throw new Error(`PR ${branch}: HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`);
  return r.json.links.html.href as string;
}

(async () => {
  // Create, and accept "already exists": works without read:repository (write doesn't imply read).
  const created = await call('POST', api(''), { scm: 'git', is_private: true, description: 'Fictional demo repo for Never Twice (Kopano Pay is invented).' });
  if (created.ok) console.log(`created ${WS}/${SLUG}`);
  else if (!/already exists/i.test(JSON.stringify(created.json))) throw new Error(`create repo: HTTP ${created.status} ${JSON.stringify(created.json).slice(0, 200)}`);
  else console.log(`${WS}/${SLUG} exists`);

  // main: the original code plus the guardrails file (the merge check reads it from here)
  await commit('main', join(DEMO, 'main'), 'Kopano checkout and Never Twice guardrails', { '.nevertwice/guardrails.json': rulesText });
  const main = await branchHead('main');
  console.log(main ? `main at ${main.slice(0, 12)}` : 'main updated');

  const cases = [
    { branch: 'feature/PAY-41-retry-on-timeout', dir: 'pr-blocked', title: 'PAY-41: Retry card payments on gateway timeout',
      description: 'Conversion drops when the acquirer times out. Retry the charge up to 3 times.' },
    { branch: 'feature/PAY-41-idempotent-retry', dir: 'pr-passes', title: 'PAY-41: Retry card payments with one idempotency key',
      description: 'Retry on timeout, reusing the same Idempotency-Key on every attempt so the gateway charges once (INC-12 lesson).' },
  ];
  for (const c of cases) {
    // Without `parents`, Bitbucket starts a new branch from the main branch's head.
    if (!(await branchHead(c.branch))) await commit(c.branch, join(DEMO, c.dir), c.title, {}, main ?? undefined);
    console.log(`${c.dir}: ${await pullRequest(c.branch, c.title, c.description)}`);
  }
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
