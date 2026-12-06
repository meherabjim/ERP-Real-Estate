import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { readConfirmation, verifySignature } from '../supabase/functions/_shared/sslcommerz';

const PASSWORD = 'store-password'; // made up for this test
const md5 = (v: string) => createHash('md5').update(v).digest('hex');

/** Signs a message in the way the SSLCommerz documentation describes. */
function sign(values: Record<string, string>, password = PASSWORD): Record<string, string> {
  const all: Record<string, string> = { ...values, store_passwd: md5(password) };
  const text = Object.keys(all).sort().map((k) => `${k}=${all[k]}`).join('&');
  return { ...values, verify_key: Object.keys(values).join(','), verify_sign: md5(text) };
}
const message = { tran_id: 'P1', status: 'VALID', val_id: 'V1', amount: '2000.00' };

describe('gateway signature', () => {
  it('accepts a correctly signed message', () => expect(verifySignature(sign(message), PASSWORD)).toBe(true));
  it.each([
    ['a changed value', { ...sign(message), amount: '1.00' }],
    ['a changed status', { ...sign({ ...message, status: 'FAILED' }), status: 'VALID' }],
    ['the wrong password', sign(message, 'other')],
    ['no signature', message],
    ['a status that was not signed', { ...sign({ tran_id: 'P1' }), status: 'VALID' }],
    ['a missing signed field', { ...sign(message), verify_key: 'tran_id,status,missing' }],
    ['a badly formed signature', { ...sign(message), verify_sign: 'zz' }],
  ])('rejects %s', (_name, form) => expect(verifySignature(form as Record<string, string>, PASSWORD)).toBe(false));
});

describe('gateway confirmation', () => {
  const good = { status: 'VALID', tran_id: 'P1', val_id: 'V1', amount: '2000.00', currency_type: 'BDT', risk_level: '0' };
  it('reads the amount and currency', () => {
    expect(readConfirmation(good, 'P1', 'V1')).toEqual({ kind: 'paid', amount: 2000, currency: 'BDT' });
  });
  it.each([
    ['not confirmed', { status: 'INVALID_TRANSACTION' }], ['for another payment', { tran_id: 'P2' }],
    ['with another validation id', { val_id: 'V2' }], ['risky', { risk_level: '1' }],
    ['missing a risk level', { risk_level: undefined }], ['without an amount', { amount: '' }],
  ])('sends a result that is %s to review', (_name, patch) => {
    expect(readConfirmation({ ...good, ...patch }, 'P1', 'V1').kind).toBe('review');
  });
});
