# Privacy policy: Never Twice

_Last updated: 20 December 2026_

This policy covers the Never Twice app for Jira and Confluence and the companion app Never Twice for
Bitbucket ("the apps"), provided by VENDOR_NAME ("we"). Contact: SUPPORT_EMAIL.

## The short version

The apps run entirely on Atlassian's Forge platform. They store what they need in Forge storage on
Atlassian's infrastructure, inside your Atlassian site. We don't send your data anywhere else, we don't
run our own servers, and we can't see your data.

## What the apps read

- Confluence pages in the spaces an admin chooses (by default, one space), to find decisions and incident lessons.
- Jira work items and comments in the projects an admin chooses, to find decisions and to check new work.
- In Bitbucket: the pull request diff, its approvals, and the guardrails file in the repository.
- When someone asks, Atlassian Teamwork Graph, as that person, for related work, people and goals.

Projects and spaces outside the admin's chosen scope are never read.

## What the apps store

In Forge storage, per installation:

- Extracted decision and lesson text, with a link to its source page or work item and a short excerpt.
- Atlassian account IDs and display names of the people who made a decision, own an incident guardrail, act on an alert, or are named as approvers.
- Alerts on work items, their state, and the reasons people write when they acknowledge, override or sign off.
- An activity log of those actions, kept for the evidence trail.
- App settings (thresholds, scope, approvers, protected paths).

The apps also write into your Atlassian products when they work: a read-only *Repeat risk* field and
comments on Jira work items, ADR pages in Confluence when someone records a decision, and comments on
Bitbucket pull requests.

## What the apps don't do

- No external network calls. The apps are eligible for Atlassian's Runs on Atlassian programme.
- No analytics, tracking, advertising or selling of data.
- No external AI services. The Rovo agent runs inside Atlassian Rovo under your organisation's Rovo settings.

## Who can see the data

People see only what Atlassian lets them see: every answer, panel and evidence pack is filtered by the
viewer's own permissions on the source pages and work items. Settings are limited to Jira administrators.
We, the vendor, have no access to your installation's storage.

## Logs

The apps write operational logs to the Forge platform: timings, issue keys, counts and errors. They don't
log the text people type. We may see these logs through Atlassian's developer tools when diagnosing a
problem you report.

## Retention and deletion

Data stays in Forge storage while the app is installed. An admin can clear the demo company at any time
from Never Twice settings. When the app is uninstalled, its Forge storage is handled under Atlassian's
Forge data retention rules. To ask about deletion, contact SUPPORT_EMAIL.

## Your rights

Your organisation's Atlassian admin controls the data. For a question or request about personal data the
apps hold, contact SUPPORT_EMAIL and we'll help your admin find and remove it.

## Changes

We'll update this page when the apps change what they read or store, and change the date at the top.
