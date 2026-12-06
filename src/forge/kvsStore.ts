// LedgerStore on Forge custom entities. Index names match manifest.yml (app.storage.entities).
import { kvs, WhereConditions } from '@forge/kvs';
import { fromEntity, PRECEDENT_ENTITY, toEntity, type PrecedentEntity } from '../ledger/entity';
import type { LedgerStore } from '../ledger/store';
import type { Precedent } from '../shared/types';

const entity = () => kvs.entity<PrecedentEntity>(PRECEDENT_ENTITY);

/** Follows cursors until the index is exhausted. Queries return at most 100 per page. */
async function all(build: () => ReturnType<ReturnType<ReturnType<typeof entity>['query']>['index']>): Promise<Precedent[]> {
  const out: Precedent[] = [];
  let cursor: string | undefined;
  do {
    let q = build().limit(100);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany();
    out.push(...page.results.map((r) => fromEntity(r.value)));
    cursor = page.nextCursor;
  } while (cursor);
  return out;
}

export class KvsLedgerStore implements LedgerStore {
  async get(id: string) {
    const e = await entity().get(id);
    return e ? fromEntity(e) : undefined;
  }
  async put(p: Precedent) {
    await entity().set(p.id, toEntity(p));
  }
  async delete(id: string) {
    await entity().delete(id);
  }
  listBySource(sourceKey: string) {
    return all(() => entity().query().index('by-source', { partition: [sourceKey] }));
  }
  listByDocRef(docRef: string) {
    return all(() => entity().query().index('by-doc', { partition: [docRef] }));
  }
  listBySupersedesDoc(docRef: string) {
    return all(() => entity().query().index('by-supersedes', { partition: [docRef] }));
  }
  /** Every precedent, via the built-in key index. Fine at ledger scale (hundreds to low thousands). */
  listAll() {
    return all(() => entity().query().index('by-key'));
  }
  listByKindStatus(kind: string, status: string, since?: string) {
    return all(() => {
      const q = entity().query().index('by-kind-status', { partition: [kind, status] });
      return since ? q.where(WhereConditions.greaterThanEqualTo(since)) : q;
    });
  }
}
