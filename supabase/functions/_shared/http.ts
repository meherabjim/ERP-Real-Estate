import { createClient } from '@supabase/supabase-js';

export function env(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing setting: ${name}`);
  return value;
}

/** Full access to the database. Use it only after checking who is calling. */
export const adminClient = () =>
  createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

/** An error the app can show. `code` matches a message in src/lib/errors.ts. */
export class AppError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status = 400) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

/** Passes on database rule errors (P0001) and hides everything else. */
// deno-lint-ignore no-explicit-any
export function check(result: { data: any; error: { code?: string; message: string } | null }) {
  if (result.error) {
    if (result.error.code === 'P0001') throw new AppError(result.error.message);
    throw new Error(result.error.message);
  }
  return result.data;
}

/** Returns the user id from a session token that Supabase has verified. */
export async function callerId(req: Request): Promise<string> {
  const token = req.headers.get('Authorization')?.replace(/^Bearer /i, '');
  if (!token) throw new AppError('not_signed_in', 401);
  const { data, error } = await adminClient().auth.getUser(token);
  if (error || !data.user) throw new AppError('not_signed_in', 401);
  return data.user.id;
}

/** Runs a JSON function for the app. Browsers may call it only from APP_URL. */
export function serveJson(handler: (body: Record<string, unknown>, req: Request) => Promise<unknown>) {
  Deno.serve(async (req) => {
    const headers = {
      'Access-Control-Allow-Origin': new URL(env('APP_URL')).origin,
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      'Content-Type': 'application/json',
      Vary: 'Origin',
    };
    if (req.method === 'OPTIONS') return new Response('ok', { headers });
    try {
      if (req.method !== 'POST') throw new AppError('invalid_value', 405);
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== 'object') throw new AppError('invalid_value');
      return new Response(JSON.stringify(await handler(body, req)), { headers });
    } catch (e) {
      const known = e instanceof AppError;
      if (!known) console.error(e instanceof Error ? e.message : 'server error');
      return new Response(JSON.stringify({ error: known ? e.code : 'server_error' }), {
        status: known ? e.status : 500,
        headers,
      });
    }
  });
}

export const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
