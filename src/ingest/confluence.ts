// Extracts precedents from a Confluence page.
// Order of trust: decision macros (0.95) > postmortem "Lessons learned" (0.85) > prose patterns (0.55–0.65).

import { isGeneratedPage } from '../adr/page';
import { fields, flatten, type AdfNode, type TextBlock } from './adf';
import { buildGuardrail, impactLine } from './guardrail';
import { buildCandidate, sentenceFragment } from './candidate';
import { classifySentence, cleanStatement, splitSentences } from './patterns';
import { docRefs, parseDate, shortTitle } from '../shared/text';
import type { Candidate, PrecedentStatus } from '../shared/types';

export type ConfluencePageInput = {
  id: string;
  title: string;
  url: string;
  spaceKey: string;
  adf: AdfNode;
  authorId?: string;
  authorName?: string;
  createdAt: string;
};

export type PageKind = 'adr' | 'postmortem' | 'meeting' | 'other';

/** Sections whose text explains or narrates; decisions are never extracted from them by pattern. */
const NARRATIVE = /^(context|background|timeline|summary|impact|action items?|rationale|why|consequences|root cause|options( considered)?|alternatives|notes? on)\b/i;
const RATIONALE = /^(rationale|why)\b/i;
const ROOT_CAUSE = /^root cause\b/i;
const LESSONS = /^(lessons?( learned| learnt)?|what we learned|takeaways)\b/i;
const SUMMARY = /^(summary|impact|what happened)\b/i;

export function pageKind(title: string, f: ReturnType<typeof fields>): PageKind {
  if (/post-?mortem|incident review|\bPIR\b/i.test(title) || f.has('incident')) return 'postmortem';
  if (/^ADR[- ]?\d+/i.test(title) || /architecture decision record/i.test(title)) return 'adr';
  if (/meeting notes|minutes|retro/i.test(title)) return 'meeting';
  return 'other';
}

function docStatus(value: string | undefined): PrecedentStatus | undefined {
  if (!value) return undefined;
  if (/partial/i.test(value)) return undefined; // resolved per-statement via supersedesRef on the newer ADR
  if (/superseded/i.test(value)) return 'superseded';
  if (/revoked|rejected|deprecated|withdrawn/i.test(value)) return 'revoked';
  return undefined;
}

function people(block: (TextBlock & { value: string }) | undefined) {
  if (!block) return { ids: [] as string[], names: [] as string[] };
  const ids = block.mentions.map((m) => m.id);
  const names = block.mentions.length
    ? block.mentions.map((m) => m.name)
    : block.value.split(/,|\band\b/).map((s) => s.trim()).filter(Boolean);
  return { ids, names };
}

function supersedesRef(value: string | undefined) {
  if (!value) return undefined;
  const doc = docRefs(value)[0];
  if (!doc) return undefined;
  const quote = value.match(/["“]([^"”]+)["”]/)?.[1];
  return quote ? { doc, quote } : { doc };
}

export function extractConfluencePage(page: ConfluencePageInput): Candidate[] {
  const blocks = flatten(page.adf);
  // ADR pages Precedent wrote itself: their decision is already in the ledger (as a manual entry).
  if (blocks.some((b) => isGeneratedPage(b.text))) return [];
  const f = fields(blocks);
  const kind = pageKind(page.title, f);
  const fieldIdx = new Set([...f.values()].map((b) => b.index));

  const sourceKey = `confluence:${page.id}`;
  const docRef = docRefs(page.title)[0];
  const contentDate = parseDate(f.get('date')?.value ?? '');
  const decidedAt = contentDate ?? page.createdAt;
  const who = people(f.get('deciders') ?? f.get('incident lead') ?? f.get('owner') ?? f.get('attendees'));
  const decidedBy = who.ids.length ? who.ids : page.authorId ? [page.authorId] : [];
  const deciderNames = who.names.length ? who.names : page.authorName ? [page.authorName] : [];
  const components = (f.get('components')?.value ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const status = docStatus(f.get('status')?.value);
  const supRef = supersedesRef(f.get('supersedes')?.value);
  const sectionText = (re: RegExp) => blocks.filter((b) => b.kind !== 'heading' && re.test(b.section)).map((b) => b.text).join(' ') || undefined;
  const rationale = sectionText(RATIONALE);
  const rootCause = sectionText(ROOT_CAUSE)?.replace(/^root cause:\s*/i, '');

  const base = {
    scope: { projectKeys: [] as string[], components, spaceKeys: [page.spaceKey] },
    decidedAt, dateInferred: contentDate ? undefined : (true as const), decidedBy, deciderNames, docRef, sourceKey,
    sourceType: 'confluence' as const, url: page.url, sourceTitle: page.title,
  };
  // The page title is the best human title for an ADR's first decision ("No client-side automatic payment retries").
  const adrTitle = kind === 'adr' ? page.title.replace(/^ADR[- ]?\d+\s*[:\-–]\s*/i, '').trim() : undefined;
  const out: Candidate[] = [];

  blocks.filter((b) => b.kind === 'decision').forEach((b, n) => {
    out.push(buildCandidate({
      ...base, kind: 'decision', status, supersedesRef: supRef,
      title: n === 0 && adrTitle ? adrTitle : shortTitle(b.text),
      statement: b.text, rationale, confidence: 0.95,
      fragment: b.localId ? `d${b.localId}` : sentenceFragment(b.text), excerpt: b.text,
    }));
  });

  if (kind === 'postmortem') {
    const incident = f.get('incident')?.value.match(/\bINC-\d+\b/i)?.[0].toUpperCase() ?? (docRef?.startsWith('INC-') ? docRef : undefined);
    const impact = impactLine(f.get('impact')?.value, sectionText(SUMMARY));
    for (const b of blocks.filter((x) => x.kind !== 'heading' && LESSONS.test(x.section))) {
      const statement = b.text.replace(/^lesson:\s*/i, '');
      const title = shortTitle(statement);
      out.push(buildCandidate({
        ...base, kind: 'lesson', title, statement,
        rationale: rootCause ? `Root cause: ${rootCause}` : undefined, confidence: 0.85,
        fragment: sentenceFragment(b.text), excerpt: b.text,
        guardrail: buildGuardrail({
          incident, severity: f.get('severity')?.value, impact, declaredType: f.get('incident type')?.value,
          text: `${page.title}\n${statement}`, owner: { accountIds: who.ids, names: who.names }, statement,
        }),
      }));
    }
    return out; // postmortem narrative (timeline, actions) is evidence, not policy
  }

  const seen = new Set(out.map((c) => c.statement.toLowerCase()));
  for (const b of blocks) {
    if (b.kind === 'heading' || b.kind === 'decision' || fieldIdx.has(b.index) || NARRATIVE.test(b.section)) continue;
    for (const s of splitSentences(b.text)) {
      const hit = classifySentence(s);
      if (!hit) continue;
      const statement = cleanStatement(s);
      if (seen.has(statement.toLowerCase())) continue;
      seen.add(statement.toLowerCase());
      // People @mentioned in the same paragraph as a prose decision are better deciders than the page author.
      const inline = b.mentions.length && !f.has('deciders') ? { decidedBy: b.mentions.map((m) => m.id), deciderNames: b.mentions.map((m) => m.name) } : {};
      out.push(buildCandidate({
        ...base, ...inline, kind: hit.kind, status, supersedesRef: supRef,
        title: shortTitle(statement), statement, rationale, confidence: kind === 'adr' ? hit.confidence + 0.1 : hit.confidence,
        fragment: sentenceFragment(s), excerpt: b.text,
      }));
    }
  }
  return out;
}
