// Fallback extraction for decisions written as prose ("we agreed…", "going forward…", "do not…").
// Precision matters more than recall here: a false precedent creates noisy alerts.

import type { PrecedentKind } from '../shared/types';

const DECISION_CUES = [
  /\b(we|team|they|it was|has been|have)\s+(have\s+|all\s+)?(decided|agreed)\b/i,
  /\b(decided|agreed)\s*(:|that|to|in|on)\b/i,
  /\bgoing forward\b/i,
  /\bfrom now on\b/i,
  /\bdecision\s*:/i,
  /\balready (settled|decided|agreed)\b/i,
];

const RULE_CUES = [
  /\b(do not|don['’]t|never|must not|mustn['’]t|shall not|may not|cannot be|not allowed|no longer)\b/i,
  /\b(we will not|we won['’]t|will not allow)\b/i,
  /\b(must|is required|are required|required on|always)\b/i,
];

/** "Nothing decided yet", "not agreed", "TBD": talk about decisions that haven't happened. */
const UNDECIDED = /\b(nothing|not|no|yet to be|to be)\s+(yet\s+)?(been\s+)?(decided|agreed)\b|\bundecided\b|\bTBD\b|\bnot decided\b|\bno decision\b/i;

export type PatternHit = { kind: Extract<PrecedentKind, 'decision' | 'constraint'>; confidence: number };

export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=[A-Z"“(])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 12);
}

export function classifySentence(s: string): PatternHit | null {
  if (s.trim().endsWith('?') || UNDECIDED.test(s)) return null;
  if (DECISION_CUES.some((r) => r.test(s))) return { kind: 'decision', confidence: 0.65 };
  if (RULE_CUES.some((r) => r.test(s))) return { kind: 'constraint', confidence: 0.55 };
  return null;
}

/** Strips a leading "Agreed with X:" / "We decided:" style lead-in so the statement reads as the rule itself. */
export function cleanStatement(s: string): string {
  // "In the review on 5 May, the team agreed: X" / "We agreed in ADR-009: X" -> "X"
  const afterColon = s.match(/^.{0,80}?\b(decided|agreed|settled this)\b[^:.]{0,40}:\s*(.+)$/i);
  const body = afterColon ? afterColon[2] : s;
  return body
    .replace(/^(.{0,60}?\b)?(we|the team)\s+(have\s+)?(decided|agreed)\s*(that\s+)?/i, '')
    .replace(/^going forward,?\s*/i, '')
    .replace(/^reminder:\s*/i, '')
    .replace(/^(ADR|INC)-\d+\s*[,:]\s*/i, '')
    .replace(/^\s*[a-z]/, (c) => c.toUpperCase())
    .trim();
}
