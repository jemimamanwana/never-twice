// The "Repeat risk" Jira field: one word per work item, so `"Repeat risk" = repeat-incident` works in JQL.
// Platform-free: the Forge side only writes what this returns.
import type { AlertState, AlertType } from '../shared/types';

export const RISK_VALUES = ['none', 'related', 'conflict', 'repeat-incident'] as const;
export type RepeatRisk = (typeof RISK_VALUES)[number];

const RANK: Record<AlertType, number> = { related: 1, conflict: 2, 'repeat-incident': 3 };

/**
 * The strongest live alert on the work item. Acknowledged alerts still count: the risk was accepted
 * with a reason, not removed. Dismissed (not relevant) and overridden (a newer decision replaced the
 * guardrail) alerts don't.
 */
export function repeatRisk(alerts: { type: AlertType; state: AlertState }[]): RepeatRisk {
  let best = 0;
  for (const a of alerts) if (a.state === 'open' || a.state === 'acknowledged') best = Math.max(best, RANK[a.type]);
  return RISK_VALUES[best]!;
}
