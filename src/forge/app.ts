// Wires the platform-free core (ingest, ledger, engine, alerts) to Forge storage and product APIs.
import { kvs } from '@forge/kvs';
import { reconcile, type StoredAlert } from '../alerts/service';
import { checkWorkItem, type EngineDeps } from '../engine/engine';
import { ShardedIndexStore } from '../engine/indexStore';
import { DEFAULT_SETTINGS, parseSettings, type EngineSettings } from '../engine/settings';
import { workItemFromApi } from '../ingest/api';
import type { AtlassianClient } from '../ingest/sources';
import { IndexingStore } from '../ledger/indexingStore';
import { forgeClient } from './client';
import { forgeKeyValue, KvsAlertStore } from './kvsAlerts';
import { KvsLedgerStore } from './kvsStore';

const SETTINGS_KEY = 'settings';

export const ledgerStore = () => new KvsLedgerStore();
export const indexStore = () => new ShardedIndexStore(forgeKeyValue);
export const alertStore = () => new KvsAlertStore();

export async function loadSettings(): Promise<EngineSettings> {
  try {
    return parseSettings(await kvs.get(SETTINGS_KEY));
  } catch {
    return DEFAULT_SETTINGS; // a bad stored value must never stop alerts
  }
}

export async function saveSettings(input: unknown) {
  const s = parseSettings(input);
  await kvs.set(SETTINGS_KEY, s);
  return s;
}

/** Runs ledger writes through an IndexingStore and applies the resulting changes to the BM25 index. */
export async function withIndexing<T>(fn: (store: IndexingStore) => Promise<T>): Promise<T> {
  const store = new IndexingStore(ledgerStore());
  const out = await fn(store);
  await indexStore().apply(store.takeChanges());
  return out;
}

/** Index rebuilt from the ledger: after every rescan, and the first time anything needs it. */
export async function rebuildIndex() {
  const all = await ledgerStore().listAll();
  await indexStore().rebuild(all);
  return all.length;
}

export function makeEngineDeps(): EngineDeps {
  const ledger = ledgerStore();
  const index = indexStore();
  return {
    async loadIndex(terms) {
      const idx = await index.loadFor(terms);
      if (idx) return idx;
      // Installed before the index existed (or storage was wiped): build it once from the ledger.
      await rebuildIndex();
      return index.loadFor(terms);
    },
    getPrecedent: (id) => ledger.get(id),
  };
}

/** Checks an issue against the ledger and stores the resulting alerts. Null if the issue can't be read. */
export async function checkIssue(issueKey: string, client: AtlassianClient = forgeClient()): Promise<StoredAlert[] | null> {
  const json = await client.getIssue(issueKey);
  if (!json) return null;
  const matches = await checkWorkItem(workItemFromApi(json), makeEngineDeps(), await loadSettings());
  return reconcile(alertStore(), issueKey, matches);
}
