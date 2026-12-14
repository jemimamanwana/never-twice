import axios from 'axios';

const MAX_ATTEMPTS = 3;

export async function chargeCard(token: string, amountCents: number) {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await axios.post('https://gateway.example/v1/charges', { token, amount: amountCents }, { timeout: 5000 });
      return res.data;
    } catch (e) {
      if (attempt === MAX_ATTEMPTS) throw e; // retry on timeout
    }
  }
}
