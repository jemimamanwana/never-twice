# NEVER TWICE — Build Spec (Codegeist 2026)

> Formerly *Precedent*. Positioning changed on 14 Dec 2026; the engine did not. See §1 and `NEVER_TWICE_PLAN.md`.

> Read this whole file before writing code. It is the source of truth for this project.
> Deadline: **Dec 22, 2026 @ 21:00 GMT+1 (22:00 Gaborone time)**. Ship the tiers in order. Never start Tier N+1 while Tier N is broken.

---

## 0. Rules for the coding agent (Claude Code)

1. **Connect the Forge MCP Server and use it.** Forge APIs, Rovo modules and Teamwork Graph are moving fast (some are EAP/Preview). Before writing any manifest entry or Forge API call, look up the current syntax through the Forge MCP Server (`https://mcp.atlassian.com/v1/forge/mcp`) or developer.atlassian.com. Never guess module names or scopes from memory. If the MCP server isn't connected in Claude Code, use `node scripts/dev/forge-mcp.cjs <tool> '<json args>'` (e.g. `search-forge-docs`, `get-api-required-scopes`, `list-forge-modules`).
2. Use **TypeScript** everywhere. Keep functions small. Comment the *why*, not the *what*.
3. After every feature: `forge lint` → `forge deploy` → `forge install --upgrade` → test it on the dev site → commit. Small commits, clear messages.
4. If a module or API doesn't work as documented (EAP surprises), **stop and tell me**. Propose a fallback, don't silently hack around it.
5. Never hardcode secrets. Use `forge variables set`.
6. The app must stay **Runs on Atlassian** (no external egress) unless I approve otherwise. That's a selling point and a Marketplace badge.

---

## 1. The idea in one line

**In payments, every incident should only happen once.**

**Never Twice** (formerly *Precedent*; renamed 14 Dec 2026, same engine, same Forge app id) turns postmortems and decisions into live guardrails for payments teams. It catches work that would repeat a past incident or break a guardrail, right where the work happens, with the evidence, who decided, and when. Full plan: `NEVER_TWICE_PLAN.md`.

### The problem (pitch)
Payments teams pay for forgetting in money. A postmortem says "never retry a charge without an idempotency key"; six months later a new engineer adds a timeout retry and customers are charged twice again. An ADR says every webhook must be signed; a partner onboarding deadline makes "just this once" look reasonable. The cost is concrete: duplicate charges, refunds, chargeback spikes, reconciliation breaks, settlement delays, and a PCI scope that quietly grows.

Atlassian's own challenge statement says Teamwork Graph should give teams *"what's already been decided."* Never Twice is that idea, built for the industry where repeating an incident costs the most.

### Payments vocabulary (use it in UI copy, seed data and the agent prompt)
Guardrail and incident types: **duplicate charge, chargeback spike, reconciliation break, retry without idempotency key, webhook signature failure, settlement delay, PCI scope change**. Defined in `src/shared/payments.ts` (deterministic phrase rules, tested in `test/payments.test.ts`). A repeat incident always outranks a decision conflict: panel order is repeat-incident → conflict → related.

### What it does
1. **Remembers.** It extracts *decisions* and *lessons* from Confluence (decision macros, ADR pages, postmortems) and Jira (comments, resolved incidents) into a structured ledger of guardrails, and links each one to people, work and goals.
2. **Watches.** When someone creates or edits a Jira work item, Never Twice checks it against the ledger. If the work would repeat a past incident or conflicts with a past decision, it raises an alert on the issue, with the evidence, who decided, and when.
3. **Answers.** A Rovo agent ("Never Twice") answers *"would this repeat a past incident?"*, *"why do we sign webhooks?"*, *"who knows about payment retries?"*, citing its sources.
4. **Travels.** The same tools are exposed as an **MCP server**, so a developer in Claude Code or Cursor can ask "would adding this retry repeat a past incident?" *before* writing the code.
5. **Captures.** One click (or one chat message) turns a comment or meeting outcome into a proper decision record, with an auto-generated Confluence ADR page.

### Naming rules
- User- and judge-visible: **Never Twice** (panel, context badge, HQ, settings page, agent, MCP server, README, generated ADR pages).
- Internal identifiers keep the old name on purpose: module keys (`precedent-panel`, `precedent-agent`, `precedent-mcp`…), action keys (`check-precedent`…), the `precedent` storage entity, the `Precedent` type, `app.rovo.tag: prec`. Renaming them would re-create modules, orphan stored data or change MCP tool ids.
- The Forge **app name** is set in the Developer Console (app → Settings), not in the manifest. Never run `forge register`: the app id must not change.
- Generated ADR pages written before the rename say "Recorded with Precedent"; `isGeneratedPage` still accepts it.

### Category & bonuses
- **Main category:** Apps for Specialized Industries (payments / financial services). Previously Apps for Software Teams, where decision-memory apps are crowded.
- **Bonus 1, Best Agents:** `rovo:agent` + reusable `rovo:action`s
- **Bonus 2, Best app with Atlassian MCP:** `rovo:mcp` exposing the same actions
- **Bonus 3, Teamwork Graph:** consumes the TWG API to enrich who-knows, related work and goals (the ledger works without it)
- **Bonus 4, Marketplace:** submitted for listing (review ticket link is enough). **Paid listing with the standard free trial**: multi-app (Jira + Confluence) Forge apps can't be listed free. **Never gate on the licence during Codegeist:** no `appIsLicensed` trigger filters, no `context.license` checks, no hidden or disabled features. Judges install from the installation link without a licence, so every feature must work unlicensed.

> Note: an app can call the TWG API **or** provide a TWG connector, **not both**. We **consume** the API.

---

## 2. Architecture

```
                ┌───────────────────────── Forge app "Never Twice" (Runs on Atlassian) ─────────────────────────┐
 Jira events ──▶│ triggers ─▶ Ingest pipeline ─▶ Extractors (ADF decision nodes, patterns, postmortem parser)    │
 Confluence ───▶│                                   │                                                           │
                │                                   ▼                                                           │
 Scheduled ────▶│                        Decision Ledger (Forge storage: custom entities)                       │
                │                                   │                                                           │
                │            ┌──────────────────────┼─────────────────────────┐                                 │
                │            ▼                      ▼                         ▼                                 │
                │   Precedent Engine        Rovo actions (tools)        TWG client (asUser,                     │
                │   (BM25 + signals          search_decisions           enrichment only)                        │
                │    scoring, conflict       check_precedent            people/work/goal via                    │
                │    classifier)             record_decision            persisted Cypher queries                │
                │            │               who_knows / explain_why                                            │
                │            ▼                      │                                                           │
                │  UI: Jira issue panel,    ┌───────┴────────┐                                                  │
                │  Confluence macro,        ▼                ▼                                                  │
                │  Jira global page     rovo:agent      rovo:mcp ──▶ Claude Code / Cursor / any MCP client      │
                │  (dashboard + admin)  "Never Twice"                                                           │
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
  source: { type: 'confluence'|'jira-comment'|'jira-issue'|'manual';
            url: string;
            id: string;               // `<sourceKey>#<fragment>`, the idempotency key (sourceKey = confluence:<pageId> | jira:<issueKey>)
            title: string;            // page/issue title, for evidence cards
            excerpt: string; contentHash: string };
  decidedBy: string[];        // accountIds
  deciderNames: string[];     // display names from the content (deciders aren't always linked accounts)
  decidedAt: string;          // ISO
  supersedes?: string;        // Precedent.id
  supersedesRef?: { doc: string; quote?: string };  // from "Supersedes: ADR-011 (in part: '…')", resolved into `supersedes`
  docRef?: string;            // the document this belongs to, e.g. "ADR-007", "INC-12"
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
- [x] Forge app scaffold (Jira + Confluence, cross-product), TypeScript, Custom UI with React + Vite
- [x] **Seed script** (see §7). Run it first, so everything is built against realistic data.
- [x] Ingestion: Confluence pages (decision nodes, ADR template, postmortem template) and Jira comments and issues. Triggers on create/update plus a manual "Rescan" button. Read the decision date from the content (`Date:` field, decision text), never from page `createdAt`, because seeded and migrated pages can't be backdated.
- [x] Decision Ledger storage (Forge custom entities, `@forge/kvs`) + BM25 index
- [x] Precedent Engine + tests + eval
- [x] **Jira issue panel** ("Never Twice"): shows alerts with evidence cards (title, statement, decider avatar, date, source link, reasons). Actions: *Acknowledge*, *Override with new decision* (writes a new Precedent that supersedes the old one), *Dismiss (not relevant)*.
- [ ] Optional badge: "⚠ 1 precedent" via `jira:issueContext` with a `status` badge (`jira:issueGlance` is deprecated)

### TIER 2: Agent + MCP (must be done by **Dec 16**)
- [ ] `rovo:action`s, all reusable with clean input schemas and descriptions:
  - `search-decisions(query, project?)` → ranked precedents with sources
  - `check-precedent(issueKey?, text?)` → alerts with reasons. Two optional string inputs, at least one required at runtime: action inputs only support `string`, `integer`, `number` and `boolean`, so union types aren't possible.
  - `record-decision(title, statement, rationale, issueKey?, supersedes?)` → creates a Precedent (+ optional ADR page)
  - `explain-why(topic)` → the decision chain over time (including superseded ones), as a timeline
  - `who-knows(topic)` → people ranked by involvement, **computed from ledger data first** (deciders, commenters, assignees on the matching precedents and their related issues). TWG only enriches this result (Tier 3); it must never be required for an answer.
- [ ] `rovo:agent` "Never Twice" with a tight prompt: always cite sources, never invent decisions, say "no recorded decision" when there isn't one, and offer to record one. Add conversation starters: "Why did we choose…", "Has this been tried before?", "Record a decision".
- [ ] `rovo:mcp` module exposing the same actions as MCP tools. Document how to connect Claude Code/Cursor to `https://mcp.atlassian.com/forge/<appId>` (external exposure must be enabled by the site admin in Atlassian Administration; document those steps with screenshots).

### TIER 3: Teamwork Graph + polish (must be done by **Dec 19**)
- [ ] TWG API client as an **enrichment layer** (backend: `requestTeamworkGraph()` from `@forge/api` via `api.asUser()`; frontend: `requestTeamworkGraph` from `@forge/bridge`). Scopes: `read:graph:issue:jira`, `read:graph:page:confluence`, `read:graph:user:atlassian`. **Raw `cypherQuery` is unavailable to new apps:** use curated queries, or register persisted Cypher queries once (TWG query builder or the registration endpoint), store the returned `queryKey`s, and execute them with `customQuery(queryKey, queryParams)`. Registered queries are immutable; changing one means a new `queryKey`.
  - `who-knows`: start from the ledger ranking (Tier 2). TWG adds people connected to the issues and pages behind the matching precedents, merged in and labelled as coming from TWG.
  - Enrich each precedent with related work and goals ("This decision supports goal: *Reduce payment failures 30%*")
  - **Graceful fallback:** if TWG errors, times out, returns nothing, or there's no user context (triggers and scheduled jobs have no `asUser`), return the ledger-only result unchanged. The API is Preview; never crash the panel or fail an action because of it.
- [ ] **Confluence macro** "Decision Timeline": embed on any page to show the decision history of a topic, with superseded entries struck through
- [ ] **Jira global page** "Never Twice HQ": ledger browser (search and filter by kind/status/project), alert stats (alerts raised, conflicts caught, overrides)
- [ ] **Jira admin page** "Never Twice settings" (`jira:adminPage`): thresholds, sources on/off, rescan. Only one `jira:globalPage` is allowed per app, and admin settings belong here.
- [ ] Auto-generate a **Confluence ADR page** when a decision is recorded (template: Context / Decision / Consequences / Status / Links)
- [ ] Design pass: consistent spacing, Atlassian Design System tokens (`@atlaskit/tokens`), empty states, loading skeletons, dark mode

### TIER 4: Stretch (only if Tiers 1–3 are solid)
- [ ] Jira Automation trigger: comment on the issue when a `conflict` alert fires (note: agents run by Automation won't invoke `CREATE`/`UPDATE`/`DELETE`/`TRIGGER` actions, so this must call a `GET` action or a plain function)
- [ ] Onboarding view: "Top 10 decisions every new joiner should know" for a project

---

## 6. Manifest sketch (verified against Forge docs via the Forge MCP Server on 6 Dec 2026)

Still run `forge lint` after every manifest change, and re-check anything marked Preview before relying on it. Corrections compared with the first sketch: the macro key is `macro`, not `confluence:macro`; `jira:issuePanel` needs an `icon`; the comment event is `avi:jira:commented:issue`; the TWG scopes are granular (`read:graph:issue:jira` etc.); Confluence v2 page APIs use granular scopes; admin settings move to `jira:adminPage`; the badge uses `jira:issueContext`; `app.rovo` is added; the ledger uses custom entities, not Forge SQL. Found while wiring Tier 1: `storage` is a child of `app`, not `modules`; string attributes can't be empty; `ignoreSelf` is Jira-only today, so handlers also drop events with `selfGenerated: true`; the Rescan button runs on an async-events consumer (900 s) because resolvers stop at 25 s.

```yaml
app:
  id: ari:cloud:ecosystem::app/<from forge create>
  runtime:
    name: nodejs24.x                 # the version the platform recommends
  compatibility:                     # Jira + Confluence in one install. Only these two products can be combined
    jira:
      required: true
    confluence:
      required: false
  rovo:                              # required for apps with rovo:mcp from 5 Jan 2027; add it now
    tag: prec                        # max 8 chars
    description: Team decision memory. Catches work that conflicts with past decisions and incidents.   # max 100 chars
    keywords: [decisions, adr, postmortem]   # max 50 chars combined
  storage:                 # a child of `app`, NOT of `modules`. Custom entities (GA) via @forge/kvs. NOT Forge SQL (Preview)
    entities:              # max 20 entities, 50 attributes and 7 custom indexes each, 240 KiB per object
      - name: precedent    # entity names: [a-z0-9:-_.], 3–60 chars. Attribute names: max 30 chars
        attributes:        # string values must be non-empty: omit optional attributes instead of writing ''
          kind: { type: string }
          status: { type: string }
          sourceType: { type: string }
          contentHash: { type: string }
          sourceKey: { type: string }  # confluence:<pageId> | jira:<issueKey>
          docRef: { type: string }
          supersedesDoc: { type: string }
          decidedAt: { type: string }
          updatedAt: { type: string }
          doc: { type: any }           # the full Precedent object (type any can't be filtered on)
        indexes:           # named indexes with an explicit partition, for exact-match lookups. The key index `by-key` is built in
          - { name: by-source, partition: [sourceKey], range: [updatedAt] }       # LedgerStore.listBySource
          - { name: by-doc, partition: [docRef], range: [decidedAt] }             # listByDocRef
          - { name: by-supersedes, partition: [supersedesDoc], range: [decidedAt] } # listBySupersedesDoc
          - { name: by-kind-status, partition: [kind, status], range: [decidedAt] }
      - name: alert
        attributes:
          issueKey: { type: string }
          state: { type: string }
          createdAt: { type: string }
          doc: { type: any }
        indexes:
          - { name: by-issue, partition: [issueKey], range: [createdAt] }
      # Entities/attributes can't be deleted once deployed, and `forge deploy --major-version` ignores `storage`.
      # Deploying index changes takes at least 5 minutes and blocks installs until indexing finishes.
      # The BM25 inverted index lives in plain KVS keys, sharded by term prefix.

modules:
  jira:issuePanel:
    - key: precedent-panel
      resource: panel-ui
      resolver: { function: resolver }
      title: Never Twice
      icon: resource:panel-ui;icon.svg   # REQUIRED for issuePanel (lint fails without it)
      # Not shown by default: users add it with the app's button under the issue summary, and only users who can edit the issue see it
  jira:issueContext:                     # optional "⚠ 1 precedent" badge. jira:issueGlance is deprecated
    - key: precedent-context
      resource: panel-ui
      resolver: { function: resolver }
      title: Never Twice
      label: Never Twice
      status: { type: badge, value: { label: '0' } }   # badge label is a number as a string
      dynamicProperties: { function: context-badge }       # per the docs, Jira first calls it when the context panel is first expanded, then on each collapse
  jira:globalPage:                       # max ONE per app. No top-level route; each sub-page has its own route + title
    - key: precedent-hq
      resource: hq-ui
      resolver: { function: resolver }
      title: Never Twice HQ
  jira:adminPage:                        # thresholds, sources on/off, rescan
    - key: precedent-settings
      resource: hq-ui
      resolver: { function: resolver }
      title: Never Twice settings
  jira:workflowValidator:                # PREVIEW. Company-managed projects only. Handler gets {issue, transition:{from,to}, user, configuration}
    - key: never-twice-gate              # returns {result, errorMessage}; we fail OPEN on our own errors
      name: Never Twice gate
      function: gate-validator
  macro:                                 # NOT confluence:macro
    - key: decision-timeline
      resource: timeline-ui
      resolver: { function: resolver }
      title: Decision Timeline
  trigger:
    - key: jira-events
      function: on-jira-event
      events: [avi:jira:created:issue, avi:jira:updated:issue, avi:jira:commented:issue]
      filter: { ignoreSelf: true }       # skip events caused by our own writes
    - key: confluence-events
      function: on-confluence-event
      events: [avi:confluence:created:page, avi:confluence:updated:page]
      # NO ignoreSelf here: `forge lint` rejects it on non-Jira events. The handler drops events with selfGenerated: true
      # Delivery can take up to 3 minutes; the demo script must allow for that.
  scheduledTrigger:
    - key: nightly-rescan
      function: rescan
      interval: day        # only fiveMinute | hour | day | week. You can't pick a time of day; it's anchored to the deploy
  consumer:                # the Rescan button pushes onto this queue: resolvers stop at 25 s, consumers can run 900 s
    - key: rescan-queue-consumer   # module and function keys share one namespace
      queue: rescan-queue
      function: rescan-consumer
  action:                  # GA. inputs: string | integer | number | boolean only. actionVerb is required
    - key: search-decisions      # GET
    - key: check-precedent       # GET; inputs issueKey?, text? (both optional strings)
    - key: record-decision       # CREATE
    - key: explain-why           # GET
    - key: who-knows             # GET; ledger first, TWG enrichment optional
  rovo:agent:              # GA. name max 30 chars
    - key: precedent-agent
      name: Never Twice
      prompt: resource:agent-prompt;prompt.txt    # format: resource:<resource-key>;<path inside it>
      conversationStarters: [Why did we choose…, Has this been tried before?, Record a decision]
      actions: [search-decisions, check-precedent, record-decision, explain-why, who-knows]
  rovo:mcp:                # PREVIEW. Max one per app; name max 30 chars; tools = action keys (max 50)
    - key: precedent-mcp
      name: Never Twice MCP
      tools: [search-decisions, check-precedent, record-decision, explain-why, who-knows]
      # External clients (Claude Code, Cursor) are also PREVIEW: https://mcp.atlassian.com/forge/<app UUID>,
      # OAuth 2.1 consent. A site/org admin must enable it per installation in
      # Atlassian Administration > Apps > Sites > <site> > Connected apps > the app > turn on the tools.
  function:
    - { key: resolver, handler: index.handler }
    - { key: on-jira-event, handler: index.onJiraEvent }
    - { key: on-confluence-event, handler: index.onConfluenceEvent }
    - { key: rescan, handler: index.rescan, timeoutSeconds: 900 }
    - { key: rescan-consumer, handler: index.rescanConsumer, timeoutSeconds: 900 }
    - { key: context-badge, handler: index.contextBadge }   # returns { status: { type: badge, value: { label: '<open alerts>' } } }
    # + one function per action

resources:                 # keys max 23 chars. Custom UI paths are build DIRECTORIES, not files
  - { key: panel-ui, path: static/panel/build }
  - { key: hq-ui, path: static/hq/build }
  - { key: timeline-ui, path: static/timeline/build }
  - { key: agent-prompt, path: resources/agent }

permissions:
  scopes:
    # Jira
    - read:jira-work                       # issues, comments, JQL, issue events
    - write:jira-work                      # issue properties, comments
    - read:jira-user                       # decider names and avatars
    # Confluence (v2 page APIs publish granular scopes only)
    - read:confluence-content.summary      # required for page events
    - read:page:confluence
    - write:page:confluence                # auto-generated ADR pages
    - read:comment:confluence
    - read:space:confluence
    - search:confluence                    # CQL for rescan
    # Not needed: write:confluence-content (only for trashed/deleted events) and read:confluence-content.all
    # Forge storage
    - storage:app
    # Teamwork Graph (Preview), enrichment only
    - read:graph:issue:jira
    - read:graph:page:confluence
    - read:graph:user:atlassian
  # No `external` egress: the app must stay Runs on Atlassian. `forge eligibility` checks it
  # (disqualifiers: remote back ends, Connect modules).
```

**Teamwork Graph (Preview):** raw `cypherQuery` is **unavailable to new apps**. Use curated queries, or register persisted Cypher queries ahead of time (TWG query builder, or the registration endpoint; you must be an app contributor). Keep the returned `queryKey`s in app config and call `customQuery(queryKey, queryParams)` on the TWG GraphQL endpoint. Registered queries are immutable, so a changed query gets a new key. Results are permission-filtered for the calling user. That's why TWG calls need `asUser()` and can't run from triggers or scheduled jobs.

**Status of what we use:** GA: `jira:issuePanel`, `jira:issueContext`, `jira:globalPage`, `jira:adminPage`, `macro`, `trigger`, `scheduledTrigger`, `action`, `rovo:agent`, `function`, custom entities. **Preview:** `rovo:mcp` (and its external-client exposure), the Teamwork Graph API.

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
| 0:20–1:10 | Create the retry issue → the Never Twice panel lights up: repeat incident (INC-12) first, then the ADR-007 conflict, evidence, decider, date, one click to the ADR |
| 1:10–1:40 | "Override with new decision": the old ADR is marked superseded, a new ADR page is auto-created, and the timeline updates |
| 1:40–2:30 | Rovo chat: "Why don't we retry payments?" → cited timeline. "Who knows about webhooks?" → people from Teamwork Graph |
| 2:30–3:15 | **Claude Code in a terminal** via MCP: dev asks "has the team decided anything about retries before I implement this?" → Never Twice tools answer with sources. (Best MCP bonus moment.) |
| 3:15–3:45 | Confluence Decision Timeline macro + Never Twice HQ stats |
| 3:45–4:15 | Architecture slide: Runs on Atlassian, deterministic retrieval + Rovo reasoning, eval numbers |
| 4:15–4:30 | Close: "In payments, every incident should only happen once. Never Twice." + bonus categories listed |

Show a live action in the first 15 seconds. Script it. Cut dead air.

---

## 9. Submission checklist
- [ ] Installation link for judges (Forge "share app") + test-site instructions + the seed script, so judges can reproduce
- [ ] Public YouTube video under 5 min
- [ ] Devpost: category = Specialized Industries (payments); bonuses = Agents, MCP, Teamwork Graph, Marketplace; explanation of how each bonus is met (module names + screenshots)
- [ ] Marketplace: **paid listing with a free trial.** Apps that run in both Jira and Confluence can only be listed as paid; free listings aren't supported for multi-product apps. Set up the vendor account (including payment/billing details for paid apps), the listing (icon, screenshots, privacy policy, support contact) and pricing, with the standard Marketplace free trial so judges and early users pay nothing. Check the current paid-app requirements in the Marketplace partner docs before submitting. **Never gate on the licence during Codegeist:** no `appIsLicensed` trigger filters, no `context.license` checks, no hidden or disabled features. Judges install from the installation link without a licence, so every feature must work unlicensed. **Submit by Dec 18** and grab the review-ticket link.
- [ ] README: problem, architecture diagram, design choices, eval numbers, setup, MCP connection guide, limitations, license
- [ ] Final run from a clean install on a second dev site

## 10. Judging criteria → where we score
- **Tech implementation (20%):** real ingestion, a tested engine, an eval, 5 reusable actions, MCP, TWG, idempotency, graceful fallbacks
- **Design (20%):** a complete loop (detect → explain → decide → record), polished ADS UI, empty and error states
- **Impact (20%):** repeated incidents and re-argued decisions are a pain every software team has; the demo shows a catch in real time
- **Innovation (20%):** decision *governance* rather than just search, conflict classification, and memory that follows devs into their IDE through MCP
- **Presentation (20%):** a story-driven demo with a villain (the duplicate-charge incident) and a payoff
