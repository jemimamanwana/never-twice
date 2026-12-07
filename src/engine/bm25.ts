// BM25 over precedent title + statement. Kept as plain records so it serialises straight into
// KVS shards (see indexStore.ts) and loads partially: a check only needs the shards of its query terms.
import { tokenize } from '../shared/text';
import type { Precedent } from '../shared/types';

const K1 = 1.2;
const B = 0.75;

export type TermFreqs = Map<string, number>;

/** What gets indexed. The rationale is left out: it is long and would dilute the rule itself. */
export function termsOf(p: Pick<Precedent, 'title' | 'statement'>): TermFreqs {
  const tf: TermFreqs = new Map();
  for (const t of tokenize(`${p.title} ${p.statement}`)) tf.set(t, (tf.get(t) ?? 0) + 1);
  return tf;
}

export type IndexMeta = { N: number; totalLen: number; docLen: Record<string, number>; df: Record<string, number> };
export type Postings = Record<string, Record<string, number>>; // term -> precedent id -> tf

export class Bm25Index {
  constructor(
    readonly meta: IndexMeta = { N: 0, totalLen: 0, docLen: {}, df: {} },
    /** May hold only some terms' postings (a partial load); scoring only touches the query's terms. */
    readonly postings: Postings = {},
  ) {}

  has(id: string) {
    return id in this.meta.docLen;
  }

  add(id: string, tf: TermFreqs) {
    if (this.has(id)) this.remove(id, tf);
    const len = [...tf.values()].reduce((a, b) => a + b, 0);
    this.meta.docLen[id] = len;
    this.meta.N++;
    this.meta.totalLen += len;
    for (const [t, n] of tf) {
      (this.postings[t] ??= {})[id] = n;
      this.meta.df[t] = (this.meta.df[t] ?? 0) + 1;
    }
  }

  /** `tf` must be the terms the doc was indexed with (the stored precedent before the change). */
  remove(id: string, tf: TermFreqs) {
    if (!this.has(id)) return;
    this.meta.N--;
    this.meta.totalLen -= this.meta.docLen[id];
    delete this.meta.docLen[id];
    for (const t of tf.keys()) {
      const p = this.postings[t];
      if (p && id in p) delete p[id];
      if (this.meta.df[t] && --this.meta.df[t] <= 0) delete this.meta.df[t];
    }
  }

  idf(t: string) {
    const df = this.meta.df[t] ?? 0;
    return Math.log(1 + (this.meta.N - df + 0.5) / (df + 0.5));
  }

  private termScore(t: string, tf: number, dl: number) {
    const avgdl = this.meta.totalLen / Math.max(this.meta.N, 1) || 1;
    return (this.idf(t) * tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * dl) / avgdl));
  }

  /** Raw BM25 for every doc sharing a term with the query, plus which query terms matched. */
  search(query: Set<string>): Map<string, { raw: number; matched: string[] }> {
    const out = new Map<string, { raw: number; matched: string[] }>();
    for (const t of query) {
      for (const [id, tf] of Object.entries(this.postings[t] ?? {})) {
        const dl = this.meta.docLen[id];
        if (dl === undefined) continue;
        const hit = out.get(id) ?? { raw: 0, matched: [] };
        hit.raw += this.termScore(t, tf, dl);
        hit.matched.push(t);
        out.set(id, hit);
      }
    }
    return out;
  }

  /**
   * The score the doc would get against a query containing all of its own terms: the ceiling for
   * `search`. raw / selfScore is "how much of what this precedent is about appears in the issue", in 0..1.
   */
  selfScore(id: string, tf: TermFreqs) {
    const dl = this.meta.docLen[id] ?? [...tf.values()].reduce((a, b) => a + b, 0);
    let s = 0;
    for (const [t, n] of tf) s += this.termScore(t, n, dl);
    return s;
  }
}

export function buildIndex(precedents: Precedent[]): Bm25Index {
  const idx = new Bm25Index();
  for (const p of precedents) idx.add(p.id, termsOf(p));
  return idx;
}
