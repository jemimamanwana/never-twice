// Maps raw Atlassian REST responses to extractor inputs, so extractors never depend on API shapes.
//   Confluence: GET /wiki/api/v2/pages/{id}?body-format=atlas_doc_format
//   Jira:       GET /rest/api/3/issue/{key}?fields=summary,description,project,components,labels,status,created,resolutiondate,assignee
//               GET /rest/api/3/issue/{key}/comment
import type { WorkItem } from '../engine/engine';
import { plainText, type AdfNode } from './adf';
import type { ConfluencePageInput } from './confluence';
import type { JiraCommentInput, JiraIssueInput, JiraUser } from './jira';

const parseAdf = (v: unknown): AdfNode => (typeof v === 'string' ? JSON.parse(v) : (v as AdfNode)) ?? { type: 'doc', content: [] };

export function confluencePageFromApi(json: any, ctx: { siteUrl: string; spaceKey: string }): ConfluencePageInput {
  const webui: string | undefined = json._links?.webui;
  return {
    id: String(json.id),
    title: json.title,
    url: webui ? `${ctx.siteUrl}/wiki${webui}` : `${ctx.siteUrl}/wiki/pages/viewpage.action?pageId=${json.id}`,
    spaceKey: ctx.spaceKey,
    adf: parseAdf(json.body?.atlas_doc_format?.value),
    authorId: json.authorId,
    createdAt: json.createdAt,
  };
}

const user = (u: any): JiraUser | null => (u?.accountId ? { accountId: u.accountId, displayName: u.displayName ?? u.accountId } : null);

export function jiraIssueFromApi(json: any, siteUrl: string): JiraIssueInput {
  const f = json.fields ?? {};
  return {
    key: json.key,
    url: `${siteUrl}/browse/${json.key}`,
    summary: f.summary ?? '',
    description: f.description ?? null,
    projectKey: f.project?.key ?? json.key.split('-')[0],
    components: (f.components ?? []).map((c: any) => c.name),
    labels: f.labels ?? [],
    statusCategory: f.status?.statusCategory?.key ?? 'new',
    created: f.created,
    resolved: f.resolutiondate ?? null,
    assignee: user(f.assignee),
  };
}

export function jiraCommentFromApi(json: any): JiraCommentInput {
  return {
    id: String(json.id),
    author: user(json.author) ?? { accountId: 'unknown', displayName: 'Unknown' },
    body: parseAdf(json.body),
    created: json.created,
  };
}

/** What the engine checks: the issue as written (description included, unlike extraction). */
export function workItemFromApi(json: any): WorkItem {
  const f = json.fields ?? {};
  const linked = (f.issuelinks ?? []).map((l: any) => l.inwardIssue?.key ?? l.outwardIssue?.key).filter(Boolean);
  return {
    key: json.key,
    projectKey: f.project?.key ?? String(json.key).split('-')[0],
    summary: f.summary ?? '',
    description: typeof f.description === 'string' ? f.description : plainText(f.description),
    labels: f.labels ?? [],
    // Lowercased like the ledger's scope.components, so the engine's scope signal can match them.
    components: (f.components ?? []).map((c: any) => String(c.name).toLowerCase()),
    linkedIssueKeys: linked,
  };
}
