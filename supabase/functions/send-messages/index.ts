// Sends queued SMS and email. Run it every minute from a schedule, with the x-cron-secret header.
//
// PLACEHOLDER PROVIDER: it sends {"to","message"} as JSON with a bearer key. Change send() to
// match your SMS or email company. Never log a message, because it may contain a one-time code.
import { createHash, timingSafeEqual } from 'node:crypto';
import { adminClient, check, env } from '../_shared/http.ts';

const hash = (value: string) => createHash('sha256').update(value).digest();

async function send(channel: string, to: string | null, message: string): Promise<boolean> {
  const prefix = channel === 'sms' ? 'SMS' : 'EMAIL';
  const url = Deno.env.get(`${prefix}_API_URL`);
  if (!url || !to) return false;
  try {
    const res = await fetch(url, {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env(`${prefix}_API_KEY`)}` },
      body: JSON.stringify({ to, message }),
    });
    await res.body?.cancel();
    return res.ok;
  } catch {
    return false;
  }
}

Deno.serve(async (req) => {
  if (!timingSafeEqual(hash(req.headers.get('x-cron-secret') ?? ''), hash(env('CRON_SECRET')))) {
    return new Response('Not allowed', { status: 401 });
  }
  if (!Deno.env.get('SMS_API_URL') && !Deno.env.get('EMAIL_API_URL')) {
    return new Response('No SMS or email provider is set up', { status: 503 });
  }
  const admin = adminClient();
  const messages: { id: string; channel: string; recipient: string | null; body: string }[] =
    check(await admin.rpc('claim_messages', { p_limit: 20 })) ?? [];
  let sent = 0;
  for (const m of messages) {
    const ok = await send(m.channel, m.recipient, m.body);
    check(await admin.rpc('finish_message', { p_id: m.id, p_ok: ok }));
    if (ok) sent += 1;
  }
  return Response.json({ claimed: messages.length, sent });
});
