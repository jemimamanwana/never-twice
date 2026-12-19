# Codegeist 2026 submission: Never Twice

Everything Devpost asks for, in one place. Placeholders to fill: `FILM_LINK_PLACEHOLDER`,
`INSTALL_LINK_PLACEHOLDER`, `REPLAY_LINK_PLACEHOLDER`, `REPO_LINK_PLACEHOLDER`, `MARKETPLACE_TICKET_PLACEHOLDER`,
`AUTHOR_HOOK_PLACEHOLDER`.

## Checklist (CLAUDE.md §9)

- [ ] **Installation link** for judges: `forge deploy -e production`, then Developer Console → the app → Distribution → share → copy the link. Paste: INSTALL_LINK_PLACEHOLDER
- [ ] **Test-site instructions**: the "Try it in 3 minutes" box below (also at the top of the README)
- [ ] **Seed path**: "Load the demo company" in Never Twice settings (no script needed); `npm run seed` as the alternative
- [ ] **Public YouTube video**, under 3 minutes: FILM_LINK_PLACEHOLDER (script: [docs/VIDEO.md](docs/VIDEO.md))
- [ ] **Public repo** (the clean copy, after the history rewrite): REPO_LINK_PLACEHOLDER
- [ ] **Category**: Apps for Specialized Industries (payments)
- [ ] **Bonuses**: Best Agents, Best app with Atlassian MCP, Teamwork Graph, Marketplace, each explained below with module names and screenshots
- [ ] **Marketplace**: paid listing with the standard free trial submitted; review ticket: MARKETPLACE_TICKET_PLACEHOLDER (listing text: [docs/MARKETPLACE.md](docs/MARKETPLACE.md))
- [ ] **Never gated on the licence**: no `appIsLicensed`, no `context.license` (enforced by `test/licence.test.ts`)
- [ ] **README**: problem, architecture, design choices, eval numbers, setup, MCP guide, limits, licence
- [ ] **Final run from a clean install on a second site**: install link → Load the demo company → the 3-minute path works end to end
- [ ] Replay published: REPLAY_LINK_PLACEHOLDER
- [ ] Held-out eval results in the README (replace the "pending" rows)
- [ ] Screenshots saved to `docs/img/` (panel.png, gate.png, merge.png, hq.png, film-thumbnail.png)
- [ ] Production deploy has **no** `NT_DEMO_RESET` variable (the demo reset is development only)

## Devpost form

**Project name:** Never Twice

**Tagline (≤ 60 chars):** Every payments incident should only happen once.

**Category:** Apps for Specialized Industries

### Inspiration

AUTHOR_HOOK_PLACEHOLDER

Payments teams pay for forgetting in money. A postmortem says "never retry a charge without an idempotency key". Six months later a new engineer adds a timeout retry, and customers are charged twice again. The lesson was written down. It just wasn't in the room when the work was planned.

We wanted to know how common that is, so we replayed 2.69 million issues of public Jira history: 6.2% of fixed bugs came back as a duplicate, regression or reopen, the median one in 11 days, and 93.7% of the repeats never mention the original.

### What it does

Never Twice reads the postmortems, ADRs and decision threads a payments team already has in Confluence and Jira, and turns each lesson into a guardrail with an owner and a severity. Then it watches the work:

- **Jira:** when a work item would repeat a past incident or break a decision, the Never Twice panel says so, with the evidence, who decided and when. It leaves a comment in its own calm voice, sets a searchable *Repeat risk* field, and a workflow gate stops the item moving to In Progress until someone with authority signs off, with a reason.
- **Bitbucket:** a merge check runs the same code checkers on pull requests: a retry around a payment call without an idempotency key is blocked, citing INC-12.
- **Rovo and the IDE:** seven actions power a Rovo agent and an MCP server, so a developer in Claude Code can ask "has this been tried before?" before writing the code.
- **For the auditor:** HQ shows what each guardrail caught, every sign-off and override, and exports an evidence pack with a SHA-256 anyone can verify offline.

### How we built it

Forge, Runs on Atlassian, no external egress. Ingestion parses Confluence ADF decision nodes, ADR and postmortem templates, and Jira comment threads into an idempotent ledger on Forge custom entities. The engine is deterministic and explainable: BM25 plus structured signals (tags, scope, recency, links) and a rule-based classifier that knows what a decision rules out. Rovo does the conversation over what the engine retrieves, so no paid LLM calls are needed. The Bitbucket merge check is a second Forge app sharing the same checker code; rules travel as a guardrails file exported from HQ. Teamwork Graph enriches answers with related work, people and goals, and the ledger answers without it. Forge Realtime keeps open screens live.

### Challenges we ran into

- One threshold doesn't fit every ledger. Tuned on the demo, it alerted on almost everything once the backtest ledger held thousands of entries; the threshold now rises with ledger size.
- Several pieces we needed are Preview (workflow validators, Rovo MCP, Teamwork Graph). We built every one to fail open or fall back to the ledger, so a Preview hiccup never blocks work.
- Real postmortems are messy. Dates had to come from the content, not page timestamps, and an incident's thread decision had to ride on the incident's card instead of raising a second alert.

### Accomplishments that we're proud of

- Honest numbers: two studies on real Jira history with baselines and confidence intervals, a seed eval (10/10 caught, 0/10 false positives), and a held-out set written by someone who didn't tune the engine.
- House rules enforced in code and tested: nobody overrides a sev-1 guardrail they caused or own; the agent can't sign off; every override needs a reason and stays in the trail; out-of-scope projects are never read.
- 407 tests, 98.8% line coverage on the core, axe with 0 violations on every screen.

### What we learned

Most repeats aren't caught by text alone: a one-line bug summary is thin, and a real postmortem says much more. Publishing the modest number next to the baselines taught us more than a cherry-picked demo would.

### What's next

<!-- Draft: replace with your own plans. -->
Guardrails from incident tools (Opsgenie, Statuspage), per-team approver chains, and a Compass scorecard for "services with open repeat risks".

### Built with

forge, typescript, react, atlaskit, jira, confluence, bitbucket, rovo, mcp, teamwork-graph, forge-realtime, jest, playwright, axe-core

### Try it

- Film: FILM_LINK_PLACEHOLDER
- Install: INSTALL_LINK_PLACEHOLDER
- Replay (no install): REPLAY_LINK_PLACEHOLDER
- Code: REPO_LINK_PLACEHOLDER

**Try it in 3 minutes:** install → Jira settings → Apps → Never Twice settings → *Load the demo company* (an empty project and a Confluence space) → create *Add automatic retry for failed card payments on timeout* in that project → open the Never Twice panel → move it to In Progress (blocked once the gate is attached) → sign off → ask the agent "Who signed off on this exception?" → HQ → Evidence → export.

## Bonus prizes: how each is met

Screenshots go in `docs/img/` and are attached on Devpost.

| Bonus | Modules | How it's met | Screenshot |
|---|---|---|---|
| **Best Agents** | `rovo:agent` `precedent-agent` ("Never Twice"); `action` ×7: `search-decisions`, `check-precedent`, `check-diff`, `record-decision` (CREATE), `explain-why`, `who-knows`, `prepare-evidence` | Reusable actions with typed inputs, shared by the agent and MCP. The prompt only phrases what tools return, always cites INC/ADR ids, says "no recorded decision" instead of guessing, and can't sign off (house rule 2) | `docs/img/rovo.png`: "Who signed off on this exception?" |
| **Best app with Atlassian MCP** | `rovo:mcp` `precedent-mcp` exposing the same 7 actions | Claude Code connects to `https://mcp.atlassian.com/forge/49ec543c-db12-4350-9342-3e4c98f3365a` and checks a plan or a diff before writing code. Setup: [docs/MCP.md](docs/MCP.md) | `docs/img/mcp.png`: Claude Code calling `check-diff` |
| **Teamwork Graph** | TWG API via `requestTeamworkGraph()` as the user, persisted Cypher queries; scopes `read:graph:issue:jira`, `read:graph:page:confluence`, `read:graph:user:atlassian`, `read:graph:goal:atlassian` | Enriches who-knows, related work and goals, labelled *via Teamwork Graph*; falls back to the ledger on any error | `docs/img/twg.png`: HQ guardrail with TWG related work |
| **Marketplace** | The whole app | Paid listing with the standard free trial (Jira + Confluence apps can't be listed free). Review ticket: MARKETPLACE_TICKET_PLACEHOLDER | `docs/img/marketplace.png` |
