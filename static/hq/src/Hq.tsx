// Never Twice HQ (jira:globalPage): guardrails and what they caught, the activity timeline, and
// evidence packs for audits. Atlaskit components and design tokens, so light and dark themes follow Jira.
import { invoke, router, view } from '@forge/bridge';
import Button from '@atlaskit/button/new';
import EmptyState from '@atlaskit/empty-state';
import Heading from '@atlaskit/heading';
import Lozenge from '@atlaskit/lozenge';
import Select from '@atlaskit/select';
import Tabs, { Tab, TabList, TabPanel } from '@atlaskit/tabs';
import Textfield from '@atlaskit/textfield';
import { token } from '@atlaskit/tokens';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLive } from './live';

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


const t = {
  text: token('color.text', '#172B4D'),
  subtle: token('color.text.subtle', '#44546F'),
  subtlest: token('color.text.subtlest', '#626F86'),
  border: token('color.border', '#091E4224'),
  danger: token('color.text.danger', '#AE2E24'),
  link: token('color.link', '#0C66E4'),
};
const box = { border: `1px solid ${t.border}`, borderRadius: 8, padding: token('space.200', '16px') };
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

type GuardrailRow = {
  ref: string; kind: 'incident' | 'decision'; title: string; statement: string; severity?: string; impact?: string;
  incidentTypes: string[]; projects: string[]; decided: string; source: { label: string; url: string }; caughtJira: number; blocks: number;
};
type ActivityRow = {
  id: string; at: string; type: string; issueKey: string; refs: string[]; alertType?: string; who?: string; role?: string; reason?: string; note?: string; rebuilt?: true;
};
type Option = { label: string; value: string };
type Pack = { stem: string; json: string; markdown: string; sha256: string; guardrails: number };

const errText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message.replace(/^.*Error: /, '') : fallback);

/** Downloads where the iframe allows it; callers also show the text so it can be copied. */
function download(name: string, text: string, type: string) {
  try {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
  } catch { /* sandboxed: the text stays on screen */ }
}

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

function Loading({ label }: { label: string }) {
  return <div role="status" aria-busy="true" aria-label={label} style={{ paddingTop: 8 }}><Skeleton /><Skeleton w="80%" /><Skeleton w="90%" /></div>;
}

function Failed({ text, retry }: { text: string; retry: () => void }) {
  return <div role="alert" style={{ ...box, color: t.danger, marginTop: 8 }}>{text} <Button appearance="subtle" onClick={retry}>Try again</Button></div>;
}

// ---------- Guardrails tab ----------

// ---------- guardrail context (ledger + Teamwork Graph) ----------

type From = 'ledger' | 'teamwork-graph' | 'ledger+teamwork-graph';
type GuardrailCtx = {
  relatedWork: { key: string; summary?: string; url?: string; from: From; via?: string }[];
  people: { name: string; why: string[]; from: From }[];
  teamworkGraph: 'used' | 'empty' | 'off';
};

/** The badge every Teamwork Graph-sourced item carries, so it's clear what the ledger knew and what the graph added. */
const ViaTwg = ({ from }: { from: From }) =>
  from === 'ledger' ? null : <Lozenge appearance="new">{from === 'teamwork-graph' ? 'via Teamwork Graph' : 'also in Teamwork Graph'}</Lozenge>;

function GuardrailContext({ guardrailRef }: { guardrailRef: string }) {
  const [ctx, setCtx] = useState<GuardrailCtx | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      setCtx((await invoke('getGuardrailContext', { ref: guardrailRef })) as GuardrailCtx);
    } catch (e) {
      setError(errText(e, 'Couldn’t load related work.'));
    }
  }, [guardrailRef]);
  useEffect(() => void load(), [load]);
  if (error) return <Failed text={error} retry={load} />;
  if (!ctx) return <div aria-busy="true" style={{ marginTop: 8 }}><Skeleton w="60%" /><Skeleton w="40%" /></div>;
  const none = !ctx.relatedWork.length && !ctx.people.length;
  return (
    <div style={{ marginTop: 8, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16, fontSize: 13 }}>
      {none ? <p style={{ color: t.subtle, margin: 0 }}>No linked work or people recorded for {guardrailRef}.</p> : null}
      {ctx.relatedWork.length ? (
        <div>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>Related work</div>
          <ul style={{ margin: 0, padding: 0 }}>
            {ctx.relatedWork.map((w) => (
              <li key={w.key} style={{ listStyle: 'none', display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', padding: '2px 0' }}>
                <button style={{ ...linkBtn, fontWeight: 600 }} onClick={() => open(w.url ?? '')}>{w.key}</button>
                {w.summary ? <span style={{ color: t.subtle }}>{w.summary}</span> : null}
                <ViaTwg from={w.from} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {ctx.people.length ? (
        <div>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>People</div>
          <ul style={{ margin: 0, padding: 0 }}>
            {ctx.people.map((p) => (
              <li key={p.name} style={{ listStyle: 'none', padding: '2px 0' }}>
                <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}><strong>{p.name}</strong><ViaTwg from={p.from} /></span>
                <div style={{ fontSize: 12, color: t.subtlest }}>{p.why.join(' · ')}</div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {ctx.teamworkGraph === 'off' ? (
        <p style={{ gridColumn: '1 / -1', fontSize: 12, color: t.subtlest, margin: 0 }}>From the ledger. Teamwork Graph adds linked work and people when it’s connected.</p>
      ) : null}
    </div>
  );
}

const SEV_APPEARANCE: Record<string, 'removed' | 'moved' | 'default'> = { 'sev-1': 'removed', 'sev-2': 'moved', 'sev-3': 'default' };
const all = (label: string): Option => ({ label, value: '' });

function GuardrailsTab({ onPack }: { onPack: (ref: string) => void }) {
  const [rows, setRows] = useState<GuardrailRow[] | null>(null);
  const [openRef, setOpenRef] = useState<string | null>(null);
  const [site, setSite] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [sev, setSev] = useState<Option>(all('Any severity'));
  const [project, setProject] = useState<Option>(all('All projects'));
  const [type, setType] = useState<Option>(all('All incident types'));

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = (await invoke('getGuardrails')) as { rows: GuardrailRow[]; siteUrl: string };
      setRows(r.rows);
      setSite(r.siteUrl);
    } catch (e) {
      setError(errText(e, 'Couldn’t load guardrails.'));
    }
  }, []);
  useEffect(() => void load(), [load]);
  useLive(load);

  const opts = useMemo(() => {
    const uniq = (xs: string[]) => [...new Set(xs)].sort().map((v) => ({ label: v, value: v }));
    return {
      sev: [all('Any severity'), ...uniq((rows ?? []).flatMap((r) => (r.severity ? [r.severity] : []))), { label: 'No severity (decisions)', value: 'none' }],
      project: [all('All projects'), ...uniq((rows ?? []).flatMap((r) => r.projects))],
      type: [all('All incident types'), ...uniq((rows ?? []).flatMap((r) => r.incidentTypes))],
    };
  }, [rows]);

  if (error) return <Failed text={error} retry={load} />;
  if (!rows) return <Loading label="Loading guardrails" />;
  if (!rows.length) {
    return <EmptyState header="No guardrails yet" description="Never Twice builds guardrails from postmortems, ADRs and decisions in Jira threads. Run a rescan from Never Twice settings, or record a decision from any work item." headingLevel={2} />;
  }
  const words = q.trim().toLowerCase();
  const shown = rows.filter((r) =>
    (!sev.value || (sev.value === 'none' ? !r.severity : r.severity === sev.value))
    && (!project.value || r.projects.includes(project.value))
    && (!type.value || r.incidentTypes.includes(type.value))
    && (!words || `${r.ref} ${r.title} ${r.statement}`.toLowerCase().includes(words)));

  return (
    <div>
      <div role="search" style={{ display: 'grid', gridTemplateColumns: 'minmax(180px, 2fr) repeat(3, minmax(150px, 1fr))', gap: 8, margin: '12px 0' }}>
        <Textfield aria-label="Search guardrails" placeholder="Search, e.g. retries" value={q} onChange={(e) => setQ((e.target as HTMLInputElement).value)} isCompact />
        <Select aria-label="Severity" options={opts.sev} value={sev} onChange={(o) => setSev((o as Option) ?? all('Any severity'))} spacing="compact" />
        <Select aria-label="Project" options={opts.project} value={project} onChange={(o) => setProject((o as Option) ?? all('All projects'))} spacing="compact" />
        <Select aria-label="Incident type" options={opts.type} value={type} onChange={(o) => setType((o as Option) ?? all('All incident types'))} spacing="compact" />
      </div>
      <p role="status" style={{ color: t.subtlest, fontSize: 12, margin: '0 0 4px' }}>{shown.length} of {rows.length} active guardrails. Incidents first, by severity.</p>
      {!shown.length ? <p style={{ color: t.subtle }}>Nothing matches these filters.</p> : null}
      <ul style={{ margin: 0, padding: 0 }}>
        {shown.map((r) => (
          <li key={r.ref} style={{ listStyle: 'none', padding: '12px 0', borderTop: `1px solid ${t.border}` }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <strong>{r.ref}</strong>
              <Lozenge appearance={r.kind === 'incident' ? 'moved' : 'default'}>{r.kind === 'incident' ? 'Incident' : 'Decision'}</Lozenge>
              {r.severity ? <Lozenge appearance={SEV_APPEARANCE[r.severity] ?? 'default'} isBold>{r.severity}</Lozenge> : null}
              {r.incidentTypes.slice(0, 3).map((x) => <Lozenge key={x}>{x}</Lozenge>)}
            </div>
            <div style={{ marginTop: 4, fontWeight: 600 }}>{r.title}</div>
            {r.statement !== r.title ? <div style={{ color: t.subtle }}>{r.statement}</div> : null}
            {r.impact ? <div style={{ fontSize: 12, color: t.subtle, marginTop: 2 }}>Impact: {r.impact}</div> : null}
            <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap', fontSize: 12, color: t.subtlest, marginTop: 6 }}>
              <span title="Work items where it raised a repeat-incident or conflict alert that wasn't dismissed">Caught in Jira: <strong style={{ color: t.text }}>{r.caughtJira}</strong></span>
              <span title="Transitions the workflow gate refused">Gate blocks: <strong style={{ color: t.text }}>{r.blocks}</strong></span>
              <span title="Bitbucket results stay on each pull request: the apps don't call each other (Runs on Atlassian)">Bitbucket: on each pull request</span>
              <span>Since {r.decided}</span>
              <button style={{ ...linkBtn, fontSize: 12 }} onClick={() => open(r.source.url.startsWith('http') ? r.source.url : `${site}${r.source.url}`)}>{r.source.label} ↗</button>
              <Button appearance="subtle" spacing="compact" aria-expanded={openRef === r.ref} onClick={() => setOpenRef(openRef === r.ref ? null : r.ref)}>
                {openRef === r.ref ? 'Hide related work' : 'Related work and people'}
              </Button>
              <Button appearance="subtle" spacing="compact" onClick={() => onPack(r.ref)}>Export evidence pack</Button>
            </div>
            {openRef === r.ref ? <GuardrailContext guardrailRef={r.ref} /> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------- Activity tab ----------

const EVENT: Record<string, { label: string; appearance: 'default' | 'inprogress' | 'moved' | 'new' | 'removed' | 'success' }> = {
  'alert-raised': { label: 'Alert raised', appearance: 'moved' },
  'gate-blocked': { label: 'Transition blocked', appearance: 'removed' },
  acknowledged: { label: 'Acknowledged', appearance: 'success' },
  overridden: { label: 'Overridden', appearance: 'new' },
  dismissed: { label: 'Dismissed', appearance: 'default' },
  reopened: { label: 'Reopened', appearance: 'inprogress' },
  'signoff-requested': { label: 'Sign-off requested', appearance: 'inprogress' },
};
const ALERT_LABEL: Record<string, string> = { 'repeat-incident': 'repeat incident', conflict: 'conflict', related: 'related' };

function ActivityTab() {
  const [rows, setRows] = useState<ActivityRow[] | null>(null);
  const [site, setSite] = useState('');
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      const r = (await invoke('getActivity')) as { rows: ActivityRow[]; siteUrl: string };
      setRows(r.rows);
      setSite(r.siteUrl);
    } catch (e) {
      setError(errText(e, 'Couldn’t load activity.'));
    }
  }, []);
  useEffect(() => void load(), [load]);
  useLive(load);
  if (error) return <Failed text={error} retry={load} />;
  if (!rows) return <Loading label="Loading activity" />;
  if (!rows.length) {
    return <EmptyState header="Nothing has happened yet" description="Alerts, blocked transitions, sign-offs and overrides show up here as soon as a work item matches a guardrail." headingLevel={2} />;
  }
  return (
    <ol style={{ margin: '12px 0 0', padding: 0 }} aria-label="Activity, newest first">
      {rows.map((r) => {
        const ev = EVENT[r.type] ?? { label: r.type, appearance: 'default' as const };
        return (
          <li key={r.id} style={{ listStyle: 'none', padding: '10px 0', borderTop: `1px solid ${t.border}`, display: 'grid', gridTemplateColumns: '150px 1fr', gap: 12 }}>
            <time dateTime={r.at} style={{ fontSize: 12, color: t.subtlest }}>{when(r.at)}</time>
            <div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <Lozenge appearance={ev.appearance}>{ev.label}</Lozenge>
                <button style={{ ...linkBtn, fontWeight: 600 }} onClick={() => open(`${site}/browse/${r.issueKey}`)}>{r.issueKey}</button>
                <span style={{ color: t.subtle }}>
                  {r.type === 'alert-raised' && r.alertType ? `${ALERT_LABEL[r.alertType] ?? r.alertType} with ` : 'on '}{r.refs.join(', ')}
                </span>
              </div>
              {r.who ? <div style={{ fontSize: 12, color: t.subtle, marginTop: 2 }}>By {r.who}{r.role ? ` (${r.role})` : ''}</div> : null}
              {r.reason ? <div style={{ fontSize: 12, marginTop: 2 }}>Reason: {r.reason}</div> : null}
              {r.type === 'overridden' && r.note ? <div style={{ fontSize: 12, marginTop: 2 }}>New decision: {r.note}</div> : null}
              {r.type === 'gate-blocked' && r.note ? <div style={{ fontSize: 12, color: t.subtle, marginTop: 2 }}>Move to {r.note === 'done' ? 'a Done' : 'an In Progress'} status refused</div> : null}
              {r.rebuilt ? <div style={{ fontSize: 11, color: t.subtlest, marginTop: 2 }}>From the alert record (before the activity log started)</div> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

// ---------- Evidence tab ----------

const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);

function EvidenceTab({ preset }: { preset: string | null }) {
  const [refs, setRefs] = useState<Option[]>([]);
  const [mode, setMode] = useState<'guardrail' | 'range'>(preset ? 'guardrail' : 'guardrail');
  const [ref, setRef] = useState<Option | null>(preset ? { label: preset, value: preset } : null);
  const [from, setFrom] = useState(daysAgo(30));
  const [to, setTo] = useState(today());
  const [busy, setBusy] = useState(false);
  const [pack, setPack] = useState<Pack | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    invoke('getGuardrails').then((r) => setRefs(((r as { rows: GuardrailRow[] }).rows).map((g) => ({ label: `${g.ref}: ${g.title}`, value: g.ref })))).catch(() => {});
  }, []);
  useEffect(() => {
    if (preset) { setMode('guardrail'); setRef({ label: preset, value: preset }); setPack(null); }
  }, [preset]);

  const run = async () => {
    setBusy(true);
    setError(null);
    setPack(null);
    try {
      const p = (await invoke('exportEvidence', mode === 'guardrail' ? { ref: ref?.value } : { from, to })) as Pack;
      setPack(p);
      download(`${p.stem}.md`, p.markdown, 'text/markdown');
      download(`${p.stem}.json`, p.json, 'application/json');
    } catch (e) {
      setError(errText(e, 'Couldn’t build the evidence pack.'));
    } finally {
      setBusy(false);
    }
  };

  const radio = (value: 'guardrail' | 'range', label: string) => (
    <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
      <input type="radio" name="scope" value={value} checked={mode === value} onChange={() => setMode(value)} /> {label}
    </label>
  );

  return (
    <div style={{ marginTop: 12, maxWidth: 720 }}>
      <p style={{ color: t.subtle, marginTop: 0 }}>
        An evidence pack is a Markdown report and a JSON file for payments audits: the incident, the control, evidence it operated
        (alerts and blocked transitions), and every exception approved (who, role, reason, when). It carries a SHA-256 hash; anyone can
        check it later with <code>node scripts/verify-pack.mjs pack.json</code>. Built inside Atlassian; nothing is sent anywhere.
      </p>
      <fieldset style={{ border: 'none', padding: 0, margin: '0 0 12px', display: 'flex', gap: 24 }}>
        <legend style={{ fontWeight: 600, marginBottom: 8 }}>What to include</legend>
        {radio('guardrail', 'One guardrail')}
        {radio('range', 'Everything in a date range')}
      </fieldset>
      {mode === 'guardrail' ? (
        <div style={{ maxWidth: 480 }}>
          <Select aria-label="Guardrail" options={refs} value={ref} onChange={(o) => setRef(o as Option)} placeholder="Choose a guardrail, e.g. INC-12" />
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>From<Textfield type="date" value={from} max={to} onChange={(e) => setFrom((e.target as HTMLInputElement).value)} isCompact /></label>
          <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>To<Textfield type="date" value={to} min={from} onChange={(e) => setTo((e.target as HTMLInputElement).value)} isCompact /></label>
        </div>
      )}
      <div style={{ marginTop: 16 }}>
        <Button appearance="primary" onClick={run} isDisabled={busy || (mode === 'guardrail' ? !ref : !from || !to || from > to)}>
          {busy ? 'Building…' : 'Export evidence pack'}
        </Button>
      </div>
      {error ? <p role="alert" style={{ color: t.danger }}>{error}</p> : null}
      {pack ? (
        <div role="status" style={{ ...box, marginTop: 16 }}>
          <strong>{pack.stem}.md and .json</strong> ({pack.guardrails} guardrail{pack.guardrails === 1 ? '' : 's'}).
          <div style={{ fontSize: 12, color: t.subtle, margin: '4px 0 8px', wordBreak: 'break-all' }}>SHA-256: <code>{pack.sha256}</code></div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button onClick={() => download(`${pack.stem}.md`, pack.markdown, 'text/markdown')}>Download Markdown</Button>
            <Button onClick={() => download(`${pack.stem}.json`, pack.json, 'application/json')}>Download JSON</Button>
          </div>
          <label style={{ display: 'grid', gap: 4, fontSize: 12, marginTop: 12 }}>
            Markdown (if your browser blocks downloads, copy it from here)
            <textarea readOnly value={pack.markdown} rows={14} style={{ width: '100%', fontFamily: 'monospace', fontSize: 12, color: t.text, background: token('color.background.input', '#FFFFFF'), border: `1px solid ${t.border}`, borderRadius: 3 }} />
          </label>
        </div>
      ) : null}
    </div>
  );
}

// ---------- page ----------

export function Hq() {
  const [data, setData] = useState<HqData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState(0);
  const [preset, setPreset] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData((await invoke<HqData>('getHq')) as HqData);
    } catch {
      setError('Couldn’t load the numbers. Try again in a moment.');
    }
  }, []);
  useEffect(() => void load(), [load]);
  useLive(load);

  // Deep links from the agent: .../evidence?ref=ADR-007 opens the Evidence tab with that guardrail picked.
  useEffect(() => {
    view.createHistory().then((h) => {
      const { pathname, search } = h.location;
      if (/\/evidence\/?$/.test(pathname)) setTab(2);
      const ref = new URLSearchParams(search).get('ref');
      if (ref) { setPreset(ref.slice(0, 120)); setTab(2); }
    }).catch(() => {});
  }, []);

  return (
    <main style={{ fontFamily: token('font.family.body', 'system-ui, sans-serif'), color: t.text, padding: token('space.300', '24px'), maxWidth: 1040 }}>
      <Heading size="large" as="h1">Never Twice HQ</Heading>
      <p style={{ color: t.subtle, margin: '4px 0 16px' }}>Your payments guardrails, what they’ve caught, and the evidence for your next audit.</p>

      {error ? <Failed text={error} retry={load} /> : null}
      <section aria-label="Totals" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
        {data ? (
          <>
            <Tile value={data.ledger.byStatus.active ?? data.ledger.total} label="Active guardrails" hint={`${data.ledger.byKind.lesson ?? 0} incident lessons · ${data.ledger.byKind.decision ?? 0} decisions`} />
            <Tile value={data.alerts.caught} label="Caught in Jira" hint={`${data.alerts.byType['repeat-incident']} repeat incidents · ${data.alerts.byType.conflict} conflicts`} />
            <Tile value={data.alerts.byState.acknowledged} label="Signed off" hint="Acknowledged with a reason" />
            <Tile value={data.alerts.overrides} label="Overrides" hint="Recorded as new decisions" />
          </>
        ) : !error ? (
          [0, 1, 2, 3].map((i) => <div key={i} style={{ ...box, flex: '1 1 140px' }}><Skeleton h={28} w={48} /><Skeleton w="70%" /></div>)
        ) : null}
      </section>

      <Tabs id="hq-tabs" selected={tab} onChange={(i) => setTab(i)}>
        <TabList>
          <Tab>Guardrails</Tab>
          <Tab>Activity</Tab>
          <Tab>Evidence</Tab>
        </TabList>
        <TabPanel><div style={{ width: '100%' }}><GuardrailsTab onPack={(r) => { setPreset(r); setTab(2); }} /></div></TabPanel>
        <TabPanel><div style={{ width: '100%' }}><ActivityTab /></div></TabPanel>
        <TabPanel><div style={{ width: '100%' }}><EvidenceTab preset={preset} /></div></TabPanel>
      </Tabs>
    </main>
  );
}
