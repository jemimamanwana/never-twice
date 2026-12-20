// prepare-evidence: what an auditor would ask about one guardrail (or one issue, or a date range),
// summarised from the same evidence pack HQ exports. Platform-free; the Forge wrapper supplies the
// viewer's history. The agent gets a short summary plus where to download the signed pack; the pack
// itself (Markdown + JSON + SHA-256) is downloaded from HQ so the file comes from the app, not the chat.
import { exceptionRuleFor, type Approver } from '../signoff/policy';
import { formatDate } from '../engine/engine';
import { buildPack, type Pack, type PackInput, type PackScope } from '../evidence/pack';
import { ActionError } from './core';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ISSUE_KEY = /^[A-Z][A-Z0-9_]+-\d+$/;
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export type EvidenceRequest = { scope: PackScope; issueKey?: string; label: string };

/**
 * Inputs to a pack scope. A guardrail ref wins; an issue key alone means "everything this issue
 * touched"; a date range means every guardrail with activity in it.
 */
export function evidenceRequest(input: { ref?: unknown; issueKey?: unknown; from?: unknown; to?: unknown }, now = new Date()): EvidenceRequest {
  const ref = str(input.ref, 120).toUpperCase().replace(/\s+/g, '-');
  const issueKey = str(input.issueKey, 40).toUpperCase();
  const from = str(input.from, 10);
  const to = str(input.to, 10);
  if (issueKey && !ISSUE_KEY.test(issueKey)) throw new ActionError(`"${issueKey}" isn't a Jira issue key. Use one like PAY-41.`);
  if (ref) return { scope: { kind: 'guardrail', ref }, ...(issueKey ? { issueKey } : {}), label: issueKey ? `${ref} on ${issueKey}` : ref };
  if (from || to) {
    if (!DAY.test(from) || !DAY.test(to) || from > to) throw new ActionError('Give the dates as YYYY-MM-DD, start first, e.g. 2026-11-01 to 2026-11-30.');
    return { scope: { kind: 'range', from: `${from}T00:00:00.000Z`, to: `${to}T23:59:59.999Z` }, ...(issueKey ? { issueKey } : {}), label: `${from} to ${to}` };
  }
  if (issueKey) return { scope: { kind: 'range', from: '1970-01-01T00:00:00.000Z', to: now.toISOString() }, issueKey, label: issueKey };
  throw new ActionError('Say which guardrail (e.g. ADR-007 or INC-12), which issue (e.g. PAY-41), or a date range.');
}

/** Where HQ's Evidence tab is, preselected when the scope is one guardrail. */
export function hqEvidenceUrl(hqUrl: string, req: EvidenceRequest): string {
  const q = req.scope.kind === 'guardrail'
    ? `?ref=${encodeURIComponent(req.scope.ref)}`
    : req.issueKey ? '' : `?from=${req.scope.from.slice(0, 10)}&to=${req.scope.to.slice(0, 10)}`;
  return `${hqUrl.replace(/\/+$/, '')}/evidence${q}`;
}

const MAX = 10;

/** The pack, cut to what the agent should say: receipts, counts, and who approved each exception. */
export function evidenceSummary(pack: Pack, req: EvidenceRequest, hqUrl: string, approvers: Approver[] = []) {
  const onIssue = <T extends { issueKey: string }>(xs: T[]) => (req.issueKey ? xs.filter((x) => x.issueKey === req.issueKey) : xs);
  const guardrails = pack.data.guardrails
    .map((g) => ({ g, operation: onIssue(g.operation), exceptions: onIssue(g.exceptions) }))
    .filter(({ operation, exceptions }) => !req.issueKey || operation.length || exceptions.length)
    .map(({ g, operation, exceptions }) => ({
      ref: g.ref,
      kind: g.kind,
      title: g.title,
      ...(g.incident ? { incident: { id: g.incident.id, ...(g.incident.severity ? { severity: g.incident.severity } : {}), ...(g.incident.impact ? { impact: g.incident.impact } : {}), types: g.incident.types, owner: g.incident.owner } } : {}),
      controls: g.controls.map((c) => ({ ref: c.ref, status: c.status, statement: c.statement, decided: formatDate(c.decidedAt), decidedBy: c.decidedBy, source: c.source.url })),
      ...(g.chain.length ? { history: g.chain.map((c) => ({ ref: c.ref, status: c.status, decided: formatDate(c.decidedAt) })) } : {}),
      caught: {
        alertsRaised: operation.filter((o) => o.type === 'alert-raised').length,
        gateBlocks: operation.filter((o) => o.type === 'gate-blocked').length,
        issues: [...new Set(operation.map((o) => o.issueKey))].slice(0, MAX),
      },
      // Newest first: "who signed off" is usually about the latest exception.
      exceptions: [...exceptions].sort((a, b) => b.at.localeCompare(a.at)).slice(0, MAX).map((e) => ({
        when: formatDate(e.at), what: e.type, issueKey: e.issueKey, issueUrl: e.issueUrl,
        ...(e.name || e.by ? { by: e.name ?? e.by } : {}), ...(e.role ? { role: e.role } : {}),
        ...(e.reason ? { reason: e.reason } : {}), ...(e.note ? { note: e.note } : {}),
      })),
      ...(exceptions.length > MAX ? { moreExceptions: exceptions.length - MAX } : {}),
      // Who may approve the next exception: the settings' approver list, not the deciders above.
      exception: exceptionRuleFor(g.incident?.id ?? g.ref, g.incident?.severity, approvers, g.incident?.owner ?? []),
    }));
  const download = hqEvidenceUrl(hqUrl, req);
  if (!guardrails.length) {
    return {
      scope: req.label, found: 0, download,
      message: req.issueKey
        ? `No guardrail activity is recorded on ${req.issueKey}: no alerts, gate blocks or exceptions you can see.`
        : `No guardrail activity in ${req.label} that you can see.`,
    };
  }
  return {
    scope: req.label,
    found: guardrails.length,
    guardrails,
    pack: { format: pack.format, sha256: pack.sha256, generatedAt: pack.generatedAt },
    download,
    howToDownload: 'Open the link: Never Twice HQ, Evidence tab. Pick the same guardrail or dates and choose Download for the Markdown and JSON pack. Its SHA-256 matches the one above, and scripts/verify-pack.mjs checks it offline.',
    note: pack.data.bitbucket.note,
  };
}

export function prepareEvidence(input: { ref?: unknown; issueKey?: unknown; from?: unknown; to?: unknown }, history: Omit<PackInput, 'scope'>, hqUrl: string, approvers: Approver[] = []) {
  const req = evidenceRequest(input, history.now);
  let pack: Pack;
  try {
    pack = buildPack({ ...history, scope: req.scope });
  } catch (e) {
    // buildPack's only expected failure: the guardrail doesn't exist or the caller can't open it.
    throw new ActionError(e instanceof Error ? `${e.message}. Check the reference, e.g. ADR-007 or INC-12.` : 'No such guardrail.');
  }
  return evidenceSummary(pack, req, hqUrl, approvers);
}
