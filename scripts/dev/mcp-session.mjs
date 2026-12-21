#!/usr/bin/env node
// Records a REAL Claude Code session against the Never Twice MCP server and writes the transcript
// and timings into docs/MCP.md (between the session markers). Nothing is simulated: if the
// never-twice server isn't connected, it stops before recording anything.
//
// Prerequisites (docs/MCP.md, steps 1-3): the tools are turned on for the site in Atlassian
// Administration, `claude mcp add --scope user ...` was run, and you signed in once with /mcp.
//
// Usage: node scripts/dev/mcp-session.mjs [--prompt "..."] [--server never-twice]
import { spawn, execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..', '..');
const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
};
const SERVER = arg('server', 'never-twice');
const PROMPT = arg('prompt', 'Add retry logic to the charge call in src/payments/charge.ts, so a gateway timeout is retried up to 3 times.');

// The repo a payments developer would have: the demo checkout code plus the team's CLAUDE.md.
const work = mkdtempSync(join(tmpdir(), 'never-twice-mcp-'));
cpSync(join(ROOT, 'apps/bitbucket/demo/main'), work, { recursive: true });
writeFileSync(join(work, 'CLAUDE.md'), `# kopano-checkout

Payments code. Our incidents and guardrails live in Never Twice (the \`${SERVER}\` MCP server).

- Before changing anything under src/payments, describe the planned change to check-precedent (as text) and follow what it says.
- Before you finish, run check-diff on your \`git diff\` and fix any finding.
`);
const git = (...a) => execFileSync('git', a, { cwd: work, stdio: 'pipe' }).toString();
git('init', '-q');
git('-c', 'user.name=demo', '-c', 'user.email=demo@example.invalid', 'add', '-A');
git('-c', 'user.name=demo', '-c', 'user.email=demo@example.invalid', 'commit', '-qm', 'Kopano checkout');

const tools = ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'Bash(git diff:*)', `mcp__${SERVER}`].join(',');
const t0 = Date.now();
const events = [];
console.error(`Workspace: ${work}\nRunning Claude Code (this takes a minute or two)...`);

const child = spawn('claude', ['-p', '--output-format', 'stream-json', '--verbose', '--allowedTools', `"${tools}"`], { cwd: work, shell: true });
child.stdin.end(PROMPT);
let buf = '';
child.stdout.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    try {
      const ev = JSON.parse(line);
      events.push({ t: Date.now() - t0, ev });
      if (ev.type === 'system' && ev.subtype === 'init') {
        const s = (ev.mcp_servers ?? []).find((x) => x.name === SERVER);
        if (s?.status !== 'connected') {
          console.error(`The ${SERVER} MCP server is ${s?.status ?? 'not configured'}: nothing recorded. Run /mcp in Claude Code and sign in first (docs/MCP.md step 3).`);
          child.kill();
          process.exit(2);
        }
      }
    } catch { /* not JSON: ignore */ }
  }
});
child.stderr.on('data', (d) => process.stderr.write(d));

child.on('close', (code) => {
  const result = events.find((e) => e.ev.type === 'result')?.ev;
  if (!result) {
    console.error(`Claude Code exited (${code}) without a result: nothing written.`);
    process.exit(1);
  }
  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
  mkdirSync(join(ROOT, 'docs/mcp-session'), { recursive: true });
  const rawName = `docs/mcp-session/${stamp.replace(/[: ]/g, '-')}.jsonl`;
  writeFileSync(join(ROOT, rawName), events.map((e) => JSON.stringify(e)).join('\n') + '\n');

  // ---------- render ----------
  const sec = (ms) => `${(ms / 1000).toFixed(1)} s`;
  const clip = (s, n) => (s.length > n ? `${s.slice(0, n)}…` : s);
  const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => x.text ?? '').join('') : JSON.stringify(c));
  const started = new Map();
  const lines = [];
  const timings = [];
  for (const { t, ev } of events) {
    for (const c of ev.message?.content ?? []) {
      if (ev.type === 'assistant' && c.type === 'text' && c.text.trim()) lines.push(`**Claude** _(${sec(t)})_\n\n${c.text.trim().split('\n').map((l) => `> ${l}`).join('\n')}\n`);
      if (ev.type === 'assistant' && c.type === 'tool_use') {
        started.set(c.id, { t, name: c.name });
        const input = c.name.startsWith(`mcp__${SERVER}__`) ? JSON.stringify(c.input, null, 2) : JSON.stringify(c.input);
        lines.push(`**→ ${c.name}** _(${sec(t)})_\n\n\`\`\`json\n${clip(input, 1500)}\n\`\`\`\n`);
      }
      if (ev.type === 'user' && c.type === 'tool_result') {
        const s = started.get(c.tool_use_id);
        const took = s ? t - s.t : 0;
        if (s) timings.push({ name: s.name, ms: took });
        lines.push(`**← ${s?.name ?? 'result'}** _(${sec(took)})_\n\n\`\`\`\n${clip(textOf(c.content), s?.name.startsWith(`mcp__${SERVER}__`) ? 2500 : 400)}\n\`\`\`\n`);
      }
    }
  }
  const diff = git('diff');
  const keyed = /idempotency[-_ ]?key/i.test(diff);
  const ntCalls = timings.filter((x) => x.name.startsWith(`mcp__${SERVER}__`));
  const section = [
    `Recorded ${stamp} UTC with \`node scripts/dev/mcp-session.mjs\` (Claude Code ${execFileSync('claude', ['--version'], { shell: true }).toString().trim()}). Raw events: [${rawName}](${rawName.replace('docs/', '')}).`,
    '',
    `**Prompt:** ${PROMPT}`,
    '',
    '| | |',
    '| --- | --- |',
    `| Total time | ${sec(result.duration_ms ?? events.at(-1).t)} |`,
    `| Turns | ${result.num_turns ?? '?'} |`,
    `| Never Twice calls | ${ntCalls.length ? ntCalls.map((x) => `\`${x.name.replace(`mcp__${SERVER}__`, '')}\` ${sec(x.ms)}`).join(', ') : 'none'} |`,
    `| Idempotency key in the final diff | ${keyed ? 'yes' : 'no'} |`,
    '',
    '<details><summary>Full transcript</summary>',
    '',
    ...lines,
    '</details>',
    '',
    '**Final diff**',
    '',
    '```diff',
    diff.trim() || '(no changes)',
    '```',
  ].join('\n');
  const docPath = join(ROOT, 'docs/MCP.md');
  const doc = readFileSync(docPath, 'utf8');
  if (!/<!-- session:start -->[\s\S]*<!-- session:end -->/.test(doc)) {
    console.error(`docs/MCP.md has no session markers: the transcript is only in ${rawName}.`);
    process.exit(1);
  }
  const out = doc.replace(/<!-- session:start -->[\s\S]*<!-- session:end -->/, `<!-- session:start -->\n${section}\n<!-- session:end -->`);
  writeFileSync(docPath, out);
  console.error(`\nWrote the session to docs/MCP.md and ${rawName}.`);
  console.error(`Never Twice calls: ${ntCalls.length}; idempotency key in diff: ${keyed ? 'yes' : 'no'}; total ${sec(result.duration_ms ?? 0)}.`);
});
