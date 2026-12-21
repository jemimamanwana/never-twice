# Never Twice for Bitbucket: install and enable

A separate Forge app (Forge apps can combine only Jira and Confluence). It blocks pull requests that
would repeat a past payments incident or break a guardrail, using the same checkers as the Jira app's
`check-diff` (`src/code/`). It makes no network calls outside Bitbucket: its rules come from
`.nevertwice/guardrails.json` on the branch the pull request merges into.

**Install links (production):**

- Jira + Confluence app, needed first for the guardrails: [Install Never Twice for Jira + Confluence](https://developer.atlassian.com/console/install/49ec543c-db12-4350-9342-3e4c98f3365a?signature=AYABeGPIXJUgzZJV530PrpAdmnAAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBkQzHxVPulGxjbUVUyttnKgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDA7mRZNqriBDOoyGvwIBEIA7henfLazPd0eBHzxAQdm%2B38NCDmrIkYXhzus2HF8YNQybQblgySuPgTKc56kEjRYT0NNF9tpHmsFlWfoAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgF0OTBU52Lk3EKw2O2HhsBAAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMv4jD%2FHdKGTBFyUaSAgEQgDs3tb%2FyaLntzP8Zv74mOcv9zzv7XcmhapG26Hg5PolW1O6SgVmOtWk21MScffAsdKGBm8V8T6UCcQyJ3QAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAXnq95lz1ATV59iGC%2B1A8woAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAyzD8r%2FPOFCBRAMOE4CARCAOy8u7632m4%2FPUcdHO%2BEDEmk3cnh9WMQ%2BXXsUO0MzOZhxlKiQ34UHfl9DIjUT1TrklOJw8TqGhXF0WYX9AgAAAAAMAAAQAAAAAAAAAAAAAAAAAApZlBVZtmNz1C07vXbEF4X%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKx7me3L3Bn1HEwOTSUY0oiP%2BGMz8LIK2y798BhjYaBujZRpwz4Pmj3dPd6rB6m3wV8HzdcvvfC4l4WajwPSDbl2kM%3D&product=jira&product=confluence)
- This Bitbucket app: [Install Never Twice for Bitbucket](https://developer.atlassian.com/console/install/45c77f88-e8b9-460f-a1a8-1619da820d99?signature=AYABeOrwuoSLTn2rod3rezExko0AAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBRTwR3Rr3bPA2pxbLoEpAPgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDP8BCVE0z5aveu5WrQIBEIA7c41q8hacwYJ1dsV2dzcHMIB%2B99Hi%2FmaqxTWh5RRB3IvSo2c8QKBteROU5QeU3BPCRQ8ia4q778cY8V4AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHepeZmnAfevDWlnMeRasz%2BAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMg6dmYskqYRjSxAa%2BAgEQgDtk%2BylXXHxk%2FvecTUwLZh907c9P5XOSFoaH9eKQJLpPjyv3UNKaVbwmEChu7ypTpp2GSYFYHOrwPW4MXwAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAd7fadgOgDqx90xUX3ycQ3UAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwLfXJreXf8AOu3qIwCARCAO3D8MQy0I2EmsCoSbSQvNY6801gDOtzn5HSq6ieBwWJYLsm1wgxi3H6qnFsyGbGnxCC3o%2B3TGKw65IG7AgAAAAAMAAAQAAAAAAAAAAAAAAAAABIQ%2FyAHtqrTgMkPugdaM%2Fv%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJ1exej%2BaCKy9nG%2BRXG999sjDnlFh4MUgBpssOU2CPwmtjJ4o%2Bd7b%2Bcoutjs1AZQ5wWyzLikfunbKncNXliLIoaHto%3D&product=bitbucket)

## 1. Export the guardrails from Jira

1. In Jira: **Settings (gear) → Apps → Never Twice settings**.
2. Optional: under **Who signs off sev-1 guardrails**, add approvers (e.g. Head of Payments). Their
   approval on a pull request is the sign-off. Use the same Atlassian accounts they use in Bitbucket.
3. Optional: under **Bitbucket merge check**, edit **Protected code paths** (default `**/ledger/**`).
4. Click **Export guardrails for Bitbucket**. Save the file (or copy it from the text box).

## 2. Commit the file to the target branch

Commit it as `.nevertwice/guardrails.json` on `main` (or whichever branch pull requests merge into).
The check reads it from the **target** branch only, so a pull request can't loosen its own rules.
Re-export and commit whenever guardrails or approvers change.

## 3. Install the app in your workspace

Open [Install Never Twice for Bitbucket](https://developer.atlassian.com/console/install/45c77f88-e8b9-460f-a1a8-1619da820d99?signature=AYABeOrwuoSLTn2rod3rezExko0AAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBRTwR3Rr3bPA2pxbLoEpAPgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDP8BCVE0z5aveu5WrQIBEIA7c41q8hacwYJ1dsV2dzcHMIB%2B99Hi%2FmaqxTWh5RRB3IvSo2c8QKBteROU5QeU3BPCRQ8ia4q778cY8V4AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHepeZmnAfevDWlnMeRasz%2BAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMg6dmYskqYRjSxAa%2BAgEQgDtk%2BylXXHxk%2FvecTUwLZh907c9P5XOSFoaH9eKQJLpPjyv3UNKaVbwmEChu7ypTpp2GSYFYHOrwPW4MXwAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAd7fadgOgDqx90xUX3ycQ3UAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwLfXJreXf8AOu3qIwCARCAO3D8MQy0I2EmsCoSbSQvNY6801gDOtzn5HSq6ieBwWJYLsm1wgxi3H6qnFsyGbGnxCC3o%2B3TGKw65IG7AgAAAAAMAAAQAAAAAAAAAAAAAAAAABIQ%2FyAHtqrTgMkPugdaM%2Fv%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJ1exej%2BaCKy9nG%2BRXG999sjDnlFh4MUgBpssOU2CPwmtjJ4o%2Bd7b%2Bcoutjs1AZQ5wWyzLikfunbKncNXliLIoaHto%3D&product=bitbucket), pick your Bitbucket workspace and approve.

Or, as a developer, from `apps/bitbucket/`:

```
npm install
forge deploy -e development
forge install -p Bitbucket -s <workspace-slug> -e development
```

## 4. Turn on the check (workspace admin, then repository admin)

1. **Workspace settings → Merge checks** (under *Workflow*): turn on **Custom merge checks**.
   Bitbucket requires this once per workspace before any Forge merge check can be configured.
2. **Repository settings → Merge checks** (or the same page at project or workspace level) →
   **Add check** → **Never Twice** → pick the target branch (e.g. `main`) → set it to **Required**
   so a failed check blocks the merge → **Save**.
3. **Repository settings → Branch restrictions** (or *Merge strategies*, depending on the plan) →
   for the target branch, turn on **Reset approvals when the source branch is modified**.
   Bitbucket approvals belong to the pull request, not a commit. Without this setting, an approver's
   sign-off on a fixed change would still count after someone pushes a new retry on top of it.

## 5. What people see

- On every push to a pull request the check runs. If the change breaks a guardrail it fails with,
  for example: *Blocked: This would repeat INC-12 (sev-1, duplicate charges to customers). Retry added
  around a payment call without an idempotency key in src/payments/charge.ts:6. Needs sign-off from
  Head of Payments.* It also leaves one comment per pushed commit with the impact last time, a link to
  the guardrail's source in Confluence or Jira, and links to Jira work named in the pull request.
- **Sign-off:** an approval from a listed approver (not the author) makes the check pass. The check
  re-runs when a reviewer approves, and again when someone clicks Merge.
- If the file is missing or unreadable, or the app itself fails, the check passes with a message:
  Never Twice never blocks work because of its own failure.

## Demo repository

`scripts/demo-repo.ts` creates the fictional `kopano-checkout` repo with the guardrails file on `main`
and two pull requests: one blocked (retry without an idempotency key) and one that passes (the same
retry with one idempotency key). See the header of the script for the `.env` values it needs.

```
npx tsx apps/bitbucket/scripts/demo-repo.ts --rules ~/Downloads/guardrails.json
```
