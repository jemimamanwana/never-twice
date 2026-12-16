// Pass A over data/pjd/<source>.jsonl: no text kept, only what Study 1 needs and the case lists
// Study 2 draws from. One cache file per source in data/evidence/scan/, so a re-run skips finished sources.
//
// Definitions (docs/EVIDENCE.md repeats them):
//   fixed bug  = issue type "Bug" with final resolution "Fixed". Fixed at = the first time its resolution
//                was set to "Fixed" (changelog), else its resolution date.
//   repeat     = (a) a later issue (created after the fix) linked to it as duplicate, relates, causes or
//                regression, in either direction; or (b) a reopen: the resolution cleared, or the status
//                moved to "Reopened", at least an hour after the fix (shorter flips are workflow clicks).
import { join } from 'node:path';
import { CACHE, DAY, KEY_RE, PJD, SOURCES, has, jsonl, linkKind, log, ms, readJson, writeJson, type RepeatKind } from './lib';

export type Repeat = {
  kind: RepeatKind | 'reopen';
  /** When it came back: the linked issue's creation, or the reopen. */
  at: number;
  days: number;
  comments: number;
  /** Linked repeats only. */
  key?: string; sameProject?: boolean; mentionsOriginal?: boolean;
};

export type FixedBug = { key: string; project: string; fixedAt: number; repeats: Repeat[] };

export type SourceScan = {
  source: string;
  issues: number;
  bugs: number;
  fixedBugs: number;
  /** Bugs closed as "Done": some instances use it instead of "Fixed". Excluded by the definition; counted for the report. */
  bugsDone: number;
  linkKinds: Record<string, number>;
  fixed: FixedBug[];
  /** Per project: issues with no links of any kind and never reopened, as [key, created]. The negative pool. */
  unlinked: Record<string, [string, number][]>;
};

const HOUR = 36e5;
const REOPEN = /reopen/i;

type Meta = {
  key: string; project: string; type: string | null; resolution: string | null; created: number;
  links: { kind: RepeatKind; key: string }[]; anyLink: boolean; commentCount: number;
  mentions?: string[];
  // fixed bugs only
  fixedAt?: number; reopenAt?: number; commentTimes?: number[]; resolvedTimes?: number[];
};

export function fixTime(d: { resolution: string | null; resolved: string | null; resolutionChanges: { at: string; to: string | null }[] }) {
  const first = d.resolutionChanges.filter((c) => c.to === 'Fixed').map((c) => ms(c.at)).filter(Number.isFinite).sort((a, b) => a - b)[0];
  return first ?? ms(d.resolved);
}

function reopenTime(d: { statusChanges: { at: string; to: string | null }[]; resolutionChanges: { at: string; from: string | null; to: string | null }[] }, fixedAt: number) {
  const ts = [
    ...d.resolutionChanges.filter((c) => c.from && !c.to).map((c) => ms(c.at)),
    ...d.statusChanges.filter((c) => c.to && REOPEN.test(c.to)).map((c) => ms(c.at)),
  ].filter((t) => Number.isFinite(t) && t >= fixedAt + HOUR);
  return ts.length ? Math.min(...ts) : undefined;
}

export async function scanSource(source: string): Promise<SourceScan> {
  const byKey = new Map<string, Meta>();
  const linkKinds: Record<string, number> = {};
  let issues = 0, bugs = 0, bugsDone = 0;
  for await (const d of jsonl(join(PJD, `${source}.jsonl`))) {
    issues++;
    const created = ms(d.created);
    if (!d.key || !d.project || !Number.isFinite(created)) continue;
    const links: Meta['links'] = [];
    for (const l of d.links) {
      const k = linkKind(l.type, l.label);
      linkKinds[k ?? 'other'] = (linkKinds[k ?? 'other'] ?? 0) + 1;
      if (k && l.key) links.push({ kind: k, key: l.key });
    }
    const text = `${d.summary ?? ''}\n${d.description ?? ''}`;
    const mentions = [...new Set(text.match(KEY_RE) ?? [])];
    const m: Meta = {
      key: d.key, project: d.project, type: d.type, resolution: d.resolution, created, links, anyLink: d.links.length > 0,
      commentCount: d.commentCount, ...(mentions.length ? { mentions } : {}),
    };
    if (d.type === 'Bug') {
      bugs++;
      if (d.resolution === 'Done') bugsDone++;
      if (d.resolution === 'Fixed') {
        const fixedAt = fixTime(d);
        if (Number.isFinite(fixedAt)) {
          m.fixedAt = fixedAt;
          m.reopenAt = reopenTime(d, fixedAt);
          if (m.reopenAt) {
            m.commentTimes = d.commentTimes.map(ms).filter(Number.isFinite);
            m.resolvedTimes = d.resolutionChanges.filter((c) => c.to).map((c) => ms(c.at)).filter(Number.isFinite);
          }
        }
      }
    }
    // Reopen status for the negative pool: any issue, not just fixed bugs.
    if (!m.fixedAt && d.statusChanges.some((c) => c.to && REOPEN.test(c.to))) m.reopenAt = -1;
    byKey.set(d.key, m);
    if (issues % 200000 === 0) log(`${source}: ${issues} issues read`);
  }

  const fixed: FixedBug[] = [];
  for (const b of byKey.values()) {
    if (b.fixedAt === undefined) continue;
    const repeats: Repeat[] = [];
    const seen = new Set<string>();
    for (const l of b.links) {
      const x = byKey.get(l.key);
      if (!x || x.key === b.key || seen.has(x.key) || x.created <= b.fixedAt) continue;
      seen.add(x.key);
      repeats.push({
        kind: l.kind, at: x.created, days: (x.created - b.fixedAt) / DAY, comments: x.commentCount,
        key: x.key, sameProject: x.project === b.project, mentionsOriginal: !!x.mentions?.includes(b.key),
      });
    }
    if (b.reopenAt) {
      const until = (b.resolvedTimes ?? []).filter((t) => t > b.reopenAt!).sort((a, c) => a - c)[0] ?? Infinity;
      const comments = (b.commentTimes ?? []).filter((t) => t >= b.reopenAt! && t <= until).length;
      repeats.push({ kind: 'reopen', at: b.reopenAt, days: (b.reopenAt - b.fixedAt) / DAY, comments });
    }
    fixed.push({ key: b.key, project: b.project, fixedAt: b.fixedAt, repeats });
  }

  const unlinked: SourceScan['unlinked'] = {};
  for (const x of byKey.values()) {
    if (x.anyLink || x.reopenAt) continue;
    (unlinked[x.project] ??= []).push([x.key, x.created]);
  }
  return { source, issues, bugs, fixedBugs: fixed.length, bugsDone, linkKinds, fixed, unlinked };
}

export const scanPath = (source: string) => join(CACHE, 'scan', `${source}.json`);

/** Scans every source not cached yet. Returns them all. */
export async function scanAll(force = false): Promise<SourceScan[]> {
  const out: SourceScan[] = [];
  for (const s of SOURCES) {
    const p = scanPath(s);
    if (!force && has(p)) {
      out.push(readJson<SourceScan>(p));
      continue;
    }
    if (!has(join(PJD, `${s}.jsonl`))) throw new Error(`Missing data/pjd/${s}.jsonl. Run scripts/evidence/pjd/restore-all.sh first (see docs/EVIDENCE.md).`);
    const t0 = Date.now();
    const r = await scanSource(s);
    writeJson(p, r, false);
    log(`${s}: ${r.issues} issues, ${r.fixedBugs} fixed bugs, ${r.fixed.filter((f) => f.repeats.length).length} came back (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    out.push(r);
  }
  return out;
}

if (require.main === module) {
  scanAll(process.argv.includes('--force')).then((r) => log(`scanned ${r.length} sources`));
}
