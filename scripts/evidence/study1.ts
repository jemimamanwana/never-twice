// Study 1: do fixed bugs come back? Aggregates the per-source scans. Every number here goes into
// docs/evidence.json; the report and the README only quote from there.
import { clusterBootstrap, median, quantile, type CI } from './lib';
import type { FixedBug, Repeat, SourceScan } from './scan';

/** "Strict" leaves out plain "relates to" links, the loosest signal; both definitions are reported. */
const STRICT = new Set<Repeat['kind']>(['duplicate', 'causes', 'regression', 'reopen']);

export const DAY_BUCKETS: [string, number][] = [
  ['under 1 week', 7], ['1–4 weeks', 30], ['1–3 months', 91], ['3–12 months', 365], ['1–2 years', 730], ['over 2 years', Infinity],
];

type Def = {
  fixedBugs: number;
  cameBack: number;
  cameBackShare: CI;
  medianDaysToReturn: number;
  p25DaysToReturn: number;
  p75DaysToReturn: number;
  repeats: number;
  medianCommentsPerRepeat: number;
  meanCommentsPerRepeat: number;
  totalCommentsOnRepeats: number;
  linkedRepeats: number;
  /** Linked repeats whose summary and description never name the original's key. */
  linkedRepeatsNotMentioningOriginal: number;
  notMentioningShare: CI;
  daysToReturnHistogram: { bucket: string; bugs: number }[];
};

function summarise(bugs: FixedBug[], keep: (r: Repeat) => boolean, seed: string): Def {
  const withR = bugs.map((b) => ({ b, rs: b.repeats.filter(keep) }));
  const back = withR.filter((x) => x.rs.length);
  const firstDays = back.map((x) => Math.min(...x.rs.map((r) => r.days)));
  const all = back.flatMap((x) => x.rs);
  const linked = all.filter((r) => r.kind !== 'reopen');
  const notMentioning = linked.filter((r) => !r.mentionsOriginal);

  // Cluster bootstrap by project: bugs in one project aren't independent.
  const byProject = new Map<string, { n: number; back: number; linked: number; silent: number }>();
  for (const x of withR) {
    const g = byProject.get(x.b.project) ?? { n: 0, back: 0, linked: 0, silent: 0 };
    g.n++;
    if (x.rs.length) g.back++;
    for (const r of x.rs) if (r.kind !== 'reopen') { g.linked++; if (!r.mentionsOriginal) g.silent++; }
    byProject.set(x.b.project, g);
  }
  const groups = [...byProject.values()];
  const ratio = (num: (g: typeof groups[number]) => number, den: (g: typeof groups[number]) => number) => (gs: typeof groups) => {
    const d = gs.reduce((a, g) => a + den(g), 0);
    return d ? gs.reduce((a, g) => a + num(g), 0) / d : NaN;
  };

  const hist = DAY_BUCKETS.map(([bucket]) => ({ bucket, bugs: 0 }));
  for (const d of firstDays) hist[DAY_BUCKETS.findIndex(([, max]) => d < max)].bugs++;

  return {
    fixedBugs: bugs.length,
    cameBack: back.length,
    cameBackShare: clusterBootstrap(groups, ratio((g) => g.back, (g) => g.n), `${seed}:back`),
    medianDaysToReturn: median(firstDays),
    p25DaysToReturn: quantile(firstDays, 0.25),
    p75DaysToReturn: quantile(firstDays, 0.75),
    repeats: all.length,
    medianCommentsPerRepeat: median(all.map((r) => r.comments)),
    meanCommentsPerRepeat: all.reduce((a, r) => a + r.comments, 0) / Math.max(all.length, 1),
    totalCommentsOnRepeats: all.reduce((a, r) => a + r.comments, 0),
    linkedRepeats: linked.length,
    linkedRepeatsNotMentioningOriginal: notMentioning.length,
    notMentioningShare: clusterBootstrap(groups, ratio((g) => g.silent, (g) => g.linked), `${seed}:silent`),
    daysToReturnHistogram: hist,
  };
}

export type Study1 = ReturnType<typeof study1>;

export function study1(scans: SourceScan[]) {
  const projectKey = (s: string, b: FixedBug) => ({ ...b, project: `${s}/${b.project}` });
  const bugs = scans.flatMap((s) => s.fixed.map((b) => projectKey(s.source, b)));
  const byKind: Record<string, number> = {};
  for (const b of bugs) for (const r of b.repeats) byKind[r.kind] = (byKind[r.kind] ?? 0) + 1;
  return {
    dataset: {
      sources: scans.length,
      issues: scans.reduce((a, s) => a + s.issues, 0),
      bugs: scans.reduce((a, s) => a + s.bugs, 0),
      fixedBugs: bugs.length,
      bugsResolvedDoneExcluded: scans.reduce((a, s) => a + s.bugsDone, 0),
      projectsWithFixedBugs: new Set(bugs.map((b) => b.project)).size,
    },
    broad: summarise(bugs, () => true, 'study1:broad'),
    strict: summarise(bugs, (r) => STRICT.has(r.kind), 'study1:strict'),
    repeatsByKind: byKind,
    perSource: scans.map((s) => {
      const back = s.fixed.filter((b) => b.repeats.length).length;
      const strict = s.fixed.filter((b) => b.repeats.some((r) => STRICT.has(r.kind))).length;
      return { source: s.source, issues: s.issues, fixedBugs: s.fixedBugs, cameBackBroad: back, cameBackStrict: strict };
    }),
  };
}
