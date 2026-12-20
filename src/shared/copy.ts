// The voice of Never Twice, in one place. The panel, the Jira gate, sign-off comments, the Bitbucket
// merge check, the Rovo actions, the agent prompt and the README all take their words from here
// (test/copy.test.ts checks the prompt and README stay in step).
//
// Tone: a calm, dry payments risk officer. Never cruel, never vague. Always names the INC/ADR id,
// and the money when we know it. Plain words, short sentences, no exclamation marks, no emoji.
//
// Platform-free and dependency-free: the Custom UI bundles import it too.

export const PRODUCT = 'Never Twice';
export const TAGLINE = 'In payments, every incident should only happen once.';

/** The voice, as instructions. Quoted into the agent prompt and the README. */
export const VOICE =
  'Calm, dry, specific. A payments risk officer who has read the postmortem: names the incident id and the money, ' +
  'says what to do next, never scolds and never guesses.';

/**
 * House rules: short, firm product principles. Each one is enforced in code and has a test
 * (see HOUSE_RULE_TESTS in test/house-rules.test.ts). The README lists them in this order.
 */
export const HOUSE_RULES = [
  'Nobody can override a sev-1 guardrail they caused or own.',
  'The agent can’t sign off. It can only ask someone who can.',
  'Every override needs a reason, and it stays in the evidence trail for good.',
  'A guardrail is retired only by a newer decision. It is never deleted.',
  'Out-of-scope projects are never read.',
  'Never Twice never blocks work because of its own failure.',
] as const;

// ---------- panel ----------

export const panel = {
  checking: 'Checking past incidents and guardrails',
  loadError: 'Couldn’t check this work item against past incidents and guardrails.',
  retry: 'Try again',
  actionError: 'That didn’t go through. Nothing was changed. Try again.',
  clearTitle: 'No repeat incidents or guardrail conflicts.',
  clearBody: 'Nothing in the ledger matches this work item. Never Twice checks it again whenever it changes.',
  allAcknowledged: 'Every guardrail on this work item is acknowledged, with a reason on file.',
  /** A sev-1 guardrail on a site with no approvers named. Separation of duties still holds. */
  openSignoff: (incident: string) =>
    `No sev-1 approvers are set on this site, so anyone who can edit this work item may sign off ${incident} with a written reason. ` +
    `Nobody who owns ${incident}, or is this work item’s reporter or assignee, can. An admin can name approvers in Never Twice settings.`,
  outOfScopeTitle: 'Not a project Never Twice reads.',
  outOfScopeBody: (project: string) =>
    `${project} is outside the projects an admin chose in Never Twice settings, so this work item isn’t read or checked.`,
} as const;

// ---------- sign-off ----------

export const selfSignoffError = (incident: string, owner: boolean) =>
  owner
    ? `You own ${incident}, so someone else signs off exceptions to it. Use “Request sign-off” to ask an approver.`
    : `This is your work, so you can’t sign off ${incident} for it. Use “Request sign-off” to ask an approver.`;

export const signoffAsk = (ref: string, issueKey: string, verdict?: string) =>
  `: please review ${ref} on ${issueKey}.${verdict ? ` ${verdict}` : ''} ` +
  'Open the Never Twice panel on this work item to acknowledge it with a reason or override it with a new decision.';

// ---------- the comment Never Twice posts when a guardrail fires ----------

export const guardrailComment = {
  repeat: (incident: string, detail: string, lesson: string) =>
    `${PRODUCT}: this would repeat ${incident}${detail ? ` (${detail})` : ''}. The lesson: ${lesson}`,
  conflict: (ref: string, decided: string, statement: string) =>
    `${PRODUCT}: this goes against ${ref}${decided ? `, decided ${decided}` : ''}. The decision: ${statement}`,
  next: (roles: string[]) =>
    roles.length
      ? `Sign-off needed from ${roles.length === 1 ? roles[0] : `${roles.slice(0, -1).join(', ')} or ${roles[roles.length - 1]}`}, or change the work so it no longer matches.`
      : 'Acknowledge it with a reason in the Never Twice panel, or change the work so it no longer matches.',
  /** Ends every comment we post. The Jira extractor skips comments carrying it. */
  marker: 'Posted by Never Twice. It won’t post again for these guardrails on this work item.',
} as const;

// ---------- the Incident Desk (Jira dashboard gadget) ----------

export const desk = {
  title: 'The Incident Desk',
  openRepeats: 'Open repeat-incident alerts',
  caughtThisWeek: 'Guardrails that caught something this week',
  pendingSignoffs: 'Waiting for sign-off',
  daysSince: 'Days since a repeat-incident risk went ahead',
  daysSinceNote: (ref: string, key: string) => `Last: ${key}, on ${ref}, acknowledged or overridden with a reason.`,
  daysSinceNone: 'No repeat-incident risk has gone ahead since Never Twice started watching.',
  none: 'None.',
  loadError: 'Couldn’t load the desk.',
} as const;

// ---------- the Jira gate ----------

export const gateHowTo =
  'Open the Never Twice panel on this work item and acknowledge each alert with a reason, or override it with a new decision.';

// ---------- Rovo actions and MCP tools ----------

export const actions = {
  failed: 'Never Twice couldn’t finish that just now. Nothing was changed. Try again in a moment.',
  nothingFound: (what: string) => `No recorded decision or incident conflicts with ${what}.`,
  outOfScope: (key: string) =>
    `${key} is in a project Never Twice doesn’t read (an admin sets the projects in Never Twice settings), so it wasn’t opened.`,
  agentCantSignOff: (refs: string) =>
    `${refs} is an incident guardrail. Retiring it is a sign-off, and the agent can’t sign off. ` +
    'Open the Never Twice panel on the work item and use “Request sign-off”, or ask an approver to override it there.',
} as const;

/**
 * Who may approve an exception, as the actions tell the agent. The deciders of a guardrail wrote it;
 * they are not its approvers. Mirrors the panel's rule (src/signoff/policy.ts).
 */
export const exceptionRule = {
  approvers: (ref: string, who: string) =>
    `${ref} is a sev-1 guardrail. An exception needs sign-off from ${who}, from the approver list in Never Twice settings. ` +
    'The people who decided it are not its approvers.',
  noApprovers: (ref: string) =>
    `${ref} is a sev-1 guardrail, but no approvers are set in Never Twice settings, so anyone may sign off with a written reason.`,
  anyone: (ref: string) =>
    `${ref} needs no named approver: anyone who can edit the work item may acknowledge or override it with a written reason.`,
  notSelf: (owners: string) => ` Nobody who caused or owns the incident (${owners}, or the work item’s reporter or assignee) may sign it off.`,
} as const;

// ---------- Bitbucket merge check ----------

export const merge = {
  blockedHeading: '**Never Twice blocked this merge**',
  howToMerge: (who: string[]) =>
    who.length
      ? `To merge: fix the code, or get an approval on this pull request from ${who.join(', ')}.`
      : 'To merge: fix the code. (No approvers are listed in the guardrails file, so this check can only pass on a fix.)',
  failedOpen: 'Never Twice couldn’t run this check just now, so it isn’t blocking. Re-run it from the pull request.',
} as const;

// ---------- the public replay ----------

export const replay = {
  banner: 'Replay. Same engine and screens.',
  bannerDetail:
    'This page runs Never Twice’s real engine and its real Jira screens in your browser, on the fictional Kopano Pay demo company. ' +
    'Nothing is sent anywhere. The live app runs on Atlassian.',
} as const;
