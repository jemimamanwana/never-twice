import { createHash } from 'node:crypto';
import { docRefs, issueKeys, topTerms } from '../shared/text';
import type { Candidate } from '../shared/types';

export const sha = (s: string, n = 16) => createHash('sha256').update(s).digest('hex').slice(0, n);

/** Fragment key for prose: hash of the normalised sentence, so unrelated edits elsewhere don't churn ids. */
export const sentenceFragment = (s: string) => 'h' + sha(s.toLowerCase().replace(/\s+/g, ' ').trim(), 10);

type Build = Omit<Candidate, 'tags' | 'source' | 'relatedIssueKeys'> & {
  sourceKey: string;
  fragment: string;
  sourceType: Candidate['source']['type'];
  url: string;
  sourceTitle: string;
  excerpt: string;
  extraTags?: string[];
  relatedIssueKeys?: string[];
};

/** Fills derived fields (tags, related keys, content hash) the same way for every extractor. */
export function buildCandidate(b: Build): Candidate {
  const text = `${b.title} ${b.statement}`;
  const tags = [
    ...new Set([
      ...topTerms(text, 8),
      ...b.scope.components.map((c) => c.toLowerCase()),
      ...docRefs(`${b.sourceTitle} ${b.statement}`).map((r) => r.toLowerCase()),
      ...(b.extraTags ?? []).map((t) => t.toLowerCase()),
    ]),
  ];
  const relatedIssueKeys = [...new Set([...(b.relatedIssueKeys ?? []), ...issueKeys(`${b.statement} ${b.rationale ?? ''}`)])];
  // Hash only what changes the meaning of the record, so cosmetic edits elsewhere don't rewrite it.
  // The guardrail is appended only when present: records without one keep their old hash (no churn),
  // and lessons stored before guardrails existed get rewritten with one on their next ingest.
  const contentHash = sha(
    JSON.stringify([
      b.kind, b.statement, b.rationale ?? '', b.status ?? '', b.decidedAt, b.decidedBy, b.deciderNames, b.supersedesRef ?? null, b.scope, b.docRef ?? '',
      ...(b.guardrail ? [b.guardrail] : []),
    ]),
  );
  return {
    kind: b.kind,
    status: b.status,
    title: b.title,
    statement: b.statement,
    rationale: b.rationale,
    tags,
    scope: b.scope,
    source: { type: b.sourceType, url: b.url, id: `${b.sourceKey}#${b.fragment}`, title: b.sourceTitle, excerpt: b.excerpt.slice(0, 500), contentHash },
    decidedBy: b.decidedBy,
    deciderNames: b.deciderNames,
    decidedAt: b.decidedAt,
    ...(b.dateInferred ? { dateInferred: true as const } : {}),
    supersedesRef: b.supersedesRef,
    docRef: b.docRef,
    relatedIssueKeys,
    ...(b.guardrail ? { guardrail: b.guardrail } : {}),
    confidence: b.confidence,
  };
}
