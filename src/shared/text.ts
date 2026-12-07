// Tokenisation shared by extractors (tags) and the BM25 engine.
// Must stay deterministic: index and query have to tokenise identically.

const STOP = new Set(
  ('a an and are as at be been but by can do does for from has have if in into is it its of on or our so ' +
    'such that the their then there these they this to was we were will with without any all also only ' +
    'each every per via us you your not no use used using must should would could may might going forward ' +
    'decided agreed decision team now new one two after before when which who what than more most ' +
    'during including even ever still yet until within through about over under again just very too how why where')
    .split(' '),
);

/** Light suffix stripping. Deliberately conservative so "retries"/"retry" and "charges"/"charge" meet. */
export function stem(w: string): string {
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith('ed') && !w.endsWith('eed')) return w.slice(0, -2);
  if (w.length > 4 && w.endsWith('es') && /(sh|ch|x|ss)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

/** Tokens plus the word they came from, so reasons can quote the issue's own wording ("timeouts", not the stem). */
export function tokenizeSurface(text: string): { stem: string; word: string }[] {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1 && !STOP.has(w) && !/^\d+$/.test(w))
    .map((word) => ({ stem: stem(word), word }));
}

export function tokenize(text: string): string[] {
  return tokenizeSurface(text).map((t) => t.stem);
}

/** Document references like ADR-007 / INC-12, normalised to upper case. */
export function docRefs(text: string): string[] {
  return [...new Set([...text.matchAll(/\b(ADR|INC)-(\d+)\b/gi)].map((m) => `${m[1].toUpperCase()}-${m[2]}`))];
}

export function issueKeys(text: string): string[] {
  return [...new Set([...text.matchAll(/\b([A-Z][A-Z0-9]{1,9}-\d+)\b/g)].map((m) => m[1]))].filter(
    (k) => !/^(ADR|INC|SEV|ISO|PCI)-/.test(k),
  );
}

export function topTerms(text: string, n: number): string[] {
  const counts = new Map<string, number>();
  for (const t of tokenize(text)) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n).map(([t]) => t);
}

/** Short human title from a statement: first clause, max ~80 chars, no trailing period. */
export function shortTitle(statement: string, max = 80): string {
  const first = statement.split(/(?<=[.;:])\s/)[0].replace(/[.;:]$/, '').trim();
  if (first.length <= max) return first;
  const cut = first.slice(0, max);
  return cut.slice(0, cut.lastIndexOf(' ')).replace(/[,\s]+$/, '') + '…';
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Parses "14 Mar 2026", "March 14, 2026" or "2026-03-14" to an ISO date (UTC midnight). */
export function parseDate(text: string): string | undefined {
  let m = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = text.match(/\b(\d{1,2})\s+([A-Za-z]{3,9})\.?\s+(\d{4})\b/);
  if (m && MONTHS.includes(m[2].slice(0, 3).toLowerCase())) return iso(+m[3], MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, +m[1]);
  m = text.match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})\b/);
  if (m && MONTHS.includes(m[1].slice(0, 3).toLowerCase())) return iso(+m[3], MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, +m[2]);
  return undefined;
}

function iso(y: number, mo: number, d: number): string | undefined {
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCMonth() === mo - 1 ? dt.toISOString() : undefined;
}
