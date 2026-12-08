// Decision Ledger types (CLAUDE.md §3).

export type PrecedentKind = 'decision' | 'lesson' | 'constraint';
export type PrecedentStatus = 'active' | 'superseded' | 'revoked';
export type SourceType = 'confluence' | 'jira-comment' | 'jira-issue' | 'manual';

export type Precedent = {
  id: string;
  kind: PrecedentKind;
  status: PrecedentStatus;
  title: string;
  statement: string;
  rationale?: string;
  tags: string[];
  scope: { projectKeys: string[]; components: string[]; spaceKeys: string[] };
  source: {
    type: SourceType;
    url: string;
    /** `<sourceKey>#<fragment>`: stable per extracted fragment, the idempotency key. */
    id: string;
    /** Title of the page or issue the fragment came from, for evidence cards. */
    title: string;
    excerpt: string;
    contentHash: string;
  };
  decidedBy: string[];
  /** Display names from the content, used when deciders aren't linked to accounts. */
  deciderNames: string[];
  decidedAt: string;
  /**
   * Set when decidedAt came from a timestamp (comment, resolution, page creation) rather than the content.
   * Such dates are replaced by the content date of the same document (e.g. a postmortem's "Date:" line).
   */
  dateInferred?: true;
  supersedes?: string;
  /** Unresolved reference from the content, e.g. { doc: 'ADR-011', quote: '...' }. Resolved into `supersedes`. */
  supersedesRef?: { doc: string; quote?: string };
  /** Document reference this precedent belongs to, e.g. "ADR-007" or "INC-12". */
  docRef?: string;
  relatedIssueKeys: string[];
  confidence: number;
  createdAt: string;
  updatedAt: string;
};

/** What extractors produce; the ledger assigns id, timestamps and the final status. */
export type Candidate = Omit<Precedent, 'id' | 'createdAt' | 'updatedAt' | 'status'> & {
  /** Only set when the source document itself declares the status (e.g. "Status: Superseded"). */
  status?: PrecedentStatus;
};

export type AlertType = 'conflict' | 'repeat-incident' | 'related';
export type AlertState = 'open' | 'acknowledged' | 'overridden' | 'dismissed';

export type Alert = {
  id: string;
  issueKey: string;
  precedentId: string;
  type: AlertType;
  score: number;
  reasons: string[];
  state: AlertState;
  resolution?: { by: string; note: string; at: string };
};
