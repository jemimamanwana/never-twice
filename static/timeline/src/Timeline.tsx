// Decision Timeline (Confluence macro): the history of a topic, oldest first, superseded entries struck through.
import { invoke, router, view } from '@forge/bridge';
import { token } from '@atlaskit/tokens';
import { useCallback, useEffect, useState } from 'react';

type Entry = {
  ref: string; kind: 'decision' | 'lesson' | 'constraint'; status: 'active' | 'superseded' | 'revoked';
  title: string; statement: string; rationale?: string; decided: string; decidedBy: string[];
  source: { label: string; url: string };
  supersededBy?: { ref: string; statement: string; decided: string };
  supportsGoals?: { name: string; url?: string }[];
};
type Result = { topic: string; found?: number; message?: string; current?: string[]; timeline?: Entry[] };

const t = {
  text: token('color.text', '#172B4D'),
  subtle: token('color.text.subtle', '#44546F'),
  subtlest: token('color.text.subtlest', '#626F86'),
  border: token('color.border', '#091E4224'),
  danger: token('color.text.danger', '#AE2E24'),
  link: token('color.link', '#0C66E4'),
  brand: token('color.border.brand', '#0C66E4'),
};
const linkBtn = { background: 'none', border: 'none', padding: 0, color: t.link, cursor: 'pointer', font: 'inherit' } as const;
const wrap = { fontFamily: token('font.family.body', 'system-ui, sans-serif'), color: t.text, fontSize: 14, lineHeight: '20px' } as const;

function open(url: string) {
  try {
    const u = new URL(url);
    // Same-site links stay relative (no external-link prompt); other hosts open as-is.
    void router.open(u.host === window.location.host ? u.pathname + u.search + u.hash : url);
  } catch {
    void router.open(url);
  }
}

function Dot({ status }: { status: Entry['status'] }) {
  const active = status === 'active';
  return (
    <span aria-hidden style={{
      position: 'absolute', left: -21, top: 4, width: 10, height: 10, borderRadius: '50%',
      background: active ? t.brand : token('elevation.surface', '#FFFFFF'), border: `2px solid ${active ? t.brand : t.subtlest}`,
    }} />
  );
}

function Item({ e }: { e: Entry }) {
  const old = e.status !== 'active';
  return (
    <li style={{ position: 'relative', listStyle: 'none', paddingBottom: 16 }}>
      <Dot status={e.status} />
      <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <span style={{ color: t.subtlest, fontSize: 12, minWidth: 80 }}>{e.decided}</span>
        <strong>{e.ref}</strong>
        {e.kind === 'lesson' ? <span style={{ fontSize: 12, color: t.subtle }}>Lesson</span> : null}
        {old ? <span style={{ fontSize: 12, color: t.subtlest }}>{e.status === 'superseded' ? `Superseded${e.supersededBy ? ` by ${e.supersededBy.ref}` : ''}` : 'Revoked'}</span> : null}
      </div>
      <div style={{ textDecoration: old ? 'line-through' : 'none', color: old ? t.subtle : t.text, marginTop: 2 }}>
        {old ? <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>No longer current: </span> : null}
        {e.statement}
      </div>
      <div style={{ fontSize: 12, color: t.subtlest, marginTop: 2, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {e.decidedBy.length ? <span>{e.kind === 'lesson' ? 'Learned by' : 'Decided by'} {e.decidedBy.slice(0, 3).join(', ')}</span> : null}
        <button style={{ ...linkBtn, fontSize: 12 }} onClick={() => open(e.source.url)}>{e.source.label} ↗</button>
        {e.supportsGoals?.map((g) => (
          <span key={g.name}>Supports goal: {g.url ? <button style={{ ...linkBtn, fontSize: 12 }} onClick={() => void router.open(g.url!)}>{g.name} ↗</button> : g.name}</span>
        ))}
      </div>
    </li>
  );
}

export function Timeline({ topic }: { topic: string }) {
  const [data, setData] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData((await invoke<Result>('getTimeline')) as Result);
    } catch {
      setError('Couldn’t load the decision history.');
    }
  }, []);
  useEffect(() => { if (topic) void load(); }, [topic, load]);

  if (!topic) {
    return (
      <div style={{ ...wrap, color: t.subtle, border: `1px dashed ${t.border}`, borderRadius: 8, padding: 16 }}>
        <strong style={{ color: t.text }}>Decision Timeline</strong>: edit this macro and choose a topic, e.g. “payment retries”.
      </div>
    );
  }
  return (
    <section style={wrap} aria-label={`Decision history: ${topic}`}>
      <div style={{ fontWeight: 600, marginBottom: 8 }}>Decision history: {topic}</div>
      {error ? <p role="alert" style={{ color: t.danger, margin: 0 }}>{error} <button style={linkBtn} onClick={load}>Retry</button></p> : null}
      {!data && !error ? (
        <div role="status" aria-busy="true" aria-label="Loading decision history">
          {[90, 70, 80].map((w) => <div key={w} aria-hidden style={{ height: 14, width: `${w}%`, borderRadius: 3, background: token('color.skeleton', '#091E420F'), marginBottom: 8 }} />)}
        </div>
      ) : null}
      {data && !data.timeline?.length ? <p role="status" style={{ color: t.subtle, margin: 0 }}>No recorded decision about “{topic}” yet. Record one from a Jira work item or ask the Precedent agent in Rovo.</p> : null}
      {data?.timeline?.length ? (
        <ol style={{ margin: 0, padding: '0 0 0 24px', borderLeft: `2px solid ${t.border}`, marginLeft: 6 }}>
          {data.timeline.map((e) => <Item key={`${e.ref}-${e.statement}`} e={e} />)}
        </ol>
      ) : null}
    </section>
  );
}

export function TopicConfig({ initial }: { initial: string }) {
  const [topic, setTopic] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const v = topic.trim().slice(0, 200);
    if (!v) return setError('Enter a topic.');
    try {
      await view.submit({ config: { topic: v } });
    } catch {
      setError('Couldn’t save the topic. Try again.');
    }
  };
  return (
    <form onSubmit={save} style={{ ...wrap, padding: 16, display: 'grid', gap: 8 }}>
      <label style={{ display: 'grid', gap: 4 }}>
        <strong>Topic</strong>
        <span style={{ fontSize: 12, color: t.subtle }}>The decision history to show, e.g. “payment retries” or “Postgres for the ledger”.</span>
        <input
          autoFocus value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={200}
          style={{ font: 'inherit', padding: '6px 8px', borderRadius: 3, color: t.text, border: `2px solid ${token('color.border.input', '#8590A2')}`, background: token('color.background.input', '#FFFFFF') }}
        />
      </label>
      {error ? <p role="alert" style={{ color: t.danger, margin: 0 }}>{error}</p> : null}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="submit" style={{ background: token('color.background.brand.bold', '#0C66E4'), color: token('color.text.inverse', '#FFFFFF'), border: 'none', borderRadius: 4, padding: '8px 16px', fontWeight: 600, cursor: 'pointer' }}>Show timeline</button>
        <button type="button" onClick={() => void view.close()} style={{ ...linkBtn, padding: '8px 12px' }}>Cancel</button>
      </div>
    </form>
  );
}
