// Engine thresholds, editable on the admin page. Defaults are tuned on the seed eval (npm run eval).

export type EngineSettings = {
  /** Minimum final score (0–1) for an alert while the ledger is small (up to SMALL_LEDGER precedents). */
  alertThreshold: number;
  /** Minimum final score once the ledger is large (LARGE_LEDGER precedents or more). See alertThresholdFor. */
  largeLedgerThreshold: number;
  /** Minimum share (0–1) of a precedent's BM25 weight that must appear in the issue. */
  minTextScore: number;
  /** Distinct shared terms needed for a plain match. A detected conflict may rest on one decisive term. */
  minMatchedTerms: number;
  /** Text similarity at which a lesson from an incident counts as a repeat of that incident. */
  repeatIncidentText: number;
  /** Alerts shown per issue (one per document). */
  maxAlerts: number;
};

export const DEFAULT_SETTINGS: EngineSettings = {
  alertThreshold: 0.4,
  // Tuned on the Public Jira Dataset backtest (docs/EVIDENCE.md): at 0.40 a ledger of thousands of
  // entries alerts on ~95% of unrelated issues, because with that many entries something always overlaps.
  largeLedgerThreshold: 0.87,
  minTextScore: 0.2,
  minMatchedTerms: 2,
  repeatIncidentText: 0.3,
  maxAlerts: 5,
};

const LIMITS: Record<keyof EngineSettings, [number, number]> = {
  alertThreshold: [0, 1],
  largeLedgerThreshold: [0, 1],
  minTextScore: [0, 1],
  minMatchedTerms: [1, 10],
  repeatIncidentText: [0, 1],
  maxAlerts: [1, 20],
};

/** Merges user input over the defaults, rejecting anything out of range. */
export function parseSettings(input: unknown): EngineSettings {
  const out = { ...DEFAULT_SETTINGS };
  if (!input || typeof input !== 'object') return out;
  for (const k of Object.keys(LIMITS) as (keyof EngineSettings)[]) {
    const v = (input as Record<string, unknown>)[k];
    if (v === undefined) continue;
    const n = Number(v);
    const [lo, hi] = LIMITS[k];
    if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(`${k} must be between ${lo} and ${hi}`);
    out[k] = k === 'minMatchedTerms' || k === 'maxAlerts' ? Math.round(n) : n;
  }
  return out;
}

/** Ledger sizes (precedents) between which the threshold moves from alertThreshold to largeLedgerThreshold. */
export const SMALL_LEDGER = 100;
export const LARGE_LEDGER = 1000;

/**
 * The alert threshold for a ledger of `size` precedents. A bigger ledger gives every issue more chances
 * to overlap with something by accident, so it needs a surer match: the threshold rises with log(size)
 * from alertThreshold (small ledgers, e.g. the 36-entry demo) to largeLedgerThreshold. It never drops
 * below alertThreshold, so an admin who raises that one still gets at least what they asked for.
 */
export function alertThresholdFor(s: Pick<EngineSettings, 'alertThreshold' | 'largeLedgerThreshold'>, size: number): number {
  const f = Math.min(1, Math.max(0, Math.log(Math.max(size, 1) / SMALL_LEDGER) / Math.log(LARGE_LEDGER / SMALL_LEDGER)));
  return s.alertThreshold + Math.max(0, s.largeLedgerThreshold - s.alertThreshold) * f;
}
