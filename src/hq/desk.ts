// "The Incident Desk" dashboard gadget, platform-free. Inputs are already limited to what the viewer
// can open (visibleHistory), so nothing here checks permissions.
import type { StoredAlert } from '../alerts/service';
import type { ActivityEvent } from '../activity/log';
import { docOf } from '../code/export';
import type { Precedent } from '../shared/types';

const DAY = 86_400_000;
const MAX_ITEMS = 6;

export type DeskItem = { issueKey: string; ref: string; at: string; verdict?: string };
export type IncidentDesk = {
  openRepeats: { count: number; items: DeskItem[] };
  /** Guardrails with a repeat-incident or conflict alert raised in the last 7 days that nobody dismissed. */
  caughtThisWeek: { ref: string; issues: number }[];
  pendingSignoffs: { count: number; items: DeskItem[] };
  /**
   * A repeat-incident risk "went ahead" when someone acknowledged or overrode the alert with a reason:
   * the work continued past the guardrail. Null when that has never happened.
   */
  lastWentAhead: { days: number; issueKey: string; ref: string; at: string } | null;
};

export function incidentDesk(alerts: StoredAlert[], events: ActivityEvent[], precedents: Precedent[], now = new Date()): IncidentDesk {
  const byId = new Map(precedents.map((p) => [p.id, p]));
  const refOfIds = (ids: string[]) => {
    for (const id of ids) {
      const p = byId.get(id);
      if (p) return docOf(p);
    }
    return '';
  };
  const refOfAlert = (a: StoredAlert) => refOfIds([a.precedentId, ...(a.supporting ?? []).map((s) => s.precedentId)]);
  const newestFirst = <T extends { at: string }>(xs: T[]) => xs.sort((a, b) => b.at.localeCompare(a.at));

  const open = alerts.filter((a) => a.type === 'repeat-incident' && a.state === 'open');
  const openItems = newestFirst(open.map((a) => ({ issueKey: a.issueKey, ref: refOfAlert(a), at: a.createdAt, ...(a.verdict ? { verdict: a.verdict } : {}) })));

  const waiting = alerts.filter((a) => a.signoff && a.state === 'open');
  const waitingItems = newestFirst(waiting.map((a) => ({ issueKey: a.issueKey, ref: refOfAlert(a), at: a.signoff!.requestedAt })));

  const weekAgo = new Date(now.getTime() - 7 * DAY).toISOString();
  const state = new Map(alerts.map((a) => [a.id, a.state]));
  const caught = new Map<string, Set<string>>();
  for (const e of events) {
    if (e.type !== 'alert-raised' || e.at < weekAgo || e.alertType === 'related') continue;
    if (e.alertId && state.get(e.alertId) === 'dismissed') continue;
    const ref = refOfIds(e.precedentIds);
    if (!ref) continue;
    caught.set(ref, (caught.get(ref) ?? new Set()).add(e.issueKey));
  }
  const caughtThisWeek = [...caught].map(([ref, s]) => ({ ref, issues: s.size })).sort((a, b) => b.issues - a.issues || a.ref.localeCompare(b.ref));

  const went = events
    .filter((e) => (e.type === 'acknowledged' || e.type === 'overridden') && e.alertType === 'repeat-incident')
    .sort((a, b) => b.at.localeCompare(a.at))[0];
  const lastWentAhead = went
    ? { days: Math.max(0, Math.floor((now.getTime() - Date.parse(went.at)) / DAY)), issueKey: went.issueKey, ref: refOfIds(went.precedentIds), at: went.at }
    : null;

  return {
    openRepeats: { count: open.length, items: openItems.slice(0, MAX_ITEMS) },
    caughtThisWeek,
    pendingSignoffs: { count: waiting.length, items: waitingItems.slice(0, MAX_ITEMS) },
    lastWentAhead,
  };
}
