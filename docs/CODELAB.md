# Never Twice in 10 minutes: a guided walkthrough for judges

Each step says what to click, what you should see, and what to do if you don't. Steps 1–5 and 7–8 need only a Jira site with Confluence. Step 6 needs a Bitbucket workspace and step 9 a terminal; skip either one and the rest still works.

**Before you start:** a Jira Cloud site with Confluence where you're an admin, and an empty Jira project (company-managed if you want the workflow gate in step 4). Rovo must be on for step 7. About 10 minutes, plus a few for Bitbucket.

Prefer to watch first? The film: [https://youtu.be/SlZaysmQ4zk](https://youtu.be/SlZaysmQ4zk).

The demo data is fictional: Kopano Pay, its people, incidents and amounts are invented.

---

## 1. Install (1 min)

**Click:** [Install Never Twice for Jira + Confluence](../README.md#install) → pick your site → **Get it now** / approve the scopes. For step 6, also [Install Never Twice for Bitbucket](../README.md#install) and pick your workspace.

**You should see:** Jira → Settings (gear) → Apps → **Never Twice settings** in the left menu, and **Never Twice HQ** under Apps in the top bar.

**If not:** wait a minute and hard-refresh. Make sure you installed into the same site for Jira and Confluence. No licence is needed for any step.

## 2. Load the demo company (2 min)

**Click:** Jira → Settings → Apps → **Never Twice settings** → **Load the demo company** → name your empty Jira project and a Confluence space → **Load the demo company**.

**You should see:** a progress line, then a finished state. The Confluence space has ADR pages (ADR-007 *No client-side automatic payment retries*, ADR-009 *All webhooks must be signed (HMAC)*) and *Postmortem INC-12: Duplicate card charges*. Each page opens with a notice that it's fictional. The project has about 40 work items.

**If not:** if it stops part-way, the button reads **Finish loading**: click it to run the load again. If the alerts in step 3 are missing, use **Rescan** on the same page and wait a minute. Page and issue events can take up to 3 minutes to arrive.

## 3. The catch: INC-12 and ADR-007 (1 min)

**Click:** in your demo project, create a work item with the summary **Add automatic retry for failed card payments on timeout**. Open it and add the **Never Twice** panel with the app button under the summary. (On our demo site this work item is PAY-41.)

**You should see:**
- **Repeat incident INC-12** first: *This would repeat INC-12 (sev-1, 1,312 customers charged twice)*, with the impact, the owner and a link to the postmortem.
- **Conflict ADR-007** under it, with the reasons (*Proposes what ADR-007 rules out: …*) and who decided and when (*Thandi Mokoena and Kagiso Dube, 14 Mar 2026*).
- A comment from Never Twice on the work item, and the *Repeat risk* field reading `repeat-incident`.

For contrast, create **Improve dashboard colours**: no alert.

**If not:** the panel only shows for people who can edit the work item. If it's empty, wait a minute (the trigger runs on create), reopen the work item, or run **Rescan** from step 2.

## 4. The Jira gate blocks the transition (1 min)

**Click:** once per workflow: Jira settings → Issues → Workflows → your project's workflow → **Edit** → the transition into *In Progress* → **Validators** → **Add validator** → **Never Twice gate** → **Update** / **Publish**. Then move the retry work item to *In Progress*.

**You should see:** the transition is refused with the reason: the incident it would repeat and how to clear it (sign off in the panel).

**If not:** the gate is a Forge Preview module and works in **company-managed** projects only. In a team-managed project, skip this step: the panel in step 3 and the merge check in step 6 show the same verdict. If Never Twice itself fails, the gate lets the transition through on purpose (house rule 6).

## 5. Add an approver and sign off (1 min)

**Click:** Never Twice settings → **Who signs off sev-1 guardrails** → search a person → **Add** → pick a role (e.g. *Head of Payments*) → **Save approvers**. Back on the retry work item, in the panel: sign off **each** warning card (INC-12 and ADR-007) with **Acknowledge** and a written reason, or **Override** to record a new decision.

**You should see:**
- As an approver: the sign-off is saved with your name, role, reason and time, and once both warning cards are signed off, the gate from step 4 lets the work item move.
- **Override** also writes a new decision, retires ADR-007 (struck through in the Decision Timeline macro) and creates an ADR page in Confluence.
- Not an approver: **Request sign-off**, which mentions the approvers in a Jira comment.

**If not:** separation of duties is enforced. Nobody can sign off work they reported or are assigned, or a guardrail they own. If you created the work item yourself, either make a colleague the approver, or remove all approvers: with none named, anyone who can edit the work item can sign off with a reason, and the sev-1 card says so.

## 6. Bitbucket: one pull request blocked, one passes (3 min, optional)

**Click:**
1. Never Twice settings → **Export guardrails for Bitbucket** → save the file.
2. In a Bitbucket repository, commit it as `.nevertwice/guardrails.json` on `main`, with `src/payments/charge.ts` from [`apps/bitbucket/demo/main`](../apps/bitbucket/demo/main).
3. Workspace settings → **Merge checks** → turn on **Custom merge checks**. Repository settings → Merge checks → **Add check** → **Never Twice** → branch `main` → **Required** → Save.
4. Open two pull requests into `main`: one with `charge.ts` from [`demo/pr-blocked`](../apps/bitbucket/demo/pr-blocked) (a retry with no idempotency key), one with [`demo/pr-passes`](../apps/bitbucket/demo/pr-passes) (one key reused on every attempt).

Shortcut: `npx tsx apps/bitbucket/scripts/demo-repo.ts --rules guardrails.json` creates the `kopano-checkout` repository with both pull requests. It needs `BITBUCKET_WORKSPACE`, `ATLASSIAN_EMAIL` and `BITBUCKET_API_TOKEN` in `.env`.

**You should see:**
- The retry pull request: the **Never Twice** check fails with *Blocked: This would repeat INC-12 (sev-1, duplicate charges to customers)…*, and a comment names the impact and the approvers.
- The one-key pull request: the check passes, *No payment guardrail is broken*.
- An approval from a listed approver (not the author) turns the blocked check green.

**If not:** with no `.nevertwice/guardrails.json` on the **target** branch, the check passes with a message saying so: commit the file to `main`, not to the pull request. Full setup: [`apps/bitbucket/INSTALL.md`](../apps/bitbucket/INSTALL.md).

## 7. Ask the Rovo agent (1 min)

**Click:** open Rovo chat → **Agents** → **Never Twice**. Ask: *"Who signed off on this exception?"* (on the retry work item), *"Why don't we retry payments on the client?"* or *"Has this been tried before?"*

**You should see:** answers that cite INC/ADR ids with links, who decided and when. Where nothing is recorded, it says "no recorded decision" instead of guessing. It can't sign off; it can only ask someone who can.

**If not:** Rovo must be on for the site (admin.atlassian.com → Rovo / AI settings) and your plan must include it. The same answers come from step 8 and step 9 without Rovo.

## 8. The evidence pack, verified offline (1 min)

**Click:** Apps → **Never Twice HQ** → **Evidence** → under *What to include*, choose a guardrail (e.g. INC-12) or a date range → **Export evidence pack** → **Download JSON** and **Download Markdown**. Then, in a clone of this repository, with the two downloaded files:

```sh
node scripts/verify-pack.mjs <pack>.json <pack>.md
```

**You should see:** the incident, its controls, what it caught and every exception with who signed off and their role. The script prints `VERIFIED: …, sha256 …`. Change one character in the JSON and run it again: `NOT VERIFIED`.

**If not:** an empty pack means nothing has been caught or signed off yet: do steps 3 and 5 first. The script needs Node and no other dependencies.

## 9. The same memory from the IDE, over MCP (2 min, optional)

**Click:** a site or org admin turns the tools on: Atlassian Administration → Apps → Sites → your site → Connected apps → **Never Twice** → turn on the tools ([docs/MCP.md](MCP.md), step 1). Then, in a clone of this repository:

```sh
npm ci
npx -y mcp-remote@0.19.0 https://mcp.atlassian.com/forge/49ec543c-db12-4350-9342-3e4c98f3365a 3334   # sign in once, then Ctrl+C
node scripts/dev/mcp-probe.mjs
```

**You should see:** `initialize`, `tools/list` with 7 tools, and `search-decisions` for "payment retry" returning INC-12 and ADR-007 first, each with a timing. This is the official MCP SDK talking to Atlassian's MCP endpoint, with the token `mcp-remote` cached at sign-in. The token is never printed.

**If not:** if your site isn't offered at sign-in, the admin step wasn't done for that site. On our machine Claude Code's built-in client and `mcp-remote` 0.19.0 failed with `-32020 "Protocol or method header mismatch"` after sign-in, which is why the probe uses the SDK. Our recorded run is in [docs/MCP.md](MCP.md#recorded-session).

---

## Clean up

Never Twice settings → **Clear demo** removes exactly what the demo added.

## Where to look next

- How it works, the evidence and the known limits: [README](../README.md)
- The code behind each judging criterion: [README → For judges](../README.md#for-judges)
- Security review: [docs/SECURITY.md](SECURITY.md)
