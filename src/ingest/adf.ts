// Flattens ADF into a list of text blocks tagged with the section (last heading) they sit under.
// Extractors work on these blocks instead of walking ADF trees themselves.

export type AdfNode = { type: string; text?: string; attrs?: Record<string, any>; content?: AdfNode[] };

export type Mention = { id: string; name: string };

export type TextBlock = {
  kind: 'heading' | 'paragraph' | 'listItem' | 'decision';
  text: string;
  mentions: Mention[];
  /** Text of the nearest preceding heading, or '' before the first heading. */
  section: string;
  /** ADF localId for decision items: stable across edits, so it makes a good fragment key. */
  localId?: string;
  /** Position in the document; the fallback fragment key. */
  index: number;
};

function inlineText(node: AdfNode, mentions: Mention[]): string {
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'mention') {
    const name = String(node.attrs?.text ?? '').replace(/^@/, '');
    if (node.attrs?.id) mentions.push({ id: String(node.attrs.id), name });
    return name;
  }
  if (node.type === 'hardBreak') return ' ';
  if (node.type === 'emoji') return node.attrs?.text ?? '';
  if (node.type === 'inlineCard') return node.attrs?.url ?? '';
  if (node.type === 'date' && node.attrs?.timestamp) return new Date(Number(node.attrs.timestamp)).toISOString().slice(0, 10);
  return (node.content ?? []).map((c) => inlineText(c, mentions)).join('');
}

export function flatten(doc: AdfNode | undefined | null): TextBlock[] {
  const out: TextBlock[] = [];
  let section = '';

  const push = (kind: TextBlock['kind'], node: AdfNode, localId?: string) => {
    const mentions: Mention[] = [];
    const text = inlineText(node, mentions).replace(/\s+/g, ' ').trim();
    if (!text) return;
    if (kind === 'heading') section = text;
    out.push({ kind, text, mentions, section: kind === 'heading' ? text : section, localId, index: out.length });
  };

  const walk = (node: AdfNode, inList: boolean) => {
    switch (node.type) {
      case 'heading':
        return push('heading', node);
      case 'paragraph':
        return push(inList ? 'listItem' : 'paragraph', node);
      case 'decisionItem':
        return push('decision', node, node.attrs?.localId);
      case 'taskItem':
        return push('listItem', node);
      case 'listItem':
        // A list item's paragraphs are list text; nested lists recurse normally.
        return (node.content ?? []).forEach((c) => walk(c, true));
      case 'codeBlock':
        return; // code is not prose; never extract decisions from it
      default:
        return (node.content ?? []).forEach((c) => walk(c, inList));
    }
  };

  if (doc) walk(doc, false);
  return out;
}

/** Parses "Key: value" metadata blocks (e.g. "Date: 14 Mar 2026") that appear before content sections. */
export function fields(blocks: TextBlock[]): Map<string, TextBlock & { value: string }> {
  const out = new Map<string, TextBlock & { value: string }>();
  for (const b of blocks) {
    if (b.kind !== 'paragraph') continue;
    const m = b.text.match(/^([A-Z][A-Za-z ]{1,30}):\s*(.+)$/);
    if (m && !out.has(m[1].toLowerCase())) out.set(m[1].toLowerCase(), { ...b, value: m[2].trim() });
  }
  return out;
}

/** Plain text of a whole document, for hashing and fallback search. */
export const plainText = (doc: AdfNode | undefined | null) => flatten(doc).map((b) => b.text).join('\n');
