import axios from 'axios';
import { randomUUID } from 'crypto';

const MAX_ATTEMPTS = 3;

export async function chargeCard(token: string, amountCents: number) {
  const idempotencyKey = randomUUID(); // same key on every attempt, so the gateway charges once
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await axios.post('https://gateway.example/v1/charges', { token, amount: amountCents }, { timeout: 5000, headers: { 'Idempotency-Key': idempotencyKey } });
      return res.data;
    } catch (e) {
      if (attempt === MAX_ATTEMPTS) throw e;
    }
  }
}
