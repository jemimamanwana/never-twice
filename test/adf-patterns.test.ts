import { fields, flatten, plainText } from '../src/ingest/adf';
import { classifySentence, cleanStatement, splitSentences } from '../src/ingest/patterns';

const t = (text: string) => ({ type: 'text', text });
const para = (...content: any[]) => ({ type: 'paragraph', content });
const doc = (...content: any[]) => ({ type: 'doc', version: 1, content });

describe('flatten', () => {
  const d = doc(
    para(t('Status: '), t('Accepted')),
    { type: 'heading', attrs: { level: 2 }, content: [t('Decision')] },
    { type: 'decisionList', content: [{ type: 'decisionItem', attrs: { localId: 'L1', state: 'DECIDED' }, content: [t('Use Postgres.')] }] },
    { type: 'heading', attrs: { level: 2 }, content: [t('Notes')] },
    { type: 'bulletList', content: [{ type: 'listItem', content: [para(t('Ask '), { type: 'mention', attrs: { id: 'acc-1', text: '@Thandi Mokoena' } })] }] },
    { type: 'codeBlock', content: [t('we decided: never run this')] },
  );

  it('tags blocks with their section and keeps decision localIds', () => {
    const blocks = flatten(d as any);
    expect(blocks.map((b) => [b.kind, b.section])).toEqual([
      ['paragraph', ''], ['heading', 'Decision'], ['decision', 'Decision'], ['heading', 'Notes'], ['listItem', 'Notes'],
    ]);
    expect(blocks[2].localId).toBe('L1');
  });

  it('renders mentions as names and records their account ids', () => {
    const item = flatten(d as any)[4];
    expect(item.text).toBe('Ask Thandi Mokoena');
    expect(item.mentions).toEqual([{ id: 'acc-1', name: 'Thandi Mokoena' }]);
  });

  it('ignores code blocks and tolerates empty docs', () => {
    expect(plainText(d as any)).not.toMatch(/never run this/);
    expect(flatten(null)).toEqual([]);
    expect(flatten(doc() as any)).toEqual([]);
  });

  it('reads Key: value fields, first occurrence wins', () => {
    const f = fields(flatten(doc(para(t('Date: 14 Mar 2026')), para(t('Date: 1 Jan 2020')), para(t('not a field'))) as any));
    expect(f.get('date')?.value).toBe('14 Mar 2026');
    expect(f.size).toBe(1);
  });
});

describe('classifySentence', () => {
  it.each([
    'We decided to drop MongoDB.',
    'The team agreed: SMS is transactional only.',
    'Going forward, checkout must not call partner APIs synchronously.',
    'From now on all reports read from the replica.',
    'ADR-011 already settled this: the ledger stays in Postgres.',
  ])('decision: %s', (s) => expect(classifySentence(s)?.kind).toBe('decision'));

  it.each([
    'Do not merge gateway changes without a kill switch.',
    'We will not allow non-TLS partner endpoints in any environment.',
    'Idempotency keys are required on every charge.',
  ])('constraint: %s', (s) => expect(classifySentence(s)?.kind).toBe('constraint'));

  it.each([
    'Nothing decided yet.',
    'This has not been decided.',
    'Owner TBD, we must pick one.',
    'Should we never retry?',
    'Bigger numbers on the revenue card.',
  ])('ignores: %s', (s) => expect(classifySentence(s)).toBeNull());
});

describe('cleanStatement', () => {
  it.each([
    ['We agreed in ADR-009: no unsigned webhooks, even for pilots.', 'No unsigned webhooks, even for pilots.'],
    ['In the review on 5 May, the team agreed: SMS is for OTPs only.', 'SMS is for OTPs only.'],
    ['After INC-12 we agreed that every change ships behind a flag.', 'Every change ships behind a flag.'],
    ['We decided: no client-side retries.', 'No client-side retries.'],
    ['Going forward reporting reads go to a replica.', 'Reporting reads go to a replica.'],
    ['Reminder: ADR-003, money is integer minor units.', 'Money is integer minor units.'],
    ['Decided in payments sync: cap batches at 500.', 'Cap batches at 500.'],
  ])('%s', (input, out) => expect(cleanStatement(input)).toBe(out));
});

it('splitSentences drops fragments too short to be a rule', () => {
  expect(splitSentences('No. We agreed in ADR-009: no unsigned webhooks. Done.')).toEqual(['We agreed in ADR-009: no unsigned webhooks.']);
});
