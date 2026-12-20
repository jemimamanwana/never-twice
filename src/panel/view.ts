// What the issue panel shows, built from stored alerts and the precedents the viewer may see.
// Shared by the Forge resolver (src/index.ts) and the public replay, so both render the same cards.
import { panelOrder, type StoredAlert } from '../alerts/service';
import { refOf, sourceLabel } from '../engine/engine';
import { incidentTypeLabel, incidentTypesOf } from '../shared/payments';
import { needsSignoff, openSignoff, rolesOf, type Approver } from '../signoff/policy';
import type { Guardrail, Precedent } from '../shared/types';

export type Person = { name: string; avatarUrl?: string };

export const card = (p: Precedent) => ({
  id: p.id, kind: p.kind, status: p.status, title: p.title, statement: p.statement, rationale: p.rationale,
  docRef: p.docRef, ref: refOf(p), decidedAt: p.decidedAt,
  source: { type: p.source.type, url: p.source.url, title: p.source.title, label: sourceLabel(p) },
  incidentTypes: incidentTypesOf(p).map(incidentTypeLabel),
});

/** The guardrail facts a card shows: severity, impact, owner, payments types. Display only. */
export const guardrailCard = (g: Guardrail | undefined) => g && ({
  incident: g.incident, severity: g.severity, impact: g.impact, owner: g.owner.names,
  incidentTypes: g.incidentTypes.map(incidentTypeLabel),
});

export function panelView(o: {
  issueKey: string;
  alerts: StoredAlert[];
  /** Precedents the viewer may see, by id. Alerts whose lead isn't here are left out. */
  byId: Map<string, Precedent>;
  /** Merged guardrail per alert id. */
  guardrails: Map<string, Guardrail | undefined>;
  deciders: Map<string, Person[]>;
  goals?: Map<string, { name: string; url?: string }[]>;
  approvers: Approver[];
  accountId?: string;
  now?: Date;
}) {
  const me = o.approvers.find((x) => x.accountId === o.accountId);
  return {
    issueKey: o.issueKey,
    checkedAt: (o.now ?? new Date()).toISOString(),
    viewer: { approverRole: me?.role },
    approverRoles: rolesOf(o.approvers),
    alerts: o.alerts
      .filter((a) => o.byId.has(a.precedentId))
      .sort(panelOrder)
      .map((a) => {
        const p = o.byId.get(a.precedentId)!;
        const g = o.guardrails.get(a.id);
        return {
          id: a.id, type: a.type, score: a.score, verdict: a.verdict, reasons: a.reasons, state: a.state, resolution: a.resolution,
          guardrail: guardrailCard(g), needsSignoff: needsSignoff(g, o.approvers), openSignoff: openSignoff(g, o.approvers), signoff: a.signoff ? { requestedAt: a.signoff.requestedAt } : undefined,
          precedent: card(p),
          deciders: o.deciders.get(p.id) ?? [],
          goals: (o.goals?.get(p.id) ?? []).map((x) => ({ name: x.name, url: x.url })),
          supporting: (a.supporting ?? [])
            .filter((s) => o.byId.has(s.precedentId))
            .map((s) => ({ type: s.type, precedent: card(o.byId.get(s.precedentId)!), deciders: o.deciders.get(s.precedentId) ?? [] })),
        };
      }),
  };
}
