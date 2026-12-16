// The Jira comment posted by "Request sign-off". It mentions the approvers and ends with a marker,
// so the Jira extractor skips it: the app name ("Never Twice") reads like a rule to the pattern
// extractor, and a sign-off request is not a team decision.
import { signoffAsk } from '../shared/copy';
import type { Approver } from './policy';

export const SIGNOFF_MARKER = 'Sign-off request sent with Never Twice.';
export const isSignoffComment = (text: string) => text.includes(SIGNOFF_MARKER);

const MAX_MENTIONS = 5;

/** ADF body: "@A @B: please review INC-12 on PAY-41. <verdict> …" */
export function signoffComment(o: { approvers: Approver[]; ref: string; verdict?: string; issueKey: string }) {
  const people = o.approvers.slice(0, MAX_MENTIONS);
  const mentions = people.flatMap((a, i) => [
    ...(i ? [{ type: 'text', text: ' ' }] : []),
    { type: 'mention', attrs: { id: a.accountId, text: `@${a.name ?? a.role}` } },
  ]);
  const ask = signoffAsk(o.ref, o.issueKey, o.verdict);
  return {
    type: 'doc',
    version: 1,
    content: [
      { type: 'paragraph', content: [...mentions, { type: 'text', text: ask }] },
      { type: 'paragraph', content: [{ type: 'text', text: SIGNOFF_MARKER, marks: [{ type: 'em' }] }] },
    ],
  };
}
