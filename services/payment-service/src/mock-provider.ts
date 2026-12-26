import { randomBytes } from 'node:crypto';

/**
 * A fake payment gateway with predictable outcomes so every path can be tested:
 *   card ending 0002 -> declined, 0069 -> insufficient funds, 0119 -> provider timeout
 *   mobile money number ending 000 -> declined
 *   MOCK_FAILURE_RATE (0..1) adds random failures, MOCK_LATENCY_MS sets average delay.
 */
export type ChargeRequest =
  | { method: 'CARD'; amount: number; currency: string; cardNumber: string }
  | { method: 'MOBILE_MONEY'; amount: number; currency: string; phone: string };

export type ChargeResult = { ok: true; providerRef: string } | { ok: false; reason: string };

const latency = Number(process.env.MOCK_LATENCY_MS ?? 600);
const failureRate = Number(process.env.MOCK_FAILURE_RATE ?? 0);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ref = (prefix: string) => `${prefix}_${randomBytes(8).toString('hex')}`;

export async function charge(req: ChargeRequest): Promise<ChargeResult> {
  await sleep(latency * (req.method === 'MOBILE_MONEY' ? 2.5 : 1) * (0.5 + Math.random()));

  if (req.method === 'CARD') {
    const digits = req.cardNumber.replace(/\D/g, '');
    if (digits.endsWith('0002')) return { ok: false, reason: 'Card declined by issuer' };
    if (digits.endsWith('0069')) return { ok: false, reason: 'Insufficient funds' };
    if (digits.endsWith('0119')) {
      await sleep(10_000);
      throw new Error('Payment provider timed out');
    }
  } else if (req.phone.replace(/\D/g, '').endsWith('000')) {
    return { ok: false, reason: 'Mobile money request was declined on the phone' };
  }

  if (Math.random() < failureRate) return { ok: false, reason: 'Provider error, please try again' };
  return { ok: true, providerRef: ref(req.method === 'CARD' ? 'ch' : 'momo') };
}

export async function refund(_providerRef: string | null, _amount: number): Promise<string> {
  await sleep(latency * (0.5 + Math.random()));
  return ref('re');
}
