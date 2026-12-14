// Wires the platform-free core (ingest, ledger, engine, alerts) to Forge storage and product APIs.
import { kvs } from '@forge/kvs';
import { reconcile, type StoredAlert } from '../alerts/service';
import { checkWorkItem, type EngineDeps } from '../engine/engine';
import { ShardedIndexStore } from '../engine/indexStore';
import { DEFAULT_SETTINGS, parseSettings, type EngineSettings } from '../engine/settings';
import { workItemFromApi } from '../ingest/api';
import { mergeGuardrails } from '../ingest/guardrail';
import { DEFAULT_SCOPE, parseScope, type IngestScope } from '../ingest/scope';
import { parseApprovers, type Approver } from '../signoff/policy';
import type { Guardrail, Precedent } from '../shared/types';
import type { AtlassianClient } from '../ingest/sources';
import { IndexingStore } from '../ledger/indexingStore';
import { forgeClient } from './client';
import { forgeKeyValue, KvsAlertStore } from './kvsAlerts';
import { KvsLedgerStore } from './kvsStore';

const SETTINGS_KEY = 'settings';
const SCOPE_KEY = 'ingest-scope';
const APPROVERS_KEY = 'approvers';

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

/** Spaces and projects Precedent reads. Never stored means the defaults (KPENG, PAY). */
export async function loadScope(): Promise<IngestScope> {
  try {
    return parseScope(await kvs.get(SCOPE_KEY));
  } catch {
    // A bad stored value falls back to the narrow default, never to "read everything".
    return { ...DEFAULT_SCOPE };
  }
}

export async function saveScope(input: unknown) {
  const s = parseScope(input);
  await kvs.set(SCOPE_KEY, s);
  return s;
}

/** Who can sign off sev-1 guardrails. Empty (the default) means anyone can, with a reason. */
export async function loadApprovers(): Promise<Approver[]> {
  try {
    return parseApprovers((await kvs.get(APPROVERS_KEY)) ?? []);
  } catch {
    return []; // a bad stored list must not lock everyone out
  }
}

export async function saveApprovers(input: unknown) {
  const list = parseApprovers(input);
  await kvs.set(APPROVERS_KEY, list);
  return list;
}

/** The guardrail behind an alert: its lead precedent and supporting evidence, merged (postmortem + issue). */
export async function alertGuardrail(a: Pick<StoredAlert, 'precedentId' | 'supporting'>, get: (id: string) => Promise<Precedent | undefined> = (id) => ledgerStore().get(id)): Promise<Guardrail | undefined> {
  const ps = await Promise.all([a.precedentId, ...(a.supporting ?? []).map((s) => s.precedentId)].map(get));
  return mergeGuardrails(ps.map((p) => p?.guardrail));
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
