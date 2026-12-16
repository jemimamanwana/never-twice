// Typed payment-code checkers. Deterministic, line-level, explainable: each finding names the file,
// the line and what is missing. They look only at what the diff shows (added lines plus the context
// around them), so they never claim to know the rest of the file.
import { addedLines, visibleLines, type FileDiff, type Hunk } from './diff';
import type { IncidentTypeId } from '../shared/payments';

export type CheckerId = 'retry-without-idempotency' | 'webhook-unsigned' | 'pan-in-logs' | 'protected-path';

export const CHECKERS: CheckerId[] = ['retry-without-idempotency', 'webhook-unsigned', 'pan-in-logs', 'protected-path'];

/** Which payments incident types each checker guards against: how a finding finds its guardrail. */
export const CHECKER_TYPES: Record<CheckerId, IncidentTypeId[]> = {
  'retry-without-idempotency': ['retry-without-idempotency', 'duplicate-charge'],
  'webhook-unsigned': ['webhook-signature-failure'],
  'pan-in-logs': ['pci-scope-change'],
  'protected-path': [],
};

export type Finding = {
  checker: CheckerId;
  file: string;
  line: number;
  /** "Retry added without an idempotency key" — completes "… in src/charge.ts:42". */
  what: string;
  snippet: string;
  /** protected-path only: the rule that matched. */
  glob?: string;
};

export type ProtectedPath = { glob: string; reason?: string };
export type CheckOptions = { disabled?: CheckerId[]; protectedPaths?: ProtectedPath[] };

const snip = (s: string) => s.trim().slice(0, 160);

// Comment lines (// # * /* --) can mention anything; they're not code.
const COMMENT = /^\s*(\/\/|#|\*|\/\*|--)/;
const code = (t: string) => !COMMENT.test(t);

// ---------- retry-without-idempotency (INC-12) ----------

// Retry and backoff constructs: hand-written loops and the usual libraries in Node, Python and Java.
const RETRY = new RegExp([
  String.raw`\bretr(?:y|ies|ying|yable)\b`, String.raw`\bbackoff\b`, String.raw`\bback_off\b`,
  String.raw`axios-?retry`, String.raw`\bp-?retry\b`, String.raw`async-retry`, String.raw`\bretryWhen\b`,
  String.raw`@Retryable`, String.raw`RetryTemplate`, String.raw`Retry\.of`, String.raw`RetryConfig`,
  String.raw`\btenacity\b`, String.raw`@retry\b`, String.raw`urllib3.*Retry`, String.raw`HTTPAdapter\(.*max_retries`,
  String.raw`\bfor\s*\(\s*(?:let|int|var)\s+attempt\b`,
  String.raw`\bfor\s+attempt\s+in\b`, String.raw`\bwhile\s*\(\s*attempts?\b`,
].join('|'), 'i');
// Weaker hints: an attempts limit. Counts as a retry only when nothing stronger is in the hunk.
const RETRY_HINT = /\bmax_?attempts\b|\bmaxAttempts\b|\bMAX_RETRIES\b/i;
// A payment or charge call nearby: what a duplicate costs money on.
const PAYMENT = /\b(charges?|payments?|paymentIntents?|capture|authori[sz]e|authori[sz]ation|acquirer|card_?payments?|cardPayments?|refunds?|payouts?)\b|\/v\d+\/charges|\/payments\b/i;
const IDEMPOTENCY = /idempoten(?:cy|t)[\s_-]?key|idempotencyKey|Idempotency-Key|idempotency_key|IDEMPOTENCY_KEY/i;

function retryWithoutIdempotency(f: FileDiff): Finding[] {
  // The key may sit on an unchanged line of the same request: anything visible counts.
  if (visibleLines(f).some((l) => IDEMPOTENCY.test(l.text))) return [];
  const out: Finding[] = [];
  for (const h of f.hunks) {
    const added = h.lines.filter((l) => l.kind === 'add' && code(l.text));
    const retry = added.find((l) => RETRY.test(l.text)) ?? added.find((l) => RETRY_HINT.test(l.text));
    if (!retry) continue;
    if (!h.lines.some((l) => code(l.text) && PAYMENT.test(l.text))) continue;
    out.push({ checker: 'retry-without-idempotency', file: f.path, line: retry.line, what: 'Retry added around a payment call without an idempotency key', snippet: snip(retry.text) });
  }
  return out.slice(0, 1); // one per file is enough to act on
}

// ---------- webhook-unsigned (ADR-009) ----------

const HANDLER = /\b(app|router|server|fastify|api)\.(post|all|use)\s*\(|@(app|bp|router)\.(route|post)\s*\(|@PostMapping|@RequestMapping|\bdef\s+\w*webhook\w*\s*\(|\bfunction\s+\w*[wW]ebhook\w*\s*\(|\bconst\s+\w*[wW]ebhook\w*\s*=\s*(async\s*)?\(|\bexport\s+(async\s+)?function\s+(POST|handler)\b/;
const BODY = /JSON\.parse|\breq(?:uest)?\.body\b|request\.(json|get_json|data|get_data)\b|@RequestBody|json\.loads|\.json\(\)|readBody|rawBody/;
const SIGNED = /signature|hmac|verify|constructEvent|timingSafeEqual|compare_digest|Mac\.getInstance|svix|x-hub-signature|webhook[_-]?secret|signing[_-]?secret/i;

function webhookUnsigned(f: FileDiff): Finding[] {
  const added = addedLines(f).filter((l) => code(l.text));
  const aboutWebhooks = /webhook/i.test(f.path) || added.some((l) => /webhook/i.test(l.text));
  if (!aboutWebhooks) return [];
  if (visibleLines(f).some((l) => SIGNED.test(l.text))) return [];
  const handler = added.find((l) => HANDLER.test(l.text) && (/webhook/i.test(l.text) || /webhook/i.test(f.path)));
  if (!handler || !added.some((l) => BODY.test(l.text))) return [];
  return [{ checker: 'webhook-unsigned', file: f.path, line: handler.line, what: 'Webhook handler reads the body without verifying a signature', snippet: snip(handler.text) }];
}

// ---------- pan-in-logs (ADR-005, PCI scope) ----------

const LOG = /\b(console\.(log|info|warn|error|debug)|logger\.\w+|log\.(info|warn|warning|error|debug|trace)|logging\.\w+|print|println|printf|System\.(out|err)\.print\w*|LOG(GER)?\.\w+|Log\.\w+|winston\.\w+|pino\.\w+)\s*\(/;
const PAN_NAME = /\b(card_?number|cardNumber|card_?no|cardNo|primaryAccountNumber|primary_account_number|ccNumber|cc_number|pan|fullPan|full_pan)\b|\bcard\.number\b/i;
const MASKED = /mask|last_?4|lastFour|last_four|redact|\*{4}|tokeni[sz]ed|fingerprint|truncate/i;
const DIGITS = /\b(?:\d[ -]?){13,19}\b/g;

/** Luhn: card numbers pass, order ids and timestamps almost never do. */
export function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return digits.length >= 13 && sum % 10 === 0;
}

function panInLogs(f: FileDiff): Finding[] {
  for (const l of addedLines(f)) {
    if (!code(l.text) || !LOG.test(l.text) || MASKED.test(l.text)) continue;
    const literal = (l.text.match(DIGITS) ?? []).some((m) => luhn(m.replace(/\D/g, '')));
    if (literal || PAN_NAME.test(l.text)) {
      return [{ checker: 'pan-in-logs', file: f.path, line: l.line, what: 'Card number written to a log', snippet: literal ? '(card number redacted)' : snip(l.text) }];
    }
  }
  return [];
}

// ---------- protected-path ----------

/** Minimal glob: ** spans folders, * stays inside one, ? is one character. Matched against the repo path. */
export function globToRegExp(glob: string): RegExp {
  let re = '';
  const g = glob.trim().replace(/^\.?\//, '');
  for (let i = 0; i < g.length; i++) {
    const c = g[i]!;
    if (c === '*' && g[i + 1] === '*') {
      i++;
      if (g[i + 1] === '/') { i++; re += '(?:.*/)?'; } else re += '.*';
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

function protectedPath(f: FileDiff, rules: ProtectedPath[]): Finding[] {
  const hit = rules.find((r) => globToRegExp(r.glob).test(f.path));
  if (!hit || !addedLines(f).length) return [];
  const first = addedLines(f)[0]!;
  return [{ checker: 'protected-path', file: f.path, line: first.line, what: `Change under a protected path (${hit.glob})`, snippet: snip(first.text), glob: hit.glob }];
}

// ---------- run ----------

export const MAX_FINDINGS = 20;

export function runCheckers(files: FileDiff[], opts: CheckOptions = {}): Finding[] {
  const off = new Set(opts.disabled ?? []);
  const out: Finding[] = [];
  for (const f of files) {
    if (!off.has('retry-without-idempotency')) out.push(...retryWithoutIdempotency(f));
    if (!off.has('webhook-unsigned')) out.push(...webhookUnsigned(f));
    if (!off.has('pan-in-logs')) out.push(...panInLogs(f));
    if (!off.has('protected-path')) out.push(...protectedPath(f, opts.protectedPaths ?? []));
  }
  return out.slice(0, MAX_FINDINGS);
}

export type { Hunk };

/** Default protected code paths: a change to ledger code needs an approver (reconciliation breaks). */
export const DEFAULT_PROTECTED_PATHS: ProtectedPath[] = [{ glob: '**/ledger/**', reason: 'Ledger and balances code' }];
