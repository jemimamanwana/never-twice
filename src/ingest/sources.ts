// Fetch → adapt → extract → upsert, for one page, one issue, or a full rescan.
// Platform-agnostic: Forge supplies an AtlassianClient backed by requestJira/requestConfluence,
// tests supply a fake one built from the seed data.
import { upsertSource, type IngestResult } from '../ledger/ingest';
import type { LedgerStore } from '../ledger/store';
import { confluencePageFromApi, jiraCommentFromApi, jiraIssueFromApi } from './api';
import { extractConfluencePage } from './confluence';
import { extractJiraIssue } from './jira';

export const JIRA_FIELDS = 'summary,description,project,components,labels,status,created,resolutiondate,assignee,comment,issuelinks';

export interface AtlassianClient {
  siteUrl(): Promise<string>;
  /** v2 page JSON with body.atlas_doc_format, or null if it doesn't exist / isn't readable. */
  getPage(id: string): Promise<any | null>;
  /** One page of v2 pages (current, with ADF bodies). */
  listPages(cursor?: string): Promise<{ results: any[]; cursor?: string }>;
  spaceKey(spaceId: string): Promise<string>;
  getIssue(key: string): Promise<any | null>;
  getComments(key: string): Promise<any[]>;
  /** One page of a JQL search returning JIRA_FIELDS. */
  searchIssues(jql: string, nextPageToken?: string): Promise<{ issues: any[]; nextPageToken?: string }>;
}

export type Totals = IngestResult & { sources: number; errors: number };
export const emptyTotals = (): Totals => ({ created: 0, updated: 0, unchanged: 0, removed: 0, superseded: 0, redated: 0, sources: 0, errors: 0 });
const add = (t: Totals, r: IngestResult) => {
  for (const k of ['created', 'updated', 'unchanged', 'removed', 'superseded', 'redated'] as const) t[k] += r[k];
  t.sources++;
};

export async function ingestPageJson(client: AtlassianClient, store: LedgerStore, json: any): Promise<IngestResult> {
  const siteUrl = await client.siteUrl();
  const spaceKey = await client.spaceKey(String(json.spaceId));
  const page = confluencePageFromApi(json, { siteUrl, spaceKey });
  return upsertSource(store, `confluence:${page.id}`, extractConfluencePage(page));
}

/** Re-ingests one page. A page that is gone (or not a current page) has its precedents removed. */
export async function ingestConfluencePage(client: AtlassianClient, store: LedgerStore, pageId: string): Promise<IngestResult> {
  const json = await client.getPage(pageId);
  if (!json || (json.status && json.status !== 'current')) return upsertSource(store, `confluence:${pageId}`, []);
  return ingestPageJson(client, store, json);
}

async function commentsOf(client: AtlassianClient, json: any): Promise<any[]> {
  const c = json.fields?.comment;
  // The issue's comment field is complete unless Jira truncated it.
  if (c?.comments && (c.total ?? c.comments.length) <= c.comments.length) return c.comments;
  return client.getComments(json.key);
}

export async function ingestIssueJson(client: AtlassianClient, store: LedgerStore, json: any): Promise<IngestResult> {
  const siteUrl = await client.siteUrl();
  const issue = jiraIssueFromApi(json, siteUrl);
  const comments = (await commentsOf(client, json)).map(jiraCommentFromApi);
  return upsertSource(store, `jira:${issue.key}`, extractJiraIssue(issue, comments));
}

export async function ingestJiraIssue(client: AtlassianClient, store: LedgerStore, issueKey: string): Promise<IngestResult> {
  const json = await client.getIssue(issueKey);
  if (!json) return upsertSource(store, `jira:${issueKey}`, []);
  return ingestIssueJson(client, store, json);
}

export type RescanOptions = {
  jql?: string;
  maxPages?: number;
  maxIssues?: number;
  /** Called after each source, so long runs can report progress. */
  onProgress?: (t: { confluence: Totals; jira: Totals }) => Promise<void> | void;
};

// The enhanced JQL search rejects unbounded queries, so the default carries a (wide) date bound.
export const DEFAULT_JQL = 'updated >= -3650d ORDER BY updated DESC';

/** Full rescan of every readable page and issue. One bad source is counted, never fatal. */
export async function rescanAll(client: AtlassianClient, store: LedgerStore, opts: RescanOptions = {}) {
  const { jql = DEFAULT_JQL, maxPages = 1000, maxIssues = 2000, onProgress } = opts;
  const t = { confluence: emptyTotals(), jira: emptyTotals() };

  let cursor: string | undefined;
  let seen = 0;
  do {
    const page = await client.listPages(cursor);
    for (const json of page.results) {
      if (seen++ >= maxPages) break;
      try {
        add(t.confluence, await ingestPageJson(client, store, json));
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
  do {
    const page = await client.searchIssues(jql, token);
    for (const json of page.issues) {
      if (seen++ >= maxIssues) break;
      try {
        add(t.jira, await ingestIssueJson(client, store, json));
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
