// AlertStore on the `alert` custom entity (index by-issue) and the plain-KVS adapter for the BM25 index.
import { kvs } from '@forge/kvs';
import type { AlertStore, StoredAlert } from '../alerts/service';
import type { KeyValue } from '../engine/indexStore';

type AlertEntity = { issueKey: string; state: string; createdAt: string; doc: StoredAlert };
const entity = () => kvs.entity<AlertEntity>('alert');

export class KvsAlertStore implements AlertStore {
  async listByIssue(issueKey: string) {
    const out: StoredAlert[] = [];
    let cursor: string | undefined;
    do {
      let q = entity().query().index('by-issue', { partition: [issueKey] }).limit(100);
      if (cursor) q = q.cursor(cursor);
      const page = await q.getMany();
      out.push(...page.results.map((r) => r.value.doc));
      cursor = page.nextCursor;
    } while (cursor);
    return out;
  }
  /** Every alert, via the built-in key index, for HQ stats. Fine at hackathon-to-team scale. */
  async listAll() {
    const out: StoredAlert[] = [];
    let cursor: string | undefined;
    do {
      let q = entity().query().index('by-key').limit(100);
      if (cursor) q = q.cursor(cursor);
      const page = await q.getMany();
      out.push(...page.results.map((r) => r.value.doc));
      cursor = page.nextCursor;
    } while (cursor);
    return out;
  }
  async get(id: string) {
    return (await entity().get(id))?.doc;
  }
  async put(a: StoredAlert) {
    await entity().set(a.id, { issueKey: a.issueKey, state: a.state, createdAt: a.createdAt, doc: a });
  }
  async delete(id: string) {
    await entity().delete(id);
  }
}

export const forgeKeyValue: KeyValue = {
  get: <T>(k: string) => kvs.get<T>(k),
  set: <T>(k: string, v: T) => kvs.set<T>(k, v),
  delete: (k: string) => kvs.delete(k),
};
