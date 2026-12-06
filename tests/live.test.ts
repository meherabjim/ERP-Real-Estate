import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error This is a plain script without types.
import { liveProblems } from '../scripts/check-live.mjs';

const jwt = (role: string) => `h.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.s`;
const GOOD = {
  VITE_DEMO_MODE: 'false', VITE_SUPABASE_URL: 'https://abcd.supabase.co', VITE_SUPABASE_ANON_KEY: jwt('anon'),
  VITE_PHONE_LOGIN_DOMAIN: 'phone.real-company.com.bd',
};

describe('live build check', () => {
  it('accepts correct settings, with either kind of public key', () => {
    expect(liveProblems(GOOD)).toEqual([]);
    expect(liveProblems({ ...GOOD, VITE_SUPABASE_ANON_KEY: 'sb_publishable_abc' })).toEqual([]);
  });

  it.each([
    ['the demo', { VITE_DEMO_MODE: 'true' }],
    ['the setting for the project\'s own server', { VITE_SERVER_MODE: 'true' }],
    ['a secret service role key', { VITE_SUPABASE_ANON_KEY: jwt('service_role') }],
    ['a new secret key', { VITE_SUPABASE_ANON_KEY: 'sb_secret_abc' }],
    ['a placeholder key', { VITE_SUPABASE_ANON_KEY: 'YOUR-ANON-KEY' }],
    ['a placeholder address', { VITE_SUPABASE_URL: 'https://YOUR-PROJECT.supabase.co' }],
    ['an address without https', { VITE_SUPABASE_URL: 'http://abcd.supabase.co' }],
    ['a placeholder phone domain', { VITE_PHONE_LOGIN_DOMAIN: 'phone.your-company.com' }],
    ['a public setting with a secret name', { VITE_SMS_SECRET: 'x' }],
  ])('refuses %s', (_, change) => {
    expect(liveProblems({ ...GOOD, ...change }).length).toBeGreaterThan(0);
  });

  it('missing settings are refused', () => {
    expect(liveProblems({}).length).toBe(3);
  });

  it('both hosts send the same security headers', () => {
    const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    const vercel = JSON.parse(read('vercel.json')).headers[0].headers as { key: string; value: string }[];
    const netlify = read('public/_headers').split(/\r?\n/).slice(1).filter((l) => l.trim()).map((l) => {
      const [key, ...value] = l.trim().split(': ');
      return { key, value: value.join(': ') };
    });
    expect(netlify).toEqual(vercel);
  });
});

describe('password reset on Supabase', () => {
  const auth = {
    resetPasswordForEmail: vi.fn(), verifyOtp: vi.fn(), updateUser: vi.fn(), signOut: vi.fn(),
    onAuthStateChange: vi.fn(), getSession: vi.fn(),
  };
  afterEach(() => { vi.resetAllMocks(); vi.unstubAllGlobals(); vi.resetModules(); vi.doUnmock('@supabase/supabase-js'); });

  async function backend() {
    vi.stubGlobal('window', { sessionStorage: {}, location: { origin: '', pathname: '' } });
    vi.doMock('@supabase/supabase-js', () => ({ createClient: () => ({ auth }), FunctionsHttpError: class {} }));
    const { createSupabaseBackend } = await import('../src/backend/supabase');
    return createSupabaseBackend('https://x.supabase.co', 'key', 'phone.test');
  }

  it('sends a code without saying whether the account exists', async () => {
    const b = await backend();
    auth.resetPasswordForEmail.mockResolvedValue({ error: null });
    await b.sendResetCode(' Me@Example.com ');
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('me@example.com');
    await expect(b.sendResetCode('01711111111')).rejects.toMatchObject({ code: 'invalid_email' });
    auth.resetPasswordForEmail.mockResolvedValue({ error: { status: 429 } });
    await expect(b.sendResetCode('me@example.com')).rejects.toMatchObject({ code: 'too_many_tries' });
  });

  it('changes the password only after the code is correct, then logs out every device', async () => {
    const b = await backend();
    auth.verifyOtp.mockResolvedValue({ error: { status: 403 } });
    await expect(b.resetPassword('me@example.com', '123456', 'new-password')).rejects.toMatchObject({ code: 'wrong_code' });
    expect(auth.updateUser).not.toHaveBeenCalled();
    auth.verifyOtp.mockResolvedValue({ error: null });
    auth.updateUser.mockResolvedValue({ error: null });
    auth.signOut.mockResolvedValue({ error: null });
    await b.resetPassword('me@example.com', '123456', 'new-password');
    expect(auth.verifyOtp).toHaveBeenCalledWith({ email: 'me@example.com', token: '123456', type: 'recovery' });
    expect(auth.updateUser).toHaveBeenCalledWith({ password: 'new-password' });
    expect(auth.signOut).toHaveBeenLastCalledWith({ scope: 'global' });
  });

  it('logs out again if the new password is refused', async () => {
    const b = await backend();
    auth.verifyOtp.mockResolvedValue({ error: null });
    auth.updateUser.mockResolvedValue({ error: { code: 'weak_password' } });
    auth.signOut.mockResolvedValue({ error: null });
    await expect(b.resetPassword('me@example.com', '123456', 'password')).rejects.toMatchObject({ code: 'weak_password' });
    expect(auth.signOut).toHaveBeenLastCalledWith({ scope: 'local' });
  });
});
