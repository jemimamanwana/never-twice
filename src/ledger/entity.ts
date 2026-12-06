// Maps a Precedent to the `precedent` custom entity (manifest: app.storage.entities).
// Indexed attributes are copied out of the doc so queries can use them. The Custom Entity Store
// rejects empty strings, so optional attributes are omitted rather than set to ''.
import type { Precedent } from '../shared/types';
import { sourceKeyOf } from './store';

export const PRECEDENT_ENTITY = 'precedent';

export type PrecedentEntity = {
  kind: string;
  status: string;
  sourceType: string;
  contentHash: string;
  sourceKey: string;
  docRef?: string;
  supersedesDoc?: string;
  decidedAt: string;
  updatedAt: string;
  doc: Precedent;
};

const nonEmpty = (s: string | undefined) => (s && s.trim() ? s : undefined);

export function toEntity(p: Precedent): PrecedentEntity {
  const e: PrecedentEntity = {
    kind: p.kind,
    status: p.status,
    sourceType: p.source.type,
    contentHash: p.source.contentHash,
    sourceKey: sourceKeyOf(p),
    decidedAt: p.decidedAt,
    updatedAt: p.updatedAt,
    doc: p,
  };
  const docRef = nonEmpty(p.docRef);
  const supersedesDoc = nonEmpty(p.supersedesRef?.doc);
  if (docRef) e.docRef = docRef;
  if (supersedesDoc) e.supersedesDoc = supersedesDoc;
  return e;
}

export const fromEntity = (e: PrecedentEntity): Precedent => e.doc;
