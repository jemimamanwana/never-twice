#!/usr/bin/env node
// CI guard: every number in the README's evidence sections must come from docs/evidence.json
// (or timings.json, if present). Evidence sections are marked:
//   <!-- evidence:start --> ... <!-- evidence:end -->
// A number is accepted when it is one of the usual renderings of a value in those files: as is,
// rounded, to 1 or 2 decimals, with thousands separators, or (for shares between 0 and 1) as a
// percentage. Link targets, inline code and HTML comments are skipped. Exits 1 on any stray number,
// and when the README has no evidence section at all (so deleting the markers can't pass the check).
// Limit: it checks that a number exists in the evidence, not that it's the right one. A wrong figure
// that happens to equal another value in evidence.json (say, a CI bound from a different row) passes.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sources = [join(root, 'docs', 'evidence.json'), join(root, 'timings.json'), join(root, 'docs', 'timings.json')].filter(existsSync);
const readme = readFileSync(resolve(root, process.argv[2] ?? 'README.md'), 'utf8');

// Curves and the threshold grid hold hundreds of values between 0 and 1: as accepted numbers they'd
// let almost any percentage through. They're plotted, never quoted, so they don't count.
const SKIP = /curve|grid/i;
const leaves = [];
const walk = (v) => {
  if (typeof v === 'number' && Number.isFinite(v)) leaves.push(v);
  else if (Array.isArray(v)) v.forEach(walk);
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (!SKIP.test(k)) walk(x);
};
for (const f of sources) walk(JSON.parse(readFileSync(f, 'utf8')));

const ok = new Set();
const add = (s) => { ok.add(s); ok.add(s.replace(/,/g, '')); };
for (const v of leaves) {
  add(String(v));
  add(Math.round(v).toLocaleString('en-US'));
  add(v.toFixed(1));
  add(v.toFixed(2));
  if (Number.isInteger(v)) add(`${v}%`);
  if (v >= 0 && v <= 1) {
    for (const d of [0, 1]) {
      add(`${(v * 100).toFixed(d)}%`);
      add((v * 100).toFixed(d)); // "4.6–6.1%": the lower end of a range carries no % sign
    }
  }
}

const blocks = [...readme.matchAll(/<!--\s*evidence:start\s*-->([\s\S]*?)<!--\s*evidence:end\s*-->/g)].map((m) => m[1]);
if (!blocks.length) {
  console.error('check-readme-numbers: README has no <!-- evidence:start --> … <!-- evidence:end --> section.');
  process.exit(1);
}

const stray = [];
for (const b of blocks) {
  const text = b
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/\]\([^)]*\)/g, '] ')   // link targets
    .replace(/`[^`]*`/g, ' ')         // inline code: file names, commands
    .replace(/https?:\/\/\S+/g, ' ');
  for (const m of text.matchAll(/(?<![\w.@-])\d[\d,]*(?:\.\d+)?%?/g)) {
    const s = m[0].replace(/,$/, '');
    if (!ok.has(s) && !ok.has(s.replace(/,/g, ''))) stray.push(s);
  }
}

if (stray.length) {
  console.error(`check-readme-numbers: ${stray.length} number(s) in the README evidence section aren't in ${sources.map((s) => s.slice(root.length + 1)).join(' or ')}:`);
  for (const s of [...new Set(stray)]) console.error(`  ${s}`);
  console.error('Quote numbers from docs/evidence.json (npm run evidence regenerates it), or move the sentence out of the evidence section.');
  process.exit(1);
}
console.log(`check-readme-numbers: ${blocks.length} evidence section(s), every number is in ${sources.map((s) => s.slice(root.length + 1)).join(', ')}.`);
