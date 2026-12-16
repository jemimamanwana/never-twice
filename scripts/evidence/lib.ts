// Shared helpers for the evidence study (npm run evidence). Paths, a JSONL reader, a seeded RNG,
// link classification, and the statistics (medians, cluster bootstrap).
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const ROOT = join(__dirname, '..', '..');
export const PJD = join(ROOT, 'data', 'pjd');            // <source>.jsonl from scripts/evidence/pjd/
export const CACHE = join(ROOT, 'data', 'evidence');     // intermediate files, gitignored with data/
export const DOCS = join(ROOT, 'docs');

export const SOURCES = ['Apache', 'Hyperledger', 'IntelDAOS', 'JFrog', 'Jira', 'JiraEcosystem', 'MariaDB', 'Mindville',
  'Mojang', 'MongoDB', 'Qt', 'RedHat', 'Sakai', 'SecondLife', 'Sonatype', 'Spring'] as const;

export const DAY = 864e5;

/** One issue as scripts/evidence/pjd/export.js writes it. */
export type RawIssue = {
  source: string; id: string; key: string; project: string | null; type: string | null; status: string | null;
  resolution: string | null; created: string | null; resolved: string | null; summary: string; description: string | null;
  labels: string[]; components: (string | null)[];
  links: { type: string | null; dir: 'in' | 'out'; label: string | null; key: string | null }[];
  commentCount: number; commentTimes: string[];
  statusChanges: { at: string; from: string | null; to: string | null }[];
  resolutionChanges: { at: string; from: string | null; to: string | null }[];
};

/**
 * Lines split on "\n" only. node:readline also breaks on U+2028/U+2029, which appear inside
 * JSON strings in this dataset, so it would cut records in half.
 */
export async function* jsonl<T = RawIssue>(path: string): AsyncGenerator<T> {
  let rest = '';
  for await (const chunk of createReadStream(path, { encoding: 'utf8', highWaterMark: 1 << 22 })) {
    const parts = (rest + chunk).split('\n');
    rest = parts.pop()!;
    for (const p of parts) if (p.trim()) yield JSON.parse(p) as T;
  }
  if (rest.trim()) yield JSON.parse(rest) as T;
}

export const ms = (iso: string | null | undefined) => {
  if (!iso) return NaN;
  return Date.parse(iso.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
};

export const sha = (s: string) => createHash('sha256').update(s).digest('hex');

/** mulberry32: small, fast, seeded. Every random choice in the study goes through one of these. */
export function rng(seed: string) {
  let a = parseInt(sha(seed).slice(0, 8), 16) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function sample<T>(xs: T[], n: number, rand: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n);
}

/** The link kinds that count as "it came back". Names differ per Jira instance ("Relates", "1 - Relate", "Problem/Incident"). */
export type RepeatKind = 'duplicate' | 'relates' | 'causes' | 'regression';
export function linkKind(type: string | null, label: string | null): RepeatKind | null {
  const t = `${type ?? ''} | ${label ?? ''}`.toLowerCase();
  if (/regress/.test(t)) return 'regression';
  if (/duplicat/.test(t)) return 'duplicate';
  if (/caus|problem\/incident/.test(t)) return 'causes';
  if (/\brelat/.test(t)) return 'relates';
  return null;
}

/** Jira keys in free text: stripped from the matcher's input so a pasted key can't leak the answer. */
export const KEY_RE = /\b[A-Z][A-Z0-9_]{0,14}-\d+\b/g;

export function median(xs: number[]) {
  if (!xs.length) return NaN;
  const a = [...xs].sort((x, y) => x - y);
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

export function quantile(xs: number[], q: number) {
  if (!xs.length) return NaN;
  const a = [...xs].sort((x, y) => x - y);
  const i = (a.length - 1) * q;
  const lo = Math.floor(i), hi = Math.ceil(i);
  return a[lo] + (a[hi] - a[lo]) * (i - lo);
}

export type CI = { value: number; lo: number; hi: number };

/**
 * Percentile bootstrap that resamples whole projects, not single cases: cases from one project
 * share vocabulary and habits, so a case-level bootstrap would give intervals that are too narrow.
 * `stat` gets the resampled groups and returns the statistic.
 */
export function clusterBootstrap<G>(groups: G[], stat: (gs: G[]) => number, seed: string, reps = 2000): CI {
  const rand = rng(seed);
  const value = stat(groups);
  const vals: number[] = [];
  for (let r = 0; r < reps; r++) {
    const pick: G[] = [];
    for (let i = 0; i < groups.length; i++) pick.push(groups[Math.floor(rand() * groups.length)]);
    const v = stat(pick);
    if (Number.isFinite(v)) vals.push(v);
  }
  return { value, lo: quantile(vals, 0.025), hi: quantile(vals, 0.975) };
}

export function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

export function writeJson(path: string, v: unknown, pretty = true) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(v, null, pretty ? 2 : 0) + '\n');
}

export const has = (path: string) => existsSync(path);

export const pct = (x: number, digits = 1) => `${(x * 100).toFixed(digits)}%`;

export function log(msg: string) {
  process.stderr.write(`[${new Date().toISOString().slice(11, 19)}] ${msg}\n`);
}
