// The public replay swaps Node's crypto for static/hq/replay/crypto.ts. Ids, content hashes and evidence
// pack hashes must come out identical, or the replay wouldn't be the same engine.
import { createHash as node } from 'node:crypto';
import { createHash as replay } from '../static/hq/replay/crypto';

const samples = ['', 'abc', 'INC-12: never retry a charge without an idempotency key', 'R 418 920 — café ✓ 🧾', 'x'.repeat(55), 'y'.repeat(56), 'z'.repeat(64), 'w'.repeat(1000)];

it.each(['sha256', 'sha1'])('%s matches Node byte for byte', (alg) => {
  for (const s of samples) expect(replay(alg).update(s).digest('hex')).toBe(node(alg).update(s, 'utf8').digest('hex'));
});

it('hashes chained updates like one string', () => {
  expect(replay('sha256').update('a').update('b').digest('hex')).toBe(node('sha256').update('ab').digest('hex'));
});
