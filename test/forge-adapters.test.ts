// The Forge layer's security behaviour, with @forge/api mocked: what a person is shown is checked
// as them and fails closed; the caller of an action comes from the Forge context, never the payload.
const requestJira = jest.fn();
const requestConfluence = jest.fn();
jest.mock('@forge/api', () => ({
  __esModule: true,
  default: { asUser: () => ({ requestJira, requestConfluence }) },
  route: (s: TemplateStringsArray, ...v: unknown[]) => s.reduce((a, x, i) => a + x + (i < v.length ? encodeURIComponent(String(v[i])) : ''), ''),
}));
jest.mock('../src/forge/app', () => ({
  ledgerStore: jest.fn(), loadSettings: jest.fn(), makeEngineDeps: jest.fn(),
  loadScope: async () => ({ spaceKeys: ['KPENG'], projectKeys: ['PAY'] }),
  withIndexing: (fn: (l: unknown) => unknown) => fn({}),
}));
jest.mock('../src/forge/client', () => ({ forgeClient: () => ({ siteUrl: async () => 'https://example.atlassian.net' }) }));
jest.mock('../src/actions/core', () => ({ ...jest.requireActual('../src/actions/core'), recordDecision: jest.fn(async () => ({ recorded: true })) }));

import { recordDecision } from '../src/actions/core';
import { checkPrecedentAction, recordDecisionAction, searchDecisionsAction } from '../src/actions/forge';
import { userVisibility } from '../src/forge/asUser';
import type { Precedent } from '../src/shared/types';
import { actions } from '../src/shared/copy';

const p = (sourceKey: string) => ({ source: { id: `${sourceKey}#0` } }) as Precedent;
const res = (ok: boolean, body: unknown = {}) => ({ ok, json: async () => body });

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'log').mockImplementation(() => {}); // duration logs
});

describe('userVisibility', () => {
  it('keeps only sources the user can open, checking each source once', async () => {
    requestConfluence.mockResolvedValue(res(true));
    requestJira.mockImplementation(async (path: string) => res(!path.includes('PAY-2')));
    const visible = userVisibility();
    const out = await visible([p('confluence:1'), p('confluence:1'), p('jira:PAY-1'), p('jira:PAY-2'), p('manual:chat'), p('manual:PAY-2')]);
    expect(out.map((x) => x.source.id)).toEqual(['confluence:1#0', 'confluence:1#0', 'jira:PAY-1#0', 'manual:chat#0']);
    expect(requestConfluence).toHaveBeenCalledTimes(1);
    expect(requestJira).toHaveBeenCalledTimes(3); // jira:PAY-1, jira:PAY-2, manual:PAY-2 (one per source key)
  });

  it('fails closed: an error or an unknown source kind hides the precedent', async () => {
    requestConfluence.mockRejectedValue(new Error('network'));
    expect(await userVisibility()([p('confluence:9'), p('other:1')])).toEqual([]);
  });
});

describe('action handlers', () => {
  it('takes the caller from the Forge context and ignores any accountId in the payload', async () => {
    requestJira.mockResolvedValue(res(true, { displayName: 'Neo Sithole' }));
    const out = await recordDecisionAction({ title: 't', statement: 'We use Rust for the fees service.', rationale: 'r', accountId: 'attacker' }, { principal: { accountId: 'acc-neo' } });
    expect(out).toEqual({ recorded: true });
    expect((recordDecision as jest.Mock).mock.calls[0][2]).toEqual({ accountId: 'acc-neo', displayName: 'Neo Sithole' });
  });

  it('refuses to record without a signed-in caller, even if the payload names one', async () => {
    const out = await recordDecisionAction({ statement: 'We use Rust for the fees service.', accountId: 'attacker' }, {});
    expect(out).toEqual({ error: 'Recording a decision needs a signed-in user.' });
    expect(recordDecision).not.toHaveBeenCalled();
  });

  it('reports unexpected failures without internals', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const out: any = await searchDecisionsAction({ query: 'retries' }); // makeEngineDeps mock returns undefined → crash inside
    expect(out).toEqual({ error: actions.failed });
    spy.mockRestore();
  });

  // House rule: out-of-scope projects are never read. The agent naming an issue doesn't change that.
  it('refuses an out-of-scope issue before reading anything', async () => {
    const check: any = await checkPrecedentAction({ issueKey: 'HR-7' }, { principal: { accountId: 'acc-neo' } });
    expect(check.error).toMatch(/HR-7 is in a project Never Twice doesn’t read/);
    const rec: any = await recordDecisionAction({ statement: 'We pay bonuses quarterly from now on.', issueKey: 'HR-7' }, { principal: { accountId: 'acc-neo' } });
    expect(rec.error).toMatch(/HR-7/);
    expect(requestJira).not.toHaveBeenCalled();
    expect(recordDecision).not.toHaveBeenCalled();
  });

  it('refuses an out-of-scope issue in view, too', async () => {
    const out: any = await checkPrecedentAction({ context: { jira: { issueKey: 'HR-7' } } }, { principal: { accountId: 'acc-neo' } });
    expect(out.error).toMatch(/HR-7/);
    expect(requestJira).not.toHaveBeenCalled();
  });
});
