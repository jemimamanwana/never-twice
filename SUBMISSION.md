# Codegeist 2026 submission: Never Twice

Everything Devpost asks for, in one place, matching the README. Still to fill: `AUTHOR_HOOK_PLACEHOLDER`.

## Checklist (CLAUDE.md §9)

- [x] **Installation links** for judges (production; tested on a fresh site, nevertwice-testing, 20 Dec 2026):
  - Jira + Confluence: [Install Never Twice for Jira + Confluence](https://developer.atlassian.com/console/install/49ec543c-db12-4350-9342-3e4c98f3365a?signature=AYABeGPIXJUgzZJV530PrpAdmnAAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBkQzHxVPulGxjbUVUyttnKgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDA7mRZNqriBDOoyGvwIBEIA7henfLazPd0eBHzxAQdm%2B38NCDmrIkYXhzus2HF8YNQybQblgySuPgTKc56kEjRYT0NNF9tpHmsFlWfoAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgF0OTBU52Lk3EKw2O2HhsBAAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMv4jD%2FHdKGTBFyUaSAgEQgDs3tb%2FyaLntzP8Zv74mOcv9zzv7XcmhapG26Hg5PolW1O6SgVmOtWk21MScffAsdKGBm8V8T6UCcQyJ3QAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAXnq95lz1ATV59iGC%2B1A8woAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAyzD8r%2FPOFCBRAMOE4CARCAOy8u7632m4%2FPUcdHO%2BEDEmk3cnh9WMQ%2BXXsUO0MzOZhxlKiQ34UHfl9DIjUT1TrklOJw8TqGhXF0WYX9AgAAAAAMAAAQAAAAAAAAAAAAAAAAAApZlBVZtmNz1C07vXbEF4X%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKx7me3L3Bn1HEwOTSUY0oiP%2BGMz8LIK2y798BhjYaBujZRpwz4Pmj3dPd6rB6m3wV8HzdcvvfC4l4WajwPSDbl2kM%3D&product=jira&product=confluence)
  - Bitbucket (optional, merge check): [Install Never Twice for Bitbucket](https://developer.atlassian.com/console/install/45c77f88-e8b9-460f-a1a8-1619da820d99?signature=AYABeOrwuoSLTn2rod3rezExko0AAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBRTwR3Rr3bPA2pxbLoEpAPgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDP8BCVE0z5aveu5WrQIBEIA7c41q8hacwYJ1dsV2dzcHMIB%2B99Hi%2FmaqxTWh5RRB3IvSo2c8QKBteROU5QeU3BPCRQ8ia4q778cY8V4AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHepeZmnAfevDWlnMeRasz%2BAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMg6dmYskqYRjSxAa%2BAgEQgDtk%2BylXXHxk%2FvecTUwLZh907c9P5XOSFoaH9eKQJLpPjyv3UNKaVbwmEChu7ypTpp2GSYFYHOrwPW4MXwAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAd7fadgOgDqx90xUX3ycQ3UAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwLfXJreXf8AOu3qIwCARCAO3D8MQy0I2EmsCoSbSQvNY6801gDOtzn5HSq6ieBwWJYLsm1wgxi3H6qnFsyGbGnxCC3o%2B3TGKw65IG7AgAAAAAMAAAQAAAAAAAAAAAAAAAAABIQ%2FyAHtqrTgMkPugdaM%2Fv%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJ1exej%2BaCKy9nG%2BRXG999sjDnlFh4MUgBpssOU2CPwmtjJ4o%2Bd7b%2Bcoutjs1AZQ5wWyzLikfunbKncNXliLIoaHto%3D&product=bitbucket)
- [ ] **Test-site instructions**: the "Try it in 3 minutes" box below (also at the top of the README)
- [ ] **Seed path**: "Load the demo company" in Never Twice settings (no script needed); `npm run seed` as the alternative
- [x] **Public YouTube video**: https://youtu.be/SlZaysmQ4zk (script: [docs/VIDEO.md](docs/VIDEO.md))
- [ ] Film length under 3 minutes: check once YouTube finishes processing (on 22 Dec it still reported no length or thumbnail)
- [x] **Public repo** (the clean copy, after the history rewrite): https://github.com/jemimamanwana/never-twice
- [ ] **Category**: Apps for Specialized Industries (payments)
- [ ] **Bonuses**: Best Agents and Best app with Atlassian MCP, each explained below with module names and screenshots. Marketplace: ready, submitted after judging (see below)
- [x] **Marketplace-ready**: listing text, privacy, terms and support prepared ([docs/MARKETPLACE.md](docs/MARKETPLACE.md)); submitted after judging so judges keep the free install links
- [ ] **Never gated on the licence**: no `appIsLicensed`, no `context.license` (enforced by `test/licence.test.ts`)
- [ ] **README**: problem, architecture, design choices, eval numbers, setup, MCP guide, limits, licence
- [ ] **Final run from a clean install on a second site**: install link → Load the demo company → the 3-minute path works end to end
- [x] Landing page: https://jemimamanwana.github.io/never-twice/ ; replay: https://jemimamanwana.github.io/never-twice/replay/
- [x] Held-out eval results in the README (sets v2 and v3 are the headline; v1 retired)
- [ ] Screenshots saved to `docs/img/` (panel.png, gate.png, merge.png, hq.png); `mcp.png` is in
- [ ] Production deploy has **no** `NT_DEMO_RESET` variable (the demo reset is development only)

## Devpost form

**Project name:** Never Twice

**Tagline (≤ 60 chars):** Every payments incident should only happen once.

**Category:** Apps for Specialized Industries

### Inspiration

AUTHOR_HOOK_PLACEHOLDER

Payments teams pay for forgetting in money. A postmortem says "never retry a charge without an idempotency key". Six months later a new engineer adds a timeout retry, and customers are charged twice again. The lesson was written down. It just wasn't in the room when the work was planned.

We wanted to know how common that is, so we replayed 2.69 million issues of public Jira history: 6.2% of fixed bugs came back as a duplicate, regression, caused bug or reopen, the median one in 11 days, and 93.7% of the linked repeats never mention the original.

### What it does

Never Twice reads the postmortems, ADRs and decision threads a payments team already has in Confluence and Jira, and turns each lesson into a guardrail with an owner and a severity. Then it watches the work:

- **Jira:** when a work item would repeat a past incident or break a decision, the Never Twice panel says so, with the evidence, who decided and when. It leaves a comment in its own calm voice, sets a searchable *Repeat risk* field, and a workflow gate stops the item moving to In Progress until someone with authority signs off, with a reason.
- **Bitbucket:** a merge check runs the same code checkers on pull requests: a retry around a payment call without an idempotency key is blocked, citing INC-12.
- **Rovo and the IDE:** seven actions power a Rovo agent and an MCP server, so any MCP client (verified with the official SDK) can ask "has this been tried before?" before writing the code.
- **For the auditor:** HQ shows what each guardrail caught, every sign-off and override, and exports an evidence pack with a SHA-256 anyone can verify offline.

### How we built it

Forge, Runs on Atlassian, no external egress. Ingestion parses Confluence ADF decision nodes, ADR and postmortem templates, and Jira comment threads into an idempotent ledger on Forge custom entities. The engine is deterministic and explainable: BM25 plus structured signals (tags, scope, recency, links) and a rule-based classifier that knows what a decision rules out. Rovo does the conversation over what the engine retrieves, so no paid LLM calls are needed. The Bitbucket merge check is a second Forge app sharing the same checker code; rules travel as a guardrails file exported from HQ. A Teamwork Graph code path exists but isn't verified live; answers come from the ledger. Forge Realtime keeps open screens live.

### Challenges we ran into

- One threshold doesn't fit every ledger. Tuned on the demo, it alerted on almost everything once the backtest ledger held thousands of entries; the threshold now rises with ledger size.
- Several pieces we needed are Preview (workflow validators, Rovo MCP). We built them to fail open, so a Preview hiccup never blocks work. Claude Code's built-in MCP client and `mcp-remote` 0.19.0 failed against the endpoint with a protocol header mismatch, so we verified MCP with the official SDK.
- Real postmortems are messy. Dates had to come from the content, not page timestamps, and an incident's thread decision had to ride on the incident's card instead of raising a second alert.

### Accomplishments that we're proud of

- Honest numbers: two studies on real Jira history with baselines and confidence intervals, a seed eval (10/10 caught, 0/10 false positives), and sealed held-out sets run once per engine (engine v2: 9/10 risky items caught on set v2, 7/10 on the harder set v3), with every miss and false block published.
- House rules enforced in code and tested: nobody overrides a sev-1 guardrail they caused or own; the agent can't sign off; every override needs a reason and stays in the trail; out-of-scope projects are never read.
- 458 tests, 98.8% line coverage on the core, axe with 0 violations on every screen.

### What we learned

Most repeats aren't caught by text alone: a one-line bug summary is thin, and a real postmortem says much more. Publishing the modest number next to the baselines taught us more than a cherry-picked demo would.

### What's next

<!-- Draft: replace with your own plans. -->
Guardrails from incident tools (Opsgenie, Statuspage), per-team approver chains, and a Compass scorecard for "services with open repeat risks".

### Built with

forge, typescript, react, atlaskit, jira, confluence, bitbucket, rovo, mcp, forge-realtime, jest, playwright, axe-core

### Try it

- Film: https://youtu.be/SlZaysmQ4zk
- Install (Jira + Confluence): [Install Never Twice for Jira + Confluence](https://developer.atlassian.com/console/install/49ec543c-db12-4350-9342-3e4c98f3365a?signature=AYABeGPIXJUgzZJV530PrpAdmnAAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBkQzHxVPulGxjbUVUyttnKgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDA7mRZNqriBDOoyGvwIBEIA7henfLazPd0eBHzxAQdm%2B38NCDmrIkYXhzus2HF8YNQybQblgySuPgTKc56kEjRYT0NNF9tpHmsFlWfoAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgF0OTBU52Lk3EKw2O2HhsBAAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMv4jD%2FHdKGTBFyUaSAgEQgDs3tb%2FyaLntzP8Zv74mOcv9zzv7XcmhapG26Hg5PolW1O6SgVmOtWk21MScffAsdKGBm8V8T6UCcQyJ3QAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAXnq95lz1ATV59iGC%2B1A8woAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAyzD8r%2FPOFCBRAMOE4CARCAOy8u7632m4%2FPUcdHO%2BEDEmk3cnh9WMQ%2BXXsUO0MzOZhxlKiQ34UHfl9DIjUT1TrklOJw8TqGhXF0WYX9AgAAAAAMAAAQAAAAAAAAAAAAAAAAAApZlBVZtmNz1C07vXbEF4X%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKx7me3L3Bn1HEwOTSUY0oiP%2BGMz8LIK2y798BhjYaBujZRpwz4Pmj3dPd6rB6m3wV8HzdcvvfC4l4WajwPSDbl2kM%3D&product=jira&product=confluence)
- Install (Bitbucket, optional): [Install Never Twice for Bitbucket](https://developer.atlassian.com/console/install/45c77f88-e8b9-460f-a1a8-1619da820d99?signature=AYABeOrwuoSLTn2rod3rezExko0AAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBRTwR3Rr3bPA2pxbLoEpAPgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDP8BCVE0z5aveu5WrQIBEIA7c41q8hacwYJ1dsV2dzcHMIB%2B99Hi%2FmaqxTWh5RRB3IvSo2c8QKBteROU5QeU3BPCRQ8ia4q778cY8V4AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHepeZmnAfevDWlnMeRasz%2BAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMg6dmYskqYRjSxAa%2BAgEQgDtk%2BylXXHxk%2FvecTUwLZh907c9P5XOSFoaH9eKQJLpPjyv3UNKaVbwmEChu7ypTpp2GSYFYHOrwPW4MXwAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAd7fadgOgDqx90xUX3ycQ3UAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwLfXJreXf8AOu3qIwCARCAO3D8MQy0I2EmsCoSbSQvNY6801gDOtzn5HSq6ieBwWJYLsm1wgxi3H6qnFsyGbGnxCC3o%2B3TGKw65IG7AgAAAAAMAAAQAAAAAAAAAAAAAAAAABIQ%2FyAHtqrTgMkPugdaM%2Fv%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJ1exej%2BaCKy9nG%2BRXG999sjDnlFh4MUgBpssOU2CPwmtjJ4o%2Bd7b%2Bcoutjs1AZQ5wWyzLikfunbKncNXliLIoaHto%3D&product=bitbucket)
- Landing page: https://jemimamanwana.github.io/never-twice/
- Replay (no install): https://jemimamanwana.github.io/never-twice/replay/
- Code: https://github.com/jemimamanwana/never-twice
- Codelab (10 minutes): https://github.com/jemimamanwana/never-twice/blob/main/docs/CODELAB.md

**Try it in 3 minutes:** install → Jira settings → Apps → Never Twice settings → *Load the demo company* (an empty project and a Confluence space) → create *Add automatic retry for failed card payments on timeout* in that project → open the Never Twice panel → move it to In Progress (blocked once the gate is attached) → sign off → ask the agent "Who signed off on this exception?" → HQ → Evidence → export.

## Bonus prizes: how each is met

Claimed: **Best Agents** and **Best app with Atlassian MCP**. Teamwork Graph is not claimed (code path present, not verified live). Marketplace: ready, submitted after judging.

Screenshots go in `docs/img/` and are attached on Devpost.

| Bonus | Modules | How it's met | Screenshot |
|---|---|---|---|
| **Best Agents** | `rovo:agent` `precedent-agent` ("Never Twice"); `action` ×7: `search-decisions`, `check-precedent`, `check-diff`, `record-decision` (CREATE), `explain-why`, `who-knows`, `prepare-evidence` | Reusable actions with typed inputs, shared by the agent and MCP. The prompt only phrases what tools return, always cites INC/ADR ids, says "no recorded decision" instead of guessing, and can't sign off (house rule 2) | `docs/img/rovo.png`: "Who signed off on this exception?" |
| **Best app with Atlassian MCP** | `rovo:mcp` `precedent-mcp` exposing the same 7 actions | Endpoint `https://mcp.atlassian.com/forge/49ec543c-db12-4350-9342-3e4c98f3365a`, so a developer can check a plan or a diff before writing code. Verified 21 Dec 2026 with the official MCP SDK (`scripts/dev/mcp-probe.mjs`) against the development install on our test site: `tools/list` returns all 7 tools, `search-decisions` "payment retry" returns INC-12 and ADR-007 first. Claude Code's built-in client and `mcp-remote` 0.19.0 failed with `-32020` "Protocol or method header mismatch", so we used the SDK. Setup and results: [docs/MCP.md](docs/MCP.md) | `docs/img/mcp.png`: official MCP SDK calling `search-decisions` |
| **Marketplace** (not claimed yet) | The whole app | Marketplace-ready: listing text, privacy, terms and support prepared ([docs/MARKETPLACE.md](docs/MARKETPLACE.md)); submitted after judging so judges keep the free install links. No feature is gated on the licence (`test/licence.test.ts`) | – |
