/** The project's own server, tested over real HTTP with a database in a temporary folder. */
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request as httpRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addAdmin, createApp, PHONE_DOMAIN, type ServerOptions } from '../server/app';
import { createEngine } from '../src/backend/engine';
import { backUp, moveFolder, openServerDatabase, readKey, restoreBackup } from '../server/database';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const folders: string[] = [];
const folder = () => {
  const path = mkdtempSync(join(tmpdir(), 'erp-test-'));
  folders.push(path);
  return path;
};
afterAll(() => folders.forEach((f) => rmSync(f, { recursive: true, force: true, maxRetries: 5 })));

interface Reply { status: number; body: any; raw: Buffer; headers: Record<string, any> }

/** Starts a server, and gives browsers that each keep their own login cookie. */
async function start(db: PGlite, options: Partial<ServerOptions> = {}) {
  const server: Server = createServer(createApp(db, {
    hosts: ['localhost', '127.0.0.1'], https: false, proxy: false, adminButton: true, sms: false, ...options,
  }));
  await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done); });
  const { port } = server.address() as AddressInfo;

  const send = (path: string, { method = 'POST', headers = {}, body = '' as string | Buffer } = {}) => new Promise<Reply>((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, path, method, headers: { Host: `localhost:${port}`, ...headers } }, (res) => {
      const parts: Buffer[] = [];
      res.on('data', (p) => parts.push(p));
      res.on('end', () => {
        const raw = Buffer.concat(parts);
        let json: any = null;
        try { json = JSON.parse(raw.toString()); } catch { /* not JSON */ }
        resolve({ status: res.statusCode!, body: json, raw, headers: res.headers });
      });
    });
    req.on('error', reject);
    req.end(body);
  });
  function browser() {
    let cookie = '';
    const post = async (action: string, body: unknown = {}, headers: Record<string, string> = {}) => {
      const reply = await send(`/api/${action}`, {
        headers: { 'X-ERP': '1', 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...headers },
        body: Buffer.isBuffer(body) ? body : JSON.stringify(body),
      });
      const set = reply.headers['set-cookie']?.[0] as string | undefined;
      if (set) cookie = set.split(';')[0];
      return reply;
    };
    return { post, cookie: () => cookie, use: (value: string) => { cookie = value; } };
  }
  const stop = () => new Promise<void>((done) => { server.close(() => done()); server.closeAllConnections(); });
  return { send, browser, stop, port };
}

/** Uses the key file next to the database, even when this computer has ERP_ENCRYPTION_KEY set. */
const FILE_KEY = { env: {} };
const ADMIN = { name: 'অ্যাডমিন', name_en: 'Owner', email: 'owner@example.com', password: 'owner-pass-1' };
const person = (n: string) => ({ email: `${n}@example.com`, password: 'person-pass-1', name: `গ্রাহক ${n}`, name_en: `Customer ${n}` });

describe('the server', () => {
  let db: PGlite;
  let app: Awaited<ReturnType<typeof start>>;
  let admin: ReturnType<typeof app.browser>;
  let adminId = '';
  const join1 = async (name: string) => {
    const b = app.browser();
    const id = (await b.post('sign-up', person(name))).body.data as string;
    await b.post('rpc', { name: 'accept_legal' });
    return { ...b, id };
  };
  beforeAll(async () => {
    db = await openServerDatabase(folder());
    app = await start(db);
    admin = app.browser();
  });
  afterAll(async () => { await app.stop(); await db.close(); });

  it('lets only someone using this computer create the first admin, and only once', async () => {
    const proxied = { 'X-Forwarded-For': '203.0.113.5' };
    expect((await admin.post('setup', ADMIN, proxied)).body.error).toBe('access_denied');
    expect((await admin.post('setup-status', {}, proxied)).body.data).toEqual({ needed: false, button: false, mine: false });
    expect((await admin.post('enter', {}, proxied)).body.data).toBe(false);
    expect((await admin.post('setup-status')).body.data).toEqual({ needed: true, button: true, mine: false });
    expect((await admin.post('setup', { ...ADMIN, password: 'short' })).body.error).toBe('weak_password');
    expect((await admin.post('setup', { ...ADMIN, email: 'a@button.invalid' })).body.error).toBe('invalid_email');

    const reply = await admin.post('setup', ADMIN);
    adminId = reply.body.data;
    expect(reply.headers['set-cookie'][0]).toMatch(/; HttpOnly; SameSite=Strict; Path=\/api$/);
    expect((await admin.post('session')).body.data).toBe(adminId);
    expect((await admin.post('rpc', { name: 'my_profile' })).body.data.role).toBe('super_admin');
    await admin.post('rpc', { name: 'accept_legal' });

    const other = app.browser();
    expect((await other.post('setup', { ...ADMIN, email: 'second@example.com' })).body.error).toBe('admin_exists');
    // The admin chose a password, so the button must not get past it.
    expect((await other.post('setup-status')).body.data).toEqual({ needed: false, button: false, mine: false });
    expect((await other.post('enter')).body.data).toBe(false);
    expect((await other.post('session')).body.data).toBeNull();
  });

  it('refuses other websites, other host names and wrong requests', async () => {
    const json = { 'Content-Type': 'application/json' };
    const good = { ...json, 'X-ERP': '1', Cookie: admin.cookie() };
    expect((await app.send('/api/session', { headers: good, body: '{}' })).body.data).toBe(adminId);
    expect((await app.send('/api/session', { headers: { ...good, Origin: `http://localhost:${app.port}` }, body: '{}' })).status).toBe(200);
    for (const [headers, status] of [
      [{ ...good, Host: 'evil.example' }, 421], [{ ...good, Origin: 'https://evil.example' }, 403],
      [{ ...good, Origin: 'null' }, 403], [{ ...good, Origin: 'http://localhost:1' }, 403],
      [{ ...json, Cookie: admin.cookie() }, 403], [{ 'X-ERP': '1', 'Content-Type': 'text/plain' }, 415],
    ] as [Record<string, string>, number][]) {
      expect((await app.send('/api/session', { headers, body: '{}' })).status, JSON.stringify(headers)).toBe(status);
    }
    expect((await app.send('/api/session', { method: 'GET', headers: good })).status).toBe(404);
    for (const name of ['constructor', '__proto__', 'toString', 'nothing']) {
      expect((await app.send(`/api/${name}`, { headers: good, body: '{}' })).status, name).toBe(404);
    }
    expect((await app.send('/api/session', { headers: good, body: 'not json' })).body.error).toBe('invalid_value');
    expect((await app.send('/api/session', { headers: good, body: `"${'x'.repeat(2100000)}"` })).body.error).toBe('file_size');
  });

  it('shares one database between browsers, and keeps people’s data apart', async () => {
    const a = await join1('a');
    const b = await join1('b');
    expect(a.id).not.toBe(b.id);
    const people = (await admin.post('select', { table: 'profiles' })).body.data as { id: string }[];
    expect(people.map((p) => p.id)).toEqual(expect.arrayContaining([adminId, a.id, b.id]));
    const seen = (await a.post('select', { table: 'profiles' })).body.data as { id: string }[];
    expect(seen.map((p) => p.id)).toEqual([a.id]);
    // A person cannot make themselves an admin, change someone else, or change every row.
    expect((await a.post('update', { table: 'profiles', key: { id: a.id }, patch: { role: 'super_admin' } })).body.error).toBeTruthy();
    expect((await a.post('update', { table: 'company_profile', key: { key: 'main' }, patch: { phone: '+8801700000000' } })).body.error).toBe('access_denied');
    expect((await admin.post('update', { table: 'company_profile', key: {}, patch: { phone: '+8801700000000' } })).body.error).toBe('invalid_value');
    expect((await a.post('rpc', { name: 'admin_update_user', args: { p_user: a.id } })).body.error).toBeTruthy();
    expect((await a.post('rpc', { name: 'run_daily_jobs' })).body.error).toBeTruthy();
    expect((await a.post('select', { table: 'pii_access_log' })).body.data ?? []).toEqual([]);
    expect((await app.browser().post('select', { table: 'profiles' })).body.data ?? []).toEqual([]);
    expect((await app.browser().post('insert', { table: 'projects', row: { name: 'x' } })).status).toBe(401);
  });

  it('never sends database details or runs names as SQL', async () => {
    for (const request of [
      { table: 'profiles; drop table profiles' }, { table: 'profiles', query: { order: 'id; select 1' } },
      { table: 'profiles', query: { eq: { 'id" = id --': 'x' } } }, { table: 'no_such_table' },
      { table: 'profiles', query: { eq: { id: { a: 1 } } } },
    ]) {
      const reply = await admin.post('select', request);
      expect(reply.status, JSON.stringify(request)).toBeGreaterThanOrEqual(400);
      expect(JSON.stringify(reply.body)).not.toMatch(/relation|syntax|column|select |auth\.|at .*\.ts/i);
    }
    expect((await admin.post('select', { table: 'profiles' })).body.data.length).toBeGreaterThan(0);
  });

  it('cannot read the login tables or files of other people', async () => {
    const c = await join1('c');
    const d = await join1('d');
    const path = `nid/${c.id}/${crypto.randomUUID()}.png`;
    const png = (who: typeof c, to: string, body = PNG, type = 'image/png') => who.post(`upload?path=${encodeURIComponent(to)}`, body, { 'Content-Type': type });
    expect((await png(c, path)).status).toBe(200);
    expect((await png(c, `nid/${c.id}/${crypto.randomUUID()}.png`, Buffer.from('<script>alert(1)</script>'))).body.error).toBe('file_type');
    expect((await png(c, `nid/${c.id}/${crypto.randomUUID()}.png`, PNG, 'text/html')).body.error).toBe('file_type');
    expect((await png(d, `nid/${c.id}/${crypto.randomUUID()}.png`)).status).toBeGreaterThanOrEqual(400);
    expect((await app.browser().post(`upload?path=nid/${c.id}/x.png`, PNG, { 'Content-Type': 'image/png' })).status).toBe(401);
    expect((await png(c, `nid/${c.id}/${crypto.randomUUID()}.png`, Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]))).body.error).toBe('file_size');
    expect((await d.post('download', { path })).body.error).toBe('file_missing');
    expect((await admin.post('select', { table: 'users' })).status).toBeGreaterThanOrEqual(400);
  });

  it('logs out only this browser, and the old cookie stops working', async () => {
    const one = await join1('e');
    const two = app.browser();
    expect((await two.post('sign-in', person('e'))).body.error).toBe('wrong_login'); // "identifier" is missing
    expect((await two.post('sign-in', { identifier: 'E@Example.com ', password: person('e').password })).body.data).toBe(one.id);
    const old = two.cookie();
    await two.post('sign-out');
    expect((await two.post('session')).body.data).toBeNull();
    two.use(old);
    expect((await two.post('session')).body.data).toBeNull();
    expect((await one.post('session')).body.data).toBe(one.id);
  });

  it('keeps only hashes of login tokens', async () => {
    const value = admin.cookie().split('=')[1];
    const { rows } = await db.query<{ token_hash: string }>('select token_hash from auth.sessions');
    expect(rows.some((r) => r.token_hash.includes(value))).toBe(false);
    expect(rows.every((r) => /^[0-9a-f]{64}$/.test(r.token_hash))).toBe(true);
  });

  it('ends old logins when the session expires or the account is deactivated', async () => {
    const f = await join1('f');
    await db.query('update auth.sessions set expires_at = now() - make_interval(mins => 1) where user_id = $1', [f.id]);
    expect((await f.post('session')).body.data).toBeNull();
    await f.post('sign-in', { identifier: person('f').email, password: person('f').password });
    expect((await f.post('session')).body.data).toBe(f.id);
    await db.query('update public.profiles set active = false where id = $1', [f.id]);
    expect((await f.post('session')).body.data).toBeNull();
  });

  it('changes a password only with the current one, and logs out other devices', async () => {
    const g = await join1('g');
    const other = app.browser();
    await other.post('sign-in', { identifier: person('g').email, password: person('g').password });
    expect((await g.post('change-password', { current: 'wrong-pass-1', password: 'new-password-1' })).body.error).toBe('wrong_password');
    expect((await g.post('change-password', { current: person('g').password, password: 'x'.repeat(73) })).body.error).toBe('long_password');
    expect((await app.browser().post('change-password', { current: 'a', password: 'new-password-1' })).status).toBe(401);
    expect((await g.post('change-password', { current: person('g').password, password: 'new-password-1' })).body.data).toBe(true);
    expect((await g.post('session')).body.data).toBe(g.id);
    expect((await other.post('session')).body.data).toBeNull();
    expect((await other.post('sign-in', { identifier: person('g').email, password: person('g').password })).body.error).toBe('wrong_login');
    expect((await g.post('claim', { email: 'x@example.com', password: 'new-password-1' })).body.error).toBe('access_denied');
  });

  it('resets a password only with a code from an admin', async () => {
    const h = await join1('h');
    const guest = app.browser();
    const known = await guest.post('reset-request', { email: person('h').email });
    const unknown = await guest.post('reset-request', { email: 'nobody@example.com' });
    expect(known.body).toEqual(unknown.body); // it never says whether an account exists
    const notes = (await admin.post('select', { table: 'notifications', query: { eq: { event: 'password_help' } } })).body.data;
    expect(notes).toHaveLength(1);

    expect((await h.post('reset-code', { user: h.id, reason: 'my own' })).body.error).toBe('access_denied');
    expect((await admin.post('reset-code', { user: h.id, reason: '' })).body.error).toBe('reason_required');
    expect((await admin.post('reset-code', { user: adminId, reason: 'mine' })).body.error).toBe('own_account');
    const made = (await admin.post('reset-code', { user: h.id, reason: 'checked their NID' })).body.data;
    expect(made).toMatchObject({ login: person('h').email, code: expect.stringMatching(/^[0-9A-F]{12}$/) });
    const log = (await admin.post('select', { table: 'pii_access_log', query: { eq: { subject: h.id } } })).body.data;
    expect(log).toEqual(expect.arrayContaining([expect.objectContaining({ viewer: adminId, what: 'password code', reason: 'checked their NID' })]));

    const reset = (code: string, password = 'after-reset-1') => guest.post('reset-password', { email: person('h').email, code, password });
    expect((await reset('000000000000')).body.error).toBe('wrong_code');
    expect((await reset(made.code.toLowerCase(), 'short')).body.error).toBe('weak_password');
    expect((await reset(` ${made.code.toLowerCase()} `)).body.data).toBe(true);
    expect((await reset(made.code)).body.error).toBe('wrong_code'); // it works only once
    expect((await h.post('session')).body.data).toBeNull();
    expect((await h.post('sign-in', { identifier: person('h').email, password: 'after-reset-1' })).body.data).toBe(h.id);

    const second = (await admin.post('reset-code', { user: h.id, reason: 'again' })).body.data;
    for (let n = 0; n < 5; n += 1) expect((await reset('111111111111')).body.error).toBe('wrong_code');
    expect((await reset(second.code)).body.error).toBe('wrong_code'); // too many wrong tries
  });

  it('never starts an online payment without a gateway', async () => {
    const i = await join1('i');
    expect((await i.post('rpc', { name: 'create_payment', args: { p_method: 'online' } })).body.error).toBe('gateway_off');
    expect((await i.post('payment-init', { payment_id: crypto.randomUUID() })).body.error).toBe('gateway_off');
  });

  it('shows unsent messages only to an admin on this computer, and logs it', async () => {
    const j = await join1('j');
    const { rows } = await db.query<{ before: number }>(`select count(*)::int as before from public.pii_access_log where what = 'unsent message'`);
    await db.query(`select app.queue_message($1, 'sms', 'phone_code', 'code 123456')`, [j.id]);
    expect((await j.post('unsent')).body.error).toBe('access_denied');
    expect((await admin.post('unsent', {}, { 'X-Forwarded-For': '203.0.113.5' })).body.error).toBe('access_denied');
    expect((await admin.post('unsent')).body.data).toEqual([expect.objectContaining({ user_id: j.id, body: 'code 123456' })]);
    const after = await db.query<{ n: number }>(`select count(*)::int as n from public.pii_access_log where what = 'unsent message'`);
    expect(after.rows[0].n).toBe(rows[0].before + 1);
  });

  it('limits password guesses, even for the correct password afterwards', async () => {
    await join1('k');
    const guest = app.browser();
    for (let n = 0; n < 8; n += 1) {
      expect((await guest.post('sign-in', { identifier: person('k').email, password: `wrong-${n}` })).body.error).toBe('wrong_login');
    }
    expect((await guest.post('sign-in', { identifier: person('k').email, password: person('k').password })).body.error).toBe('too_many_tries');
  });
});

describe('an admin looking at someone else’s dashboard', () => {
  let db: PGlite;
  let app: Awaited<ReturnType<typeof start>>;
  let admin: ReturnType<typeof app.browser>;
  let customer: ReturnType<typeof app.browser>;
  let customerId = '';
  let adminId = '';
  const soil = folder();
  beforeAll(async () => {
    writeFileSync(join(soil, 'a.json'), JSON.stringify({ format: 'x', version: 1, pdf_sha256: 'a'.repeat(64), report: { title: 'A' }, questions: [] }));
    writeFileSync(join(soil, 'broken.json'), 'not json');
    db = await openServerDatabase(folder());
    app = await start(db, { soilData: soil });
    admin = app.browser();
    adminId = (await admin.post('setup', ADMIN)).body.data;
    await admin.post('rpc', { name: 'accept_legal' });
    customer = app.browser();
    customerId = (await customer.post('sign-up', person('view'))).body.data;
    await customer.post('rpc', { name: 'accept_legal' });
  });
  afterAll(async () => { await app.stop(); await db.close(); });
  const open = (target: object, who = admin) => who.post('view-start', target);
  const read = (view: string, name: string, args = {}, who = admin) => who.post('view-rpc', { view, name, args });

  it.each(['landowner', 'staff'])('can see what a new %s sees, and leaves nothing behind', async (role) => {
    const counts = () => db.query(`select (select count(*)::int from public.profiles) as people, (select count(*)::int from auth.users) as logins,
      (select max(id)::int from public.audit_log) as audit, (select last_value::int from pg_sequences where schemaname = 'public' and sequencename = 'audit_log_id_seq') as next,
      (select count(*)::int from public.notifications) as notes`).then((r) => r.rows[0]);
    const before = await counts();
    const { id, user } = (await open({ role })).body.data;
    expect((await read(id, 'my_profile')).body.data).toMatchObject({ id: user, role, has_consent: true });
    expect((await read(id, 'mark_notifications_read')).body.error).toBe('view_only');
    expect((await read(id, 'list_offers')).status).toBe(200);
    expect((await admin.post('view-select', { view: id, table: 'profiles' })).body.data.map((p: any) => p.id)).toEqual([user]);
    // Admin-only records stay hidden, exactly as they are for that role.
    expect((await admin.post('view-select', { view: id, table: 'audit_log' })).body.data).toEqual([]);
    expect(await counts()).toEqual(before);
  });

  it('shows a real person’s own records, and logs it', async () => {
    const { id, user } = (await open({ user: customerId })).body.data;
    expect(user).toBe(customerId);
    expect((await read(id, 'my_profile')).body.data.id).toBe(customerId);
    expect((await admin.post('view-select', { view: id, table: 'profiles' })).body.data.map((p: any) => p.id)).toEqual([customerId]);
    const log = (await admin.post('select', { table: 'pii_access_log', query: { eq: { subject: customerId } } })).body.data;
    expect(log).toEqual([expect.objectContaining({ viewer: adminId, what: 'dashboard' })]);
    // The admin is still logged in as themselves.
    expect((await admin.post('session')).body.data).toBe(adminId);
  });

  it('cannot change anything or open private details', async () => {
    const { id } = (await open({ user: customerId })).body.data;
    const before = (await db.query('select count(*)::int as n, max(updated_at)::text as at from public.profiles')).rows;
    for (const [name, args] of [
      ['accept_legal', {}], ['mark_notifications_read', {}], ['save_application', { p_id: null, p_owner: customerId, p_form: {} }],
      ['read_personal_data', { p_user: customerId, p_reason: 'looking' }],
      ['save_soil_report_both', { p_id: null, p_revision: null, p_doc: { title: 'abc', site_name: 'a site', boreholes: [], conclusions: [] } }],
    ] as [string, object][]) {
      const reply = await read(id, name, args);
      expect(reply.status, name).toBe(400);
      if (name !== 'save_application') expect(reply.body.error, name).toBe('view_only');
      expect(reply.body.data, name).toBeUndefined();
    }
    expect((await admin.post('view-insert', { view: id })).status).toBe(404);
    expect((await read(id, 'set_config')).status).toBe(400);
    expect((await db.query('select count(*)::int as n, max(updated_at)::text as at from public.profiles')).rows).toEqual(before);
    expect((await admin.post('view-select', { view: id, table: 'users' })).status).toBe(400);
    // The next normal request is not affected by the read-only one.
    expect((await customer.post('rpc', { name: 'mark_notifications_read' })).status).toBe(200);
  });

  it('works only for admins, for allowed people, and in the tab that opened it', async () => {
    for (const role of ['investor', 'contractor', 'tenant']) expect((await open({ role })).status, role).toBe(400); // there is only one user dashboard
    expect((await open({ role: 'landowner' }, customer)).body.error).toBe('access_denied');
    expect((await open({ role: 'landowner' }, app.browser())).status).toBe(401);
    for (const target of [{ role: 'super_admin' }, { role: 'x' }, { user: adminId }, { user: crypto.randomUUID() }, { user: 'x' }, {}]) {
      expect((await open(target)).status, JSON.stringify(target)).toBe(400);
    }
    const { id } = (await open({ user: customerId })).body.data;
    const other = (await open({ role: 'staff' })).body.data;
    expect((await read(id, 'my_profile')).body.data.id).toBe(customerId); // another tab does not change this one
    expect((await read(other.id, 'my_profile')).body.data.role).toBe('staff');
    expect((await read(id, 'my_profile', {}, customer)).body.error).toBe('access_denied');
    expect((await read('wrong', 'my_profile')).body.error).toBe('view_ended');
    await db.query(`update public.profiles set active = false where id = $1`, [customerId]);
    expect((await read(id, 'my_profile')).body.error).toBe('view_ended');
    await db.query(`update public.profiles set active = true where id = $1`, [customerId]);
  });

  it('finds checked soil data only for exactly the same PDF, and only after login', async () => {
    const find = (sha256: string, who = customer) => who.post('known-soil-report', { sha256 });
    expect((await find('a'.repeat(64))).body.data).toEqual({ format: 'x', version: 1, report: { title: 'A' }, questions: [] });
    expect((await find('b'.repeat(64))).body.data).toBeNull();
    for (const bad of ['', 'A'.repeat(64), '../a', '%']) expect((await find(bad)).body.error, bad).toBe('invalid_value');
    expect((await find('a'.repeat(64), app.browser())).status).toBe(401);
  });

  it('saves and returns a 12 MB soil report exactly as it was', async () => {
    const report = (await customer.post('rpc', { name: 'save_soil_report_both', args: {
      p_id: null, p_revision: null, p_doc: { title: 'Report', site_name: 'Mirpur', boreholes: [], conclusions: [] } } })).body.data;
    const path = `soil_report/${report}/${crypto.randomUUID()}.pdf`;
    const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(12 * 1024 * 1024, 7)]);
    const send = (body: Buffer, to = path) => customer.post(`upload?path=${encodeURIComponent(to)}`, body, { 'Content-Type': 'application/pdf' });
    expect((await send(pdf)).status).toBe(200);
    const file = (await customer.post('rpc', { name: 'register_file', args: { p_path: path, p_doc_type: null, p_name: 'report.pdf' } })).body.data;
    const opened = (await customer.post('rpc', { name: 'open_file', args: { p_file: file } })).body.data;
    expect((await customer.post('download', { path: opened })).raw.equals(pdf)).toBe(true);
    const tooBig = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(25 * 1024 * 1024)]);
    expect((await send(tooBig, `soil_report/${report}/${crypto.randomUUID()}.pdf`)).body.error).toBe('file_size');
    expect((await send(pdf, `nid/${customerId}/${crypto.randomUUID()}.pdf`)).body.error).toBe('file_size');
  }, 60000);
});

describe('moving a database folder', () => {
  const blocked = (code: string) => Object.assign(new Error(code), { code });

  it('tries again while another program is using it, and then moves everything', async () => {
    const root = folder();
    const from = join(root, 'a');
    mkdirSync(from);
    writeFileSync(join(from, 'x.txt'), 'kept');
    let calls = 0;
    await moveFolder(from, join(root, 'b'), 10, 1, (a, b) => {
      calls += 1;
      if (calls < 4) throw blocked(['EPERM', 'EBUSY', 'EACCES'][calls - 1]);
      renameSync(a, b);
    });
    expect([calls, existsSync(from), readFileSync(join(root, 'b', 'x.txt'), 'utf8')]).toEqual([4, false, 'kept']);
  });

  it('gives up with the error if it never works, stops at once for other errors, and changes nothing', async () => {
    const from = join(folder(), 'a');
    mkdirSync(from);
    let calls = 0;
    const fail = (code: string) => moveFolder(from, `${from}2`, 3, 1, () => { calls += 1; throw blocked(code); });
    await expect(fail('EPERM')).rejects.toThrow('EPERM');
    expect(calls).toBe(3);
    await expect(fail('ENOSPC')).rejects.toThrow('ENOSPC');
    expect([calls, existsSync(from), existsSync(`${from}2`)]).toEqual([4, true, false]);
  });
});

describe('rules checked by the server, not only by the screens', () => {
  it('refuses skipped construction steps and other people’s details over HTTP, and never puts details in an answer', async () => {
    const db = await openServerDatabase(folder());
    const app = await start(db);
    const logged: string[] = [];
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((k) => {
      const old = console[k];
      console[k] = (...args: unknown[]) => { logged.push(args.map(String).join(' ')); };
      return () => { console[k] = old; };
    });
    try {
      const NID = '1234567890123';
      const admin = app.browser();
      const one = app.browser();
      const two = app.browser();
      const rpc = (who: typeof admin, name: string, args: object = {}) => who.post('rpc', { name, args });
      const adminId = (await admin.post('setup', ADMIN)).body.data;
      await rpc(admin, 'accept_legal');
      const id = (await one.post('sign-up', person('one'))).body.data;
      await two.post('sign-up', person('two'));
      for (const p of [one, two]) await rpc(p, 'accept_legal');
      const note = await rpc(one, 'save_personal_data', { p_user: id, p_full_name: '', p_phone: '01712345678', p_nid: NID, p_bank: '' });
      expect(note.status).toBe(200);

      for (const [name, args] of [
        ['reveal_personal', { p_user: id, p_field: 'nid', p_reason: 'curious' }], ['read_personal_data', { p_user: id, p_reason: 'curious' }], ['masked_people', {}],
      ] as [string, object][]) {
        for (const who of [two, app.browser()]) {
          const reply = await rpc(who, name, args);
          expect(reply.status, name).toBeGreaterThanOrEqual(400);
          expect(reply.raw.toString().includes(NID), name).toBe(false);
        }
      }
      expect((await two.post('select', { table: 'profiles', query: { eq: { id } } })).body.data).toEqual([]);
      expect((await rpc(admin, 'reveal_personal', { p_user: id, p_field: 'nid', p_reason: 'Checking' })).body.error).toBe('personal_denied');
      await rpc(admin, 'set_personal_access', { p_user: adminId, p_allowed: true, p_reason: 'Checks identities' });
      expect((await rpc(admin, 'reveal_personal', { p_user: id, p_field: 'nid', p_reason: 'Checking' })).body.data === NID).toBe(true);

      const project = (await rpc(admin, 'save_project', { p_id: null, p_name: 'Steps', p_location: '', p_description: '', p_latitude: null, p_longitude: null })).body.data;
      await rpc(admin, 'save_build_plan', { p_project: project, p_revision: null, p_starts: '2026-01-01', p_ends: '2027-12-31', p_status: 'running', p_budget: {}, p_planned: {} });
      const sign = (gate: string, who = admin, role = 'Engineer') => rpc(who, 'sign_build_gate', {
        p_project: project, p_gate: gate, p_day: '2026-01-02', p_signed_by: 'Test Engineer', p_role: role, p_license: 'L-1', p_note: `NID ${NID}`, p_design: { pile_count: 60, pile_type: 'bored', diameter_m: 0.508, length_m: 19.812, load_test: 'required' },
      });
      for (const gate of ['survey', 'soil_test', 'architect', 'settlement', 'structure', 'rajuk', 'site_ready', 'piling', 'ground_floor']) {
        expect((await sign(gate)).body.error, gate).toBe('gate_order');
      }
      expect((await sign('papers', admin, '')).body.error).toBe('gate_sign_missing');
      expect((await sign('papers', two)).body.error).toBe('access_denied');
      expect((await sign('papers')).status).toBe(200);
      expect((await sign('soil_test')).body.error).toBe('gate_order');

      const stored = JSON.stringify((await db.query('select to_jsonb(g) as x from public.build_gate_signs g union all select to_jsonb(a) from public.audit_log a')).rows);
      expect(stored.includes(NID)).toBe(false);
      expect(stored.includes('NID ****0123')).toBe(true);
      await rpc(admin, 'save_personal_data', { p_user: id, p_full_name: '', p_phone: '', p_nid: `${NID}9`, p_bank: '' }); // refused, and not logged
      await rpc(admin, 'not_a_function', { nid: NID });
    } finally {
      spies.forEach((restore) => restore());
      await app.stop();
      await db.close();
    }
    const text = logged.join('\n');
    expect(['1234567890123', '01712345678', 'one@example.com'].filter((x) => text.includes(x)).length).toBe(0);
  });
});

describe('the link to the showcase', () => {
  it('is given only to an admin who is using this computer', async () => {
    const db = await openServerDatabase(folder());
    const app = await start(db, { findShowcase: async () => 5175 });
    const admin = app.browser();
    const customer = app.browser();
    expect((await customer.post('showcase-port')).body.error).toBe('not_signed_in');
    await admin.post('setup', ADMIN);
    await customer.post('sign-up', person('show'));
    expect((await admin.post('showcase-port')).body.data).toBe(5175);
    expect((await admin.post('showcase-port', {}, { 'X-Forwarded-For': '203.0.113.5' })).body.data).toBe(null);
    expect((await customer.post('showcase-port')).body.error).toBe('access_denied');
    await app.stop();
    await db.close();
  });
});

describe('the admin button', () => {
  it('opens the admin until they choose a password, and is off when others can reach the site', async () => {
    const db = await openServerDatabase(folder());
    const app = await start(db);
    try {
      const one = app.browser();
      expect((await one.post('enter')).body.data).toBe(true);
      expect((await one.post('setup-status')).body.data).toEqual({ needed: false, button: true, mine: true });
      const two = app.browser();
      expect((await two.post('enter')).body.data).toBe(true); // the same account again
      expect((await two.post('session')).body.data).toBe((await one.post('session')).body.data);
      expect((await app.browser().post('sign-up', { ...person('x'), email: 'admin@button.invalid' })).body.error).toBe('invalid_email');

      const shared = await start(db, { adminButton: false });
      expect((await shared.browser().post('enter')).body.data).toBe(false);
      await shared.stop();

      expect((await one.post('claim', { email: 'bad', password: 'my-own-pass-1' })).body.error).toBe('invalid_email');
      expect((await one.post('claim', { email: 'Boss@Example.com', password: 'my-own-pass-1' })).body.data).toBe(true);
      expect((await one.post('setup-status')).body.data).toEqual({ needed: false, button: false, mine: false });
      expect((await two.post('session')).body.data).toBeNull();
      expect((await two.post('enter')).body.data).toBe(false);
      expect((await two.post('sign-in', { identifier: 'boss@example.com', password: 'my-own-pass-1' })).body.data).toBeTruthy();
      expect((await two.post('rpc', { name: 'my_profile' })).body.data.role).toBe('super_admin');
    } finally {
      await app.stop();
      await db.close();
    }
  });
});

describe('an admin account prepared in advance', () => {
  const EMAIL = 'test01@example.com';

  it('is offered with a masked email, and replaces the button’s account once its owner sets a password', async () => {
    const db = await openServerDatabase(folder());
    const app = await start(db);
    try {
      const one = app.browser();
      const old = app.browser();
      const visitor = app.browser();
      await one.post('enter');
      await old.post('enter');
      const buttonId = (await one.post('session')).body.data;
      const id = await addAdmin(db, EMAIL, 'পরীক্ষার মালিক', 'Test Owner 01');

      // Only the button's account is told about it, and it never receives the full email.
      const status = await one.post('setup-status');
      expect(status.body.data.ready).toEqual({ email: 't***@example.com', name: 'পরীক্ষার মালিক', name_en: 'Test Owner 01', phone: false, nid: false });
      expect(status.raw.toString().includes(EMAIL)).toBe(false);
      expect((await visitor.post('setup-status')).body.data.ready).toBeUndefined();
      expect((await visitor.post('claim', { ready: true, password: 'my-own-pass-1' })).body.error).toBe('not_signed_in');
      expect((await one.post('claim', { ready: true, password: 'short' })).body.error).toBe('weak_password');

      expect((await one.post('claim', { ready: true, password: 'my-own-pass-1' })).body.data).toBe(true);
      expect((await one.post('session')).body.data).toBe(id);
      expect((await one.post('rpc', { name: 'my_profile' })).body.data)
        .toMatchObject({ role: 'super_admin', has_consent: false, phone_verified_at: null, nid_verified_at: null });
      // The button and its old logins stop working, but its account is kept for the records it made.
      expect((await old.post('session')).body.data).toBeNull();
      expect((await old.post('enter')).body.data).toBe(false);
      expect((await db.query(`select active from public.profiles where id = $1`, [buttonId])).rows).toEqual([{ active: false }]);
      expect((await one.post('setup-status')).body.data).toEqual({ needed: false, button: false, mine: false });
      expect((await visitor.post('sign-in', { identifier: EMAIL, password: 'my-own-pass-1' })).body.data).toBeTruthy();
    } finally {
      await app.stop();
      await db.close();
    }
  });

  it('cannot be taken over once it has been used, by email, or when there are several', async () => {
    const db = await openServerDatabase(folder());
    const app = await start(db);
    try {
      const one = app.browser();
      await one.post('enter');
      const used = await addAdmin(db, 'used@example.com', 'ব্যবহৃত', 'Used Admin');
      await db.query(`insert into public.consents (user_id, legal_document_id, method, recorded_by) select $1, id, 'self', $1 from public.legal_documents limit 1`, [used]);
      const customer = app.browser();
      await customer.post('sign-up', person('customer'));
      for (const email of ['used@example.com', 'customer@example.com']) {
        expect((await one.post('claim', { email, password: 'my-own-pass-1' })).body.error, email).toBe('email_in_use');
      }
      expect((await one.post('setup-status')).body.data.ready).toBeUndefined();
      await addAdmin(db, 'a@example.com', 'প্রথম', 'First');
      expect((await one.post('setup-status')).body.data.ready.email).toBe('a***@example.com');
      await addAdmin(db, 'b@example.com', 'দ্বিতীয়', 'Second');
      expect((await one.post('setup-status')).body.data.ready).toBeUndefined(); // the app cannot know which one is theirs
      expect((await one.post('claim', { ready: true, password: 'my-own-pass-1' })).body.error).toBe('not_found');
    } finally {
      await app.stop();
      await db.close();
    }
  });

  it('is never offered on the showcase, where nobody can set a real email', async () => {
    const db = await openServerDatabase(folder());
    const app = await start(db, { showcase: true });
    try {
      const one = app.browser();
      await one.post('enter');
      await addAdmin(db, 'a@example.com', 'প্রথম', 'First');
      expect((await one.post('setup-status')).body.data).toEqual({ needed: false, button: true, mine: true, user: false });
      expect((await one.post('claim', { email: 'me@example.com', password: 'my-own-pass-1' })).body.error).toBe('access_denied');
    } finally {
      await app.stop();
      await db.close();
    }
  });
});

describe('settings for a site that others can reach', () => {
  it('uses Secure cookies, ignores fake addresses before the proxy’s own, and blocks first-admin setup', async () => {
    const db = await openServerDatabase(folder());
    const app = await start(db, { https: true, proxy: true, adminButton: false });
    try {
      const b = app.browser();
      expect((await b.post('setup', ADMIN)).body.error).toBe('access_denied');
      expect((await b.post('sign-up', person('a'))).headers['set-cookie'][0]).toContain('; Secure');
      // Only the last address comes from our proxy. The earlier ones can be invented by the visitor.
      for (let n = 0; n < 8; n += 1) {
        await app.browser().post('sign-in', { identifier: person('a').email, password: 'wrong-one' }, { 'X-Forwarded-For': `10.0.0.${n}, 203.0.113.9` });
      }
      expect((await app.browser().post('sign-in', { identifier: person('a').email, password: 'wrong-one' }, { 'X-Forwarded-For': '10.9.9.9, 203.0.113.9' })).body.error).toBe('too_many_tries');
    } finally {
      await app.stop();
      await db.close();
    }
  });
});

describe('the website files', () => {
  it('sends only files inside the built site, with security headers', async () => {
    const site = folder();
    mkdirSync(join(site, 'assets'));
    writeFileSync(join(site, 'index.html'), '<p>home</p>');
    writeFileSync(join(site, 'assets', 'a.js'), 'x');
    writeFileSync(join(site, 'secret.key'), 'secret');
    copyFileSync(new URL('../public/_headers', import.meta.url), join(site, '_headers'));
    writeFileSync(join(site, '..', 'erp-test-outside.html'), 'outside');
    folders.push(join(site, '..', 'erp-test-outside.html'));
    const db = await openServerDatabase(folder());
    const app = await start(db, { site });
    try {
      const get = (path: string) => app.send(path, { method: 'GET' });
      const home = await get('/');
      expect(home.raw.toString()).toBe('<p>home</p>');
      expect(home.headers['content-security-policy']).toContain("default-src 'self'");
      expect(home.headers['content-security-policy']).not.toContain('supabase');
      expect(home.headers).toMatchObject({ 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff', 'cache-control': 'no-cache' });
      expect(home.headers['strict-transport-security']).toBeUndefined();
      expect((await get('/assets/a.js')).headers['cache-control']).toContain('immutable');
      for (const path of [
        '/secret.key', '/_headers', '/assets', '/nothing.js', '/../erp-test-outside.html', '/%2e%2e/erp-test-outside.html',
        '/..%2ferp-test-outside.html', '/..%5cerp-test-outside.html', '/C:/Windows/win.ini', '/%00.html', '/%zz',
      ]) {
        const reply = await get(path);
        expect(reply.status, path).toBeGreaterThanOrEqual(400);
        expect(reply.raw.toString(), path).not.toMatch(/outside|secret/);
      }
      // People also type /admin without "#".
      expect((await get('/admin')).raw.toString()).toBe('<p>home</p>');
    } finally {
      await app.stop();
      await db.close();
    }
  });
});

describe('saved data', () => {
  it('survives a restart, keeps the key out of the database, and can be restored from a backup', async () => {
    const dir = folder();
    let db = await openServerDatabase(dir, FILE_KEY);
    let app = await start(db);
    const b = app.browser();
    const id = (await b.post('setup', ADMIN)).body.data as string;
    const ownCookie = b.cookie();
    await b.post('rpc', { name: 'accept_legal' });
    const PHONE = '8801712345678';
    await db.query('insert into app.personal_data (user_id, phone_enc) values ($2, app.encrypt($1)) on conflict (user_id) do update set phone_enc = excluded.phone_enc', [PHONE, id]);
    const backup = await backUp(db, dir, '2030-01-01');
    expect(backup).toBe('erp-2030-01-01.tar.gz');
    expect(await backUp(db, dir, '2030-01-01')).toBeNull();
    await app.browser().post('sign-up', person('late')); // added after the backup
    await app.stop();
    await db.close();

    // Neither the key nor the phone number can be read from the database files.
    const key = readFileSync(join(dir, 'encryption.key'), 'utf8').trim();
    const search = (path: string): boolean => readdirSync(path, { withFileTypes: true }).some((f) => {
      if (f.isDirectory()) return search(join(path, f.name));
      const data = readFileSync(join(path, f.name));
      return data.includes(key) || data.includes(PHONE);
    });
    expect(search(join(dir, 'database'))).toBe(false);

    // After a restart the data and the login are still there.
    db = await openServerDatabase(dir, FILE_KEY);
    app = await start(db);
    const again = app.browser();
    expect((await again.post('sign-in', { identifier: ADMIN.email, password: ADMIN.password })).body.data).toBe(id);
    again.use(ownCookie);
    expect((await again.post('session')).body.data).toBe(id);
    const read = async () => (await db.query<{ phone: string }>('select app.decrypt(phone_enc) as phone from app.personal_data where user_id = $1', [id])).rows[0].phone;
    expect(await read()).toBe(PHONE);
    await app.stop();
    await db.close();

    // A wrong or missing key is refused, and a new one is never made for an existing database.
    const keyFile = join(dir, 'encryption.key');
    writeFileSync(keyFile, 'f'.repeat(64));
    await expect(openServerDatabase(dir, FILE_KEY)).rejects.toThrow('not the key');
    rmSync(keyFile);
    expect(() => readKey(dir, FILE_KEY)).toThrow('missing');
    expect(existsSync(keyFile)).toBe(false);
    writeFileSync(keyFile, key);

    // Restoring brings back the backup, and keeps the newer database under another name.
    const kept = await restoreBackup(dir, backup!, FILE_KEY);
    expect(existsSync(kept!)).toBe(true);
    db = await openServerDatabase(dir, FILE_KEY);
    expect(await read()).toBe(PHONE);
    expect((await db.query('select 1 from auth.users where email = $1', [person('late').email])).rows).toHaveLength(0);
    await db.close();
    await expect(restoreBackup(dir, '../erp-2030-01-01.tar.gz', FILE_KEY)).rejects.toThrow();
    await expect(restoreBackup(dir, 'erp-2031-01-01.tar.gz', FILE_KEY)).rejects.toThrow();
  }, 120000);

  it('keeps only the newest 14 backups', async () => {
    const dir = folder();
    const db = { dumpDataDir: async () => new Blob(['x']) } as unknown as PGlite;
    for (let day = 1; day <= 16; day += 1) await backUp(db, dir, `2030-01-${String(day).padStart(2, '0')}`);
    const saved = readdirSync(join(dir, 'backups')).sort();
    expect(saved).toHaveLength(14);
    expect(saved[0]).toBe('erp-2030-01-03.tar.gz');
  });
});

describe('the user button', () => {
  const made = async (db: PGlite) => createEngine(db, PHONE_DOMAIN).createAccount('tenant@showcase.invalid', 'a-long-test-password', 'কাল্পনিক', 'Made up');

  it('opens the made-up user on the showcase, only from this computer, and never as an admin', async () => {
    const db = await openServerDatabase(folder());
    const app = await start(db, { showcase: true });
    const visitor = app.browser();
    expect((await visitor.post('setup-status')).body.data.user).toBe(false); // the account is not there yet
    expect((await visitor.post('enter-user')).body.data).toBe(false);
    const id = await made(db);
    const proxied = { 'X-Forwarded-For': '203.0.113.5' };
    expect((await visitor.post('setup-status', {}, proxied)).body.data.user).toBe(false);
    expect((await visitor.post('enter-user', {}, proxied)).body.data).toBe(false);
    expect((await visitor.post('session')).body.data).toBe(null);
    expect((await visitor.post('setup-status')).body.data.user).toBe(true);
    expect((await visitor.post('enter-user')).body.data).toBe(true);
    expect((await visitor.post('session')).body.data).toBe(id);
    expect((await visitor.post('rpc', { name: 'my_profile', args: {} })).body.data.role).toBe('landowner');
    await db.query(`update public.profiles set active = false where id = $1`, [id]);
    expect((await app.browser().post('enter-user')).body.data).toBe(false);
  });

  it('never works on the real site, even if an account has that address', async () => {
    const db = await openServerDatabase(folder());
    await made(db);
    const visitor = (await start(db, { adminButton: true })).browser();
    expect((await visitor.post('setup-status')).body.data.user).toBeFalsy();
    expect((await visitor.post('enter-user')).body.data).toBe(false);
    expect((await visitor.post('session')).body.data).toBe(null);
  });
});

describe('the encryption key from an environment variable', () => {
  // Made-up keys for these tests only.
  const KEY = 'a'.repeat(64);
  const OTHER = 'b'.repeat(64);
  const person = async (db: PGlite) => {
    const engine = createEngine(db, PHONE_DOMAIN);
    const id = await engine.createAccount('test01@example.com', 'a-long-test-password', 'Test Owner 01', 'Test Owner 01');
    await engine.rpc(id, 'accept_legal');
    return { engine, id };
  };

  it('uses the variable instead of a key file, and refuses a key that does not belong to the database', async () => {
    const dir = folder();
    const db = await openServerDatabase(dir, { env: { ERP_ENCRYPTION_KEY: KEY } });
    const { engine, id } = await person(db);
    await engine.rpc(id, 'save_personal_data', { p_user: id, p_full_name: '', p_phone: '', p_nid: '1234567890', p_bank: '' });
    await db.close();
    expect(existsSync(join(dir, 'encryption.key'))).toBe(false); // the key was never written to disk
    const again = await openServerDatabase(dir, { env: { ERP_ENCRYPTION_KEY: KEY } });
    expect((await again.query<any>('select app.decrypt(nid_enc) as nid from app.personal_data')).rows[0].nid).toBe('1234567890');
    await again.close();
    await expect(openServerDatabase(dir, { env: { ERP_ENCRYPTION_KEY: OTHER } })).rejects.toThrow('not the key for this database');
    await expect(openServerDatabase(dir, { env: { ERP_ENCRYPTION_KEY: 'not-a-key' } })).rejects.toThrow('not a valid key');
    expect(() => readKey(dir, { env: {} })).toThrow('missing'); // without the variable or a file, no new key is made
  });

  it('when the variable is required but missing, refuses to save personal details and never stores them in plain text', async () => {
    const dir = folder();
    const db = await openServerDatabase(dir, { require: true, env: {} });
    const { engine, id } = await person(db);
    await expect(engine.rpc(id, 'save_personal_data', { p_user: id, p_full_name: '', p_phone: '', p_nid: '1234567890', p_bank: '' })).rejects.toThrow('pii_key_missing');
    expect((await db.query<any>(`select count(*)::int as n from app.personal_data where nid_enc is not null or nid_hash is not null`)).rows[0].n).toBe(0);
    await db.close();
    expect(existsSync(join(dir, 'encryption.key'))).toBe(false);
  });

  it('can use the same key as an existing key file, so moving it to the variable changes nothing', async () => {
    const dir = folder();
    const db = await openServerDatabase(dir, { env: {} }); // makes a key file, as before
    const { engine, id } = await person(db);
    await engine.rpc(id, 'save_personal_data', { p_user: id, p_full_name: '', p_phone: '', p_nid: '1234567890123', p_bank: '' });
    await db.close();
    const fileKey = readFileSync(join(dir, 'encryption.key'), 'utf8').trim();
    const moved = await openServerDatabase(dir, { require: true, env: { ERP_ENCRYPTION_KEY: fileKey } });
    expect((await moved.query<any>('select app.decrypt(nid_enc) as nid from app.personal_data')).rows[0].nid).toBe('1234567890123');
    await moved.close();
  });
});


describe('only the admin uses the real website', () => {
  it('nobody can create or activate an account, and the login page knows it', async () => {
    const db = await openServerDatabase(folder(), { env: { ERP_ENCRYPTION_KEY: 'c'.repeat(64) } });
    const app = await start(db, { adminOnly: true });
    try {
      expect((await app.browser().post('sign-up', person('nobody'))).body.error).toBe('access_denied');
      expect((await app.browser().post('activate-account', { email: 'nobody@example.com', code: '123456', password: 'person-pass-1' })).body.error).toBe('access_denied');
      expect((await app.browser().post('setup-status')).body.data.adminOnly).toBe(true);
      expect((await db.query<any>('select count(*)::int as n from public.profiles')).rows[0].n).toBe(0);
    } finally {
      await app.stop();
      await db.close();
    }
  });
});
