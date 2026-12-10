// Teamwork Graph calls as the person asking. TWG results are permission-filtered for the caller,
// which is why this only exists where there is a user (resolvers, Rovo actions), never in
// triggers or scheduled jobs.
import api from '@forge/api';
import { QUERY_KEYS } from '../twg/queryKeys';
import { CUSTOM_QUERY, NO_TWG, cloudIdOf, graphTwg, safeTwg, type Twg } from '../twg/enrich';

async function runAsUser(queryKey: string, queryParams: Record<string, string>) {
  const res = await api.asUser().requestTeamworkGraph(CUSTOM_QUERY, { queryKey, queryParams });
  if (!res.ok) throw new Error(`TWG HTTP ${res.status}`);
  const body: any = await res.json();
  // Partial data with field errors is still worth using; no data at all is a failure.
  if (!body?.data) throw new Error('TWG returned no data');
  return body.data;
}

/** The graph for this invocation, or NO_TWG when there's no site to address. */
export function twgFor(context: any): { twg: Twg; cloudId?: string } {
  const cloudId = cloudIdOf(context);
  if (!cloudId) return { twg: NO_TWG };
  return { twg: safeTwg(graphTwg(runAsUser, QUERY_KEYS)), cloudId };
}
