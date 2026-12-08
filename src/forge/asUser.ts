// Reads made as the person asking. The ledger is app-wide (ingested as the app), so anything shown to
// a person, in the panel or in Rovo, is first checked against what they can open themselves.
import api, { route } from '@forge/api';
import { sourceKeyOf } from '../ledger/store';
import { JIRA_FIELDS } from '../ingest/sources';
import type { Precedent } from '../shared/types';

async function okAsUser(product: 'jira' | 'confluence', path: ReturnType<typeof route>) {
  const u = api.asUser();
  const res = product === 'jira' ? await u.requestJira(path) : await u.requestConfluence(path);
  return res.ok;
}

/** Can the current user open this source? `manual:chat` decisions have no source page and are visible to all. */
async function canOpen(sourceKey: string): Promise<boolean> {
  const [kind, id] = [sourceKey.slice(0, sourceKey.indexOf(':')), sourceKey.slice(sourceKey.indexOf(':') + 1)];
  if (kind === 'confluence') return okAsUser('confluence', route`/wiki/api/v2/pages/${id}`);
  if ((kind === 'jira' || kind === 'manual') && id !== 'chat') return okAsUser('jira', route`/rest/api/3/issue/${id}?fields=summary`);
  return kind === 'manual';
}

/**
 * Filters precedents to those whose source the user can open. One check per source page or issue,
 * cached for the lifetime of the returned function (one invocation). Fails closed: an error hides.
 */
export function userVisibility() {
  const cache = new Map<string, Promise<boolean>>();
  return async (ps: Precedent[]) => {
    const keys = [...new Set(ps.map(sourceKeyOf))];
    for (const k of keys) if (!cache.has(k)) cache.set(k, canOpen(k).catch(() => false));
    const ok = new Map(await Promise.all(keys.map(async (k) => [k, await cache.get(k)!] as const)));
    return ps.filter((p) => ok.get(sourceKeyOf(p)));
  };
}

/** The issue as the user sees it, or null if it doesn't exist or they can't. */
export async function issueAsUser(key: string): Promise<any | null> {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${key}?fields=${JIRA_FIELDS}`);
  return res.ok ? res.json() : null;
}

export async function commentsAsUser(key: string): Promise<any[]> {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${key}/comment?maxResults=50`);
  return res.ok ? ((await res.json()).comments ?? []) : [];
}
