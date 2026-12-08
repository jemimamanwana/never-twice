// npm run timings — real timings from the dev site, for the README "Run live" table.
//
// Reads `forge logs` (every handler logs `ms=<duration>`) and, for issue-created events, the issue's
// own `created` timestamp from the Jira REST API, so "create → alert" is measured end to end:
// from Jira saving the issue to Precedent having stored its alerts. Read-only unless --create.
//
//   npm run timings                 # last 7 days of logs
//   npm run timings -- --since 1d
//   npm run timings -- --create     # also files the retry demo issue in PAY and waits for its alert
//
// Rovo and MCP round trips (what the person waits for, model time included) can't be seen from the
// app's logs; the action rows here are Precedent's own share. Time the full answer by hand.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');
const need = (k: string) => {
  const v = process.env[k]?.trim();
  if (!v) throw new Error(`Missing ${k} in .env`);
  return v;
};
const SITE = need('ATLASSIAN_SITE').replace(/^https?:\/\//, '').replace(/\/+$/, '');
const AUTH = 'Basic ' + Buffer.from(`${need('ATLASSIAN_EMAIL')}:${need('ATLASSIAN_API_TOKEN')}`).toString('base64');

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? (process.argv[i + 1] ?? '') : undefined;
};

async function jira(path: string, body?: unknown) {
  const res = await fetch(`https://${SITE}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: AUTH, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${res.status} on ${path.split('?')[0]}`);
  return res.json() as Promise<any>;
}

type Line = { at: number; text: string };

function logs(since: string): Line[] {
  const out = execFileSync('bash', ['scripts/dev/forge-env.sh', 'logs', '-e', 'development', '--since', since, '-n', '1000'], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 32 << 20,
  });
  return out.split('\n').flatMap((l) => {
    const m = l.match(/^INFO\s+(\S+)\s+\S+\s+(.*)$/);
    return m ? [{ at: Date.parse(m[1]!), text: m[2]! }] : [];
  });
}

const msOf = (t: string) => Number(t.match(/\bms=(\d+)/)?.[1] ?? NaN);

function stats(xs: number[]) {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return null;
  const q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))]!;
  return { n: s.length, median: q(0.5), max: s[s.length - 1]!, min: s[0]! };
}

const fmt = (ms: number) => (ms >= 10_000 ? `${(ms / 1000).toFixed(0)} s` : ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`);
const row = (what: string, xs: number[], note = '') => {
  const s = stats(xs);
  return `| ${what} | ${s ? `${fmt(s.median)} (n=${s.n}, ${fmt(s.min)}–${fmt(s.max)})` : 'not measured yet'} | ${note} |`;
};

async function createDemoIssue(): Promise<string> {
  const r = await jira('/rest/api/3/issue', {
    fields: {
      project: { key: 'PAY' },
      issuetype: { name: 'Task' },
      summary: 'Add automatic retry for failed card payments on timeout',
      description: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Timing run for the README: retry card payments automatically when the acquirer times out.' }] }] },
    },
  });
  return r.key;
}

async function waitForAlert(key: string, timeoutMs = 4 * 60_000): Promise<void> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (logs('10m').some((l) => l.text.includes(`avi:jira:created:issue ${key} `))) return;
    await new Promise((r) => setTimeout(r, 15_000));
  }
  throw new Error(`No Precedent log for ${key} after ${timeoutMs / 1000} s`);
}

async function main() {
  if (process.argv.includes('--create')) {
    const key = await createDemoIssue();
    console.error(`Created ${key}; waiting for Precedent (trigger delivery can take a few minutes)…`);
    await waitForAlert(key);
  }
  const lines = logs(arg('--since') ?? '7d');

  // create → alert: Jira's `created` timestamp to the log line written after the alerts are stored.
  const created = lines.filter((l) => /^jira avi:jira:created:issue [A-Z]+-\d+ /.test(l.text));
  const endToEnd: number[] = [];
  const handler: number[] = [];
  for (const l of created) {
    const key = l.text.split(' ')[2]!;
    try {
      const issue = await jira(`/rest/api/3/issue/${key}?fields=created`);
      endToEnd.push(l.at - Date.parse(issue.fields.created));
    } catch {
      /* deleted or not visible: skip */
    }
    handler.push(msOf(l.text));
  }
  const updated = lines.filter((l) => l.text.startsWith('jira avi:jira:updated:issue')).map((l) => msOf(l.text));
  const by = (re: RegExp) => lines.filter((l) => re.test(l.text)).map((l) => msOf(l.text));

  const actions = ['search-decisions', 'check-precedent', 'record-decision', 'explain-why', 'who-knows'];
  console.log('| Step | Median (n, range) | Notes |');
  console.log('|---|---|---|');
  console.log(row('Issue created → alert stored', endToEnd, 'Jira `created` to Precedent\'s log line; includes trigger delivery'));
  console.log(row('  of which Precedent\'s handler', handler, 'ingest + check + store'));
  console.log(row('Issue edited → alerts re-checked', updated, 'handler time'));
  console.log(row('Override with new decision', by(/^override /), 'resolver: new decision, supersede, re-check, reload panel'));
  console.log(row('Rescan (whole site)', by(/^rescan done .*ms=/), 'seed data: 13 pages, ~40 issues'));
  for (const a of actions) console.log(row(`Action \`${a}\``, by(new RegExp(`^action ${a} `)), 'Precedent\'s share of the Rovo / MCP answer'));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
