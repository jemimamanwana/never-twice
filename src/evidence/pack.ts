// Evidence packs for payments audits: for one guardrail or a date range, what the control is, the
// incident behind it, evidence that it operated (alerts, gate blocks), and the exceptions people
// approved. Platform-free and deterministic. The bundle is hashed (SHA-256 over canonical JSON) so a
// copy can be checked later with scripts/verify-pack.mjs, which uses the same canonical form.
import { createHash } from 'crypto';
import type { StoredAlert } from '../alerts/service';
import type { ActivityEvent, ActivityType } from '../activity/log';
import { docOf } from '../code/export';
import { formatDate, refOf, sourceLabel } from '../engine/engine';
import { mergeGuardrails } from '../ingest/guardrail';
import { incidentTypeLabel, incidentTypesOf } from '../shared/payments';
import type { Precedent } from '../shared/types';

export const PACK_FORMAT = 'never-twice-evidence/1';

export type PackScope = { kind: 'guardrail'; ref: string } | { kind: 'range'; from: string; to: string };

type Who = { by?: string; name?: string; role?: string };
export type PackGuardrail = {
  ref: string;
  kind: 'incident' | 'decision';
  title: string;
  incident?: { id: string; severity?: string; impact?: string; types: string[]; owner: string[] };
  controls: { id: string; ref: string; kind: string; status: string; title: string; statement: string; rationale?: string; decidedAt: string; decidedBy: string[]; source: { label: string; url: string } }[];
  chain: { id: string; ref: string; status: string; title: string; decidedAt: string; decidedBy: string[]; url: string; supersedes?: string }[];
  operation: ({ at: string; type: 'alert-raised' | 'gate-blocked'; issueKey: string; issueUrl: string; alertType?: string; outcome?: string })[];
  exceptions: ({ at: string; type: Exclude<ActivityType, 'alert-raised' | 'gate-blocked'>; issueKey: string; issueUrl: string; reason?: string; note?: string } & Who)[];
};

export type PackData = { guardrails: PackGuardrail[]; bitbucket: { included: false; note: string } };

export type Pack = {
  format: string;
  generatedAt: string;
  generatedBy: { accountId: string; name?: string };
  site: string;
  scope: PackScope;
  data: PackData;
  markdown: string;
  sha256: string;
};

export const BITBUCKET_NOTE =
  'Bitbucket merge-check results stay in Bitbucket: the two apps make no network calls to each other (Runs on Atlassian). ' +
  'They are on each pull request: the check result, the Never Twice comment and the approvals.';

// ---------- canonical JSON + hash (mirrored exactly in scripts/verify-pack.mjs) ----------

export function canonical(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map((x) => (x === undefined ? 'null' : canonical(x))).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(',')}}`;
}

export const hashOf = (p: Omit<Pack, 'sha256'>) => createHash('sha256').update(canonical(p), 'utf8').digest('hex');

// ---------- build ----------

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : `${formatDate(iso)}, ${d.toISOString().slice(11, 16)} UTC`;
};

/** The precedents linked to `p` through supersession, oldest first. */
function chainOf(p: Precedent, all: Map<string, Precedent>): Precedent[] {
  const seen = new Map<string, Precedent>();
  const stack = [p];
  while (stack.length) {
    const x = stack.pop()!;
    if (seen.has(x.id)) continue;
    seen.set(x.id, x);
    const older = x.supersedes ? all.get(x.supersedes) : undefined;
    if (older) stack.push(older);
    for (const y of all.values()) if (y.supersedes === x.id) stack.push(y);
  }
  return [...seen.values()].sort((a, b) => a.decidedAt.localeCompare(b.decidedAt));
}

const EXCEPTION_TYPES = new Set<ActivityType>(['acknowledged', 'overridden', 'dismissed', 'signoff-requested', 'reopened']);

export type PackInput = {
  scope: PackScope;
  /** Everything the caller can open, any status (history needs superseded entries too). */
  precedents: Precedent[];
  alerts: StoredAlert[];
  /** withHistory(...) output, already limited to issues the caller can open. */
  events: ActivityEvent[];
  site: string;
  generatedBy: { accountId: string; name?: string };
  now?: Date;
};

export function buildPack(i: PackInput): Pack {
  const site = i.site.replace(/\/+$/, '');
  const byId = new Map(i.precedents.map((p) => [p.id, p]));
  const alertsById = new Map(i.alerts.map((a) => [a.id, a]));
  const groups = new Map<string, Precedent[]>();
  for (const p of i.precedents) groups.set(docOf(p), [...(groups.get(docOf(p)) ?? []), p]);

  const inRange = (at: string) => i.scope.kind === 'guardrail' || (at >= i.scope.from && at <= i.scope.to);
  const events = i.events.filter((e) => inRange(e.at));

  let refs: string[];
  if (i.scope.kind === 'guardrail') {
    const want = i.scope.ref;
    const direct = groups.has(want) ? want : byId.has(want) ? docOf(byId.get(want)!) : undefined;
    if (!direct) throw new Error(`No guardrail "${want}" that you can open`);
    refs = [direct];
  } else {
    // Every guardrail with something to show in the range, in ledger order.
    const touched = new Set(events.flatMap((e) => e.precedentIds.map((id) => byId.get(id)).filter(Boolean).map((p) => docOf(p!))));
    refs = [...groups.keys()].filter((k) => touched.has(k)).sort();
  }

  const guardrails = refs.map((ref): PackGuardrail => {
    const group = groups.get(ref)!;
    const ids = new Set(group.map((p) => p.id));
    const g = mergeGuardrails(group.map((p) => p.guardrail));
    const lead = [...group].sort((a, b) => Number(!!b.guardrail) - Number(!!a.guardrail) || Number(b.status === 'active') - Number(a.status === 'active') || b.confidence - a.confidence)[0]!;
    const mine = events.filter((e) => e.precedentIds.some((id) => ids.has(id)));
    const issueUrl = (k: string) => `${site}/browse/${k}`;
    // Only statements that were actually superseded or that supersede something form a chain.
    const chain = [...new Map(group.map((p) => chainOf(p, byId)).filter((c) => c.length > 1).flat().map((p) => [p.id, p])).values()]
      .sort((a, b) => a.decidedAt.localeCompare(b.decidedAt));
    return {
      ref,
      kind: g && group.some((p) => p.kind === 'lesson') ? 'incident' : 'decision',
      title: lead.title,
      ...(g ? {
        incident: {
          id: g.incident, ...(g.severity ? { severity: g.severity } : {}), ...(g.impact ? { impact: g.impact } : {}),
          types: [...new Set([...g.incidentTypes, ...group.flatMap((p) => incidentTypesOf(p))])].map(incidentTypeLabel), owner: g.owner.names,
        },
      } : {}),
      controls: group
        .sort((a, b) => a.decidedAt.localeCompare(b.decidedAt) || a.id.localeCompare(b.id))
        .map((p) => ({
          id: p.id, ref: refOf(p), kind: p.kind, status: p.status, title: p.title, statement: p.statement,
          ...(p.rationale ? { rationale: p.rationale } : {}), decidedAt: p.decidedAt, decidedBy: p.deciderNames,
          source: { label: sourceLabel(p), url: p.source.url },
        })),
      chain: chain.length
        ? chain.map((p) => ({ id: p.id, ref: refOf(p), status: p.status, title: p.title, decidedAt: p.decidedAt, decidedBy: p.deciderNames, url: p.source.url, ...(p.supersedes ? { supersedes: p.supersedes } : {}) }))
        : [],
      operation: mine
        .filter((e): e is ActivityEvent & { type: 'alert-raised' | 'gate-blocked' } => e.type === 'alert-raised' || e.type === 'gate-blocked')
        .map((e) => ({
          at: e.at, type: e.type, issueKey: e.issueKey, issueUrl: issueUrl(e.issueKey),
          ...(e.alertType ? { alertType: e.alertType } : {}),
          ...(e.type === 'alert-raised' && e.alertId && alertsById.get(e.alertId) ? { outcome: alertsById.get(e.alertId)!.state } : {}),
        })),
      exceptions: mine
        .filter((e) => EXCEPTION_TYPES.has(e.type))
        .map((e) => ({
          at: e.at, type: e.type as PackGuardrail['exceptions'][number]['type'], issueKey: e.issueKey, issueUrl: issueUrl(e.issueKey),
          ...(e.by ? { by: e.by } : {}), ...(e.name ? { name: e.name } : {}), ...(e.role ? { role: e.role } : {}),
          ...(e.reason ? { reason: e.reason } : {}), ...(e.note ? { note: e.note } : {}),
        })),
    };
  });

  const generatedAt = (i.now ?? new Date()).toISOString();
  const data: PackData = { guardrails, bitbucket: { included: false, note: BITBUCKET_NOTE } };
  const body = { format: PACK_FORMAT, generatedAt, generatedBy: i.generatedBy, site, scope: i.scope, data };
  const unsigned = { ...body, markdown: toMarkdown(body) };
  return { ...unsigned, sha256: hashOf(unsigned) };
}

// ---------- Markdown ----------

const cell = (s: string | undefined) => (s ?? '').replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ').trim() || '–';
const EVENT_LABEL: Record<ActivityType, string> = {
  'alert-raised': 'Alert raised', 'gate-blocked': 'Transition blocked', acknowledged: 'Acknowledged', dismissed: 'Dismissed as not relevant',
  reopened: 'Reopened', overridden: 'Overridden with a new decision', 'signoff-requested': 'Sign-off requested',
};
const TYPE_LABEL: Record<string, string> = { 'repeat-incident': 'repeat incident', conflict: 'conflict', related: 'related' };

function toMarkdown(b: Omit<Pack, 'markdown' | 'sha256'>): string {
  const scope = b.scope.kind === 'guardrail' ? `Guardrail ${b.scope.ref}` : `Activity from ${formatDate(b.scope.from)} to ${formatDate(b.scope.to)}`;
  const out = [
    '# Never Twice evidence pack', '',
    `- **Scope:** ${scope}`,
    `- **Site:** ${b.site}`,
    `- **Generated:** ${when(b.generatedAt)} by ${b.generatedBy.name ?? b.generatedBy.accountId}`,
    `- **Format:** ${b.format}. The SHA-256 at the end covers this text and the JSON data; check it with \`node scripts/verify-pack.mjs <pack>.json\`.`,
    '',
  ];
  if (!b.data.guardrails.length) out.push('No guardrail had recorded activity in this scope.', '');
  for (const g of b.data.guardrails) {
    out.push(`## ${g.ref}: ${g.title}`, '');
    out.push('### 1. Incident', '');
    if (g.incident) {
      out.push(
        `- **Incident:** ${g.incident.id}`,
        `- **Severity:** ${g.incident.severity ?? 'not recorded'}`,
        `- **Impact:** ${g.incident.impact ?? 'not recorded'}`,
        `- **Incident types:** ${g.incident.types.join(', ') || 'none recorded'}`,
        `- **Guardrail owner:** ${g.incident.owner.join(', ') || 'not recorded'}`, '',
      );
    } else {
      out.push('Not an incident record: this control comes from a team decision.', '');
    }
    out.push('### 2. Control', '');
    for (const c of g.controls) {
      out.push(`- **${cell(c.statement)}** (${c.status}). ${c.decidedBy.length ? `Decided by ${c.decidedBy.join(', ')}` : 'Decider not recorded'}, ${formatDate(c.decidedAt)}. Source: [${cell(c.source.label)}](${c.source.url})`);
      if (c.rationale) out.push(`  - Why: ${cell(c.rationale)}`);
    }
    out.push('');
    if (g.chain.length) {
      out.push('Supersession chain (oldest first):', '', '| Decided | Record | Status | Statement | Decided by |', '|---|---|---|---|---|');
      for (const c of g.chain) out.push(`| ${formatDate(c.decidedAt)} | [${cell(c.ref)}](${c.url}) | ${c.status} | ${cell(c.title)} | ${cell(c.decidedBy.join(', '))} |`);
      out.push('');
    }
    out.push('### 3. Evidence of operation', '');
    if (g.operation.length) {
      out.push('| When | Work item | What happened | Current outcome |', '|---|---|---|---|');
      for (const e of g.operation) {
        const what = e.type === 'alert-raised' ? `${EVENT_LABEL[e.type]} (${TYPE_LABEL[e.alertType ?? ''] ?? 'alert'})` : EVENT_LABEL[e.type];
        out.push(`| ${when(e.at)} | [${e.issueKey}](${e.issueUrl}) | ${what} | ${e.outcome ?? '–'} |`);
      }
    } else {
      out.push('No alerts or blocks recorded in this scope.');
    }
    out.push('', `_${b.data.bitbucket.note}_`, '');
    out.push('### 4. Exceptions approved', '');
    if (g.exceptions.length) {
      out.push('| When | Work item | Exception | Approver | Role | Reason |', '|---|---|---|---|---|---|');
      for (const e of g.exceptions) {
        const reason = e.type === 'overridden' ? `${e.reason ? `${e.reason} ` : ''}New decision: ${e.note ?? ''}` : e.reason;
        out.push(`| ${when(e.at)} | [${e.issueKey}](${e.issueUrl}) | ${EVENT_LABEL[e.type]} | ${cell(e.name ?? e.by)} | ${cell(e.role)} | ${cell(reason)} |`);
      }
    } else {
      out.push('No exceptions recorded in this scope.');
    }
    out.push('');
  }
  return out.join('\n');
}

/** The .md file: the hashed Markdown plus a footer carrying the hash (the footer itself isn't hashed). */
export const markdownFile = (p: Pack) =>
  `${p.markdown}\n---\n\nSHA-256: \`${p.sha256}\`\n\nVerify: \`node scripts/verify-pack.mjs evidence.json\` (add \`evidence.md\` to check this file too).\n`;
