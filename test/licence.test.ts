// Codegeist rule: judges install from the installation link with no licence, so nothing may be gated
// on one. Fails if licence checks appear in app code or the manifests (see CLAUDE.md §1, Bonus 4).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname, '..');
const GATING = /appIsLicensed|context\.license|\blicense\??\.(isActive|active)\b|licenseOverride|isLicensed/i;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (f === 'node_modules' || f === 'build' || f === 'dist') return [];
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx|js|mjs|cjs)$/.test(f) ? [p] : [];
  });
}

it('no licence gating in app code or manifests', () => {
  const sources = [
    ...files(join(ROOT, 'src')), ...files(join(ROOT, 'apps', 'bitbucket', 'src')),
    ...['panel', 'hq', 'timeline'].flatMap((d) => files(join(ROOT, 'static', d, 'src'))),
    join(ROOT, 'manifest.yml'), join(ROOT, 'apps', 'bitbucket', 'manifest.yml'),
  ];
  const hits = sources.filter((f) => GATING.test(readFileSync(f, 'utf8')));
  expect(hits).toEqual([]);
});
