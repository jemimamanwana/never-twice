// Publishes the ADR page for a just-recorded decision and points the ledger entry at it. The
// decision is already saved before this runs, so a failure here never loses it: the caller gets
// a reason to relay ("couldn't create the page") and the decision stays cited by its issue.
import type { LedgerStore } from '../ledger/store';
import type { Precedent } from '../shared/types';
import { buildAdr, linkToPage, nextAdrRef, placeAdr } from './page';

export interface AdrWriter {
  spaceId(spaceKey: string): Promise<string | undefined>;
  parentOf(pageId: string): Promise<string | undefined>;
  create(page: { spaceId: string; parentId?: string; title: string; adf: unknown }): Promise<{ id: string; url: string }>;
}

export type AdrResult =
  | { ok: true; ref: string; url: string; title: string; decision: Precedent }
  | { ok: false; reason: string };

export async function publishAdr(
  input: { decision: Precedent; superseded: Precedent[]; issue?: { key: string; url: string; summary: string }; deciderName?: string },
  deps: { ledger: LedgerStore; writer: AdrWriter; known: () => Promise<Precedent[]>; spaceKey?: string; now?: string },
): Promise<AdrResult> {
  try {
    const all = await deps.known();
    const where = placeAdr(input.superseded, all, deps.spaceKey);
    if (!where) return { ok: false, reason: 'No ADR space is set and none could be inferred, so no ADR page was created.' };
    const spaceId = await deps.writer.spaceId(where.spaceKey);
    if (!spaceId) return { ok: false, reason: `Couldn't open the ${where.spaceKey} space to write the ADR page.` };
    const parentId = where.siblingOf ? await deps.writer.parentOf(where.siblingOf).catch(() => undefined) : undefined;

    const ref = nextAdrRef(all.map((p) => p.docRef));
    const { title, adf } = buildAdr({ ref, ...input });
    const page = await deps.writer.create({ spaceId, ...(parentId ? { parentId } : {}), title, adf });
    const decision = linkToPage(input.decision, ref, { url: page.url, title }, deps.now ?? new Date().toISOString());
    await deps.ledger.put(decision);
    return { ok: true, ref, url: page.url, title, decision };
  } catch (e) {
    return { ok: false, reason: e instanceof Error && e.message ? e.message : 'The ADR page could not be created.' };
  }
}
