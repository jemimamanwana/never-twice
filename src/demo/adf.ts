// Minimal Atlassian Document Format builders. We write ADF (not storage XHTML) so that
// Confluence pages carry real decisionList/decisionItem nodes, which is what the
// Never Twice extractors parse first.
import { createHash } from 'node:crypto';

export type Inline = Record<string, unknown>;
export type Block = Record<string, unknown>;

/** Deterministic localId so re-running the seed yields byte-identical ADF (stable hashes). */
const localId = (seed: string) => {
  const h = createHash('sha1').update(seed).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
};

export const text = (t: string): Inline => ({ type: 'text', text: t });
export const bold = (t: string): Inline => ({ type: 'text', text: t, marks: [{ type: 'strong' }] });
export const link = (t: string, href: string): Inline => ({ type: 'text', text: t, marks: [{ type: 'link', attrs: { href } }] });
export const mention = (accountId: string, name: string): Inline => ({ type: 'mention', attrs: { id: accountId, text: `@${name}` } });

const inl = (c: string | Inline[]): Inline[] => (typeof c === 'string' ? [text(c)] : c);

export const p = (c: string | Inline[]): Block => ({ type: 'paragraph', content: inl(c) });
export const h = (level: 1 | 2 | 3, t: string): Block => ({ type: 'heading', attrs: { level }, content: [text(t)] });
export const bullets = (items: (string | Inline[])[]): Block => ({
  type: 'bulletList',
  content: items.map((i) => ({ type: 'listItem', content: [p(i)] })),
});
/** `key:value` metadata line, e.g. "Status: Accepted". Extractors read these. */
export const field = (k: string, v: string | Inline | Inline[]): Block =>
  p([bold(`${k}: `), ...(typeof v === 'string' || Array.isArray(v) ? inl(v) : [v])]);

export const decisions = (scope: string, items: (string | Inline[])[]): Block => ({
  type: 'decisionList',
  attrs: { localId: localId(`${scope}:list`) },
  content: items.map((i, n) => ({
    type: 'decisionItem',
    attrs: { localId: localId(`${scope}:${n}`), state: 'DECIDED' },
    content: inl(i),
  })),
});

export const doc = (...content: Block[]): Block => ({ type: 'doc', version: 1, content });

/** An info panel. Extractors read its paragraphs like any other, so keep panel text free of decision words. */
export const infoPanel = (...content: Block[]): Block => ({ type: 'panel', attrs: { panelType: 'info' }, content });

/**
 * Says on every demo page that the company is invented. Deliberately free of decision words (and so of the app name:
 * "Never Twice" reads as a rule) and of "Key: value" form, so it can't become a precedent or a field.
 */
export const DEMO_NOTICE = 'Demo content. Kopano Pay is a fictional company, invented for this demo. Any resemblance to a real business is a coincidence.';

export const hashOf = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16);
