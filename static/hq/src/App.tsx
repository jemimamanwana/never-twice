import { invoke } from '@forge/bridge';
import { token } from '@atlaskit/tokens';
import { useCallback, useEffect, useState } from 'react';

type Totals = { created: number; updated: number; unchanged: number; removed: number; superseded: number; sources: number; errors: number; skipped?: number };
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

type Settings = { alertThreshold: number; largeLedgerThreshold: number; minTextScore: number; minMatchedTerms: number; repeatIncidentText: number; maxAlerts: number };
const FIELDS: { key: keyof Settings; label: string; help: string; step: number; min: number; max: number }[] = [
  { key: 'alertThreshold', label: 'Alert threshold', help: 'Minimum overall score (0–1) while the ledger is small (up to 100 entries). Higher means fewer, surer alerts.', step: 0.05, min: 0, max: 1 },
  { key: 'largeLedgerThreshold', label: 'Alert threshold, large ledger', help: 'Minimum score once the ledger holds 1,000 entries or more. In between, the threshold rises gradually. A big ledger needs surer matches to stay quiet.', step: 0.01, min: 0, max: 1 },
  { key: 'minTextScore', label: 'Minimum text match', help: 'Share of a decision’s key words that must appear in the work item (0–1).', step: 0.05, min: 0, max: 1 },
  { key: 'minMatchedTerms', label: 'Minimum shared words', help: 'Distinct words in common for a plain match. A clear conflict can rest on one decisive word.', step: 1, min: 1, max: 10 },
  { key: 'repeatIncidentText', label: 'Repeat-incident similarity', help: 'How close a work item must be to an incident lesson to flag a repeat (0–1).', step: 0.05, min: 0, max: 1 },
  { key: 'maxAlerts', label: 'Alerts per issue', help: 'At most this many documents are shown on one work item.', step: 1, min: 1, max: 20 },
];

function SettingsForm() {
  const [s, setS] = useState<Settings | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    invoke<Settings>('getSettings').then((v) => setS(v as Settings)).catch(() => setMsg({ ok: false, text: 'Couldn’t load settings.' }));
  }, []);
  if (!s) return msg ? <p style={{ color: token('color.text.danger', '#AE2E24') }}>{msg.text}</p> : <p>Loading…</p>;
  const save = async () => {
    setSaving(true);
    setMsg(null);
    try {
      setS((await invoke<Settings>('saveSettings', s)) as Settings);
      setMsg({ ok: true, text: 'Saved. New checks use these values.' });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message.replace(/^.*Error: /, '') : 'Couldn’t save.' });
    } finally {
      setSaving(false);
    }
  };
  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 16 }}>
        {FIELDS.map((f) => (
          <label key={f.key} style={{ display: 'grid', gap: 4, fontSize: 12, color: token('color.text.subtle', '#44546F') }}>
            <strong style={{ color: token('color.text', '#172B4D'), fontSize: 14 }}>{f.label}</strong>
            <input
              type="number" step={f.step} min={f.min} max={f.max} value={s[f.key]}
              onChange={(e) => setS({ ...s, [f.key]: Number(e.target.value) })}
              style={{ font: 'inherit', fontSize: 14, padding: '6px 8px', width: 120, borderRadius: 3, border: `2px solid ${token('color.border.input', '#8590A2')}`, background: token('color.background.input', '#FFFFFF'), color: token('color.text', '#172B4D') }}
            />
            {f.help}
          </label>
        ))}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 16 }}>
        <button onClick={save} disabled={saving} style={{ background: token('color.background.brand.bold', '#0C66E4'), color: token('color.text.inverse', '#FFFFFF'), border: 'none', borderRadius: 4, padding: '8px 16px', fontWeight: 600, cursor: 'pointer' }}>
          {saving ? 'Saving…' : 'Save thresholds'}
        </button>
        {msg ? <span role="status" style={{ color: msg.ok ? token('color.text.success', '#216E4E') : token('color.text.danger', '#AE2E24') }}>{msg.text}</span> : null}
      </div>
    </div>
  );
}

type Scope = { spaceKeys: string[]; projectKeys: string[] };

const inputStyle = {
  font: 'inherit', fontSize: 14, padding: '6px 8px', borderRadius: 3,
  border: `2px solid ${token('color.border.input', '#8590A2')}`, background: token('color.background.input', '#FFFFFF'), color: token('color.text', '#172B4D'),
};

/** Which spaces and projects Never Twice reads. Kept as text while editing; the server validates and normalises. */
function ScopeForm() {
  const [spaces, setSpaces] = useState<string | null>(null);
  const [projects, setProjects] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const show = (s: Scope) => {
    setSpaces(s.spaceKeys.join(', '));
    setProjects(s.projectKeys.join(', '));
  };
  useEffect(() => {
    invoke<Scope>('getScope').then((v) => show(v as Scope)).catch(() => setMsg({ ok: false, text: 'Couldn’t load the scope.' }));
  }, []);
  if (spaces === null) return msg ? <p style={{ color: token('color.text.danger', '#AE2E24') }}>{msg.text}</p> : <p>Loading…</p>;
  const save = async () => {
    setSaving(true);
    setMsg(null);
    try {
      show((await invoke<Scope>('saveScope', { spaceKeys: spaces, projectKeys: projects })) as Scope);
      setMsg({ ok: true, text: 'Saved. Triggers use it now; run a rescan to read anything newly included.' });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message.replace(/^.*Error: /, '') : 'Couldn’t save.' });
    } finally {
      setSaving(false);
    }
  };
  const field = (label: string, help: string, value: string, set: (v: string) => void) => (
    <label style={{ display: 'grid', gap: 4, fontSize: 12, color: token('color.text.subtle', '#44546F') }}>
      <strong style={{ color: token('color.text', '#172B4D'), fontSize: 14 }}>{label}</strong>
      <input type="text" value={value} onChange={(e) => set(e.target.value)} style={{ ...inputStyle, width: 260 }} />
      {help}
    </label>
  );
  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24 }}>
        {field('Confluence spaces', 'Space keys, separated by commas. Leave empty to read no pages.', spaces, setSpaces)}
        {field('Jira projects', 'Project keys, separated by commas. Leave empty to read no issues.', projects, setProjects)}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 16 }}>
        <button onClick={save} disabled={saving} style={{ background: token('color.background.brand.bold', '#0C66E4'), color: token('color.text.inverse', '#FFFFFF'), border: 'none', borderRadius: 4, padding: '8px 16px', fontWeight: 600, cursor: 'pointer' }}>
          {saving ? 'Saving…' : 'Save scope'}
        </button>
        {msg ? <span role="status" style={{ color: msg.ok ? token('color.text.success', '#216E4E') : token('color.text.danger', '#AE2E24') }}>{msg.text}</span> : null}
      </div>
    </div>
  );
}

type Approver = { accountId: string; role: string; name?: string };
const ROLES = ['Head of Payments', 'Risk & Compliance', 'Payments Engineering Lead', 'CISO'];

function ApproversForm() {
  const [list, setList] = useState<Approver[] | null>(null);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ accountId: string; name: string }[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const fail = (e: unknown, fallback: string) => setMsg({ ok: false, text: e instanceof Error && e.message ? e.message.replace(/^.*Error: /, '') : fallback });
  useEffect(() => {
    invoke<Approver[]>('getApprovers').then((v) => setList(v as Approver[])).catch(() => setMsg({ ok: false, text: 'Couldn’t load the approvers.' }));
  }, []);
  if (list === null) return msg ? <p style={{ color: token('color.text.danger', '#AE2E24') }}>{msg.text}</p> : <p>Loading…</p>;
  const search = async () => {
    setMsg(null);
    try {
      const users = (await invoke<{ accountId: string; name: string }[]>('searchUsers', { query })) as { accountId: string; name: string }[];
      setFound(users.filter((u) => !list.some((a) => a.accountId === u.accountId)));
      if (!users.length) setMsg({ ok: false, text: 'No one found. Try part of a name.' });
    } catch (e) {
      fail(e, 'Couldn’t search users.');
    }
  };
  const save = async () => {
    setSaving(true);
    setMsg(null);
    try {
      setList((await invoke<Approver[]>('saveApprovers', list)) as Approver[]);
      setMsg({ ok: true, text: 'Saved. Sev-1 guardrails now need sign-off from one of these people.' });
    } catch (e) {
      fail(e, 'Couldn’t save.');
    } finally {
      setSaving(false);
    }
  };
  const setRole = (i: number, role: string) => setList(list.map((a, j) => (j === i ? { ...a, role } : a)));
  return (
    <div>
      {list.length ? (
        <table style={{ borderCollapse: 'collapse', marginBottom: 12 }}>
          <thead>
            <tr><th style={th}>Approver</th><th style={th}>Role</th><th style={th}><span style={{ position: 'absolute', left: -9999 }}>Remove</span></th></tr>
          </thead>
          <tbody>
            {list.map((a, i) => (
              <tr key={a.accountId}>
                <td style={td}>{a.name ?? a.accountId}</td>
                <td style={td}>
                  <input aria-label={`Role for ${a.name ?? a.accountId}`} list="approver-roles" value={a.role} onChange={(e) => setRole(i, e.target.value)} style={{ ...inputStyle, width: 220 }} maxLength={60} />
                </td>
                <td style={td}><button onClick={() => setList(list.filter((_, j) => j !== i))} style={linkButton}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p role="note" style={{ marginTop: 0, padding: '8px 12px', borderRadius: 4, background: token('color.background.warning', '#FFF7D6'), color: token('color.text.warning', '#7F5F01') }}>
          <strong>No sev-1 approvers are set.</strong> Until you name some, anyone who can edit a work item can acknowledge or override a sev-1 guardrail with a written reason, or dismiss it. Separation of duties still holds: nobody can sign off a guardrail they own, or work they reported or are assigned. Name approvers before you rely on Never Twice for real payments work.
        </p>
      )}
      <datalist id="approver-roles">{ROLES.map((r) => <option key={r} value={r} />)}</datalist>
      <div style={{ display: 'flex', alignItems: 'end', gap: 8, flexWrap: 'wrap' }}>
        <label style={{ display: 'grid', gap: 4, fontSize: 12, color: token('color.text.subtle', '#44546F') }}>
          <strong style={{ color: token('color.text', '#172B4D'), fontSize: 14 }}>Add an approver</strong>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void search()} placeholder="Name" style={{ ...inputStyle, width: 220 }} />
        </label>
        <button onClick={search} disabled={query.trim().length < 2} style={secondaryButton}>Search</button>
      </div>
      {found.length ? (
        <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0' }}>
          {found.map((u) => (
            <li key={u.accountId}>
              <button style={linkButton} onClick={() => { setList([...list, { accountId: u.accountId, name: u.name, role: ROLES[0]! }]); setFound([]); setQuery(''); }}>
                Add {u.name}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 16 }}>
        <button onClick={save} disabled={saving} style={{ background: token('color.background.brand.bold', '#0C66E4'), color: token('color.text.inverse', '#FFFFFF'), border: 'none', borderRadius: 4, padding: '8px 16px', fontWeight: 600, cursor: 'pointer' }}>
          {saving ? 'Saving…' : 'Save approvers'}
        </button>
        {msg ? <span role="status" style={{ color: msg.ok ? token('color.text.success', '#216E4E') : token('color.text.danger', '#AE2E24') }}>{msg.text}</span> : null}
      </div>
    </div>
  );
}

function BitbucketForm() {
  const [globs, setGlobs] = useState<string | null>(null);
  const [file, setFile] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const fail = (e: unknown, fallback: string) => setMsg({ ok: false, text: e instanceof Error && e.message ? e.message.replace(/^.*Error: /, '') : fallback });
  useEffect(() => {
    invoke<{ glob: string }[]>('getProtectedPaths').then((v) => setGlobs((v as { glob: string }[]).map((p) => p.glob).join('\n'))).catch(() => setMsg({ ok: false, text: 'Couldn’t load the protected paths.' }));
  }, []);
  if (globs === null) return msg ? <p style={{ color: token('color.text.danger', '#AE2E24') }}>{msg.text}</p> : <p>Loading…</p>;
  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const v = (await invoke<{ glob: string }[]>('saveProtectedPaths', { globs })) as { glob: string }[];
      setGlobs(v.map((p) => p.glob).join('\n'));
      setMsg({ ok: true, text: 'Saved. Export again so Bitbucket picks it up.' });
    } catch (e) {
      fail(e, 'Couldn’t save.');
    } finally {
      setBusy(false);
    }
  };
  const exportFile = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const json = JSON.stringify(await invoke('exportGuardrails'), null, 2) + '\n';
      setFile(json);
      // Download where the browser allows it; the text box below always works (copy and commit it).
      try {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
        a.download = 'guardrails.json';
        a.click();
        URL.revokeObjectURL(a.href);
      } catch { /* sandboxed: the text box is the fallback */ }
      setMsg({ ok: true, text: 'Exported. Commit it to the target branch as .nevertwice/guardrails.json.' });
    } catch (e) {
      fail(e, 'Couldn’t export.');
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(file ?? '');
      setMsg({ ok: true, text: 'Copied.' });
    } catch {
      setMsg({ ok: false, text: 'Copy isn’t allowed here. Select the text and copy it.' });
    }
  };
  return (
    <div>
      <label style={{ display: 'grid', gap: 4, fontSize: 12, color: token('color.text.subtle', '#44546F') }}>
        <strong style={{ color: token('color.text', '#172B4D'), fontSize: 14 }}>Protected code paths</strong>
        <textarea value={globs} onChange={(e) => setGlobs(e.target.value)} rows={3} style={{ ...inputStyle, width: 360, fontFamily: 'monospace' }} />
        One glob per line, e.g. **/ledger/** or src/payments/**. A change there needs an approver.
      </label>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 12, flexWrap: 'wrap' }}>
        <button onClick={save} disabled={busy} style={secondaryButton}>Save paths</button>
        <button onClick={exportFile} disabled={busy} style={{ background: token('color.background.brand.bold', '#0C66E4'), color: token('color.text.inverse', '#FFFFFF'), border: 'none', borderRadius: 4, padding: '8px 16px', fontWeight: 600, cursor: 'pointer' }}>
          {busy ? 'Working…' : 'Export guardrails for Bitbucket'}
        </button>
        {msg ? <span role="status" style={{ color: msg.ok ? token('color.text.success', '#216E4E') : token('color.text.danger', '#AE2E24') }}>{msg.text}</span> : null}
      </div>
      {file ? (
        <div style={{ marginTop: 12 }}>
          <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
            <strong style={{ fontSize: 14 }}>.nevertwice/guardrails.json</strong>
            <textarea readOnly value={file} rows={12} style={{ ...inputStyle, width: '100%', fontFamily: 'monospace', fontSize: 12 }} />
          </label>
          <button onClick={copy} style={{ ...secondaryButton, marginTop: 8 }}>Copy</button>
        </div>
      ) : null}
    </div>
  );
}

const th = { textAlign: 'left' as const, fontSize: 12, color: token('color.text.subtle', '#44546F'), padding: '4px 12px 4px 0', position: 'relative' as const };
const td = { padding: '4px 12px 4px 0' };
const linkButton = { background: 'none', border: 'none', padding: 0, color: token('color.link', '#0C66E4'), cursor: 'pointer', font: 'inherit' };
const secondaryButton = { background: token('color.background.neutral', '#091E420F'), color: token('color.text', '#172B4D'), border: 'none', borderRadius: 4, padding: '8px 12px', cursor: 'pointer', font: 'inherit' };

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
      (t.confluence.errors + t.jira.errors ? `, ${t.confluence.errors + t.jira.errors} failed` : '') +
      ((t.confluence.skipped ?? 0) + (t.jira.skipped ?? 0) ? `, ${(t.confluence.skipped ?? 0) + (t.jira.skipped ?? 0)} outside the scope ignored` : '')
    : '';
  if (s.state === 'running') return <p>Rescanning since {when(s.startedAt)}… {summary}</p>;
  if (s.state === 'failed') return <p style={{ color: token('color.text.danger', '#AE2E24') }}>The last rescan stopped at {when(s.finishedAt)}: {s.error}</p>;
  return <p>Last {s.trigger} rescan finished {when(s.finishedAt)}. {summary}.</p>;
}

type DemoState = {
  projectKey: string; spaceKey: string; state: 'queued' | 'loading' | 'loaded' | 'clearing' | 'cleared' | 'failed';
  issues: Record<string, string>; pages: Record<string, string>; error?: string; startedAt?: string; finishedAt?: string; runs: number[];
};
type ResetStatus = {
  state: 'idle' | 'queued' | 'running' | 'done' | 'failed'; startedAt?: string; finishedAt?: string; error?: string;
  summary?: { decisionsRemoved: number; restored: string[]; pagesDeleted: number; issues: Record<string, string[]> };
};
/** `reset` is present only where the development-only demo reset is switched on. */
type Demo = { state: DemoState | null; size: { pages: number; issues: number; people: number }; reset?: ResetStatus };
const resetBusy = (r?: ResetStatus) => !!r && ['queued', 'running'].includes(r.state);
const resetLine = (r?: ResetStatus) => !r || r.state === 'idle' ? null
  : r.state === 'queued' ? 'Reset queued. It starts within a minute.'
  : r.state === 'running' ? 'Resetting for another take…'
  : r.state === 'failed' ? `Reset stopped: ${r.error ?? 'unknown error'}`
  : `Ready for another take. ${r.summary ? `Removed ${r.summary.decisionsRemoved} override decision${r.summary.decisionsRemoved === 1 ? '' : 's'} and ${r.summary.pagesDeleted} ADR page${r.summary.pagesDeleted === 1 ? '' : 's'}; active again: ${r.summary.restored.join(', ') || 'nothing to restore'}. ${Object.entries(r.summary.issues).map(([k, v]) => `${k}: ${v.join('; ')}`).join('. ')}.` : ''}`;
const demoBusy = (s?: DemoState | null) => !!s && ['queued', 'loading', 'clearing'].includes(s.state);
const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** "Load the demo company": the fictional Kopano Pay, into an empty project and a space the admin names. */
function DemoForm() {
  const [demo, setDemo] = useState<Demo | null>(null);
  const [project, setProject] = useState('');
  const [space, setSpace] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [sending, setSending] = useState(false);
  const refresh = useCallback(async () => {
    try {
      const d = (await invoke('getDemo')) as Demo;
      setDemo(d);
      if (d.state) { setProject((p) => p || d.state!.projectKey); setSpace((x) => x || d.state!.spaceKey); }
    } catch {
      setMsg({ ok: false, text: 'Couldn’t read the demo status.' });
    }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (!demoBusy(demo?.state) && !resetBusy(demo?.reset)) return;
    const id = setInterval(refresh, 3000);
    return () => clearInterval(id);
  }, [demo?.state, demo?.reset, refresh]);

  const send = async (fn: 'loadDemoCompany' | 'clearDemoCompany' | 'resetDemoTakes') => {
    setSending(true);
    setMsg(null);
    try {
      const r = (await invoke(fn, fn === 'loadDemoCompany' ? { projectKey: project, spaceKey: space } : {})) as Partial<Demo>;
      setDemo((d) => (fn === 'resetDemoTakes' ? { ...d!, reset: r.reset } : { ...(r as Demo), reset: d?.reset }));
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message.replace(/^.*Error: /, '') : 'That didn’t go through. Try again.' });
    } finally {
      setSending(false);
    }
  };
  if (!demo) return msg ? <p style={{ color: token('color.text.danger', '#AE2E24') }}>{msg.text}</p> : <p>Loading…</p>;
  const s = demo.state;
  const made = s ? `${Object.keys(s.pages).length} of ${demo.size.pages} pages, ${Object.keys(s.issues).length} of ${demo.size.issues} work items` : '';
  const line = !s ? null
    : s.state === 'queued' ? 'Queued. It starts within a minute.'
    : s.state === 'loading' ? `Writing the demo company… ${made}.`
    : s.state === 'loaded' ? `Loaded into ${s.projectKey} and ${s.spaceKey}: ${made}, then read into the ledger. Last load took ${secs(s.runs[s.runs.length - 1] ?? 0)}${s.runs.length > 1 ? ` (runs so far: ${s.runs.map(secs).join(', ')})` : ''}.`
    : s.state === 'clearing' ? 'Clearing the demo company…'
    : s.state === 'cleared' ? `Cleared from ${s.projectKey} and ${s.spaceKey}.`
    : `Stopped: ${s.error ?? 'unknown error'} (${made} so far)`;
  const btn = (primary: boolean) => ({
    background: primary ? token('color.background.brand.bold', '#0C66E4') : token('color.background.neutral', '#091E420F'),
    color: primary ? token('color.text.inverse', '#FFFFFF') : token('color.text', '#172B4D'),
    border: 'none', borderRadius: 4, padding: '8px 16px', fontWeight: 600, cursor: 'pointer',
  });
  const field = (label: string, help: string, value: string, set: (v: string) => void) => (
    <label style={{ display: 'grid', gap: 4, fontSize: 12, color: token('color.text.subtle', '#44546F') }}>
      <strong style={{ color: token('color.text', '#172B4D'), fontSize: 14 }}>{label}</strong>
      <input type="text" value={value} onChange={(e) => set(e.target.value)} style={{ ...inputStyle, width: 200 }} />
      {help}
    </label>
  );
  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24 }}>
        {field('Empty Jira project', 'Team- or company-managed. It must have no work items yet.', project, setProject)}
        {field('Confluence space', 'An existing space. Only the demo pages are added.', space, setSpace)}
      </div>
      {line ? <p role="status" style={{ color: s?.state === 'failed' ? token('color.text.danger', '#AE2E24') : undefined }}>{line}</p> : null}
      {resetLine(demo.reset) ? <p role="status" style={{ color: demo.reset?.state === 'failed' ? token('color.text.danger', '#AE2E24') : undefined }}>{resetLine(demo.reset)}</p> : null}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 16 }}>
        <button onClick={() => send('loadDemoCompany')} disabled={sending || demoBusy(s)} style={btn(true)}>
          {s?.state === 'failed' ? 'Finish loading' : 'Load the demo company'}
        </button>
        {s && s.state !== 'cleared' ? <button onClick={() => send('clearDemoCompany')} disabled={sending || demoBusy(s)} style={btn(false)}>Clear demo</button> : null}
        {demo.reset ? <button onClick={() => send('resetDemoTakes')} disabled={sending || demoBusy(s) || resetBusy(demo.reset)} style={btn(false)}>Reset for another take</button> : null}
        {msg ? <span role="alert" style={{ color: token('color.text.danger', '#AE2E24') }}>{msg.text}</span> : null}
      </div>
    </div>
  );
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
            <h3 style={{ marginTop: 0 }}>Alert thresholds</h3>
            <p style={{ color: token('color.text.subtle', '#44546F'), marginTop: 0 }}>
              The defaults are tuned on the Kopano Pay eval: 10 of 10 known conflicts caught, no false alerts on 10 unrelated issues.
            </p>
            <SettingsForm />
          </section>
          <section style={card}>
            <h3 style={{ marginTop: 0 }}>What Never Twice reads</h3>
            <p style={{ color: token('color.text.subtle', '#44546F'), marginTop: 0 }}>
              Only these spaces and projects feed the ledger. Everything else on the site is ignored by rescans and by the live triggers.
            </p>
            <ScopeForm />
          </section>
          <section style={card}>
            <h3 style={{ marginTop: 0 }}>Who signs off sev-1 guardrails</h3>
            <p style={{ color: token('color.text.subtle', '#44546F'), marginTop: 0 }}>
              When a work item would repeat a sev-1 incident, only these people can acknowledge or override the alert. Everyone else can ask them for sign-off with one click. Every sign-off is saved with a reason, the approver’s name and role, and the time.
            </p>
            <ApproversForm />
          </section>
          <section style={card}>
            <h3 style={{ marginTop: 0 }}>Bitbucket merge check</h3>
            <p style={{ color: token('color.text.subtle', '#44546F'), marginTop: 0 }}>
              The Never Twice for Bitbucket app blocks pull requests that would repeat a past incident. It reads its rules from the repository, so nothing leaves Atlassian: export the active guardrails, the approvers above and these paths, then commit the file to the branch pull requests merge into.
            </p>
            <BitbucketForm />
          </section>
          <section style={card}>
            <h3 style={{ marginTop: 0 }}>Load the demo company</h3>
            <p style={{ color: token('color.text.subtle', '#44546F'), marginTop: 0 }}>
              Kopano Pay is a fictional payments company: its postmortems, ADRs and payments work items, with the INC-12 duplicate-charge incident at the centre. Every page and work item says it is invented. Load it into an empty project to see Never Twice catch a repeat incident in minutes. Clear demo removes exactly what was added.
            </p>
            <DemoForm />
          </section>
          <section style={card}>
            <h3 style={{ marginTop: 0 }}>Rescan</h3>
            <p style={{ color: token('color.text.subtle', '#44546F') }}>
              Reads every page and issue in the spaces and projects above. New and edited content there is also picked up automatically within a few minutes, and a full rescan runs daily.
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
