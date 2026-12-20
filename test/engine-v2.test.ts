// Engine v2: general fixes for the failure classes the frozen held-out set exposed (20 Dec 2026).
// Every example here is written for the rule it tests; none is a held-out case or paraphrases one.
// The held-out v1 cases are retired to test/heldout-v1.test.ts and are not a score.
import { judge, rulesOf, withoutCitations } from '../src/engine/classify';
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
