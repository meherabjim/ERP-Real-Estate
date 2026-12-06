// Opens the gateway page for an online payment. The database checks every payment rule again here.
import { adminClient, AppError, callerId, check, env, serveJson, text } from '../_shared/http.ts';
import { gatewayConfig } from '../_shared/gateway.ts';
import { createSession } from '../_shared/sslcommerz.ts';

serveJson(async (body, req) => {
  const caller = await callerId(req);
  const paymentId = text(body.payment_id);
  if (!/^[0-9a-f-]{36}$/i.test(paymentId)) throw new AppError('not_found');
  const config = gatewayConfig(); // fail before a session is recorded if the gateway is not set up
  const admin = adminClient();
  const rows = check(await admin.rpc('begin_gateway_session', { p_payment: paymentId, p_caller: caller }));
  const session = rows?.[0];
  if (!session) throw new AppError('not_found');
  if (session.gateway_url) return { url: session.gateway_url };
  if (!session.customer_phone) throw new AppError('phone_missing');

  const url = await createSession(config, {
    tranId: session.tran_id,
    amount: Number(session.amount),
    label: session.label,
    customer: { name: session.customer_name, email: session.customer_email, phone: session.customer_phone },
    functionsUrl: `${env('SUPABASE_URL')}/functions/v1`,
  });
  check(await admin.rpc('save_gateway_url', { p_tran_id: session.tran_id, p_url: url }));
  return { url };
});
