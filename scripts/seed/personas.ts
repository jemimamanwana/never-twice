import { bold, mention, type Inline } from './adf.js';

export const PERSONAS = {
  thandi: { name: 'Thandi Mokoena', role: 'Payments tech lead' },
  kagiso: { name: 'Kagiso Dube', role: 'Ledger & data engineer' },
  lerato: { name: 'Lerato Nkosi', role: 'Platform security engineer' },
  neo: { name: 'Neo Sithole', role: 'Mobile engineer' },
  amara: { name: 'Amara Okafor', role: 'Engineering manager, notifications' },
} as const;

export type PersonaId = keyof typeof PERSONAS;

/** Parses SEED_PERSONA_ACCOUNTS ("thandi=557058:abc,neo=..."). Unknown personas are an error, not ignored. */
export function parsePersonaAccounts(raw: string | undefined): Partial<Record<PersonaId, string>> {
  const out: Partial<Record<PersonaId, string>> = {};
  for (const pair of (raw ?? '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const [k, v] = pair.split('=').map((s) => s.trim());
    if (!(k in PERSONAS) || !v) throw new Error(`SEED_PERSONA_ACCOUNTS: bad entry "${pair}"`);
    out[k as PersonaId] = v;
  }
  return out;
}

/**
 * Renders a persona as a real @mention when mapped to an account, else as a bold name.
 * We never invent accountIds: unmapped people stay plain text.
 */
export const makeWho = (accounts: Partial<Record<PersonaId, string>>) => (id: PersonaId): Inline =>
  accounts[id] ? mention(accounts[id]!, PERSONAS[id].name) : bold(PERSONAS[id].name);

export type Who = ReturnType<typeof makeWho>;
