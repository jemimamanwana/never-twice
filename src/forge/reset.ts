// "Reset for another take" on Forge. DEVELOPMENT ONLY: refuses unless NT_DEMO_RESET is "on" (set with
// `forge variables set -e development NT_DEMO_RESET on`; never set in production). See src/demo/reset.ts.
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { isGeneratedPage } from '../adr/page';
import { DEMO_ISSUES, planRestore, resetEnabled } from '../demo/reset';
import { isSignoffComment } from '../signoff/comment';
import { isGuardrailComment } from '../writeback/comment';
import { alertStore, checkIssue, ledgerStore, rebuildIndex } from './app';
import { forgeClient } from './client';
import { forgeDemoClient } from './demo';
import { forgetWriteBack } from './writeback';

export const RESET_STATUS_KEY = 'reset:status';
export type ResetStatus = {
  state: 'queued' | 'running' | 'done' | 'failed';
  startedAt: string; finishedAt?: string;
  summary?: { decisionsRemoved: number; restored: string[]; pagesDeleted: number; issues: Record<string, string[]> };
  error?: string;
};

export const demoResetEnabled = () => resetEnabled(process.env.NT_DEMO_RESET);

async function deleteOurComments(key: string) {
  let n = 0;
  for (const c of await forgeClient().getComments(key)) {
    const text = JSON.stringify(c?.body ?? '');
    if (!isGuardrailComment(text) && !isSignoffComment(text)) continue;
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${key}/comment/${String(c.id)}`, { method: 'DELETE' });
    if (res.ok) n++;
  }
  return n;
}

/** Deletes ADR pages Never Twice generated, and only those: their body carries the generated-page marker. */
export async function deleteGeneratedPages(ids: string[]) {
  let n = 0;
  for (const id of ids) {
    const page = await forgeClient().getPage(id);
    if (!page || !isGeneratedPage(JSON.stringify(page.body ?? ''))) continue;
    await forgeDemoClient().deletePage(id);
    n++;
  }
  return n;
}

/** Back to a "To Do" status, if the workflow has a transition there. The gate only guards In Progress and Done. */
async function backToDo(key: string) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${key}/transitions`, { headers: { Accept: 'application/json' } });
  if (!res.ok) return false;
  const t = ((await res.json()).transitions as any[] | undefined)?.find((x) => x.to?.statusCategory?.key === 'new');
  if (!t) return false;
  const done = await api.asApp().requestJira(route`/rest/api/3/issue/${key}/transitions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ transition: { id: t.id } }),
  });
  return done.ok;
}

/** Undo overrides of the demo guardrails, then re-raise the demo work items' alerts from scratch. */
export async function runDemoReset(): Promise<NonNullable<ResetStatus['summary']>> {
  if (!demoResetEnabled()) throw new Error('Demo reset is off in this environment');
  const ledger = ledgerStore();
  const plan = planRestore(await ledger.listAll());

  const pagesDeleted = await deleteGeneratedPages(plan.pages);
  for (const p of plan.remove) await ledger.delete(p.id);
  for (const p of plan.restore) await ledger.put(p);
  await rebuildIndex();

  const issues: Record<string, string[]> = {};
  for (const key of DEMO_ISSUES) {
    const steps: string[] = [];
    const comments = await deleteOurComments(key).catch(() => 0);
    if (comments) steps.push(`${comments} Never Twice comment${comments === 1 ? '' : 's'} removed`);
    const alerts = await alertStore().listByIssue(key);
    for (const a of alerts) await alertStore().delete(a.id);
    await forgetWriteBack(key, alerts.map((a) => a.id));
    if (await backToDo(key).catch(() => false)) steps.push('moved back to To Do');
    const fresh = (await checkIssue(key)) ?? [];
    steps.push(`alerts: ${fresh.map((a) => `${a.type} ${a.state}`).join(', ') || 'none'}`);
    issues[key] = steps;
  }
  return {
    decisionsRemoved: plan.remove.length,
    restored: [...new Set(plan.restore.map((p) => p.docRef ?? p.title))],
    pagesDeleted, issues,
  };
}

export const saveResetStatus = (s: ResetStatus) => kvs.set(RESET_STATUS_KEY, s);
export const loadResetStatus = () => kvs.get<ResetStatus>(RESET_STATUS_KEY);
