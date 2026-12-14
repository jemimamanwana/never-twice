// Payments incident types: the vocabulary Never Twice speaks (panel chips, agent prompt, seed data).
// Deterministic and explainable: each type is a set of phrase rules over the decision's own words,
// never the whole page, so one passing mention in a rationale doesn't label a guardrail.

export type IncidentTypeId =
  | 'duplicate-charge'
  | 'retry-without-idempotency'
  | 'webhook-signature-failure'
  | 'chargeback-spike'
  | 'reconciliation-break'
  | 'settlement-delay'
  | 'pci-scope-change';

type Rule = { all: RegExp[] };

export const INCIDENT_TYPES: { id: IncidentTypeId; label: string; rules: Rule[] }[] = [
  {
    id: 'duplicate-charge',
    label: 'Duplicate charge',
    rules: [{ all: [/\b(charged twice|double[- ]charg\w*|duplicate (card )?(charges?|payments?))\b/] }],
  },
  {
    id: 'retry-without-idempotency',
    label: 'Retry without idempotency key',
    rules: [
      { all: [/\bidempoten\w*/] },
      { all: [/\bretr(y|ies|ied|ying)\b/, /\b(payments?|charges?|card|authori[sz]\w*)\b/] },
    ],
  },
  {
    id: 'webhook-signature-failure',
    label: 'Webhook signature failure',
    rules: [{ all: [/\bwebhooks?\b/, /\b(sign\w*|hmac|unsigned|forge[sd]?)\b/] }],
  },
  { id: 'chargeback-spike', label: 'Chargeback spike', rules: [{ all: [/\bchargebacks?\b/] }] },
  { id: 'reconciliation-break', label: 'Reconciliation break', rules: [{ all: [/\breconcil\w*/] }] },
  {
    id: 'settlement-delay',
    label: 'Settlement delay',
    rules: [{ all: [/\b(settle\w*)\b/, /\b(delay\w*|late|lag\w*|stuck|unknown state|pending)\b/] }],
  },
  {
    id: 'pci-scope-change',
    label: 'PCI scope change',
    rules: [{ all: [/\bpci\b/] }, { all: [/\b(card (data|numbers?|details)|pan)\b/] }],
  },
];

const LABEL = new Map(INCIDENT_TYPES.map((t) => [t.id, t.label]));
export const incidentTypeLabel = (id: IncidentTypeId) => LABEL.get(id)!;

/** How a verdict names the harm: "This would repeat INC-12 (sev-1, duplicate charges to customers)." */
const PHRASE: Record<IncidentTypeId, string> = {
  'duplicate-charge': 'duplicate charges to customers',
  'retry-without-idempotency': 'payment retries without an idempotency key',
  'webhook-signature-failure': 'webhook signature failures',
  'chargeback-spike': 'a chargeback spike',
  'reconciliation-break': 'a reconciliation break',
  'settlement-delay': 'delayed settlement',
  'pci-scope-change': 'a PCI scope change',
};
export const incidentTypePhrase = (id: IncidentTypeId) => PHRASE[id];

/** Incident types a piece of text talks about, in INCIDENT_TYPES order. */
export function incidentTypesIn(text: string): IncidentTypeId[] {
  const t = text.toLowerCase();
  return INCIDENT_TYPES.filter((type) => type.rules.some((r) => r.all.every((re) => re.test(t)))).map((type) => type.id);
}

/**
 * Types for one ledger entry, from its title, statement and source title (the incident's name,
 * e.g. "Postmortem INC-12: Duplicate card charges"). The rationale is left out on purpose: it
 * explains consequences ("refunds, chargebacks…") rather than what the guardrail guards.
 */
export function incidentTypesOf(p: { title: string; statement: string; source: { title: string } }): IncidentTypeId[] {
  return incidentTypesIn(`${p.title}\n${p.statement}\n${p.source.title}`);
}
