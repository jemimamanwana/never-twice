// Engine thresholds, editable on the admin page. Defaults are tuned on the seed eval (npm run eval).

export type EngineSettings = {
  /** Minimum final score (0–1) for an alert. */
  alertThreshold: number;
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
  minTextScore: 0.2,
  minMatchedTerms: 2,
  repeatIncidentText: 0.3,
  maxAlerts: 5,
};

const LIMITS: Record<keyof EngineSettings, [number, number]> = {
  alertThreshold: [0, 1],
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
