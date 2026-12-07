// Persists the BM25 index in key-value storage: one meta key (doc lengths, document frequencies)
// plus postings sharded by the term's first character. A check reads meta + the shards of its
// query terms; an ingest rewrites only the shards its changed terms live in.
//
// Updates are read-modify-write, so two ingests racing on the same shard can lose a posting.
// Every rescan (manual or nightly) rebuilds the whole index from the ledger, which heals that.
import type { Precedent } from '../shared/types';
import { Bm25Index, termsOf, type IndexMeta, type Postings } from './bm25';

export interface KeyValue {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
}

export type LedgerChange = { id: string; before?: Precedent; after?: Precedent };

const META = 'idx:meta';
const SHARDS = 'idx:shards'; // list of shard ids in use, so a rebuild can delete stale ones
export const shardOf = (term: string) => (/^[a-z0-9]/.test(term) ? term[0] : '_');
const shardKey = (s: string) => `idx:s:${s}`;

export class ShardedIndexStore {
  constructor(private kv: KeyValue) {}

  private async loadShards(shards: Iterable<string>): Promise<Postings> {
    const postings: Postings = {};
    const ids = [...new Set(shards)];
    const loaded = await Promise.all(ids.map((s) => this.kv.get<Postings>(shardKey(s))));
    for (const p of loaded) Object.assign(postings, p ?? {});
    return postings;
  }

  /** The index restricted to `terms`' postings, or null if no index has been built yet. */
  async loadFor(terms: Iterable<string>): Promise<Bm25Index | null> {
    const meta = await this.kv.get<IndexMeta>(META);
    if (!meta) return null;
    return new Bm25Index(meta, await this.loadShards([...terms].map(shardOf)));
  }

  async apply(changes: LedgerChange[]) {
    if (!changes.length) return;
    const terms = new Set<string>();
    for (const c of changes) for (const p of [c.before, c.after]) if (p) for (const t of termsOf(p).keys()) terms.add(t);
    const touched = new Set([...terms].map(shardOf));
    const meta = (await this.kv.get<IndexMeta>(META)) ?? { N: 0, totalLen: 0, docLen: {}, df: {} };
    const idx = new Bm25Index(meta, await this.loadShards(touched));
    for (const c of changes) {
      if (c.before) idx.remove(c.id, termsOf(c.before));
      if (c.after) idx.add(c.id, termsOf(c.after));
    }
    await this.write(idx, touched);
  }

  async rebuild(all: Precedent[]) {
    const idx = new Bm25Index();
    for (const p of all) idx.add(p.id, termsOf(p));
    const shards = new Set(Object.keys(idx.postings).map(shardOf));
    const previous = (await this.kv.get<string[]>(SHARDS)) ?? [];
    await Promise.all(previous.filter((s) => !shards.has(s)).map((s) => this.kv.delete(shardKey(s))));
    await this.write(idx, shards, true);
    return idx;
  }

  private async write(idx: Bm25Index, shards: Set<string>, replaceList = false) {
    const byShard = new Map<string, Postings>([...shards].map((s) => [s, {}]));
    for (const [t, p] of Object.entries(idx.postings)) {
      const s = shardOf(t);
      if (byShard.has(s) && Object.keys(p).length) byShard.get(s)![t] = p;
    }
    await Promise.all([...byShard].map(([s, p]) => this.kv.set(shardKey(s), p)));
    const known = replaceList ? new Set<string>() : new Set((await this.kv.get<string[]>(SHARDS)) ?? []);
    for (const s of shards) known.add(s);
    await this.kv.set(SHARDS, [...known].sort());
    await this.kv.set(META, idx.meta);
  }
}

export class MemoryKeyValue implements KeyValue {
  readonly data = new Map<string, unknown>();
  async get<T>(k: string) {
    const v = this.data.get(k);
    return v === undefined ? undefined : (structuredClone(v) as T);
  }
  async set<T>(k: string, v: T) {
    this.data.set(k, structuredClone(v));
  }
  async delete(k: string) {
    this.data.delete(k);
  }
}
