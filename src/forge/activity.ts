// Activity log on plain KVS keys, one key per event: act:<ISO time>:<suffix>. Keys sort by time, and a
// range read only queries the months it covers (beginsWith is the only KVS key filter; 20 per page).
import { kvs, WhereConditions } from '@forge/kvs';
import { announce } from './writeback';
import { ACTIVITY_EPOCH, monthPrefixes, type ActivityEvent, type ActivityStore } from '../activity/log';

const PREFIX = 'act:';
const MAX_EVENTS = 5000; // a ceiling for one read; at hackathon scale the log is far smaller

export class KvsActivityStore implements ActivityStore {
  async append(e: ActivityEvent) {
    await kvs.set(`${PREFIX}${e.id}`, e);
  }

  async list(from = ACTIVITY_EPOCH, to = new Date().toISOString()) {
    const out: ActivityEvent[] = [];
    for (const prefix of monthPrefixes(from, to, PREFIX)) {
      let cursor: string | undefined;
      do {
        let q = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(20);
        if (cursor) q = q.cursor(cursor);
        const page = await q.getMany<ActivityEvent>();
        for (const r of page.results) if (r.value.at >= from && r.value.at <= to) out.push(r.value);
        cursor = page.nextCursor;
      } while (cursor && out.length < MAX_EVENTS);
    }
    return out.sort((a, b) => a.at.localeCompare(b.at));
  }
}

export const activityStore = () => new KvsActivityStore();

/** Logging never breaks the action it records: a lost event is rebuilt from the alert store later. */
export async function logActivity(e: ActivityEvent) {
  try {
    await activityStore().append(e);
  } catch (err) {
    console.error('activity log write failed', err);
  }
  // Sign-offs, overrides and gate blocks change what HQ and the Incident Desk show.
  if (e.type !== 'alert-raised') await announce(e.issueKey);
}
