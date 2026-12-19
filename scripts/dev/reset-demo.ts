// Reset the demo between video takes.
//
//   npx tsx scripts/dev/reset-demo.ts --dry-run --offline   # print the plan, no network at all
//   npx tsx scripts/dev/reset-demo.ts --dry-run             # read the site and Bitbucket, change nothing
//   npx tsx scripts/dev/reset-demo.ts                       # reset Bitbucket PR #1, then tell you to click Reset
//   npx tsx scripts/dev/reset-demo.ts --verify              # after the click: check PAY-41 and KPDEMO are ready
//
// What a take changes, and who puts it back:
//   1. ADR-007 / INC-12 / ADR-009 superseded by an override, PAY-41's alerts resolved, its comment posted,
//      KPDEMO loaded: the app's own storage, so the APP resets it. Never Twice settings → "Reset for
//      another take". That button exists only in development, where NT_DEMO_RESET=on
//      (`bash scripts/dev/forge-env.sh variables set -e development NT_DEMO_RESET on`, then deploy).
//   2. Bitbucket PR #1 approved by an approver: this script removes the approvals, so the merge check
//      blocks it again. Removing someone's approval needs THEIR token, so set BITBUCKET_APPROVER_EMAIL and
//      BITBUCKET_APPROVER_TOKEN for the Head of Payments account (an Atlassian API token with Bitbucket
//      pull request scopes). Your own approval is removed with BITBUCKET_API_TOKEN.
//
// The activity log keeps every take (house rule: append-only); HQ's Activity tab shows the newest first.
import { existsSync } from 'node:fs';

const args = new Set(process.argv.slice(2));
const DRY = args.has('--dry-run');
const OFFLINE = args.has('--offline');
const VERIFY = args.has('--verify');
const PR = Number(process.argv[process.argv.indexOf('--pr') + 1]) || 1;
const SLUG = 'kopano-checkout';
const ISSUE = 'PAY-41';
const DEMO_PROJECT = process.env.NT_DEMO_PROJECT ?? 'KPDEMO';

if (existsSync('.env')) process.loadEnvFile('.env');
const env = (k: string) => process.env[k]?.trim() || undefined;
const say = (s: string) => console.log(s);
const plan = (s: string) => say(`${DRY ? '  would' : '  →'} ${s}`);

const basic = (email: string, token: string) => 'Basic ' + Buffer.from(`${email}:${token}`).toString('base64');

async function call(method: string, url: string, auth: string, body?: unknown) {
  const res = await fetch(url, {
    method, headers: { Authorization: auth, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { ok: res.ok, status: res.status, json };
}

// ---------- 1. the app's part ----------

function appPart() {
  say('\n1. Never Twice (the app resets its own storage)');
  plan('Never Twice settings → Demo company → "Reset for another take" (development only)');
  say('     It removes override decisions of ADR-007, INC-12 and ADR-009 and their generated ADR pages,');
  say(`     makes those guardrails active again, deletes ${ISSUE}'s alerts and Never Twice comments, moves it back`);
  say('     to To Do, re-checks it (fresh open alerts, a fresh comment, Repeat risk = repeat-incident),');
  say(`     and clears the demo company if one is loaded (${DEMO_PROJECT}).`);
}

// ---------- 2. Bitbucket PR #1 ----------

async function bitbucketPart() {
  say(`\n2. Bitbucket: PR #${PR} in ${SLUG} must be open and unapproved, so the merge check blocks it`);
  const ws = env('BITBUCKET_WORKSPACE');
  const email = env('ATLASSIAN_EMAIL');
  const token = env('BITBUCKET_API_TOKEN');
  if (OFFLINE) {
    plan(`read PR #${PR}; if it was merged or declined, stop and say to re-run demo-repo.ts`);
    plan('remove your approval (BITBUCKET_API_TOKEN) and the approver’s (BITBUCKET_APPROVER_TOKEN)');
    return true;
  }
  if (!ws || !email || !token) {
    say('  ✗ Set BITBUCKET_WORKSPACE, ATLASSIAN_EMAIL and BITBUCKET_API_TOKEN in .env');
    return false;
  }
  const url = `https://api.bitbucket.org/2.0/repositories/${ws}/${SLUG}/pullrequests/${PR}`;
  const pr = await call('GET', url, basic(email, token));
  if (!pr.ok) {
    say(`  ✗ Couldn't read PR #${PR}: HTTP ${pr.status}. The token needs read:pullrequest.`);
    return false;
  }
  if (pr.json.state !== 'OPEN') {
    say(`  ✗ PR #${PR} is ${pr.json.state}. A merged or declined PR can't be reopened through the API.`);
    say('    Re-run `npx tsx apps/bitbucket/scripts/demo-repo.ts --rules guardrails.json` for a fresh blocked PR');
    say('    (its number changes: update the video script).');
    return false;
  }
  const approved = (pr.json.participants as any[]).filter((p) => p.approved).map((p) => ({ name: p.user?.display_name as string, id: p.user?.account_id as string }));
  if (!approved.length) {
    say(`  ✓ PR #${PR} is open with no approvals: the merge check blocks it.`);
    return true;
  }
  const me = await call('GET', 'https://api.bitbucket.org/2.0/user', basic(email, token));
  const approverEmail = env('BITBUCKET_APPROVER_EMAIL');
  const approverToken = env('BITBUCKET_APPROVER_TOKEN');
  const approver = approverEmail && approverToken ? await call('GET', 'https://api.bitbucket.org/2.0/user', basic(approverEmail, approverToken)) : null;
  let ok = true;
  for (const a of approved) {
    const auth = me.ok && me.json.account_id === a.id ? basic(email, token)
      : approver?.ok && approver.json.account_id === a.id ? basic(approverEmail!, approverToken!) : null;
    if (!auth) {
      say(`  ✗ ${a.name} approved PR #${PR}. Only they can remove it: set BITBUCKET_APPROVER_EMAIL/TOKEN for them,`);
      say('    or open the PR as them and click Unapprove.');
      ok = false;
      continue;
    }
    plan(`remove ${a.name}'s approval on PR #${PR}`);
    if (DRY) continue;
    const r = await call('DELETE', `${url}/approve`, auth);
    if (r.ok || r.status === 404) say(`  ✓ Removed ${a.name}'s approval.`);
    else { say(`  ✗ Couldn't remove ${a.name}'s approval: HTTP ${r.status}`); ok = false; }
  }
  return ok;
}

// ---------- 3. verify ----------

async function verify() {
  say('\n3. Check the site is ready for a take (read-only)');
  const site = env('ATLASSIAN_SITE')?.replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const email = env('ATLASSIAN_EMAIL');
  const token = env('ATLASSIAN_API_TOKEN');
  if (!site || !email || !token) return say('  ✗ Set ATLASSIAN_SITE, ATLASSIAN_EMAIL and ATLASSIAN_API_TOKEN in .env'), false;
  const auth = basic(email, token);
  const fields = await call('GET', `https://${site}/rest/api/3/field`, auth);
  const risk = (fields.json as any[] | null)?.find((f) => f.name === 'Repeat risk')?.id;
  const issue = await call('GET', `https://${site}/rest/api/3/issue/${ISSUE}?fields=status${risk ? `,${risk}` : ''}`, auth);
  const comments = await call('GET', `https://${site}/rest/api/3/issue/${ISSUE}/comment?maxResults=100`, auth);
  const demo = await call('POST', `https://${site}/rest/api/3/search/jql`, auth, { jql: `project = ${DEMO_PROJECT}`, maxResults: 1, fields: ['summary'] });
  const checks: [string, boolean][] = [
    [`${ISSUE} is in a To Do status`, issue.json?.fields?.status?.statusCategory?.key === 'new'],
    [`${ISSUE} Repeat risk = repeat-incident`, !!risk && issue.json?.fields?.[risk] === 'repeat-incident'],
    [`${ISSUE} has exactly one Never Twice comment`, ((comments.json?.comments as any[]) ?? []).filter((c) => JSON.stringify(c.body).includes('Posted by Never Twice')).length === 1],
    [`${DEMO_PROJECT} has no work items`, demo.ok ? !(demo.json?.issues?.length) : true],
  ];
  for (const [what, pass] of checks) say(`  ${pass ? '✓' : '✗'} ${what}`);
  say('  (Open PAY-41 to see the panel: INC-12 first, then ADR-007, both open.)');
  return checks.every(([, pass]) => pass);
}

(async () => {
  say(`Never Twice demo reset${DRY ? ' (dry run: nothing changes)' : ''}${OFFLINE ? ' (offline)' : ''}`);
  if (VERIFY) {
    if (OFFLINE) return say('--verify reads the site; drop --offline.');
    process.exitCode = (await verify()) ? 0 : 1;
    return;
  }
  appPart();
  const bb = await bitbucketPart();
  say(`\n${bb ? 'Bitbucket is ready.' : 'Bitbucket needs a hand (above).'} Now click "Reset for another take", wait for "Ready for another take",`);
  say('then run with --verify.');
  process.exitCode = bb ? 0 : 1;
})();
