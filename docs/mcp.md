# Ask Never Twice from Claude Code, Cursor or any MCP client

Never Twice exposes its five tools through a Forge `rovo:mcp` server, so a developer can ask "would adding a retry repeat a past incident?" from the IDE, before writing the code. This uses Atlassian's third-party MCP client support, which is in **Preview**.

Endpoint:

```
https://mcp.atlassian.com/forge/49ec543c-db12-4350-9342-3e4c98f3365a
```

That's the UUID part of `app.id` in `manifest.yml`. It's the same for every site the app is installed on: you pick the site when you sign in.

## 1. Turn the tools on (site or org admin, once per site)

External MCP access is off by default.

1. Open **Atlassian Administration** (admin.atlassian.com) and choose your organization.
2. Go to **Apps → Sites →** *your site* **→ Connected apps**.
3. Select **Never Twice** and open its app details.
4. Turn on the tools to expose: `search-decisions`, `check-precedent`, `explain-why`, `who-knows`, and `record-decision` if developers should be able to record decisions from the IDE.

<!-- Screenshot: docs/img/mcp-admin-connected-apps.png (Connected apps list with Never Twice) -->
<!-- Screenshot: docs/img/mcp-admin-tools.png (Never Twice app details, tools switched on) -->

## 2. Connect your client

**Claude Code**

```sh
claude mcp add --transport http never-twice https://mcp.atlassian.com/forge/49ec543c-db12-4350-9342-3e4c98f3365a
```

Then run `/mcp` in a session, choose **never-twice**, and sign in.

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

The first connection opens an OAuth 2.1 consent screen. Pick the site (only sites where Never Twice is installed and the admin turned the tools on are listed), review the scopes and tools, and approve.

<!-- Screenshot: docs/img/mcp-consent.png -->

## 4. Try it

- "Before I implement this: has the team decided anything about payment retries?" → `search-decisions` / `check-precedent`, citing ADR-007 and INC-12.
- "Check this plan against past decisions: accept unsigned webhooks from partner X during the pilot." → conflict with ADR-009.
- "Why did we pick Postgres for the ledger?" → `explain-why`: ADR-011, then ADR-015's read replicas.
- "Who knows about webhooks?" → `who-knows`.

<!-- Screenshot: docs/img/mcp-claude-code.png (Claude Code answering the retry question with sources) -->

## Permissions

Tools run as the person who signed in. Every answer is filtered to the Confluence pages and Jira issues that person can open, the same as in the Jira panel and the Rovo agent. `record-decision` records the decision under their name.

## Troubleshooting

- **The site isn't listed at sign-in:** the admin hasn't turned the tools on for that site (step 1), or the app isn't installed there.
- **A tool is missing:** it's switched off in the app details in Connected apps.
- **"Couldn't open PAY-41":** the signed-in account can't see that issue.
