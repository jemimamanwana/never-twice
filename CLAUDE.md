# PRECEDENT — Build Spec (Codegeist 2026)

> Read this whole file before writing code. It is the source of truth for this project.
> Deadline: **Dec 22, 2026 @ 21:00 GMT+1 (22:00 Gaborone time)**. Ship the tiers in order. Never start Tier N+1 while Tier N is broken.

---

## 0. Rules for the coding agent (Claude Code)

1. **Connect the Forge MCP Server and use it.** Forge APIs, Rovo modules and Teamwork Graph are moving fast (some are EAP/Preview). Before writing any manifest entry or Forge API call, look up the current syntax through the Forge MCP Server (`https://mcp.atlassian.com/v1/forge/mcp`) or developer.atlassian.com. Never guess module names or scopes from memory.
2. Use **TypeScript** everywhere. Keep functions small. Comment the *why*, not the *what*.
3. After every feature: `forge lint` → `forge deploy` → `forge install --upgrade` → test it on the dev site → commit. Small commits, clear messages.
4. If a module or API doesn't work as documented (EAP surprises), **stop and tell me**. Propose a fallback, don't silently hack around it.
5. Never hardcode secrets. Use `forge variables set`.
6. The app must stay **Runs on Atlassian** (no external egress) unless I approve otherwise. That's a selling point and a Marketplace badge.

---

## 1. The idea in one line

**Precedent is your team's institutional memory: it stops you from re-arguing settled decisions and repeating past incidents, right where the work happens.**

### The problem (pitch)
Teams forget. A decision made in a Confluence ADR in March is invisible to the engineer who opens a ticket in November to undo it. A postmortem says "never do X again", and six months later someone does X. New hires ask "why is it like this?" and nobody remembers. The cost: repeated incidents, wasted sprints, and the same meeting held three times.

Atlassian's own challenge statement says Teamwork Graph should give teams *"what's already been decided."* Precedent is that idea, built.

### What it does
1. **Remembers.** It extracts *decisions* and *lessons* from Confluence (decision macros, ADR pages, postmortems), Jira (comments, resolved incidents) and Bitbucket (PR descriptions) into a structured Decision Ledger, and links each one to people, work and goals.
2. **Watches.** When someone creates or edits a Jira work item, Precedent checks it against the ledger. If the work conflicts with a past decision or resembles a past incident, it raises a **Precedent Alert** on the issue, with the evidence, who decided, and when.
3. **Answers.** A Rovo agent ("Precedent") answers *"why did we choose Postgres?"*, *"has this been tried before?"*, *"who knows about payments retries?"*, citing its sources.
4. **Travels.** The same tools are exposed as an **MCP server**, so a developer in Claude Code or Cursor can ask "has the team decided anything about retries?" *before* writing the code.
5. **Captures.** One click (or one chat message) turns a comment or meeting outcome into a proper decision record, with an auto-generated Confluence ADR page.

### Category & bonuses
- **Main category:** Apps for Software Teams
- **Bonus 1, Best Agents:** `rovo:agent` + reusable `rovo:action`s
- **Bonus 2, Best app with Atlassian MCP:** `rovo:mcp` exposing the same actions
- **Bonus 3, Teamwork Graph:** consumes the TWG API (who-knows / related work / goals)
- **Bonus 4, Marketplace:** submitted for listing (review ticket link is enough)

> Note: an app can call the TWG API **or** provide a TWG connector, **not both**. We **consume** the API.

---

## 2. Architecture

```
                ┌────────────────────────── Forge app "Precedent" (Runs on Atlassian) ──────────────────────────┐
 Jira events ──▶│ triggers ─▶ Ingest pipeline ─▶ Extractors (ADF decision nodes, patterns, postmortem parser)    │
 Confluence ───▶│                                   │                                                           │
 Bitbucket ────▶│                                   ▼                                                           │
 Scheduled ────▶│                        Decision Ledger (Forge storage: custom entities / Forge SQL)           │
                │                                   │                                                           │
                │            ┌──────────────────────┼─────────────────────────┐                                 │
                │            ▼                      ▼                         ▼                                 │
                │   Precedent Engine        Rovo actions (tools)        TWG client (asUser)                     │
                │   (BM25 + signals          search_decisions           people/work/goal                        │
                │    scoring, conflict       check_precedent            relationships via                       │
                │    classifier)             record_decision            Cypher over GraphQL                     │
                │            │               who_knows / explain_why                                            │
                │            ▼                      │                                                           │
                │  UI: Jira issue panel,    ┌───────┴────────┐                                                  │
                │  Confluence macro,        ▼                ▼                                                  │
                │  Jira global page     rovo:agent      rovo:mcp ──▶ Claude Code / Cursor / any MCP client      │
                │  (dashboard + admin)  "Precedent"                                                             │
                └────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### Key design choices (put these in the README; judges score technical depth)
- **Deterministic retrieval + LLM reasoning.** The Precedent Engine does fast, free, explainable retrieval (BM25 + structured signals) inside Forge. The Rovo agent does the reasoning and explanation over what's retrieved. No paid Forge LLM calls are needed by default. (Optional toggle: Forge LLM for summarising long postmortems. **Off by default.**)
- **Structured over scraped.** Confluence and Jira ADF already have `decisionList` / `decisionItem` nodes. We parse those first (high precision), then fall back to patterns ("we decided", "going forward", "do not", "root cause") and page templates (ADR, postmortem).
- **Every claim has a receipt.** Every alert and agent answer links the source page, comment or issue, plus the decider and date. No source means no claim.
- **Idempotent ingestion.** Content hash per source fragment, so re-running never duplicates.

---

## 3. Data model

```ts
// Decision Ledger entry
type Precedent = {
  id: string;                 // uuid
  kind: 'decision' | 'lesson' | 'constraint';   // lesson = from incident/postmortem
  status: 'active' | 'superseded' | 'revoked';
  title: string;              // short, human: "No client-side automatic payment retries"
  statement: string;          // the decision/lesson itself, 1–3 sentences
  rationale?: string;         // the "why"
  tags: string[];             // normalised keywords + components/labels
  scope: { projectKeys: string[]; components: string[]; spaceKeys: string[] };
  source: { type: 'confluence'|'jira-comment'|'jira-issue'|'bitbucket-pr'|'manual';
            url: string; id: string; excerpt: string; contentHash: string };
  decidedBy: string[];        // accountIds
  decidedAt: string;          // ISO
  supersedes?: string;        // Precedent.id
  relatedIssueKeys: string[];
  confidence: number;         // extractor confidence 0–1
  createdAt: string; updatedAt: string;
};

type Alert = {
  id: string; issueKey: string; precedentId: string;
  type: 'conflict' | 'repeat-incident' | 'related';
  score: number; reasons: string[];          // human-readable "why this matched"
  state: 'open' | 'acknowledged' | 'overridden' | 'dismissed';
  resolution?: { by: string; note: string; at: string }; // override = new decision, auto-supersedes
};
```

Also keep a simple inverted index (term → precedent ids, plus doc lengths) for BM25. Rebuild it incrementally on write.

---

## 4. Precedent Engine (the core; make this excellent)

**Input:** a work item (summary, description, labels, components, project, linked issues).

**Score** = `0.55·BM25(text) + 0.15·tagOverlap + 0.15·scopeMatch + 0.10·recency/statusWeight + 0.05·linkProximity`

**Conflict classifier** (rule-based, explainable):
- Precedent statement contains a negation or prohibition ("do not", "never", "no", "removed", "deprecated", "stop") **and** the issue proposes adding or enabling the same concept → `conflict`
- Precedent kind = `lesson` from an incident **and** high similarity → `repeat-incident`
- Otherwise above threshold → `related`

Every alert carries `reasons[]`, e.g. *"Matches 'automatic retry' + 'card payments'"*, *"Same component: payments-gateway"*, *"Decided by Thandi M., 14 Mar 2026"*.

Thresholds are configurable on the admin page. Ship sensible defaults, tuned on the seed data.

**Unit-test the engine** with Jest against the seed dataset. Include a small eval: 10 issues that *should* alert and 10 that *shouldn't*, and print precision/recall. Put the result in the README ("9/10 true alerts, 1 false positive"). Judges love numbers.

---

## 5. Features by tier

### TIER 1: Core MVP (must be done by **Dec 13**)
- [ ] Forge app scaffold (Jira + Confluence, cross-product), TypeScript, Custom UI with React + Vite
- [ ] **Seed script** (see §7). Run it first, so everything is built against realistic data.
- [ ] Ingestion: Confluence pages (decision nodes, ADR template, postmortem template) and Jira comments and issues. Triggers on create/update plus a manual "Rescan" button.
- [ ] Decision Ledger storage + BM25 index
- [ ] Precedent Engine + tests + eval
- [ ] **Jira issue panel** ("Precedent"): shows alerts with evidence cards (title, statement, decider avatar, date, source link, reasons). Actions: *Acknowledge*, *Override with new decision* (writes a new Precedent that supersedes the old one), *Dismiss (not relevant)*.
- [ ] Optional issue glance or badge: "⚠ 1 precedent" in the issue context

### TIER 2: Agent + MCP (must be done by **Dec 16**)
- [ ] `rovo:action`s, all reusable with clean input schemas and descriptions:
  - `search-decisions(query, project?)` → ranked precedents with sources
  - `check-precedent(issueKey | text)` → alerts with reasons
  - `record-decision(title, statement, rationale, issueKey?, supersedes?)` → creates a Precedent (+ optional ADR page)
  - `explain-why(topic)` → the decision chain over time (including superseded ones), as a timeline
  - `who-knows(topic)` → people ranked by involvement (from TWG, see Tier 3; fallback: deciders and commenters in the ledger)
- [ ] `rovo:agent` "Precedent" with a tight prompt: always cite sources, never invent decisions, say "no recorded decision" when there isn't one, and offer to record one. Add conversation starters: "Why did we choose…", "Has this been tried before?", "Record a decision".
- [ ] `rovo:mcp` module exposing the same actions as MCP tools. Document how to connect Claude Code/Cursor to `https://mcp.atlassian.com/forge/<appId>` (external exposure must be enabled by the site admin in Atlassian Administration; document those steps with screenshots).

### TIER 3: Teamwork Graph + polish (must be done by **Dec 19**)
- [ ] TWG API client (`requestTeamworkGraph`, **asUser**, Cypher over GraphQL; check the scopes, e.g. `read:graph:jira`, `read:graph:confluence`, via the docs):
  - `who-knows`: people connected to the issues and pages behind matching precedents
  - Enrich each precedent with related work and goals ("This decision supports goal: *Reduce payment failures 30%*")
  - Graceful fallback if TWG returns nothing (the API is Preview; never crash the panel)
- [ ] **Confluence macro** "Decision Timeline": embed on any page to show the decision history of a topic, with superseded entries struck through
- [ ] **Jira global page** "Precedent HQ": ledger browser (search and filter by kind/status/project), alert stats (alerts raised, conflicts caught, overrides), admin settings (thresholds, sources on/off, rescan)
- [ ] Auto-generate a **Confluence ADR page** when a decision is recorded (template: Context / Decision / Consequences / Status / Links)
- [ ] Design pass: consistent spacing, Atlassian Design System tokens (`@atlaskit/tokens`), empty states, loading skeletons, dark mode

### TIER 4: Stretch (only if Tiers 1–3 are solid)
- [ ] Bitbucket: scan PR descriptions; optional merge-check warning
- [ ] Jira Automation trigger: comment on the issue when a `conflict` alert fires
- [ ] Onboarding view: "Top 10 decisions every new joiner should know" for a project

---

## 6. Manifest sketch (VERIFY EVERY KEY AGAINST CURRENT DOCS)

```yaml
modules:
  jira:issuePanel:        [{ key: precedent-panel, resource: panel-ui, title: Precedent, ... }]
  jira:globalPage:        [{ key: precedent-hq, resource: hq-ui, title: Precedent HQ }]
  confluence:macro:       [{ key: decision-timeline, resource: timeline-ui, title: Decision Timeline }]
  trigger:                # issue created/updated, comment created, confluence page created/updated
  scheduledTrigger:       # nightly rescan + index compaction
  action:                 # search-decisions, check-precedent, record-decision, explain-why, who-knows
  rovo:agent:             [{ key: precedent-agent, name: Precedent, prompt: resource:agent-prompt;..., actions: [...] }]
  rovo:mcp:               [{ key: precedent-mcp, name: Precedent MCP, tools: [search-decisions, check-precedent, record-decision, explain-why, who-knows] }]
  function:               # handlers
permissions:
  scopes: [read:jira-work, write:jira-work, read:confluence-content.all, write:confluence-content, storage:app, read:graph:jira, read:graph:confluence, ...]
```

---

## 7. Seed data (the demo lives or dies here)

Write `scripts/seed.ts`, run with my API token against my dev site, idempotent. The story is a fictional fintech, **"Kopano Pay"**:

- **Confluence space "KPENG"**:
  - ADR-007 "No client-side automatic payment retries" (decision macro; decided 14 Mar 2026; rationale: duplicate charges)
  - Postmortem INC-12 "Duplicate card charges" (root cause: auto-retry on timeout; lesson: idempotency keys required; never retry without them)
  - ADR-011 "Use Postgres over MongoDB for ledger" (later partially superseded by ADR-015 "Read replicas for reporting")
  - ADR-009 "All webhooks must be signed (HMAC)"
  - 6–8 more realistic ADRs and meeting notes, some with decision macros, some only with "we agreed…" text
- **Jira project "PAY"**: ~40 issues across components (payments-gateway, ledger, notifications, mobile-app), with comments where decisions get made in-thread
- **Demo trigger issues** (created live in the video):
  - "Add automatic retry for failed card payments on timeout" → must fire `conflict` (ADR-007) + `repeat-incident` (INC-12)
  - "Accept unsigned webhooks from partner X for faster onboarding" → `conflict` (ADR-009)
  - "Improve dashboard colours" → **no alert** (shows it's not noisy)
- 4–5 fictional users across the issues so who-knows has something to show

---

## 8. Demo video script (under 5 min, aim for 4:30)

| Time | Shot |
|---|---|
| 0:00–0:20 | Hook: "In March this team decided never to auto-retry payments. It cost them duplicate charges. Watch what happens when a new engineer tries it in November." |
| 0:20–1:10 | Create the retry issue → the Precedent panel lights up: conflict + repeat incident, evidence, decider, date, one click to the ADR |
| 1:10–1:40 | "Override with new decision": the old ADR is marked superseded, a new ADR page is auto-created, and the timeline updates |
| 1:40–2:30 | Rovo chat: "Why don't we retry payments?" → cited timeline. "Who knows about webhooks?" → people from Teamwork Graph |
| 2:30–3:15 | **Claude Code in a terminal** via MCP: dev asks "has the team decided anything about retries before I implement this?" → Precedent tools answer with sources. (Best MCP bonus moment.) |
| 3:15–3:45 | Confluence Decision Timeline macro + Precedent HQ stats |
| 3:45–4:15 | Architecture slide: Runs on Atlassian, deterministic retrieval + Rovo reasoning, eval numbers |
| 4:15–4:30 | Close: "Teams don't need more meetings. They need memory. Precedent." + bonus categories listed |

Show a live action in the first 15 seconds. Script it. Cut dead air.

---

## 9. Submission checklist
- [ ] Installation link for judges (Forge "share app") + test-site instructions + the seed script, so judges can reproduce
- [ ] Public YouTube video under 5 min
- [ ] Devpost: category = Software Teams; bonuses = Agents, MCP, Teamwork Graph, Marketplace; explanation of how each bonus is met (module names + screenshots)
- [ ] Marketplace: vendor account, listing (icon, screenshots, privacy policy, support contact), **submit by Dec 18** and grab the review-ticket link
- [ ] README: problem, architecture diagram, design choices, eval numbers, setup, MCP connection guide, limitations, license
- [ ] Final run from a clean install on a second dev site

## 10. Judging criteria → where we score
- **Tech implementation (20%):** real ingestion, a tested engine, an eval, 5 reusable actions, MCP, TWG, idempotency, graceful fallbacks
- **Design (20%):** a complete loop (detect → explain → decide → record), polished ADS UI, empty and error states
- **Impact (20%):** repeated incidents and re-argued decisions are a pain every software team has; the demo shows a catch in real time
- **Innovation (20%):** decision *governance* rather than just search, conflict classification, and memory that follows devs into their IDE through MCP
- **Presentation (20%):** a story-driven demo with a villain (the duplicate-charge incident) and a payoff
