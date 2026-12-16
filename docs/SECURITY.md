# Security review

Reviewed on 16 Dec 2026, covering every resolver in `src/index.ts`, every Rovo action and MCP tool in
`src/actions/forge.ts`, the Jira workflow validator, and the Bitbucket merge check in `apps/bitbucket`.
Never Twice runs on Atlassian. It has no egress, no web triggers and no remote back end.

## What we check, and where it is tested

| Rule | Where it's enforced | Test |
|---|---|---|
| The caller is the `accountId` from the Forge invocation context. A payload never says who is acting. | `src/index.ts` (resolvers), `accountIdOf` in `src/actions/forge.ts` | `test/forge-adapters.test.ts`, `test/resolvers.security.test.ts` |
| The issue a panel acts on comes from the module context, never from the payload. | `issueKeyOf` in `src/index.ts` | `test/resolvers.security.test.ts` |
| Anything shown is checked against what the caller can open themselves (as the user, fail closed). | `userVisibility`, `issueVisibility` in `src/forge/asUser.ts` and `src/forge/history.ts` | `test/forge-adapters.test.ts` |
| Acting on an alert (acknowledge, dismiss, override) needs **Edit issues** on that work item, not just Browse. | `userCanEdit` in `src/index.ts` | `test/resolvers.security.test.ts` |
| Settings, approvers, scope, protected paths, export and Rescan run only from the settings page **and** only for a Jira administrator, checked as the caller. | `adminOnly` in `src/index.ts` | `test/resolvers.security.test.ts` |
| A sev-1 guardrail is signed off only by a listed approver, never by its owner or by the reporter or assignee of the work. | `authorize` in `src/signoff/policy.ts` | `test/house-rules.test.ts`, `test/signoff.test.ts` |
| The agent can't sign off. `record-decision` can't retire an incident guardrail, and can only supersede what the caller can open. | `recordDecision` in `src/actions/core.ts` | `test/house-rules.test.ts` |
| CREATE actions are confirmed. `record-decision` is the only non-GET action (`actionVerb: CREATE`), and the agent prompt asks the user to confirm before calling it. | `manifest.yml`, `resources/agent/prompt.txt` | `test/house-rules.test.ts` |
| Out-of-scope projects are never read, whoever asks: triggers, panel, badge, gate, agent and MCP tools. | `checkIssue` in `src/forge/app.ts`, `scopedIssueReader` in `src/ingest/scope.ts`, the resolvers | `test/house-rules.test.ts`, `test/forge-adapters.test.ts`, `test/resolvers.security.test.ts` |
| The Bitbucket check reads rules from the **target** branch, so a pull request can't loosen its own rules. The author's own approval never counts. | `runMergeCheck`, `signoffs` in `apps/bitbucket/src/check.ts` | `test/bitbucket.test.ts`, `test/house-rules.test.ts` |
| Untrusted inputs are validated and bounded: approver ids, scope keys, path globs, the guardrails file, dates, free text lengths. | `parseApprovers`, `parseScope`, `parseProtectedPaths`, `parseRules`, `clean` | `test/signoff.test.ts`, `test/scope.test.ts`, `test/code.test.ts` |
| No licence gating anywhere (Codegeist judges install unlicensed). | n/a | `test/licence.test.ts` |
| Logs carry durations and ids, never what a user typed. | `run` in `src/actions/forge.ts` | n/a |

## Fixed in this review

1. **The agent could retire a sev-1 guardrail.** `record-decision` with `supersedes: "INC-12"` marked
   the incident's lessons superseded. That would have cleared the guardrail without an approver. It is
   now refused with a sentence the agent relays: ask for sign-off in the panel.
2. **`record-decision` could supersede a decision the caller can't see.** The superseded documents are
   now filtered through the caller's own visibility first.
3. **Out-of-scope issues were read by the panel, the badge and the agent.** The scope was enforced on
   ingestion and the gate, but `getPanel`, `contextBadge` and `check-precedent` with an explicit key
   still fetched the issue. All of them now stop before any request.
4. **Settings resolvers trusted the module key alone.** They now also check that the caller holds the
   Jira **Administer** global permission.
5. **Browse permission was enough to acknowledge or dismiss.** Writes now need **Edit issues**.
6. **`getLedgerStats` was callable from any module,** and HQ's facets were computed over the whole
   ledger. Stats are admin-only now, and facets only count what the viewer can open.
7. **A deleted or reworded postmortem removed its guardrail.** Incident guardrails are now kept, and
   are retired only when a newer lesson for the same incident supersedes them.

## Known limits

- **Bitbucket approvals belong to the pull request, not a commit.** An approval given on a fixed
  change still counts after a later push, unless the repository resets approvals when the source branch
  changes. `apps/bitbucket/INSTALL.md` step 4.3 asks admins to turn that on.
- **The merge check's "one comment per commit" check reads comment text.** Anyone could post a comment
  containing the footer and suppress our comment for that commit. This affects only the comment,
  never the pass or fail result.
- **The workflow validator and the merge check fail open.** That's deliberate (house rule 6). An outage
  of Never Twice never blocks work, and every failure is logged.
- **Rovo decides when to confirm a CREATE action.** Forge documents only that Automation-run agents
  skip CREATE actions. Our prompt also asks the user to confirm before `record-decision` runs.
