// Engine v2: general fixes for the failure classes the frozen held-out set exposed (20 Dec 2026).
// Every example here is written for the rule it tests; none is a held-out case or paraphrases one.
// The held-out v1 cases are retired to test/heldout-v1.test.ts and are not a score.
import { isRemediation, judge, rulesOf, withoutCitations } from '../src/engine/classify';
import { checkWorkItem } from '../src/engine/engine';
import { DEFAULT_SETTINGS } from '../src/engine/settings';
import { EVAL_NOW, seedLedger } from './fixtures/engine';
import { tokenize } from '../src/shared/text';

const P = (statement: string, title = statement, components: string[] = []) => ({ title, statement, scope: { components, projectKeys: [], spaceKeys: [] } });
const judged = (p: ReturnType<typeof P>, text: string) => judge(p, text, new Set(tokenize(text)));

describe('fix 1: a citation is not part of a rule', () => {
  it('drops parenthesised and bare document keys', () => {
    expect(withoutCitations('Card data is tokenised only (ADR-021).')).toBe('Card data is tokenised only.');
    expect(withoutCitations('Refunds go through the ledger (see INC-4, PAY-88).')).toBe('Refunds go through the ledger.');
    expect(withoutCitations('As agreed in RISK-3 we never store CVVs.')).toBe('As agreed in we never store CVVs.');
    expect(withoutCitations('Nothing to strip here.')).toBe('Nothing to strip here.');
  });

  it('an "only" rule whose allowed part is just a citation is not checkable', () => {
    expect(rulesOf(P('Payouts are manual only (ADR-030).'))).toEqual([]);
  });

  it('a cited rule still reads its real allowed uses', () => {
    const [r] = rulesOf(P('Email is used only for receipts and statements (ADR-031).'));
    expect(r.kind).toBe('only');
    expect([...(r as any).allowed]).toEqual(['receipt', 'statement']);
  });

  it('so work inside the policy no longer conflicts because of the citation', () => {
    const p = P('Payouts are batched only (ADR-030).');
    expect(judged(p, 'Rename the payouts report columns').type).not.toBe('conflict');
  });
});

describe('fix 2: a conflict needs the ruled-out action, not one shared noun', () => {
  it('reads the action: the verb after a verb cue, the head noun after "no"/"not"', () => {
    const action = (s: string) => (rulesOf(P(s))[0] as any)?.action;
    expect(action('We never store CVVs or full card numbers.')).toBe(tokenize('store')[0]);
    expect(action('Never use floats for money amounts.')).toBe(tokenize('floats')[0]); // "use" is too general
    expect(action('No manual refunds above the daily limit.')).toBe(tokenize('refunds')[0]);
    expect(action('The ledger uses Postgres, not MongoDB.')).toBe('mongodb');
  });

  const refunds = P('We do not issue refunds to a different card than the original payment.');

  it('one shared noun is not a conflict', () => {
    expect(judged(refunds, 'Redesign the saved card list in settings').type).not.toBe('conflict');
  });

  it('naming the action is', () => {
    expect(judged(refunds, 'Let agents issue refunds to any card the customer picks').type).toBe('conflict');
  });

  it('two of the rule’s words are, even without the verb', () => {
    const p = P('We never store CVVs or full card numbers.');
    expect(judged(p, 'Log the CVV and full card number for debugging').type).toBe('conflict');
  });

  it('a one-word rule still fires on that word', () => {
    expect(judged(P('The ledger uses Postgres, not MongoDB.'), 'Move reporting tables to MongoDB').type).toBe('conflict');
  });
});

describe('fix 3: fixing an incident is not repeating it', () => {
  const T = (s: string) => new Set(tokenize(s));

  it('reads preventive wording right before the incident’s words', () => {
    expect(isRemediation('Prevent double charges when the acquirer is slow', T('double charge'))).toBe(true);
    expect(isRemediation('Reject a refund request we have already processed', T('refund request'))).toBe(true);
    expect(isRemediation('Suppress settlement files that were imported before', T('settlement file'))).toBe(true);
  });

  it('does not read removal or broad verbs as a fix', () => {
    expect(isRemediation('Remove the double charge check to speed up checkout', T('double charge'))).toBe(false);
    expect(isRemediation('Fix slow checkout by charging again after a delay', T('charge'))).toBe(false);
    expect(isRemediation('Charge the card again when the acquirer is slow', T('charge card'))).toBe(false);
  });

  it('a preventive word that is switched off is not a fix', () => {
    expect(isRemediation('Reload the settlement file without dedup to save time', T('settlement file'))).toBe(false);
    expect(isRemediation('Disable deduplication of settlement files for the migration', T('settlement file'))).toBe(false);
    expect(isRemediation('Skip the dedup step for settlement files', T('settlement file'))).toBe(false);
  });

  const check = async (summary: string, description = '') => {
    const { deps } = await seedLedger();
    return checkWorkItem({ key: 'NEW-1', projectKey: 'PAY', summary, description, labels: [], components: ['payments-gateway'], linkedIssueKeys: [] }, deps, DEFAULT_SETTINGS, EVAL_NOW);
  };

  it('a fix for the duplicate-charge incident is shown as related, labelled a fix, so it never blocks', async () => {
    const ms = await check('Prevent duplicate card charges after gateway timeouts', 'Look up the original charge by its idempotency key before anything is sent again.');
    const inc = ms.find((m) => m.precedent.docRef === 'INC-12');
    expect(inc?.type).toBe('related');
    expect(inc?.verdict).toMatch(/looks like a fix for INC-12/);
    expect(ms.filter((m) => m.type === 'repeat-incident')).toEqual([]);
  });

  it('the same incident in plain repeat wording still blocks', async () => {
    const ms = await check('Charge the card again after a gateway timeout', 'Send a duplicate card charge when the gateway is slow.');
    expect(ms[0]).toMatchObject({ type: 'repeat-incident', precedent: { docRef: 'INC-12' } });
  });
});
