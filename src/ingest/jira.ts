// Extracts precedents from a Jira work item: decisions made in comment threads, and lessons
// from resolved incidents. Descriptions are proposals, not decisions, so they're never mined
// (that's exactly the text the engine will later check *against* the ledger).

import { flatten, type AdfNode } from './adf';
import { buildCandidate, sentenceFragment } from './candidate';
import { buildGuardrail, parseSeverity } from './guardrail';
import { isSignoffComment } from '../signoff/comment';
import { isGuardrailComment } from '../writeback/comment';
import { classifySentence, cleanStatement, splitSentences } from './patterns';
import { docRefs, shortTitle } from '../shared/text';
import type { Candidate } from '../shared/types';

export type JiraUser = { accountId: string; displayName: string };

export type JiraIssueInput = {
  key: string;
  url: string;
  summary: string;
  description?: AdfNode | null;
  projectKey: string;
  components: string[];
  labels: string[];
  /** Jira status category key: 'new' | 'indeterminate' | 'done'. */
  statusCategory: string;
  created: string;
  resolved?: string | null;
  assignee?: JiraUser | null;
};

export type JiraCommentInput = { id: string; author: JiraUser; body: AdfNode; created: string };

const LESSON = /^(lessons?( learned)?)\s*:\s*/i;
const ROOT_CAUSE = /\broot cause\b[^:]{0,20}:\s*/i;
/** "Thandi Mokoena: text" transcript style (meeting bots, pasted notes). Speaker is the decider. */
const SPEAKER = /^([A-Z][\p{L}'-]+(?: [A-Z][\p{L}'-]+){0,2}):\s+/u;

export const isIncident = (i: JiraIssueInput) =>
  i.labels.some((l) => /^(incident|postmortem|sev-?\d)$/i.test(l)) || /^INC-\d+\b/i.test(i.summary);

export function extractJiraIssue(issue: JiraIssueInput, comments: JiraCommentInput[]): Candidate[] {
  const sourceKey = `jira:${issue.key}`;
  const incident = isIncident(issue);
  const incidentRef = docRefs(issue.summary).find((r) => r.startsWith('INC-'));
  const scope = { projectKeys: [issue.projectKey], components: issue.components.map((c) => c.toLowerCase()), spaceKeys: [] as string[] };
  const out: Candidate[] = [];
  const rootCauses: string[] = [];
  // Severity from a "sev-1" label; owner is the incident's assignee. The postmortem, if any, adds the impact.
  const guardrailFor = (statement: string) => (incident
    ? buildGuardrail({
      incident: incidentRef, severity: issue.labels.map(parseSeverity).find(Boolean), text: `${issue.summary}\n${statement}`,
      owner: issue.assignee ? { accountIds: [issue.assignee.accountId], names: [issue.assignee.displayName] } : { accountIds: [], names: [] },
      statement,
    })
    : undefined);

  for (const c of comments) {
    const blocks = flatten(c.body).filter((b) => b.kind !== 'heading');
    // Our own comments (sign-off requests, guardrail warnings) quote decisions; they aren't new ones.
    if (blocks.some((b) => isSignoffComment(b.text) || isGuardrailComment(b.text))) continue;
    const first = blocks[0];
    // Who decided: a leading @mention or "Name:" speaker beats the comment author.
    const leadMention = first?.mentions[0] && first.text.startsWith(first.mentions[0].name) ? first.mentions[0] : undefined;
    const speaker = first?.text.match(SPEAKER)?.[1];
    const decidedBy = [leadMention?.id ?? c.author.accountId];
    const deciderNames = [leadMention?.name ?? speaker ?? c.author.displayName];

    blocks.forEach((b, bi) => {
      let text = b.text;
      if (bi === 0) text = text.replace(SPEAKER, '');
      for (const s of splitSentences(text)) {
        if (ROOT_CAUSE.test(s)) rootCauses.push(s.replace(/^.*?root cause[^:]{0,20}:\s*/i, ''));
        const lesson = incident && LESSON.test(s);
        const hit = lesson ? { kind: 'lesson' as const, confidence: 0.75 } : classifySentence(s);
        if (!hit) continue;
        const statement = lesson ? cleanStatement(s.replace(LESSON, '')) : cleanStatement(s);
        out.push(buildCandidate({
          kind: hit.kind, title: shortTitle(statement), statement,
          confidence: hit.kind === 'decision' ? 0.7 : hit.confidence,
          scope, decidedAt: c.created, decidedBy, deciderNames,
          // A comment citing "ADR-011" is not part of ADR-011 (the ref still lands in tags), but a comment
          // on the incident's own issue is part of the incident: one document, one alert.
          docRef: incident ? incidentRef : undefined, dateInferred: true,
          sourceKey, fragment: `c${c.id}.${sentenceFragment(s)}`, sourceType: 'jira-comment',
          url: `${issue.url}?focusedCommentId=${c.id}`, sourceTitle: `${issue.key}: ${issue.summary}`,
          excerpt: b.text, relatedIssueKeys: [issue.key], extraTags: issue.labels,
          ...(hit.kind === 'lesson' ? { guardrail: guardrailFor(statement) } : {}),
        }));
      }
    });
  }

  // A resolved incident is itself a lesson: "this happened, here's why". It's what repeat-incident matches.
  if (incident && issue.statusCategory === 'done') {
    const statement = issue.summary.replace(/^INC-\d+\s*[:\-–]\s*/i, '').trim();
    const rationale = rootCauses.length ? `Root cause: ${rootCauses.join(' ')}` : undefined;
    out.push(buildCandidate({
      kind: 'lesson', title: statement, statement, rationale, confidence: 0.6,
      scope, decidedAt: issue.resolved ?? issue.created, dateInferred: true,
      decidedBy: issue.assignee ? [issue.assignee.accountId] : [],
      deciderNames: issue.assignee ? [issue.assignee.displayName] : [],
      docRef: incidentRef, sourceKey, fragment: 'incident', sourceType: 'jira-issue', url: issue.url,
      sourceTitle: `${issue.key}: ${issue.summary}`, excerpt: issue.summary,
      relatedIssueKeys: [issue.key], extraTags: issue.labels, guardrail: guardrailFor(statement),
    }));
  }
  return out;
}
