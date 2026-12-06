import { env } from './http.ts';
import type { GatewayConfig } from './sslcommerz.ts';

/** Uses the sandbox unless SSLCOMMERZ_LIVE is exactly "true". */
export const gatewayConfig = (): GatewayConfig => ({
  storeId: env('SSLCOMMERZ_STORE_ID'),
  storePassword: env('SSLCOMMERZ_STORE_PASSWORD'),
  live: Deno.env.get('SSLCOMMERZ_LIVE') === 'true',
});
