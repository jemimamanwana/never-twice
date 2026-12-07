// Records every write that goes through the ledger, so the BM25 index can be updated afterwards
// without the ingest code knowing about it. `before` is read once per id, on its first write.
import type { LedgerChange } from '../engine/indexStore';
import type { Precedent } from '../shared/types';
import type { LedgerStore } from './store';

export class IndexingStore implements LedgerStore {
  private changes = new Map<string, LedgerChange>();
  constructor(private inner: LedgerStore) {}

  get(id: string) {
    return this.inner.get(id);
  }
  listBySource(k: string) {
    return this.inner.listBySource(k);
  }
  listByDocRef(d: string) {
    return this.inner.listByDocRef(d);
  }
  listBySupersedesDoc(d: string) {
    return this.inner.listBySupersedesDoc(d);
  }

  private async track(id: string) {
    let c = this.changes.get(id);
    if (!c) this.changes.set(id, (c = { id, before: await this.inner.get(id) }));
    return c;
  }
  async put(p: Precedent) {
    (await this.track(p.id)).after = structuredClone(p);
    await this.inner.put(p);
  }
  async delete(id: string) {
    (await this.track(id)).after = undefined;
    await this.inner.delete(id);
  }

  /** Changes since the last call; a write that ended where it started is dropped. */
  takeChanges(): LedgerChange[] {
    const out = [...this.changes.values()].filter((c) => c.before || c.after);
    this.changes.clear();
    return out;
  }
}
