// Receives SSLCommerz messages (IPN). This is the only way an online payment can become "paid".
//   1. The signature must be valid.
//   2. For a success, SSLCommerz must also confirm the payment when asked directly.
//   3. The database checks the amount and currency, and ignores repeated messages.
// Card fields in the message are never stored or logged.
import { adminClient, check } from '../_shared/http.ts';
import { gatewayConfig } from '../_shared/gateway.ts';
import { confirmPayment, verifySignature } from '../_shared/sslcommerz.ts';

const FAILED = ['FAILED', 'CANCELLED', 'EXPIRED', 'UNATTEMPTED'];

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  try {
    const form = Object.fromEntries(new URLSearchParams(await req.text()));
    const config = gatewayConfig();
    if (!verifySignature(form, config.storePassword)) return new Response('Invalid signature', { status: 400 });

    const { tran_id: tranId, val_id: valId, status } = form;
    const admin = adminClient();
    const flag = async (detail: string) =>
      check(await admin.rpc('flag_gateway_review', { p_tran_id: tranId, p_val_id: valId || null, p_detail: detail }));

    if (status === 'VALID' || status === 'VALIDATED') {
      if (!valId) {
        await flag('the message has no validation id');
      } else {
        const result = await confirmPayment(config, tranId, valId);
        if (result.kind === 'review') {
          await flag(result.detail);
        } else {
          check(await admin.rpc('record_gateway_result', {
            p_tran_id: tranId, p_success: true, p_val_id: valId,
            p_amount: result.amount, p_currency: result.currency, p_detail: '',
          }));
        }
      }
    } else if (FAILED.includes(status)) {
      check(await admin.rpc('record_gateway_result', {
        p_tran_id: tranId, p_success: false, p_val_id: null, p_amount: null, p_currency: null, p_detail: status,
      }));
    } else {
      await flag('unknown status');
    }
    return new Response('OK');
  } catch (e) {
    // An error status shows the gateway that the message was not handled.
    console.error(e instanceof Error ? e.message : 'webhook error');
    return new Response('Not processed', { status: 500 });
  }
});
