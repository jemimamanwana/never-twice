// The Jira comment Never Twice posts when a guardrail fires: one per check, covering the alerts that
// are new on that work item, repeat incidents first. Words come from copy.ts. Platform-free.
import { guardrailComment } from '../shared/copy';
import type { AlertType, Guardrail } from '../shared/types';

export const GUARDRAIL_MARKER = guardrailComment.marker;

/** Alert types that earn a comment. "Related" is shown in the panel only, so we don't nag. */
export const COMMENTED: AlertType[] = ['repeat-incident', 'conflict'];

export type CommentItem = {
  type: AlertType;
  /** The document, e.g. "ADR-007" or "INC-12". */
  ref: string;
  statement: string;
  decided?: string;
  guardrail?: Guardrail;
};

const clip = (s: string, n = 280) => {
  const t = s.replace(/\s+/g, ' ').trim();
  const out = t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
  return /[.!?…]$/.test(out) ? out : `${out}.`;
};

export function commentLines(items: CommentItem[], roles: string[]): string[] {
  const order = (t: AlertType) => (t === 'repeat-incident' ? 0 : 1);
  const lines = [...items]
    .filter((i) => COMMENTED.includes(i.type))
    .sort((a, b) => order(a.type) - order(b.type) || a.ref.localeCompare(b.ref))
    .map((i) => {
      if (i.type === 'repeat-incident') {
        const g = i.guardrail;
        const detail = [g?.severity, g?.impact].filter(Boolean).join(', ');
        return guardrailComment.repeat(g?.incident ?? i.ref, detail, clip(i.statement));
      }
      return guardrailComment.conflict(i.ref, i.decided ?? '', clip(i.statement));
    });
  if (!lines.length) return [];
  return [...lines, guardrailComment.next([...new Set(roles)])];
}

/** ADF body, or null when nothing new deserves a comment. */
export function guardrailCommentBody(items: CommentItem[], roles: string[]) {
  const lines = commentLines(items, roles);
  if (!lines.length) return null;
  const para = (text: string, em = false) => ({ type: 'paragraph', content: [{ type: 'text', text, ...(em ? { marks: [{ type: 'em' }] } : {}) }] });
  return { type: 'doc', version: 1, content: [...lines.map((l) => para(l)), para(GUARDRAIL_MARKER, true)] };
}

export const isGuardrailComment = (text: string) => text.includes(GUARDRAIL_MARKER);
