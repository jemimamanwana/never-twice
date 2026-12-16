// Which Confluence spaces and Jira projects Precedent reads. Editable on the admin page.
// Everything outside the scope is ignored by Rescan, the daily rescan and the product triggers,
// so a big site full of unrelated content can't flood the ledger (or blow the 900 s rescan budget).

export type IngestScope = {
  /** Confluence space keys, e.g. KPENG. Empty means no Confluence content is read. */
  spaceKeys: string[];
  /** Jira project keys, e.g. PAY. Empty means no Jira content is read. */
  projectKeys: string[];
};

export const DEFAULT_SCOPE: IngestScope = { spaceKeys: ['KPENG'], projectKeys: ['PAY'] };

const MAX_KEYS = 20;
// Space keys: letters, digits, underscores (personal spaces start with ~). Project keys: uppercase letter first.
const SPACE_KEY = /^~?[A-Za-z0-9_]{1,255}$/;
const PROJECT_KEY = /^[A-Z][A-Z0-9_]{0,254}$/;

function parseKeys(raw: unknown, label: string, pattern: RegExp, upper: boolean): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[\s,]+/) : null;
  if (!list) throw new Error(`${label} must be a list of keys`);
  const keys = [...new Set(list.map((k) => String(k).trim()).filter(Boolean).map((k) => (upper ? k.toUpperCase() : k)))];
  const bad = keys.find((k) => !pattern.test(k));
  if (bad) throw new Error(`${label}: "${bad}" isn't a valid key`);
  if (keys.length > MAX_KEYS) throw new Error(`${label}: at most ${MAX_KEYS} keys`);
  return keys;
}

/** Validates admin input (arrays or comma/space-separated strings). Missing fields keep the defaults. */
export function parseScope(input: unknown): IngestScope {
  if (!input || typeof input !== 'object') return { ...DEFAULT_SCOPE };
  const o = input as Record<string, unknown>;
  return {
    spaceKeys: o.spaceKeys === undefined ? [...DEFAULT_SCOPE.spaceKeys] : parseKeys(o.spaceKeys, 'Confluence spaces', SPACE_KEY, false),
    projectKeys: o.projectKeys === undefined ? [...DEFAULT_SCOPE.projectKeys] : parseKeys(o.projectKeys, 'Jira projects', PROJECT_KEY, true),
  };
}

export const spaceInScope = (scope: IngestScope, spaceKey: string | undefined) => !!spaceKey && scope.spaceKeys.includes(spaceKey);

/** An issue key's prefix is always its current project key, so no fetch is needed. */
export const projectOfIssueKey = (issueKey: string) => issueKey.replace(/-\d+$/, '');

export const issueInScope = (scope: IngestScope, issueKey: string) => scope.projectKeys.includes(projectOfIssueKey(issueKey));

/** JQL for the in-scope projects, or null when no project is in scope. Keys are validated, but quote them anyway. */
export function scopeJql(scope: IngestScope, bound = 'updated >= -3650d'): string | null {
  if (!scope.projectKeys.length) return null;
  const list = scope.projectKeys.map((k) => `"${k}"`).join(', ');
  return `project in (${list}) AND ${bound} ORDER BY updated DESC`;
}

/**
 * House rule: out-of-scope projects are never read. Wraps an issue reader so a key outside the scope
 * returns null before any request is made, whoever asked for it (panel, agent, related-work lookups).
 */
export const scopedIssueReader = <T>(scope: IngestScope, read: (key: string) => Promise<T | null>) =>
  async (key: string): Promise<T | null> => (issueInScope(scope, key) ? read(key) : null);
