// Written by scripts/twg-register.ts (or by hand from TWG Labs > Saved queries). Not secrets: a key
// only runs for this app. Empty means "not registered yet": the app then skips Teamwork Graph.
import type { QueryName } from './queries';

export const QUERY_KEYS: Partial<Record<QueryName, string>> = {};
