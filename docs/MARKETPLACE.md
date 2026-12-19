# Marketplace listing: Never Twice

Copy each field into the listing form in the Marketplace partner portal. Limits are the ones the form
showed at the time of writing; trim if the form says otherwise. Placeholders: `VENDOR_NAME`,
`SUPPORT_EMAIL`, `PRIVACY_URL`, `TERMS_URL`, `SUPPORT_URL`, `REPO_LINK_PLACEHOLDER`, `FILM_LINK_PLACEHOLDER`.

## Basics

- **App name:** Never Twice
- **Hosting:** Cloud (Forge). Runs on Atlassian.
- **Products:** Jira (required), Confluence
- **Category:** pick from the form's list; the closest fits are security/compliance and workflow
- **Pricing:** Paid, with the standard Marketplace free trial. (Apps that run in both Jira and Confluence can't be listed free.)
- **Licence gating:** none. Every feature works with or without a licence during Codegeist.

## Tagline (≤ 80 characters)

Stop payments work from repeating a past incident. Evidence, owner and sign-off.

## Summary (≤ 250 characters)

Never Twice turns your postmortems and decisions into live guardrails. When a Jira work item or a pull request would repeat a past payments incident or break a decision, it says so, blocks the transition until someone signs off, and keeps the evidence.

## Highlights (3)

1. **Catch the repeat before the code.** The Never Twice panel flags work that would repeat an incident (*This would repeat INC-12, sev-1, 1,312 customers charged twice*) or go against a decision, with the source, who decided and when.
2. **Gates with sign-off.** A Jira workflow validator and a Bitbucket merge check stop risky work until an approver signs off with a reason. Nobody signs off their own work.
3. **Evidence for audits.** HQ shows what each guardrail caught and every exception. Export an evidence pack with a SHA-256 an auditor can verify.

## Description

Payments teams already write the lesson down. The postmortem says "never retry a charge without an idempotency key"; the ADR says every webhook must be signed. Months later, under a deadline, the same mistake comes back, and customers are charged twice again.

Never Twice reads the postmortems, ADRs and decision threads already in your Confluence and Jira and keeps them as guardrails: the incident, its severity and impact, the owner, and what it rules out. Then it checks the work:

- **On every Jira work item**, as it's created and edited. Repeat incidents are shown first, then decision conflicts, each with a plain-English verdict and the receipts. A read-only *Repeat risk* field makes risky work searchable in JQL.
- **At the workflow**: work with an open repeat-incident or conflict alert can't move to In Progress or Done until it's acknowledged with a reason or overridden by a new decision. Approvers you name sign off sev-1 guardrails.
- **In chat and in the IDE**: the Never Twice Rovo agent answers "Would this repeat a past incident?", "Why do we sign webhooks?" and "Who signed off on this exception?". The same tools are available over MCP to Claude Code, Cursor and VS Code.
- **In HQ**: guardrails and what they caught, a timeline of every sign-off and override, and evidence packs for a guardrail or a date range. The Incident Desk dashboard gadget shows what needs attention today.

It speaks payments: duplicate charges, chargeback spikes, reconciliation breaks, retries without an idempotency key, webhook signature failures, settlement delays and PCI scope changes.

**Runs on Atlassian.** No data leaves Atlassian's platform. Retrieval is deterministic and explainable: no external AI service, no paid LLM calls. Answers only include pages and issues the person asking can open.

**Try it in minutes:** Never Twice settings → *Load the demo company* writes a fictional payments company (Kopano Pay) into an empty project and space, and *Clear demo* removes it again.

Bitbucket merge checks are a companion app, *Never Twice for Bitbucket*, listed separately.

## Screenshots (1840×900 or the size the form asks for; captions ≤ 100 characters)

1. `panel.png`: "A retry ticket would repeat INC-12. The incident first, then the decision it breaks."
2. `gate.png`: "The transition is blocked until someone with authority signs off, with a reason."
3. `signoff.png`: "Head of Payments overrides with a reason. A new decision and an ADR page are recorded."
4. `hq.png`: "HQ: every guardrail, what it caught, and an evidence pack for the auditor."
5. `rovo.png`: "Ask the agent who signed off. It answers from the record, with sources."
6. `desk.png`: "The Incident Desk: open repeat incidents and pending sign-offs on your dashboard."

## Icon

ICON_PLACEHOLDER: 144×144 PNG with a transparent background, legible at 16 px. Check the size the form asks for.

## Links

- **Documentation:** REPO_LINK_PLACEHOLDER (README)
- **Privacy policy:** PRIVACY_URL (from `PRIVACY.md`)
- **Terms of use / EULA:** TERMS_URL (from `TERMS.md`)
- **Support:** SUPPORT_URL, or SUPPORT_EMAIL
- **Video:** FILM_LINK_PLACEHOLDER

## Privacy and security tab

- **Data storage:** Forge storage (hosted by Atlassian). No external egress.
- **Data stored:** extracted decision and lesson text with source links, Atlassian account IDs and display names of deciders and approvers, alert states and sign-off reasons, the activity log, app settings.
- **Personal data:** Atlassian account IDs and display names. Before submitting, check the current Marketplace requirement for apps that store personal data (personal data reporting) and complete it.
- **Data residency:** follows Forge hosted storage.
- **Logging:** durations, issue keys and counts. Never the text people type.
- **Third parties:** none.

## Before you submit

- [ ] Vendor account with payment and billing details (required for paid apps)
- [ ] Production deploy (`forge deploy -e production`), and the listing points at the production app
- [ ] Pricing set, with the standard free trial
- [ ] PRIVACY.md and TERMS.md published at public URLs, with VENDOR_NAME and SUPPORT_EMAIL filled in
- [ ] Screenshots and icon uploaded
- [ ] Copy the review ticket link into SUBMISSION.md
