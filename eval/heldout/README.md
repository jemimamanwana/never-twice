# Held-out eval

Ten work items written by someone who didn't tune the engine, and never shown to it while tuning.
Results are reported separately from the seed eval (`npm run eval`), which the engine was tuned on.

**Rule:** the engine's code and thresholds were frozen before these cases were written. If a case
fails, the README reports the failure; nobody changes the engine to make a held-out case pass.

## Format

The quickest way: copy `eval/heldout.template.json` to `eval/heldout.json` and replace every
`WRITE: …` value (the runner refuses a case that still has one). The template has 6 should-alert and
4 shouldn't-alert skeletons; change the split if you like. In `expect.types`, keep only the types you
would accept as a hit.

You can also put one JSON file per case (or a JSON array in one file) in this folder:

```json
{
  "id": "h01",
  "summary": "Retry declined refunds from the mobile app",
  "description": "When the refund call fails, try again a few times before showing an error.",
  "component": "mobile-app",
  "shouldAlert": true,
  "expect": { "ref": "ADR-007", "types": ["conflict", "repeat-incident"] }
}
```

- `component`: one of `payments-gateway`, `ledger`, `notifications`, `mobile-app`.
- `shouldAlert: true` → a hit only if the expected precedent fires with one of the expected types.
  `expect.ref` is the document (`ADR-007`, `INC-12`) or the Jira key of a thread decision (`PAY-1`).
  `expect.statement` (a substring of the precedent's statement, case-insensitive) can be used instead.
- `shouldAlert: false` → a false positive if *any* alert fires.

### Refs a case can expect

Active guardrails in the demo ledger (kind: one of its statements). A ref is the document, so
`ADR-007` covers every statement on that page.

| Ref | What it is |
|---|---|
| INC-12 | lesson: duplicate card charges after gateway timeouts (sev-1) |
| INC-19 | lesson: customers received the same push 4 times |
| ADR-003 | decision: store money as integer minor units |
| ADR-005 | decision: saved cards use gateway tokens only |
| ADR-007 | decision: retries only server-side, through the gateway, with the same idempotency key |
| ADR-009 | decision: no unsigned webhooks from any partner |
| ADR-011 | decision: Postgres over MongoDB for the ledger (partly superseded by ADR-015) |
| ADR-012 | decision: marketing messages by push or email, never SMS |
| ADR-013 | constraint: no gateway change without a kill switch |
| ADR-015 | decision: balance checks still read from the primary; reporting from a replica |
| PAY-2 | thread decision: requests without an Idempotency-Key are rejected with 400 |
| PAY-7 | thread decision: no unsigned webhooks, even for pilots |
| PAY-12 | thread decision: cap batches at 500, run outside business hours |
| PAY-15, PAY-16 | thread decisions: ledger stays in Postgres; reporting reads go to a replica |
| PAY-18 | thread constraint: money is integer minor units, never floats |
| PAY-26 | thread decision: SMS is transactional only |

Two page-only statements have no ref: refund jobs run outside 08:00–20:00 SAST, and no non-TLS
partner endpoints. Use `expect.statement` (a phrase from the statement) for those.

## Run

```sh
npm run eval:heldout              # totals only, so the person running it doesn't read the cases
npm run eval:heldout -- --verbose # per-case table, once the numbers are recorded
```
