# Never Twice

[![CI](https://github.com/jemimamanwana/never-twice/actions/workflows/ci.yml/badge.svg)](https://github.com/jemimamanwana/never-twice/actions/workflows/ci.yml)
[![CodeQL](https://github.com/jemimamanwana/never-twice/actions/workflows/codeql.yml/badge.svg)](https://github.com/jemimamanwana/never-twice/actions/workflows/codeql.yml)
[![axe: 0 violations, enforced in CI](https://img.shields.io/badge/axe-0%20violations%20(CI)-brightgreen)](#tests-coverage-and-accessibility)
![Core coverage](https://img.shields.io/badge/core%20coverage-98.8%25%20lines-brightgreen)
[![Runs on Atlassian: eligible](https://img.shields.io/badge/Runs%20on%20Atlassian-eligible-0052CC)](#how-much-of-this-is-atlassian)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**In payments, every incident should only happen once.** Never Twice turns postmortems and decisions into live guardrails, and stops the work that would repeat a past incident in Jira, in the pull request and in chat, with the evidence, who decided, and when.

> AUTHOR Jemima Manwana

[![Watch the Never Twice film](https://img.youtube.com/vi/SlZaysmQ4zk/maxresdefault.jpg)](https://youtu.be/SlZaysmQ4zk)

**Judges:** the [10-minute codelab](docs/CODELAB.md) walks through every feature with what to click, what you should see, and a fallback for each step. Film: [https://youtu.be/SlZaysmQ4zk](https://youtu.be/SlZaysmQ4zk). Landing page: [https://jemimamanwana.github.io/never-twice/](https://jemimamanwana.github.io/never-twice/). Browser replay, nothing to install: [https://jemimamanwana.github.io/never-twice/replay/](https://jemimamanwana.github.io/never-twice/replay/).

**Verified**

- **Security review** (16 Dec 2026): every resolver, Rovo action and MCP tool, the workflow gate and the merge check; each rule and its test in [docs/SECURITY.md](docs/SECURITY.md).
- **Bitbucket merge check** (14–15 Dec, 21 Dec 2026): on the `kopano-checkout` demo repo, PR #1 (a retry without an idempotency key) is blocked and PR #2 passes. PR #1 passes only after the Head of Payments, the listed approver, approves, and is blocked again when the approval is withdrawn (merge-check logs). Re-checked on 21 Dec through the Bitbucket mergeability API.
- **Jira workflow gate** (19 Dec 2026): blocked PAY-41's move to In Progress (development logs).
- **Clean-site install** (20 Dec 2026): production install on a fresh site, demo company loaded, logged in production.
- **Development smoke test** (21 Dec 2026): Load the demo company; the retry ticket raised a repeat incident and a conflict; the override was signed off by the Head of Payments; the exported evidence pack passes `scripts/verify-pack.mjs`; Clear demo removed the demo decision and its ADR page (development logs and the evidence pack).
- **Production smoke test** (21 Dec 2026): a re-check on that site raised INC-12 + ADR-007 in 1.4 s (production logs).
- **Rovo tool calls** (21 Dec 2026): `prepare-evidence` called by the agent, 1.6–2.3 s per call in the app's logs.
- **MCP** (21 Dec 2026): a session with the official MCP SDK lists all 7 tools and calls `search-decisions` ([recorded run](docs/MCP.md#recorded-session)).
- **Runs on Atlassian** (21 Dec 2026): `forge eligibility` reports both apps eligible, development and production.

## Repeats are real

<!-- evidence:start -->
We replayed 488,260 fixed bugs from 16 public Jira instances. **6.2% came back** as a duplicate, regression, caused bug or reopen, and **93.7% of the linked repeats never mention the original bug.** The lesson existed. The new ticket never pointed to it.
<!-- evidence:end -->

Method and confidence intervals: [Evidence](#evidence).

## One memory, three gates

The memory is a **ledger of guardrails**, read from Confluence ADRs, postmortems and decision macros and from Jira incident threads, each with a receipt: the source, who decided, and when. Three gates consult it:

| Gate | Where the work is | What happens |
|---|---|---|
| **Work item** | Jira | The *Never Twice* panel says "This would repeat INC-12" while the ticket is written. The workflow gate won't let it move to In Progress until someone with authority signs off, with a reason. |
| **Code** | Bitbucket | The merge check blocks a pull request that retries a charge without an idempotency key, citing INC-12, until a listed approver approves. |
| **Conversation** | Rovo chat and MCP clients | The *Never Twice* agent and the same 7 tools over MCP answer "would this repeat a past incident?" before anyone writes the code. |

Every sign-off lands in an evidence pack with a SHA-256 that `scripts/verify-pack.mjs` checks offline.

## Install

| | |
|---|---|
| **Jira + Confluence** (required) | [Install Never Twice for Jira + Confluence][install-jira] |
| **Bitbucket** (optional, for the merge gate) | [Install Never Twice for Bitbucket][install-bitbucket], then [`apps/bitbucket/INSTALL.md`](apps/bitbucket/INSTALL.md) |
| **IDE** (optional) | MCP endpoint `https://mcp.atlassian.com/forge/49ec543c-db12-4350-9342-3e4c98f3365a`, set up in [docs/MCP.md](docs/MCP.md) |

Every feature works without a licence.

## Try it in 3 minutes

1. Install from the Jira + Confluence link above.
2. Jira settings → Apps → **Never Twice settings** → **Load the demo company**: name an empty Jira project and a Confluence space. It writes the fictional Kopano Pay and reads it in.
3. In that project, create a work item: *Add automatic retry for failed card payments on timeout*.
4. Open the **Never Twice** panel on it: **Repeat incident INC-12** first, then **Conflict ADR-007**, each with the evidence. A comment from Never Twice lands on the work item, and its *Repeat risk* field reads `repeat-incident`.
5. Move it to In Progress: blocked, with the reason (attach the gate first, see [The two gates](#the-two-gates)).
6. Sign off: acknowledge with a reason, or **Override** with a new decision. The decision is recorded and an ADR page is written.
7. Ask the Rovo agent *Never Twice*: "Who signed off on this exception?"
8. Apps → **Never Twice HQ** → **Evidence** → **Export evidence pack**, then `node scripts/verify-pack.mjs <file>`.

*Clear demo* removes exactly what the demo added. The full walkthrough, with Bitbucket and MCP: [docs/CODELAB.md](docs/CODELAB.md).

## The results, and the limits

- **Real history (Study 2).** At the same false-alert rate, Never Twice finds <!-- evidence:start -->19.6%<!-- evidence:end --> of repeats against <!-- evidence:start -->10.8%<!-- evidence:end --> for keyword overlap. Most repeats are still missed: a one-line bug summary is thin material for a guardrail.
- **Seed eval** (written by us, so a regression suite): 10/10 caught, 0/10 false positives.
- **Held-out sets** (sealed, run once per engine, never tuned on): engine v2 caught 9/10 risky items on set v2 and 7/10 on the harder set v3. It also blocked 4/10 and 7/10 safe items. Engine v3 tied v2 on set v3, so v2 stays shipped.
- **The main limit:** observing an action reads as doing it. "Surface retry count in payment logs" is blocked as if it added a retry. A warning never changes work, every block clears in one click with a written reason, and the gate fails open on our own errors. The fix is the top roadmap item: [`docs/ROADMAP-v4.md`](docs/ROADMAP-v4.md).

Every miss and false positive, case by case: [Known limits](#what-is-real).

## How much of this is Atlassian?

All of it. There is no server of ours and no external network call.

| Layer | Runs on | Ours |
|---|---|---|
| Compute | Forge functions (triggers, scheduled rescan, a 900 s queue consumer, resolvers) | The extractors, the engine, the checkers |
| Storage | Forge custom entities and KVS, per installation | The ledger schema and the BM25 index |
| Screens | Custom UI inside Jira and Confluence, styled with `@atlaskit/tokens` | Panel, HQ, settings, Incident Desk, Decision Timeline |
| Gates | `jira:workflowValidator` (Preview), `bitbucket:mergeCheck` | The block and sign-off rules |
| Chat and IDE | `rovo:agent`, 7 `action`s, `rovo:mcp` (Preview) served at `mcp.atlassian.com` | The tools and the prompt. The engine makes no LLM calls: the agent only phrases what the tools return |
| Graph | Teamwork Graph API: code path present, not verified live | Answers come from the ledger |
| **Runs on Atlassian** | `forge eligibility` on 21 Dec 2026: both apps, development and production, **eligible** | No `external` egress in either manifest |

## How each bonus is met

| Bonus | Module | What backs it |
|---|---|---|
| **Best Agents** (Rovo) | `rovo:agent` *Never Twice* + 7 reusable `action`s with typed inputs (`search-decisions`, `check-precedent`, `check-diff`, `record-decision`, `explain-why`, `who-knows`, `prepare-evidence`) | The prompt (`resources/agent/prompt.txt`) cites INC/ADR ids, says "no recorded decision" instead of guessing, and can't sign off (house rule 2) |
| **Best app with Atlassian MCP** | `rovo:mcp` `precedent-mcp`, the same 7 actions | Verified on 21 Dec 2026 with the **official MCP SDK** against the development install: `tools/list` returns all 7 tools, `search-decisions` answers in 1.7–3.5 s with INC-12 and ADR-007 first ([recorded run](docs/MCP.md#recorded-session), `scripts/dev/mcp-probe.mjs`). Claude Code's built-in client and `mcp-remote` 0.19.0 failed on our machine with a protocol header mismatch |
| **Marketplace** | Marketplace-ready | Listing text, privacy, terms and support prepared ([docs/MARKETPLACE.md](docs/MARKETPLACE.md)); submitted after judging so judges keep the free install links. No feature is gated on the licence (`test/licence.test.ts`) |
| *Beyond the bonuses:* **Bitbucket** | A second Forge app with `bitbucket:mergeCheck` | Verified on 21 Dec 2026 on the `kopano-checkout` demo repo through Bitbucket's mergeability API: the retry-without-key pull request is blocked, the one-key retry passes |
| *Beyond the bonuses:* **Runs on Atlassian** | Both apps | `forge eligibility`: eligible, development and production (21 Dec 2026) |

## How AI was used

- **Building it.** Code, tests and docs were written with Claude Code (Anthropic's coding assistant) under the author's direction, and the commits say so with a `Co-Authored-By: Claude` trailer. Every number in the evidence sections comes from code and is checked in CI (`npm run check:readme`).
- **Evaluating it.** Held-out set v3 was generated by an AI model in a separate chat with no access to the engine, and is labelled as such under [Held-out eval](#held-out-eval).
- **In the product.** The engine is deterministic: BM25, structured signals and rules, no LLM calls. The Rovo agent uses Atlassian's model to phrase what the tools return; every claim it makes comes from a tool result with a source.

[install-jira]: https://developer.atlassian.com/console/install/49ec543c-db12-4350-9342-3e4c98f3365a?signature=AYABeGPIXJUgzZJV530PrpAdmnAAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBkQzHxVPulGxjbUVUyttnKgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDA7mRZNqriBDOoyGvwIBEIA7henfLazPd0eBHzxAQdm%2B38NCDmrIkYXhzus2HF8YNQybQblgySuPgTKc56kEjRYT0NNF9tpHmsFlWfoAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgF0OTBU52Lk3EKw2O2HhsBAAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMv4jD%2FHdKGTBFyUaSAgEQgDs3tb%2FyaLntzP8Zv74mOcv9zzv7XcmhapG26Hg5PolW1O6SgVmOtWk21MScffAsdKGBm8V8T6UCcQyJ3QAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAXnq95lz1ATV59iGC%2B1A8woAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAyzD8r%2FPOFCBRAMOE4CARCAOy8u7632m4%2FPUcdHO%2BEDEmk3cnh9WMQ%2BXXsUO0MzOZhxlKiQ34UHfl9DIjUT1TrklOJw8TqGhXF0WYX9AgAAAAAMAAAQAAAAAAAAAAAAAAAAAApZlBVZtmNz1C07vXbEF4X%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKx7me3L3Bn1HEwOTSUY0oiP%2BGMz8LIK2y798BhjYaBujZRpwz4Pmj3dPd6rB6m3wV8HzdcvvfC4l4WajwPSDbl2kM%3D&product=jira&product=confluence
[install-bitbucket]: https://developer.atlassian.com/console/install/45c77f88-e8b9-460f-a1a8-1619da820d99?signature=AYABeOrwuoSLTn2rod3rezExko0AAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBRTwR3Rr3bPA2pxbLoEpAPgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDP8BCVE0z5aveu5WrQIBEIA7c41q8hacwYJ1dsV2dzcHMIB%2B99Hi%2FmaqxTWh5RRB3IvSo2c8QKBteROU5QeU3BPCRQ8ia4q778cY8V4AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHepeZmnAfevDWlnMeRasz%2BAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMg6dmYskqYRjSxAa%2BAgEQgDtk%2BylXXHxk%2FvecTUwLZh907c9P5XOSFoaH9eKQJLpPjyv3UNKaVbwmEChu7ypTpp2GSYFYHOrwPW4MXwAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAd7fadgOgDqx90xUX3ycQ3UAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwLfXJreXf8AOu3qIwCARCAO3D8MQy0I2EmsCoSbSQvNY6801gDOtzn5HSq6ieBwWJYLsm1wgxi3H6qnFsyGbGnxCC3o%2B3TGKw65IG7AgAAAAAMAAAQAAAAAAAAAAAAAAAAABIQ%2FyAHtqrTgMkPugdaM%2Fv%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJ1exej%2BaCKy9nG%2BRXG999sjDnlFh4MUgBpssOU2CPwmtjJ4o%2Bd7b%2Bcoutjs1AZQ5wWyzLikfunbKncNXliLIoaHto%3D&product=bitbucket

## For judges

| Criterion | What to look at | Exact code |
|---|---|---|
| **Technical implementation** | Ingestion of decision macros, ADRs, postmortems and Jira threads into an idempotent ledger; BM25 + signals engine; rule-based conflict classifier; two gates sharing one set of code checkers; evidence packs with a SHA-256 you can verify offline | `extractConfluencePage` (`src/ingest/confluence.ts`), `extractJiraIssue` (`src/ingest/jira.ts`), `upsertSource` (`src/ledger/ingest.ts`), `checkWorkItem` (`src/engine/engine.ts`), `judge` (`src/engine/classify.ts`), `runCheckers` (`src/code/checkers.ts`), `buildPack` (`src/evidence/pack.ts`) |
| | Numbers, not adjectives | [Evidence](#evidence): two studies on 2.69M real Jira issues with baselines, seed and held-out evals, tests, timings |
| **Design** | A plain-English verdict first, evidence under it, one primary action; loading, empty and error states; light and dark via `@atlaskit/tokens`; axe-checked; live updates without reloads | `static/panel/src/Panel.tsx`, `static/hq/src/Hq.tsx`, `static/hq/src/Desk.tsx`, `src/shared/copy.ts` |
| **Impact** | A repeat of a sev-1 duplicate-charge incident is caught while the ticket is written, blocked at the Jira transition and at the merge, and signed off on the record | `gateDecision` (`src/signoff/gate.ts`), `runMergeCheck` (`apps/bitbucket/src/check.ts`), `authorize` (`src/signoff/policy.ts`) |
| **Innovation** | Incident *governance*, not search: guardrails with an owner and a severity, sign-off with authority, house rules enforced in code, and the same memory in the IDE through MCP | `overrideAlert` (`src/alerts/service.ts`), `test/house-rules.test.ts`, `src/actions/core.ts`, [docs/MCP.md](docs/MCP.md) |
| **Presentation** | The film, this page, the codelab, and a replay anyone can open | [Film](https://youtu.be/SlZaysmQ4zk), [codelab](docs/CODELAB.md), [replay](https://jemimamanwana.github.io/never-twice/replay/) |

<!-- "See it work" is hidden until docs/img/panel.png, gate.png, merge.png and hq.png exist. Remove this comment wrapper to show it.
## See it work

| | |
|---|---|
| <img src="docs/img/panel.png" width="420" alt="The Never Twice panel on a retry ticket"> | **The catch.** *This would repeat INC-12 (sev-1, 1,312 customers charged twice).* The incident first, then the decision it breaks, each with a receipt. |
| <img src="docs/img/gate.png" width="420" alt="The Jira transition blocked"> | **The gate.** The work item can't move to In Progress until someone with authority signs off, with a reason. |
| <img src="docs/img/merge.png" width="420" alt="Bitbucket merge check blocked"> | **The merge.** A pull request that retries a charge without an idempotency key is blocked, citing INC-12. |
| <img src="docs/img/hq.png" width="420" alt="Never Twice HQ evidence pack"> | **The evidence.** Every catch, sign-off and override, exported as a pack an auditor can verify. |
-->

## The problem

A retry without an idempotency key is the textbook way to charge a customer twice. That's why payment providers build idempotency keys into their APIs[^stripe-blog][^adyen], and why large platforms treat idempotent retries as an engineering rule[^aws]. Regulators now expect financial firms to learn from ICT incidents and keep their services running[^dora]. When they don't, the bill is public: UK regulators fined TSB £48.65m for operational resilience failings in 2022[^tsb].

The lesson usually exists already, in a postmortem. Six months later a new engineer adds a timeout retry, or a partner deadline makes "just this once" look reasonable. Never Twice makes sure the next piece of work hears the lesson.

It speaks payments: duplicate charges, chargeback spikes, reconciliation breaks, retries without an idempotency key, webhook signature failures, settlement delays and PCI scope changes.

> **Demo data is fictional.** Kopano Pay, its people, incidents and amounts are invented. Every seeded Confluence page opens with a notice saying so.

## How it works

```mermaid
flowchart LR
  subgraph Sources
    C["Confluence<br/>ADRs, postmortems,<br/>decision macros"]
    J["Jira<br/>incidents, comment threads"]
  end
  subgraph Forge["Never Twice on Forge (Runs on Atlassian)"]
    I["Ingestion<br/>extractors, content hashes"]
    L[("Ledger<br/>custom entities + BM25 index")]
    E["Engine<br/>BM25 + signals,<br/>conflict classifier"]
    A[7 actions]
  end
  C -->|"page events, rescan"| I
  J -->|"issue events, rescan"| I
  I --> L --> E
  E --> P["Issue panel, badge,<br/>Repeat risk field, comment"]
  E --> G[Workflow gate]
  E --> H["HQ, Incident Desk,<br/>evidence packs"]
  L --> A
  A --> R[Rovo agent]
  A --> M["MCP: any MCP client"]
  L -.->|"export guardrails.json"| B["Never Twice for Bitbucket<br/>merge check"]
  T["Teamwork Graph<br/>(code path, not verified live)"] -.->|"optional"| A
```

Retrieval is deterministic and explainable, inside Forge. No LLM calls.

1. **Ledger.** Decisions come from Confluence decision macros, ADR pages, postmortem "Lessons learned", "we agreed / going forward / do not" prose, and Jira comment threads and resolved incidents. Each record keeps a receipt: the source link, the decider, and the decision date read from the content, never from page `createdAt`. Ingestion is idempotent: a content hash per fragment, so re-running writes nothing.
2. **Retrieval.** BM25 over each precedent's title and statement, normalised per precedent: the text score is the share of that precedent's own BM25 weight the work item covers (0–1), so a short rule isn't outranked by a long page.
3. **Score** = `0.55·text + 0.15·tag overlap + 0.15·scope (same component/project) + 0.10·recency×status + 0.05·link (mentions the ADR or a related issue)`. The alert threshold rises with ledger size, from 0.40 at up to 100 entries to 0.87 at 1,000 (the backtest showed why).
4. **Classifier** (rule-based):
   - **repeat-incident**: a lesson from an incident that the work item closely resembles. Always shown first.
   - **conflict**: the precedent prohibits something ("do not", "never", "removed", …) or restricts it ("SMS only for OTPs"), and the work item proposes it without complying wording near it.
   - **related**: everything else above the threshold. Shown, never blocks.
5. **Every alert explains itself**: a one-sentence verdict, the reasons (*Proposes what ADR-007 rules out: "automatically" + "client" + "timeout" + "retry"*, *Same component: payments-gateway*), and who decided and when (*Thandi Mokoena and Kagiso Dube, 14 Mar 2026*).

One alert per document. An incident is one document too: the decision taken in its Jira thread rides on the INC-12 card as supporting evidence. Superseded decisions and decisions recorded on the same issue never alert.

**Guardrails from incidents.** Every lesson from a postmortem or incident issue carries a guardrail: the incident (INC-12), its severity, the impact line, the payments incident types, the owner and the trigger terms.

### The two gates

- **Jira workflow gate** (`jira:workflowValidator`, Preview). A work item can't move to an In Progress or Done status while it has an open repeat-incident or conflict alert. The error names the incident and says how to clear it. Related alerts never block. If Never Twice itself fails, the transition goes through. *Attach it:* Jira settings → Issues → Workflows → the project's workflow → Edit → the *In Progress* transition → Validators → Add validator → **Never Twice gate** → Update/Publish. Repeat for *Done*. Company-managed projects only.
- **Bitbucket merge check** (a second Forge app in `apps/bitbucket/`, because Forge apps can combine only Jira and Confluence). Its `bitbucket:mergeCheck` runs on push, approval and merge with the **same** checkers as the `check-diff` action. Rules come from `.nevertwice/guardrails.json` on the target branch, exported from HQ, so both apps stay Runs on Atlassian. An approval from a listed approver is the sign-off. Install: [Install Never Twice for Bitbucket][install-bitbucket]; setup: [`apps/bitbucket/INSTALL.md`](apps/bitbucket/INSTALL.md).

| Checker | Flags | Guardrail it cites (demo) |
|---|---|---|
| `retry-without-idempotency` | retry/backoff around a payment call (Node loops, axios-retry, p-retry, urllib3 `Retry`, tenacity, `@Retryable`) with no idempotency key in sight | INC-12, ADR-007 |
| `webhook-unsigned` | a webhook handler that reads the body with no signature check | ADR-009 |
| `pan-in-logs` | a log line with a card-number variable or a Luhn-valid literal, unmasked | ADR-005 |
| `protected-path` | changes under configured globs (default `**/ledger/**`) | needs an approver |

### Sign-off and the evidence pack

- **Sign-off with authority.** Acknowledging or overriding needs a written reason, saved with the person's accountId (from the Forge invocation context only), name, approver role and time. When an admin names approvers, only they can sign off a sev-1 guardrail, and never on their own work or a guardrail they own. Everyone else gets **Request sign-off**, which mentions the approvers in a Jira comment. With no approvers named, the default is permissive (see **Known limits**): the sev-1 card and the settings page say so.
- **Override with new decision** records the new decision, retires the old one (struck through in the Decision Timeline macro) and writes an ADR page in Confluence.
- **Written back into Jira.** A read-only *Repeat risk* field (`none`, `related`, `conflict`, `repeat-incident`), searchable with `project = PAY AND "Repeat risk" = repeat-incident`; one comment per new repeat-incident or conflict alert, in the product's voice; and **The Incident Desk** dashboard gadget (open repeat incidents, what was caught this week, sign-offs still waiting, days since a repeat-incident risk went ahead).
- **Live.** Panels, HQ and the Incident Desk refresh on their own over Forge Realtime. A ping carries no data, only an opaque hash of the issue key, and each screen refetches through its own permission-checked resolver.
- **Evidence pack.** HQ → Evidence exports one guardrail or a date range: the incident, the controls, what it caught, and every exception with who signed off and their role, as JSON and Markdown with a SHA-256 over canonical JSON. `node scripts/verify-pack.mjs pack.json` checks it offline.

### How Atlassian is used

| Module or API | What it does here |
|---|---|
| `trigger` (issue created/updated/commented, page created/updated) | Ingests and checks on every change |
| `scheduledTrigger` + `consumer` | Nightly rescan; manual rescan and the demo company run on a 900 s queue consumer |
| Custom entities (`@forge/kvs`) | The ledger and alerts, with indexes by source, document and supersession |
| `jira:issuePanel` + `jira:issueContext` | The panel, and a badge with the number of open alerts |
| `jira:workflowValidator` | The Jira gate |
| `jira:customField` | *Repeat risk*, searchable in JQL |
| `jira:dashboardGadget` | The Incident Desk |
| `jira:globalPage` | Never Twice HQ: guardrails, activity, evidence |
| `jira:adminPage` | Settings: thresholds, scope, approvers, protected paths, the demo company |
| `macro` | Decision Timeline in Confluence |
| `action` ×7 + `rovo:agent` | The *Never Twice* agent |
| `rovo:mcp` | The same 7 actions as MCP tools for any MCP client; verified with the official MCP SDK |
| Forge Realtime | Live updates |
| Teamwork Graph API | Code path present, not verified live; answers come from the ledger |
| `bitbucket:mergeCheck` (second app) | The merge gate |

### The agent and MCP

| Action | Verb | What it does |
|---|---|---|
| `search-decisions` | GET | Ranked guardrails on a topic, with who decided, when, and the source |
| `check-precedent` | GET | The panel's verdicts for an issue, or for a plan described in chat |
| `check-diff` | GET | The merge-gate checkers on a pasted diff, citing the incident each finding would repeat |
| `record-decision` | CREATE | Records a decision; `supersedes: ADR-007` retires the old one. The agent confirms with the person first |
| `explain-why` | GET | The decision chain on a topic, oldest first, superseded entries included |
| `who-knows` | GET | People ranked from the ledger (deciders, then assignees and commenters) |
| `prepare-evidence` | GET | Audit evidence for a guardrail, issue or date range: "who signed off on this exception?" |

Answers only include sources the person asking can open, and the agent says "no recorded decision" instead of guessing. **From any MCP client:** connect to `https://mcp.atlassian.com/forge/49ec543c-db12-4350-9342-3e4c98f3365a` once a site admin has turned the tools on: [docs/MCP.md](docs/MCP.md). Verified on 21 Dec 2026 with the official MCP SDK against the development install (7 tools listed, `search-decisions` answered in 1.7–3.5 s); Claude Code's built-in client and `mcp-remote` 0.19.0 failed on our machine with a protocol header mismatch.

### House rules

Short, firm product principles. Each one is enforced in code and tested in `test/house-rules.test.ts`; the wording lives in `src/shared/copy.ts`.

<!-- house-rules:start -->
1. Nobody can override a sev-1 guardrail they caused or own.
2. The agent can’t sign off. It can only ask someone who can.
3. Every override needs a reason, and it stays in the evidence trail for good.
4. A guardrail is retired only by a newer decision. It is never deleted.
5. Out-of-scope projects are never read.
6. Never Twice never blocks work because of its own failure.
<!-- house-rules:end -->

Every word the product says comes from `src/shared/copy.ts`: the panel, the gate, comments, the merge check, the gadget and the agent prompt. <!-- voice:start -->Calm, dry, specific. A payments risk officer who has read the postmortem: names the incident id and the money, says what to do next, never scolds and never guesses.<!-- voice:end -->

## Evidence

### Studies 1 and 2: replaying real Jira history

The seed and held-out evals are small and written by us, so we also replayed real history: the [Public Jira Dataset](https://doi.org/10.5281/zenodo.5882881) (Montgomery et al., MSR 2022, CC BY 4.0), through the real engine with no lookahead. Method, baselines, charts and limits: [docs/EVIDENCE.md](docs/EVIDENCE.md). Regenerate with `npm run evidence`.

<!-- evidence:start -->
- **Repeats are real.** Of 488,260 fixed bugs across 16 public Jira instances (2,686,282 issues), 6.2% came back as a duplicate, regression, caused bug or reopen (95% CI 5.3–7.1%; 9.3% counting "relates to" links). The median one came back in 11 days, and 93.7% of linked repeats never mention the original bug.
- **Would Never Twice have caught them?** Every fixed bug became a guardrail the moment it was fixed, and each repeat was checked against only the bugs fixed before it was filed. On 20 held-out projects (3,117 repeats), at a threshold of 0.87 tuned on the other 20, the original bug was in the top 5 alerts for 7.1% of repeats (95% CI 5.6–9.0%), with alerts on 4.2% of unlinked issues.
- **Baselines.** With false alerts held to 30% for both, Never Twice finds 19.6% of repeats against 10.8% for keyword overlap, 8.8 points ahead (95% CI 7.8–9.8). Random picks get 0.3%.
- **What we learned.** Most repeats are not caught: a one-line bug summary is thin material for a guardrail, and real postmortems say much more. And one threshold doesn't fit every ledger: a flat 0.40, tuned on the small demo ledger, alerted on 94.6% of unlinked issues once the ledger held thousands of entries. The threshold now rises with ledger size, from 0.40 up to 100 entries to 0.87 at 1,000; as shipped, the engine finds 8.3% of repeats with alerts on 8.9% of unlinked issues.
<!-- evidence:end -->

![Recall against false alerts](docs/evidence/tradeoff.svg)

`scripts/check-readme-numbers.mjs` fails CI if a number between evidence markers isn't in [`docs/evidence.json`](docs/evidence.json), and `test/backtest.test.ts` re-scores a frozen sample of 300 cases on every run.

### Seed eval

`npm run eval` runs the engine on the Kopano Pay seed ledger (36 precedents from 13 pages and 40 issues) against 23 work items:

| Set | Result |
|---|---|
| Demo issues (retry on timeout, unsigned webhooks, dashboard colours) | all 3 behave as scripted: conflict ADR-007 + repeat INC-12; conflict ADR-009; no alert |
| Should alert | **10 / 10 caught**, each with the expected decision and alert type |
| Should NOT alert (including items that share vocabulary, e.g. "primary button", "checkout typo") | **0 / 10 false positives** |
| All alerts raised across the 23 items | 17, **0 spurious** |

How we got there, honestly: the first run caught 8/10. The two misses led to three general fixes, not per-case tuning. The eval set was written by the team that tuned the engine, so treat it as a regression suite; the numbers are asserted in `test/engine.test.ts`.

### Held-out eval

Every engine change has to earn its place on a sealed set it has never seen. We record the hash first, run each engine once, and ship only if the new engine wins. We changed nothing after a run, so every score below stands as measured.

**Retired (v1).** The first held-out set, 10 work items in [`eval/heldout/`](eval/heldout/), caught 3 of 5 risky items with 3 false positives in 5 safe ones (20 Dec 2026). We then changed the engine for the general causes behind those failures, so the set can no longer give a fair score. It is now a regression test ([`test/heldout-v1.test.ts`](test/heldout-v1.test.ts)). Held-out v2 and v3 below are the headline results.

**Held-out v2.** 20 work items (10 risky, 10 safe) in [`eval/heldout-v2.json`](eval/heldout-v2.json), SHA-256 `3a6aa18f01d5b7c1573614cf7a9edee73180d9cd0a3abbdc7ff31e71bcaf3906`.

- **Provenance.** Generated by an AI model in a separate chat with no access to the engine or its code (like v3), and supplied as a finished file on 20 Dec 2026, after every engine v2 change was committed. Nobody working on the engine read the cases before both engines were scored. It is not human-written, so it may share blind spots with how a model phrases work items. The hash was recorded before the first run and checked again after the last.
- **Method.** Each engine was run once on the file, with no change to labels, thresholds or code between the runs: the old engine as shipped (`never-twice` at `78fe711`) and engine v2 (`530995c`). Both used the same scorer (`scripts/eval-heldout.ts`). A risky case counts as caught only when the expected guardrail is raised as a warning (`repeat-incident` or `conflict`). A safe case is a false positive if it gets any card. It is a **false block** if it gets a warning, because only warnings stop a workflow transition or a merge; `related` cards are information only.

| Held-out v2 (run once per engine) | Old engine | Engine v2 (shipped) |
|---|---|---|
| Risky caught (true positives) | 7 / 10 | **9 / 10** |
| Risky missed (false negatives) | 3 (2 warned on the wrong guardrail or type, 1 silent) | **1** (silent) |
| Safe items with any card (false positives) | 9 / 10 | 9 / 10 |
| …of which would block (false blocks) | 7 / 10 | **4 / 10** |
| Precision, any card | 43.8% | **50.0%** |
| Recall | 70% | **90%** |
| F1 | 0.54 | **0.64** |
| Precision, warnings only | 50.0% | **69.2%** |

**Engine v2 is better on every measure and worse on none, so it ships.** Sample size: with 10 cases a class, one case is 10 points, so a difference of 2 or 3 cases shows a direction, not a significant result. Cards on safe items are the main thing to improve. Most are information cards that never block; the ones that would block are listed under **Known limits**. Nothing was changed in response to these cases.

**Held-out v3.** One more engine round (v3) targeted the false-block classes v2 showed: adding a required safeguard read as a repeat, and logging, counting or provider-side handling of an action read as doing it. Because v3 was built after reading v2's failures, v2 is retired to a regression test (pinned on the unshipped `engine-v3` branch, not in `main`), and v3 had to beat v2 on a new set to ship. That set is 20 work items (10 risky, 10 safe) in [`eval/heldout-v3.json`](eval/heldout-v3.json), SHA-256 `864a71a531513418a3f11fcc19960bf5886824cb6c34ec47de2741fc46ea37cd`.

- **Provenance.** Generated by an AI model in a separate chat with no access to the engine or its code, and supplied as a finished file on 20 Dec 2026, after both engines were frozen. It was not opened before scoring. It is not human-written: it may share blind spots with how a model phrases work items, and nobody reviewed the labels before the run. They are kept exactly as supplied.
- **Method.** Same scorer and definitions as v2, run once per engine: engine v2 (`never-twice` at `3e6ee30`, engine code unchanged since `f36ab54`) and engine v3 (`engine-v3` at `c3f4c9e`, engine code unchanged since `e2923a9`). The hash was checked before and after. Per-case outcomes for both engines (guardrail refs only) are in [`eval/heldout-v3.results.json`](eval/heldout-v3.results.json).

| Held-out v3 (run once per engine) | Engine v2 | Engine v3 |
|---|---|---|
| Risky caught (true positives) | 7 / 10 | 7 / 10 |
| Risky missed (false negatives) | 3 (all silent) | 3 (all silent) |
| Safe items with any card (false positives) | 8 / 10 | 8 / 10 |
| …of which would block (false blocks) | 7 / 10 | 7 / 10 |
| Precision, any card | 46.7% | 46.7% |
| Recall | 70% | 70% |
| F1 | 0.56 | 0.56 |
| Precision, warnings only | 50.0% | 50.0% |

The engines differ on one case of 20: on a safe item that adds idempotency test coverage, v3 turns v2's INC-12 repeat warning into an information card, but the ADR-007 conflict remains, so it blocks under both. **v3 tied v2, so v2 stays shipped.** The bar was set before the run: a new engine ships only if it wins. v3 is kept on its branch. Sample size: with 10 cases a class, one case is 10 points. The rise from 4 to 7 false blocks against v2's set comes from this set being harder for both engines, and almost all of those false blocks come from the cause named under **Known limits**. Nothing was changed after this run.

### Tests, coverage and accessibility

| What | Result | Run it |
|---|---|---|
| Unit and integration tests (extractors, ledger, engine, alerts, actions, house rules, security, write-back, frozen backtest) | 458 passing | `npm test` |
| Coverage, platform-free core | 98.8% of lines (CI fails below 95%) | `npm run test:coverage` |
| Panel accessibility (axe-core, every state) | 0 violations | `npm run test:ui` |
| Replay accessibility (Playwright + axe, WCAG 2.1 A/AA, every screen) | 0 violations | `npm --prefix static/hq run test:replay` |
| Static analysis | CodeQL on every push | `.github/workflows/codeql.yml` |
| Licence gating | none in `src/` or `manifest.yml` (a test fails if it appears) | `test/licence.test.ts` |

### Live timings

Measured from the app's own logs (`npm run timings` on the development site; `forge logs -e production` for the production rows).

| Step | Median (n, range) | How it's measured |
|---|---|---|
| Issue created → alert stored | **6.0 s** (n=2, 4.5–6.0 s) | Jira `created` → Never Twice's log line, 7 Dec 2026 |
| Re-check on an edit (trigger → alerts stored) | 0.8–1.9 s (n=5) | handler duration in the logs, 19 Dec 2026 |
| Rovo action `prepare-evidence` (Never Twice's handler time, not the full Rovo answer) | 1.6–2.3 s (n=2) | handler duration in the development logs, 21 Dec 2026 |
| Re-check on an edit, production install on a fresh site | 1.4 s (n=1), alerts INC-12 + ADR-007 | handler duration in the production logs, 21 Dec 2026 |
| MCP `tools/call search-decisions` (official MCP SDK, development install) | **2.5 s** (n=4, 1.7–3.5 s) | `scripts/dev/mcp-probe.mjs`, 21 Dec 2026. Claude Code's own client hit a protocol header mismatch, see [docs/MCP.md](docs/MCP.md) |

### Claims → code → test

| Claim | Code | Test |
|---|---|---|
| Decisions come from decision macros, ADR pages, postmortems, prose and Jira threads | `src/ingest/confluence.ts`, `src/ingest/jira.ts`, `src/ingest/patterns.ts` | `test/confluence.test.ts`, `test/jira.test.ts`, `test/adf-patterns.test.ts` |
| Decision dates come from the content, never page `createdAt` | `resolveDocDates` in `src/ledger/ingest.ts` | "uses the ADR title … and the content date, not page createdAt" |
| Ingestion is idempotent | `src/ingest/candidate.ts`, `src/ledger/ingest.ts` | "creates once, then a full re-run writes nothing" |
| Conflicts are classified against what a decision rules out | `judge` in `src/engine/classify.ts` | "conflict classifier" suite |
| Override records a new decision and retires the old one | `overrideAlert` in `src/alerts/service.ts` | "override with new decision" suite |
| 10/10 caught, 0/10 false positives on the seed set | `scripts/eval.ts` | "catches 10/10 should-alert items with 0 false positives …" |
| No answer includes a source the caller can't open | `src/forge/asUser.ts`, `rank` in `src/actions/core.ts` | "never returns what the caller cannot see"; "fails closed …" |
| The caller comes from the Forge context, never the payload | `src/actions/forge.ts`, `issueKeyOf` in `src/index.ts` | `test/resolvers.security.test.ts` |
| The gate blocks only on open repeat-incident or conflict alerts, and fails open | `gateDecision` in `src/signoff/gate.ts` | "Jira workflow gate" suite |
| Only approvers sign off sev-1 guardrails, never on their own work | `authorize` in `src/signoff/policy.ts` | `test/signoff.test.ts`, `test/house-rules.test.ts` |
| Code checkers flag retries without idempotency keys, unsigned webhooks, card numbers in logs, protected paths | `runCheckers` in `src/code/checkers.ts` | `test/code.test.ts` (recorded real diffs) |
| The merge check reads rules from the target branch and passes on a listed approver's approval | `runMergeCheck` in `apps/bitbucket/src/check.ts` | `test/bitbucket.test.ts` |
| Repeat risk is the strongest live alert; our own comment is never read back as a decision | `repeatRisk` (`src/writeback/risk.ts`), `guardrailCommentBody` (`src/writeback/comment.ts`) | `test/writeback.test.ts` |
| Evidence packs verify offline | `buildPack` in `src/evidence/pack.ts`, `scripts/verify-pack.mjs` | `test/evidence.test.ts` |

## What is real

> **Live on Atlassian:** the Forge app (ingestion, ledger, engine, panel, badge, gate, Repeat risk field, comments, HQ, Incident Desk, settings, Decision Timeline, 7 actions, Rovo agent, MCP server) running on a development site, and the Bitbucket app on a real workspace with a demo repository.
> **Production install on a fresh site:** `nevertwice-testing`, installed from the production link with the demo company loaded (20 Dec 2026). Smoke test on 21 Dec 2026: a re-check raised INC-12 + ADR-007 in 1.4 s.
> **Bitbucket, verified:** on 21 Dec 2026, Bitbucket's mergeability API reported the Never Twice check failed (blocking) on the retry-without-key pull request and passed on the one-key retry in `kopano-checkout`.
> **Demo data:** Kopano Pay, its people, incidents, amounts, pages, work items and the `kopano-checkout` repository are fictional, written by us.
> **Real data:** the Public Jira Dataset in the studies (16 public Jira instances), used read-only and offline.

**Known limits, and how the product contains them**

We measure these rather than hide them. A warning never changes or deletes work, every block clears in one click with a written reason that goes into the audit trail, and the workflow gate fails open on our own errors. But a missed repeat can still ship, which is why recall is published next to the baselines. The engine leans cautious on purpose: in payments, a needless warning costs a minute, and a missed repeat costs a duplicate-charge incident.

*Matching accuracy*

- **Recall on real history is modest.** Study 2 measures it on public Jira data and publishes it next to the baselines it beats.
- **False blocks share one cause: observing an action reads as doing it.** On the independent sets, most safe items that were blocked name a guarded action while *testing, monitoring, logging, refactoring or removing* it. Examples: "surface retry count in payment logs", "remove implicit payment retry from the mobile layer". The engine reads the action itself and not yet the intent around it. That is the top item on the roadmap: an intent layer that tells *doing* apart from *watching, testing or undoing* (see **What's next**).
- **Misses use other words.** The engine has no payments vocabulary for actions yet, so "reprocess declined payments on resume" or "a second payment attempt" isn't read as a retry. We left this out before the deadline because it would add false alarms, and the backtest (general software bugs) can't measure it.
- **Engine v3** was a general rule set for these false blocks. It tied engine v2 on a sealed set, so it stays unshipped (see Held-out v3). The engine is frozen for submission.

<details>
<summary>Every held-out miss and false positive, case by case</summary>

- **Held-out v1** (engine as frozen then: 3 of 5 caught, 3 false alarms in 5). Kept as the original record. Engine v2 was changed after reading these cases, so the set is now a regression test.
  - Missed: *"Android: create a second payment attempt when checkout hangs"* alerted on INC-19 (push notifications) instead of the duplicate-charge guardrail it repeats. *"Speed up incoming payment callbacks"* got only a "related" link to ADR-009, not a warning.
  - False alarms: *"Improve dashboard readability on smaller screens"* was flagged against ADR-007 and INC-12. *"Stop duplicate push messages after worker restarts"* fixes INC-19 but was flagged as repeating it. *"Tidy the layout of SMS receipts"* was flagged against PAY-26 (and ADR-012) on vocabulary alone. Engine v2 fixed the general causes behind these.
- **Held-out v2** (engine v2: 9 of 10 caught; 4 of 10 safe items blocked, 5 more given an information card).
  - Blocked: *"Add idempotency key to charge request"* (as repeating INC-12 and conflicting with ADR-007, although it is the fix INC-12 asked for). *"Surface retry count in payment logs"* and *"Backoff for provider-side retries"* (against INC-12 and ADR-007). *"Log webhook signature failures"* (against PAY-7 and INC-12).
  - Missed: *"Retry queue for failed payouts"*. Payouts aren't linked to the charge-retry guardrails.
- **Held-out v3** (engines v2 and v3 alike: 7 of 10 caught; 7 of 10 safe items blocked).
  - Blocked: idempotency regression tests, timeout observability metrics, a shared webhook-verification middleware, duplicate-charge detection alerts, SMS template validation, removing an implicit mobile retry, and delivery-rate monitoring.
  - Missed: reprocessing declined payments on app resume, allowing duplicate capture requests, and posting ledger entries before payment confirmation.

</details>

*Governance defaults*

- **Sev-1 sign-off is open until an admin names approvers.** A fresh install has none, so nobody (a judge, a trial site) is locked out of their own work items. Until approvers are set, anyone who can edit a work item can acknowledge or override a sev-1 guardrail with a written reason, or dismiss it. Separation of duties still holds: nobody can sign off a guardrail they own, or work they reported or are assigned. Every sign-off is saved with the person's account, reason and time. The sev-1 card and the settings page both say when approvers are missing. **Before operational use, name your approvers in Never Twice settings** (e.g. Head of Payments, Risk & Compliance). From then on, only they can sign off sev-1 guardrails.

*Platform*

- The workflow gate and Rovo MCP are Forge **Preview** features. The gate runs in company-managed projects only.
- Teamwork Graph enrichment needs persisted queries registered per app. When they aren't registered, or TWG errors, answers come from the ledger alone.
- Rovo needs a Jira or Confluence plan that includes it. MCP tools need a site admin to turn them on.
- The Incident Desk is a classic-dashboard gadget; Atlassian plans to retire that module by May 2027.
- Live updates don't cover Bitbucket merge blocks (a separate app).
- The ledger lives in Forge storage per installation; there is no cross-site memory.

## What's next

- **Engine v4: a hybrid engine that reads intent.** Semantic retrieval and an intent classifier added in front of today's deterministic engine, to tell doing an action apart from monitoring, testing or undoing it. A model can only lift a block or ask for human review; it never blocks work by itself. v4 ships only if it cuts false blocks by at least half on a new sealed set, with no loss of real detection. It's a proposal, not yet built: [`docs/ROADMAP-v4.md`](docs/ROADMAP-v4.md).

## Run it

```sh
# The browser replay: no Atlassian account needed
npm --prefix static/hq ci && npm --prefix static/hq run build:replay   # → static/hq/replay-dist, open index.html

# Tests and evals
npm ci
npm test                 # unit and integration tests
npm run test:coverage    # + coverage
npm run test:ui          # axe on the panel
npm run eval             # seed eval table
npm run eval:heldout     # held-out set
npm run evidence         # Studies 1 and 2 (needs the dataset export in data/pjd/)

# Forge (your own developer space)
npm run build:ui
forge deploy -e development && forge install -e development   # Jira, with Confluence on the same site
npm run seed             # optional: the demo data via REST instead of "Load the demo company"
```

Bitbucket: [`apps/bitbucket/INSTALL.md`](apps/bitbucket/INSTALL.md). MCP: [docs/MCP.md](docs/MCP.md). Security review: [docs/SECURITY.md](docs/SECURITY.md).

### Layout

```
src/ingest/      extractors (Confluence ADF, Jira threads, patterns, guardrails) and scope
src/ledger/      idempotent ledger, supersession, BM25 index maintenance
src/engine/      scoring, conflict classifier, verdicts, settings
src/alerts/      alert reconcile, acknowledge, override
src/signoff/     the gate, sign-off authority, sign-off comments
src/code/        payment-code checkers shared by check-diff and the merge check
src/evidence/    evidence packs
src/writeback/   Repeat risk value and the guardrail comment
src/hq/          HQ and Incident Desk data
src/actions/     the 7 Rovo actions / MCP tools
src/forge/       the thin Forge layer: storage, product APIs, Realtime, TWG
src/shared/      types, payments vocabulary, copy.ts (the voice)
static/          Custom UI: panel, HQ + settings + Incident Desk, timeline macro, replay
apps/bitbucket/  Never Twice for Bitbucket (second Forge app)
scripts/         seed, evals, evidence study, timings, verify-pack, demo reset
test/            Jest suites, fixtures, frozen backtest sample
```

## Licence

[MIT](LICENSE)

[^stripe-blog]: Brandur Leach, *Designing robust and predictable APIs with idempotency*, Stripe blog. The example is a charge endpoint, where a repeated call could charge a customer twice. https://stripe.com/blog/idempotency (see also Stripe's API reference, *Idempotent requests*: https://docs.stripe.com/api/idempotent_requests)
[^adyen]: Adyen documentation, *API idempotency*: retry a request many times while the action happens once. https://docs.adyen.com/development-resources/api-idempotency
[^aws]: Malcolm Featonby, *Making retries safe with idempotent APIs*, Amazon Builders' Library. https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/
[^dora]: Regulation (EU) 2022/2554 on digital operational resilience for the financial sector (DORA), applying from 17 January 2025. https://eur-lex.europa.eu/eli/reg/2022/2554/oj/eng
[^tsb]: Financial Conduct Authority, *TSB fined £48.65m for operational resilience failings*, 20 December 2022 (with the Prudential Regulation Authority). https://www.fca.org.uk/news/press-releases/tsb-fined-48m-operational-resilience-failings
