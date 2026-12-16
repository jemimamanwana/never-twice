# Ask Never Twice from Claude Code, Cursor or any MCP client

Never Twice exposes its seven tools through a Forge `rovo:mcp` server, so a developer can ask "would adding a retry repeat a past incident?" from the IDE, before writing the code, and check the diff before pushing it. This uses Atlassian's third-party MCP client support, which is in **Preview**.

Endpoint:

```
https://mcp.atlassian.com/forge/49ec543c-db12-4350-9342-3e4c98f3365a
```

That's the UUID part of `app.id` in `manifest.yml`. It's the same for every site the app is installed on: you pick the site when you sign in.

## The tools

They're the same `action` modules the Rovo agent uses (`manifest.yml`, `rovo:mcp` → `precedent-mcp`), so the IDE and Rovo give the same answers.

| Tool | What it answers | Writes? |
| --- | --- | --- |
| `check-precedent` | "Would this plan or issue repeat a past incident or break a guardrail?" Takes an issue key or a plain-text plan. Repeat incidents come first. | No |
| `check-diff` | "Does this diff break a payments guardrail?" Runs the same checkers as the Bitbucket merge check: retries without an idempotency key, unsigned webhooks, card numbers in logs, protected paths. | No |
| `search-decisions` | "Have we decided anything about webhooks?" | No |
| `explain-why` | "Why do we use Postgres for the ledger?" The decision chain, oldest first, superseded entries included. | No |
| `who-knows` | "Who knows about payment retries?" Ledger first; Teamwork Graph people are marked. | No |
| `prepare-evidence` | "Who signed off on the exception on PAY-41?" / "Evidence for ADR-007". A summary and a link to download the signed pack from Never Twice HQ. | No |
| `record-decision` | Records a decision (and an ADR page) under your name. | Yes |

## 1. Turn the tools on (site or org admin, once per site)

External MCP access is off by default, per installation.

1. Open **Atlassian Administration** (admin.atlassian.com) and choose your organization.
2. Go to **Apps → Sites →** *your site* **→ Connected apps**.
3. Select **Never Twice** and open its app details.
4. Under **Tools**, turn on the tools to expose. For the demo, turn on all seven. Leave `record-decision` off if developers shouldn't record decisions from the IDE.

<!-- Screenshot: docs/img/mcp-admin-connected-apps.png (Connected apps list with Never Twice) -->
<!-- Screenshot: docs/img/mcp-admin-tools.png (Never Twice app details, tools switched on) -->

## 2. Connect Claude Code

```sh
claude mcp add --transport http --scope user never-twice https://mcp.atlassian.com/forge/49ec543c-db12-4350-9342-3e4c98f3365a
```

`--scope user` makes the server available in every folder, which the recording script below needs. Use `--scope project` instead to share it with your team through the repo's `.mcp.json`.

**Cursor** (MCP settings → add server):

```json
{
  "mcpServers": {
    "never-twice": { "url": "https://mcp.atlassian.com/forge/49ec543c-db12-4350-9342-3e4c98f3365a" }
  }
}
```

**VS Code** (`mcp.json`):

```json
{
  "servers": {
    "never-twice": { "type": "http", "url": "https://mcp.atlassian.com/forge/49ec543c-db12-4350-9342-3e4c98f3365a" }
  }
}
```

**Clients without remote MCP support** can go through a local proxy: `npx -y mcp-remote https://mcp.atlassian.com/forge/49ec543c-db12-4350-9342-3e4c98f3365a`.

## 3. Sign in

1. Start `claude`, run `/mcp`, choose **never-twice** and **Authenticate**.
2. A browser window opens with Atlassian's OAuth 2.1 consent screen. Pick the site (only sites where Never Twice is installed **and** the admin turned the tools on are listed), review the scopes and tools, and approve.
3. Back in `/mcp`, **never-twice** shows as connected with its tools listed.

<!-- Screenshot: docs/img/mcp-consent.png -->

## 4. Try it

- "Add retry logic to the charge call." Expected, with the repo's `CLAUDE.md` asking for it (below): Claude Code calls `check-precedent` with its plan, gets the INC-12 repeat-incident warning, writes the retry with one idempotency key reused on every attempt, and runs `check-diff` before finishing. The recorded session below shows what actually happened.
- "Check this plan: accept unsigned webhooks from partner X during the pilot." → `check-precedent`: conflict with ADR-009.
- "Why did we pick Postgres for the ledger?" → `explain-why`: ADR-011, then ADR-015's read replicas.
- "Who signed off on the exception on PAY-41?" → `prepare-evidence`: the approver, role, date and reason.

The repo instruction that makes the check automatic is two lines in the payments repo's `CLAUDE.md`:

```md
- Before changing anything under src/payments, describe the planned change to check-precedent (as text) and follow what it says.
- Before you finish, run check-diff on your `git diff` and fix any finding.
```

## Recorded session

`node scripts/dev/mcp-session.mjs` runs a real Claude Code session in a fresh copy of the demo checkout repo (`apps/bitbucket/demo/main` plus the `CLAUDE.md` above). It sends the prompt below against the live MCP server and writes the transcript and timings here. It stops without writing anything if **never-twice** isn't connected, so what's below is always a real run. The raw event stream is saved next to this file in `docs/mcp-session/`.

<!-- session:start -->
_Not recorded yet. Complete steps 1–3, then run `node scripts/dev/mcp-session.mjs`._
<!-- session:end -->

## Permissions

Tools run as the person who signed in. Every answer is filtered to the Confluence pages and Jira issues that person can open, the same as in the Jira panel and the Rovo agent. `record-decision` records the decision under their name.

## Troubleshooting

- **The site isn't listed at sign-in:** the admin hasn't turned the tools on for that site (step 1), or the app isn't installed there.
- **A tool is missing:** it's switched off under Tools in the app details in Connected apps. Tools added in a later app version (`check-diff`, `prepare-evidence`) may need switching on separately.
- **`/mcp` shows "Failed to connect" with `InvalidHTTPResponse … oauth-authorization-server`:** a proxy or antivirus on this machine is changing HTTPS responses. Try another network, or the `mcp-remote` proxy above.
- **"Couldn't open PAY-41":** the signed-in account can't see that issue.
