// Stand-in for @forge/bridge in the replay (vite.replay.config.ts aliases the import). The panel and HQ
// screens are the production components, unchanged; their resolver calls land in ./backend.ts.
import { invoke as call } from './backend';

export const invoke = <T = unknown>(name: string, payload?: unknown) => call(name, payload) as Promise<T>;

/** Links point at the private demo site, so the replay says where they'd go instead of opening them. */
export const router = {
  async open(url: string) {
    window.dispatchEvent(new CustomEvent('replay:link', { detail: url }));
  },
  async navigate(url: string) {
    window.dispatchEvent(new CustomEvent('replay:link', { detail: url }));
  },
};

export const view = {
  theme: { enable: async () => {} },
  getContext: async () => ({ moduleKey: 'precedent-hq' }),
  createHistory: async () => ({ location: { pathname: '/', search: '' }, push() {}, listen: () => () => {} }),
  submit: async () => {},
  close: async () => {},
};

/** The replay has one viewer, so there is nobody else to hear from: subscribing is a no-op. */
export const realtime = {
  // Same signature as @forge/bridge, so the real live.ts type-checks against this stub.
  subscribeGlobal: async (_channel: string, _onEvent: (payload: unknown) => void) => ({ unsubscribe: async () => {} }),
  publishGlobal: async () => ({}),
};

export const requestJira = async () => { throw new Error('The replay has no Jira'); };
export const requestConfluence = requestJira;
export const requestTeamworkGraph = requestJira;
export default { invoke, router, view, realtime };
