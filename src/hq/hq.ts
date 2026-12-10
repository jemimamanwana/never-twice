// Precedent HQ (jira:globalPage), platform-free: alert stats and the ledger browser.
import { formatDate, refOf, sourceLabel } from '../engine/engine';
import type { StoredAlert } from '../alerts/service';
import type { Precedent, PrecedentKind, PrecedentStatus } from '../shared/types';

// ---------- alert stats ----------

export type AlertStats = {
  raised: number;
  issues: number;
  byType: Record<'conflict' | 'repeat-incident' | 'related', number>;
  byState: Record<'open' | 'acknowledged' | 'overridden' | 'dismissed', number>;
  /** Conflicts and repeat incidents the team didn't wave away as not relevant. */
  caught: number;
  /** Alerts closed by recording a new decision (each one superseded an old decision). */
  overrides: number;
};

export function alertStats(alerts: StoredAlert[]): AlertStats {
  const byType = { conflict: 0, 'repeat-incident': 0, related: 0 };
  const byState = { open: 0, acknowledged: 0, overridden: 0, dismissed: 0 };
  for (const a of alerts) {
    byType[a.type]++;
    byState[a.state]++;
  }
  return {
    raised: alerts.length,
    issues: new Set(alerts.map((a) => a.issueKey)).size,
    byType, byState,
    caught: alerts.filter((a) => a.type !== 'related' && a.state !== 'dismissed').length,
    overrides: byState.overridden,
  };
}

/** Newest first, for the "Recent alerts" list. */
export const recentAlerts = (alerts: StoredAlert[], n = 8) =>
  [...alerts].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, n);

// ---------- ledger browser ----------

export type LedgerFilter = { kind?: PrecedentKind; status?: PrecedentStatus; project?: string };

const KINDS = new Set(['decision', 'lesson', 'constraint']);
const STATUSES = new Set(['active', 'superseded', 'revoked']);

/** Filter input from the page is untrusted: unknown values are ignored rather than matching nothing. */
export function parseFilter(input: any): LedgerFilter & { query?: string } {
  const s = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const kind = s(input?.kind, 20);
  const status = s(input?.status, 20);
  const project = s(input?.project, 20).toUpperCase();
  const query = s(input?.query, 200);
  return {
    ...(KINDS.has(kind) ? { kind: kind as PrecedentKind } : {}),
    ...(STATUSES.has(status) ? { status: status as PrecedentStatus } : {}),
    ...(/^[A-Z][A-Z0-9_]{0,19}$/.test(project) ? { project } : {}),
    ...(query ? { query } : {}),
  };
}

export function matchesFilter(p: Precedent, f: LedgerFilter): boolean {
  if (f.kind && p.kind !== f.kind) return false;
  if (f.status && p.status !== f.status) return false;
  if (f.project && !p.scope.projectKeys.includes(f.project) && !p.relatedIssueKeys.some((k) => k.startsWith(`${f.project}-`))) return false;
  return true;
}

/** Projects and spaces present in the ledger, for the filter menus. */
export function facets(ps: Precedent[]) {
  return {
    projects: [...new Set(ps.flatMap((p) => p.scope.projectKeys))].sort(),
    spaces: [...new Set(ps.flatMap((p) => p.scope.spaceKeys))].sort(),
  };
}

/** A ledger row as the page shows it. */
export function row(p: Precedent, supersededBy?: Precedent) {
  return {
    id: p.id, ref: refOf(p), kind: p.kind, status: p.status, title: p.title, statement: p.statement,
    decided: formatDate(p.decidedAt), decidedAt: p.decidedAt, deciders: p.deciderNames,
    source: { label: sourceLabel(p), url: p.source.url },
    ...(supersededBy ? { supersededBy: refOf(supersededBy) } : {}),
  };
}

/** Rows for a filtered list: newest decision first, each superseded one naming what replaced it. */
export function browse(ps: Precedent[], f: LedgerFilter, limit = 100) {
  const replacedBy = new Map<string, Precedent>();
  for (const p of ps) if (p.supersedes) replacedBy.set(p.supersedes, p);
  // Supersession named in the content ("Supersedes: ADR-011") covers that document's superseded statements.
  for (const p of ps) {
    const doc = p.supersedesRef?.doc;
    if (!doc) continue;
    for (const o of ps) if (o.docRef === doc && o.status === 'superseded' && !replacedBy.has(o.id)) replacedBy.set(o.id, p);
  }
  return ps
    .filter((p) => matchesFilter(p, f))
    .sort((a, b) => b.decidedAt.localeCompare(a.decidedAt) || refOf(a).localeCompare(refOf(b)))
    .slice(0, limit)
    .map((p) => row(p, replacedBy.get(p.id)));
}
