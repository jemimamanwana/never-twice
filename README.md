# Never Twice

[![CI](https://github.com/jemimamanwana/precedent/actions/workflows/ci.yml/badge.svg)](https://github.com/jemimamanwana/precedent/actions/workflows/ci.yml)
[![CodeQL](https://github.com/jemimamanwana/precedent/actions/workflows/codeql.yml/badge.svg)](https://github.com/jemimamanwana/precedent/actions/workflows/codeql.yml)
[![axe: 0 violations, enforced in CI](https://img.shields.io/badge/axe-0%20violations%20(CI)-brightgreen)](#accessibility)
[![Replay](https://img.shields.io/badge/try%20it-browser%20replay-6E5DC6)](#try-it-with-nothing-to-install)
![Core coverage](https://img.shields.io/badge/core%20coverage-98.8%25%20lines-brightgreen)
![Runs on Atlassian](https://img.shields.io/badge/Runs%20on%20Atlassian-eligible-0052CC)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**In payments, every incident should only happen once.** Never Twice turns postmortems and decisions into live guardrails for payments teams. It reads the incident lessons and decisions already written in Confluence and Jira, keeps them in a ledger, and warns on a Jira work item when the work would repeat a past incident or break a guardrail: with the evidence, who decided, and when.

It speaks payments: duplicate charges, chargeback spikes, reconciliation breaks, retries without an idempotency key, webhook signature failures, settlement delays and PCI scope changes.

Why payments: a retry without an idempotency key is the textbook way to charge a customer twice, which is why payment providers build idempotency keys into their APIs[^stripe-blog][^adyen] and why large platforms treat idempotent retries as an engineering rule[^aws]. Regulators now expect financial firms to learn from ICT incidents and keep their services running[^dora]; when they don't, the bill is public: the UK regulators fined TSB £48.65m for operational resilience failings in 2022[^tsb]. The lesson usually exists already, in a postmortem. Never Twice makes sure the next piece of work hears it.

Built on Forge for Codegeist 2026, category **Apps for Specialized Industries** (payments). Runs on Atlassian: no external egress.

> **Demo data is fictional.** Kopano Pay, its people, incidents and amounts are invented for the demo. Every seeded Confluence page opens with a notice saying so, and the Jira project is named *Kopano Pay (fictional demo)*.

> Work in progress. Tier 1 (ingestion, ledger, engine, issue panel) is in; the Rovo agent and MCP tools are deployed and being tested; Teamwork Graph enrichment and the Confluence macro are next.

## For judges

| Criterion | What to look at | Where |
|---|---|---|
| **Technical implementation** | Ingestion of Confluence decision macros, ADRs, postmortems and Jira threads; BM25 + signals engine; rule-based conflict classifier; idempotent ledger on custom entities; seven actions shared by the agent and MCP | `src/ingest/`, `src/engine/`, `src/ledger/`, `src/actions/core.ts`; [Claims → code → test](#claims--code--test) |
| | Numbers, not adjectives: seed eval, held-out eval, coverage, real timings from the dev site | [Eval](#eval), [Held-out eval](#held-out-eval), [Run live](#run-live), CI summary |
| **Design** | One card per past decision: a plain-English verdict first, evidence under "Why this matched", the rationale behind "Show more", Override as the primary action; loading, empty and error states; light/dark through `@atlaskit/tokens`; axe-checked | Jira issue → **Never Twice** panel; `static/panel/src/Panel.tsx`; [Accessibility](#accessibility) |
| **Impact** | The demo catches a repeat of a duplicate-charge incident while the ticket is being written, not after the release | Demo issue "Add automatic retry for failed card payments on timeout" (`npm run seed`) |
| **Innovation** | Decision *governance*: conflict classification against what a decision rules out, supersession chains, one-click override that records the new decision; the same memory in the IDE through MCP | `src/engine/classify.ts`, `src/alerts/service.ts`, [docs/MCP.md](docs/MCP.md) |
| **Presentation** | Script and video (in progress) | §8 of `CLAUDE.md` |
| Bonus: **Best Agents** | `rovo:agent` "Never Twice" + 7 reusable `action` modules with typed inputs | `manifest.yml`, `resources/agent/prompt.txt`, `src/actions/` |
| Bonus: **Best app with Atlassian MCP** | `rovo:mcp` exposing the same 7 actions | `manifest.yml` (`precedent-mcp`), [docs/MCP.md](docs/MCP.md) |
| Bonus: **Teamwork Graph** | Enrichment layer for who-knows and goals; the ledger answers without it | Tier 3, in progress |
| Bonus: **Marketplace** | Listing and review ticket | in progress |

### Try it with nothing to install

The **public replay** runs the real engine and the real panel and HQ screens in your browser, on the fictional demo company: pick the retry ticket and watch it repeat INC-12, write your own ticket, browse HQ, export an evidence pack, or paste a diff into *Try a diff*. Build it with `npm --prefix static/hq run build:replay` (CI publishes it to GitHub Pages from `.github/workflows/replay-pages.yml`). Every screen is checked by axe in Chromium on every push.

### Load the demo company

On any site: **Jira settings → Apps → Never Twice settings → Load the demo company**. Give it an empty Jira project (team- or company-managed) and a Confluence space. It writes the fictional Kopano Pay postmortems, ADRs, work items and comments, adds them to the scope and reads them in. Re-running finishes an interrupted load without duplicates; **Clear demo** removes exactly what it added. The settings page shows how long each load took.

**Try it in 3 minutes:** install from the share link, run `npm run seed` against the test site, click **Rescan** in Jira settings → Apps → Never Twice settings (it reads only the spaces and projects under *What Never Twice reads*: KPENG and PAY by default), then create an issue titled *Add automatic retry for failed card payments on timeout* in project PAY and open the Never Twice panel.

## How it decides

Retrieval is deterministic and explainable, inside Forge. No LLM calls.

1. **Ledger.** Decisions come from Confluence decision macros, ADR pages, postmortem "Lessons learned", "we agreed / going forward / do not" prose, and Jira comment threads and resolved incidents. Each record keeps a receipt: the source link, the decider and the decision date read from the content.
2. **Retrieval.** BM25 over each precedent's title and statement, normalised per precedent: the text score is the share of that precedent's own BM25 weight that the work item covers (0–1), so a short rule isn't outranked by a long page.
3. **Score** = `0.55·text + 0.15·tag overlap + 0.15·scope (same component/project) + 0.10·recency×status + 0.05·link (mentions the ADR or a related issue)`.
4. **Classifier** (rule-based):
   - **conflict**: the precedent prohibits something ("do not", "never", "not", "removed", …) or restricts it ("SMS only for OTPs"), and the work item proposes it without complying wording near it ("remove", "reject", "instead of", "no card data").
   - **repeat-incident**: a lesson from an incident that the work item closely resembles.
   - **related**: everything else above the threshold.
5. **Every alert explains itself**: a one-sentence verdict (*This work goes against ADR-007, a decision the team already made.*), the reasons (*Proposes what ADR-007 rules out: "automatically" + "client" + "timeout" + "retry"*, *Same component: payments-gateway*), and who decided and when (*Thandi Mokoena and Kagiso Dube, 14 Mar 2026*).

One alert per document (an ADR with three statements is one alert). An incident is one document too: the decision taken in its Jira thread ("No client-side retries for card payments, ever.") rides on the INC-12 card as supporting evidence instead of raising a second alert. Dates come from the content: a Jira incident filed or migrated after the fact takes the date on its postmortem's `Date:` line. Superseded decisions and decisions recorded on the same issue never alert. Thresholds are editable on the admin page (Jira settings → Apps → Never Twice settings).

### Guardrails, the gate and sign-off

- **Guardrails from incidents.** Every lesson from a postmortem or incident issue carries a guardrail: the incident (INC-12), its severity (from a `Severity:` line or a `sev-1` label), the impact line (`Impact:` field, else the summary sentences that count customers or money), the payments incident types, the owner (the incident lead or assignee) and the trigger terms. A repeat card reads *This would repeat INC-12 (sev-1, duplicate charges to customers).*
- **Workflow gate** (`jira:workflowValidator`, Preview). A work item can't move to an In Progress or Done status while it has an open repeat-incident or conflict alert. The error names the incident or decision and says how to clear it. Related alerts never block. If Never Twice itself fails, the transition goes through (it fails open and logs the error).
- **Sign-off with authority.** Acknowledging or overriding needs a written reason, saved with the person's accountId (from the Forge invocation context only), name, approver role and time. When an admin names approvers (Never Twice settings → *Who signs off sev-1 guardrails*), only they can sign off a sev-1 guardrail; everyone else gets **Request sign-off**, which posts a Jira comment that mentions them. With no approvers named, anyone can sign off, with a reason.

Attach the gate: Jira settings → Issues → Workflows → the PAY workflow → Edit → select the *In Progress* transition → Validators → Add validator → **Never Twice gate** → Add → Update/Publish. Repeat for *Done*. Works in company-managed projects only (Forge workflow validators don't run in team-managed ones).

### Written back into Jira

- **Repeat risk field** (`jira:customField`, read-only). After each check Never Twice sets *Repeat risk* to the strongest live alert: `none`, `related`, `conflict` or `repeat-incident`. Acknowledged alerts still count; dismissed and overridden ones don't. It's searchable:
  `project = PAY AND "Repeat risk" = repeat-incident`. The value is written the next time a work item is checked (created, edited, commented on, or its panel opened), and only when it changes.
- **A comment when a guardrail fires.** When a check raises a new repeat-incident or conflict alert, Never Twice posts one comment, as the app, in the voice below: *Never Twice: this would repeat INC-12 (sev-1, …). The lesson: … Sign-off needed from Head of Payments, or change the work so it no longer matches.* It posts at most once per guardrail per work item, never for related alerts, and the extractor never reads it back as a decision.
- **The Incident Desk** (`jira:dashboardGadget`, classic dashboards). Open repeat-incident alerts, guardrails that caught something this week, sign-offs still waiting, and days since a repeat-incident risk went ahead (was acknowledged or overridden with a reason). It shows only work items the viewer can open.
- **Live updates** (Forge Realtime). When an alert is raised or changes, a sign-off is requested, or the gate blocks a transition, open panels, HQ and the Incident Desk refresh without a reload. The channel is global, because triggers have no UI context, so a ping carries no data: only an opaque hash of the issue key. Each screen refetches through its own permission-checked resolver. Bitbucket merge blocks happen in the separate Bitbucket app and don't reach these screens.

### Code checks (check-diff)

`check-diff` takes a unified diff (`git diff main...HEAD`) and runs four deterministic payment-code checkers (`src/code/`), then cites the guardrail each finding breaks:

| Checker | Flags | Guardrail it cites (seed) |
|---|---|---|
| `retry-without-idempotency` | retry/backoff added around a payment call (Node loops, axios-retry, p-retry, Python urllib3 `Retry`/tenacity, Java `@Retryable`) with no idempotency key in sight | INC-12, ADR-007 |
| `webhook-unsigned` | a webhook handler that reads the body with no signature/HMAC check | ADR-009 |
| `pan-in-logs` | a log line with a card-number variable or a Luhn-valid literal, unmasked | ADR-005 |
| `protected-path` | changes under configured globs (default `**/ledger/**`) | needs an approver |

Example: *This would repeat INC-12 (sev-1, duplicate charges to customers). Retry added around a payment call without an idempotency key in src/payments/charge.ts:6. Needs sign-off from Head of Payments.* Tests run on real `git diff` output recorded by `scripts/fixtures/record-diffs.sh` (Node, Python, Java; flagged and clean cases).

### Never Twice for Bitbucket (merge check)

A second Forge app in `apps/bitbucket/` (Forge apps can combine only Jira and Confluence, so Bitbucket needs its own app id). Its `bitbucket:mergeCheck` runs on push, on reviewer approval and on merge, with the **same** checkers (`src/code/`). Rules come from `.nevertwice/guardrails.json` on the pull request's target branch, exported from Never Twice HQ (*Export guardrails for Bitbucket*), so it makes no network calls outside Bitbucket and both apps stay Runs on Atlassian. A failing check cites the incident and links back to its source; an approval from a listed approver is the sign-off. Setup: [`apps/bitbucket/INSTALL.md`](apps/bitbucket/INSTALL.md).

## Rovo agent and MCP tools

Five actions, shared by the **Never Twice** Rovo agent and the `rovo:mcp` server (Preview):

| Action | What it returns |
|---|---|
| `search-decisions(query, project?)` | ranked decisions with who decided, when, and the source |
| `check-precedent(issueKey?, text?)` | the same verdicts as the issue panel, for an issue or a plan described in chat |
| `record-decision(title, statement, rationale, issueKey?, supersedes?)` | a new decision, searchable at once; `supersedes: ADR-007` retires the old one |
| `explain-why(topic)` | the decision chain oldest first, superseded entries included with what replaced them |
| `who-knows(topic)` | people ranked from the ledger: deciders first, then assignees and commenters, with evidence |

Results only include sources the person asking can open: the ledger is built as the app, so every page and issue behind an answer is checked as the user (the issue panel does the same). When nothing matches, the action says so, and the agent answers "no recorded decision" instead of guessing.

**From the IDE:** connect Claude Code, Cursor or VS Code to `https://mcp.atlassian.com/forge/49ec543c-db12-4350-9342-3e4c98f3365a` once a site admin has turned the tools on. Step-by-step: [docs/MCP.md](docs/MCP.md).

## Eval

`npm run eval` runs the engine on the Kopano Pay seed ledger (36 precedents from 13 pages and 40 issues) against 23 work items:

| Set | Result |
|---|---|
| Demo issues (retry on timeout, unsigned webhooks, dashboard colours) | all 3 behave as scripted: conflict ADR-007 + repeat INC-12; conflict ADR-009; no alert |
| Should alert (3 seed issues + 7 new proposals against seed decisions) | **10 / 10 caught**, each with the expected decision and alert type |
| Should NOT alert (7 seed issues + 3 new items sharing vocabulary, e.g. "primary button", "checkout typo") | **0 / 10 false positives** |
| All alerts raised across the 23 items | 17, **0 spurious** |

Precision 100%, recall 100% on this set. How we got there, honestly: the first run caught 8/10 with no false positives. The two misses led to three general fixes, not per-case tuning: a conflict is scored against the clause that rules something out (a two-sentence ADR diluted "Never use floats for money"); a complying verb must be near the word it acts on ("block risky cards" doesn't comply with "don't call partners synchronously"); and component names count as scope, not as content words. The eval set was written by the same team that tuned the engine, so treat it as a regression suite rather than a benchmark.

The same numbers are asserted in `test/engine.test.ts`, so a change that regresses them fails CI.

### Held-out eval

Because the seed eval doubles as the tuning set, there's a second set: 10 work items written by someone who didn't tune the engine, kept in [`eval/heldout/`](eval/heldout/) and scored by `npm run eval:heldout`. The engine and thresholds were frozen before the cases were written, and failures are reported here as they are, not tuned away.

| Set | Result |
|---|---|
| Held-out, should alert | _pending: cases being written_ |
| Held-out, should NOT alert | _pending_ |

### Backtest on real Jira history

The seed and held-out evals are small and written by us. So we also replayed real history: the [Public Jira Dataset](https://doi.org/10.5281/zenodo.5882881) (Montgomery et al., MSR 2022, CC BY 4.0), through the real engine with no lookahead. Full method, baselines, charts and limits: [docs/EVIDENCE.md](docs/EVIDENCE.md). Regenerate with `npm run evidence`.

<!-- evidence:start -->
- **Repeats are real.** Of 488,260 fixed bugs across 16 public Jira instances (2,686,282 issues), 6.2% came back as a duplicate, regression, caused bug or reopen (95% CI 5.3–7.1%; 9.3% counting "relates to" links). The median one came back in 11 days, and 93.7% of linked repeats never mention the original bug.
- **Would Never Twice have caught them?** Every fixed bug became a guardrail the moment it was fixed, and each repeat was checked against only the bugs fixed before it was filed. On 20 held-out projects (3,117 repeats), at a threshold of 0.87 tuned on the other 20, the original bug was in the top 5 alerts for 7.1% of repeats (95% CI 5.6–9.0%), with alerts on 4.2% of unlinked issues.
- **Baselines.** With false alerts held to 30% for both, Never Twice finds 19.6% of repeats against 10.8% for keyword overlap, 8.8 points ahead (95% CI 7.8–9.8). Random picks get 0.3%.
- **What we learned.** Most repeats are not caught: a one-line bug summary is thin material for a guardrail, and real postmortems say much more. And one threshold doesn't fit every ledger: a flat 0.40, tuned on the small demo ledger, alerted on 95.0% of unlinked issues once the ledger held thousands of entries. The threshold now rises with ledger size, from 0.40 up to 100 entries to 0.87 at 1,000; as shipped, the engine finds 8.3% of repeats with alerts on 8.9% of unlinked issues.
<!-- evidence:end -->

`scripts/check-readme-numbers.mjs` fails CI if a number between the evidence markers isn't in [`docs/evidence.json`](docs/evidence.json), and `test/backtest.test.ts` re-scores a frozen sample of 300 cases on every run.

## Run live

Measured on the dev site from the app's own logs (`npm run timings`): every handler logs its duration, and "create → alert" runs from Jira's `created` timestamp on the issue to the moment Never Twice has stored the alerts, trigger delivery included.

| Step | Median (n, range) | How it's measured |
|---|---|---|
| Issue created → alert stored | **6.0 s** (n=2, 4.5–6.0 s) | Jira `created` → Never Twice's log line, PAY-41 and PAY-42, 7 Dec 2026 |
| Override with new decision | _pending_ | resolver: record the decision, supersede, re-check, reload the panel |
| Rescan, whole site (13 pages, 42 issues) | _pending_ | queue consumer, start → index rebuilt |
| Rovo answer, "Why don't we retry payments?" | _pending_ | stopwatch, question sent → answer with sources; action's own share from the logs |
| MCP `tools/list` from Claude Code | _pending_ | stopwatch / client log |
| MCP `tools/call search-decisions` | _pending_ | stopwatch / client log; action's own share from the logs |

## Claims → code → test

| Claim | Code | Test |
|---|---|---|
| Decisions come from decision macros, ADR pages, postmortems, prose and Jira threads | `src/ingest/confluence.ts`, `src/ingest/jira.ts`, `src/ingest/patterns.ts` | `test/confluence.test.ts`, `test/jira.test.ts`, `test/adf-patterns.test.ts` |
| Decision dates come from the content, never page `createdAt` | `src/ingest/confluence.ts`, `resolveDocDates` in `src/ledger/ingest.ts` | "uses the ADR title … and the content date, not page createdAt"; "document dates" |
| Ingestion is idempotent: a re-run writes nothing | `src/ingest/candidate.ts` (content hash), `src/ledger/ingest.ts` | "creates once, then a full re-run writes nothing"; "a second rescan writes nothing" |
| Conflicts are classified against what a decision rules out, and component words alone never make a conflict | `src/engine/classify.ts` | "conflict classifier" suite |
| One card per document; an incident and the decision from its thread are one card | `merge` in `src/engine/engine.ts` | "shows INC-12 as one card …" |
| Superseded decisions and decisions recorded on the same issue never alert | `src/engine/engine.ts` | "never alerts on superseded decisions"; "never alerts an issue against decisions recorded on that same issue" |
| Override records a new decision and retires the old one, and it doesn't resurface | `overrideAlert` in `src/alerts/service.ts` | "override with new decision" suite; "overriding the merged INC-12 card …" |
| 10/10 caught, 0/10 false positives, 0 spurious on the seed set | `scripts/eval.ts` | "catches 10/10 should-alert items with 0 false positives and no spurious alerts" |
| The panel and `check-precedent` give the same answer | `src/actions/core.ts` | "checks an issue by key, and gives the same answer as the panel" |
| No answer includes a source the caller can't open; checks fail closed | `src/forge/asUser.ts`, `rank` in `src/actions/core.ts` | "never returns what the caller cannot see"; "fails closed: an error or an unknown source kind hides the precedent" |
| The caller comes from the Forge context, never from the payload | `src/actions/forge.ts`, `issueKeyOf` in `src/index.ts` | "takes the caller from the Forge context and ignores any accountId in the payload"; "rejects actions on an alert that belongs to another issue" |
| "No recorded decision" instead of a guess | `src/actions/core.ts`, `resources/agent/prompt.txt` | "says plainly when nothing is recorded"; "says when there is no recorded decision" |
| who-knows works from the ledger alone | `whoKnows` in `src/actions/core.ts` | "ranks people from the ledger alone, with evidence" |
| A repeat-incident card names the incident, severity and payments type | `src/ingest/guardrail.ts`, `repeatVerdict` in `src/engine/engine.ts` | `test/guardrails.test.ts` |
| The gate blocks In Progress/Done only on open repeat-incident or conflict alerts, and fails open | `src/signoff/gate.ts`, `validateTransition` in `src/index.ts` | "Jira workflow gate" suite |
| Only approvers sign off sev-1 guardrails; every sign-off has a reason, role and time | `src/signoff/policy.ts`, `setAlertState`/`overrideAlert` in `src/index.ts` | "sign-off authority" and "sign-off records" suites |
| Code checkers flag retries without idempotency keys, unsigned webhooks, card numbers in logs and protected paths, and pass the fixed versions | `src/code/checkers.ts` | `test/code.test.ts` (recorded diffs in `test/fixtures/diffs/`) |
| The Bitbucket merge check reads rules from the target branch, blocks with the incident cited, comments once per commit, and passes on a listed approver's approval | `apps/bitbucket/src/check.ts` | `test/bitbucket.test.ts` |
| The panel has no axe violations in any state | `static/panel/src/Panel.tsx` | `static/panel/test/panel.a11y.test.tsx` |

## House rules

Short, firm product principles. Each one is enforced in code and tested in `test/house-rules.test.ts`; the wording lives in `src/shared/copy.ts`.

<!-- house-rules:start -->
1. Nobody can override a sev-1 guardrail they caused or own.
2. The agent can’t sign off. It can only ask someone who can.
3. Every override needs a reason, and it stays in the evidence trail for good.
4. A guardrail is retired only by a newer decision. It is never deleted.
5. Out-of-scope projects are never read.
6. Never Twice never blocks work because of its own failure.
<!-- house-rules:end -->

## Voice

Every word the product says comes from `src/shared/copy.ts`: the panel, the Jira gate, sign-off comments, the merge check, the agent's tools and the agent prompt. <!-- voice:start -->Calm, dry, specific. A payments risk officer who has read the postmortem: names the incident id and the money, says what to do next, never scolds and never guesses.<!-- voice:end -->

## Security

The full review, with every rule mapped to its code and test, is in [docs/SECURITY.md](docs/SECURITY.md).


- **Runs on Atlassian.** No `external` egress in the manifest, no remote back end; `forge eligibility` reports the app eligible. Product calls go through `requestJira` / `requestConfluence`.
- **The caller comes from the Forge context.** The panel takes the issue from the module context (`context.extension.issue`), never from the request payload, so a page can't act on another issue. Actions take the user's accountId from the invocation context; an `accountId` in the inputs, which the model fills in, is ignored. Settings resolvers check the calling module and that the caller is a Jira administrator; acting on an alert needs Edit issues on it.
- **Answers are filtered as the person asking.** The ledger is built as the app, so before anything is shown, in the panel, the agent or MCP, each source page or issue is fetched *as the user* (`api.asUser()`), once per source per call. An error hides the precedent (fail closed).
- **Writes are explicit.** `record-decision` is the only action that writes, and it's declared with `actionVerb: CREATE`. Per the Forge docs, agents run by Jira Automation don't invoke CREATE, UPDATE, DELETE or TRIGGER actions, so an automation can't record decisions on someone's behalf. The agent prompt also makes the agent restate the decision and confirm with the person before calling it. For the IDE, a site admin can leave `record-decision` switched off in Connected apps and expose only the read tools.
- **Inputs are untrusted.** Every action validates its inputs (issue-key format, minimum statement length, known documents for `supersedes`) and returns a plain sentence on bad input. Unexpected errors are logged and reported without internals. Logs carry durations and issue keys, never what someone typed.
- **No secrets in code.** The seed and timing scripts read a gitignored `.env`; the app itself needs no secrets.

## Accessibility

The public replay is checked in a real browser too: `npm --prefix static/hq run test:replay` runs Playwright and `@axe-core/playwright` (WCAG 2.1 A and AA plus best practices, colour contrast included) on every replay screen and state, and CI fails on any violation.

`npm run test:ui` runs axe-core against the issue panel in every state a person can reach: loading, empty, error, alerts, everything expanded, and the override form. There are 0 violations. The first run caught a real bug (an `aria-label` on a plain `div` in the loading state) that is now fixed. jsdom has no layout, so colour contrast isn't checked here; colours come from `@atlaskit/tokens`, in light and dark. Cards are `article`s labelled with type and title, the summary is a live `status` region, errors use `role="alert"`, and expandable parts are real buttons with `aria-expanded` or native `<details>`.

## Development

```sh
npm install
npm test             # unit tests: extractors, ledger, engine, alerts, actions, house rules, security, eval
npm run test:coverage  # + coverage; CI fails below 95% lines on the core
npm run test:ui      # axe accessibility checks on the panel
npm run eval         # per-item eval table
npm run eval:heldout # held-out set (totals only; --verbose for the table)
npm run timings      # real timings from the dev site's logs (read-only; --create files a demo issue)
npm run build:ui     # Custom UI bundles (static/panel, static/hq)
npm --prefix static/hq run build:replay   # the public replay, into static/hq/replay-dist
npm --prefix static/hq run test:replay    # Playwright + axe on every replay screen
bash scripts/dev/forge-env.sh deploy -e development   # Forge CLI with credentials from .env
npm run seed         # Kopano Pay demo data on your dev site (idempotent; see .env.example)
```

Coverage: 98.8% of lines in the platform-free core (`src/engine`, `src/ingest`, `src/ledger`, `src/alerts`, `src/shared`, `src/actions/core.ts`), 77% overall. The thin Forge layer (`src/index.ts`, `src/forge/`) is tested for its security behaviour and otherwise exercised on the dev site.

## License

[MIT](LICENSE)

[^stripe-blog]: Brandur Leach, *Designing robust and predictable APIs with idempotency*, Stripe blog. The example is a charge endpoint, where a repeated call could charge a customer twice. https://stripe.com/blog/idempotency (see also Stripe's API reference, *Idempotent requests*: https://docs.stripe.com/api/idempotent_requests)
[^adyen]: Adyen documentation, *API idempotency*: retry a request many times while the action happens once. https://docs.adyen.com/development-resources/api-idempotency
[^aws]: Malcolm Featonby, *Making retries safe with idempotent APIs*, Amazon Builders' Library. https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/
[^dora]: Regulation (EU) 2022/2554 on digital operational resilience for the financial sector (DORA), applying from 17 January 2025. https://eur-lex.europa.eu/eli/reg/2022/2554/oj/eng
[^tsb]: Financial Conduct Authority, *TSB fined £48.65m for operational resilience failings*, 20 December 2022 (with the Prudential Regulation Authority). https://www.fca.org.uk/news/press-releases/tsb-fined-48m-operational-resilience-failings
