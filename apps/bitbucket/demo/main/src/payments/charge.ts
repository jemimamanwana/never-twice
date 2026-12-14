import axios from 'axios';

export async function chargeCard(token: string, amountCents: number) {
  const res = await axios.post('https://gateway.example/v1/charges', { token, amount: amountCents });
  return res.data;
}
