// Registers Precedent's persisted Cypher queries with the Teamwork Graph and writes the returned
// queryKeys to src/twg/queryKeys.json. Safe to re-run: identical text returns the original key.
// Needs ATLASSIAN_SITE / ATLASSIAN_EMAIL / ATLASSIAN_API_TOKEN in .env, for an app contributor.
// New keys take about a minute to propagate (QUERY_NOT_FOUND until then).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { QUERIES, type QueryName } from '../src/twg/queries';
import { QUERY_KEYS } from '../src/twg/queryKeys';

if (existsSync('.env')) process.loadEnvFile('.env');
const env = (k: string) => {
  const v = process.env[k]?.trim();
  if (!v) throw new Error(`Missing ${k} in .env`);
  return v;
};

const appId = /^\s*id:\s*(ari:cloud:ecosystem::app\/[0-9a-f-]+)/m.exec(readFileSync('manifest.yml', 'utf8'))?.[1];
if (!appId) throw new Error('No app id in manifest.yml');
const site = env('ATLASSIAN_SITE').replace(/^https?:\/\//, '').replace(/\/$/, '');
const auth = 'Basic ' + Buffer.from(`${env('ATLASSIAN_EMAIL')}:${env('ATLASSIAN_API_TOKEN')}`).toString('base64');

const keysFile = (keys: Partial<Record<QueryName, string>>) =>
  readFileSync('src/twg/queryKeys.ts', 'utf8').replace(/export const QUERY_KEYS[\s\S]*$/, `export const QUERY_KEYS: Partial<Record<QueryName, string>> = ${JSON.stringify(keys, null, 2)};\n`);

/**
 * Keys registered by hand in TWG Labs (the endpoint refuses API tokens): `--set name=key ...` writes
 * them without calling anything. `--print` lists the Cypher and parameters to paste into TWG Labs.
 */
function manual(): boolean {
  const args = process.argv.slice(2);
  if (args[0] === '--print') {
    for (const [name, q] of Object.entries(QUERIES)) console.log(`\n## ${name}  (parameter: id, type ARI, required)\n${q.cypher}`);
    return true;
  }
  if (args[0] !== '--set') return false;
  const current = { ...QUERY_KEYS };
  for (const pair of args.slice(1)) {
    const [name, key] = pair.split('=');
    if (!name || !(name in QUERIES)) throw new Error(`Unknown query "${name}". Known: ${Object.keys(QUERIES).join(', ')}`);
    if (!/^[0-9a-f-]{36}$/i.test(key ?? '')) throw new Error(`${name}: "${key}" isn't a queryKey (a UUID)`);
    current[name as QueryName] = key;
  }
  writeFileSync('src/twg/queryKeys.ts', keysFile(current));
  console.log(`Wrote src/twg/queryKeys.ts: ${Object.keys(current).join(', ')}`);
  return true;
}

async function main() {
  if (manual()) return;
  const keys: Partial<Record<QueryName, string>> = {};
  let failed = false;
  for (const [name, q] of Object.entries(QUERIES) as [QueryName, (typeof QUERIES)[QueryName]][]) {
    const res = await fetch(`https://${site}/gateway/api/twg/cypher-queries`, {
      method: 'POST',
      headers: { Authorization: auth, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ appId, name: `precedent-${name}`, cypher: q.cypher, paramsSchema: q.params }),
    });
    const text = await res.text();
    if (!res.ok) {
      failed = true;
      console.error(`${name}: HTTP ${res.status} ${text.slice(0, 500)}`);
      if (res.status === 401) console.error('  The endpoint may not accept API tokens: register it in TWG Labs instead (cypher below).');
      console.error(`  ${q.cypher}`);
      continue;
    }
    const body = JSON.parse(text);
    keys[name] = body.queryKey;
    console.log(`${name}: ${res.status === 201 ? 'registered' : 'already registered'} ${body.queryKey} (${body.status})`);
  }
  if (failed) process.exit(1);
  writeFileSync('src/twg/queryKeys.ts', keysFile(keys));
  console.log('Wrote src/twg/queryKeys.ts');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
