// Forge glue for the merge check: Bitbucket REST as the app, nothing else (Runs on Atlassian).
import api, { route } from '@forge/api';
import { runMergeCheck, type PrClient } from './check';

type Event = { workspace: { uuid: string }; repository: { uuid: string }; pullrequest: { id: number }; trigger: { type: string } };

function client(e: Event): PrClient {
  const ws = e.workspace.uuid;
  const repo = e.repository.uuid;
  const id = e.pullrequest.id;
  const get = async (r: ReturnType<typeof route>, accept = 'application/json') => {
    const res = await api.asApp().requestBitbucket(r, { headers: { Accept: accept } });
    return res;
  };
  return {
    async pullRequest() {
      const res = await get(route`/2.0/repositories/${ws}/${repo}/pullrequests/${id}`);
      if (!res.ok) throw new Error(`pull request: HTTP ${res.status}`);
      return res.json();
    },
    async diff() {
      const res = await get(route`/2.0/repositories/${ws}/${repo}/pullrequests/${id}/diff`, 'text/plain');
      if (!res.ok) throw new Error(`diff: HTTP ${res.status}`);
      return res.text();
    },
    async rulesAt(commit) {
      // Path written literally: route`` would encode the slash in an interpolated path.
      const res = await get(route`/2.0/repositories/${ws}/${repo}/src/${commit}/.nevertwice/guardrails.json`, 'application/json');
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`guardrails file: HTTP ${res.status}`);
      return res.text();
    },
    async comments() {
      const res = await get(route`/2.0/repositories/${ws}/${repo}/pullrequests/${id}/comments?pagelen=50&sort=-created_on`);
      if (!res.ok) return [];
      const j = await res.json();
      return (j.values ?? []).map((c: any) => String(c?.content?.raw ?? ''));
    },
    async comment(markdown) {
      const res = await api.asApp().requestBitbucket(route`/2.0/repositories/${ws}/${repo}/pullrequests/${id}/comments`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ content: { raw: markdown } }),
      });
      if (!res.ok) console.error(`comment: HTTP ${res.status}`);
    },
  };
}

/**
 * bitbucket:mergeCheck handler. A thrown error would count as a failed check and block the merge, so
 * our own failures pass with a message instead (house rule: Never Twice never blocks work because of itself).
 */
export async function mergeCheck(event: Event) {
  const t0 = Date.now();
  try {
    const out = await runMergeCheck(event.trigger?.type, client(event));
    console.log(`merge-check pr=${event.pullrequest?.id} trigger=${event.trigger?.type} success=${out.success}`, `ms=${Date.now() - t0}`);
    return out;
  } catch (e) {
    console.error('merge-check failed open', e);
    return { success: true, message: 'Never Twice couldn’t run this check just now, so it isn’t blocking. Re-run it from the pull request.' };
  }
}
