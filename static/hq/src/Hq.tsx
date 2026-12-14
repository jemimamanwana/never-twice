// Never Twice HQ (jira:globalPage): what the ledger holds and what it has caught.
import { invoke, router } from '@forge/bridge';
import { token } from '@atlaskit/tokens';
import { useCallback, useEffect, useRef, useState } from 'react';

type AlertType = 'conflict' | 'repeat-incident' | 'related';
type HqData = {
  alerts: {
    raised: number; issues: number; caught: number; overrides: number;
    byType: Record<AlertType, number>; byState: Record<'open' | 'acknowledged' | 'overridden' | 'dismissed', number>;
  };
  recent: { issueKey: string; type: AlertType; state: string; verdict?: string; at: string; ref?: string }[];
  ledger: { total: number; byKind: Record<string, number>; byStatus: Record<string, number> };
  facets: { projects: string[]; spaces: string[] };
  siteUrl: string;
};
type Row = {
  id: string; ref: string; kind: 'decision' | 'lesson' | 'constraint'; status: 'active' | 'superseded' | 'revoked';
  title: string; statement: string; decided: string; deciders: string[]; source: { label: string; url: string }; supersededBy?: string;
};
type Filter = { query: string; kind: string; status: string; project: string };

const TYPE_LABEL: Record<AlertType, string> = { conflict: 'Conflict', 'repeat-incident': 'Repeat incident', related: 'Related' };
const KIND_LABEL = { decision: 'Decision', lesson: 'Lesson', constraint: 'Constraint' } as const;

const t = {
  text: token('color.text', '#172B4D'),
  subtle: token('color.text.subtle', '#44546F'),
  subtlest: token('color.text.subtlest', '#626F86'),
  border: token('color.border', '#091E4224'),
  danger: token('color.text.danger', '#AE2E24'),
  link: token('color.link', '#0C66E4'),
};
const box = { border: `1px solid ${t.border}`, borderRadius: 8, padding: token('space.200', '16px') };
const input = {
  font: 'inherit', fontSize: 14, padding: '6px 8px', borderRadius: 3, color: t.text,
  border: `2px solid ${token('color.border.input', '#8590A2')}`, background: token('color.background.input', '#FFFFFF'),
};
const linkBtn = { background: 'none', border: 'none', padding: 0, color: t.link, cursor: 'pointer', font: 'inherit' };

/** Same-site links open without the external-link prompt when relative. */
function open(url: string) {
  try {
    const u = new URL(url);
    void router.open(u.pathname + u.search + u.hash);
  } catch {
    void router.open(url);
  }
}

const lozenge = (bg: string, fg: string) => ({
  display: 'inline-block', padding: '0 4px', borderRadius: 3, fontSize: 11, fontWeight: 700, lineHeight: '16px',
  background: bg, color: fg,
});
const TYPE_STYLE: Record<AlertType, React.CSSProperties> = {
  conflict: lozenge(token('color.background.danger', '#FFECEB'), token('color.text.danger', '#AE2E24')),
  'repeat-incident': lozenge(token('color.background.warning', '#FFF7D6'), token('color.text.warning', '#A54800')),
  related: lozenge(token('color.background.neutral', '#091E420F'), t.subtle),
};

function Tile({ value, label, hint }: { value: number; label: string; hint?: string }) {
  return (
    <div style={{ ...box, minWidth: 140, flex: '1 1 140px' }}>
      <div style={{ fontSize: 28, fontWeight: 600, lineHeight: '32px' }}>{value}</div>
      <div style={{ fontWeight: 600 }}>{label}</div>
      {hint ? <div style={{ fontSize: 12, color: t.subtlest, marginTop: 2 }}>{hint}</div> : null}
    </div>
  );
}

function Skeleton({ h = 16, w = '100%' }: { h?: number; w?: number | string }) {
  return <div aria-hidden style={{ height: h, width: w, borderRadius: 3, background: token('color.skeleton', '#091E420F'), marginBottom: 8 }} />;
}

function LedgerRow({ r }: { r: Row }) {
  const old = r.status !== 'active';
  return (
    <li style={{ padding: '12px 0', borderTop: `1px solid ${t.border}`, listStyle: 'none' }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <strong>{r.ref}</strong>
        <span style={lozenge(token('color.background.neutral', '#091E420F'), t.subtle)}>{KIND_LABEL[r.kind]}</span>
        {old ? <span style={lozenge(token('color.background.neutral', '#091E420F'), t.subtlest)}>{r.status}{r.supersededBy ? ` by ${r.supersededBy}` : ''}</span> : null}
        <span style={{ color: t.subtlest, fontSize: 12 }}>{r.decided}{r.deciders.length ? ` · ${r.deciders.slice(0, 3).join(', ')}` : ''}</span>
      </div>
      <div style={{ marginTop: 4, textDecoration: old ? 'line-through' : 'none', color: old ? t.subtle : t.text }}>{r.statement}</div>
      <button style={{ ...linkBtn, fontSize: 12, marginTop: 4 }} onClick={() => open(r.source.url)}>{r.source.label} ↗</button>
    </li>
  );
}

export function Hq() {
  const [data, setData] = useState<HqData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [rowsError, setRowsError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>({ query: '', kind: '', status: 'active', project: '' });
  const seq = useRef(0);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData((await invoke<HqData>('getHq')) as HqData);
    } catch {
      setError('Couldn’t load Never Twice HQ. Try again in a moment.');
    }
  }, []);

  const search = useCallback(async (f: Filter) => {
    const mine = ++seq.current; // drop answers to older searches
    setRowsError(null);
    try {
      const r = (await invoke<{ rows: Row[] }>('browseLedger', f)) as { rows: Row[] };
      if (mine === seq.current) setRows(r.rows);
    } catch {
      if (mine === seq.current) setRowsError('Couldn’t load decisions. Try again.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  // Typing waits a moment; menus apply at once.
  useEffect(() => {
    const id = setTimeout(() => void search(filter), filter.query ? 300 : 0);
    return () => clearTimeout(id);
  }, [filter, search]);

  const set = (k: keyof Filter) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setFilter({ ...filter, [k]: e.target.value });

  return (
    <main style={{ fontFamily: token('font.family.body', 'system-ui, sans-serif'), color: t.text, padding: token('space.300', '24px'), maxWidth: 960 }}>
      <h1 style={{ marginTop: 0, fontSize: 24 }}>Never Twice HQ</h1>
      <p style={{ color: t.subtle, marginTop: -8 }}>Your team’s decisions and incident lessons, and the work they’ve stopped from repeating history.</p>

      {error ? (
        <div role="alert" style={{ ...box, color: t.danger, marginBottom: 16 }}>
          {error} <button style={linkBtn} onClick={load}>Retry</button>
        </div>
      ) : null}

      <section aria-label="Alert stats" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 24 }}>
        {data ? (
          <>
            <Tile value={data.ledger.total} label="In the ledger" hint={`${data.ledger.byKind.decision ?? 0} decisions · ${data.ledger.byKind.lesson ?? 0} lessons`} />
            <Tile value={data.alerts.raised} label="Alerts raised" hint={`on ${data.alerts.issues} work item${data.alerts.issues === 1 ? '' : 's'}`} />
            <Tile value={data.alerts.caught} label="Conflicts caught" hint={`${data.alerts.byType.conflict} conflicts · ${data.alerts.byType['repeat-incident']} repeat incidents`} />
            <Tile value={data.alerts.overrides} label="Overrides" hint="Recorded as new decisions" />
          </>
        ) : !error ? (
          [0, 1, 2, 3].map((i) => <div key={i} style={{ ...box, flex: '1 1 140px' }}><Skeleton h={28} w={48} /><Skeleton w="70%" /></div>)
        ) : null}
      </section>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(240px, 1fr)', gap: 24, alignItems: 'start' }}>
        <section aria-labelledby="ledger-h">
          <h2 id="ledger-h" style={{ fontSize: 18, margin: '0 0 8px' }}>Decision ledger</h2>
          <div role="search" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
            <input aria-label="Search decisions" placeholder="Search, e.g. payment retries" value={filter.query} onChange={set('query')} style={{ ...input, flex: '1 1 200px' }} />
            <select aria-label="Kind" value={filter.kind} onChange={set('kind')} style={input}>
              <option value="">All kinds</option><option value="decision">Decisions</option><option value="lesson">Lessons</option><option value="constraint">Constraints</option>
            </select>
            <select aria-label="Status" value={filter.status} onChange={set('status')} style={input}>
              <option value="">Any status</option><option value="active">Active</option><option value="superseded">Superseded</option><option value="revoked">Revoked</option>
            </select>
            <select aria-label="Project" value={filter.project} onChange={set('project')} style={input}>
              <option value="">All projects</option>
              {(data?.facets.projects ?? []).map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
          {rowsError ? <p role="alert" style={{ color: t.danger }}>{rowsError} <button style={linkBtn} onClick={() => search(filter)}>Retry</button></p> : null}
          {!rows && !rowsError ? <div aria-busy="true" role="status" aria-label="Loading decisions"><Skeleton /><Skeleton w="80%" /><Skeleton w="90%" /></div> : null}
          {rows && rows.length === 0 ? (
            <p role="status" style={{ color: t.subtle }}>
              {filter.query ? <>No recorded decision matches “{filter.query}”. Record one from any work item, or ask the Never Twice agent in Rovo.</> : <>Nothing matches these filters.</>}
            </p>
          ) : null}
          {rows && rows.length ? (
            <>
              <p role="status" style={{ color: t.subtlest, fontSize: 12, margin: '0 0 4px' }}>{rows.length} shown{filter.query ? ', most relevant first' : ', newest first'}</p>
              <ul style={{ margin: 0, padding: 0 }}>{rows.map((r) => <LedgerRow key={r.id} r={r} />)}</ul>
            </>
          ) : null}
        </section>

        <section aria-labelledby="recent-h" style={box}>
          <h2 id="recent-h" style={{ fontSize: 16, margin: '0 0 8px' }}>Recent alerts</h2>
          {!data && !error ? <><Skeleton /><Skeleton w="60%" /></> : null}
          {data && data.recent.length === 0 ? <p style={{ color: t.subtle, margin: 0 }}>No alerts yet. Never Twice checks every work item when it’s created or edited.</p> : null}
          <ul style={{ margin: 0, padding: 0 }}>
            {data?.recent.map((a) => (
              <li key={`${a.issueKey}-${a.at}-${a.ref}`} style={{ listStyle: 'none', padding: '8px 0', borderTop: `1px solid ${t.border}` }}>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                  <button style={{ ...linkBtn, fontWeight: 600 }} onClick={() => open(`${data.siteUrl}/browse/${a.issueKey}`)}>{a.issueKey}</button>
                  <span style={TYPE_STYLE[a.type]}>{TYPE_LABEL[a.type]}</span>
                  {a.ref ? <span style={{ fontSize: 12, color: t.subtlest }}>vs {a.ref}</span> : null}
                  {a.state !== 'open' ? <span style={{ fontSize: 12, color: t.subtlest }}>· {a.state}</span> : null}
                </div>
                {a.verdict ? <div style={{ fontSize: 12, color: t.subtle, marginTop: 2 }}>{a.verdict}</div> : null}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}
