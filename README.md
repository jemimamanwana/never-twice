# Precedent

**Your team's institutional memory.** Precedent reads the decisions and incident lessons already written in Confluence and Jira, keeps them in a Decision Ledger, and warns on a Jira work item when the work conflicts with a past decision or looks like a past incident: with the evidence, who decided, and when.

Built on Forge for Codegeist 2026. Runs on Atlassian: no external egress.

> Work in progress. Tier 1 (ingestion, ledger, engine, issue panel) is in; the Rovo agent and MCP tools are deployed and being tested; Teamwork Graph enrichment and the Confluence macro are next.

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

One alert per document (an ADR with three statements is one alert). An incident is one document too: the decision taken in its Jira thread ("No client-side retries for card payments, ever.") rides on the INC-12 card as supporting evidence instead of raising a second alert. Dates come from the content: a Jira incident filed or migrated after the fact takes the date on its postmortem's `Date:` line. Superseded decisions and decisions recorded on the same issue never alert. Thresholds are editable on the admin page (Jira settings → Apps → Precedent settings).

## Rovo agent and MCP tools

Five actions, shared by the **Precedent** Rovo agent and the `rovo:mcp` server (Preview):

| Action | What it returns |
|---|---|
| `search-decisions(query, project?)` | ranked decisions with who decided, when, and the source |
| `check-precedent(issueKey?, text?)` | the same verdicts as the issue panel, for an issue or a plan described in chat |
| `record-decision(title, statement, rationale, issueKey?, supersedes?)` | a new decision, searchable at once; `supersedes: ADR-007` retires the old one |
| `explain-why(topic)` | the decision chain oldest first, superseded entries included with what replaced them |
| `who-knows(topic)` | people ranked from the ledger: deciders first, then assignees and commenters, with evidence |

Results only include sources the person asking can open: the ledger is built as the app, so every page and issue behind an answer is checked as the user (the issue panel does the same). When nothing matches, the action says so, and the agent answers "no recorded decision" instead of guessing.

**From the IDE:** connect Claude Code, Cursor or VS Code to `https://mcp.atlassian.com/forge/49ec543c-db12-4350-9342-3e4c98f3365a` once a site admin has turned the tools on. Step-by-step: [docs/mcp.md](docs/mcp.md).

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

## Development

```sh
npm install
npm test             # 131 tests: extractors, ledger, engine, alerts, eval
npm run eval         # per-item eval table
npm run build:ui     # Custom UI bundles (static/panel, static/hq)
bash scripts/dev/forge-env.sh deploy -e development   # Forge CLI with credentials from .env
npm run seed         # Kopano Pay demo data on your dev site (idempotent; see .env.example)
```

## License

TBD.
