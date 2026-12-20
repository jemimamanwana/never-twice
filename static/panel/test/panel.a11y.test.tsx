// @vitest-environment jsdom
// axe-core against the issue panel in every state a person can reach: loading, empty, error,
// alerts (merged incident card, acknowledged, resolved), details expanded, override form open.
// jsdom has no layout, so axe skips colour contrast here; colours come from @atlaskit/tokens,
// which Atlassian publishes as meeting WCAG AA in light and dark themes.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.fn();
vi.mock('@forge/bridge', () => ({ invoke: (...a: unknown[]) => invoke(...a), router: { open: vi.fn() }, view: { theme: { enable: async () => {} } }, realtime: { subscribeGlobal: async () => ({ unsubscribe: async () => {} }) } }));

import { Panel } from '../src/Panel';

const card = (over: Record<string, unknown> = {}) => ({
  id: 'p1', kind: 'decision', status: 'active', title: 'No client-side automatic payment retries',
  statement: 'Clients must not retry card payments automatically.', rationale: 'Duplicate charges in INC-12.',
  docRef: 'ADR-007', ref: 'ADR-007', decidedAt: '2026-03-14T00:00:00.000Z',
  source: { type: 'confluence', url: 'https://example.atlassian.net/wiki/x', title: 'ADR-007: No client-side automatic payment retries', label: 'ADR-007 · No client-side automatic payment retries' },
  incidentTypes: ['Retry without idempotency key'],
  ...over,
});
const people = [{ name: 'Thandi Mokoena' }, { name: 'Kagiso Dube', avatarUrl: 'https://example.com/a.png' }];

const alerts = {
  issueKey: 'PAY-41', checkedAt: '2026-12-08T10:00:00.000Z',
  alerts: [
    { id: 'PAY-41#ADR-007', type: 'conflict', score: 0.8, state: 'open', verdict: 'This work goes against ADR-007, a decision the team already made.', reasons: ['Proposes what ADR-007 rules out: “retry” + “timeout”', 'Same component: payments-gateway'], precedent: card(), deciders: people },
    {
      id: 'PAY-41#INC-12', type: 'repeat-incident', score: 0.7, state: 'open', verdict: 'This looks like what caused INC-12, and the team decided afterwards not to do it again.', reasons: ['Resembles INC-12'],
      precedent: card({ id: 'p2', kind: 'lesson', docRef: 'INC-12', ref: 'INC-12', title: 'Duplicate card charges', statement: 'Never retry a payment without an idempotency key.', rationale: 'Root cause: auto-retry on timeout.' }),
      deciders: [people[0]],
      supporting: [{ type: 'conflict', precedent: card({ id: 'p3', ref: 'PAY-1', docRef: undefined, statement: 'No client-side retries for card payments, ever.' }), deciders: [people[1]] }],
    },
    { id: 'PAY-41#ADR-009', type: 'related', score: 0.4, state: 'acknowledged', reasons: ['Matches “webhook”'], precedent: card({ id: 'p4', ref: 'ADR-009', docRef: 'ADR-009', title: 'All webhooks must be signed', statement: 'All webhooks must be signed (HMAC).', rationale: undefined }), deciders: [] },
    { id: 'PAY-41#ADR-011', type: 'related', score: 0.35, state: 'dismissed', resolution: { by: 'x', note: 'Not relevant', at: '2026-12-08T10:00:00.000Z' }, reasons: [], precedent: card({ id: 'p5', ref: 'ADR-011', docRef: 'ADR-011', title: 'Postgres for the ledger', statement: 'Use Postgres over MongoDB for the ledger.' }), deciders: people },
  ],
};

async function check(label: string) {
  const r = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
  const found = r.violations.map((v) => `${v.impact} ${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`);
  expect(found, `axe violations, ${label}`).toEqual([]);
}

async function mount(data: unknown, fail = false) {
  invoke.mockReset();
  if (fail) invoke.mockRejectedValue(new Error('boom'));
  else invoke.mockResolvedValue(data);
  render(<main><Panel /></main>);
  await act(async () => {});
}

afterEach(() => cleanup());

describe('issue panel accessibility (axe)', () => {
  it('loading state', async () => {
    invoke.mockReset();
    invoke.mockReturnValue(new Promise(() => {}));
    render(<main><Panel /></main>);
    await check('loading');
  });

  it('empty state', async () => {
    await mount({ issueKey: 'PAY-42', checkedAt: '', alerts: [] });
    expect(screen.getByText(/No repeat incidents or guardrail conflicts/)).toBeTruthy();
    await check('empty');
  });

  it('out-of-scope state', async () => {
    await mount({ issueKey: 'HR-7', checkedAt: '', alerts: [], outOfScope: { project: 'HR' } });
    expect(screen.getByText(/Not a project Never Twice reads/)).toBeTruthy();
    await check('out of scope');
  });

  it('error state', async () => {
    await mount(null, true);
    expect(screen.getByRole('alert')).toBeTruthy();
    await check('error');
  });

  it('alerts, collapsed', async () => {
    await mount(alerts);
    expect(screen.getAllByRole('article')).toHaveLength(3);
    await check('alerts');
  });

  it('a title cut from its statement is replaced by the full sentence, shown once', async () => {
    const statement = 'We do not accept unsigned webhooks from any partner, including during onboarding or in a pilot.';
    await mount({ ...alerts, alerts: [{ ...alerts.alerts[0], precedent: card({ title: 'We do not accept unsigned webhooks from any partner, including during…', statement }) }] });
    expect(screen.getAllByText(statement)).toHaveLength(1);
    expect(screen.queryByText(/including during…/)).toBeNull();
  });

  it('alerts with rationale, reasons and resolved items expanded', async () => {
    await mount(alerts);
    for (const b of screen.getAllByText('Show more')) fireEvent.click(b);
    for (const d of document.querySelectorAll('details')) d.open = true;
    fireEvent.click(screen.getByText(/Show 1 resolved/));
    expect(screen.getAllByRole('article')).toHaveLength(4);
    await check('expanded');
  });

  it('override form open', async () => {
    await mount(alerts);
    fireEvent.click(screen.getAllByText('Override')[0]);
    expect(screen.getByLabelText('New decision')).toBeTruthy();
    await check('override form');
  });

  it('acknowledge asks for a reason before it saves', async () => {
    await mount(alerts);
    fireEvent.click(screen.getAllByText('Acknowledge')[0]);
    const save = screen.getAllByText('Acknowledge').find((b) => b.closest('.form'))! as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Why it’s safe to go ahead'), { target: { value: 'Server-side only, same idempotency key.' } });
    expect(save.disabled).toBe(false);
    await check('acknowledge form');
  });

  it('sev-1 guardrail for a non-approver: impact, owner, and only Request sign-off', async () => {
    const inc = {
      ...alerts.alerts[1], verdict: 'This would repeat INC-12 (sev-1, duplicate charges to customers).', needsSignoff: true,
      guardrail: { incident: 'INC-12', severity: 'sev-1', impact: '1,312 customers charged twice; R 418,920 refunded', owner: ['Thandi Mokoena'], incidentTypes: ['Duplicate charge'] },
    };
    await mount({ ...alerts, alerts: [inc], viewer: {}, approverRoles: ['Head of Payments', 'Risk & Compliance'] });
    expect(screen.getByText('1,312 customers charged twice; R 418,920 refunded')).toBeTruthy();
    expect(screen.getByText(/needs sign-off from Head of Payments or Risk & Compliance/)).toBeTruthy();
    expect(screen.getByText('Request sign-off')).toBeTruthy();
    expect(screen.queryByText('Acknowledge')).toBeNull();
    expect(screen.queryByText('Override')).toBeNull();
    await check('sign-off needed');
  });

  it('sev-1 guardrail with no approvers set: says anyone may sign off, and who still may not', async () => {
    const inc = {
      ...alerts.alerts[1], openSignoff: true,
      guardrail: { incident: 'INC-12', severity: 'sev-1', impact: '1,312 customers charged twice', owner: ['Thandi Mokoena'], incidentTypes: ['Duplicate charge'] },
    };
    await mount({ ...alerts, alerts: [inc], viewer: {}, approverRoles: [] });
    expect(screen.getByText(/No sev-1 approvers are set on this site/)).toBeTruthy();
    expect(screen.getByText(/reporter or assignee, can/)).toBeTruthy();
    expect(screen.getByText('Acknowledge')).toBeTruthy();
    expect(screen.queryByText('Request sign-off')).toBeNull();
    await check('no approvers set');
  });

  it('shows who signed off, in what role, and why', async () => {
    const acked = { ...alerts.alerts[0], state: 'acknowledged', resolution: { by: 'a', note: 'Server-side only, same key.', at: '2026-12-15T10:00:00.000Z', name: 'Lerato Nkosi', role: 'Head of Payments' } };
    await mount({ ...alerts, alerts: [acked] });
    expect(screen.getByText('Acknowledged by Lerato Nkosi (Head of Payments), 15 Dec 2026: Server-side only, same key.')).toBeTruthy();
  });
});
