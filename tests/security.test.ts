import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { DEMO_ACCOUNTS } from '../src/backend/localDb';
import { FORM, TestDb } from './helpers';

let db: TestDb;
let admin: string;
let staff: string;
let owner: string;
let other: string;

beforeAll(async () => {
  db = await TestDb.create();
  await db.longReview(); // these tests use the longer review
  admin = await db.user('super_admin');
  staff = await db.staff();
  owner = await db.user('landowner');
  other = await db.user('landowner');
}, 60000);

describe('who can see what', () => {
  it('landowners see only their own records', async () => {
    const id = await db.draft(owner);
    await db.act(owner, id, 'submit');
    for (const table of ['land_applications', 'application_events', 'files', 'payment_dues', 'notifications']) {
      expect(await db.as(other, `select * from public.${table}`), table).toEqual([]);
      expect((await db.as(owner, `select * from public.${table}`)).length, table).toBeGreaterThan(0);
    }
    expect(await db.as(other, 'select id from public.profiles')).toEqual([{ id: other }]);
    await expect(db.rpc(other, 'save_application', { p_id: id, p_owner: other, p_form: FORM })).rejects.toThrow('not_found');
    await expect(db.act(other, id, 'submit')).rejects.toThrow('not_found');
    await expect(db.rpc(other, 'save_application', { p_id: null, p_owner: owner, p_form: FORM })).rejects.toThrow('access_denied');
    expect(await db.rpc(other, 'available_actions', { p_id: id })).toEqual([]);
  });

  it('staff see only their queues or what is assigned to them', async () => {
    const id = await db.draft(owner);
    const visible = async (user: string) => (await db.as(user, 'select id from public.land_applications where id = $1', [id])).length === 1;
    const reviewer = await db.staff({ queues: ['document_review'] });
    const visitor = await db.staff({ queues: ['site_visit'] });
    expect(await visible(staff)).toBe(false); // drafts are private
    await db.act(owner, id, 'submit');
    expect([await visible(staff), await visible(reviewer), await visible(visitor)]).toEqual([true, false, false]);
    await db.act(staff, id, 'start_review');
    expect([await visible(reviewer), await visible(visitor)]).toEqual([true, false]);

    // Once one person takes it, the rest of the queue cannot see or act on it.
    await db.rpc(reviewer, 'assign_application', { p_id: id });
    expect([await visible(reviewer), await visible(staff)]).toEqual([true, false]);
    await expect(db.act(staff, id, 'return', 'Not mine')).rejects.toThrow('not_found');
    await db.rpc(admin, 'assign_application', { p_id: id, p_staff: visitor });
    expect([await visible(visitor), await visible(reviewer)]).toEqual([true, false]);
  });

  it('removing module access blocks work', async () => {
    const noLand = await db.staff({ modules: [] });
    expect(await db.as(noLand, 'select id from public.land_applications')).toEqual([]);
    const person = await db.user('landowner', { modules: [] });
    await expect(db.rpc(person, 'save_application', { p_id: null, p_owner: person, p_form: FORM })).rejects.toThrow('access_denied');
  });

  it('a deactivated user loses access immediately, even with a valid session', async () => {
    const person = await db.user('landowner');
    await db.draft(person);
    await db.sql('update public.profiles set active = false where id = $1', [person]);
    expect(await db.rpc(person, 'my_profile')).toBeNull();
    for (const table of ['land_applications', 'profiles', 'form_fields', 'notifications', 'files']) {
      expect(await db.as(person, `select * from public.${table}`), table).toEqual([]);
    }
    await expect(db.rpc(person, 'save_application', { p_id: null, p_owner: person, p_form: FORM })).rejects.toThrow();
  });

  it('visitors who are not logged in can read only the published legal text, the company details, and the website text and pictures', async () => {
    const tables = await db.sql<{ tablename: string }>(`select tablename from pg_tables where schemaname = 'public'`);
    for (const { tablename } of tables) {
      if (tablename === 'legal_documents') expect(await db.as(null, 'select id from public.legal_documents')).toHaveLength(3);
      else if (['site_content', 'site_images', 'site_image_data'].includes(tablename)) expect(await db.as(null, `select key from public.${tablename}`)).toBeInstanceOf(Array);
      else if (tablename === 'company_profile') expect(await db.as(null, 'select key from public.company_profile')).toHaveLength(1);
      else await expect(db.as(null, `select * from public.${tablename}`), tablename).rejects.toThrow('permission denied');
    }
  });
});

describe('accounts and permissions', () => {
  it('signing up cannot choose a role', async () => {
    const [row] = await db.sql<{ id: string }>(
      `insert into auth.users (email, raw_user_meta_data) values ($1, '{"role":"super_admin","full_name":"Eve"}') returning id`, [`${randomUUID()}@x.local`]);
    expect((await db.sql('select role from public.profiles where id = $1', [row.id]))[0].role).toBe('landowner');
  });

  it('only admins change permissions, and they cannot lock themselves out', async () => {
    const set = (actor: string, user: string, role: string, active = true) => db.rpc(actor, 'admin_update_user', {
      p_user: user, p_role: role, p_active: active, p_can_pay_online: false, p_can_pay_cash: null, p_threshold: 10,
      p_no_limit: false, p_can_verify_cash: null, p_modules: null, p_queues: [],
    });
    await expect(set(other, other, 'super_admin')).rejects.toThrow('access_denied');
    await expect(set(staff, other, 'landowner')).rejects.toThrow('access_denied');
    await expect(db.as(other, `update public.profiles set role = 'super_admin' where id = $1`, [other])).rejects.toThrow('permission denied');
    await expect(set(admin, admin, 'staff')).rejects.toThrow('own_account');
    await expect(set(admin, admin, 'super_admin', false)).rejects.toThrow('own_account');
    const person = await db.user('landowner');
    await set(admin, person, 'landowner');
    expect(await db.rpc(person, 'my_profile')).toMatchObject({ can_pay_online: false, can_pay_cash: true, approval_threshold: 10 });
  });

  it('the first admin can be created only once', async () => {
    await expect(db.sql(`select app.bootstrap_admin('a@b.c')`)).rejects.toThrow('admin_exists');
  });

  it('consent is required before any land details are saved', async () => {
    const person = await db.user('landowner', {}, false);
    await expect(db.rpc(person, 'save_application', { p_id: null, p_owner: person, p_form: FORM })).rejects.toThrow('consent_required');
    await expect(db.rpc(person, 'save_personal_data', { p_user: person, p_full_name: 'A', p_phone: '', p_nid: '', p_bank: '' })).rejects.toThrow('consent_required');
    await db.rpc(person, 'accept_legal');
    // Publishing a new version asks everyone to agree again.
    await db.as(admin, `insert into public.legal_documents (kind, version, title_bn, title_en, body_bn, body_en, published) values ('terms', 2, 'x', 'x', 'x', 'x', true)`);
    expect((await db.rpc(person, 'my_profile')).has_consent).toBe(false);
    for (const user of [admin, staff, owner, other]) await db.rpc(user, 'accept_legal');
  });
});

describe('personal data', () => {
  it('is encrypted, and every read is logged', async () => {
    const phone = db.nextPhone();
    await db.rpc(owner, 'save_personal_data', { p_user: owner, p_full_name: '', p_phone: phone, p_nid: '1990123456789', p_bank: 'Bank A 123456' });
    const [raw] = await db.sql(`select p::text as text, encode(phone_enc, 'hex') as enc from app.personal_data p where user_id = $1`, [owner]);
    for (const secret of [phone.slice(1), '1990123456789', 'Bank A']) {
      expect(raw.text).not.toContain(secret);
      expect(raw.enc).not.toContain(Buffer.from(secret).toString('hex'));
      // Nor can it be found in the audit log.
      expect(await db.sql(`select 1 from public.audit_log where old_value::text like $1 or new_value::text like $1`, [`%${secret}%`])).toEqual([]);
    }
    const read = (user: string, reason = '') => db.rpc<any[]>(user, 'read_personal_data', { p_user: owner, p_reason: reason });
    expect((await read(owner))[0]).toEqual({ phone: `88${phone}`, nid: '1990123456789', bank: 'Bank A 123456' });
    await expect(read(other, 'curious')).rejects.toThrow('personal_denied');
    await expect(read(staff, 'curious')).rejects.toThrow('personal_denied'); // did not create this landowner
    await expect(read(admin)).rejects.toThrow('reason_required');
    await read(admin, 'Checking the NID');
    const log = await db.as(admin, 'select viewer, reason from public.pii_access_log where subject = $1 order by id', [owner]);
    expect(log.at(-1)).toEqual({ viewer: admin, reason: 'Checking the NID' });
    await expect(db.as(admin, 'delete from public.pii_access_log')).rejects.toThrow('permission denied');
    await expect(db.as(admin, 'select * from app.personal_data')).rejects.toThrow('permission denied');
  });

  it('one-time codes and messages are never readable, and are cleared after sending', async () => {
    await db.rpc(owner, 'request_phone_code', { p_user: owner });
    const code = await db.latestCode(owner);
    expect(await db.sql('select 1 from public.audit_log where new_value::text like $1', [`%${code}%`])).toEqual([]);
    const messages = await db.service<any[]>('claim_messages', { p_limit: 100 });
    const message = messages.find((m) => m.body.includes(code));
    expect(message.recipient).toMatch(/^8801\d{9}$/);
    expect(await db.service('claim_messages', { p_limit: 100 })).toEqual([]); // not sent twice
    await db.service('finish_message', { p_id: message.id, p_ok: true });
    expect((await db.sql('select status, body_enc from app.outbox where id = $1', [message.id]))[0]).toEqual({ status: 'sent', body_enc: null });
  });

  it('one phone number or NID can belong to only one account', async () => {
    const save = (p_phone: string, p_nid: string) => db.rpc(other, 'save_personal_data', { p_user: other, p_full_name: '', p_phone, p_nid, p_bank: '' });
    await expect(save('', '1990 1234 56789')).rejects.toThrow('nid_in_use');
    await expect(save('', '123')).rejects.toThrow('invalid_nid');
    await expect(save('12345', '')).rejects.toThrow('invalid_phone');
  });
});

describe('files', () => {
  const download = (user: string, path: string) => db.as(user, `select name from storage.objects where name = $1`, [path]);

  it('can be opened only through the logged function, by people with access', async () => {
    const id = await db.draft(owner);
    const { id: file, path } = await db.upload(owner, 'application_doc', id, 'deed');
    expect(await download(owner, path)).toEqual([]);
    expect(await db.rpc(owner, 'open_file', { p_file: file })).toBe(path);
    expect(await download(owner, path)).toHaveLength(1);
    expect(await download(other, path)).toEqual([]); // one person's access does not help anyone else
    await expect(db.rpc(other, 'open_file', { p_file: file })).rejects.toThrow('not_found');
    expect(await db.as(admin, 'select viewer from public.file_access_log where file_id = $1', [file])).toEqual([{ viewer: owner }]);
  });

  it('cannot be uploaded to someone else’s record, or with a made-up path', async () => {
    const id = await db.draft(owner);
    const bad = [
      `application_doc/${id}/${randomUUID()}.png`, `site_photo/${id}/${randomUUID()}.png`, `nid/${owner}/${randomUUID()}.png`,
      `project_photo/${randomUUID()}/${randomUUID()}.png`, 'anything.png', `nid/${other}/../${randomUUID()}.png`, `nid/${other}/${randomUUID()}.html`,
    ];
    for (const path of bad) {
      await expect(db.as(other, `insert into storage.objects (bucket_id, name, owner_id) values ('documents', $1, $2)`, [path, other]), path)
        .rejects.toThrow('row-level security');
    }
  });

  it('cannot be registered without an upload, and stored files cannot be changed', async () => {
    const id = await db.draft(owner);
    await expect(db.rpc(owner, 'register_file', { p_path: `application_doc/${id}/${randomUUID()}.png`, p_doc_type: 'deed', p_name: 'x' })).rejects.toThrow('file_missing');
    const { id: file, path } = await db.upload(owner, 'application_doc', id, 'deed');
    await db.rpc(owner, 'open_file', { p_file: file });
    expect(await db.as(owner, `update storage.objects set name = 'x' where name = $1 returning name`, [path])).toEqual([]);
    expect(await db.as(owner, `delete from storage.objects where name = $1 returning name`, [path])).toEqual([]);
  });

  it('a new NID image must be checked again, and nobody can verify their own', async () => {
    await db.upload(owner, 'nid', owner);
    await expect(db.rpc(owner, 'verify_nid', { p_user: owner })).rejects.toThrow('access_denied');
    await db.rpc(admin, 'verify_nid', { p_user: owner });
    expect((await db.rpc(owner, 'my_profile')).nid_verified_at).not.toBeNull();
    await db.upload(owner, 'nid', owner);
    expect((await db.rpc(owner, 'my_profile')).nid_verified_at).toBeNull();
  });
});

describe('audit log', () => {
  it('records who, when, the old value and the new value', async () => {
    await db.as(admin, `update public.rates set value = 520, source_en = 'Local shop' where key = 'cement'`);
    const [row] = await db.as(admin, `select * from public.audit_log where table_name = 'rates' and row_id = 'cement' order by id desc limit 1`);
    expect(row).toMatchObject({ actor: admin, action: 'UPDATE', old_value: { value: 500 }, new_value: { value: 520, source_en: 'Local shop' } });
    expect(Date.now() - new Date(row.at).getTime()).toBeLessThan(60000);
    expect(row.new_value).not.toHaveProperty('label_en'); // only the fields that changed
  });

  it('hides encrypted values and hashes too', async () => {
    const rows = await db.sql(`select e.key, e.value #>> '{}' as value from public.audit_log l,
      lateral (select * from jsonb_each(l.new_value) union all select * from jsonb_each(l.old_value)) e
      where (e.key like '%\\_enc' or e.key like '%\\_hash') and e.value <> 'null'::jsonb`);
    expect(new Set(rows.map((r) => r.key))).toEqual(new Set(['phone_enc', 'phone_hash', 'nid_enc', 'nid_hash', 'bank_enc', 'code_hash', 'body_enc']));
    expect(new Set(rows.map((r) => r.value))).toEqual(new Set(['[hidden]']));
  });

  it('covers every table', async () => {
    expect(await db.sql(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('public','app') and c.relkind = 'r' and c.relname not in ('audit_log', 'login_log', 'site_image_data') -- the picture's version is logged in site_images
        and not exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = 'audit')`)).toEqual([]);
  });

  it('cannot be read by other users, or changed by anyone', async () => {
    expect(await db.as(owner, 'select * from public.audit_log')).toEqual([]);
    expect(await db.as(staff, 'select * from public.audit_log')).toEqual([]);
    await expect(db.as(admin, 'delete from public.audit_log')).rejects.toThrow('permission denied');
    await expect(db.sql('delete from public.audit_log')).rejects.toThrow('append_only');
    await expect(db.sql('truncate public.audit_log')).rejects.toThrow('append_only');
  });
});

/** These check the real database permissions, so a future migration cannot open access by accident. */
describe('database permissions', () => {
  it('every table has row-level security', async () => {
    expect(await db.sql(`select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('public','app') and relkind = 'r' and not relrowsecurity`)).toEqual([]);
  });

  it('signed-in users can write directly only to the config tables', async () => {
    const rows = await db.sql<{ t: string }>(`select distinct c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('public','app') and relkind = 'r'
        and (has_table_privilege('authenticated', c.oid, 'INSERT') or has_table_privilege('authenticated', c.oid, 'UPDATE')
             or has_table_privilege('authenticated', c.oid, 'DELETE') or has_table_privilege('authenticated', c.oid, 'TRUNCATE'))`);
    expect(rows.map((r) => r.t).sort()).toEqual(['app_settings', 'build_items', 'checklist_items', 'company_profile', 'crew_templates', 'document_types', 'form_fields',
      'legal_documents', 'payment_items', 'rates', 'role_defaults', 'site_content', 'workflow_stages', 'workflow_transitions']);
  });

  it('anonymous users cannot call any function, and signed-in users cannot call the server-only ones', async () => {
    const callable = async (role: string, schema: string) => (await db.sql<{ name: string }>(
      `select p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = $2 and has_function_privilege($1, p.oid, 'EXECUTE') order by 1`, [role, schema])).map((r) => r.name);
    expect(await callable('anon', 'public')).toEqual([]);
    expect(await callable('anon', 'app')).toEqual([]);
    const serverOnly = await callable('service_role', 'public');
    expect(serverOnly).toHaveLength(14);
    const user = await callable('authenticated', 'public');
    expect(user.filter((name) => serverOnly.includes(name))).toEqual([]);
    const helpers = await callable('authenticated', 'app');
    for (const secret of ['decrypt', 'pii_key', 'permissions', 'bootstrap_admin', 'notify', 'send_code', 'store_phone']) {
      expect(helpers).not.toContain(secret);
    }
  });

  it('every elevated function has a fixed search path', async () => {
    expect(await db.sql(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public','app') and p.prosecdef
        and not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')`)).toEqual([]);
  });

  it('a new table or function is closed by default', async () => {
    await db.sql('create table public.later_table (id int)');
    await db.sql('create function public.later_function() returns int language sql as $$ select 1 $$');
    await expect(db.as(owner, 'select * from public.later_table')).rejects.toThrow('permission denied');
    await expect(db.as(owner, 'select public.later_function()')).rejects.toThrow('permission denied');
  });
});

describe('demo data', () => {
  it('gives all six accounts something real to look at', async () => {
    const demo = await TestDb.create(true);
    const ids = Object.fromEntries((await demo.sql<{ email: string; id: string }>('select email, id from auth.users'))
      .map((u) => [u.email.split('@')[0], u.id]));
    expect(Object.keys(ids).sort()).toEqual([...DEMO_ACCOUNTS].sort());
    const stages = await demo.as(ids.landowner, 'select stage from public.land_applications');
    expect(stages.map((s) => s.stage).sort()).toEqual(['approved', 'draft', 'returned', 'site_visit', 'submitted']);
    expect((await demo.as(ids.staff, 'select id from public.land_applications')).length).toBeGreaterThan(0);
    expect(await demo.rpc(ids.staff, 'cash_queue')).not.toEqual([]);
    for (const name of ['investor', 'contractor', 'tenant']) {
      expect(await demo.as(ids[name], 'select * from public.project_members'), name).toHaveLength(1);
      expect(await demo.as(ids[name], 'select * from public.projects'), name).toHaveLength(1);
    }
    expect(await demo.rpc(ids.admin, 'admin_summary')).toMatchObject({ applications: 5, published: 1, collected: 104000 });
    await demo.pg.close();
  }, 30000);
});
