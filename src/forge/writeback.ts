// Writing back into Jira after a check: the "Repeat risk" field, the comment when a guardrail fires,
// and a Realtime ping so open panels, HQ and the Incident Desk refresh. Each step is best effort:
// a failed write-back never fails the check or the action that caused it (house rule: Never Twice
// never blocks work because of its own failure).
import api, { getAppContext, route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { publishGlobal } from '@forge/realtime';
import { sha } from '../ingest/candidate';
import type { RepeatRisk } from '../writeback/risk';

export const RISK_FIELD_MODULE = 'repeat-risk';
const FIELD_ID_KEY = 'risk-field:id';
const riskKey = (issueKey: string) => `risk:${issueKey}`;
const postedKey = (alertId: string) => `commented:${alertId}`;

/**
 * Global channel, because triggers have no UI context to scope a channel to. Anyone with access to the
 * installation could subscribe, so the payload carries no data: only an opaque hash of the issue key.
 * Every subscriber refetches through its own permission-checked resolver.
 */
export const LIVE_CHANNEL = 'never-twice:changes';
export const liveKeyOf = (issueKey: string) => sha(`live:${issueKey}`, 12);

export async function announce(issueKey: string) {
  try {
    const r = await publishGlobal(LIVE_CHANNEL, { issue: liveKeyOf(issueKey), at: Date.now() });
    if (r?.errors?.length) console.warn('realtime publish failed', JSON.stringify(r.errors).slice(0, 200));
  } catch (e) {
    console.warn('realtime publish failed', String(e).slice(0, 200));
  }
}

/** customfield_NNNNN of our own jira:customField, found once by its module id and cached. */
async function riskFieldId(): Promise<string | null> {
  const cached = await kvs.get<string>(FIELD_ID_KEY);
  if (cached) return cached;
  const ctx = getAppContext();
  const type = `ari:cloud:ecosystem::extension/${ctx.appAri.appId}/${ctx.environmentAri.environmentId}/static/${RISK_FIELD_MODULE}`;
  const res = await api.asApp().requestJira(route`/rest/api/3/field`, { headers: { Accept: 'application/json' } });
  if (!res.ok) return null;
  const field = ((await res.json()) as any[]).find((f) => f?.schema?.custom === type);
  if (!field?.id) return null;
  await kvs.set(FIELD_ID_KEY, String(field.id));
  return String(field.id);
}

/** Writes the field only when the value changed, so a panel refresh doesn't touch the issue. */
export async function setRepeatRisk(issueKey: string, issueId: string | number | undefined, value: RepeatRisk) {
  try {
    if (issueId === undefined || (await kvs.get<string>(riskKey(issueKey))) === value) return;
    const fieldId = await riskFieldId();
    if (!fieldId) return console.warn('repeat risk: field not found');
    const res = await api.asApp().requestJira(route`/rest/api/3/app/field/${fieldId}/value`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ updates: [{ issueIds: [Number(issueId)], value }] }),
    });
    if (res.status === 404) await kvs.delete(FIELD_ID_KEY); // a stale cached id: look it up again next time
    if (!res.ok) return console.warn(`repeat risk ${issueKey}: ${res.status}`);
    await kvs.set(riskKey(issueKey), value);
  } catch (e) {
    console.warn(`repeat risk ${issueKey} failed`, String(e).slice(0, 200));
  }
}

/** Alerts we already commented on, so a re-check, or an alert that comes back, never posts twice. */
export async function notYetCommented(alertIds: string[]) {
  const seen = await Promise.all(alertIds.map((id) => kvs.get(postedKey(id))));
  return alertIds.filter((_, i) => !seen[i]);
}

/** Posted as the app: no user is behind a trigger, and the comment is Never Twice's own voice. */
export async function postGuardrailComment(issueKey: string, body: object, alertIds: string[]) {
  try {
    // Marked first: a retry after a timeout must not post a second copy.
    await Promise.all(alertIds.map((id) => kvs.set(postedKey(id), new Date().toISOString())));
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ body }),
    });
    if (!res.ok) console.warn(`guardrail comment ${issueKey}: ${res.status}`);
  } catch (e) {
    console.warn(`guardrail comment ${issueKey} failed`, String(e).slice(0, 200));
  }
}

/** Demo reset only: forget what was written back for these alerts, so a fresh check writes it again. */
export async function forgetWriteBack(issueKey: string, alertIds: string[]) {
  await Promise.all([kvs.delete(riskKey(issueKey)), ...alertIds.map((id) => kvs.delete(postedKey(id)))]);
}
