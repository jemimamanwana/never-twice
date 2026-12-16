// Study 2: would Never Twice have caught the repeats? Picks the projects, pulls their text (pass B),
// replays each through the real engine (backtest.ts), tunes the one alert threshold on half the
// projects and reports on the other half only, against two baselines, with project-level bootstrap CIs.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { DEFAULT_SETTINGS, LARGE_LEDGER, SMALL_LEDGER, alertThresholdFor } from '../../src/engine/settings';
import { runProject, keywordAlerts, keywordRank, rankAt, shownAt, type Case, type CaseResult, type GuardrailSource } from './backtest';
import { CACHE, PJD, ROOT, clusterBootstrap, has, jsonl, log, median, readJson, rng, sample, sha, writeJson, type CI } from './lib';
import { fixTime, type SourceScan } from './scan';

export const STUDY2 = {
  /** Projects in the backtest: the ones with the most fixed bugs, among those with enough same-project repeats. */
  projects: 40,
  minRepeatsPerProject: 20,
  /** Positives sampled per project, so a few huge projects can't dominate. Negatives: the same number. */
  maxRepeatsPerProject: 200,
  /** Descriptions are cut here: a few issues paste megabytes of logs. */
  maxDescription: 8000,
  bootstrapReps: 2000,
  /** Threshold grid for tuning (engine scores and keyword overlap are both 0..1). */
  grid: Array.from({ length: 101 }, (_, i) => i / 100),
  seed: 'never-twice-evidence-v1',
  /** False-alert budgets for the like-for-like comparison with keyword overlap. */
  budgets: [0.05, 0.1, 0.3],
};

export type Selected = {
  id: string; source: string; project: string; fixedBugs: number; half: 'tune' | 'test';
  positives: { key: string; originals: string[]; kinds: string[]; mentionsOriginal: boolean }[];
  negatives: string[];
};

const idOf = (source: string, project: string) => `${source}/${project}`;
const file = (id: string) => id.replace('/', '__');

export function select(scans: SourceScan[]): Selected[] {
  const candidates: Omit<Selected, 'half'>[] = [];
  for (const s of scans) {
    const fixedByProject = new Map<string, number>();
    const firstFix = new Map<string, number>();
    const pos = new Map<string, Map<string, Selected['positives'][number]>>();
    for (const b of s.fixed) {
      fixedByProject.set(b.project, (fixedByProject.get(b.project) ?? 0) + 1);
      firstFix.set(b.project, Math.min(firstFix.get(b.project) ?? Infinity, b.fixedAt));
      for (const r of b.repeats) {
        if (!r.key || !r.sameProject) continue;
        const m = pos.get(b.project) ?? pos.set(b.project, new Map()).get(b.project)!;
        const x = m.get(r.key) ?? { key: r.key, originals: [], kinds: [], mentionsOriginal: false };
        x.originals.push(b.key);
        if (!x.kinds.includes(r.kind)) x.kinds.push(r.kind);
        x.mentionsOriginal ||= !!r.mentionsOriginal;
        m.set(r.key, x);
      }
    }
    for (const [project, m] of pos) {
      if (m.size < STUDY2.minRepeatsPerProject) continue;
      const id = idOf(s.source, project);
      const rand = rng(`${STUDY2.seed}:sample:${id}`);
      const positives = sample([...m.values()].sort((a, b) => a.key.localeCompare(b.key)), STUDY2.maxRepeatsPerProject, rand);
      const pool = (s.unlinked[project] ?? []).filter(([, created]) => created > firstFix.get(project)!).map(([k]) => k).sort();
      const negatives = sample(pool, positives.length, rand);
      candidates.push({ id, source: s.source, project, fixedBugs: fixedByProject.get(project)!, positives, negatives });
    }
  }
  const chosen = candidates.sort((a, b) => b.fixedBugs - a.fixedBugs || a.id.localeCompare(b.id)).slice(0, STUDY2.projects);
  // The split is by a hash of the project id: fixed in advance, independent of any result.
  const order = [...chosen].sort((a, b) => sha(`${STUDY2.seed}:split:${a.id}`).localeCompare(sha(`${STUDY2.seed}:split:${b.id}`)));
  const tune = new Set(order.slice(0, Math.ceil(order.length / 2)).map((p) => p.id));
  return chosen.map((p) => ({ ...p, half: tune.has(p.id) ? 'tune' : 'test' }));
}

type Inputs = { id: string; project: string; guardrails: GuardrailSource[]; cases: Case[] };
const inputsPath = (id: string) => join(CACHE, 'study2', 'inputs', `${file(id)}.json`);
const resultsPath = (id: string) => join(CACHE, 'study2', 'results', `${file(id)}.json`);

/** Pass B: the text for the selected projects. One read of each source file that has any. */
async function loadTexts(selected: Selected[]) {
  const bySource = new Map<string, Selected[]>();
  for (const p of selected) if (!has(inputsPath(p.id))) (bySource.get(p.source) ?? bySource.set(p.source, []).get(p.source)!).push(p);
  for (const [source, ps] of bySource) {
    log(`study 2: reading text for ${ps.length} project(s) from ${source}`);
    const want = new Map(ps.map((p) => [p.project, p]));
    const caseOf = new Map<string, { p: Selected; originals: string[]; kinds?: string[]; mentionsOriginal?: boolean }>();
    for (const p of ps) {
      for (const x of p.positives) caseOf.set(x.key, { p, originals: x.originals, kinds: x.kinds, mentionsOriginal: x.mentionsOriginal });
      for (const k of p.negatives) caseOf.set(k, { p, originals: [] });
    }
    const inputs = new Map(ps.map((p) => [p.id, { id: p.id, project: p.project, guardrails: [], cases: [] } as Inputs]));
    for await (const d of jsonl(join(PJD, `${source}.jsonl`))) {
      const c = caseOf.get(d.key);
      if (c) {
        inputs.get(c.p.id)!.cases.push({
          key: d.key, created: Date.parse(d.created!.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')), summary: d.summary ?? '',
          description: (d.description ?? '').slice(0, STUDY2.maxDescription), labels: d.labels ?? [], components: (d.components ?? []).filter((x): x is string => !!x),
          originals: c.originals, ...(c.kinds ? { kinds: c.kinds, mentionsOriginal: c.mentionsOriginal } : {}),
        });
      }
      const p = d.project ? want.get(d.project) : undefined;
      if (p && d.type === 'Bug' && d.resolution === 'Fixed') {
        const fixedAt = fixTime(d);
        if (Number.isFinite(fixedAt)) {
          inputs.get(p.id)!.guardrails.push({
            key: d.key, fixedAt, created: Date.parse(d.created!.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')), summary: d.summary ?? '',
            labels: d.labels ?? [], components: (d.components ?? []).filter((x): x is string => !!x),
          });
        }
      }
    }
    // A handful of keys occur twice in the dump (moved issues): keep the first record of each.
    const firstOf = <T extends { key: string }>(xs: T[]) => {
      const seen = new Set<string>();
      return xs.filter((x) => !seen.has(x.key) && !!seen.add(x.key));
    };
    for (const i of inputs.values()) writeJson(inputsPath(i.id), { ...i, guardrails: firstOf(i.guardrails), cases: firstOf(i.cases) }, false);
  }
}

/**
 * A hash of everything the replay runs: the product source (src/) and the backtest harness. Cached
 * results from a different engine are stale, so changing the engine re-runs the replay on its own.
 */
function engineFingerprint() {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const f = join(dir, e.name);
      if (e.isDirectory()) walk(f);
      else if (/\.ts$/.test(e.name)) files.push(f);
    }
  };
  walk(join(ROOT, 'src'));
  files.push(join(__dirname, 'backtest.ts'));
  // Line endings differ between checkouts (core.autocrlf); they don't change what runs.
  return sha(files.sort().map((f) => `${relative(ROOT, f).replace(/\\/g, '/')}\n${readFileSync(f, 'utf8').replace(/\r\n/g, '\n')}`).join('\0')).slice(0, 16);
}

export async function runAll(selected: Selected[], force = false) {
  await loadTexts(selected);
  const engine = engineFingerprint();
  const out = new Map<string, CaseResult[]>();
  for (const p of selected) {
    const rp = resultsPath(p.id);
    const cached = !force && has(rp) ? readJson<{ engine?: string; rs?: CaseResult[] }>(rp) : null;
    if (cached?.engine === engine && cached.rs) {
      out.set(p.id, cached.rs);
      continue;
    }
    const inp = readJson<Inputs>(inputsPath(p.id));
    const t0 = Date.now();
    const rs = await runProject(p.project, inp.guardrails, inp.cases);
    writeJson(rp, { engine, rs }, false);
    log(`study 2: ${p.id} (${p.half}) ${rs.length} cases, ${inp.guardrails.length} guardrails, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    out.set(p.id, rs);
  }
  return out;
}

// ---- evaluation -------------------------------------------------------------------------------

type Group = { id: string; rs: CaseResult[] };
type Method = {
  /** Hit at k (1 or 5) for a positive case. */
  hit: (r: CaseResult, k: number) => number;
  /** Any alert at all for a negative case. */
  alerts: (r: CaseResult) => number;
};

const engineAt = (t: number): Method => ({
  hit: (r, k) => (rankAt(r, t) <= k ? 1 : 0),
  alerts: (r) => (shownAt(r, t).length ? 1 : 0),
});
/** The engine as shipped: its threshold depends on the ledger the case was checked against (alertThresholdFor). */
const engineShipped: Method = {
  hit: (r, k) => (rankAt(r, alertThresholdFor(DEFAULT_SETTINGS, r.pool)) <= k ? 1 : 0),
  alerts: (r) => (shownAt(r, alertThresholdFor(DEFAULT_SETTINGS, r.pool)).length ? 1 : 0),
};
const keywordAt = (t: number): Method => ({
  hit: (r, k) => (keywordRank(r, t) <= k ? 1 : 0),
  alerts: (r) => (keywordAlerts(r, t) ? 1 : 0),
});
/** Random: five guardrails drawn from the same pool for every issue, so it always alerts. Expected values, exact. */
const random: Method = {
  hit: (r, k) => {
    const n = r.pool, m = r.originals.length;
    if (!n) return 0;
    let miss = 1; // P(none of the m originals among k draws without replacement)
    for (let i = 0; i < Math.min(k, n); i++) miss *= Math.max(0, (n - m - i) / (n - i));
    return 1 - miss;
  },
  alerts: (r) => (r.pool ? 1 : 0),
};

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
function rates(gs: Group[], m: Method) {
  const pos = gs.flatMap((g) => g.rs.filter((r) => r.positive));
  const neg = gs.flatMap((g) => g.rs.filter((r) => !r.positive));
  return {
    recall1: sum(pos.map((r) => m.hit(r, 1))) / Math.max(pos.length, 1),
    recall5: sum(pos.map((r) => m.hit(r, 5))) / Math.max(pos.length, 1),
    falseAlert: sum(neg.map((r) => m.alerts(r))) / Math.max(neg.length, 1),
    positives: pos.length,
    negatives: neg.length,
  };
}

/** The one threshold: the value that maximises recall@5 minus false-alert rate on the tuning half. */
function tune(gs: Group[], at: (t: number) => Method) {
  const curve = STUDY2.grid.map((t) => ({ t, ...rates(gs, at(t)) }));
  const best = curve.reduce((a, b) => (b.recall5 - b.falseAlert > a.recall5 - a.falseAlert ? b : a));
  return { threshold: best.t, objective: best.recall5 - best.falseAlert, curve: curve.map(({ t, recall1, recall5, falseAlert }) => ({ t, recall1, recall5, falseAlert })) };
}

/**
 * Methods compared at the same alert budget: each method's threshold is the one with the highest
 * recall@5 on the tuning half whose false-alert rate stays within the budget. Comparing two tuned
 * points with different false-alert rates says little; this compares like with like.
 */
function atBudget(tuneGs: Group[], testGs: Group[], budget: number) {
  const pick = (at: (t: number) => Method) => {
    const ok = STUDY2.grid.map((t) => ({ t, ...rates(tuneGs, at(t)) })).filter((r) => r.falseAlert <= budget);
    return ok.length ? ok.reduce((a, b) => (b.recall5 > a.recall5 ? b : a)).t : null;
  };
  const te = pick(engineAt), tk = pick(keywordAt);
  const seed = `budget:${budget}`;
  const side = (t: number | null, at: (t: number) => Method, s: string) => (t === null ? null : { threshold: t, ...withCIs(testGs, at(t), `${seed}:${s}`) });
  return {
    budget,
    engine: side(te, engineAt, 'e'),
    keyword: side(tk, keywordAt, 'k'),
    // Paired: the same resampled projects for both methods.
    recall5Difference: te === null || tk === null ? null
      : clusterBootstrap(testGs, (x) => rates(x, engineAt(te)).recall5 - rates(x, keywordAt(tk)).recall5, `${seed}:diff`, STUDY2.bootstrapReps),
  };
}

function withCIs(gs: Group[], m: Method, seed: string) {
  const ci = (f: (gs: Group[]) => number, s: string): CI => clusterBootstrap(gs, f, `${seed}:${s}`, STUDY2.bootstrapReps);
  return {
    recall1: ci((x) => rates(x, m).recall1, 'r1'),
    recall5: ci((x) => rates(x, m).recall5, 'r5'),
    falseAlert: ci((x) => rates(x, m).falseAlert, 'fa'),
  };
}

export type Study2 = Awaited<ReturnType<typeof study2>>;

export async function study2(scans: SourceScan[], force = false) {
  const selected = select(scans);
  const results = await runAll(selected, force);
  const half = (h: 'tune' | 'test') => selected.filter((p) => p.half === h).map((p) => ({ id: p.id, rs: results.get(p.id)! }));
  const tuneGs = half('tune'), testGs = half('test');

  const eTune = tune(tuneGs, engineAt);
  const kTune = tune(tuneGs, keywordAt);
  const engine = engineAt(eTune.threshold);
  const keyword = keywordAt(kTune.threshold);
  const shipped = engineShipped;
  const flatSmall = engineAt(DEFAULT_SETTINGS.alertThreshold);

  const testPos = testGs.flatMap((g) => g.rs.filter((r) => r.positive));
  const subset = (keep: (r: CaseResult) => boolean) =>
    testGs.map((g) => ({ id: g.id, rs: g.rs.filter((r) => !r.positive || keep(r)) }));
  const recall5Of = (gs: Group[], m: Method, seed: string) => ({
    cases: gs.reduce((a, g) => a + g.rs.filter((r) => r.positive).length, 0),
    recall5: clusterBootstrap(gs, (x) => rates(x, m).recall5, seed, STUDY2.bootstrapReps),
  });
  const kinds = ['duplicate', 'relates', 'causes', 'regression'];
  const allMs = [...results.values()].flat().map((r) => r.ms);

  return {
    settings: STUDY2,
    projects: selected.map((p) => {
      const rs = results.get(p.id)!;
      return { id: p.id, half: p.half, fixedBugs: p.fixedBugs, positives: rs.filter((r) => r.positive).length, negatives: rs.filter((r) => !r.positive).length, medianPool: median(rs.map((r) => r.pool)) };
    }),
    tuning: { engine: eTune, keyword: kTune, objective: 'recall@5 minus false-alert rate, on the tuning half' },
    test: {
      projects: testGs.length,
      positives: testPos.length,
      negatives: testGs.reduce((a, g) => a + g.rs.filter((r) => !r.positive).length, 0),
      medianPool: median(testGs.flatMap((g) => g.rs.map((r) => r.pool))),
      engine: { threshold: eTune.threshold, ...withCIs(testGs, engine, 'engine') },
      engineShippedDefault: { small: DEFAULT_SETTINGS.alertThreshold, large: DEFAULT_SETTINGS.largeLedgerThreshold, smallLedger: SMALL_LEDGER, largeLedger: LARGE_LEDGER, ...withCIs(testGs, shipped, 'shipped') },
      // Before the threshold scaled with ledger size: the small-ledger threshold for every ledger.
      engineFlatSmallThreshold: { threshold: DEFAULT_SETTINGS.alertThreshold, ...withCIs(testGs, flatSmall, 'flat-small') },
      keyword: { threshold: kTune.threshold, ...withCIs(testGs, keyword, 'keyword') },
      random: withCIs(testGs, random, 'random'),
      atAlertBudget: STUDY2.budgets.map((b) => atBudget(tuneGs, testGs, b)),
      engineByKind: Object.fromEntries(kinds.map((k) => [k, recall5Of(subset((r) => !!r.kinds?.includes(k)), engine, `kind:${k}`)])),
      engineNobodyRemembered: recall5Of(subset((r) => r.mentionsOriginal === false), engine, 'silent'),
      keywordNobodyRemembered: recall5Of(subset((r) => r.mentionsOriginal === false), keyword, 'silent-kw'),
      engineCurve: testGs.length ? STUDY2.grid.map((t) => ({ t, ...rates(testGs, engineAt(t)) })).map(({ t, recall5, falseAlert }) => ({ t, recall5, falseAlert })) : [],
      keywordCurve: STUDY2.grid.map((t) => ({ t, ...rates(testGs, keywordAt(t)) })).map(({ t, recall5, falseAlert }) => ({ t, recall5, falseAlert })),
    },
    timing: { checks: allMs.length, medianMsPerCheck: median(allMs), p95MsPerCheck: [...allMs].sort((a, b) => a - b)[Math.floor(allMs.length * 0.95)] ?? NaN },
    results,
    selected,
  };
}
