// Decision Ledger types (CLAUDE.md §3).
import type { IncidentTypeId } from './payments';

export type PrecedentKind = 'decision' | 'lesson' | 'constraint';
export type PrecedentStatus = 'active' | 'superseded' | 'revoked';
export type SourceType = 'confluence' | 'jira-comment' | 'jira-issue' | 'manual';

export type Severity = 'sev-1' | 'sev-2' | 'sev-3';

/**
 * What an incident lesson guards against. Set on lessons from postmortems and incident issues;
 * stored inside the entity's `doc`, so no storage schema change.
 */
export type Guardrail = {
  /** The incident it came from, e.g. "INC-12". */
  incident: string;
  severity?: Severity;
  /** Customer or financial impact line, e.g. "1,312 customers charged twice; R 418,920 refunded". */
  impact?: string;
  /** Payments incident types, most specific first (the document's own "Incident type" wins). */
  incidentTypes: IncidentTypeId[];
  /** The incident commander / lead: who owns this guardrail. */
  owner: { accountIds: string[]; names: string[] };
  /** The stems that make a work item look like this incident, for evidence and the merge gate. */
  triggerTerms: string[];
};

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
  /** Only on incident lessons. */
  guardrail?: Guardrail;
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
  resolution?: Resolution;
};

/**
 * Who resolved an alert and why. `by` is always the accountId from the Forge invocation context;
 * `role` is set when that account is on the approver list at the time; `name` is for display only.
 */
export type Resolution = { by: string; note: string; at: string; role?: string; name?: string; reason?: string };
