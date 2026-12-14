// Auto-generated ADR pages (CLAUDE.md §5 Tier 3), platform-free. When a decision is recorded (from
// chat or by overriding an alert), Never Twice writes a proper ADR page: Context / Decision /
// Consequences / Status / Links. Only facts we hold go on the page; nothing is invented.
import { formatDate, refOf } from '../engine/engine';
import type { Precedent } from '../shared/types';

/**
 * Every generated page carries this line. Ingestion skips pages that have it: the ledger entry
 * already exists, and a page created as the user isn't `selfGenerated`, so the trigger's own
 * self-check wouldn't stop it.
 */
export const GENERATED_MARKER = 'Recorded with Never Twice';
/** Pages written before the rename carry the old name; they are still ours and must not be re-ingested. */
const LEGACY_MARKERS = ['Recorded with Precedent'];
export const isGeneratedPage = (text: string) => [GENERATED_MARKER, ...LEGACY_MARKERS].some((m) => text.includes(`${m} · `));

/** The next free ADR number after every ADR the ledger knows, padded like the team's ("ADR-016"). */
export function nextAdrRef(docRefs: (string | undefined)[]): string {
  const nums = docRefs.map((d) => /^ADR-(\d+)$/i.exec(d ?? '')?.[1]).filter((n): n is string => !!n);
  const width = Math.max(3, ...nums.map((n) => n.length));
  const next = Math.max(0, ...nums.map(Number)) + 1;
  return `ADR-${String(next).padStart(width, '0')}`;
}

export type AdrInput = {
  ref: string;
  decision: Precedent;
  superseded: Precedent[];
  issue?: { key: string; url: string; summary: string };
  deciderName?: string;
};

type Node = { type: string; [k: string]: unknown };
const text = (t: string, marks?: Node[]): Node => ({ type: 'text', text: t, ...(marks ? { marks } : {}) });
const link = (t: string, href: string) => text(t, [{ type: 'link', attrs: { href } }]);
const strong = (t: string) => text(t, [{ type: 'strong' }]);
const para = (...content: Node[]): Node => ({ type: 'paragraph', content });
const heading = (t: string): Node => ({ type: 'heading', attrs: { level: 2 }, content: [text(t)] });
const bullets = (items: Node[][]): Node => ({ type: 'bulletList', content: items.map((c) => ({ type: 'listItem', content: [para(...c)] })) });

/** Title and ADF body for the page. */
export function buildAdr(input: AdrInput): { title: string; adf: { version: 1; type: 'doc'; content: Node[] } } {
  const { ref, decision: d, superseded, issue } = input;
  const date = formatDate(d.decidedAt);
  const who = input.deciderName ?? d.deciderNames[0];
  const replaced = superseded.filter((s, i, a) => a.findIndex((x) => refOf(x) === refOf(s)) === i);

  const context: Node[] = [];
  if (issue) context.push(para(text('Raised on '), link(issue.key, issue.url), text(`: ${issue.summary}`)));
  for (const s of replaced) {
    context.push(para(text(`Earlier decision (${refOf(s)}, ${formatDate(s.decidedAt)}): ${s.statement}`)));
  }
  if (!context.length) context.push(para(text('Recorded in Rovo chat with Never Twice.')));
  if (d.rationale) context.push(para(strong('Why: '), text(d.rationale)));

  const consequences: Node[][] = [[text('New Jira work is checked against this decision by Never Twice.')]];
  for (const s of replaced) consequences.push([text(`${refOf(s)} is marked superseded and stays in the history.`)]);

  const status: Node[] = [
    para(strong('Status: '), text('Accepted')),
    para(strong('Date: '), text(date)),
    ...(who ? [para(strong('Deciders: '), text(who))] : []),
    ...(replaced.length ? [para(strong('Supersedes: '), text(replaced.map(refOf).join(', ')))] : []),
  ];

  const links: Node[][] = [];
  if (issue) links.push([link(`${issue.key}: ${issue.summary}`, issue.url)]);
  for (const s of replaced) links.push([link(`${refOf(s)}: ${s.title}`, s.source.url)]);

  return {
    title: `${ref}: ${d.title}`,
    adf: {
      version: 1,
      type: 'doc',
      content: [
        heading('Context'), ...context,
        heading('Decision'),
        { type: 'decisionList', attrs: { localId: `dl-${d.id.slice(0, 8)}` }, content: [
          { type: 'decisionItem', attrs: { localId: `di-${d.id.slice(0, 8)}`, state: 'DECIDED' }, content: [text(d.statement)] },
        ] },
        heading('Consequences'), bullets(consequences),
        heading('Status'), ...status,
        ...(links.length ? [heading('Links'), bullets(links)] : []),
        para(text(`${GENERATED_MARKER} · ${date}`, [{ type: 'em' }])),
      ],
    },
  };
}

/** The ledger entry once its page exists: cited as the ADR, linking to the page. */
export function linkToPage(d: Precedent, ref: string, page: { url: string; title: string }, now: string): Precedent {
  return {
    ...d,
    docRef: ref,
    tags: [...new Set([...d.tags, ref.toLowerCase()])],
    source: { ...d.source, url: page.url, title: page.title },
    updatedAt: now,
  };
}

/** Which space and parent a new ADR goes in: next to the ADR it replaces, else the team's ADR space. */
export function placeAdr(superseded: Precedent[], all: Pick<Precedent, 'docRef' | 'scope' | 'source'>[], configured?: string) {
  const fromConfluence = (p: Pick<Precedent, 'source'>) => (p.source.id.startsWith('confluence:') ? p.source.id.slice(11).split('#')[0] : undefined);
  const near = superseded.map((s) => ({ space: s.scope.spaceKeys[0], pageId: fromConfluence(s) })).find((x) => x.space && x.pageId);
  if (configured) return { spaceKey: configured, siblingOf: near?.space === configured ? near.pageId : undefined };
  if (near) return { spaceKey: near.space!, siblingOf: near.pageId };
  // The space holding most ADRs.
  const counts = new Map<string, number>();
  for (const p of all) if (/^ADR-/i.test(p.docRef ?? '')) for (const s of p.scope.spaceKeys) counts.set(s, (counts.get(s) ?? 0) + 1);
  const best = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  return best ? { spaceKey: best } : undefined;
}
