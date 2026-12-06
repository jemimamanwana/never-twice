// Usage: node scripts/dev/forge-mcp.cjs <tool> '{"query":"..."}'
// Calls the Forge MCP server (https://mcp.atlassian.com/v1/forge/mcp) over plain HTTP, for when it is
// not connected as an MCP server in Claude Code. Strips chunk framing manually because the curl
// shipped with Git for Windows rejects this server's chunked encoding.
// Forge MCP caller: curl --raw + lenient dechunk (local curl rejects the server's chunk framing).
const { execFileSync } = require('child_process');
const [,, name, argsJson] = process.argv;
const body = JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name, arguments: { appId: 'none', ...JSON.parse(argsJson || '{}') } } });
let raw;
try { raw = execFileSync('curl', ['-sS', '--raw', '-X', 'POST', 'https://mcp.atlassian.com/v1/forge/mcp', '-H', 'Content-Type: application/json', '-H', 'Accept: application/json, text/event-stream', '-d', body], { maxBuffer: 1 << 26 }).toString('utf8'); }
catch (e) { raw = e.stdout.toString('utf8'); }
const clean = ('\r\n' + raw).replace(/\r\n[0-9a-fA-F]+\r\n/g, '');
const line = clean.split('\n').find(l => l.startsWith('data: '));
const j = JSON.parse(line.slice(6));
if (j.error) { console.log(JSON.stringify(j.error)); process.exit(1); }
let text = j.result.content.map(c => c.text).join('\n');
try { const r = JSON.parse(text); if (r.results) text = r.results.map(x => `--- [${x.kind}] ${x.metadata?.source || x.route || ''} ${x.method || ''}\n${x.pageContent}`).join('\n'); } catch {}
console.log(text);
