# Never Twice for Bitbucket: install and enable

A separate Forge app (Forge apps can combine only Jira and Confluence). It blocks pull requests that
would repeat a past payments incident or break a guardrail, using the same checkers as the Jira app's
`check-diff` (`src/code/`). It makes no network calls outside Bitbucket: its rules come from
`.nevertwice/guardrails.json` on the branch the pull request merges into.

## 1. Export the guardrails from Jira

1. In Jira: **Settings (gear) → Apps → Never Twice settings**.
2. Optional: under **Who signs off sev-1 guardrails**, add approvers (e.g. Head of Payments). Their
   approval on a pull request is the sign-off. Use the same Atlassian accounts they use in Bitbucket.
3. Optional: under **Bitbucket merge check**, edit **Protected code paths** (default `**/ledger/**`).
4. Click **Export guardrails for Bitbucket**. Save the file (or copy it from the text box).

## 2. Commit the file to the target branch

Commit it as `.nevertwice/guardrails.json` on `main` (or whichever branch pull requests merge into).
The check reads it from the **target** branch only, so a pull request can't loosen its own rules.
Re-export and commit whenever guardrails or approvers change.

## 3. Install the app in your workspace

A developer runs, from `apps/bitbucket/`:

```
npm install
forge deploy -e development
forge install -p Bitbucket -s <workspace-slug> -e development
```

## 4. Turn on the check (workspace admin, then repository admin)

1. **Workspace settings → Merge checks** (under *Workflow*): turn on **Custom merge checks**.
   Bitbucket requires this once per workspace before any Forge merge check can be configured.
2. **Repository settings → Merge checks** (or the same page at project or workspace level) →
   **Add check** → **Never Twice** → pick the target branch (e.g. `main`) → set it to **Required**
   so a failed check blocks the merge → **Save**.
3. **Repository settings → Branch restrictions** (or *Merge strategies*, depending on the plan) →
   for the target branch, turn on **Reset approvals when the source branch is modified**.
   Bitbucket approvals belong to the pull request, not a commit. Without this setting, an approver's
   sign-off on a fixed change would still count after someone pushes a new retry on top of it.

## 5. What people see

- On every push to a pull request the check runs. If the change breaks a guardrail it fails with,
  for example: *Blocked: This would repeat INC-12 (sev-1, duplicate charges to customers). Retry added
  around a payment call without an idempotency key in src/payments/charge.ts:6. Needs sign-off from
  Head of Payments.* It also leaves one comment per pushed commit with the impact last time, a link to
  the guardrail's source in Confluence or Jira, and links to Jira work named in the pull request.
- **Sign-off:** an approval from a listed approver (not the author) makes the check pass. The check
  re-runs when a reviewer approves, and again when someone clicks Merge.
- If the file is missing or unreadable, or the app itself fails, the check passes with a message:
  Never Twice never blocks work because of its own failure.

## Demo repository

`scripts/demo-repo.ts` creates the fictional `kopano-checkout` repo with the guardrails file on `main`
and two pull requests: one blocked (retry without an idempotency key) and one that passes (the same
retry with one idempotency key). See the header of the script for the `.env` values it needs.

```
npx tsx apps/bitbucket/scripts/demo-repo.ts --rules ~/Downloads/guardrails.json
```
