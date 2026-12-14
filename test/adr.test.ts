// Auto-generated ADR pages: numbering, the page body, placement, publishing, and that ingestion
// never reads a generated page back into the ledger.
import { recordDecision } from '../src/actions/core';
import { buildAdr, isGeneratedPage, linkToPage, nextAdrRef, placeAdr, GENERATED_MARKER } from '../src/adr/page';
import { publishAdr, type AdrWriter } from '../src/adr/publish';
import { flatten } from '../src/ingest/adf';
import { extractConfluencePage } from '../src/ingest/confluence';
import type { Precedent } from '../src/shared/types';
import { seedLedger } from './fixtures/engine';
import { SITE } from './fixtures/seed';

const NOW = '2026-12-10T09:00:00.000Z';

async function seed() {
  const s = await seedLedger();
  const all = [...s.ledger.items.values()];
  const adr007 = all.find((p) => p.docRef === 'ADR-007' && p.status === 'active')!;
  return { ...s, all, adr007 };
}

const decisionLike = (over: Partial<Precedent> = {}): Precedent => ({
  id: 'abcdef1234567890', kind: 'decision', status: 'active', title: 'Server-side retries only',
  statement: 'Card payments may be retried once by the gateway, server-side only, reusing the same idempotency key.',
  rationale: 'Idempotency keys make one retry safe; the client never retries.',
  tags: [], scope: { projectKeys: ['PAY'], components: [], spaceKeys: [] },
  source: { type: 'manual', url: `${SITE}/browse/PAY-41`, id: 'manual:PAY-41#o1', title: 'PAY-41: Retry', excerpt: '', contentHash: 'h' },
  decidedBy: ['acc-neo'], deciderNames: ['Neo Sithole'], decidedAt: NOW, relatedIssueKeys: ['PAY-41'], confidence: 1,
  createdAt: NOW, updatedAt: NOW, ...over,
});

const fakeWriter = (over: Partial<AdrWriter> = {}) => {
  const created: { spaceId: string; parentId?: string; title: string; adf: any }[] = [];
  const w: AdrWriter = {
    spaceId: async (k) => (k === 'KPENG' ? 'space-1' : undefined),
    parentOf: async () => 'parent-9',
    create: async (p) => { created.push(p as any); return { id: '777', url: `${SITE}/wiki/spaces/KPENG/pages/777` }; },
    ...over,
  };
  return { w, created };
};

describe('ADR numbering', () => {
  it('takes the next number after every known ADR, keeping the padding', () => {
    expect(nextAdrRef(['ADR-007', 'ADR-015', undefined, 'INC-12', 'ADR-011'])).toBe('ADR-016');
    expect(nextAdrRef([])).toBe('ADR-001');
    expect(nextAdrRef(['ADR-0999'])).toBe('ADR-1000');
  });
});

describe('ADR page body', () => {
  it('has the five sections, a real decision node, and the marker', async () => {
    const { adr007 } = await seed();
    const { title, adf } = buildAdr({ ref: 'ADR-016', decision: decisionLike(), superseded: [adr007], issue: { key: 'PAY-41', url: `${SITE}/browse/PAY-41`, summary: 'Retry card payments' }, deciderName: 'Neo Sithole' });
    expect(title).toBe('ADR-016: Server-side retries only');
    const headings = adf.content.filter((n) => n.type === 'heading').map((n: any) => n.content[0].text);
    expect(headings).toEqual(['Context', 'Decision', 'Consequences', 'Status', 'Links']);
    const decision: any = adf.content.find((n) => n.type === 'decisionList');
    expect(decision.content[0]).toMatchObject({ type: 'decisionItem', attrs: { state: 'DECIDED' } });
    expect(decision.content[0].content[0].text).toBe(decisionLike().statement);
    const blocks = flatten(adf as any).map((b) => b.text);
    expect(blocks).toContain('Supersedes: ADR-007');
    expect(blocks).toContain('Deciders: Neo Sithole');
    expect(blocks.some((t) => t.startsWith('Earlier decision (ADR-007, 14 Mar 2026)'))).toBe(true);
    expect(blocks.some(isGeneratedPage)).toBe(true);
  });

  it('works from chat with no issue and nothing superseded', () => {
    const { adf } = buildAdr({ ref: 'ADR-016', decision: decisionLike({ rationale: undefined }), superseded: [] });
    const blocks = flatten(adf as any).map((b) => b.text);
    expect(blocks).toContain('Recorded in Rovo chat with Never Twice.');
    expect(adf.content.some((n: any) => n.type === 'heading' && n.content[0].text === 'Links')).toBe(false);
  });

  it('is skipped by ingestion, though the same page without the marker would be read', async () => {
    const { adr007 } = await seed();
    const { title, adf } = buildAdr({ ref: 'ADR-016', decision: decisionLike(), superseded: [adr007] });
    const page = { id: '777', title, url: 'u', spaceKey: 'KPENG', adf: adf as any, createdAt: NOW };
    expect(extractConfluencePage(page)).toEqual([]);
    const unmarked = { ...adf, content: adf.content.filter((n: any) => !JSON.stringify(n).includes(GENERATED_MARKER)) };
    expect(extractConfluencePage({ ...page, adf: unmarked as any }).length).toBeGreaterThan(0);
  });
});

describe('ADR placement', () => {
  it('goes next to the ADR it replaces', async () => {
    const { adr007, all } = await seed();
    const where = placeAdr([adr007], all);
    expect(where).toEqual({ spaceKey: 'KPENG', siblingOf: adr007.source.id.slice(11).split('#')[0] });
  });

  it('otherwise goes to the space holding most ADRs, or nowhere', async () => {
    const { all } = await seed();
    expect(placeAdr([], all)).toEqual({ spaceKey: 'KPENG' });
    expect(placeAdr([], [])).toBeUndefined();
    expect(placeAdr([], all, 'ARCH')).toEqual({ spaceKey: 'ARCH', siblingOf: undefined });
  });
});

describe('publishAdr', () => {
  it('creates the page beside the old ADR and re-points the ledger entry at it', async () => {
    const { ledger, all, adr007 } = await seed();
    const d = decisionLike();
    await ledger.put(d);
    const { w, created } = fakeWriter();
    const r = await publishAdr({ decision: d, superseded: [adr007] }, { ledger, writer: w, known: async () => all, now: NOW });
    expect(r).toMatchObject({ ok: true, ref: 'ADR-016', url: `${SITE}/wiki/spaces/KPENG/pages/777` });
    expect(created[0]).toMatchObject({ spaceId: 'space-1', parentId: 'parent-9', title: 'ADR-016: Server-side retries only' });
    const stored = await ledger.get(d.id);
    expect(stored).toMatchObject({ docRef: 'ADR-016', source: { url: `${SITE}/wiki/spaces/KPENG/pages/777`, title: 'ADR-016: Server-side retries only', id: d.source.id } });
    expect(stored!.tags).toContain('adr-016');
  });

  it('never loses the decision when Confluence refuses', async () => {
    const { ledger, all, adr007 } = await seed();
    const d = decisionLike();
    await ledger.put(d);
    const { w } = fakeWriter({ create: async () => { throw new Error('You don’t have permission to create pages in that space, so no ADR page was created.'); } });
    const r = await publishAdr({ decision: d, superseded: [adr007] }, { ledger, writer: w, known: async () => all });
    expect(r).toEqual({ ok: false, reason: expect.stringMatching(/permission/) });
    expect(await ledger.get(d.id)).toEqual(d);
  });

  it('explains when there is no space to write to', async () => {
    const { ledger } = await seed();
    const { w, created } = fakeWriter();
    expect(await publishAdr({ decision: decisionLike(), superseded: [] }, { ledger, writer: w, known: async () => [] })).toMatchObject({ ok: false });
    const r2 = await publishAdr({ decision: decisionLike(), superseded: [] }, { ledger, writer: w, known: async () => [], spaceKey: 'NOPE' });
    expect(r2).toMatchObject({ ok: false, reason: expect.stringMatching(/NOPE/) });
    expect(created).toHaveLength(0);
  });

  it('linkToPage keeps the idempotency key and decision intact', () => {
    const d = decisionLike();
    const l = linkToPage(d, 'ADR-016', { url: 'https://x/p', title: 'ADR-016: T' }, NOW);
    expect(l.source.id).toBe(d.source.id);
    expect(l.statement).toBe(d.statement);
    expect(l.status).toBe('active');
  });
});

describe('record-decision with ADR pages', () => {
  const input = { title: 'Server-side retries only', statement: 'Card payments may be retried once by the gateway, server-side only, reusing the same idempotency key.', supersedes: 'ADR-007' };

  it('cites the new ADR and returns its page', async () => {
    const { ledger, all } = await seed();
    const { w } = fakeWriter();
    const r: any = await recordDecision(input, {
      ledger, getIssue: async () => null, siteUrl: SITE,
      publish: (d) => publishAdr(d, { ledger, writer: w, known: async () => all }),
    }, { accountId: 'acc-neo', displayName: 'Neo Sithole' }, NOW);
    expect(r.recorded.ref).toBe('ADR-016');
    expect(r.recorded.source.url).toBe(`${SITE}/wiki/spaces/KPENG/pages/777`);
    expect(r.adrPage).toEqual({ ref: 'ADR-016', title: 'ADR-016: Server-side retries only', url: `${SITE}/wiki/spaces/KPENG/pages/777` });
    expect(r.message).toMatch(/ADR-007 is now marked superseded.*ADR-016/);
  });

  it('still records, and says why, when the page fails', async () => {
    const { ledger, all } = await seed();
    const { w } = fakeWriter({ spaceId: async () => undefined });
    const r: any = await recordDecision(input, {
      ledger, getIssue: async () => null, siteUrl: SITE,
      publish: (d) => publishAdr(d, { ledger, writer: w, known: async () => all }),
    }, { accountId: 'acc-neo', displayName: 'Neo Sithole' }, NOW);
    expect(r.recorded.status).toBe('active');
    expect(r.adrPage).toBeUndefined();
    expect(r.message).toMatch(/Couldn't open the KPENG space/);
  });
});
