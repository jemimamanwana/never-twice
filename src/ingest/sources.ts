// Fetch → adapt → extract → upsert, for one page, one issue, or a full rescan.
// Platform-agnostic: Forge supplies an AtlassianClient backed by requestJira/requestConfluence,
// tests supply a fake one built from the seed data.
import { upsertSource, type IngestResult } from '../ledger/ingest';
import type { LedgerStore } from '../ledger/store';
import { confluencePageFromApi, jiraCommentFromApi, jiraIssueFromApi } from './api';
import { extractConfluencePage } from './confluence';
import { extractJiraIssue } from './jira';
import { issueInScope, scopeJql, spaceInScope, type IngestScope } from './scope';

export const JIRA_FIELDS = 'summary,description,project,components,labels,status,created,resolutiondate,assignee,comment,issuelinks';

export interface AtlassianClient {
  siteUrl(): Promise<string>;
  /** v2 page JSON with body.atlas_doc_format, or null if it doesn't exist / isn't readable. */
  getPage(id: string): Promise<any | null>;
  /** One page of v2 pages (current, with ADF bodies), optionally only from the given space ids. */
  listPages(cursor?: string, spaceIds?: string[]): Promise<{ results: any[]; cursor?: string }>;
  spaceKey(spaceId: string): Promise<string>;
  /** The id of the space with this key, or null if it doesn't exist / isn't readable. */
  spaceIdOf(spaceKey: string): Promise<string | null>;
  getIssue(key: string): Promise<any | null>;
  getComments(key: string): Promise<any[]>;
  /** One page of a JQL search returning JIRA_FIELDS. */
  searchIssues(jql: string, nextPageToken?: string): Promise<{ issues: any[]; nextPageToken?: string }>;
}

/** `outOfScope` marks a source that was ignored because its space/project isn't in the ingest scope. */
export type IngestOutcome = IngestResult & { outOfScope?: true };
const ignored = (): IngestOutcome => ({ created: 0, updated: 0, unchanged: 0, removed: 0, superseded: 0, redated: 0, retained: 0, outOfScope: true });

export type Totals = IngestResult & { sources: number; errors: number; skipped: number };
export const emptyTotals = (): Totals => ({ created: 0, updated: 0, unchanged: 0, removed: 0, superseded: 0, redated: 0, retained: 0, sources: 0, errors: 0, skipped: 0 });
const add = (t: Totals, r: IngestOutcome) => {
  if (r.outOfScope) {
    t.skipped++;
    return;
  }
  for (const k of ['created', 'updated', 'unchanged', 'removed', 'superseded', 'redated', 'retained'] as const) t[k] += r[k];
  t.sources++;
};

export async function ingestPageJson(client: AtlassianClient, store: LedgerStore, json: any, scope?: IngestScope): Promise<IngestOutcome> {
  const spaceKey = await client.spaceKey(String(json.spaceId));
  if (scope && !spaceInScope(scope, spaceKey)) return ignored();
  const siteUrl = await client.siteUrl();
  const page = confluencePageFromApi(json, { siteUrl, spaceKey });
  return upsertSource(store, `confluence:${page.id}`, extractConfluencePage(page));
}

/**
 * Re-ingests one page. A page that is gone (or not a current page) has its precedents removed;
 * that only ever touches pages ingested earlier, so it needs no scope check.
 * A readable page outside the scope is ignored and the ledger is left as it is.
 */
export async function ingestConfluencePage(client: AtlassianClient, store: LedgerStore, pageId: string, scope?: IngestScope): Promise<IngestOutcome> {
  const json = await client.getPage(pageId);
  if (!json || (json.status && json.status !== 'current')) return upsertSource(store, `confluence:${pageId}`, []);
  return ingestPageJson(client, store, json, scope);
}

async function commentsOf(client: AtlassianClient, json: any): Promise<any[]> {
  const c = json.fields?.comment;
  // The issue's comment field is complete unless Jira truncated it.
  if (c?.comments && (c.total ?? c.comments.length) <= c.comments.length) return c.comments;
  return client.getComments(json.key);
}

export async function ingestIssueJson(client: AtlassianClient, store: LedgerStore, json: any, scope?: IngestScope): Promise<IngestOutcome> {
  if (scope && !issueInScope(scope, String(json.key))) return ignored();
  const siteUrl = await client.siteUrl();
  const issue = jiraIssueFromApi(json, siteUrl);
  const comments = (await commentsOf(client, json)).map(jiraCommentFromApi);
  return upsertSource(store, `jira:${issue.key}`, extractJiraIssue(issue, comments));
}

/** Re-ingests one issue. An issue outside the scope is ignored before anything is fetched. */
export async function ingestJiraIssue(client: AtlassianClient, store: LedgerStore, issueKey: string, scope?: IngestScope): Promise<IngestOutcome> {
  if (scope && !issueInScope(scope, issueKey)) return ignored();
  const json = await client.getIssue(issueKey);
  if (!json) return upsertSource(store, `jira:${issueKey}`, []);
  return ingestIssueJson(client, store, json, scope);
}

export type RescanOptions = {
  /** Only these spaces and projects are read. Omitted: everything the app can see (tests, tools). */
  scope?: IngestScope;
  /** Overrides the JQL built from the scope. */
  jql?: string;
  maxPages?: number;
  maxIssues?: number;
  /** Called after each source, so long runs can report progress. */
  onProgress?: (t: { confluence: Totals; jira: Totals }) => Promise<void> | void;
};

// The enhanced JQL search rejects unbounded queries, so the default carries a (wide) date bound.
export const DEFAULT_JQL = 'updated >= -3650d ORDER BY updated DESC';

/**
 * Full rescan of every readable page and issue in scope. One bad source is counted, never fatal.
 * The scope is applied in the queries (space-id filter, project JQL) and again per source, so an
 * API that ignores a filter still can't pull outside content into the ledger.
 */
export async function rescanAll(client: AtlassianClient, store: LedgerStore, opts: RescanOptions = {}) {
  const { scope, maxPages = 1000, maxIssues = 2000, onProgress } = opts;
  const jql = opts.jql ?? (scope ? scopeJql(scope) : DEFAULT_JQL);
  const t = { confluence: emptyTotals(), jira: emptyTotals() };

  // undefined = all spaces; [] = none in scope (or none of them exist), so Confluence is skipped.
  const spaceIds = scope
    ? (await Promise.all(scope.spaceKeys.map((k) => client.spaceIdOf(k)))).filter((id): id is string => !!id)
    : undefined;

  let cursor: string | undefined;
  let seen = 0;
  if (!spaceIds || spaceIds.length) do {
    const page = await client.listPages(cursor, spaceIds);
    for (const json of page.results) {
      if (seen++ >= maxPages) break;
      try {
        add(t.confluence, await ingestPageJson(client, store, json, scope));
      } catch (e) {
        t.confluence.errors++;
        console.error(`rescan: page ${json.id} failed`, e);
      }
    }
    await onProgress?.(t);
    cursor = page.cursor;
  } while (cursor && seen < maxPages);

  let token: string | undefined;
  seen = 0;
  if (jql) do {
    const page = await client.searchIssues(jql, token);
    for (const json of page.issues) {
      if (seen++ >= maxIssues) break;
      try {
        add(t.jira, await ingestIssueJson(client, store, json, scope));
      } catch (e) {
        t.jira.errors++;
        console.error(`rescan: issue ${json.key} failed`, e);
      }
    }
    await onProgress?.(t);
    token = page.nextPageToken;
  } while (token && seen < maxIssues);

  return t;
}
