import { createClient, FunctionsHttpError } from '@supabase/supabase-js';
import { BackendError, fromDatabase, loginEmail, type Backend } from './types';

export function createSupabaseBackend(url: string, anonKey: string, phoneDomain: string): Backend {
  const client = createClient(url, anonKey, {
    // The session ends when the tab is closed, which is safer on shared computers.
    auth: { storage: window.sessionStorage, persistSession: true, autoRefreshToken: true },
  });

  return {
    mode: 'supabase',
    async userId() {
      const { data } = await client.auth.getSession();
      return data.session?.user.id ?? null;
    },
    onAuthChange(fn) {
      // Waiting a moment avoids a lock if fn calls Supabase.
      const { data } = client.auth.onAuthStateChange((event) => {
        if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') setTimeout(fn, 0);
      });
      return () => data.subscription.unsubscribe();
    },
    async signIn(identifier, password) {
      const { error } = await client.auth.signInWithPassword({ email: loginEmail(identifier, phoneDomain), password });
      if (!error) return;
      if (error.code === 'email_not_confirmed') throw new BackendError('email_not_confirmed');
      if (error.code === 'over_request_rate_limit') throw new BackendError('too_many_tries');
      throw new BackendError(error.status === 400 ? 'wrong_login' : 'network');
    },
    async signUp(email, password, fullName, fullNameEn, phone = '') {
      const { data, error } = await client.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: { data: { full_name: fullName.trim(), full_name_en: fullNameEn.trim() }, emailRedirectTo: window.location.origin + window.location.pathname },
      });
      if (error) {
        if (error.code === 'weak_password') throw new BackendError('weak_password');
        if (error.code === 'email_address_invalid' || error.code === 'validation_failed') throw new BackendError('invalid_email');
        if (error.code === 'user_already_exists') throw new BackendError('email_in_use');
        if (error.status === 429) throw new BackendError('too_many_tries');
        throw new BackendError('network');
      }
      // With a session the number is saved now; otherwise the person adds it on their profile after the email link.
      if (data.session && data.user && phone.trim()) {
        await client.rpc('save_my_details', { p_user: data.user.id, p_full_name: '', p_full_name_en: '', p_phone: phone.trim(), p_nid: '', p_bank: '' });
      }
      return data.session ? 'signed_in' : 'check_email';
    },
    async signOut() {
      const { error } = await client.auth.signOut({ scope: 'local' });
      // If they are still logged in, the screen must say so.
      if (error && (await client.auth.getSession()).data.session) throw new BackendError('network');
    },
    // The email holds a code, not a link. A link would put a login token in the page address,
    // which clashes with the app's own addresses, and it would not work on another device.
    async sendResetCode(email) {
      const address = email.trim().toLowerCase();
      if (!address.includes('@')) throw new BackendError('invalid_email');
      const { error } = await client.auth.resetPasswordForEmail(address);
      if (error) throw new BackendError(error.status === 429 ? 'too_many_tries' : 'network');
    },
    async resetPassword(email, code, password) {
      const check = await client.auth.verifyOtp({ email: email.trim().toLowerCase(), token: code.trim(), type: 'recovery' });
      if (check.error) throw new BackendError(check.error.status === 429 ? 'too_many_tries' : 'wrong_code');
      const { error } = await client.auth.updateUser({ password });
      if (error) {
        await client.auth.signOut({ scope: 'local' }); // the code logged them in, but the password has not changed
        throw new BackendError(error.code === 'weak_password' || error.code === 'same_password' ? error.code : 'network');
      }
      // Anyone who was using the old password is logged out too.
      const { error: failed } = await client.auth.signOut({ scope: 'global' });
      if (failed) await client.auth.signOut({ scope: 'local' });
    },
    async rpc<T>(name: string, args: Record<string, unknown> = {}) {
      const { data, error } = await client.rpc(name, args);
      if (error) throw fromDatabase(error);
      return data as T;
    },
    async select<T>(table: string, query = {}) {
      const q: { eq?: Record<string, string | boolean>; order?: string; desc?: boolean; limit?: number } = query;
      let request = client.from(table).select('*');
      for (const [column, value] of Object.entries(q.eq ?? {})) request = request.eq(column, value);
      const ordered = q.order ? request.order(q.order, { ascending: !q.desc }) : request;
      const { data, error } = await (q.limit ? ordered.limit(q.limit) : ordered);
      if (error) throw fromDatabase(error);
      return data as T[];
    },
    async insert(table, row) {
      const { error } = await client.from(table).insert(row);
      if (error) throw fromDatabase(error);
    },
    async update(table, key, patch) {
      let request = client.from(table).update(patch);
      for (const [column, value] of Object.entries(key)) request = request.eq(column, value);
      const { data, error } = await request.select();
      if (error) throw fromDatabase(error);
      if (!data?.length) throw new BackendError('access_denied');
    },
    async invoke<T>(name: string, body: Record<string, unknown>) {
      const { data, error } = await client.functions.invoke(name, { body });
      if (!error) return data as T;
      if (error instanceof FunctionsHttpError) {
        const reply = await error.context.json().catch(() => null);
        throw new BackendError(typeof reply?.error === 'string' ? reply.error : 'server_error');
      }
      throw new BackendError('network');
    },
    async upload(path, file) {
      const { error } = await client.storage.from('documents').upload(path, file, { contentType: file.type, upsert: false });
      if (error) throw new BackendError('upload_failed');
    },
    async download(path) {
      const { data, error } = await client.storage.from('documents').download(path);
      if (error) throw new BackendError('file_missing');
      return data;
    },
  };
}
