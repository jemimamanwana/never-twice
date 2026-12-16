# AGENTS.md

House rules for coding agents (Claude Code, Cursor, Codex, Copilot) working in this repository.
People are welcome to read it too. `CLAUDE.md` is the full build spec; this file is the short list
an agent must not break.

## The product's house rules are code

They live in `src/shared/copy.ts` (`HOUSE_RULES`), and `test/house-rules.test.ts` holds one test
block per rule. Don't weaken a rule to make a feature or a test pass. If a rule has to change, change
`copy.ts`, the README list and the tests in the same commit, and say why in the commit message.

1. Nobody can override a sev-1 guardrail they caused or own (`authorize` in `src/signoff/policy.ts`).
2. The agent can't sign off. It can only ask someone who can. No Rovo action may override, acknowledge,
   dismiss or retire an incident guardrail (`recordDecision` in `src/actions/core.ts`).
3. Every override needs a reason, and it stays in the evidence trail for good. The activity log is
   append-only: never add an update or delete path to it.
4. A guardrail is retired only by a newer decision. It is never deleted (`retireGuardrail` in
   `src/ledger/ingest.ts`). "Clear demo" is the only exception, and only for what it loaded.
5. Out-of-scope projects are never read. Check scope **before** any request that reads an issue
   (`checkIssue`, `scopedIssueReader`, the resolvers in `src/index.ts`).
6. Never Twice never blocks work because of its own failure. The workflow validator and the merge
   check fail open, and they log the failure.

## Security rules

- Identity comes from the Forge invocation context (`req.context.accountId`, the action `context`),
  never from a payload. The issue a panel acts on comes from `context.extension.issue`.
- Anything shown to a person is filtered as that person (`api.asUser()`, `userVisibility`). Fail closed.
- Writes on an alert need Edit issues. Settings need the Jira Administer permission.
- No `external` egress in `manifest.yml`. The app must stay Runs on Atlassian.
- No licence gating anywhere (`test/licence.test.ts`). Judges install without a licence.
- Never log what a user typed. Log durations, ids and counts.

## Voice

All user-facing words come from `src/shared/copy.ts`. Calm, dry, specific: name the INC/ADR id and
the money, say what to do next, no exclamation marks, no emoji. `test/copy.test.ts` keeps the README
and the agent prompt in step.

## Don't break the demo

- ADR-007 and INC-12 must stay active in the seed data, and PAY-41 must still alert INC-12 first.
- Module keys, action keys, the `precedent` entity and `app.rovo.tag: prec` keep their old names on
  purpose. Never rename them, and never run `forge register` (the app id must not change).
- `eval/heldout/` cases are written by a person. Never open, tune on or edit them. Run
  `npm run eval:heldout` for totals only.

## Numbers

Every number in the README's evidence sections must come from `docs/evidence.json` or measured
timings (`npm run check:readme`). After an engine change, re-run `npm run evidence`, or
`test/backtest.test.ts` fails.

## Before you say "done"

```sh
npm run type-check && npm test && npm run test:ui && npm run eval
npm --prefix static/hq run type-check && npm --prefix static/hq run test:replay
bash scripts/dev/forge-env.sh lint
```

Make small commits with plain messages, and don't reformat files you didn't change.
