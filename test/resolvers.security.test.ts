// Security review of the Custom UI resolvers (src/index.ts), with the Forge platform mocked:
// who the caller is comes from the invocation context; reads and writes check the caller's own
// Jira permissions; out-of-scope issues are never fetched; settings need a Jira administrator.
const requestJira = jest.fn();
const defs: Record<string, (req: any) => Promise<any>> = {};
const store = new Map<string, unknown>();

jest.mock('@forge/api', () => ({
  __esModule: true,
  default: { asUser: () => ({ requestJira }), asApp: () => ({ requestJira }) },
  route: (s: TemplateStringsArray, ...v: unknown[]) => s.reduce((a, x, i) => a + x + (i < v.length ? encodeURIComponent(String(v[i])) : ''), ''),
  getAppContext: () => ({}),
}));
jest.mock('@forge/kvs', () => ({
  kvs: {
    get: async (k: string) => store.get(k),
    set: async (k: string, v: unknown) => void store.set(k, v),
    delete: async (k: string) => void store.delete(k),
    entity: () => ({ get: async () => undefined, set: async () => {}, delete: async () => {}, query: () => ({ index: () => ({ where: () => ({}) }) }) }),
  },
  WhereConditions: { beginsWith: () => ({}) },
  Sort: {},
}));
jest.mock('@forge/events', () => ({ Queue: class { push = jest.fn(); } }));
jest.mock('@forge/resolver', () => ({
  __esModule: true,
  default: class { define(name: string, fn: any) { defs[name] = fn; } getDefinitions() { return defs; } },
}));

import '../src/index';

const ok = (body: unknown = {}) => ({ ok: true, status: 200, json: async () => body });
const denied = () => ({ ok: false, status: 403, json: async () => ({}) });
const ctx = (over: Record<string, unknown> = {}) => ({ accountId: 'acc-dev', moduleKey: 'precedent-panel', extension: { issue: { key: 'PAY-41' } }, ...over });

beforeEach(() => {
  requestJira.mockReset();
  store.clear();
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

describe('issue panel resolvers', () => {
  it('reads nothing about an out-of-scope issue', async () => {
    const out = await defs.getPanel!({ context: ctx({ extension: { issue: { key: 'HR-7' } } }), payload: {} });
    expect(out).toMatchObject({ issueKey: 'HR-7', alerts: [], outOfScope: { project: 'HR' } });
    expect(requestJira).not.toHaveBeenCalled();
  });

  it('refuses every write on an out-of-scope issue before any read', async () => {
    for (const fn of ['setAlertState', 'overrideAlert', 'requestSignoff']) {
      await expect(defs[fn]!({ context: ctx({ extension: { issue: { key: 'HR-7' } } }), payload: { group: 'INC-12', state: 'acknowledged', statement: 'x'.repeat(20) } })).rejects.toThrow(/outside/);
    }
    expect(requestJira).not.toHaveBeenCalled();
  });

  it('takes the issue from the module context, never the payload', async () => {
    requestJira.mockResolvedValue(denied());
    await expect(defs.getPanel!({ context: ctx(), payload: { issueKey: 'PAY-1' } })).rejects.toThrow(/access/);
    expect(String(requestJira.mock.calls[0][0])).toContain('/issue/PAY-41');
    await expect(defs.getPanel!({ context: ctx({ extension: {} }), payload: { issueKey: 'PAY-1' } })).rejects.toThrow(/needs an issue/);
  });

  it('needs Edit issues, not just Browse, to act on an alert', async () => {
    requestJira.mockImplementation(async (path: string) => (path.includes('mypermissions') ? ok({ permissions: { EDIT_ISSUES: { havePermission: false } } }) : ok({ fields: {} })));
    await expect(defs.setAlertState!({ context: ctx(), payload: { group: 'INC-12', state: 'acknowledged', note: 'A good reason, written down.' } })).rejects.toThrow(/permission to edit/);
    await expect(defs.overrideAlert!({ context: ctx(), payload: { group: 'INC-12', statement: 'A new decision, written down.', rationale: 'Because of reasons, written down.' } })).rejects.toThrow(/permission to edit/);
    expect(requestJira.mock.calls.every(([p]) => !String(p).includes('/comment'))).toBe(true);
  });

  it('rejects unknown alert actions without touching storage', async () => {
    requestJira.mockImplementation(async (path: string) => (path.includes('mypermissions') ? ok({ permissions: { EDIT_ISSUES: { havePermission: true } } }) : ok({ fields: {} })));
    await expect(defs.setAlertState!({ context: ctx(), payload: { group: 'INC-12', state: 'overridden' } })).rejects.toThrow(/Unknown action/);
    await expect(defs.setAlertState!({ context: ctx(), payload: { group: 'INC-12', state: 'acknowledged', note: 'A good reason, written down.' } })).rejects.toThrow(/not found/);
  });
});

describe('settings resolvers', () => {
  const ADMIN_FNS = ['getSettings', 'saveSettings', 'getScope', 'saveScope', 'getApprovers', 'saveApprovers', 'searchUsers', 'getProtectedPaths', 'saveProtectedPaths', 'exportGuardrails', 'startRescan', 'getLedgerStats', 'getDemo', 'loadDemoCompany', 'clearDemoCompany'];

  it('are only callable from the settings page', async () => {
    for (const fn of ADMIN_FNS) {
      await expect(defs[fn]!({ context: ctx({ moduleKey: 'precedent-hq' }), payload: {} })).rejects.toThrow(/settings page/);
    }
    expect(requestJira).not.toHaveBeenCalled();
  });

  it('and only by a Jira administrator, checked as the caller', async () => {
    requestJira.mockResolvedValue(ok({ permissions: { ADMINISTER: { havePermission: false } } }));
    for (const fn of ADMIN_FNS) {
      await expect(defs[fn]!({ context: ctx({ moduleKey: 'precedent-settings' }), payload: {} })).rejects.toThrow(/administrators/);
    }
    expect(store.size).toBe(0);
  });

  it('let an administrator save a validated scope', async () => {
    requestJira.mockResolvedValue(ok({ permissions: { ADMINISTER: { havePermission: true } } }));
    await expect(defs.saveScope!({ context: ctx({ moduleKey: 'precedent-settings' }), payload: { projectKeys: ['PAY', 'bad key!'] } })).rejects.toThrow(/valid key/);
    expect(await defs.saveScope!({ context: ctx({ moduleKey: 'precedent-settings' }), payload: { projectKeys: 'pay, ops', spaceKeys: [] } })).toEqual({ projectKeys: ['PAY', 'OPS'], spaceKeys: [] });
  });
});

describe('HQ resolvers', () => {
  it('export evidence only for a signed-in caller and a valid scope', async () => {
    await expect(defs.exportEvidence!({ context: ctx(), payload: { from: '2026-12-31', to: '2026-01-01' } })).rejects.toThrow(/Pick a guardrail/);
    await expect(defs.exportEvidence!({ context: ctx({ accountId: undefined }), payload: { ref: 'INC-12' } })).rejects.toThrow(/Sign in/);
  });
});
