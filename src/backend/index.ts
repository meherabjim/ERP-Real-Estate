import type { Backend } from './types';

/**
 * Chooses where the data is kept:
 *   1. This project's own server, with VITE_SERVER_MODE (`npm start` and `npm run dev`).
 *   2. Supabase, when its settings are present.
 *   3. Sample data in the browser, only with VITE_DEMO_MODE (`npm run dev:demo`). It is for developers and tests.
 * A build with no settings shows a setup message. No other build includes the sample data.
 */
export async function createBackend(): Promise<Backend | null> {
  if (import.meta.env.VITE_DEMO_MODE === 'true') {
    const { createDemoBackend } = await import('./local');
    return createDemoBackend();
  }
  if (import.meta.env.VITE_SERVER_MODE === 'true') {
    const { createServerBackend } = await import('./server');
    return createServerBackend();
  }
  const { VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: key, VITE_PHONE_LOGIN_DOMAIN: domain } = import.meta.env;
  if (!url || !key || !domain) return null;
  const { createSupabaseBackend } = await import('./supabase');
  return createSupabaseBackend(url, key, domain);
}
