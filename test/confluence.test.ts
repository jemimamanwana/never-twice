import { extractConfluencePage } from '../src/ingest/confluence';
import { pageByTitle, seedPages } from './fixtures/seed';

const extract = (prefix: string, mapped = false) => extractConfluencePage(pageByTitle(prefix, mapped));

describe('ADR pages with decision macros', () => {
  const adr7 = extract('ADR-007');

  it('extracts each decision item with high confidence', () => {
    expect(adr7).toHaveLength(2);
    expect(adr7.every((c) => c.kind === 'decision' && c.confidence === 0.95)).toBe(true);
  });

  it('uses the ADR title for the first decision and the content date, not page createdAt', () => {
    expect(adr7[0].title).toBe('No client-side automatic payment retries');
    expect(adr7[0].decidedAt.slice(0, 10)).toBe('2026-03-14');
    expect(adr7[0].docRef).toBe('ADR-007');
  });

  it('attaches rationale, components, space scope and a source receipt', () => {
    expect(adr7[0].rationale).toMatch(/duplicate charges/);
    expect(adr7[0].scope).toEqual({ projectKeys: [], components: ['payments-gateway', 'mobile-app'], spaceKeys: ['KPENG'] });
    expect(adr7[0].source).toMatchObject({ type: 'confluence', title: 'ADR-007: No client-side automatic payment retries' });
    expect(adr7[0].source.url).toMatch(/^https:\/\/kopano\.atlassian\.net\/wiki\//);
    expect(adr7[0].source.id).toMatch(/^confluence:\d+#d/);
    expect(adr7[0].tags).toEqual(expect.arrayContaining(['retry', 'payment', 'adr-007', 'payments-gateway']));
  });

  it('names deciders when they are plain text, and uses account ids when mentioned', () => {
    expect(adr7[0].deciderNames).toEqual(['Thandi Mokoena', 'Kagiso Dube']);
    expect(adr7[0].decidedBy).toEqual(['acc-seed']); // no accounts mapped: falls back to the page author
    expect(extract('ADR-007', true)[0].decidedBy).toEqual(['acc-thandi', 'acc-kagiso']);
  });

  it('records a partial supersession as a reference, without marking the older ADR superseded', () => {
    expect(extract('ADR-011').every((c) => c.status === undefined)).toBe(true);
    expect(extract('ADR-015')[0].supersedesRef).toEqual({ doc: 'ADR-011', quote: 'All ledger reads go to the primary' });
  });
});

describe('postmortems', () => {
  const inc12 = extract('Postmortem INC-12');

  it('turns "Lessons learned" into lessons carrying the root cause', () => {
    expect(inc12.map((c) => c.kind)).toEqual(['lesson', 'lesson', 'lesson']);
    expect(inc12.map((c) => c.statement)).toContain('Never retry a payment without an idempotency key. A timeout is an unknown outcome, not a failure.');
    expect(inc12[0].rationale).toBe('Root cause: automatic retry on timeout in the checkout client, without an idempotency key. The gateway treated each retry as a new charge.');
    expect(inc12[0].docRef).toBe('INC-12');
    expect(inc12[0].deciderNames).toEqual(['Thandi Mokoena']);
  });

  it('never mines the timeline or action items', () => {
    expect(inc12.some((c) => /09:49|Write ADR/.test(c.statement))).toBe(false);
  });
});

describe('prose decisions (no macro)', () => {
  it('finds "agreed" and "going forward" decisions and skips the Context section', () => {
    const adr12 = extract('ADR-012');
    expect(adr12.map((c) => c.statement)).toEqual(['SMS is used only for OTPs and payment receipts.', 'Marketing messages go by push or email, never SMS.']);
    expect(adr12.every((c) => c.confidence === 0.75)).toBe(true); // pattern 0.65 + ADR page bonus
  });

  it('uses people mentioned in the same paragraph as deciders when the page has no Deciders field', () => {
    expect(extract('ADR-012', true)[0].decidedBy).toEqual(['acc-amara']);
  });

  it('separates decisions from rules', () => {
    const adr13 = extract('ADR-013');
    expect(adr13.map((c) => [c.kind, c.statement])).toEqual([
      ['decision', 'Every behaviour change in the payments-gateway ships behind a feature flag, default off, with a named owner.'],
      ['constraint', 'Do not merge gateway changes without a kill switch.'],
    ]);
  });

  it('extracts from meeting notes', () => {
    const notes = extract('Meeting notes 2026-06-10').map((c) => c.statement);
    expect(notes).toEqual(['Checkout must not call partner APIs synchronously.', 'We will not allow non-TLS partner endpoints in any environment.']);
  });
});

describe('noise and determinism', () => {
  it('extracts nothing from a page where nothing was decided', () => {
    expect(extract('Dashboard refresh')).toEqual([]);
  });

  it('is deterministic: same page, same candidates and hashes', () => {
    expect(extract('ADR-009')).toEqual(extract('ADR-009'));
  });

  it('gives every candidate a unique fragment id across the seed space', () => {
    const ids = seedPages().flatMap((p) => extractConfluencePage(p)).map((c) => c.source.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(25);
  });
});
