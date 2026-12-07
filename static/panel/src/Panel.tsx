import { invoke, router } from '@forge/bridge';
import { useCallback, useEffect, useState } from 'react';

type AlertType = 'conflict' | 'repeat-incident' | 'related';
type AlertState = 'open' | 'acknowledged' | 'overridden' | 'dismissed';
type PanelAlert = {
  id: string;
  type: AlertType;
  score: number;
  reasons: string[];
  state: AlertState;
  resolution?: { by: string; note: string; at: string };
  precedent: {
    id: string; kind: 'decision' | 'lesson' | 'constraint'; status: string; title: string; statement: string;
    rationale?: string; docRef?: string; decidedAt: string; source: { type: string; url: string; title: string };
  };
  deciders: { name: string; avatarUrl?: string }[];
};
type PanelData = { issueKey: string; checkedAt: string; alerts: PanelAlert[] };

const TYPE_LABEL: Record<AlertType, string> = { conflict: 'Conflict', 'repeat-incident': 'Repeat incident', related: 'Related' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const date = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
const groupOf = (a: PanelAlert) => a.id.slice(a.id.indexOf('#') + 1);
const sourceLabel = (a: PanelAlert) => {
  const p = a.precedent;
  if (p.docRef && p.source.title.startsWith(p.docRef)) return p.source.title;
  return p.docRef ? `${p.docRef} · ${p.source.title}` : p.source.title;
};

/** Same-site links open without the external-link prompt when they're relative. */
function openSource(url: string) {
  try {
    const u = new URL(url);
    void router.open(u.pathname + u.search + u.hash);
  } catch {
    void router.open(url);
  }
}

function Deciders({ a }: { a: PanelAlert }) {
  const verb = a.precedent.kind === 'lesson' ? 'Learned' : 'Decided';
  const names = a.deciders.map((d) => d.name);
  const who = names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(' and ');
  return (
    <span className="people">
      {a.deciders.length ? (
        <span className="avatars" aria-hidden>
          {a.deciders.slice(0, 3).map((d) => (
            <span className="avatar" key={d.name} title={d.name}>
              {d.avatarUrl ? <img src={d.avatarUrl} alt="" /> : initials(d.name)}
            </span>
          ))}
        </span>
      ) : null}
      <span>
        {verb}
        {who ? ` by ${who}` : ''}
        {date(a.precedent.decidedAt) ? `, ${date(a.precedent.decidedAt)}` : ''}
      </span>
    </span>
  );
}

type Busy = string | null;

function AlertCard({ a, busy, act }: { a: PanelAlert; busy: Busy; act: (fn: string, payload: Record<string, unknown>) => Promise<boolean> }) {
  const [overriding, setOverriding] = useState(false);
  const [statement, setStatement] = useState('');
  const [rationale, setRationale] = useState('');
  const resolved = a.state === 'dismissed' || a.state === 'overridden';
  const disabled = busy !== null;
  const group = groupOf(a);
  const doc = a.precedent.docRef ?? 'the earlier decision';

  const submitOverride = async () => {
    if (await act('overrideAlert', { group, statement, rationale })) setOverriding(false);
  };

  return (
    <article className={`card ${a.type}${resolved ? ' resolved' : ''}`} aria-label={`${TYPE_LABEL[a.type]}: ${a.precedent.title}`}>
      <div className="head">
        <span className={`lozenge ${a.type}`}>{TYPE_LABEL[a.type]}</span>
        {a.state !== 'open' ? <span className="lozenge state">{a.state}</span> : null}
        <span className="source">{sourceLabel(a)}</span>
      </div>
      <p className="title">{a.precedent.title}</p>
      {a.precedent.statement !== a.precedent.title ? <p className="statement">{a.precedent.statement}</p> : null}
      {a.precedent.rationale ? <p className="rationale">Why: {a.precedent.rationale}</p> : null}
      {!resolved ? (
        <ul className="reasons" aria-label="Why this matched">
          {a.reasons.map((r) => <li key={r}>{r}</li>)}
        </ul>
      ) : null}
      <div className="meta">
        <Deciders a={a} />
        <button className="link" onClick={() => openSource(a.precedent.source.url)}>
          Open source ↗
        </button>
      </div>

      {a.state === 'overridden' && a.resolution ? <p className="hint" style={{ marginTop: 8 }}>New decision: {a.resolution.note}</p> : null}
      {a.state === 'dismissed' && a.resolution?.note ? <p className="hint" style={{ marginTop: 8 }}>Dismissed: {a.resolution.note}</p> : null}

      {overriding ? (
        <div className="form">
          <label>
            New decision
            <textarea value={statement} onChange={(e) => setStatement(e.target.value)} placeholder="What the team decides now, in a sentence or two" autoFocus maxLength={1000} />
          </label>
          <label>
            Why (optional)
            <textarea value={rationale} onChange={(e) => setRationale(e.target.value)} placeholder="What changed since the earlier decision" maxLength={2000} />
          </label>
          <p className="hint">This records a new decision on this issue and marks {doc} as superseded.</p>
          <div className="actions" style={{ marginTop: 0 }}>
            <button className="btn primary" disabled={disabled || statement.trim().length < 10} onClick={submitOverride}>
              {busy === `override:${group}` ? 'Saving…' : 'Record decision'}
            </button>
            <button className="btn subtle" disabled={disabled} onClick={() => setOverriding(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="actions">
          {a.state === 'open' ? (
            <button className="btn" disabled={disabled} onClick={() => act('setAlertState', { group, state: 'acknowledged' })}>
              {busy === `setAlertState:${group}` ? 'Saving…' : 'Acknowledge'}
            </button>
          ) : null}
          {!resolved ? (
            <>
              <button className="btn" disabled={disabled} onClick={() => setOverriding(true)}>Override with new decision</button>
              <button className="btn subtle" disabled={disabled} onClick={() => act('setAlertState', { group, state: 'dismissed', note: 'Not relevant' })}>Dismiss (not relevant)</button>
            </>
          ) : null}
          {a.state === 'dismissed' || a.state === 'acknowledged' ? (
            <button className="btn subtle" disabled={disabled} onClick={() => act('setAlertState', { group, state: 'open' })}>Undo</button>
          ) : null}
        </div>
      )}
    </article>
  );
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
      setError('Couldn’t check this issue against the decision ledger.');
    }
  }, []);
  useEffect(() => void load(), [load]);

  const act = async (fn: string, payload: Record<string, unknown>) => {
    setBusy(`${fn === 'overrideAlert' ? 'override' : fn}:${payload.group}`);
    setError(null);
    try {
      setData((await invoke<PanelData>(fn, payload)) as PanelData);
      return true;
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message.replace(/^.*Error: /, '') : 'That didn’t work. Try again.');
      return false;
    } finally {
      setBusy(null);
    }
  };

  if (!data && !error) {
    return (
      <div className="wrap" aria-busy="true" aria-label="Checking past decisions">
        <div className="skeleton short" />
        <div className="skeleton" />
      </div>
    );
  }
  if (!data) {
    return (
      <div className="wrap">
        <p className="error" role="alert">{error}</p>
        <div className="actions"><button className="btn" onClick={load}>Try again</button></div>
      </div>
    );
  }

  const active = data.alerts.filter((a) => a.state === 'open' || a.state === 'acknowledged');
  const resolved = data.alerts.filter((a) => a.state === 'dismissed' || a.state === 'overridden');
  const open = active.filter((a) => a.state === 'open');
  const conflicts = open.filter((a) => a.type !== 'related').length;

  return (
    <div className="wrap">
      {error ? <p className="error" role="alert">{error}</p> : null}
      {active.length ? (
        <p className="summary" role="status">
          {open.length ? (
            <>
              <strong>{open.length} past {open.length === 1 ? 'decision' : 'decisions'}</strong> to look at
              {conflicts ? `, ${conflicts} in conflict with this work` : ''}.
            </>
          ) : (
            <>All precedents for this work item are acknowledged.</>
          )}
        </p>
      ) : (
        <div className="empty" role="status">
          <span className="tick" aria-hidden>✓</span>
          <span>
            <strong>No conflicting decisions.</strong> Nothing in the ledger matches this work item. Precedent checks it again
            whenever it changes.
          </span>
        </div>
      )}

      {active.map((a) => <AlertCard key={a.id} a={a} busy={busy} act={act} />)}

      {resolved.length ? (
        <>
          <button className="link resolved-toggle" onClick={() => setShowResolved((v) => !v)} aria-expanded={showResolved}>
            {showResolved ? 'Hide' : 'Show'} {resolved.length} resolved
          </button>
          {showResolved ? resolved.map((a) => <AlertCard key={a.id} a={a} busy={busy} act={act} />) : null}
        </>
      ) : null}
    </div>
  );
}
