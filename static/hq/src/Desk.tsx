// "The Incident Desk" (jira:dashboardGadget): what needs a payments lead's attention today. Data from
// getDesk (src/hq/desk.ts), limited to what the viewer can open. Refreshes live over Realtime.
import { invoke, router } from '@forge/bridge';
import Button from '@atlaskit/button/new';
import Lozenge from '@atlaskit/lozenge';
import { token } from '@atlaskit/tokens';
import { useCallback, useEffect, useState } from 'react';
import { desk as say } from '../../../src/shared/copy';
import { useLive } from './live';

type Item = { issueKey: string; ref: string; at: string; verdict?: string };
type DeskData = {
  openRepeats: { count: number; items: Item[] };
  caughtThisWeek: { ref: string; issues: number }[];
  pendingSignoffs: { count: number; items: Item[] };
  lastWentAhead: { days: number; issueKey: string; ref: string; at: string } | null;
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
const box = { border: `1px solid ${t.border}`, borderRadius: 8, padding: token('space.150', '12px') };
const linkBtn = { background: 'none', border: 'none', padding: 0, color: t.link, cursor: 'pointer', font: 'inherit' };

function IssueLink({ k }: { k: string }) {
  return <button type="button" style={linkBtn} onClick={() => void router.open(`/browse/${k}`)}>{k}</button>;
}

function Section({ title, count, children }: { title: string; count?: number; children: React.ReactNode }) {
  return (
    <section aria-label={title} style={{ ...box, display: 'grid', gap: 6 }}>
      <h2 style={{ fontSize: 14, fontWeight: 600, margin: 0, color: t.text }}>
        {title}{count !== undefined ? <span style={{ marginLeft: 8 }}><Lozenge appearance={count ? 'removed' : 'success'}>{count}</Lozenge></span> : null}
      </h2>
      {children}
    </section>
  );
}

const None = () => <p style={{ margin: 0, color: t.subtlest }}>{say.none}</p>;

export function Desk() {
  const [data, setData] = useState<DeskData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      setData((await invoke<DeskData>('getDesk')) as DeskData);
    } catch {
      setError(say.loadError);
    }
  }, []);
  useEffect(() => void load(), [load]);
  useLive(load);

  if (error) return <div role="alert" style={{ ...box, color: t.danger, margin: 8 }}>{error} <Button appearance="subtle" onClick={load}>Try again</Button></div>;
  if (!data) return <div role="status" aria-busy="true" aria-label="Loading the Incident Desk" style={{ padding: 8, color: t.subtlest }}>Loading…</div>;

  const went = data.lastWentAhead;
  return (
    <main style={{ fontFamily: token('font.family.body', 'system-ui, sans-serif'), color: t.text, padding: 8, display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
      <Section title={say.openRepeats} count={data.openRepeats.count}>
        {data.openRepeats.items.length ? (
          <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 4 }}>
            {data.openRepeats.items.map((i) => (
              <li key={`${i.issueKey}${i.ref}`}><IssueLink k={i.issueKey} /> would repeat <strong>{i.ref}</strong>{i.verdict ? <div style={{ fontSize: 12, color: t.subtle }}>{i.verdict}</div> : null}</li>
            ))}
          </ul>
        ) : <None />}
      </Section>

      <Section title={say.caughtThisWeek}>
        {data.caughtThisWeek.length ? (
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {data.caughtThisWeek.map((g) => <li key={g.ref}><strong>{g.ref}</strong>: {g.issues} work item{g.issues === 1 ? '' : 's'}</li>)}
          </ul>
        ) : <None />}
      </Section>

      <Section title={say.pendingSignoffs} count={data.pendingSignoffs.count}>
        {data.pendingSignoffs.items.length ? (
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {data.pendingSignoffs.items.map((i) => <li key={`${i.issueKey}${i.ref}`}><IssueLink k={i.issueKey} />: {i.ref}</li>)}
          </ul>
        ) : <None />}
      </Section>

      <Section title={say.daysSince}>
        {went ? (
          <>
            <div style={{ fontSize: 28, fontWeight: 600, lineHeight: '32px' }}>{went.days}</div>
            <p style={{ margin: 0, fontSize: 12, color: t.subtle }}>{say.daysSinceNote(went.ref, went.issueKey)}</p>
          </>
        ) : <p style={{ margin: 0, color: t.subtle }}>{say.daysSinceNone}</p>}
      </Section>
    </main>
  );
}
