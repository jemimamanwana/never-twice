#!/usr/bin/env node
// Verifies a Never Twice evidence pack: recomputes the SHA-256 over the canonical JSON of the pack
// (everything except the `sha256` field) and compares. Optionally checks that a .md copy carries the
// same Markdown and hash. No dependencies, no network calls.
//
//   node scripts/verify-pack.mjs evidence.json [evidence.md]
//
// Exit code 0 = intact, 1 = altered or unreadable.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// Must match canonical() in src/evidence/pack.ts exactly.
function canonical(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map((x) => (x === undefined ? 'null' : canonical(x))).join(',')}]`;
  return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
}

function fail(msg) {
  console.error(`NOT VERIFIED: ${msg}`);
  process.exit(1);
}

const [jsonPath, mdPath] = process.argv.slice(2);
if (!jsonPath) fail('usage: node scripts/verify-pack.mjs <pack>.json [<pack>.md]');

let pack;
try {
  pack = JSON.parse(readFileSync(jsonPath, 'utf8'));
} catch (e) {
  fail(`can't read ${jsonPath}: ${e.message}`);
}
if (typeof pack?.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(pack.sha256)) fail('no sha256 in the pack');
if (typeof pack.format !== 'string' || !pack.format.startsWith('never-twice-evidence/')) fail(`unknown format ${pack.format}`);

const { sha256, ...unsigned } = pack;
const actual = createHash('sha256').update(canonical(unsigned), 'utf8').digest('hex');
if (actual !== sha256) fail(`hash mismatch: the pack says ${sha256}, its content hashes to ${actual}`);

if (mdPath) {
  const md = readFileSync(mdPath, 'utf8').replace(/\r\n/g, '\n');
  const cut = md.lastIndexOf('\n---\n\nSHA-256: `');
  if (cut < 0) fail(`${mdPath} has no SHA-256 footer`);
  if (md.slice(0, cut) !== pack.markdown) fail(`${mdPath} text differs from the pack`);
  if (!md.includes(`SHA-256: \`${sha256}\``)) fail(`${mdPath} carries a different hash`);
}

console.log(`VERIFIED: ${pack.format}, generated ${pack.generatedAt}, sha256 ${sha256}${mdPath ? ' (Markdown copy matches)' : ''}`);
