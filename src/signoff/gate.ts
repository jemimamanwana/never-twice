// The Jira workflow gate: a work item can't move to In Progress or Done while it would repeat a past
// incident or break a guardrail, until each such alert is acknowledged with a reason or overridden.
// Pure decision; the Forge validator in src/index.ts gathers the inputs.
import type { AlertState, AlertType } from '../shared/types';
import { orList } from './policy';

/** Jira status categories the gate guards: "In Progress"-like and "Done"-like statuses. */
export const GATED_CATEGORIES = new Set(['indeterminate', 'done']);

export type GateAlert = {
  type: AlertType;
  state: AlertState;
  /** "INC-12", "ADR-007", or a page/issue label. */
  ref: string;
  /** The card's sentence, e.g. "This would repeat INC-12 (sev-1, duplicate charges to customers)." */
  verdict?: string;
  needsSignoff?: boolean;
  /** Approver roles to name when sign-off is needed. */
  roles?: string[];
};

export type GateResult = { result: true } | { result: false; errorMessage: string };

const BLOCKING: AlertType[] = ['repeat-incident', 'conflict'];
const MAX_LISTED = 3;

/** Blocks only open repeat-incident and conflict alerts; related ones are reading, not a stop. */
export function gateDecision(targetCategory: string | undefined, alerts: GateAlert[]): GateResult {
  if (!targetCategory || !GATED_CATEGORIES.has(targetCategory)) return { result: true };
  const blocking = alerts
    .filter((a) => a.state === 'open' && BLOCKING.includes(a.type))
    // Repeat incidents first: they're the expensive ones.
    .sort((a, b) => BLOCKING.indexOf(a.type) - BLOCKING.indexOf(b.type));
  if (!blocking.length) return { result: true };

  const line = (a: GateAlert) => {
    const what = a.verdict ?? (a.type === 'repeat-incident' ? `This would repeat ${a.ref}.` : `This goes against ${a.ref}.`);
    const who = a.needsSignoff && a.roles?.length ? ` Needs sign-off from ${orList(a.roles)}.` : '';
    return `${what}${who}`;
  };
  const shown = blocking.slice(0, MAX_LISTED).map(line);
  const more = blocking.length > MAX_LISTED ? ` (+${blocking.length - MAX_LISTED} more)` : '';
  return {
    result: false,
    errorMessage:
      `Never Twice: ${shown.join(' ')}${more} ` +
      'Open the Never Twice panel on this work item and acknowledge each alert with a reason, or override it with a new decision.',
  };
}
