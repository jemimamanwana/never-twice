# Held-out eval

Ten work items written by someone who didn't tune the engine, and never shown to it while tuning.
Results are reported separately from the seed eval (`npm run eval`), which the engine was tuned on.

**Rule:** the engine's code and thresholds were frozen before these cases were written. If a case
fails, the README reports the failure; nobody changes the engine to make a held-out case pass.

## Format

One JSON file per case (or a JSON array in one file), in this folder:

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

## Run

```sh
npm run eval:heldout              # totals only, so the person running it doesn't read the cases
npm run eval:heldout -- --verbose # per-case table, once the numbers are recorded
```
