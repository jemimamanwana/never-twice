// "Reset for another take": puts the demo guardrails and demo work items back where a recording starts.
// DEVELOPMENT ONLY. The Forge side refuses unless the environment variable NT_DEMO_RESET is "on", which
// is set with `forge variables set -e development` and never in production, so judges' installs can't
// reach it. It is a recording aid, and the one place besides Clear demo that removes ledger entries:
// the override decisions made during takes. The activity log stays append-only (house rule): earlier
// takes remain in HQ's Activity tab.
//
// Platform-free: given the ledger, decide what to remove and what to restore.
import { refOf } from '../engine/engine';
import type { Precedent } from '../shared/types';

/** The guardrails the film shows. Overrides of these are undone. */
export const DEMO_GUARDRAILS = ['ADR-007', 'INC-12', 'ADR-009'];
/** The work items the film acts on. Their alerts are re-raised fresh. */
export const DEMO_ISSUES = ['PAY-41'];

export type RestorePlan = {
  /** Override decisions recorded during takes (source "manual", superseding a demo guardrail). */
  remove: Precedent[];
  /** Precedents those overrides retired, set back to active. */
  restore: Precedent[];
  /** Confluence page ids of the ADR pages the overrides generated. */
  pages: string[];
};

/** Page id from a Confluence page URL: .../wiki/spaces/KPENG/pages/123456/Title */
export const pageIdOf = (url: string) => url.match(/\/pages\/(\d+)(?:\/|$|\?)/)?.[1];

export const resetEnabled = (flag: string | undefined) => (flag ?? '').trim().toLowerCase() === 'on';

export function planRestore(all: Precedent[], guardrails: string[] = DEMO_GUARDRAILS, now = new Date().toISOString()): RestorePlan {
  const byId = new Map(all.map((p) => [p.id, p]));
  const wanted = new Set(guardrails.map((g) => g.toUpperCase()));
  const isDemo = (p?: Precedent) => !!p && wanted.has(refOf(p).toUpperCase());
  const remove = all.filter((p) => p.source.type === 'manual' && p.supersedes && isDemo(byId.get(p.supersedes)));
  const removing = new Set(remove.map((p) => p.id));
  const restore = new Map<string, Precedent>();
  for (const d of remove) {
    const old = byId.get(d.supersedes!)!;
    if (old.status === 'superseded') restore.set(old.id, old);
    // overrideAlert retires the card's supporting evidence in the same instant: same updatedAt.
    for (const p of all) {
      if (p.status === 'superseded' && p.updatedAt === d.createdAt && !removing.has(p.id) && isDemo(p)) restore.set(p.id, p);
    }
  }
  // An older demo guardrail superseded only by something we keep stays superseded.
  const keptSupersede = new Set(all.filter((p) => p.supersedes && !removing.has(p.id) && p.status === 'active').map((p) => p.supersedes!));
  return {
    remove,
    restore: [...restore.values()].filter((p) => !keptSupersede.has(p.id)).map((p) => ({ ...p, status: 'active' as const, updatedAt: now })),
    pages: [...new Set(remove.map((p) => pageIdOf(p.source.url)).filter((x): x is string => !!x))],
  };
}
