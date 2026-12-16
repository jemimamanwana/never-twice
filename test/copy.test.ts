// One voice: the README and the agent prompt quote src/shared/copy.ts, and must not drift from it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HOUSE_RULES, VOICE, actions, panel, selfSignoffError, signoffAsk } from '../src/shared/copy';

const read = (...p: string[]) => readFileSync(join(__dirname, '..', ...p), 'utf8');
const between = (s: string, tag: string) => s.slice(s.indexOf(`<!-- ${tag}:start -->`) + `<!-- ${tag}:start -->`.length, s.indexOf(`<!-- ${tag}:end -->`)).trim();

it('the README lists the house rules exactly, in order', () => {
  const listed = between(read('README.md'), 'house-rules').split('\n').map((l) => l.replace(/^\d+\.\s*/, '').trim());
  expect(listed).toEqual([...HOUSE_RULES]);
});

it('the README and the agent prompt carry the voice word for word', () => {
  expect(between(read('README.md'), 'voice')).toBe(VOICE);
  expect(read('resources', 'agent', 'prompt.txt')).toContain(`Voice: ${VOICE}`);
});

it('the agent prompt states the sign-off house rule as written', () => {
  expect(read('resources', 'agent', 'prompt.txt')).toContain(HOUSE_RULES[1]);
});

it('the voice never shouts, and names the incident', () => {
  const all = [VOICE, ...HOUSE_RULES, ...Object.values(panel).map((v) => (typeof v === 'function' ? v('PAY') : v)),
    actions.failed, actions.nothingFound('PAY-41'), actions.outOfScope('HR-7'), actions.agentCantSignOff('INC-12'),
    selfSignoffError('INC-12', true), selfSignoffError('INC-12', false), signoffAsk('INC-12', 'PAY-41')];
  for (const s of all) expect(s).not.toMatch(/!|\b(oops|whoops|uh-oh)\b/i);
  expect(actions.agentCantSignOff('INC-12')).toContain('INC-12');
  expect(selfSignoffError('INC-12', true)).toContain('INC-12');
});
