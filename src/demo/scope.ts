// The demo company is a sealed copy: its work items are checked only against its own guardrails, the
// team's real work never against the demo's, and every decision made in the demo stays in the demo.
// Without this, a copy of INC-12 in the demo project and the real INC-12 merge into one card, and an
// override in the demo retires the real guardrail or writes its ADR into the real space.
// Platform-free.
import { sourceKeyOf } from '../ledger/store';
import type { Precedent } from '../shared/types';
import type { StoredAlert } from '../alerts/service';
import type { DemoState } from './load';
import { pageIdOf } from './reset';

export type DemoScope = { projectKey: string; spaceKey: string; sourceKeys: Set<string> };

const ACTIVE: DemoState['state'][] = ['queued', 'loading', 'loaded', 'clearing', 'failed'];

/** Null when no demo company is loaded: then nothing is partitioned. */
export function demoScopeOf(s: DemoState | null | undefined): DemoScope | null {
  if (!s || !ACTIVE.includes(s.state)) return null;
  return {
    projectKey: s.projectKey.toUpperCase(),
    spaceKey: s.spaceKey,
    sourceKeys: new Set([...Object.values(s.pages).map((id) => `confluence:${id}`), ...Object.values(s.issues).map((k) => `jira:${k}`)]),
  };
}

const projectOf = (issueKey: string) => issueKey.split('-')[0]!.toUpperCase();

export const isDemoIssue = (d: DemoScope | null, issueKey: string) => !!d && projectOf(issueKey) === d.projectKey;

/** Written by the demo load, made on a demo work item, or from a page in the demo space. */
export function isDemoPrecedent(d: DemoScope | null, p: Precedent): boolean {
  if (!d) return false;
  const key = sourceKeyOf(p);
  if (d.sourceKeys.has(key)) return true;
  const issue = key.match(/^(?:jira|manual):(.+)$/)?.[1];
  if (issue) return projectOf(issue) === d.projectKey;
  return key.startsWith('confluence:') && p.scope.spaceKeys.includes(d.spaceKey);
}

/** May this precedent alert on this work item? Only when both are demo, or both are real. */
export const sameSide = (d: DemoScope | null, issueKey: string | undefined, p: Precedent) =>
  !d || !issueKey || isDemoIssue(d, issueKey) === isDemoPrecedent(d, p);

export type ClearPlan = {
  /** Decisions made on demo work items (overrides, recorded decisions), removed with the demo. */
  remove: Precedent[];
  /** Real precedents those decisions retired, active again. */
  restore: Precedent[];
  /** ADR pages those decisions generated. */
  pages: string[];
};

/** What Clear demo must undo beyond the pages and work items the load wrote. */
export function planDemoClear(all: Precedent[], d: DemoScope | null, now = new Date().toISOString()): ClearPlan {
  if (!d) return { remove: [], restore: [], pages: [] };
  const remove = all.filter((p) => p.source.type === 'manual' && isDemoIssue(d, sourceKeyOf(p).replace(/^manual:/, '')));
  const removing = new Set(remove.map((p) => p.id));
  const byId = new Map(all.map((p) => [p.id, p]));
  const restore = new Map<string, Precedent>();
  for (const dec of remove) {
    const old = dec.supersedes ? byId.get(dec.supersedes) : undefined;
    const retired = [old, ...all.filter((p) => p.updatedAt === dec.createdAt)];
    for (const p of retired) {
      if (p && p.status === 'superseded' && !removing.has(p.id) && !isDemoPrecedent(d, p)) restore.set(p.id, p);
    }
  }
  // A real precedent also superseded by a real decision stays superseded.
  const keptSupersede = new Set(all.filter((p) => p.supersedes && !removing.has(p.id) && p.status === 'active' && !isDemoPrecedent(d, p)).map((p) => p.supersedes!));
  return {
    remove,
    restore: [...restore.values()].filter((p) => !keptSupersede.has(p.id)).map((p) => ({ ...p, status: 'active' as const, updatedAt: now })),
    pages: [...new Set(remove.map((p) => pageIdOf(p.source.url)).filter((x): x is string => !!x))],
  };
}

/**
 * Alerts that cite a removed decision, as lead or supporting evidence, on any work item. On the dev
 * site an override on KPDEMO-41 put a third card on the real PAY-41; those cards go with the decision,
 * whatever their state, and the work items are checked again.
 */
export function alertsCiting(alerts: StoredAlert[], removed: Precedent[]): StoredAlert[] {
  const ids = new Set(removed.map((p) => p.id));
  return alerts.filter((a) => ids.has(a.precedentId) || (a.supporting ?? []).some((x) => ids.has(x.precedentId)));
}
