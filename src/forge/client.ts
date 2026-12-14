// AtlassianClient on Forge product fetch, as the app (triggers and scheduled jobs have no user).
// requestJira/requestConfluence don't count as egress, so the app stays Runs on Atlassian.
import api, { route, type Route } from '@forge/api';
import { JIRA_FIELDS, type AtlassianClient } from '../ingest/sources';

type Product = 'jira' | 'confluence';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call(product: Product, path: Route, attempt = 0): Promise<any | null> {
  const app = api.asApp();
  const res = product === 'jira'
    ? await app.requestJira(path, { headers: { Accept: 'application/json' } })
    : await app.requestConfluence(path, { headers: { Accept: 'application/json' } });
  if (res.status === 429 && attempt < 4) {
    const wait = Number(res.headers.get('Retry-After')) * 1000 || 1000 * 2 ** attempt;
    await sleep(Math.min(wait, 10_000));
    return call(product, path, attempt + 1);
  }
  if (res.status === 404 || res.status === 403) return null; // deleted, or the app can't see it
  if (!res.ok) throw new Error(`${product} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

const cursorFrom = (next?: string) => (next ? new URL(next, 'https://x').searchParams.get('cursor') ?? undefined : undefined);

export function forgeClient(): AtlassianClient {
  let site: Promise<string> | undefined;
  const spaces = new Map<string, Promise<string>>();
  return {
    siteUrl: () => (site ??= call('jira', route`/rest/api/3/serverInfo`).then((j) => String(j.baseUrl).replace(/\/+$/, ''))),
    getPage: (id) => call('confluence', route`/wiki/api/v2/pages/${id}?body-format=atlas_doc_format`),
    async listPages(cursor, spaceIds) {
      // space-id takes a comma-separated list; route() encodes the values.
      const ids = spaceIds?.join(',');
      const j = ids
        ? cursor
          ? await call('confluence', route`/wiki/api/v2/pages?space-id=${ids}&body-format=atlas_doc_format&status=current&limit=25&cursor=${cursor}`)
          : await call('confluence', route`/wiki/api/v2/pages?space-id=${ids}&body-format=atlas_doc_format&status=current&limit=25`)
        : cursor
          ? await call('confluence', route`/wiki/api/v2/pages?body-format=atlas_doc_format&status=current&limit=25&cursor=${cursor}`)
          : await call('confluence', route`/wiki/api/v2/pages?body-format=atlas_doc_format&status=current&limit=25`);
      return { results: j?.results ?? [], cursor: cursorFrom(j?._links?.next) };
    },
    async spaceIdOf(key) {
      const j = await call('confluence', route`/wiki/api/v2/spaces?keys=${key}`);
      const id = j?.results?.[0]?.id;
      return id ? String(id) : null;
    },
    spaceKey(spaceId) {
      if (!spaces.has(spaceId)) spaces.set(spaceId, call('confluence', route`/wiki/api/v2/spaces/${spaceId}`).then((j) => j?.key ?? spaceId));
      return spaces.get(spaceId)!;
    },
    getIssue: (key) => call('jira', route`/rest/api/3/issue/${key}?fields=${JIRA_FIELDS}`),
    async getComments(key) {
      const out: any[] = [];
      for (let startAt = 0; ; ) {
        const j = await call('jira', route`/rest/api/3/issue/${key}/comment?maxResults=100&startAt=${String(startAt)}`);
        out.push(...(j?.comments ?? []));
        startAt += j?.comments?.length ?? 0;
        if (!j?.comments?.length || startAt >= (j.total ?? 0)) return out;
      }
    },
    async searchIssues(jql, nextPageToken) {
      const j = nextPageToken
        ? await call('jira', route`/rest/api/3/search/jql?jql=${jql}&fields=${JIRA_FIELDS}&maxResults=50&nextPageToken=${nextPageToken}`)
        : await call('jira', route`/rest/api/3/search/jql?jql=${jql}&fields=${JIRA_FIELDS}&maxResults=50`);
      return { issues: j?.issues ?? [], nextPageToken: j?.nextPageToken };
    },
  };
}
