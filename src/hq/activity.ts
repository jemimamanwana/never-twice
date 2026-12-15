// HQ tabs, platform-free: the guardrail list with how often each caught something, and the activity
// timeline. Inputs are already limited to what the viewer can open.
import type { StoredAlert } from '../alerts/service';
import type { ActivityEvent, ActivityType } from '../activity/log';
import { docOf, jiraKey } from '../code/export';
import { formatDate, sourceLabel } from '../engine/engine';
import { mergeGuardrails } from '../ingest/guardrail';
import { incidentTypeLabel, incidentTypesOf } from '../shared/payments';
import type { Precedent } from '../shared/types';

export type GuardrailRow = {
  ref: string;
  kind: 'incident' | 'decision';
  title: string;
  statement: string;
  severity?: string;
  impact?: string;
  incidentTypes: string[];
  projects: string[];
  decided: string;
  source: { label: string; url: string };
  /** Work items where it raised a repeat-incident or conflict alert nobody dismissed as not relevant. */
  caughtJira: number;
  /** Transitions the workflow gate refused because of it. */
  blocks: number;
};

const SEV = { 'sev-1': 0, 'sev-2': 1, 'sev-3': 2 } as Record<string, number>;

export function guardrailRows(ps: Precedent[], alerts: StoredAlert[], events: ActivityEvent[]): GuardrailRow[] {
  const groups = new Map<string, Precedent[]>();
  for (const p of ps.filter((x) => x.status === 'active')) groups.set(docOf(p), [...(groups.get(docOf(p)) ?? []), p]);
  const rows: GuardrailRow[] = [];
  for (const [ref, group] of groups) {
    const ids = new Set(group.map((p) => p.id));
    const cites = (pid: string[]) => pid.some((id) => ids.has(id));
    const g = mergeGuardrails(group.map((p) => p.guardrail));
    const lead = [...group].sort((a, b) => Number(!!b.guardrail) - Number(!!a.guardrail) || b.confidence - a.confidence)[0]!;
    const caught = alerts.filter((a) => a.type !== 'related' && a.state !== 'dismissed' && cites([a.precedentId, ...(a.supporting ?? []).map((s) => s.precedentId)]));
    rows.push({
      ref, kind: g && group.some((p) => p.kind === 'lesson') ? 'incident' : 'decision',
      // A title cut from the statement says nothing the statement doesn't.
      title: lead.title.endsWith('…') && lead.statement.startsWith(lead.title.slice(0, -1).trimEnd()) ? lead.statement : lead.title,
      statement: lead.statement,
      ...(g?.severity ? { severity: g.severity } : {}), ...(g?.impact ? { impact: g.impact } : {}),
      incidentTypes: [...new Set([...(g?.incidentTypes ?? []), ...group.flatMap((p) => incidentTypesOf(p))])].map(incidentTypeLabel),
      projects: [...new Set(group.flatMap((p) => [...p.scope.projectKeys, ...(jiraKey(p) ? [jiraKey(p)!.split('-')[0]!] : [])]))].sort(),
      decided: formatDate(group.map((p) => p.decidedAt).sort()[0]!),
      source: { label: sourceLabel(lead), url: lead.source.url },
      caughtJira: new Set(caught.map((a) => a.issueKey)).size,
      blocks: events.filter((e) => e.type === 'gate-blocked' && cites(e.precedentIds)).length,
    });
  }
  // Incidents first, by severity; then the guardrails that caught most.
  return rows.sort((a, b) =>
    (a.kind === b.kind ? 0 : a.kind === 'incident' ? -1 : 1) || (SEV[a.severity ?? ''] ?? 3) - (SEV[b.severity ?? ''] ?? 3)
    || b.caughtJira - a.caughtJira || a.ref.localeCompare(b.ref));
}

export type ActivityRow = {
  id: string; at: string; type: ActivityType; issueKey: string; refs: string[];
  alertType?: string; who?: string; role?: string; reason?: string; note?: string; rebuilt?: true;
};

/** Newest first. Events about precedents the viewer can't open keep only the refs they can. */
export function activityRows(events: ActivityEvent[], ps: Precedent[], limit = 200): ActivityRow[] {
  const byId = new Map(ps.map((p) => [p.id, p]));
  return [...events]
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((e) => ({ e, refs: [...new Set(e.precedentIds.map((id) => byId.get(id)).filter((p): p is Precedent => !!p).map(docOf))] }))
    .filter(({ refs }) => refs.length)
    .slice(0, limit)
    .map(({ e, refs }) => ({
      id: e.id, at: e.at, type: e.type, issueKey: e.issueKey, refs,
      ...(e.alertType ? { alertType: e.alertType } : {}), ...(e.name || e.by ? { who: e.name ?? e.by } : {}),
      ...(e.role ? { role: e.role } : {}), ...(e.reason ? { reason: e.reason } : {}), ...(e.note ? { note: e.note } : {}),
      ...(e.rebuilt ? { rebuilt: true as const } : {}),
    }));
}
