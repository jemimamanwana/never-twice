// Shared setup for the engine tests and the eval script: the seed ledger, indexed the way
// production indexes it (through the sharded store), and work items for the eval cases.
import type { EvalCase } from '../../scripts/seed/eval';
import { issues } from '../../scripts/seed/issues';
import type { EngineDeps, WorkItem } from '../../src/engine/engine';
import { MemoryKeyValue, ShardedIndexStore } from '../../src/engine/indexStore';
import { extractConfluencePage } from '../../src/ingest/confluence';
import { extractJiraIssue } from '../../src/ingest/jira';
import { upsertSource } from '../../src/ledger/ingest';
import { IndexingStore } from '../../src/ledger/indexingStore';
import { MemoryStore } from '../../src/ledger/store';
import { allSeedIssues, seedPages } from './seed';

export async function seedLedger() {
  const ledger = new MemoryStore();
  const indexing = new IndexingStore(ledger);
  for (const pg of seedPages()) await upsertSource(indexing, `confluence:${pg.id}`, extractConfluencePage(pg), '2026-12-06T10:00:00.000Z');
  for (const { issue, comments } of allSeedIssues()) await upsertSource(indexing, `jira:${issue.key}`, extractJiraIssue(issue, comments), '2026-12-06T10:00:00.000Z');
  const kv = new MemoryKeyValue();
  const index = new ShardedIndexStore(kv);
  await index.apply(indexing.takeChanges());
  const deps: EngineDeps = { loadIndex: (t) => index.loadFor(t), getPrecedent: (id) => ledger.get(id) };
  return { ledger, index, kv, deps };
}

/** Seed issues keep their PAY key so their own comments don't alert on them. */
export function workItem(c: EvalCase): WorkItem {
  const n = issues.findIndex((s) => s.id === c.id);
  return {
    key: n >= 0 ? `PAY-${n + 1}` : c.id.toUpperCase(),
    projectKey: 'PAY',
    summary: c.summary,
    description: c.description,
    labels: [],
    components: [c.component],
    linkedIssueKeys: [],
  };
}

/** "Now" for the eval: a fixed date, so recency scores don't drift as the calendar moves. */
export const EVAL_NOW = new Date('2026-12-07T00:00:00.000Z');
