// The activity log: what Never Twice did and what people decided, in order. Append-only events, plus
// history rebuilt from stored alerts for anything that happened before the log existed (or whose
// event write failed), so the timeline and evidence packs are never emptier than the alert store.
import type { StoredAlert } from '../alerts/service';
import type { AlertType } from '../shared/types';

export type ActivityType =
  | 'alert-raised' | 'acknowledged' | 'dismissed' | 'reopened' | 'overridden' | 'signoff-requested' | 'gate-blocked';

export type ActivityEvent = {
  id: string;
  at: string;
  type: ActivityType;
  issueKey: string;
  alertId?: string;
  alertType?: AlertType;
  /** Precedents the event is about: the alert's lead and supporting evidence. */
  precedentIds: string[];
  /** accountId from the Forge invocation context; never from a payload. */
  by?: string;
  name?: string;
  role?: string;
  /** The written reason (acknowledge, override) or the dismiss note. */
  reason?: string;
  /** Overrides: the new decision's statement. Gate blocks: the target status category. */
  note?: string;
  /** Rebuilt from the alert store rather than logged when it happened. */
  rebuilt?: true;
};

export interface ActivityStore {
  append(e: ActivityEvent): Promise<void>;
  /** Events with from <= at <= to (ISO), oldest first. */
  list(from?: string, to?: string): Promise<ActivityEvent[]>;
}

export class MemoryActivityStore implements ActivityStore {
  readonly events: ActivityEvent[] = [];
  async append(e: ActivityEvent) {
    this.events.push(e);
  }
  async list(from = '', to = '￿') {
    return this.events.filter((e) => e.at >= from && e.at <= to).sort((a, b) => a.at.localeCompare(b.at));
  }
}

let seq = 0;
export function newEvent(e: Omit<ActivityEvent, 'id' | 'at'> & { at?: string }): ActivityEvent {
  const at = e.at ?? new Date().toISOString();
  const id = `${at}:${(seq++ % 1e6).toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return { ...e, id, at };
}

export const precedentIdsOf = (a: Pick<StoredAlert, 'precedentId' | 'supporting'>) =>
  [a.precedentId, ...(a.supporting ?? []).map((s) => s.precedentId)];

const RESOLUTION_EVENT: Partial<Record<StoredAlert['state'], ActivityType>> = {
  acknowledged: 'acknowledged', dismissed: 'dismissed', overridden: 'overridden',
};

/**
 * Logged events plus what the alert store proves happened: every alert was raised at its createdAt,
 * and its current resolution happened at resolution.at. Rebuilt events fill gaps only; a logged
 * event of the same kind for the same alert wins. Oldest first.
 */
export function withHistory(events: ActivityEvent[], alerts: StoredAlert[]): ActivityEvent[] {
  const has = new Set(events.map((e) => `${e.alertId}|${e.type}`));
  const hasAt = new Set(events.map((e) => `${e.alertId}|${e.type}|${e.at}`));
  const out = [...events];
  for (const a of alerts) {
    const base = { issueKey: a.issueKey, alertId: a.id, alertType: a.type, precedentIds: precedentIdsOf(a), rebuilt: true as const };
    if (!has.has(`${a.id}|alert-raised`)) out.push({ ...base, id: `rebuilt:${a.id}:raised`, at: a.createdAt, type: 'alert-raised' });
    const type = RESOLUTION_EVENT[a.state];
    const r = a.resolution;
    if (type && r && !hasAt.has(`${a.id}|${type}|${r.at}`) && !events.some((e) => e.alertId === a.id && e.type === type && e.at >= r.at)) {
      out.push({
        ...base, id: `rebuilt:${a.id}:${type}`, at: r.at, type, by: r.by,
        ...(r.name ? { name: r.name } : {}), ...(r.role ? { role: r.role } : {}),
        ...(type === 'overridden' ? { note: r.note, ...(r.reason ? { reason: r.reason } : {}) } : r.note ? { reason: r.note } : {}),
      });
    }
    if (a.signoff && !has.has(`${a.id}|signoff-requested`)) {
      out.push({ ...base, id: `rebuilt:${a.id}:signoff`, at: a.signoff.requestedAt, type: 'signoff-requested', by: a.signoff.requestedBy });
    }
  }
  return out.sort((x, y) => x.at.localeCompare(y.at) || x.id.localeCompare(y.id));
}

/** Months covered by a range, as key prefixes ("act:2026-12"), so a range read skips other months. */
/** Before the first event Never Twice could have logged. Reads with no start begin here. */
export const ACTIVITY_EPOCH = '2026-11-01T00:00:00.000Z';
const MAX_MONTHS = 240;

/**
 * Month key prefixes from `from` to `to`, inclusive. A range longer than 20 years keeps the most recent
 * months: dropping the newest ones (as an earlier version did, from a year-2000 default start) hid
 * every event logged after 2019, which only events with no rebuild from the alert store (gate blocks)
 * made visible.
 */
export function monthPrefixes(from: string, to: string, prefix = 'act:'): string[] {
  const out: string[] = [];
  const d = new Date(`${from.slice(0, 7)}-01T00:00:00.000Z`);
  const end = to.slice(0, 7);
  while (d.toISOString().slice(0, 7) <= end) {
    out.push(`${prefix}${d.toISOString().slice(0, 7)}`);
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return out.slice(-MAX_MONTHS);
}
