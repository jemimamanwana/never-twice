import { invoke } from '@forge/bridge';
import { token } from '@atlaskit/tokens';
import { useCallback, useEffect, useState } from 'react';

type Totals = { created: number; updated: number; unchanged: number; removed: number; superseded: number; sources: number; errors: number };
type RescanStatus = {
  state: 'queued' | 'running' | 'done' | 'failed';
  trigger: 'manual' | 'scheduled';
  queuedAt?: string; startedAt?: string; finishedAt?: string;
  totals?: { confluence: Totals; jira: Totals };
  error?: string;
};
type Stats = {
  total: number; sources: number;
  byKind: Record<string, number>; byStatus: Record<string, number>;
  bySourceType: Record<string, number>; bySource: Record<string, number>;
  status: RescanStatus | null;
};

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString() : '');
const busy = (s?: RescanStatus | null) => s?.state === 'queued' || s?.state === 'running';

const card = {
  border: `1px solid ${token('color.border', '#091E4224')}`,
  borderRadius: 8,
  padding: token('space.200', '16px'),
  marginBottom: token('space.200', '16px'),
};

function Breakdown({ title, counts }: { title: string; counts: Record<string, number> }) {
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  return (
    <div style={{ minWidth: 160 }}>
      <h4 style={{ margin: '0 0 4px', color: token('color.text.subtle', '#44546F') }}>{title}</h4>
      {rows.length === 0 ? <div style={{ color: token('color.text.subtlest', '#626F86') }}>None</div> : null}
      {rows.map(([k, v]) => (
        <div key={k} style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
          <span>{k}</span>
          <strong>{v}</strong>
        </div>
      ))}
    </div>
  );
}

function RunLine({ s }: { s: RescanStatus }) {
  if (s.state === 'queued') return <p>Rescan queued at {when(s.queuedAt)}. It starts within a minute.</p>;
  const t = s.totals;
  const summary = t
    ? `${t.confluence.sources} pages and ${t.jira.sources} issues read; ${t.confluence.created + t.jira.created} new, ` +
      `${t.confluence.updated + t.jira.updated} updated, ${t.confluence.removed + t.jira.removed} removed` +
      (t.confluence.errors + t.jira.errors ? `, ${t.confluence.errors + t.jira.errors} failed` : '')
    : '';
  if (s.state === 'running') return <p>Rescanning since {when(s.startedAt)}… {summary}</p>;
  if (s.state === 'failed') return <p style={{ color: token('color.text.danger', '#AE2E24') }}>The last rescan stopped at {when(s.finishedAt)}: {s.error}</p>;
  return <p>Last {s.trigger} rescan finished {when(s.finishedAt)}. {summary}.</p>;
}

export function App() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const load = useCallback(async () => {
    try {
      setStats((await invoke<Stats>('getLedgerStats')) as Stats);
      setError(null);
    } catch (e) {
      setError('Couldn’t load the ledger. Try again in a moment.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  // Poll while a rescan is in flight so the numbers move without a reload.
  useEffect(() => {
    if (!busy(stats?.status)) return;
    const id = setInterval(load, 4000);
    return () => clearInterval(id);
  }, [stats?.status, load]);

  const rescan = async () => {
    setStarting(true);
    try {
      await invoke('startRescan');
      await load();
    } catch {
      setError('Couldn’t start the rescan. Try again in a moment.');
    } finally {
      setStarting(false);
    }
  };

  return (
    <main style={{ fontFamily: token('font.family.body', 'system-ui, sans-serif'), color: token('color.text', '#172B4D'), padding: token('space.300', '24px'), maxWidth: 760 }}>
      <h2 style={{ marginTop: 0 }}>Decision ledger</h2>
      {error ? <p role="alert" style={{ color: token('color.text.danger', '#AE2E24') }}>{error}</p> : null}
      {!stats && !error ? <p>Loading…</p> : null}
      {stats ? (
        <>
          <section style={card}>
            <p style={{ fontSize: 24, margin: '0 0 8px' }}>
              <strong>{stats.total}</strong> precedents from <strong>{stats.sources}</strong> pages and issues
            </p>
            {stats.total === 0 ? <p>Nothing recorded yet. Run a rescan to read your Confluence pages and Jira issues.</p> : null}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 32 }}>
              <Breakdown title="Kind" counts={stats.byKind} />
              <Breakdown title="Status" counts={stats.byStatus} />
              <Breakdown title="Source" counts={stats.bySourceType} />
              <Breakdown title="Space / project" counts={stats.bySource} />
            </div>
          </section>
          <section style={card}>
            <h3 style={{ marginTop: 0 }}>Rescan</h3>
            <p style={{ color: token('color.text.subtle', '#44546F') }}>
              Reads every page and issue the app can see. New and edited content is also picked up automatically within a few minutes, and a full rescan runs daily.
            </p>
            {stats.status ? <RunLine s={stats.status} /> : null}
            <button
              onClick={rescan}
              disabled={starting || busy(stats.status)}
              style={{
                background: token('color.background.brand.bold', '#0C66E4'), color: token('color.text.inverse', '#FFFFFF'),
                border: 'none', borderRadius: 4, padding: '8px 16px', fontWeight: 600,
                cursor: starting || busy(stats.status) ? 'not-allowed' : 'pointer', opacity: starting || busy(stats.status) ? 0.6 : 1,
              }}
            >
              {busy(stats.status) ? 'Rescanning…' : 'Rescan now'}
            </button>
          </section>
        </>
      ) : null}
    </main>
  );
}
