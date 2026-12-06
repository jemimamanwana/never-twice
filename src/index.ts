// Forge entry points. Handlers named in manifest.yml as index.<export>.
import { Queue, type AsyncEvent } from '@forge/events';
import { kvs } from '@forge/kvs';
import Resolver from '@forge/resolver';
import { forgeClient } from './forge/client';
import { KvsLedgerStore } from './forge/kvsStore';
import { ingestConfluencePage, ingestJiraIssue, rescanAll } from './ingest/sources';
import { sourceKeyOf } from './ledger/store';

const RESCAN_QUEUE = 'rescan-queue';
const STATUS_KEY = 'rescan:status';

type RescanStatus = {
  state: 'queued' | 'running' | 'done' | 'failed';
  trigger: 'manual' | 'scheduled';
  queuedAt?: string; startedAt?: string; finishedAt?: string;
  totals?: Awaited<ReturnType<typeof rescanAll>>;
  error?: string;
};

const setStatus = (s: RescanStatus) => kvs.set(STATUS_KEY, s);

// ---------- triggers ----------

/**
 * Self-generated events are dropped twice: `filter.ignoreSelf` in the manifest, and here,
 * because the docs say ignoreSelf only covers Jira events today. Without the check a future
 * write by the app (auto-generated ADR pages) could loop through ingestion.
 */
const isSelf = (event: any) => event?.selfGenerated === true;

export async function onJiraEvent(event: any) {
  if (isSelf(event)) return;
  const key: string | undefined = event?.issue?.key;
  if (!key) return;
  const r = await ingestJiraIssue(forgeClient(), new KvsLedgerStore(), key);
  console.log(`jira ${event.eventType} ${key}`, JSON.stringify(r));
}

export async function onConfluenceEvent(event: any) {
  if (isSelf(event)) return;
  const content = event?.content;
  if (!content?.id || (content.type && content.type !== 'page')) return;
  const r = await ingestConfluencePage(forgeClient(), new KvsLedgerStore(), String(content.id));
  console.log(`confluence ${event.eventType} ${content.id}`, JSON.stringify(r));
}

// ---------- rescan ----------

async function runRescan(trigger: RescanStatus['trigger']) {
  const startedAt = new Date().toISOString();
  await setStatus({ state: 'running', trigger, startedAt });
  try {
    const totals = await rescanAll(forgeClient(), new KvsLedgerStore(), {
      onProgress: (t) => setStatus({ state: 'running', trigger, startedAt, totals: t }),
    });
    await setStatus({ state: 'done', trigger, startedAt, finishedAt: new Date().toISOString(), totals });
    console.log('rescan done', JSON.stringify(totals));
  } catch (e) {
    await setStatus({ state: 'failed', trigger, startedAt, finishedAt: new Date().toISOString(), error: String(e) });
    throw e;
  }
}

/** Queue consumer (timeoutSeconds 900): the manual Rescan button lands here. */
export async function rescanConsumer(event: AsyncEvent<{ trigger: RescanStatus['trigger'] }>) {
  await runRescan(event.body?.trigger ?? 'manual');
}

/** scheduledTrigger, daily. */
export async function rescan() {
  await runRescan('scheduled');
}

// ---------- resolver (Custom UI) ----------

const resolver = new Resolver();

resolver.define('getLedgerStats', async () => {
  const all = await new KvsLedgerStore().listAll();
  const count = (f: (p: (typeof all)[number]) => string) =>
    all.reduce<Record<string, number>>((m, p) => ((m[f(p)] = (m[f(p)] ?? 0) + 1), m), {});
  return {
    total: all.length,
    byKind: count((p) => p.kind),
    byStatus: count((p) => p.status),
    bySourceType: count((p) => p.source.type),
    bySource: count((p) => (p.source.type === 'confluence' ? `space:${p.scope.spaceKeys[0] ?? '?'}` : `project:${p.scope.projectKeys[0] ?? '?'}`)),
    sources: new Set(all.map(sourceKeyOf)).size,
    status: (await kvs.get<RescanStatus>(STATUS_KEY)) ?? null,
  };
});

resolver.define('startRescan', async (req) => {
  // Rescan is an admin action: only the settings page (jira:adminPage) may start one.
  if (req.context.moduleKey !== 'precedent-settings') throw new Error('Rescan is only available on the admin page');
  const current = await kvs.get<RescanStatus>(STATUS_KEY);
  // A consumer killed at its 900 s timeout never writes 'failed', so a stale run doesn't block a new one.
  const since = Date.parse(current?.startedAt ?? current?.queuedAt ?? '') || 0;
  const busy = (current?.state === 'queued' || current?.state === 'running') && Date.now() - since < 20 * 60_000;
  if (busy) return current;
  const status: RescanStatus = { state: 'queued', trigger: 'manual', queuedAt: new Date().toISOString() };
  await setStatus(status);
  await new Queue({ key: RESCAN_QUEUE }).push({ body: { trigger: 'manual' } });
  return status;
});

export const handler = resolver.getDefinitions();
