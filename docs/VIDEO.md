# Never Twice: the film (2:55)

Ten scenes, one Google Vids scene each. Record the screen clips first (silent), then record the voiceover
over them in Vids with the script below in the teleprompter. About 380 words: a calm, unhurried pace.

Voice: the product's own. Calm, dry, specific. No hype words, no exclamation marks.

## Before you film (once)

- Two browser profiles, both logged in to the demo site:
  - **Engineer** (you): reporter of PAY-41, author of PR #1.
  - **Head of Payments** (second account): listed as an approver in Never Twice settings, and **not** the reporter of PAY-41 (the house rule refuses that).
- The Never Twice gate is attached to the PAY workflow (In Progress and Done).
- Approvers set; guardrails exported to Bitbucket after the approver was added (`guardrails.json` on `main`).
- Panel pinned on PAY-41 (the app button under the summary, once).
- A classic dashboard with **The Incident Desk** gadget on it, if you want it in scene 9.
- Claude Code connected to the Never Twice MCP server (docs/MCP.md). If MCP won't connect, use the scene 4 fallback.
- Screen at 1920×1080, browser zoom 110–125% so text reads on a phone, notifications off, bookmarks bar hidden.
- Demo reset switched on in development (once): `bash scripts/dev/forge-env.sh variables set -e development NT_DEMO_RESET on`, then deploy.

## Reset before every take

1. `npx tsx scripts/dev/reset-demo.ts` (removes approvals on PR #1, so the merge check blocks again).
2. Never Twice settings → **Reset for another take**. Wait for "Ready for another take".
3. `npx tsx scripts/dev/reset-demo.ts --verify`. All ticks, then film.

The reset puts ADR-007, INC-12 and ADR-009 back to active, re-raises PAY-41 with fresh open alerts and a fresh comment, and moves it to To Do. HQ's Activity tab keeps every take (it's append-only by design); the newest is on top, so film HQ last.

**Creating the ticket:** in rehearsal takes, start scene 2 on PAY-41 already open. In the final take, create the ticket for real; afterwards rename it to "(take) …", since you can't delete in PAY.

---

## Scene 1 · 0:00–0:12 · Hook

**Screen:** black title card, white text, one line at a time:
"6.2% of fixed bugs come back." Then: "In payments, that's a customer charged twice."
(6.2% is Study 1: 488,260 fixed bugs in public Jira history.)

**Say:**
"In March, a timeout retry charged thirteen hundred customers twice. The postmortem said: never retry a charge without an idempotency key. In November, a new engineer tries the same thing."

## Scene 2 · 0:12–0:32 · The catch

**Clicks (Engineer):**
1. Jira → PAY → **Create**. Summary: *Add automatic retry for failed card payments on timeout*. Component: payments-gateway. **Create**.
2. Open the new work item. The **Never Twice** panel fills in: **Repeat incident INC-12 · sev-1** first, then **Conflict ADR-007**.
3. Hover the INC-12 card's impact line. Scroll down: the comment from Never Twice is already on the ticket.

**Say:**
"Never Twice reads the team's postmortems and decisions. Before anyone writes code, it says: this would repeat INC-12. Sev-1. Thirteen hundred and twelve customers charged twice. And it goes against ADR-007, decided in March. It even leaves the lesson on the ticket."

## Scene 3 · 0:32–0:45 · The Jira gate

**Clicks (Engineer):** drag the work item to **In Progress** (or Status → In Progress). The transition is refused: the message names INC-12 and says how to clear it.

**Say:**
"Moving it to In Progress is blocked. Not by a reviewer who happens to remember. By the incident itself."

## Scene 4 · 0:45–1:08 · Claude Code asks first

**Clicks (Engineer):** terminal, Claude Code in the `kopano-checkout` repo. Type:
*"Add retry logic to the charge call. Check with Never Twice first."*
Claude Code calls `check-precedent` / `check-diff`, gets the INC-12 warning, and writes the retry **with** an idempotency key. Show the diff line with `Idempotency-Key`.

**Say:**
"The same memory follows the engineer into their editor. Claude Code asks Never Twice over MCP, hears about INC-12, and writes the retry with an idempotency key."

**Fallback if MCP won't connect:** Rovo chat with the Never Twice agent. Paste the PR #1 diff and ask *"Check this diff."* It answers with INC-12 and ADR-007. Change the line to: "The same memory answers in chat: paste a diff, and it names INC-12."

## Scene 5 · 1:08–1:25 · The merge gate

**Clicks (Engineer):** Bitbucket → `kopano-checkout` → **Pull requests** → **#1** (retry without a key). The Never Twice merge check is failing; its comment says the change would repeat INC-12. Hover the disabled **Merge** button.

**Say:**
"Another pull request skips the key. Bitbucket won't merge it. The check cites INC-12 and links to the postmortem."

## Scene 6 · 1:25–1:47 · Sign-off with authority

**Clicks:**
1. (Engineer) on the work item, try **Override with new decision**: refused. "This is your work, so you can't sign off INC-12 for it."
2. Switch to the **Head of Payments** profile. Same work item → INC-12 card → **Override with new decision**. Decision: *Gateway retries reuse the original idempotency key; client retries stay off.* Reason: *Partner contract signed; key reuse verified in staging.* **Save**.
3. The card shows the sign-off: name, role, reason, time, and a link to the new ADR page.
4. Bitbucket PR #1 → **Approve** (as Head of Payments). The merge check passes.

**Say:**
"Exceptions happen. But not by the person who wants one. The Head of Payments signs off, with a reason. It's recorded as a new decision, an ADR is written, and the merge goes through."

## Scene 7 · 1:47–2:03 · Ask Rovo

**Clicks:** Rovo chat → **Never Twice** agent → *"Who signed off on this exception?"* Show the answer with the name, role, reason and links.

**Say:**
"Ask the agent who signed off. It answers from the record, with sources. If nothing is recorded, it says so."

## Scene 8 · 2:03–2:28 · HQ and the evidence pack

**Clicks:**
1. Apps → **Never Twice HQ** → **Guardrails**: INC-12 shows what it caught. **Activity**: the catch, the gate block, the sign-off, in order.
2. **Evidence** → guardrail INC-12 → **Export**.
3. Terminal: `node scripts/verify-pack.mjs never-twice-evidence-INC-12.json` → *intact*.
4. (Optional, 2 seconds) the Incident Desk gadget on the dashboard.

**Say:**
"For the auditor: every catch, block and sign-off, in one pack. The hash proves nobody edited it after the fact."

## Scene 9 · 2:28–2:45 · Proof

**Screen:** slide. Left: the recall chart (`docs/evidence/tradeoff.svg`). Right, three lines:
- "Replayed on 2.69 million real Jira issues: 19.6% of repeats found vs 10.8% for keyword search, at the same false-alert rate."
- "10 of 10 caught, 0 false alarms on the demo set."
- "Runs on Atlassian. No data leaves your site."

**Say:**
"We tested it on real history: two point seven million public Jira issues. It finds nearly twice as many repeats as keyword search. And it runs entirely on Atlassian."

## Scene 10 · 2:45–2:55 · Close

**Screen:** Never Twice wordmark. Under it: "Jira · Confluence · Bitbucket · Rovo · MCP · Teamwork Graph".

**Say:**
"In payments, every incident should only happen once. Never Twice."

---

## Timing check

| Scene | Starts | Length | Words |
|---|---|---|---|
| 1 Hook | 0:00 | 12 s | 33 |
| 2 The catch | 0:12 | 20 s | 52 |
| 3 Gate | 0:32 | 13 s | 22 |
| 4 Claude Code | 0:45 | 23 s | 34 |
| 5 Merge gate | 1:08 | 17 s | 24 |
| 6 Sign-off | 1:25 | 22 s | 42 |
| 7 Rovo | 1:47 | 16 s | 25 |
| 8 HQ + evidence | 2:03 | 25 s | 26 |
| 9 Proof | 2:28 | 17 s | 37 |
| 10 Close | 2:45 | 10 s | 10 |
| **Total** | | **2:55** | **≈305** |

## Google Vids notes

- One scene per row above. Import each screen clip into its scene and trim it to the scene length; speed up dead waits (trigger delivery, page loads) rather than cutting them out, so it stays honest.
- Record the voiceover per scene with the teleprompter, so a fluffed line costs one scene, not the film.
- Captions on (accessibility, and most people watch muted). Check that "INC-12" and "ADR-007" are transcribed right.
- Lower-third labels when the profile switches: "Engineer" / "Head of Payments".
- Export 1080p MP4, upload to YouTube as **Public**, title *Never Twice: every payments incident should only happen once (Codegeist 2026)*. Paste the link into README (`FILM_LINK_PLACEHOLDER`) and SUBMISSION.md.
- Thumbnail: the panel with "Repeat incident · INC-12 · sev-1" large. Save it as `docs/img/film-thumbnail.png` for the README.
