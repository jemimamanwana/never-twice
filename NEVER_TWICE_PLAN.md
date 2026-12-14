# Never Twice — final plan (Dec 14 → Dec 22)

**Pitch:** "In payments, every incident should only happen once."
Never Twice turns postmortems and decisions into live guardrails for payments teams. It catches work and **code** that would repeat a past incident, blocks it at the Jira gate and the Bitbucket merge until someone with authority signs off, and produces a verifiable evidence trail.

**Category:** Apps for Specialized Industries (payments / financial services)
**Bonuses claimed:** Best Agents (Rovo), Best app with Atlassian MCP, Teamwork Graph, Marketplace (paid listing with a free trial: multi-app Forge apps can't be listed free)
**Real deadline:** Tue 22 Dec, 12:00 PT = **22:00 Gaborone**. Our target: submitted by **18:00 Gaborone**.

## Why we win this lane
- Decision memory for Software Teams has 12+ clones. We keep the built engine and change the angle.
- Specialized Industries entries we saw are medical/pharma document-compliance apps. **Nobody does payments, and nobody leads with repeat incidents.**
- **Only us:** a Bitbucket merge gate that blocks the code that would repeat an incident.
- **Only us:** a measured number proving repeat incidents are real, plus a backtest showing we'd have caught them.
- Matches what Atlassian rewarded in 2025: Forge-only storage, governance, compliance, industry focus.

## Winning patterns (what grand-prize-level entries do; we do all of them, better)
1. **Measure the problem on real public data.** One headline number, with the method, in the first screen of the README. (Study 1)
2. **Backtest your own engine on data it hasn't seen**, tuned on one half, reported on the other, against dumb baselines, re-scored in CI. (Study 2)
3. **"For judges" table** mapping each of the 5 criteria to exact files and functions.
4. **Film first.** The README opens with a sub-3-minute video recorded live on the production install.
5. **Try it with nothing to install.** A public browser replay of the same engine and screens, plus Docker.
6. **One-click demo company** from the admin page, measured load time, works in an empty project on any site.
7. **Live timings measured on production**, with dates and number of runs, in a table.
8. **"Claims and where they are tested" table**: every claim → code → test.
9. **A "What is real" box**: what runs live vs what is demo data. Honesty earns trust.
10. **A voice.** Product copy with personality, consistent everywhere (panel, Jira comments, agent, README).
11. **House rules**: short, firm product principles that show you thought about misuse.
12. **Write back into Jira**: a custom field you can JQL on, comments posted by the app, a dashboard gadget, live updates (Forge Realtime).
13. **Agent only phrases what tools return.** Every number comes from code, never from the model.
14. **Real-world citations**: footnotes to research or industry sources that back the problem.
15. **A one-line author credibility hook** at the top (true, personal, why you care about this problem).
16. **Engineering signals**: CI, CodeQL, coverage badge, axe badge, MIT licence, AGENTS.md, releases with version tags.

## Rules for every prompt
- Paste one prompt at a time. Don't send the next until the previous one reports done, deployed and tested.
- After each prompt: `npm test`, `forge lint`, deploy, check on the site, commit.
- Don't break the demo: ADR-007 and INC-12 must stay active for the video.
- Every number in the README must come from a script or a measured run. Never fabricate.
- Demo company must be clearly fictional (see Prompt 1).

---

## STEP 0 (today, before anything): unblock Rovo
admin.atlassian.com → your org → Rovo / AI settings / Apps → AI → activate Rovo for <fallback-site>. Hard-refresh Jira and look for **Ask Rovo** in the top bar. If there's no Rovo option at all, send PROMPT 0B.

### PROMPT 0B (only if Rovo can't be enabled)
```
Rovo isn't available on my dev site (no Ask Rovo button, no Rovo option in admin.atlassian.com).
Use the Forge MCP Server and current docs to find out: (1) how to get Rovo on a free developer site
(go.atlassian.com/cloud-dev, a Rovo dev site, or a trial), (2) whether rovo:mcp tools can be
reached without Rovo enabled. Give me exact click steps. Don't change any code yet.
```

---

## PROMPT 1 (Mon 14): rename, reposition, name checks
```
We're pivoting positioning (not the engine). Read NEVER_TWICE_PLAN.md in the repo root.

1. Search GitHub and Devpost for "Never Twice" + Atlassian/Forge/Codegeist. If there's a collision,
   propose 3 alternatives and stop.
2. Search the web for "Kopano Pay". If it's a real company or product, propose 3 clearly fictional
   demo-company names and stop. Every demo screen must say the company is a demo.
3. Rename the app everywhere a user or judge sees it: Forge app name, module titles, agent name
   ("Never Twice"), MCP name, admin page, panel header, README, CLAUDE.md. Keep internal code
   identifiers if renaming them is risky. The app id must NOT change (no forge register).
4. Category: Apps for Specialized Industries (payments). Update CLAUDE.md §1 with the pitch:
   "In payments, every incident should only happen once."
5. Payments vocabulary: guardrail and incident types include duplicate charge, chargeback spike,
   reconciliation break, retry without idempotency key, webhook signature failure, settlement delay,
   PCI scope change. Use these in the panel copy, seed data and agent prompt.
6. Panel ordering: repeat-incident alerts first, then conflicts, then related.
7. Deploy and check that the existing ledger (36 precedents) and the PAY-41 alerts still show.
Commit and report.
```

## PROMPT 2 (Tue 15): incident guardrails + Jira gate + sign-off
```
Build the regulated-payments core:

A. Guardrails from incidents. When a postmortem/incident lesson is ingested, create a guardrail with:
   trigger terms, the source incident, severity (sev-1/2/3), the customer/financial impact line if
   present (e.g. "1,240 customers double-charged, R312,000 refunded"), the payments incident type,
   and an owner (the incident's commander/decider).
   Panel: "This would repeat INC-12 (sev-1, duplicate charges to customers)."

B. Jira workflow gate. Add a jira:workflowValidator (verify the module key and config with the Forge MCP
   Server) that blocks moving an issue to In Progress or Done while it has an OPEN repeat-incident or
   conflict alert. The error says which incident/decision and how to resolve it
   (Acknowledge-with-reason or Override).

C. Sign-off with authority. Override requires a reason and records approver accountId, role (from a
   configurable approver list on the admin page, e.g. "Head of Payments", "Risk & Compliance") and
   timestamp. Only listed approvers can override sev-1 guardrails; others can only request sign-off
   (which adds a comment mentioning the approver). Identity comes ONLY from the Forge invocation context.

D. Tests for A–C: at least 15 guardrail-matching cases and 8 gate/sign-off cases. Deploy.
Then give me exact click steps to attach the validator to the PAY workflow so I can test it.
```

## PROMPT 3 (Wed 16): the Bitbucket merge gate (our "only us" feature)
```
Add a bitbucket:mergeCheck module (scope read:pullrequest:bitbucket), triggers on-code-pushed AND
on-merge. Verify the exact manifest shape with the Forge MCP Server before writing it.

1. Fetch the PR diff. Run the guardrail engine on the PR title/description, linked Jira keys, and the
   ADDED lines of the diff.
2. Add typed payment-code checkers, each deterministic and unit-tested with recorded diff fixtures:
   - retry-without-idempotency: added retry/backoff logic around a payment/charge call with no
     idempotency key in the same request (support Node/axios/fetch, Python/requests, Java). Ties to INC-12.
   - webhook-unsigned: a webhook handler that parses the body without verifying a signature header.
   - banned-dependency / banned-pattern from guardrail config (e.g. logging full card numbers: PAN regex).
   - path-guard: changes under configured paths (e.g. /payments, /ledger) need a listed approver.
3. Fail with a short message citing the incident: "Blocked: this would repeat INC-12 (sev-1, duplicate
   charges). Retry added in src/charge.ts:42 without an idempotency key. Needs sign-off from Head of Payments."
   Post the same as a PR comment with a link to the guardrail in Jira.
4. An approved sign-off (from Prompt 2C) on the PR or its linked issue lets it pass, and is recorded in
   the guardrail's activity.
5. Demo repo "kopano-checkout" (or the fictional name from Prompt 1) with one PR that gets blocked and
   one that passes. Write INSTALL.md steps for enabling the check in Repository settings → merge checks.
Deploy, test both PRs live, record a GIF to docs/media/, commit.
```

## PROMPT 4 (Thu 17): evidence pack + HQ + panel polish
```
A. Evidence pack export. From HQ and from any guardrail: "Export evidence pack" produces a downloadable
   Markdown + JSON bundle for one decision/guardrail or a date range: lesson/decision text, source links,
   who decided and when, the supersession chain, every alert raised (Jira issue or Bitbucket PR, date,
   outcome), every override (approver, role, reason, time), and a SHA-256 hash of the bundle so it can be
   verified later. Add scripts/verify-pack.mjs that checks the hash. No external calls.
   Frame the pack for payments audits: section headings for incident, control, evidence of operation,
   exceptions approved.

B. Never Twice HQ (jira:globalPage), three tabs:
   1. Guardrails: all active guardrails/decisions, filter by severity/project/incident type,
      "times it caught something" counts (Jira + Bitbucket separately)
   2. Activity: timeline of alerts, blocks, overrides and sign-offs (who, what, when)
   3. Evidence: the export UI
   Use @atlaskit components and tokens, empty states, loading skeletons, dark mode.

C. Panel polish: plain-English verdict line at the top of each card, dedupe stemmed terms,
   "Why this matched" collapsible, rationale behind "Show more", one row of buttons with Override
   primary and Dismiss as a subtle link, no duplicated "Decided by", clean titles, INC-12 date from the
   page text, summary counts by type.
Deploy, screenshot-check, commit.
```

## PROMPT 5 (Fri 18): agent, MCP, Teamwork Graph, proven live
```
A. Rovo agent "Never Twice": payments/compliance prompt; phrase ONLY what tools return and always cite
   INC/ADR ids. Starters: "Would this repeat a past incident?", "Why do we sign webhooks?",
   "Who signed off on this exception?", "Prepare the evidence for ADR-007".
   Add action "prepare-evidence" (summary + link to download from HQ). record-decision stays a CREATE
   action (Rovo confirms). Add action "check-diff" (paste a diff → same checkers as the merge gate).
B. MCP: all actions listed via rovo:mcp. docs/MCP.md with exact steps to enable external tools in
   Atlassian Admin and connect Claude Code. Run a REAL session: ask Claude Code to "add retry logic to the
   charge call"; it calls check-diff/check-plan, gets the INC-12 warning, and adds an idempotency key.
   Save the transcript + timings to docs/MCP.md. This is a video highlight.
C. Teamwork Graph: use the TWG API (asUser, persisted queries) to enrich who-knows and each guardrail with
   related work items and people. Fall back to ledger data if TWG is empty or errors. Show
   "via Teamwork Graph" badges where TWG data is used.
Then give me a checklist of 8 Rovo questions and 2 MCP calls to test, with expected answers.
```

## PROMPT 5B (Fri 18, second Claude Code session in parallel): the evidence study
```
Create scripts/evidence/ and `npm run evidence` → docs/evidence.json + docs/EVIDENCE.md + SVG charts.
Data: the Public Jira Dataset (Montgomery et al., MSR 2022, zenodo 10.5281/zenodo.5882881, CC BY 4.0).
Script the download and a local Docker Mongo restore; export only needed fields to data/pjd/*.jsonl.
If the download is too slow, use the public Apache Jira REST API (≤2 req/s, cached, resumable) on the
40 projects with the most resolved Bugs.

Study 1, repeat incidents are real:
- A "fixed bug" = Bug resolved Fixed. A "repeat" = a later issue linked to it (Duplicate, Relates, Causes,
  or "regression of"), or a reopen after resolution.
- Report: % of fixed bugs that came back, median days until they came back, comments spent on the repeat,
  and % of repeats whose description never mentions the original (nobody remembered).

Study 2, would Never Twice have caught them (the real src engine, imported, not reimplemented):
- For each repeat, build guardrails only from bugs fixed BEFORE it was created (no lookahead). Run the
  matcher on the repeat's summary+description; record the rank of the true original.
- Negatives: equal number of random unlinked issues from the same projects.
- Tune the ONE threshold on half the projects (split by hash); report only on the other half.
- Report recall@1, recall@5, false-alert rate, with 95% bootstrap confidence intervals, vs two baselines:
  keyword overlap and random.
- tests/backtest.test.ts re-scores a frozen 300-case sample in CI.
- scripts/check-readme-numbers.mjs: CI fails if any README number isn't in evidence.json/timings.json.
Publish honestly even if numbers are modest. Show the baselines.
```

## PROMPT 6 (Sat 19): Marketplace, held-out eval, security, replay. Feature freeze after this.
```
A. Marketplace: walk me step by step through submitting a PAID listing with the standard free trial
   from my Developer Space (JayTech Digital). Apps that run in both Jira and Confluence can't be listed
   free. Cover: vendor/billing details, pricing, listing text (write it), privacy policy + support pages
   (GitHub Pages or markdown in the repo), screenshot list, icon. Stop at each point where I must click
   or accept terms. Goal: the review ticket link today.
   NEVER block or hide features based on the licence during Codegeist: no appIsLicensed trigger
   filters, no context.license checks. Judges install from the installation link, so every feature
   must work with no licence. Add a test that fails if licence gating appears in src/ or manifest.yml.
B. Held-out eval: I'm adding eval/heldout.json (10 cases I wrote without you). Do NOT tune on them.
   Run once, report precision/recall separately in the README, say honestly where it missed.
C. Security review of every resolver, action and the merge check: caller from Forge context only,
   permission checks on read/write, no user input trusted as identity, CREATE actions confirmed.
   Add tests for anything missing.
D. Public replay: a Vite build of the panel, HQ and a "try a diff" box running the real engine on
   in-memory demo data, deployed to GitHub Pages, banner "Replay. Same engine and screens."
   Playwright + axe on every replay screen, 0 violations.
```

## PROMPT 6B (Sat 19, before freeze): grand-prize polish
```
Read "Winning patterns" in NEVER_TWICE_PLAN.md. Implement every pattern we don't have yet:

A. Write back into Jira:
   - A Jira custom field "Repeat risk" (none / related / conflict / repeat-incident) on every checked issue,
     searchable, so `project = PAY AND "Repeat risk" = repeat-incident` works. Add the JQL to the README.
   - App-posted Jira comment when a guardrail fires, in our voice, e.g.
     "Never Twice: this would repeat INC-12 (sev-1, 1,240 customers double-charged). The lesson: every charge
     carries an idempotency key. Sign-off needed from Head of Payments, or show us the key."
   - A Jira dashboard gadget "The Incident Desk": open repeat-incident alerts, guardrails that caught something
     this week, pending sign-offs, days since a repeat incident got through.
   - Forge Realtime: when an alert, sign-off or merge block happens, open panels/HQ/gadget update live.
B. One-click demo company: admin button "Load the demo company" that creates the fictional payments company,
   its PAY issues, KPENG pages, incidents and guardrails into an EMPTY project on any site (team- or
   company-managed). Idempotent, with "Clear demo". Measure load time over 5 runs.
C. Voice: one copy.ts used by panel, comments, gadget, agent prompt and README. Tone: a calm, dry payments
   risk officer. Never cruel, never vague, always cites INC/ADR ids and the money.
D. House rules (README + enforced in code, each with a test):
   - Nobody can override a sev-1 guardrail they caused or own.
   - The agent can't sign off, only request sign-off.
   - Every override needs a reason and is permanent in the evidence trail.
   - A guardrail can be retired only by a newer decision, never deleted.
   - Out-of-scope projects are never read.
E. Engineering signals: GitHub Actions CI (lint, typecheck, tests, coverage, eval, backtest sample, forge lint),
   CodeQL, coverage + axe badges, AGENTS.md (house rules for coding agents), a v1.0.0 GitHub release.
F. Citations: find 3–5 credible public sources on duplicate charges / retries without idempotency keys /
   payment incident costs (e.g. payment provider engineering docs on idempotency, regulator guidance on
   operational resilience). Footnote them in the README. Only real, verifiable URLs.
Deploy, run all tests, commit.
```

## PROMPT 7 (Sun 20): judge-proofing + reset
```
A. README for judges, in this order:
   1. Film thumbnail linking to YouTube (top of page) + badges.
   2. One-sentence pitch + my one-line author hook (I'll write it; leave a placeholder).
   3. Summary table: Film · Try it now (replay) · For (Heads of Payments, risk & compliance, payments engineers)
      · Category + bonuses · Built with (every Forge module) · The problem, measured (Study 1 number)
      · The engine, measured (Study 2 vs baselines) · Install in 3 minutes.
   4. "Try it in 3 minutes" tip box: install → Load the demo company → create the retry ticket → watch it block
      → sign off → ask the agent → export the evidence pack.
   5. "For judges" table: each of the 5 criteria → exact files and functions.
   6. See it work: 4 screenshots/GIFs with one-line captions in our voice.
   7. The problem (with footnoted citations) · How it works (architecture diagram) · The two gates
      (Jira + Bitbucket) · Sign-off and the evidence pack · How Atlassian is used (table per module)
      · The agent and MCP (actions table: name, verb, what it does) · House rules.
   8. Evidence: Studies 1–2 with charts and baselines, held-out eval, tests/coverage/axe table,
      live timings table (dates, runs), Claims → code → test table.
   9. "What is real" box: live vs demo data. Honest limits.
   10. Run it (replay, Docker, Forge) · Layout · Licence · Footnotes.
   Every number tagged and checked by scripts/check-readme-numbers.mjs.
B. Install link: deploy to production, generate the installation link, install on a SECOND clean dev
   site I'll create, run the seed there, confirm the full demo path works from scratch (Jira + Bitbucket).
   List anything that only worked on my main site and fix it.
C. Demo reset script: restores ADR-007/INC-12 to active, resets the demo PRs, deletes test issues,
   clears alerts, so I can record many takes.
```

## PROMPT 8 (Sun 20): video script
```
Write the final video script, under 3:00, with exact clicks, what to say, and which reset to run before
each take:
0:00 Hook: the Study 1 number, then "In March, a timeout retry charged customers twice. In November,
     a new engineer tries the same thing." Create the ticket → panel: REPEAT INCIDENT, sev-1.
0:25 Jira gate: move to In Progress → blocked, with the reason.
0:40 The code: the engineer's Claude Code asks Never Twice via MCP before writing the retry → adds an
     idempotency key.
1:05 Another PR without it → Bitbucket merge blocked: "would repeat INC-12".
1:25 Sign-off: Head of Payments overrides with a reason → recorded, merge passes.
1:45 Rovo: "Who signed off on this exception?"
2:05 HQ: guardrails caught, activity timeline, export evidence pack, run verify-pack.
2:30 Proof: backtest vs baselines, runs entirely on Atlassian.
2:50 Close: "Every incident should only happen once."
```

---

## Day plan
| Date | You | Claude Code |
|---|---|---|
| Mon 14 | Step 0 (Rovo), copy this file into the repo. QNX first. | Prompt 1 |
| Tue 15 | Test the Jira gate (QNX due) | Prompt 2; start the 5B data download overnight |
| Wed 16 | Create the Bitbucket demo repo | Prompt 3 |
| Thu 17 | Review HQ + evidence pack | Prompt 4 |
| Fri 18 | Run the Rovo + MCP checklist, write 10 held-out cases | Prompt 5 + 5B in parallel |
| Sat 19 | Marketplace clicks, create second clean site, write your author hook | Prompt 6, then 6B, **feature freeze** |
| Sun 20 | Record the video (several takes) | Prompts 7 + 8 |
| Mon 21 | Devpost write-up, screenshots, submit a draft | Fix only |
| Tue 22 | Final check, submit by 18:00 Gaborone (hard cutoff 22:00) | Nothing |

## If you fall behind, cut in this order
1. Teamwork Graph enrichment (keep the ledger fallback)
2. HQ Activity tab
3. The public replay (keep the install link)
4. Study 2 confidence intervals (keep the numbers + baselines)

**Never cut:** the repeat-incident alert, the Jira gate, the Bitbucket merge gate, the sign-off, the evidence pack, Study 1, the Rovo agent, MCP, or the video.
