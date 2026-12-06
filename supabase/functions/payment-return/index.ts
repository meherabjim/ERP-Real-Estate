// The gateway sends the customer's browser here after payment. It only redirects back to the app.
// It never changes a payment, because anyone can open this address.
import { env } from '../_shared/http.ts';

Deno.serve(() =>
  new Response(null, {
    status: 303,
    headers: { Location: `${env('APP_URL').replace(/\/$/, '')}/#/payments?returned=1` },
  })
);
