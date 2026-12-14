import { DEFAULT_SCOPE, issueInScope, parseScope, projectOfIssueKey, scopeJql, spaceInScope } from '../src/ingest/scope';

describe('parseScope', () => {
  it('defaults to the demo content: KPENG and PAY', () => {
    expect(DEFAULT_SCOPE).toEqual({ spaceKeys: ['KPENG'], projectKeys: ['PAY'] });
    expect(parseScope(undefined)).toEqual(DEFAULT_SCOPE);
    expect(parseScope(null)).toEqual(DEFAULT_SCOPE);
    expect(parseScope({})).toEqual(DEFAULT_SCOPE);
  });

  it('does not share the default arrays (a caller mutating them must not change the default)', () => {
    parseScope({}).spaceKeys.push('X');
    expect(DEFAULT_SCOPE.spaceKeys).toEqual(['KPENG']);
  });

  it('accepts arrays or comma/space-separated text, trims, dedupes, upper-cases project keys', () => {
    expect(parseScope({ spaceKeys: 'KPENG, OPS  ~123abc', projectKeys: ['pay', ' PAY ', 'ops_2'] })).toEqual({
      spaceKeys: ['KPENG', 'OPS', '~123abc'],
      projectKeys: ['PAY', 'OPS_2'],
    });
  });

  it('keeps space keys case as typed (Confluence keys are case-sensitive in the API)', () => {
    expect(parseScope({ spaceKeys: 'kpEng' }).spaceKeys).toEqual(['kpEng']);
  });

  it('allows an empty list, which turns that product off', () => {
    expect(parseScope({ spaceKeys: '', projectKeys: [] })).toEqual({ spaceKeys: [], projectKeys: [] });
  });

  it('rejects invalid keys, wrong types and too many keys', () => {
    expect(() => parseScope({ projectKeys: ['1PAY'] })).toThrow(/Jira projects: "1PAY"/);
    expect(() => parseScope({ projectKeys: ['PA Y"'] })).toThrow(/isn't a valid key/);
    expect(() => parseScope({ spaceKeys: ['KP-ENG'] })).toThrow(/Confluence spaces: "KP-ENG"/);
    expect(() => parseScope({ spaceKeys: 42 })).toThrow(/must be a list/);
    expect(() => parseScope({ projectKeys: Array.from({ length: 21 }, (_, i) => `P${i}`) })).toThrow(/at most 20/);
  });
});

describe('scope checks', () => {
  it('matches an issue by its key prefix, exactly', () => {
    expect(projectOfIssueKey('PAY-12')).toBe('PAY');
    expect(projectOfIssueKey('MY_PROJ-3')).toBe('MY_PROJ');
    expect(issueInScope(DEFAULT_SCOPE, 'PAY-12')).toBe(true);
    expect(issueInScope(DEFAULT_SCOPE, 'PAYX-1')).toBe(false);
    expect(issueInScope(DEFAULT_SCOPE, 'MOB-1')).toBe(false);
  });

  it('matches a space by exact key; an unknown space is out', () => {
    expect(spaceInScope(DEFAULT_SCOPE, 'KPENG')).toBe(true);
    expect(spaceInScope(DEFAULT_SCOPE, 'KPENGX')).toBe(false);
    expect(spaceInScope(DEFAULT_SCOPE, undefined)).toBe(false);
  });
});

describe('scopeJql', () => {
  it('limits the search to the in-scope projects, newest first, with the date bound the API needs', () => {
    expect(scopeJql(DEFAULT_SCOPE)).toBe('project in ("PAY") AND updated >= -3650d ORDER BY updated DESC');
    expect(scopeJql({ spaceKeys: [], projectKeys: ['PAY', 'OPS'] })).toBe('project in ("PAY", "OPS") AND updated >= -3650d ORDER BY updated DESC');
  });

  it('returns null when no project is in scope, so Jira is not queried at all', () => {
    expect(scopeJql({ spaceKeys: ['KPENG'], projectKeys: [] })).toBeNull();
  });
});
