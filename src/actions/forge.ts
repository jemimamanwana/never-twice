// Rovo action handlers (manifest `action` modules). Each receives (payload, context): the payload
// holds the inputs the agent extracted (untrusted: LLM-filled) plus the product context; the user's
// accountId comes from the invocation context, never from inputs.
import api, { route } from '@forge/api';
import { forgeClient } from '../forge/client';
import { commentsAsUser, issueAsUser, userVisibility } from '../forge/asUser';
import { ledgerStore, loadApprovers, loadProtectedPaths, loadSettings, makeEngineDeps, withIndexing } from '../forge/app';
import { checkDiffAction as checkDiff } from './diff';
import { twgFor } from '../forge/twg';
import { adrWriterAsUser } from '../forge/adr';
import { publishAdr } from '../adr/publish';
import { ActionError, checkPrecedent, explainWhy, recordDecision, searchDecisions, whoKnows, type ActionDeps } from './core';

async function deps(context?: any): Promise<ActionDeps> {
  const { twg, cloudId } = twgFor(context);
  return {
    engine: makeEngineDeps(), ledger: ledgerStore(), settings: await loadSettings(),
    visible: userVisibility(), getIssue: issueAsUser, getComments: commentsAsUser, twg, cloudId,
  };
}

const accountIdOf = (context: any): string | undefined => context?.principal?.accountId ?? context?.accountId;

/** The issue in view when the agent is used from an issue, if the agent didn't pass one. */
const contextIssue = (payload: any): string | undefined => {
  const k = payload?.context?.jira?.issueKey;
  return typeof k === 'string' ? k : undefined;
};

/**
 * Expected problems (bad input, no access) go back to the agent as a sentence it can relay;
 * anything else is logged and reported without internals.
 */
async function run(name: string, fn: () => Promise<unknown>) {
  const t0 = Date.now();
  try {
    const out = await fn();
    // Duration only, never inputs or results: they can carry what the user typed.
    console.log(`action ${name}`, `ms=${Date.now() - t0}`);
    return out;
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    console.error(`${name} failed`, e);
    return { error: 'Never Twice could not complete that just now. Try again in a moment.' };
  }
}

export const searchDecisionsAction = (payload: any) => run('search-decisions', async () => searchDecisions(payload ?? {}, await deps()));

export const checkPrecedentAction = (payload: any, context: any) =>
  run('check-precedent', async () => {
    const issueKey = payload?.issueKey || (payload?.text ? undefined : contextIssue(payload));
    return checkPrecedent({ issueKey, text: payload?.text }, await deps(context));
  });

export const recordDecisionAction = (payload: any, context: any) =>
  run('record-decision', async () => {
    const accountId = accountIdOf(context);
    if (!accountId) throw new ActionError('Recording a decision needs a signed-in user.');
    const me = await api.asUser().requestJira(route`/rest/api/3/myself`);
    const displayName = me.ok ? (await me.json()).displayName : undefined;
    const siteUrl = await forgeClient().siteUrl();
    return withIndexing((ledger) =>
      recordDecision(
        { ...payload, issueKey: payload?.issueKey || contextIssue(payload) },
        {
          ledger, getIssue: issueAsUser, siteUrl,
          publish: (d) => publishAdr(d, { ledger, writer: adrWriterAsUser(siteUrl), known: () => ledgerStore().listAll() }),
        },
        { accountId, displayName },
      ),
    );
  });

export const checkDiffAction = (payload: any) =>
  run('check-diff', async () => checkDiff({ diff: payload?.diff }, {
    all: () => ledgerStore().listAll(), visible: userVisibility(),
    approvers: await loadApprovers(), protectedPaths: await loadProtectedPaths(), site: await forgeClient().siteUrl(),
  }));

export const explainWhyAction = (payload: any, context: any) => run('explain-why', async () => explainWhy(payload ?? {}, await deps(context)));

export const whoKnowsAction = (payload: any, context: any) => run('who-knows', async () => whoKnows(payload ?? {}, await deps(context)));
