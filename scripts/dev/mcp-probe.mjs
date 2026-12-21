#!/usr/bin/env node
// Talks to the Never Twice MCP server with the official MCP SDK: initialize, tools/list and one
// tools/call (search-decisions), with timings. We need it because Claude Code's built-in client and
// mcp-remote 0.19.0 both get `400 -32020 "Protocol or method header mismatch"` from the endpoint
// (21 Dec 2026), while the SDK works.
//
// Auth: reuses the OAuth token mcp-remote caches after you sign in once
// (`npx -y mcp-remote@0.19.0 <url> 3334`). The token is read at runtime and never printed or written.
//
// Usage: node scripts/dev/mcp-probe.mjs [--query "payment retry"] [--token-file <path>] [--write]
//   --write  replaces the probe section of docs/MCP.md (between the probe markers) with this run.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const ROOT = resolve(import.meta.dirname, '..', '..');
const URL_ = 'https://mcp.atlassian.com/forge/49ec543c-db12-4350-9342-3e4c98f3365a';
const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
};
const QUERY = arg('query', 'payment retry');
const WRITE = process.argv.includes('--write');

// mcp-remote stores tokens as ~/.mcp-auth/mcp-remote-<version>/<hash>_tokens.json. Take the newest.
function findTokenFile() {
  const explicit = arg('token-file');
  if (explicit) return explicit;
  const base = join(homedir(), '.mcp-auth');
  if (!existsSync(base)) return undefined;
  const files = readdirSync(base)
    .filter((d) => d.startsWith('mcp-remote'))
    .flatMap((d) => readdirSync(join(base, d)).filter((f) => f.endsWith('_tokens.json')).map((f) => join(base, d, f)));
  return files.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
}

const tokenFile = findTokenFile();
if (!tokenFile) {
  console.error('No mcp-remote token found. Sign in once: npx -y mcp-remote@0.19.0 ' + URL_ + ' 3334');
  process.exit(2);
}
const cached = JSON.parse(readFileSync(tokenFile, 'utf8'));
const issued = statSync(tokenFile).mtimeMs;
if (cached.expires_in && Date.now() > issued + cached.expires_in * 1000) {
  console.error('The cached token has expired. Sign in again with mcp-remote.');
  process.exit(2);
}

const transport = new StreamableHTTPClientTransport(new URL(URL_), {
  requestInit: { headers: { Authorization: `Bearer ${cached.access_token}` } },
});
const client = new Client({ name: 'never-twice-probe', version: '1.0.0' });
const time = async (fn) => {
  const s = Date.now();
  const value = await fn();
  return { value, ms: Date.now() - s };
};
const sec = (ms) => `${(ms / 1000).toFixed(1)} s`;

let report;
try {
  const init = await time(() => client.connect(transport));
  const list = await time(() => client.listTools());
  const tools = list.value.tools.map((t) => t.name);
  const search = tools.find((n) => n.startsWith('search-decisions'));
  if (!search) throw new Error('search-decisions is not among the tools');
  const call = await time(() => client.callTool({ name: search, arguments: { query: QUERY } }));
  const text = call.value.content?.find((c) => c.type === 'text')?.text ?? '';
  let parsed;
  try { parsed = JSON.parse(text); } catch { parsed = undefined; }
  report = {
    server: client.getServerVersion(),
    protocol: transport.protocolVersion,
    initMs: init.ms, listMs: list.ms, callMs: call.ms,
    tools, search, isError: !!call.value.isError, text, parsed,
  };
} catch (e) {
  // Messages from the SDK carry the HTTP status and JSON-RPC error, never the request headers.
  console.error(`MCP probe failed: ${e?.message ?? e}`);
  process.exit(1);
} finally {
  await client.close().catch(() => {});
}

const env = report.tools.every((n) => n.endsWith('_development')) ? 'development' : 'production or mixed';
console.log(`server ${report.server?.name} ${report.server?.version}, protocol ${report.protocol}, ${env} tools`);
console.log(`initialize ${sec(report.initMs)} · tools/list ${sec(report.listMs)} · tools/call ${report.search} ${sec(report.callMs)}`);
console.log(`tools (${report.tools.length}): ${report.tools.join(', ')}`);
console.log(`isError: ${report.isError}; ${report.parsed ? `found ${report.parsed.found}` : report.text.slice(0, 300)}`);
for (const r of report.parsed?.results ?? []) console.log(`  ${r.ref ?? '-'} · ${r.kind} · ${r.status} · ${r.title} (${r.relevance})`);

if (WRITE) {
  const date = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const rows = (report.parsed?.results ?? []).map(
    (r) => `| ${r.ref ?? '–'} | ${r.kind} | ${r.status} | ${r.title} | ${[(r.decidedBy ?? []).join(', '), r.decided].filter(Boolean).join(', ') || '–'} | ${r.relevance} |`,
  );
  const section = [
    `Run on **${date}** with \`node scripts/dev/mcp-probe.mjs --write\` (official MCP SDK, Streamable HTTP), against the **${env}** install on the one-atlas-dyqq site. Server \`${report.server?.name} ${report.server?.version}\`, negotiated protocol \`${report.protocol}\`.`,
    '',
    '| Step | Time |',
    '| --- | --- |',
    `| \`initialize\` | ${sec(report.initMs)} |`,
    `| \`tools/list\` | ${sec(report.listMs)} (${report.tools.length} tools) |`,
    `| \`tools/call ${report.search}\` "${QUERY}" | ${sec(report.callMs)}, ${report.isError ? 'error' : 'no error'}, ${report.parsed?.found ?? '?'} results |`,
    '',
    `Tools listed: ${report.tools.map((n) => `\`${n}\``).join(', ')}. The \`_development\` suffix marks the development environment's tools.`,
    '',
    `\`${report.search}\` "${QUERY}" returned:`,
    '',
    '| Ref | Kind | Status | Title | Decided | Relevance |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
  const docPath = join(ROOT, 'docs/MCP.md');
  const doc = readFileSync(docPath, 'utf8');
  if (!/<!-- probe:start -->[\s\S]*<!-- probe:end -->/.test(doc)) {
    console.error('docs/MCP.md has no probe markers: nothing written.');
    process.exit(1);
  }
  writeFileSync(docPath, doc.replace(/<!-- probe:start -->[\s\S]*<!-- probe:end -->/, `<!-- probe:start -->\n${section}\n<!-- probe:end -->`));
  console.error('Wrote the probe result to docs/MCP.md.');
}
