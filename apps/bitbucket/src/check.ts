// The Bitbucket merge check, platform-free: everything Bitbucket-specific comes in through `PrClient`,
// so the whole flow is unit-tested in the main repo (test/bitbucket.test.ts) with recorded diffs.
//
// House rules:
// - Rules come from .nevertwice/guardrails.json on the TARGET branch, never the PR's own branch:
//   a pull request can't loosen the rules it is checked against.
// - Sign-off is an approval on the PR from an approver listed in that file (not the PR's author).
// - No network calls outside Bitbucket: the file carries everything (exported from Never Twice HQ).
import { checkDiff } from '../../../src/code/check';
import { parseRules, RULES_PATH, type Explained, type RulesFile } from '../../../src/code/rules';

export type Participant = { approved?: boolean; user?: { account_id?: string; display_name?: string } };
export type PullRequest = {
  id: number;
  title?: string;
  description?: string;
  author?: { account_id?: string };
  source?: { branch?: { name?: string }; commit?: { hash?: string } };
  destination?: { branch?: { name?: string }; commit?: { hash?: string } };
  participants?: Participant[];
};

export interface PrClient {
  pullRequest(): Promise<PullRequest>;
  diff(): Promise<string>;
  /** The guardrails file at a commit, or null if it isn't there. */
  rulesAt(commit: string): Promise<string | null>;
  comments(): Promise<string[]>;
  comment(markdown: string): Promise<void>;
}

export type Trigger = 'on-code-pushed' | 'on-merge' | 'on-reviewer-status-changed' | string;
export type CheckResult = { success: boolean; message: string };

const MAX_MESSAGE = 900;
const short = (hash?: string) => (hash ?? '').slice(0, 12);
const JIRA_KEY = /\b[A-Z][A-Z0-9_]{1,9}-\d+\b/g;

/** Footer that marks our comment for one commit, so a re-run on the same push doesn't comment twice. */
export const commentFooter = (hash?: string) => `_Never Twice · checked commit ${short(hash)}_`;

function clip(s: string) {
  return s.length <= MAX_MESSAGE ? s : `${s.slice(0, MAX_MESSAGE - 1)}…`;
}

/** Approvals that count: listed approver, approved, and not the PR's author. */
export function signoffs(pr: PullRequest, rules: RulesFile) {
  const author = pr.author?.account_id;
  return (pr.participants ?? []).flatMap((p) => {
    const id = p.user?.account_id;
    const a = p.approved && id && id !== author ? rules.approvers.find((x) => x.accountId === id) : undefined;
    return a ? [{ name: p.user?.display_name ?? a.name ?? 'An approver', role: a.role }] : [];
  });
}

/** Jira work items the PR mentions (title, description, branch), other than the guardrails themselves. */
export function linkedKeys(pr: PullRequest, rules: RulesFile): string[] {
  const text = `${pr.title ?? ''}\n${pr.description ?? ''}\n${pr.source?.branch?.name ?? ''}`;
  const own = new Set(rules.guardrails.map((g) => g.id));
  return [...new Set(text.match(JIRA_KEY) ?? [])].filter((k) => !own.has(k)).slice(0, 5);
}

export function blockComment(findings: Explained[], pr: PullRequest, rules: RulesFile): string {
  const lines = findings.slice(0, 8).map((f) => {
    const g = f.guardrails[0];
    const link = g?.url ? ` [${g.id} ↗](${g.url})` : '';
    const impact = g?.impact ? ` Impact last time: ${g.impact}.` : '';
    return `- ${f.message}${impact}${link}`;
  });
  const more = findings.length > 8 ? [`- …and ${findings.length - 8} more`] : [];
  const keys = linkedKeys(pr, rules);
  const site = rules.site.replace(/\/+$/, '');
  const linked = keys.length && site ? [`Linked work: ${keys.map((k) => `[${k}](${site}/browse/${k})`).join(', ')}`, ''] : [];
  const who = rules.approvers.map((a) => (a.name ? `${a.name} (${a.role})` : a.role));
  const how = who.length
    ? `To merge: fix the code, or get an approval on this pull request from ${who.join(', ')}.`
    : 'To merge: fix the code. (No approvers are listed in the guardrails file, so this check can only pass on a fix.)';
  return ['**Never Twice blocked this merge**', '', ...lines, ...more, '', ...linked, how, '', commentFooter(pr.source?.commit?.hash)].join('\n');
}

export async function runMergeCheck(trigger: Trigger, client: PrClient): Promise<CheckResult> {
  const pr = await client.pullRequest();
  const target = pr.destination?.commit?.hash;
  const raw = target ? await client.rulesAt(target) : null;
  if (raw === null) {
    return { success: true, message: `No ${RULES_PATH} on ${pr.destination?.branch?.name ?? 'the target branch'}: nothing to enforce. Export one from Never Twice HQ.` };
  }
  let rules: RulesFile;
  try {
    rules = parseRules(JSON.parse(raw));
  } catch (e) {
    // A broken file is a config problem, not a reason to stop all merges (house rule: fail open).
    return { success: true, message: clip(`Couldn't read ${RULES_PATH} (${e instanceof Error ? e.message : 'invalid JSON'}). Not blocking. Re-export it from Never Twice HQ.`) };
  }

  const { files, findings, truncated } = checkDiff(await client.diff(), rules);
  const partial = truncated ? ' Only the first 500,000 characters of the diff were checked.' : '';
  if (!findings.length) {
    return { success: true, message: `No payment guardrail is broken (${files} file${files === 1 ? '' : 's'} checked).${partial}` };
  }

  const signed = signoffs(pr, rules);
  if (signed.length) {
    const by = signed.map((s) => `${s.name} (${s.role})`).join(', ');
    return { success: true, message: clip(`Signed off by ${by}. ${findings[0]!.message}${findings.length > 1 ? ` (+${findings.length - 1} more)` : ''}`) };
  }

  // One comment per pushed commit, and only on push: merge attempts and review changes re-check quietly.
  if (trigger === 'on-code-pushed') {
    const footer = commentFooter(pr.source?.commit?.hash);
    if (!(await client.comments()).some((c) => c.includes(footer))) await client.comment(blockComment(findings, pr, rules));
  }
  const more = findings.length > 1 ? ` (+${findings.length - 1} more, see the Never Twice comment)` : '';
  return { success: false, message: clip(`Blocked: ${findings[0]!.message}${more}${partial}`) };
}
