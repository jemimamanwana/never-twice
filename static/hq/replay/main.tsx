// The public replay: the production issue panel and Never Twice HQ, plus a "try a diff" box, over the
// real engine in the browser. One page, three views, no back end.
import { createRoot } from 'react-dom/client';
import { useEffect, useState, type ReactNode } from 'react';
import { Panel } from '../../panel/src/Panel';
import '../../panel/src/panel.css';
import { Hq } from '../src/Hq';
import { PRODUCT, TAGLINE, replay as say } from '../../../src/shared/copy';
import { PRESETS, currentIssue, setIssue, tryDiff, type ReplayIssue } from './backend';
import retryDiff from '../../../test/fixtures/diffs/node_axios_retry.diff?raw';
import keyedDiff from '../../../test/fixtures/diffs/node_axios_retry_keyed.diff?raw';
import webhookDiff from '../../../test/fixtures/diffs/express_webhook_unsigned.diff?raw';
import panDiff from '../../../test/fixtures/diffs/pan_logged.diff?raw';
import './replay.css';

type View = 'panel' | 'hq' | 'diff';
const VIEWS: { id: View; label: string }[] = [
  { id: 'panel', label: 'Jira issue panel' },
  { id: 'hq', label: 'Never Twice HQ' },
  { id: 'diff', label: 'Try a diff' },
];
const COMPONENTS = ['payments-gateway', 'ledger', 'notifications', 'mobile-app'];

function IssueView() {
  const [issue, setLocal] = useState<ReplayIssue>(currentIssue());
  const [run, setRun] = useState(0);
  const pick = (i: ReplayIssue) => { setLocal(i); setIssue(i); setRun((n) => n + 1); };
  const check = (e: React.FormEvent) => {
    e.preventDefault();
    const custom = PRESETS.some((p) => p.key === issue.key && (p.summary !== issue.summary || p.description !== issue.description));
    pick(custom ? { ...issue, key: 'PAY-99' } : issue);
  };
  return (
    <div className="split">
      <form className="issue" onSubmit={check} aria-labelledby="issue-h">
        <h2 id="issue-h">A work item in Kopano Pay</h2>
        <fieldset>
          <legend>Start from one of the demo tickets</legend>
          {PRESETS.map((p) => (
            <label key={p.key} className="choice">
              <input type="radio" name="preset" checked={issue.key === p.key && issue.summary === p.summary} onChange={() => pick(p)} />
              <span><strong>{p.key}</strong> {p.summary}</span>
            </label>
          ))}
        </fieldset>
        <label className="field">
          Summary
          <input type="text" value={issue.summary} onChange={(e) => setLocal({ ...issue, summary: e.target.value })} />
        </label>
        <label className="field">
          Description
          <textarea rows={4} value={issue.description} onChange={(e) => setLocal({ ...issue, description: e.target.value })} />
        </label>
        <label className="field">
          Component
          <select value={issue.component} onChange={(e) => setLocal({ ...issue, component: e.target.value })}>
            {COMPONENTS.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <button type="submit" className="primary">Check this work item</button>
        <p className="hint">Write your own ticket and check it. You are signed in as the Head of Payments, an approver.</p>
      </form>
      <section className="jira-side" aria-label={`${PRODUCT} panel for ${currentIssue().key}`}>
        <h2 className="side-title">{PRODUCT} · {currentIssue().key}</h2>
        <Panel key={run} />
      </section>
    </div>
  );
}

const DIFFS = [
  { label: 'Retry around a charge, no idempotency key', diff: retryDiff },
  { label: 'The same retry, with an idempotency key', diff: keyedDiff },
  { label: 'Webhook handler that skips the signature', diff: webhookDiff },
  { label: 'Logging a full card number', diff: panDiff },
];

type DiffResult = Awaited<ReturnType<typeof tryDiff>>;

function DiffView() {
  const [diff, setDiff] = useState(DIFFS[0]!.diff);
  const [out, setOut] = useState<DiffResult | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (d = diff) => {
    setBusy(true);
    try { setOut(await tryDiff(d)); } finally { setBusy(false); }
  };
  return (
    <div className="diff">
      <h2>Try a diff</h2>
      <p className="hint">The same checkers the Bitbucket merge check and the <code>check-diff</code> MCP tool run, against Kopano Pay’s guardrails. Paste any unified diff (<code>git diff main...HEAD</code>).</p>
      <div className="presets" role="group" aria-label="Example diffs">
        {DIFFS.map((d) => <button key={d.label} type="button" onClick={() => { setDiff(d.diff); void run(d.diff); }}>{d.label}</button>)}
      </div>
      <label className="field">
        Unified diff
        <textarea className="code" rows={14} value={diff} onChange={(e) => setDiff(e.target.value)} spellCheck={false} />
      </label>
      <button type="button" className="primary" onClick={() => void run()} disabled={busy}>{busy ? 'Checking…' : 'Check this diff'}</button>
      <div role="status" aria-live="polite">
        {out ? (
          out.findings.length ? (
            <div className="result blocked">
              <h3>Merge blocked</h3>
              <ul>{out.findings.map((f, i) => <li key={i}>{f.message}{f.guardrails[0]?.impact ? ` Impact last time: ${f.guardrails[0].impact}.` : ''}</li>)}</ul>
            </div>
          ) : (
            <div className="result passed"><h3>Passes</h3><p>No payment guardrail is broken ({out.files} file{out.files === 1 ? '' : 's'} checked).</p></div>
          )
        ) : null}
      </div>
    </div>
  );
}

function App() {
  const [view, setView] = useState<View>('panel');
  const [link, setLink] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: Event) => setLink((e as CustomEvent<string>).detail);
    window.addEventListener('replay:link', on);
    return () => window.removeEventListener('replay:link', on);
  }, []);
  const body: Record<View, ReactNode> = { panel: <IssueView />, hq: <Hq />, diff: <DiffView /> };
  return (
    <>
      <header className="top">
        <h1 className="brand">{PRODUCT} <span>{TAGLINE}</span></h1>
        <div className="banner" role="note">
          <strong>{say.banner}</strong> {say.bannerDetail}
        </div>
        <nav aria-label="Replay views">
          {VIEWS.map((v) => (
            <button key={v.id} type="button" aria-current={view === v.id ? 'page' : undefined} onClick={() => setView(v.id)}>{v.label}</button>
          ))}
        </nav>
      </header>
      <section className="link-note" aria-label="Links" role="status" aria-live="polite">
        {link ? <>In the live app this opens <code>{link}</code>. The demo site is private, so the replay stays here.</> : null}
      </section>
      {/* HQ brings its own <main>; the other views get one here. */}
      <div className="view" key={view}>{view === 'hq' ? body.hq : <main>{body[view]}</main>}</div>
      <footer className="foot">
        <p>Kopano Pay, its people, incidents and amounts are fictional. Source and tests: the Never Twice repository.</p>
      </footer>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
