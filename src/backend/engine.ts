/**
 * Runs requests against a Postgres (PGlite) database as one user, with the same roles and
 * access rules as Supabase. The server and the tests with sample data both use it.
 * The caller must check who the user is first. Nothing here trusts a user id sent by a browser.
 */
import type { PGlite } from '@electric-sql/pglite';
import type { Transaction } from '@electric-sql/pglite';
import { maxFile } from './limits';
import { actAs, callFunction, createLogin, ident, runAs } from './localDb';
import { BackendError, fromDatabase, loginEmail, type Query, type ViewTarget } from './types';

export { maxFile };
/** The person shown when an admin looks at a role. They are never saved, so this id is never used for a real person. */
export const ROLE_VIEW_ID = '00000000-0000-4000-8000-000000000001';
export const VIEW_ROLES = ['landowner', 'staff']; // every customer has the same dashboard
export const FILE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const MAX_ROWS = 5000;

export const validEmail = (email: string) => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

/** bcrypt uses only the first 72 bytes, so a longer password would be cut without warning. */
export function checkPassword(password: unknown): asserts password is string {
  if (typeof password !== 'string' || password.length < 8) throw new BackendError('weak_password');
  if (new TextEncoder().encode(password).length > 72) throw new BackendError('long_password');
}

/** JSON values must be sent as text. Arrays of plain values are sent as they are. */
const toParam = (value: unknown) =>
  value !== null && typeof value === 'object' && !(Array.isArray(value) && value.every((v) => typeof v !== 'object'))
    ? JSON.stringify(value) : value;

export async function guard<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    throw e instanceof BackendError ? e : fromDatabase(e as { code?: string });
  }
}

/** Reads rows from one table, with the access rules of the transaction's user. */
async function selectRows<T>(tx: Transaction, table: string, query: Query): Promise<T[]> {
  const eq = Object.entries(query.eq ?? {});
  const where = eq.length ? ` where ${eq.map(([k], i) => `${ident(k)} = $${i + 1}`).join(' and ')}` : '';
  const order = query.order ? ` order by ${ident(query.order)} ${query.desc ? 'desc' : 'asc'}` : '';
  const wanted = Number.isFinite(query.limit) ? Math.max(0, Math.trunc(query.limit!)) : MAX_ROWS;
  // Going through JSON gives numbers and dates in the same form as the Supabase API.
  const { rows } = await tx.query<{ row: T }>(
    `select to_jsonb(t) as row from (select * from public.${ident(table)}${where}${order} limit ${Math.min(wanted, MAX_ROWS)}) t`,
    eq.map(([, v]) => v));
  return rows.map((r) => r.row);
}

/** `phoneDomain` ends the internal login address of people who log in with a phone number. */
export function createEngine(db: PGlite, phoneDomain: string, rounds = 6) {
  type User = string | null;
  const asUser = <T>(user: User, work: Parameters<typeof runAs<T>>[3]) =>
    guard(() => runAs(db, user ? 'authenticated' : 'anon', user, work));
  const asService = <T>(fn: string, args: Record<string, unknown> = {}) =>
    guard(() => runAs(db, 'service_role', null, (tx) => callFunction(tx, fn, args))) as Promise<T>;

  return {
    asService,

    /** Returns the user's id if the password is correct. */
    async checkLogin(identifier: string, password: string): Promise<string> {
      const email = loginEmail(identifier, phoneDomain);
      // An unknown address is checked against a random hash, so it takes about as long as a wrong password.
      const { rows } = await guard(() => db.query<{ id: string | null; ok: boolean }>(
        `with found as (select id, encrypted_password as hash from auth.users where email = $1)
         select (select id from found) as id,
                extensions.crypt($2, coalesce((select hash from found), extensions.gen_salt('bf', $3::int))) = (select hash from found) as ok`,
        [email, password, rounds]));
      if (!rows[0].id || rows[0].ok !== true) throw new BackendError('wrong_login');
      return rows[0].id;
    },

    /** Checks the password of someone who is already logged in. */
    async checkOwnPassword(user: string, password: string) {
      const { rows } = await guard(() => db.query<{ ok: boolean }>(
        'select extensions.crypt($2, encrypted_password) = encrypted_password as ok from auth.users where id = $1', [user, password]));
      if (rows[0]?.ok !== true) throw new BackendError('wrong_password');
    },

    /**
     * A new account. With `agree`, the sign-up form's checkbox, the terms and the use of data are accepted, and then the
     * mobile number is kept, all in one transaction, so a refused number leaves no account behind.
     */
    async createAccount(email: string, password: string, name: string, nameEn: string, extra: { phone?: string; agree?: boolean } = {}): Promise<string> {
      const phone = (extra.phone ?? '').trim();
      const address = email.trim().toLowerCase();
      // Nobody may claim the login address that belongs to someone else's phone number.
      if (!validEmail(address) || address.endsWith(`@${phoneDomain}`)) throw new BackendError('invalid_email');
      checkPassword(password);
      if (name.trim().length < 2 || name.length > 120 || nameEn.length > 120) throw new BackendError('name_required');
      try {
        return await db.transaction(async (tx) => {
          const id = await createLogin(tx, address, password, name.trim(), nameEn.trim(), rounds);
          if (extra.agree || phone) await actAs(tx, 'authenticated', id);
          if (extra.agree) await callFunction(tx, 'accept_legal');
          if (phone) await callFunction(tx, 'save_my_details', { p_user: id, p_full_name: '', p_full_name_en: '', p_phone: phone, p_nid: '', p_bank: '' });
          return id;
        });
      } catch (e) {
        throw (e as { code?: string }).code === '23505' ? new BackendError('email_in_use') : fromDatabase(e as { code?: string });
      }
    },

    setPassword: (user: string, password: string) => {
      checkPassword(password);
      return guard(() => db.query(
        `update auth.users set encrypted_password = extensions.crypt($1, extensions.gen_salt('bf', $3::int)) where id = $2`, [password, user, rounds]));
    },

    rpc: <T>(user: User, fn: string, args: Record<string, unknown> = {}) =>
      asUser(user, (tx) => callFunction(tx, fn, args)) as Promise<T>,

    select: <T>(user: User, table: string, query: Query = {}): Promise<T[]> => asUser(user, (tx) => selectRows<T>(tx, table, query)),

    /**
     * Reads as someone else, for an admin. The database applies that person's own access rules,
     * refuses every change, and then undoes the transaction. The caller must check the admin first.
     */
    readAs: <T>(target: ViewTarget, work: (tx: Transaction) => Promise<T>): Promise<T> => guard(() => db.transaction(async (tx) => {
      const user = 'user' in target ? target.user : ROLE_VIEW_ID;
      if ('role' in target) {
        // This person exists only until the transaction is undone, so the audit log and its numbering stay unchanged.
        await tx.exec('set local session_replication_role = replica');
        await tx.query(`insert into auth.users (id, email) values ($1, 'role-view@button.invalid')`, [user]);
        await tx.query(
          `insert into public.profiles (id, full_name, full_name_en, role, activated_at, queues)
           select $1, label_bn, label_en, role, now(),
                  case when role = 'staff' then array['new_applications','document_review','site_visit','payment_verification'] else '{}' end
           from public.role_defaults where role = $2`, [user, target.role]);
        // They have accepted the terms, so pages work as they do for someone who has finished signing up.
        await tx.query(`insert into public.consents (user_id, legal_document_id, method, recorded_by) select $1, id, 'self', $1 from app.current_legal()`, [user]);
        await tx.exec('set local session_replication_role = origin');
      }
      await tx.exec('set local transaction_read_only = on');
      await actAs(tx, 'authenticated', user);
      const result = await work(tx);
      await tx.rollback();
      return result;
    })) as Promise<T>,

    async insert(user: User, table: string, row: Record<string, unknown>) {
      const keys = Object.keys(row);
      if (!keys.length) throw new BackendError('invalid_value');
      await asUser(user, (tx) => tx.query(
        `insert into public.${ident(table)} (${keys.map(ident).join(', ')}) values (${keys.map((_, i) => `$${i + 1}`).join(', ')})`,
        keys.map((k) => toParam(row[k]))));
    },

    /** Fails if no row was changed. It always needs a key, so one request cannot change every row. */
    async update(user: User, table: string, key: Record<string, string>, patch: Record<string, unknown>) {
      const set = Object.keys(patch);
      const match = Object.keys(key);
      if (!set.length || !match.length) throw new BackendError('invalid_value');
      const result = await asUser(user, (tx) => tx.query(
        `update public.${ident(table)} set ${set.map((k, i) => `${ident(k)} = $${i + 1}`).join(', ')}
         where ${match.map((k, i) => `${ident(k)} = $${set.length + i + 1}`).join(' and ')} returning 1`,
        [...set.map((k) => toParam(patch[k])), ...match.map((k) => key[k])]));
      if (!result.rows.length) throw new BackendError('access_denied');
    },

    requestActivation: (phone: string) => asService('request_activation', { p_phone: phone }),

    /** Returns the user's id, so the caller can end any old logins. */
    async completeActivation(phone: string, code: string, password: string): Promise<string> {
      checkPassword(password);
      const id = await asService<string | null>('complete_activation', { p_phone: phone, p_code: code });
      if (!id) throw new BackendError('wrong_code');
      await this.setPassword(id, password);
      return id;
    },

    async upload(user: string, path: string, type: string, size: number, base64: string) {
      if (size > maxFile(path) || !FILE_TYPES.includes(type)) throw new BackendError('upload_failed');
      await asUser(user, async (tx) => {
        await tx.query(`insert into storage.objects (bucket_id, name, owner_id, metadata) values ('documents', $1, $2, $3)`,
          [path, user, JSON.stringify({ mimetype: type, size })]);
        // The access rules have passed. Saving the contents needs the database owner.
        await tx.exec('reset role');
        await tx.query('insert into storage.demo_blobs (name, data_url) values ($1, $2)', [path, `data:${type};base64,${base64}`]);
      });
    },

    /** Returns a data URL. open_file() must have allowed the download first. */
    async download(user: string, path: string): Promise<string> {
      const url = await asUser(user, async (tx) => {
        const allowed = await tx.query(`select 1 from storage.objects where bucket_id = 'documents' and name = $1`, [path]);
        if (!allowed.rows.length) throw new BackendError('file_missing');
        await tx.exec('reset role');
        const { rows } = await tx.query<{ data_url: string }>('select data_url from storage.demo_blobs where name = $1', [path]);
        return rows[0]?.data_url;
      });
      if (!url) throw new BackendError('file_missing');
      return url;
    },

    /** Records a login for the audit log: who, and the browser's description of the device. */
    async recordLogin(user: string, device: string) {
      await db.query('insert into public.login_log (user_id, device) values ($1, $2)', [user, device.slice(0, 300)]);
    },

    /** Messages that have not been sent, newest first. */
    async unsentMessages() {
      const { rows } = await db.query<{ row: { id: string; user_id: string; user_name: string; channel: string; body: string; created_at: string } }>(
        `select jsonb_build_object('id', o.id, 'user_id', o.user_id, 'user_name', p.full_name, 'channel', o.channel,
                'body', app.decrypt(o.body_enc), 'created_at', o.created_at) as row
         from app.outbox o join public.profiles p on p.id = o.user_id
         where o.body_enc is not null order by o.created_at desc limit 30`);
      return rows.map((r) => r.row);
    },
  };
}
export { selectRows };
