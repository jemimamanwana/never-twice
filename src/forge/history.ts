// What the person asking may see of the alert and activity history. Shared by HQ's resolvers and
// the prepare-evidence action, so a Rovo answer never shows more than HQ would.
import api, { route } from '@forge/api';
import { withHistory, type ActivityEvent } from '../activity/log';
import { activityStore } from './activity';
import { ledgerStore } from './app';
import { userVisibility } from './asUser';
import { KvsAlertStore } from './kvsAlerts';

/** Can the viewer open this issue? Cached per call; fails closed. */
export function issueVisibility() {
  const cache = new Map<string, Promise<boolean>>();
  return (key: string) => {
    if (!cache.has(key)) {
      cache.set(key, api.asUser().requestJira(route`/rest/api/3/issue/${key}?fields=summary`).then((r) => r.ok, () => false));
    }
    return cache.get(key)!;
  };
}

/** Precedents, alerts and events the viewer can open. */
export async function visibleHistory() {
  const [alerts, all, logged] = await Promise.all([new KvsAlertStore().listAll(), ledgerStore().listAll(), activityStore().list()]);
  const canSee = issueVisibility();
  const keys = [...new Set([...alerts.map((a) => a.issueKey), ...logged.map((e) => e.issueKey)])];
  const ok = new Set((await Promise.all(keys.map(async (k) => ((await canSee(k)) ? k : null)))).filter((k): k is string => !!k));
  const precedents = await userVisibility()(all);
  const seen = new Set(precedents.map((p) => p.id));
  const shownAlerts = alerts.filter((a) => ok.has(a.issueKey));
  const events = withHistory(logged.filter((e) => ok.has(e.issueKey)), shownAlerts)
    .map((e): ActivityEvent => ({ ...e, precedentIds: e.precedentIds.filter((id) => seen.has(id)) }))
    .filter((e) => e.precedentIds.length);
  return { precedents, alerts: shownAlerts, events };
}

export async function myName(): Promise<string | undefined> {
  const me = await api.asUser().requestJira(route`/rest/api/3/myself`);
  return me.ok ? (await me.json()).displayName : undefined;
}
