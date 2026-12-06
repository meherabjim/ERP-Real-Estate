/**
 * SSLCommerz helpers. The signature and result checks are separate from the network calls,
 * so they can be unit tested. They are written for the SSLCommerz v4 API. Test them with
 * your own sandbox store before going live.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';

export interface GatewayConfig {
  storeId: string;
  storePassword: string;
  live: boolean;
}

const baseUrl = (c: GatewayConfig) => (c.live ? 'https://securepay.sslcommerz.com' : 'https://sandbox.sslcommerz.com');
const md5 = (value: string) => createHash('md5').update(value).digest('hex');

/** Checks the signature on a gateway message. SSLCommerz uses MD5, so successes are also confirmed separately. */
export function verifySignature(form: Record<string, string>, storePassword: string): boolean {
  const { verify_sign: sign, verify_key: keyList } = form;
  if (!sign || !keyList || !/^[0-9a-f]{32}$/i.test(sign)) return false;
  const keys = keyList.split(',');
  // The fields we rely on must be part of what was signed.
  if (!['tran_id', 'status'].every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => Object.hasOwn(form, k))) return false;
  const values: Record<string, string> = Object.fromEntries(keys.map((k) => [k, form[k]]));
  values.store_passwd = md5(storePassword);
  const signed = Object.keys(values).sort().map((k) => `${k}=${values[k]}`).join('&');
  return timingSafeEqual(Buffer.from(md5(signed)), Buffer.from(sign.toLowerCase()));
}

export type Confirmation =
  | { kind: 'paid'; amount: number; currency: string }
  | { kind: 'review'; detail: string };

/** Decides what the gateway's own confirmation means. Anything unexpected goes to manual review. */
export function readConfirmation(data: Record<string, unknown>, tranId: string, valId: string): Confirmation {
  const status = String(data.status ?? '');
  if (status !== 'VALID' && status !== 'VALIDATED') {
    return { kind: 'review', detail: 'the gateway did not confirm the payment' };
  }
  if (data.tran_id !== tranId || data.val_id !== valId) {
    return { kind: 'review', detail: 'the confirmation is for a different payment' };
  }
  if (String(data.risk_level) !== '0') return { kind: 'review', detail: 'the gateway marked the payment as risky' };
  const amount = Number(data.amount);
  if (!Number.isFinite(amount) || amount <= 0) return { kind: 'review', detail: 'the confirmation has no valid amount' };
  return { kind: 'paid', amount, currency: String(data.currency_type ?? data.currency ?? '') };
}

/** Asks the gateway directly whether the payment is real. It throws if the gateway cannot be reached. */
export async function confirmPayment(c: GatewayConfig, tranId: string, valId: string): Promise<Confirmation> {
  const query = new URLSearchParams({
    val_id: valId, store_id: c.storeId, store_passwd: c.storePassword, v: '1', format: 'json',
  });
  const res = await fetch(`${baseUrl(c)}/validator/api/validationserverAPI.php?${query}`, {
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Gateway confirmation failed with status ${res.status}`);
  return readConfirmation(await res.json(), tranId, valId);
}

export interface SessionInput {
  tranId: string;
  amount: number;
  label: string;
  customer: { name: string; email: string; phone: string };
  functionsUrl: string;
}

/** Opens a hosted payment page and returns its address. Card details are entered only there. */
export async function createSession(c: GatewayConfig, s: SessionInput): Promise<string> {
  const back = `${s.functionsUrl}/payment-return`;
  const res = await fetch(`${baseUrl(c)}/gwprocess/v4/api.php`, {
    method: 'POST',
    signal: AbortSignal.timeout(15000),
    body: new URLSearchParams({
      store_id: c.storeId, store_passwd: c.storePassword,
      total_amount: s.amount.toFixed(2), currency: 'BDT', tran_id: s.tranId,
      success_url: back, fail_url: back, cancel_url: back, ipn_url: `${s.functionsUrl}/payment-webhook`,
      cus_name: s.customer.name || 'Customer', cus_email: s.customer.email, cus_phone: s.customer.phone,
      cus_add1: 'Dhaka', cus_city: 'Dhaka', cus_country: 'Bangladesh',
      shipping_method: 'NO', num_of_item: '1',
      product_name: s.label, product_category: 'Service', product_profile: 'non-physical-goods',
    }),
  });
  const data = await res.json();
  const url = data?.GatewayPageURL;
  if (!res.ok || data?.status !== 'SUCCESS' || typeof url !== 'string' || !url.startsWith('https://')) {
    throw new Error('The gateway did not open a payment page');
  }
  return url;
}
