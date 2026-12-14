// Unified diff parsing (git diff, Bitbucket's /diff endpoint). Platform-free: the Jira app's
// check-diff action and the Bitbucket merge check both run on this.

export type DiffLine = { kind: 'add' | 'context'; line: number; text: string };
export type Hunk = { lines: DiffLine[] };
export type FileDiff = { path: string; hunks: Hunk[]; deleted?: true };

/** Added lines only, with their line numbers in the new file. */
export const addedLines = (f: FileDiff) => f.hunks.flatMap((h) => h.lines.filter((l) => l.kind === 'add'));
/** Everything visible in the new file version (added + unchanged context): what we know of the file. */
export const visibleLines = (f: FileDiff) => f.hunks.flatMap((h) => h.lines);

const HUNK = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/** Strips git's a/ b/ prefixes and quoting. /dev/null means the file doesn't exist on that side. */
function pathOf(raw: string): string | null {
  let p = raw.trim().replace(/\t.*$/, '');
  if (p.startsWith('"') && p.endsWith('"')) p = p.slice(1, -1);
  if (p === '/dev/null') return null;
  return p.replace(/^[ab]\//, '');
}

export function parseDiff(text: string): FileDiff[] {
  const files: FileDiff[] = [];
  let file: FileDiff | null = null;
  let hunk: Hunk | null = null;
  let next = 0;
  let oldPath: string | null = null;
  for (const raw of text.replace(/\r\n/g, '\n').split('\n')) {
    if (raw.startsWith('diff --git ')) {
      file = null; hunk = null; oldPath = null;
      continue;
    }
    if (raw.startsWith('--- ') && !hunk) {
      oldPath = pathOf(raw.slice(4));
      continue;
    }
    if (raw.startsWith('+++ ') && !hunk) {
      const p = pathOf(raw.slice(4));
      file = p ? { path: p, hunks: [] } : { path: oldPath ?? 'unknown', hunks: [], deleted: true };
      files.push(file);
      continue;
    }
    const m = HUNK.exec(raw);
    if (m && file) {
      hunk = { lines: [] };
      file.hunks.push(hunk);
      next = Number(m[1]);
      continue;
    }
    if (!hunk || !file) continue;
    if (raw.startsWith('+')) hunk.lines.push({ kind: 'add', line: next++, text: raw.slice(1) });
    else if (raw.startsWith(' ')) hunk.lines.push({ kind: 'context', line: next++, text: raw.slice(1) });
    else if (raw.startsWith('-') || raw.startsWith('\\')) continue; // removed lines don't exist in the new file
    else if (raw === '') continue;
    else hunk = null; // anything else ends the hunk (next file header follows)
  }
  return files.filter((f) => !f.deleted);
}
