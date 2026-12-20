import { invoke, router } from '@forge/bridge';
import { panel as say } from '../../../src/shared/copy';
import { useCallback, useEffect, useState } from 'react';
import { useLive } from './live';

type AlertType = 'conflict' | 'repeat-incident' | 'related';
type AlertState = 'open' | 'acknowledged' | 'overridden' | 'dismissed';
type Person = { name: string; avatarUrl?: string };
type Card = {
  id: string; kind: 'decision' | 'lesson' | 'constraint'; status: string; title: string; statement: string;
  rationale?: string; docRef?: string; ref?: string; decidedAt: string;
  source: { type: string; url: string; title: string; label?: string };
  /** Payments incident types this guardrail is about, e.g. "Duplicate charge". */
  incidentTypes?: string[];
};
type PanelAlert = {
  id: string;
  type: AlertType;
  score: number;
  verdict?: string;
  reasons: string[];
  state: AlertState;
  resolution?: { by: string; note: string; at: string; role?: string; name?: string; reason?: string };
  /** What the incident cost, who owns the guardrail: shown on repeat-incident cards. */
  guardrail?: { incident: string; severity?: string; impact?: string; owner: string[]; incidentTypes: string[] };
  /** A sev-1 guardrail with approvers configured: only approvers can sign it off. */
  needsSignoff?: boolean;
  /** A sev-1 guardrail on a site with no approvers named: anyone may sign off, and the card says so. */
  openSignoff?: boolean;
  signoff?: { requestedAt: string };
  precedent: Card;
  deciders: Person[];
  goals?: { name: string; url?: string }[];
  supporting?: { type: AlertType; precedent: Card; deciders: Person[] }[];
};
type PanelData = {
  issueKey: string; checkedAt: string; alerts: PanelAlert[]; adr?: { ref: string; url: string } | { error: string };
  viewer?: { approverRole?: string }; approverRoles?: string[];
  outOfScope?: { project: string };
  /** Matches this work item's Realtime pings. */
  liveKey?: string;
};
type Authority = { role?: string; roles: string[] };
const MIN_REASON = 10;

const TYPE_LABEL: Record<AlertType, string> = { conflict: 'Conflict', 'repeat-incident': 'Repeat incident', related: 'Related' };
const COUNT_LABEL: Record<AlertType, [string, string]> = {
  conflict: ['conflict', 'conflicts'], 'repeat-incident': ['repeat incident', 'repeat incidents'], related: ['related guardrail', 'related guardrails'],
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const date = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
const groupOf = (a: PanelAlert) => a.id.slice(a.id.indexOf('#') + 1);
const sourceLabel = (p: Card) => p.source.label ?? (p.docRef && !p.source.title.includes(p.docRef) ? `${p.docRef} · ${p.source.title}` : p.source.title);
const listJoin = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const orJoin = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} or ${xs[xs.length - 1]}`);
/** Deciders and date are on the card already; alerts stored by older versions still carry them as reasons. */
const visibleReasons = (rs: string[]) => rs.filter((r) => !/^(Decided|Learned)\b/.test(r));

/** Same-site links open without the external-link prompt when they're relative. Goals live on another host: open those as-is. */
function openSource(url: string) {
  try {
    const u = new URL(url);
    void router.open(u.pathname + u.search + u.hash);
  } catch {
    void router.open(url);
  }
}

function Deciders({ p, people }: { p: Card; people: Person[] }) {
  const verb = p.kind === 'lesson' ? 'Learned' : 'Decided';
  const names = people.map((d) => d.name);
  const who = names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(' and ');
  return (
    <span className="people">
      {people.length ? (
        <span className="avatars" aria-hidden>
          {people.slice(0, 3).map((d) => (
            <span className="avatar" key={d.name} title={d.name}>
              {d.avatarUrl ? <img src={d.avatarUrl} alt="" /> : initials(d.name)}
            </span>
          ))}
        </span>
      ) : null}
      <span>
        {verb}
        {who ? ` by ${who}` : ''}
        {date(p.decidedAt) ? `, ${date(p.decidedAt)}` : ''}
      </span>
    </span>
  );
}

type Busy = string | null;
type Act = (fn: string, payload: Record<string, unknown>) => Promise<boolean>;

function Resolution({ a }: { a: PanelAlert }) {
  const r = a.resolution;
  if (!r || a.state === 'open') return null;
  const who = r.name ? `${r.name}${r.role ? ` (${r.role})` : ''}` : r.role;
  const by = who ? ` by ${who}` : '';
  const when = date(r.at) ? `, ${date(r.at)}` : '';
  if (a.state === 'overridden') {
    return <p className="hint note">Overridden{by}{when}. New decision: {r.note}{r.reason ? ` Why: ${r.reason}` : ''}</p>;
  }
  if (a.state === 'acknowledged') return <p className="hint note">Acknowledged{by}{when}{r.note ? `: ${r.note}` : '.'}</p>;
  return <p className="hint note">Dismissed{by}{when}{r.note ? `: ${r.note}` : '.'}</p>;
}

function AlertCard({ a, busy, act, auth }: { a: PanelAlert; busy: Busy; act: Act; auth: Authority }) {
  const [mode, setMode] = useState<'ack' | 'override' | null>(null);
  const [more, setMore] = useState(false);
  const [statement, setStatement] = useState('');
  const [rationale, setRationale] = useState('');
  const [reason, setReason] = useState('');
  const g = a.guardrail;
  // Only approvers sign off a sev-1 guardrail; everyone else can ask one to.
  const locked = !!a.needsSignoff && !auth.role;
  const roles = auth.roles.length ? orJoin(auth.roles) : 'an approver';
  const resolved = a.state === 'dismissed' || a.state === 'overridden';
  const disabled = busy !== null;
  const group = groupOf(a);
  const p = a.precedent;
  const doc = p.ref ?? p.docRef ?? 'the earlier decision';
  const reasons = visibleReasons(a.reasons);
  const supporting = a.supporting ?? [];

  const submitOverride = async () => {
    if (await act('overrideAlert', { group, statement, rationale })) setMode(null);
  };
  const submitAck = async () => {
    if (await act('setAlertState', { group, state: 'acknowledged', note: reason })) setMode(null);
  };

  return (
    <article className={`card ${a.type}${resolved ? ' resolved' : ''}`} aria-label={`${TYPE_LABEL[a.type]}: ${p.title}`}>
      <div className="head">
        <span className={`lozenge ${a.type}`}>{TYPE_LABEL[a.type]}</span>
        {a.state !== 'open' ? <span className="lozenge state">{a.state}</span> : null}
        {(p.incidentTypes ?? []).slice(0, 2).map((t) => <span className="chip" key={t}>{t}</span>)}
        <span className="source">{sourceLabel(p)}</span>
      </div>
      {a.verdict && !resolved ? <p className="verdict">{a.verdict}</p> : null}
      {g && a.type === 'repeat-incident' && (g.impact || g.owner.length) ? (
        <dl className="guardrail">
          {g.impact ? <><dt>Impact</dt><dd>{g.impact}</dd></> : null}
          {g.owner.length ? <><dt>Guardrail owner</dt><dd>{listJoin(g.owner)}</dd></> : null}
        </dl>
      ) : null}
      {/* A title cut from the statement ("…including during…") would just repeat it: show the sentence once. */}
      {titleIsCut(p) ? <p className="title">{p.statement}</p> : <p className="title">{p.title}</p>}
      {!titleIsCut(p) && p.statement !== p.title ? <p className="statement">{p.statement}</p> : null}

      {supporting.map((s) => (
        <div className="supporting" key={s.precedent.id}>
          <span className="supporting-label">{s.type === 'conflict' ? 'Decided afterwards' : TYPE_LABEL[s.type]}</span>
          <p className="statement">{s.precedent.statement}</p>
          <span className="supporting-meta">
            <Deciders p={s.precedent} people={s.deciders} />
            <button className="link" onClick={() => openSource(s.precedent.source.url)}>
              {s.precedent.ref ?? 'Source'} ↗
            </button>
          </span>
        </div>
      ))}

      {p.rationale ? (
        more ? (
          <p className="rationale">
            {p.rationale.startsWith('Root cause') ? '' : 'Why: '}
            {p.rationale}{' '}
            <button className="link" onClick={() => setMore(false)} aria-expanded>Show less</button>
          </p>
        ) : (
          <button className="link more" onClick={() => setMore(true)} aria-expanded={false}>Show more</button>
        )
      ) : null}

      {!resolved && reasons.length ? (
        <details className="why">
          <summary>Why this matched</summary>
          <ul className="reasons">
            {reasons.map((r) => <li key={r}>{r}</li>)}
          </ul>
        </details>
      ) : null}

      {a.goals?.length ? (
        <p className="goals">
          Supports goal:{' '}
          {a.goals.map((g, i) => (
            <span key={g.name}>
              {i ? ', ' : ''}
              {g.url ? <button className="link" onClick={() => void router.open(g.url!)}>{g.name} ↗</button> : g.name}
            </span>
          ))}
          <span className="hint"> · via Teamwork Graph</span>
        </p>
      ) : null}

      <div className="meta">
        <Deciders p={p} people={a.deciders} />
        <button className="link" onClick={() => openSource(p.source.url)}>
          Open source ↗
        </button>
      </div>

      <Resolution a={a} />
      {a.state === 'open' && locked ? (
        <p className="hint signoff">
          {g?.incident ?? 'This'} is a sev-1 guardrail: it needs sign-off from {roles}.
          {a.signoff ? ` Sign-off requested ${date(a.signoff.requestedAt)}.` : ''}
        </p>
      ) : null}
      {a.state === 'open' && a.openSignoff && !locked ? (
        <p className="hint caution" role="note">{say.openSignoff(g?.incident ?? doc)}</p>
      ) : null}

      {mode === 'ack' ? (
        <div className="form">
          <label>
            Why it’s safe to go ahead
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="E.g. server-side only, reuses the same idempotency key" autoFocus maxLength={500} />
          </label>
          <p className="hint">Saved with your name{auth.role ? ` and role (${auth.role})` : ''} and the time. The work item can then move on.</p>
          <div className="actions">
            <button className="btn primary" disabled={disabled || reason.trim().length < MIN_REASON} onClick={submitAck}>
              {busy === `setAlertState:${group}` ? 'Saving…' : 'Acknowledge'}
            </button>
            <button className="btn subtle" disabled={disabled} onClick={() => setMode(null)}>Cancel</button>
          </div>
        </div>
      ) : mode === 'override' ? (
        <div className="form">
          <label>
            New decision
            <textarea value={statement} onChange={(e) => setStatement(e.target.value)} placeholder="What the team decides now, in a sentence or two" autoFocus maxLength={1000} />
          </label>
          <label>
            Why
            <textarea value={rationale} onChange={(e) => setRationale(e.target.value)} placeholder="What changed since the earlier decision" maxLength={2000} />
          </label>
          <p className="hint">This records a new decision on this issue, signed with your name{auth.role ? ` and role (${auth.role})` : ''}, and marks {doc} as superseded.</p>
          <div className="actions">
            <button className="btn primary" disabled={disabled || statement.trim().length < MIN_REASON || rationale.trim().length < MIN_REASON} onClick={submitOverride}>
              {busy === `override:${group}` ? 'Saving…' : 'Record decision'}
            </button>
            <button className="btn subtle" disabled={disabled} onClick={() => setMode(null)}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="actions">
          {a.state === 'open' && locked ? (
            <button className="btn primary" disabled={disabled} onClick={() => act('requestSignoff', { group })}>
              {busy === `requestSignoff:${group}` ? 'Asking…' : a.signoff ? 'Ask again' : 'Request sign-off'}
            </button>
          ) : null}
          {a.state === 'open' && !locked ? (
            <button className="btn" disabled={disabled} onClick={() => setMode('ack')}>Acknowledge</button>
          ) : null}
          {!resolved && !locked ? (
            <button className="btn primary" disabled={disabled} onClick={() => setMode('override')}>Override</button>
          ) : null}
          {!resolved && !locked ? (
            <button className="link subtle-link" disabled={disabled} onClick={() => act('setAlertState', { group, state: 'dismissed', note: 'Not relevant' })}>
              Dismiss
            </button>
          ) : null}
          {a.state === 'dismissed' || a.state === 'acknowledged' ? (
            <button className="link subtle-link" disabled={disabled} onClick={() => act('setAlertState', { group, state: 'open' })}>Undo</button>
          ) : null}
        </div>
      )}
    </article>
  );
}

export const titleIsCut = (p: { title: string; statement: string }) =>
  p.title.endsWith('…') && p.statement.startsWith(p.title.slice(0, -1).trimEnd());

/** "2 guardrails to check: 1 repeat incident and 1 conflict." Counted by type, never lumped together; repeats first. */
function summaryOf(open: PanelAlert[]) {
  const order: AlertType[] = ['repeat-incident', 'conflict', 'related'];
  const parts = order
    .map((t) => [t, open.filter((a) => a.type === t).length] as const)
    .filter(([, n]) => n > 0)
    .map(([t, n]) => `${n} ${COUNT_LABEL[t][n === 1 ? 0 : 1]}`);
  return { head: `${open.length} ${open.length === 1 ? 'guardrail' : 'guardrails'}`, tail: listJoin(parts) };
}

export function Panel() {
  const [data, setData] = useState<PanelData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [showResolved, setShowResolved] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData((await invoke<PanelData>('getPanel')) as PanelData);
    } catch {
      setError(say.loadError);
    }
  }, []);
  useEffect(() => void load(), [load]);
  // Someone else acted on this work item (or a trigger re-checked it): refresh in place.
  useLive(() => { if (!busy) void load(); }, data?.liveKey);

  const act = async (fn: string, payload: Record<string, unknown>) => {
    setBusy(`${fn === 'overrideAlert' ? 'override' : fn}:${payload.group}`);
    setError(null);
    try {
      setData((await invoke<PanelData>(fn, payload)) as PanelData);
      return true;
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message.replace(/^.*Error: /, '') : say.actionError);
      return false;
    } finally {
      setBusy(null);
    }
  };

  if (!data && !error) {
    return (
      <div className="wrap" role="status" aria-busy="true" aria-label={say.checking}>
        <div className="skeleton short" />
        <div className="skeleton" />
      </div>
    );
  }
  if (!data) {
    return (
      <div className="wrap">
        <p className="error" role="alert">{error}</p>
        <div className="actions"><button className="btn" onClick={load}>{say.retry}</button></div>
      </div>
    );
  }
  if (data.outOfScope) {
    return (
      <div className="wrap">
        <div className="empty" role="status">
          <span>
            <strong>{say.outOfScopeTitle}</strong> {say.outOfScopeBody(data.outOfScope.project)}
          </span>
        </div>
      </div>
    );
  }

  const active = data.alerts.filter((a) => a.state === 'open' || a.state === 'acknowledged');
  const resolved = data.alerts.filter((a) => a.state === 'dismissed' || a.state === 'overridden');
  const open = active.filter((a) => a.state === 'open');
  const sum = summaryOf(open);
  const auth: Authority = { role: data.viewer?.approverRole, roles: data.approverRoles ?? [] };

  return (
    <div className="wrap">
      {error ? <p className="error" role="alert">{error}</p> : null}
      {data.adr ? (
        'ref' in data.adr ? (
          <p className="notice" role="status">
            Decision recorded as <strong>{data.adr.ref}</strong>.{' '}
            <button className="link" onClick={() => openSource((data.adr as { url: string }).url)}>Open the ADR page ↗</button>
          </p>
        ) : (
          <p className="notice" role="status">Decision recorded. {data.adr.error}</p>
        )
      ) : null}
      {active.length ? (
        <p className="summary" role="status">
          {open.length ? (
            <>
              <strong>{sum.head}</strong> to check: {sum.tail}.
            </>
          ) : (
            <>{say.allAcknowledged}</>
          )}
        </p>
      ) : (
        <div className="empty" role="status">
          <span className="tick" aria-hidden>✓</span>
          <span>
            <strong>{say.clearTitle}</strong> {say.clearBody}
          </span>
        </div>
      )}

      {active.map((a) => <AlertCard key={a.id} a={a} busy={busy} act={act} auth={auth} />)}

      {resolved.length ? (
        <>
          <button className="link resolved-toggle" onClick={() => setShowResolved((v) => !v)} aria-expanded={showResolved}>
            {showResolved ? 'Hide' : 'Show'} {resolved.length} resolved
          </button>
          {showResolved ? resolved.map((a) => <AlertCard key={a.id} a={a} busy={busy} act={act} auth={auth} />) : null}
        </>
      ) : null}
    </div>
  );
}
