import { docRefs, issueKeys, parseDate, shortTitle, stem, tokenize, topTerms } from '../src/shared/text';

describe('tokenize', () => {
  it('lowercases, drops stopwords and numbers, and stems plurals so retries meets retry', () => {
    expect(tokenize('We do NOT retry the 3 failed payments')).toEqual(['retry', 'fail', 'payment']);
    expect(tokenize('retries')).toEqual(tokenize('retry'));
    expect(tokenize('charges')).toEqual(tokenize('charge'));
  });

  it('splits on punctuation and hyphens and strips accents', () => {
    expect(tokenize('payments-gateway HMAC-SHA256 café')).toEqual(['payment', 'gateway', 'hmac', 'sha256', 'cafe']);
  });

  it('stems conservatively', () => {
    expect(stem('webhooks')).toBe('webhook');
    expect(stem('process')).toBe('process');
    expect(stem('agreed')).toBe('agreed'); // -eed is not a past tense ending to strip
    expect(stem('batches')).toBe('batch');
  });
});

describe('references', () => {
  it('finds ADR and INC refs, normalised and de-duplicated', () => {
    expect(docRefs('see adr-7, ADR-007 and INC-12; also ADR-007')).toEqual(['ADR-7', 'ADR-007', 'INC-12']);
  });

  it('finds Jira keys but not ADR/INC/SEV/ISO-style refs', () => {
    expect(issueKeys('Fixes PAY-12 and PAY-3 (ADR-007, INC-12, SEV-1, ISO-4217)')).toEqual(['PAY-12', 'PAY-3']);
  });
});

describe('parseDate', () => {
  it.each([
    ['14 Mar 2026', '2026-03-14'],
    ['Date: 2 March 2026', '2026-03-02'],
    ['March 14, 2026', '2026-03-14'],
    ['2026-04-22', '2026-04-22'],
  ])('parses %s', (input, iso) => {
    expect(parseDate(input)?.slice(0, 10)).toBe(iso);
  });

  it('rejects impossible or missing dates', () => {
    expect(parseDate('31 Feb 2026')).toBeUndefined();
    expect(parseDate('sometime soon')).toBeUndefined();
    expect(parseDate('14 Foo 2026')).toBeUndefined();
  });
});

describe('titles and terms', () => {
  it('shortTitle takes the first clause and trims at a word boundary', () => {
    expect(shortTitle('Refund batches are capped at 500. Run at night.')).toBe('Refund batches are capped at 500');
    const long = shortTitle('Every behaviour change in the payments-gateway ships behind a feature flag, default off, with a named owner.');
    expect(long.length).toBeLessThanOrEqual(81);
    expect(long.endsWith('…')).toBe(true);
  });

  it('topTerms ranks by frequency, then alphabetically', () => {
    expect(topTerms('retry retry webhook payment payment payment', 2)).toEqual(['payment', 'retry']);
  });
});
