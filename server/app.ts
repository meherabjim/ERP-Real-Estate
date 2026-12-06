/**
 * The web server: it logs people in, checks every request and passes it to the database,
 * which applies the access rules. It also serves the built website.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { checkPassword, createEngine, FILE_TYPES, guard, maxFile, ROLE_VIEW_ID, selectRows, validEmail, VIEW_ROLES } from '../src/backend/engine';
import { callFunction, createLogin } from '../src/backend/localDb';
import { BackendError, loginEmail, type Query, type SetupStatus, type ViewTarget } from '../src/backend/types';

export interface ServerOptions {
  /** Host names that people may use, without the port. This also blocks DNS rebinding. */
  hosts: string[];
  /** True when people reach the site over https. Always true on the internet. */
  https: boolean;
  /** True only behind your own reverse proxy that sets X-Forwarded-For. */
  proxy: boolean;
  /** The admin button works without a password. Only for a site that nobody else can reach. */
  adminButton: boolean;
  /** True for the separate website with made-up data. It always says so on every page. */
  showcase?: boolean;
  /** Only the admin uses the site: nobody can create or activate an account. */
  adminOnly?: boolean;
  /** Finds the showcase running on this computer. Only for a site that nobody else can reach. */
  findShowcase?: () => Promise<number | null>;
  /** True when an SMS company is connected. */
  sms: boolean;
  /** Checked soil report data. Each file names the exact PDF it belongs to. */
  soilData?: string;
  /** The built website. Left out in tests. */
  site?: string;
}

/** For accounts that log in with a phone number. ".invalid" can never be a real address. */
export const PHONE_DOMAIN = 'phone.invalid';
/** A made-up person with records of their own. The user button opens this account, only in the showcase. */
const SHOWCASE_USER = 'tenant@showcase.invalid';
/** The account that the admin button opens. Its password is random and nobody knows it. */
const BUTTON_ADMIN = 'admin@button.invalid';
const ROUNDS = 10;
const SESSION_HOURS = 12;
const VIEW_HOURS = 2;
const RESET_MINUTES = 30;
const RESET_TRIES = 5;
const MAX_JSON = 2 * 1024 * 1024;

const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const text = (value: unknown, max = 500) => {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' || value.length > max) throw new BackendError('invalid_value');
  return value;
};
const object = (value: unknown): Record<string, any> => {
  if (value === undefined) return {};
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new BackendError('invalid_value');
  return value as Record<string, any>;
};

/** Limits how often something can be tried. It is kept in memory, so restarting the server clears it. */
class Limiter {
  private readonly counts = new Map<string, { n: number; until: number }>();

  check(key: string, max: number, minutes: number) {
    const now = Date.now();
    if (this.counts.size > 10000) for (const [k, v] of this.counts) if (v.until < now) this.counts.delete(k);
    const entry = this.counts.get(key);
    if (!entry || entry.until < now) this.counts.set(key, { n: 1, until: now + minutes * 60000 });
    else if (entry.n >= max) throw new BackendError('too_many_tries');
    else entry.n += 1;
  }

  clear(key: string) {
    this.counts.delete(key);
  }
}

async function readBody(req: IncomingMessage, max: number): Promise<Buffer> {
  if (Number(req.headers['content-length'] ?? 0) > max) throw new BackendError('file_size');
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    size += (part as Buffer).length;
    if (size > max) throw new BackendError('file_size');
    parts.push(part as Buffer);
  }
  return Buffer.concat(parts);
}

/** Checks the first bytes, so a web page or program cannot be uploaded as a picture. */
function looksLike(type: string, b: Buffer): boolean {
  const ascii = (from: number, to: number) => b.subarray(from, to).toString('latin1');
  if (type === 'image/jpeg') return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (type === 'image/png') return b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (type === 'image/webp') return ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP';
  return type === 'application/pdf' && ascii(0, 5) === '%PDF-';
}

const isLoopback = (address: string | undefined) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address ?? '');

/** Both steps succeed or neither does. bootstrap_admin() refuses if there is already an admin. */
export const createFirstAdmin = (db: PGlite, email: string, password: string, name: string, nameEn: string) => guard(() => db.transaction(async (tx) => {
  const id = await createLogin(tx, email, password, name, nameEn, ROUNDS);
  await tx.query('select app.bootstrap_admin($1)', [email]);
  return id;
})) as Promise<string>;

/**
 * Adds another admin, from the server's own computer. The password is random and nobody knows it.
 * An existing admin creates a password code, so each person chooses their own password.
 */
export async function addAdmin(db: PGlite, email: string, name: string, nameEn: string): Promise<string> {
  const address = email.trim().toLowerCase();
  if (!validEmail(address) || address.endsWith('.invalid')) throw new BackendError('invalid_email');
  if (name.trim().length < 2 || nameEn.trim().length < 2 || name.length > 120 || nameEn.length > 120) throw new BackendError('name_required');
  if (/[\u0980-\u09FF]/.test(nameEn)) throw new BackendError('english_name');
  return guard(() => db.transaction(async (tx) => {
    const { rows } = await tx.query(`select 1 from public.profiles where role = 'super_admin' and active`);
    if (!rows.length) throw new BackendError('not_found'); // the first admin is created on the website
    const id = await createLogin(tx, address, randomBytes(32).toString('base64url'), name.trim(), nameEn.trim(), ROUNDS);
    await tx.query(`update public.profiles set role = 'super_admin' where id = $1`, [id]); // the audit log records this
    return id;
  })) as Promise<string>;
}

/** Admin accounts prepared in advance: nobody has logged in to them or accepted the terms. */
const READY = `select p.id, u.email, p.full_name as name, p.full_name_en as name_en,
    coalesce(d.phone_hash is not null, false) as phone, coalesce(d.nid_hash is not null, false) as nid
  from public.profiles p join auth.users u on u.id = p.id left join app.personal_data d on d.user_id = p.id
  where p.role = 'super_admin' and p.active and u.email <> '${BUTTON_ADMIN}'
    and not exists (select 1 from public.consents c where c.user_id = p.id)
    and not exists (select 1 from auth.sessions s where s.user_id = p.id)`;
/** test01@example.com becomes t***@example.com. */
export const maskEmail = (email: string) => email.replace(/^(.)[^@]*/, '$1***');
interface ReadyAdmin { id: string; email: string; name: string; name_en: string; phone: boolean; nid: boolean }

export function createApp(db: PGlite, options: ServerOptions): RequestListener {
  // Browsers share cookies between ports, so the showcase uses another name and cannot log anyone out of the real site.
  const COOKIE = options.showcase ? 'erp_showcase' : 'erp_session';
  const engine = createEngine(db, PHONE_DOMAIN, ROUNDS);
  const limits = new Limiter();

  const address = (req: IncomingMessage) => {
    const forwarded = options.proxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1)?.trim() : '';
    return forwarded || req.socket.remoteAddress || 'unknown';
  };
  /** True only for someone using this computer, and never for a request that came through a proxy. */
  const onThisComputer = (req: IncomingMessage) =>
    isLoopback(req.socket.remoteAddress) && !req.headers['x-forwarded-for'] && !req.headers.forwarded && !options.proxy;

  /* Sessions ------------------------------------------------------------------------------- */

  const token = (req: IncomingMessage) => {
    const found = (req.headers.cookie ?? '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`));
    const value = found?.slice(COOKIE.length + 1) ?? '';
    return /^[\w-]{43}$/.test(value) ? value : null;
  };
  // JavaScript cannot read this cookie, and other websites cannot make the browser send it.
  const setCookie = (res: ServerResponse, value: string, seconds?: number) => res.setHeader('Set-Cookie',
    `${COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/api${options.https ? '; Secure' : ''}${seconds === undefined ? '' : `; Max-Age=${seconds}`}`);

  async function currentUser(req: IncomingMessage): Promise<string | null> {
    const value = token(req);
    if (!value) return null;
    const { rows } = await db.query<{ user_id: string }>(
      `select s.user_id from auth.sessions s join public.profiles p on p.id = s.user_id
       where s.token_hash = $1 and s.expires_at > now() and p.active`, [hash(value)]);
    return rows[0]?.user_id ?? null;
  }
  async function startSession(req: IncomingMessage, res: ServerResponse, user: string) {
    const old = token(req);
    if (old) await db.query('delete from auth.sessions where token_hash = $1', [hash(old)]);
    await db.query('delete from auth.sessions where expires_at < now()');
    const value = randomBytes(32).toString('base64url');
    await db.query(`insert into auth.sessions (token_hash, user_id, expires_at) values ($1, $2, now() + make_interval(hours => $3))`,
      [hash(value), user, SESSION_HOURS]);
    setCookie(res, value);
  }
  const endSessions = (user: string) => db.query('delete from auth.sessions where user_id = $1', [user]);

  const isAdmin = async (user: string | null) => (user ? (await engine.rpc<{ role: string } | null>(user, 'my_profile'))?.role === 'super_admin' : false);
  /** Uses any admin, even a deactivated one, so nobody can start again as the first admin. */
  async function adminState(req: IncomingMessage) {
    const { rows } = await db.query<{ id: string; email: string; active: boolean }>(
      `select p.id, u.email, p.active from public.profiles p join auth.users u on u.id = p.id where p.role = 'super_admin'`);
    const behindButton = rows.find((r) => r.email === BUTTON_ADMIN);
    const here = onThisComputer(req);
    return {
      id: behindButton?.id,
      needed: here && rows.length === 0,
      button: here && options.adminButton && (rows.length === 0 || behindButton?.active === true),
    };
  }
  /** The real site never has this: everyone there uses their own account. */
  async function showcaseUser(req: IncomingMessage): Promise<string | null> {
    if (!options.showcase || !onThisComputer(req)) return null;
    const { rows } = await db.query<{ id: string }>(
      `select p.id from public.profiles p join auth.users u on u.id = p.id where u.email = $1 and p.active and p.role = 'landowner'`, [SHOWCASE_USER]);
    return rows[0]?.id ?? null;
  }
  /** Addresses ending in ".invalid" belong to the server: phone logins and the admin button. */
  const realEmail = (value: unknown) => {
    const email = text(value, 254).trim().toLowerCase();
    if (!validEmail(email) || email.endsWith('.invalid')) throw new BackendError('invalid_email');
    return email;
  };
  /* Requests --------------------------------------------------------------------------------- */

  interface Context { req: IncomingMessage; res: ServerResponse; user: string | null; body: Record<string, any> }
  const signedIn = (c: Context) => {
    if (!c.user) throw new BackendError('not_signed_in');
    return c.user;
  };

  const requireAdmin = async (c: Context) => {
    const user = signedIn(c);
    if (!(await isAdmin(user))) throw new BackendError('access_denied');
    return user;
  };
  /** Dashboards that admins have open. Each tab has its own, so two tabs can never mix people's data. */
  const views = new Map<string, { admin: string; target: ViewTarget; until: number }>();
  async function openView(c: Context): Promise<ViewTarget> {
    const admin = await requireAdmin(c);
    const view = views.get(text(c.body.view, 60));
    if (!view || view.admin !== admin || view.until < Date.now()) throw new BackendError('view_ended');
    // Nobody can keep reading as someone who has since been deactivated or become an admin.
    if ('user' in view.target) {
      const { rows } = await db.query(`select 1 from public.profiles where id = $1 and active and role <> 'super_admin'`, [view.target.user]);
      if (!rows.length) throw new BackendError('view_ended');
    }
    return view.target;
  }
  function readQuery(value: unknown): Query {
    const q = object(value);
    const eq = object(q.eq);
    if (Object.values(eq).some((v) => typeof v !== 'string' && typeof v !== 'boolean')) throw new BackendError('invalid_value');
    return {
      eq, order: q.order === undefined ? undefined : text(q.order, 80), desc: q.desc === true,
      limit: typeof q.limit === 'number' ? q.limit : undefined,
    };
  }

  const actions: Record<string, (c: Context) => Promise<unknown>> = {
    session: async (c) => c.user,
    info: async () => ({ showcase: options.showcase === true }),
    async 'showcase-port'(c): Promise<number | null> {
      await requireAdmin(c);
      return options.findShowcase && onThisComputer(c.req) ? options.findShowcase() : null;
    },
    async 'setup-status'(c): Promise<SetupStatus> {
      const { id, needed, button } = await adminState(c.req);
      const mine = id !== undefined && id === c.user;
      if (options.showcase) return { needed, button, mine, user: await showcaseUser(c.req) !== null };
      const only = options.adminOnly ? { adminOnly: true } : {};
      if (!mine) return { needed, button, mine, ...only };
      const { rows } = await db.query<ReadyAdmin>(READY);
      if (rows.length !== 1) return { needed, button, mine, ...only }; // with several, the app cannot know which one is theirs
      const { name, name_en, phone, nid } = rows[0];
      return { needed, button, mine, ...only, ready: { email: maskEmail(rows[0].email), name, name_en, phone, nid } };
    },
    // Only someone using this computer can create the first admin.
    async setup(c) {
      if (!onThisComputer(c.req)) throw new BackendError('access_denied');
      const email = realEmail(c.body.email);
      const name = text(c.body.name, 120).trim();
      checkPassword(c.body.password);
      if (name.length < 2) throw new BackendError('name_required');
      const id = await createFirstAdmin(db, email, c.body.password, name, text(c.body.name_en, 120).trim());
      await startSession(c.req, c.res, id);
      return id;
    },
    // Never gets past a password that an admin has chosen.
    async enter(c) {
      const { id, button } = await adminState(c.req);
      if (!button) return false;
      await startSession(c.req, c.res, id ?? await createFirstAdmin(db, BUTTON_ADMIN, randomBytes(32).toString('base64url'), 'অ্যাডমিন', 'Admin'));
      return true;
    },
    async 'enter-user'(c) {
      const id = await showcaseUser(c.req);
      if (!id) return false;
      await startSession(c.req, c.res, id);
      return true;
    },
    async claim(c) {
      const user = signedIn(c);
      const { id } = await adminState(c.req);
      // Nobody's real email or password belongs in the showcase.
      if (user !== id || options.showcase) throw new BackendError('access_denied');
      // With no email, they get the one prepared account. The browser only has its masked email.
      let email: string;
      if (c.body.ready === true) {
        const { rows } = await db.query<ReadyAdmin>(READY);
        if (rows.length !== 1) throw new BackendError('not_found');
        email = rows[0].email;
      } else {
        email = realEmail(c.body.email);
      }
      checkPassword(c.body.password);
      // If an unused admin account already has this email, they get that account and the button's account is turned off.
      // This gives no extra power: any admin can already create a password code for another admin.
      const moved = await db.transaction(async (tx) => {
        const { rows: [ready] } = await tx.query<ReadyAdmin>(`${READY} and u.email = $1`, [email]);
        if (!ready) return null;
        await tx.query(`update auth.users set encrypted_password = extensions.crypt($1, extensions.gen_salt('bf', $2::int)) where id = $3`, [c.body.password, ROUNDS, ready.id]);
        await tx.query('update public.profiles set active = false where id = $1', [user]); // the audit log records this
        await tx.query('delete from auth.sessions where user_id = $1', [user]);
        await tx.query('delete from auth.reset_codes where user_id = $1', [ready.id]);
        return ready.id;
      });
      if (moved) {
        await startSession(c.req, c.res, moved);
        return true;
      }
      try {
        await db.query(`update auth.users set email = $1, encrypted_password = extensions.crypt($2, extensions.gen_salt('bf', $3::int)) where id = $4`,
          [email, c.body.password, ROUNDS, user]);
      } catch (e) {
        throw (e as { code?: string }).code === '23505' ? new BackendError('email_in_use') : e;
      }
      await endSessions(user);
      await startSession(c.req, c.res, user);
      return true;
    },
    async 'change-password'(c) {
      const user = signedIn(c);
      limits.check(`password:${user}`, 8, 15);
      checkPassword(c.body.password);
      await engine.checkOwnPassword(user, text(c.body.current, 300));
      await engine.setPassword(user, c.body.password);
      await endSessions(user); // other devices must log in again
      await startSession(c.req, c.res, user);
      await db.query(`select app.notify($1, 'password_changed', 'আপনার পাসওয়ার্ড বদলানো হয়েছে', 'Your password was changed', '/profile')`, [user]);
      return true;
    },
    async 'sign-in'(c) {
      const who = text(c.body.identifier, 254).trim().toLowerCase();
      const from = address(c.req);
      const personal = `login:${from}:${who}`;
      limits.check(`login-from:${from}`, 60, 15);
      limits.check(`login-to:${who}`, 60, 15);
      limits.check(personal, 8, 15);
      const id = await engine.checkLogin(who, text(c.body.password, 300));
      limits.clear(personal);
      await startSession(c.req, c.res, id);
      return id;
    },
    async 'sign-up'(c) {
      if (options.adminOnly) throw new BackendError('access_denied');
      limits.check(`sign-up:${address(c.req)}`, 10, 60);
      const id = await engine.createAccount(realEmail(c.body.email), c.body.password, text(c.body.name), text(c.body.name_en));
      await startSession(c.req, c.res, id);
      return id;
    },
    async 'sign-out'(c) {
      const value = token(c.req);
      if (value) await db.query('delete from auth.sessions where token_hash = $1', [hash(value)]);
      setCookie(c.res, '', 0);
      return true;
    },

    // Without an email company, the admin gives the person a code. The reply never says whether the account exists.
    async 'reset-request'(c) {
      const email = loginEmail(text(c.body.email, 254), PHONE_DOMAIN);
      limits.check(`reset-ask:${address(c.req)}`, 5, 60);
      limits.check(`reset-ask-for:${email}`, 2, 60);
      await db.query(
        `select app.notify_admins('password_help', p.full_name || ': পাসওয়ার্ড বদলাতে সাহায্য চান', coalesce(nullif(p.full_name_en, ''), p.full_name) || ': needs help with a password', '/users')
         from auth.users u join public.profiles p on p.id = u.id where u.email = $1 and p.active`, [email]);
      return true;
    },
    async 'reset-code'(c) {
      const admin = signedIn(c);
      if (!(await isAdmin(admin))) throw new BackendError('access_denied');
      const person = text(c.body.user, 40);
      const reason = text(c.body.reason, 300).trim();
      if (reason.length < 3) throw new BackendError('reason_required');
      if (person === admin) throw new BackendError('own_account');
      const { rows } = await guard(() => db.query<{ email: string }>(
        `select u.email from auth.users u join public.profiles p on p.id = u.id where u.id = $1::uuid and p.active`, [person]));
      if (!rows[0]) throw new BackendError('not_found');
      const code = randomBytes(6).toString('hex').toUpperCase();
      await guard(() => db.transaction(async (tx) => {
        await tx.query(
          `insert into auth.reset_codes (user_id, code_hash, expires_at) values ($1, $2, now() + make_interval(mins => $3))
           on conflict (user_id) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at, tries = 0`,
          [person, hash(code), RESET_MINUTES]);
        // The person is told, and the log says who made the code and why.
        await tx.query(`insert into public.pii_access_log (viewer, subject, what, reason) values ($1, $2, 'password code', $3)`, [admin, person, reason]);
        await tx.query(`select app.notify($1, 'password_code', 'অ্যাডমিন আপনার পাসওয়ার্ড বদলানোর কোড তৈরি করেছেন', 'An admin created a password code for you', '/profile')`, [person]);
      }));
      return { code, login: rows[0].email.endsWith(`@${PHONE_DOMAIN}`) ? rows[0].email.split('@')[0] : rows[0].email };
    },
    async 'reset-password'(c) {
      const from = address(c.req);
      limits.check(`reset:${from}`, 20, 60);
      checkPassword(c.body.password);
      const email = loginEmail(text(c.body.email, 254), PHONE_DOMAIN);
      const given = hash(text(c.body.code, 40).replace(/\s/g, '').toUpperCase());
      // Each try is counted before the code is checked, so many tries at once cannot get past the limit.
      const { rows } = await db.query<{ user_id: string; code_hash: string }>(
        `update auth.reset_codes r set tries = tries + 1 from auth.users u
         where u.id = r.user_id and u.email = $1 and r.expires_at > now() and r.tries < $2
         returning r.user_id, r.code_hash`, [email, RESET_TRIES]);
      if (!rows[0] || !timingSafeEqual(Buffer.from(rows[0].code_hash), Buffer.from(given))) throw new BackendError('wrong_code');
      const used = await db.query('delete from auth.reset_codes where user_id = $1 and code_hash = $2 returning 1', [rows[0].user_id, given]);
      if (!used.rows.length) throw new BackendError('wrong_code'); // another request has just used it
      await engine.setPassword(rows[0].user_id, c.body.password);
      await endSessions(rows[0].user_id);
      return true;
    },

    async rpc(c) {
      const name = text(c.body.name, 80);
      const args = object(c.body.args);
      // Stopped before the payment is created, so nothing is left half finished.
      if (name === 'create_payment' && args.p_method === 'online') throw new BackendError('gateway_off');
      return engine.rpc(c.user, name, args);
    },
    select: async (c) => engine.select(c.user, text(c.body.table, 80), readQuery(c.body.query)),

    // An admin can read the website as someone else. The database refuses every change.
    async 'view-start'(c) {
      const admin = await requireAdmin(c);
      let target: ViewTarget;
      if (c.body.user !== undefined) {
        const user = text(c.body.user, 40);
        const { rows } = await guard(() => db.query(`select 1 from public.profiles where id = $1::uuid and active and role <> 'super_admin'`, [user]));
        if (!rows.length) throw new BackendError('not_found');
        await db.query(`insert into public.pii_access_log (viewer, subject, what, reason) values ($1, $2, 'dashboard', 'viewed dashboard')`, [admin, user]);
        target = { user };
      } else {
        const role = text(c.body.role, 20);
        if (!VIEW_ROLES.includes(role)) throw new BackendError('not_found');
        target = { role };
      }
      const now = Date.now();
      for (const [key, view] of views) if (view.until < now) views.delete(key);
      const id = randomBytes(24).toString('base64url');
      views.set(id, { admin, target, until: now + VIEW_HOURS * 3600000 });
      return { id, user: 'user' in target ? target.user : ROLE_VIEW_ID };
    },
    async 'view-rpc'(c) {
      const name = text(c.body.name, 80);
      const args = object(c.body.args);
      return engine.readAs(await openView(c), (tx) => callFunction(tx, name, args));
    },
    async 'view-select'(c) {
      const table = text(c.body.table, 80);
      const query = readQuery(c.body.query);
      return engine.readAs(await openView(c), (tx) => selectRows(tx, table, query));
    },

    // Finds checked data only for exactly the same PDF, so the numbers can never come from a different report.
    async 'known-soil-report'(c) {
      const user = signedIn(c);
      const hashText = text(c.body.sha256, 64);
      if (!/^[0-9a-f]{64}$/.test(hashText)) throw new BackendError('invalid_value');
      limits.check(`soil-data:${user}`, 60, 60);
      if (!options.soilData || !existsSync(options.soilData)) return null;
      for (const name of readdirSync(options.soilData).filter((f) => f.endsWith('.json'))) {
        try {
          const { pdf_sha256: pdf, ...data } = JSON.parse(readFileSync(join(options.soilData, name), 'utf8'));
          if (pdf === hashText) return data;
        } catch {
          console.error(`This soil data file could not be read: ${name}`);
        }
      }
      return null;
    },
    async insert(c) {
      await engine.insert(signedIn(c), text(c.body.table, 80), object(c.body.row));
      return true;
    },
    async update(c) {
      const key = object(c.body.key);
      if (Object.values(key).some((v) => typeof v !== 'string')) throw new BackendError('invalid_value');
      await engine.update(signedIn(c), text(c.body.table, 80), key, object(c.body.patch));
      return true;
    },
    'create-landowner': (c) => engine.createLandowner(signedIn(c), text(c.body.full_name), text(c.body.phone, 40)),
    async 'activate-account'(c) {
      if (options.adminOnly) throw new BackendError('access_denied');
      limits.check(`activate:${address(c.req)}`, 20, 60);
      const phone = text(c.body.phone, 40);
      if (c.body.action === 'request') {
        await engine.requestActivation(phone);
        return { ok: true };
      }
      await endSessions(await engine.completeActivation(phone, text(c.body.code, 20), c.body.password));
      return { ok: true };
    },
    // Online payment needs a real gateway. This server never pretends that a payment succeeded.
    'payment-init': () => Promise.reject(new BackendError('gateway_off')),

    async download(c) {
      const url = await engine.download(signedIn(c), text(c.body.path, 300));
      const [, type, data] = /^data:([\w/+-]+);base64,(.*)$/s.exec(url) ?? [];
      if (!FILE_TYPES.includes(type)) throw new BackendError('file_missing');
      c.res.writeHead(200, { 'Content-Type': type, 'Content-Disposition': 'attachment' });
      c.res.end(Buffer.from(data, 'base64'));
      return undefined;
    },
    /**
     * Until an SMS company is connected, an admin using this computer can read the messages and
     * pass on a code. Anyone else who could do this could pretend to own a phone number.
     */
    async unsent(c) {
      const admin = signedIn(c);
      if (options.sms || !onThisComputer(c.req) || !(await isAdmin(admin))) throw new BackendError('access_denied');
      const messages = await engine.unsentMessages();
      for (const person of new Set(messages.map((m) => m.user_id))) {
        await db.query(`insert into public.pii_access_log (viewer, subject, what, reason) values ($1, $2, 'unsent message', 'no SMS company connected')`, [admin, person]);
      }
      return messages;
    },
  };

  async function handleApi(req: IncomingMessage, res: ServerResponse, url: URL) {
    const name = url.pathname.slice('/api/'.length);
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST' || (name !== 'upload' && !Object.hasOwn(actions, name))) return send(res, 404, { error: 'not_found' });
    // Other websites cannot send this header or use this origin, so they cannot act for a logged-in user.
    const origin = req.headers.origin;
    const sameSite = origin === undefined || (URL.canParse(origin) && new URL(origin).host === req.headers.host);
    if (req.headers['x-erp'] !== '1' || !sameSite) return send(res, 403, { error: 'access_denied' });

    const user = await currentUser(req);
    if (name === 'upload') {
      if (!user) throw new BackendError('not_signed_in');
      const type = String(req.headers['content-type'] ?? '');
      if (!FILE_TYPES.includes(type)) throw new BackendError('file_type');
      const path = text(url.searchParams.get('path'), 300);
      const data = await readBody(req, maxFile(path));
      if (!looksLike(type, data)) throw new BackendError('file_type');
      await engine.upload(user, path, type, data.length, data.toString('base64'));
      return send(res, 200, { data: true });
    }
    if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return send(res, 415, { error: 'invalid_value' });
    let body: Record<string, any>;
    try {
      body = object(JSON.parse((await readBody(req, MAX_JSON)).toString('utf8') || '{}'));
    } catch (e) {
      throw e instanceof BackendError ? e : new BackendError('invalid_value');
    }
    const data = await actions[name]({ req, res, user, body });
    return res.writableEnded ? undefined : send(res, 200, { data: data ?? null });
  }

  function send(res: ServerResponse, status: number, value: unknown) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(value));
  }

  /* The website -------------------------------------------------------------------------------- */

  const TYPES: Record<string, string> = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
    '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2',
  };
  const root = options.site ? resolve(options.site) : null;
  // The same security headers as the hosted site. HSTS and Supabase are left out: HSTS needs https, and this site does not use Supabase.
  const headers: [string, string][] = root ? readFileSync(resolve(root, '_headers'), 'utf8').split(/\r?\n/).slice(1).filter((l) => l.trim())
    .map((l): [string, string] => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim().replace(/ (https|wss):\/\/\*\.supabase\.co/g, '')])
    .filter(([name]) => options.https || name !== 'Strict-Transport-Security') : [];

  function handleSite(req: IncomingMessage, res: ServerResponse, url: URL) {
    if (!root || (req.method !== 'GET' && req.method !== 'HEAD')) return send(res, 404, { error: 'not_found' });
    // People also type /admin without "#". The page then opens the admin login.
    const page = url.pathname === '/' || url.pathname === '/admin';
    const file = resolve(root, `.${page ? '/index.html' : decodeURIComponent(url.pathname)}`);
    const type = TYPES[extname(file)];
    // Only files inside the built site, and only known types, are ever sent.
    if (!type || !file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) return send(res, 404, { error: 'not_found' });
    res.writeHead(200, {
      'Content-Type': type,
      // Built files get a new name when they change. The page itself is always checked again.
      'Cache-Control': url.pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    if (req.method === 'HEAD') return res.end();
    return createReadStream(file).on('error', () => res.destroy()).pipe(res);
  }

  return (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    for (const [name, value] of headers) res.setHeader(name, value);
    (async () => {
      const host = String(req.headers.host ?? '');
      const name = URL.canParse(`http://${host}`) ? new URL(`http://${host}`).hostname : '';
      if (!options.hosts.includes(name)) return send(res, 421, { error: 'access_denied' });
      const url = new URL(req.url ?? '/', 'http://localhost');
      return url.pathname.startsWith('/api/') ? await handleApi(req, res, url) : handleSite(req, res, url);
    })().catch((e) => {
      if (res.headersSent) return res.destroy();
      // Only the error code and item go to the browser. Database details never do.
      if (e instanceof BackendError) return send(res, e.code === 'not_signed_in' ? 401 : 400, { error: e.code, detail: e.detail });
      if (e instanceof URIError || e instanceof TypeError) return send(res, 400, { error: 'invalid_value' });
      console.error(e);
      return send(res, 500, { error: 'unknown' });
    });
  };
}
