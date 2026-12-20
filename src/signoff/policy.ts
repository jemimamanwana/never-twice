// Who may resolve an alert, and what they must say. Pure, so every rule is unit-tested.
//
// House rules:
// - Identity is the accountId of the Forge invocation context, never a name or id from the payload.
// - Acknowledging or overriding needs a written reason; "it's fine" with no why is not a sign-off.
// - A sev-1 guardrail is signed off only by someone on the approver list. Everyone else can ask.
// - With no approvers configured, nobody is locked out: any user can sign off with a reason.
// - Nobody clears a sev-1 guardrail they caused or own: not the guardrail's owner (the incident's
//   commander), and not the reporter or assignee of the work that would repeat it. Approvers included.
import { exceptionRule as say, selfSignoffError } from '../shared/copy';
import type { Guardrail } from '../shared/types';

export type Approver = { accountId: string; role: string; name?: string };

export const ROLE_SUGGESTIONS = ['Head of Payments', 'Risk & Compliance', 'Payments Engineering Lead', 'CISO'];

const MAX_APPROVERS = 20;
// Atlassian account ids: "557058:…", "5b10a2844c20165700ede21g", "qm:…": letters, digits, colon, dash.
const ACCOUNT_ID = /^[A-Za-z0-9:-]{6,128}$/;

/** Validates the admin page's approver list. Duplicates collapse to the last entry. */
export function parseApprovers(input: unknown): Approver[] {
  if (!Array.isArray(input)) throw new Error('Approvers must be a list');
  const out = new Map<string, Approver>();
  for (const raw of input) {
    const a = (raw ?? {}) as Record<string, unknown>;
    const accountId = String(a.accountId ?? '').trim();
    const role = String(a.role ?? '').trim().replace(/\s+/g, ' ');
    const name = typeof a.name === 'string' ? a.name.trim().slice(0, 100) : undefined;
    if (!ACCOUNT_ID.test(accountId)) throw new Error('Pick each approver from the user search');
    if (!role || role.length > 60) throw new Error('Give each approver a role of up to 60 characters');
    out.set(accountId, { accountId, role, ...(name ? { name } : {}) });
  }
  if (out.size > MAX_APPROVERS) throw new Error(`At most ${MAX_APPROVERS} approvers`);
  return [...out.values()];
}

export const approverOf = (accountId: string | undefined, approvers: Approver[]) =>
  accountId ? approvers.find((a) => a.accountId === accountId) : undefined;

/** Distinct roles, in list order, for messages like "needs sign-off from Head of Payments or Risk & Compliance". */
export const rolesOf = (approvers: Approver[]) => [...new Set(approvers.map((a) => a.role))];

export const orList = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} or ${xs[xs.length - 1]}`);

/** A sev-1 guardrail needs an approver's sign-off, as long as the site has named approvers. */
export const needsSignoff = (g: Guardrail | undefined, approvers: Approver[]) => g?.severity === 'sev-1' && approvers.length > 0;

/**
 * A sev-1 guardrail on a site with no approvers named: the permissive default, so a fresh install
 * locks nobody out. The panel says so on the card, so nobody mistakes it for a checked sign-off.
 */
export const openSignoff = (g: Guardrail | undefined, approvers: Approver[]) => g?.severity === 'sev-1' && approvers.length === 0;

export type Action = 'acknowledge' | 'dismiss' | 'override' | 'reopen';

export const MIN_REASON = 10;
export const MAX_REASON = 500;

export type Verdict = { ok: true; role?: string } | { ok: false; error: string };

/**
 * May `actorId` take `action` on an alert backed by `guardrail`? `reason` is the written why:
 * the acknowledgement note, or an override's rationale. Returns the actor's approver role, if any,
 * so it can be recorded with the resolution.
 */
export function authorize(
  action: Action,
  o: { actorId: string | undefined; approvers: Approver[]; guardrail?: Guardrail; reason?: string; causedBy?: (string | undefined)[] },
): Verdict {
  if (!o.actorId) return { ok: false, error: 'Sign in to act on this alert' };
  const role = approverOf(o.actorId, o.approvers)?.role;
  if (action === 'reopen') return { ok: true, ...(role ? { role } : {}) };

  const reason = (o.reason ?? '').trim();
  if ((action === 'acknowledge' || action === 'override') && reason.length < MIN_REASON) {
    return { ok: false, error: action === 'acknowledge' ? 'Say why it’s safe to go ahead (a sentence is enough)' : 'Say why the team is deciding differently now' };
  }
  if (reason.length > MAX_REASON && action !== 'override') return { ok: false, error: `Keep the reason under ${MAX_REASON} characters` };

  if (o.guardrail?.severity === 'sev-1') {
    const own = o.guardrail.owner.accountIds.includes(o.actorId);
    const caused = (o.causedBy ?? []).includes(o.actorId);
    if (own || caused) return { ok: false, error: selfSignoffError(o.guardrail.incident, own) };
  }
  if (needsSignoff(o.guardrail, o.approvers) && !role) {
    const who = orList(rolesOf(o.approvers));
    return { ok: false, error: `${o.guardrail!.incident} is a sev-1 guardrail. Only an approver (${who}) can sign it off. Use “Request sign-off” to ask one.` };
  }
  return { ok: true, ...(role ? { role } : {}) };
}

export type ExceptionRule = { approvalRequired: boolean; approvers: { role: string; name?: string }[]; rule: string };

/**
 * Who may approve an exception to a guardrail, for the agent and the MCP tools. Same rule as
 * `authorize`: sev-1 with approvers configured means an approver; otherwise anyone, with a reason.
 * The approvers come from the settings list, never from the guardrail's deciders.
 */
export function exceptionRuleFor(ref: string, severity: string | undefined, approvers: Approver[], ownerNames: string[] = []): ExceptionRule {
  const sev1 = severity === 'sev-1';
  const notSelf = sev1 && ownerNames.length ? say.notSelf(ownerNames.join(', ')) : '';
  if (!sev1) return { approvalRequired: false, approvers: [], rule: say.anyone(ref) };
  if (!approvers.length) return { approvalRequired: false, approvers: [], rule: say.noApprovers(ref) + notSelf };
  const listed = approvers.map((a) => ({ role: a.role, ...(a.name ? { name: a.name } : {}) }));
  const who = orList(rolesOf(approvers).map((role) => {
    const names = listed.filter((a) => a.role === role && a.name).map((a) => a.name!);
    return names.length ? `${role} (${names.join(', ')})` : role;
  }));
  return { approvalRequired: true, approvers: listed, rule: say.approvers(ref, who) + notSelf };
}
