import type { Precedent } from '../shared/types';

/**
 * Persistence boundary for the Decision Ledger. The Forge implementation sits on custom
 * entities (`precedent` entity, indexes on sourceKey / docRef); tests use MemoryStore.
 */
export interface LedgerStore {
  get(id: string): Promise<Precedent | undefined>;
  put(p: Precedent): Promise<void>;
  delete(id: string): Promise<void>;
  /** All precedents extracted from one page or issue (`confluence:<id>`, `jira:<key>`). */
  listBySource(sourceKey: string): Promise<Precedent[]>;
  /** All precedents belonging to a document reference such as "ADR-011". */
  listByDocRef(docRef: string): Promise<Precedent[]>;
  /** Precedents whose content says they supersede `docRef` (lets an older ADR ingested later get linked). */
  listBySupersedesDoc(docRef: string): Promise<Precedent[]>;
}

export const sourceKeyOf = (p: Pick<Precedent, 'source'>) => p.source.id.split('#')[0];

export class MemoryStore implements LedgerStore {
  readonly items = new Map<string, Precedent>();
  async get(id: string) {
    return this.items.get(id);
  }
  async put(p: Precedent) {
    this.items.set(p.id, structuredClone(p));
  }
  async delete(id: string) {
    this.items.delete(id);
  }
  async listBySource(sourceKey: string) {
    return [...this.items.values()].filter((p) => sourceKeyOf(p) === sourceKey);
  }
  async listByDocRef(docRef: string) {
    return [...this.items.values()].filter((p) => p.docRef === docRef);
  }
  async listBySupersedesDoc(docRef: string) {
    return [...this.items.values()].filter((p) => p.supersedesRef?.doc === docRef);
  }
}
