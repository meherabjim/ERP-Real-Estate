/** Masked notes and audit records, and who can see personal details. Every detail here is fake. */
import { readdirSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { openDatabase, setUpDatabase } from '../src/backend/localDb';
import { sqlFiles, TestDb, today } from './helpers';

/** Fails without printing the text, so a failing test can never put a number in the output. */
const hidden = (text: string, secrets: string[]) => secrets.filter((s) => text.includes(s)).length;

let db: TestDb;
let admin: string;
let plain: string;
let person: string;
const NID = '1234567890123';
const PHONE = '01712345678';

beforeAll(async () => {
  db = await TestDb.create();
  admin = await db.user('super_admin');
  plain = await db.user('super_admin', { can_see_personal: false });
  person = await db.user('landowner');
  await db.rpc(person, 'save_personal_data', { p_user: person, p_full_name: '', p_phone: PHONE, p_nid: NID, p_bank: 'Test Bank 1234567890' });
}, 60000);

describe('masking', () => {
  const mask = async (text: string) => (await db.sql<{ x: string }>('select app.mask_text($1) as x', [text]))[0].x;

  it.each([
    ['NID 1234567890123', 'NID ****0123'], ['NID: 1234567890.', 'NID: ****7890.'], ['১২৩৪৫৬৭৮৯০১২৩', '****০১২৩'],
    ['call 01712345678 now', 'call ****5678 now'], ['+8801712345678', '****5678'], ['+880 1712-345678', '****5678'], ['01712 345 678', '****5 678'],
    ['০১৭১২৩৪৫৬৭৮', '****৫৬৭৮'], ['card 4111 1111 1111 1111', 'card ****1111'], ['card 4111-1111-1111-1111', 'card ****1111'],
    ['12345 67890', '****7890'], ['123 456 7890', '****7890'], ['bank 00012345678901', 'bank ****8901'],
    ['write to test01@example.com', 'write to t***@example.com'], ['two: 1234567890, 01812345678', 'two: ****7890, ****5678'],
  ])('%s becomes %s', async (text, masked) => { expect(await mask(text)).toBe(masked); });

  it.each(['2026-12-02 10:30', '02/12/2026', 'Paid 1,25,000 taka', '400 bags at 540', 'EXP-00012 and REQ-00003', 'rod 12 mm, 3000 kg', '23.8103, 90.4125',
    'ওজন 24701 কিলোনিউটন', 'holding 12/3, road 27', '', '60 ft x 20 in, BH-1'])('keeps "%s"', async (text) => { expect(await mask(text)).toBe(text); });

  it('also masks text inside lists and objects, but keeps ids, paths and links', async () => {
    const id = '12345678-1234-4123-8123-123456789012';
    const [{ x }] = await db.sql<any>('select app.mask_json($1::jsonb) as x', [JSON.stringify({
      a: ['1234567890123', { b: '01712345678', c: 5, d: null, e: true }], path: 'nid/1234567890123/x.png', user_id: id, other: id, amount: 1234567890123,
    })]);
    expect(x).toEqual({ a: ['****0123', { b: '****5678', c: 5, d: null, e: true }], path: 'nid/1234567890123/x.png', user_id: id, other: id, amount: 1234567890123 });
  });

  it('a note with a 13-digit number is saved masked, and so is its audit record', async () => {
    const id = await db.rpc<string>(admin, 'save_project', { p_id: null, p_name: 'Test project', p_location: '', p_description: '', p_latitude: null, p_longitude: null });
    await db.rpc(admin, 'save_build_plan', { p_project: id, p_revision: null, p_starts: '2026-01-01', p_ends: '2027-12-31', p_status: 'running', p_budget: {}, p_planned: {} });
    const key = '11111111-2222-4333-8444-555555555555';
    const cost = await db.rpc<string>(admin, 'add_build_cost', {
      p_project: id, p_day: today(), p_item: 'cement', p_quantity: 1, p_unit_price: 500, p_stage: null, p_supplier: null, p_invoice: 'INV-1234567890123',
      p_note: `Owner NID ${NID}, phone ${PHONE}, card 4111 1111 1111 1111`, p_paid_now: 0, p_paid_by: 'cash', p_request_key: key,
    });
    const [row] = await db.sql<any>('select note, invoice_no, request_key from public.build_costs where id = $1', [cost]);
    expect(row).toEqual({ note: 'Owner NID ****0123, phone ****5678, card ****1111', invoice_no: 'INV-1234567890123', request_key: key });
    const audit = JSON.stringify(await db.sql('select old_value, new_value from public.audit_log where row_id = $1', [cost]));
    expect(hidden(audit, [NID, PHONE, '4111 1111'])).toBe(0);
    expect(audit).toContain('****0123');
  });

  it('every note and reason column in the database is covered', async () => {
    const columns = await db.sql<{ t: string; c: string }>(`select table_name as t, column_name as c from information_schema.columns
      where table_schema = 'public' and data_type = 'text' and table_name <> 'audit_log' and column_name ~ '(^|_)(note|notes|reason)(_bn|_en)?$'`);
    expect(columns.length).toBeGreaterThan(25);
    const triggers = await db.sql<{ t: string; args: string }>(`select c.relname as t, pg_get_triggerdef(g.oid) as args from pg_trigger g join pg_class c on c.oid = g.tgrelid where g.tgname = 'aa_mask'`);
    const missing = columns.filter(({ t, c }) => !triggers.some((g) => g.t === t && g.args.includes(`'${c}'`)));
    expect(missing).toEqual([]);
  });

  it('personal details never reach the audit log, notifications or stored text', async () => {
    const tables = ['public.audit_log', 'public.notifications', 'public.pii_access_log', 'public.profiles', 'app.personal_data', 'app.outbox'];
    for (const table of tables) {
      const text = JSON.stringify(await db.sql(`select to_jsonb(x) as x from ${table} x`));
      expect(hidden(text, [NID, PHONE, `88${PHONE}`]), table).toBe(0);
    }
  });
});

describe('who can see personal details', () => {
  const reveal = (user: string, field = 'nid', reason = 'Checking the original card') =>
    db.rpc<string>(user, 'reveal_personal', { p_user: person, p_field: field, p_reason: reason });
  const log = () => db.sql<{ viewer: string; subject: string; what: string; reason: string }>(
    'select viewer, subject, what, reason from public.pii_access_log order by id desc limit 1');

  it('the list shows only masked details, and only to admins', async () => {
    const rows = await db.rpc<any[]>(plain, 'masked_people');
    expect(rows.find((r) => r.id === person)).toMatchObject({ phone: '+880*****678', nid: '****0123' });
    expect(hidden(JSON.stringify(rows), [NID, PHONE])).toBe(0);
    expect(rows.every((r) => r.email === null || /^.\*\*\*@/.test(r.email))).toBe(true);
    for (const user of [person, await db.staff(), await db.user('landowner')]) await expect(db.rpc(user, 'masked_people')).rejects.toThrow('access_denied');
  });

  it('an admin needs the permission and a reason, and the log entry is saved first', async () => {
    const before = (await db.sql('select 1 from public.pii_access_log')).length;
    for (const field of ['nid', 'phone', 'email', 'bank']) await expect(reveal(plain, field)).rejects.toThrow('personal_denied');
    await expect(db.rpc(plain, 'read_personal_data', { p_user: person, p_reason: 'Checking' })).rejects.toThrow('personal_denied');
    await expect(reveal(admin, 'nid', ' ')).rejects.toThrow('reason_required');
    await expect(reveal(admin, 'password')).rejects.toThrow('invalid_value');
    expect((await db.sql('select 1 from public.pii_access_log')).length).toBe(before); // nothing was shown

    expect((await reveal(admin)) === NID).toBe(true);
    expect(await log()).toEqual([{ viewer: admin, subject: person, what: 'nid', reason: 'Checking the original card' }]);
    expect((await reveal(admin, 'phone')) === `88${PHONE}`).toBe(true);
    expect((await log())[0].what).toBe('phone');
    expect((await reveal(admin, 'email')).includes('@')).toBe(true);
    expect((await log())[0].what).toBe('email');
    // A number typed in the reason is masked too.
    await reveal(admin, 'nid', `Same as ${NID}`);
    expect((await log())[0].reason).toBe('Same as ****0123');
    await expect(db.sql('delete from public.pii_access_log')).rejects.toThrow();
  });

  it('nobody else can read another person’s details, in any way', async () => {
    const staff = await db.staff({ modules: ['land', 'investment', 'construction', 'property', 'reports'] });
    for (const user of [await db.user('landowner'), await db.user('investor'), staff]) {
      await expect(reveal(user)).rejects.toThrow('personal_denied');
      await expect(db.rpc(user, 'read_personal_data', { p_user: person, p_reason: 'Please' })).rejects.toThrow('personal_denied');
      await expect(db.as(user, 'select * from app.personal_data')).rejects.toThrow('permission denied');
      expect(await db.as(user, 'select id from public.profiles where id = $1', [person])).toEqual([]);
    }
    await expect(reveal(null as unknown as string)).rejects.toThrow();
    expect((await reveal(person, 'nid', '')) === NID).toBe(true); // their own
  });

  it('a picture of an NID follows the same rule, even when read straight from the table', async () => {
    const { id: file } = await db.upload(person, 'nid', person);
    const seen = async (user: string) => (await db.as(user, 'select id from public.files where id = $1', [file])).length;
    expect([await seen(person), await seen(admin), await seen(plain), await seen(await db.user('landowner'))]).toEqual([1, 1, 0, 0]);
    await expect(db.rpc(plain, 'open_file', { p_file: file })).rejects.toThrow('not_found');
    await expect(db.rpc(plain, 'verify_nid', { p_user: person })).rejects.toThrow('personal_denied');
    await db.rpc(admin, 'verify_nid', { p_user: person });
  });
});

describe('giving the permission', () => {
  it('needs another admin, a reason and a real login, and is lost with the admin role', async () => {
    const other = await TestDb.create();
    const one = await other.user('super_admin', { can_see_personal: false });
    const set = (by: string, who: string, allowed = true, reason = 'Checks identities') =>
      other.rpc(by, 'set_personal_access', { p_user: who, p_allowed: allowed, p_reason: reason });
    const has = async (id: string) => (await other.sql<{ x: boolean }>('select can_see_personal as x from public.profiles where id = $1', [id]))[0].x;
    await expect(set(one, one, true, '')).rejects.toThrow('reason_required');
    await set(one, one); // the only admin can give it to themselves, which is logged
    expect(await has(one)).toBe(true);
    expect((await other.sql<any>('select viewer, subject, what from public.pii_access_log order by id desc limit 1'))[0]).toEqual({ viewer: one, subject: one, what: 'permission given' });

    const two = await other.user('super_admin', { can_see_personal: false });
    await expect(set(two, two)).rejects.toThrow('another_admin');
    await set(one, two);
    await set(two, one, false);
    expect([await has(one), await has(two)]).toEqual([false, true]);
    for (const user of [await other.staff(), await other.user('landowner')]) {
      await expect(set(user, user)).rejects.toThrow('access_denied');
      await expect(set(one, user)).rejects.toThrow('not_found');
    }
    // The account behind the admin button opens without a password.
    await other.sql(`update auth.users set email = 'admin@button.invalid' where id = $1`, [one]);
    await expect(set(two, one)).rejects.toThrow('password_first');
    await other.sql(`update public.profiles set role = 'staff' where id = $1`, [two]);
    await other.sql(`update public.profiles set role = 'super_admin' where id = $1`, [two]);
    expect(await has(two)).toBe(false);
    await other.pg.close();
  }, 60000);
});

describe('the update and the code', () => {
  it('masks notes saved earlier, and keeps everything else', async () => {
    const names = readdirSync(new URL('../supabase/migrations', import.meta.url)).sort();
    const split = names.findIndex((n) => n.includes('001700'));
    const pg = await openDatabase();
    await setUpDatabase(pg, { ...sqlFiles, migrations: sqlFiles.migrations.slice(0, split) }, false);
    const id = '00000000-0000-4000-8000-000000000001';
    await pg.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, 'test01@example.com', '{}')`, [id]);
    await pg.query(`insert into public.offers (kind, title_bn, title_en, description_bn, description_en, address_bn, address_en, latitude, longitude,
      unit_price, total_units, max_units, legal_note, created_by) values ('land', 'জমি', 'Land', 'পরীক্ষার জমির বিবরণ', 'A test plot of land', 'ঢাকা', 'Dhaka', 23.8, 90.4, 5000, 1, 1, $2, $1)`,
    [id, `Lawyer phone ${PHONE}`]);
    const before = (await pg.query<any>(`select to_jsonb(o) - 'legal_note' - 'updated_at' as x from public.offers o`)).rows;
    await pg.exec(readFileSync(new URL(`../supabase/migrations/${names[split]}`, import.meta.url), 'utf8'));
    expect((await pg.query<any>('select legal_note from public.offers')).rows).toEqual([{ legal_note: 'Lawyer phone ****5678' }]);
    expect((await pg.query<any>(`select to_jsonb(o) - 'legal_note' - 'updated_at' as x from public.offers o`)).rows).toEqual(before);
    await pg.close();
  }, 30000);

  it('screens never log values, and secrets have no place in the browser code', () => {
    const files = readdirSync(new URL('../src', import.meta.url), { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f));
    const code = files.map((f) => readFileSync(new URL(`../src/${f.replaceAll('\\', '/')}`, import.meta.url), 'utf8')).join('\n');
    expect(code).not.toMatch(/service_role_key|SUPABASE_SERVICE_ROLE_KEY|encryption\.key/i);
    expect(code).not.toMatch(/console\.(log|info|debug)\(/);
  });
});

describe('NID digits', () => {
  it('accepts 10 or 13 digits, and refuses 17 and every other length', async () => {
    const db2 = await TestDb.create();
    const id = await db2.user('landowner');
    const save = (nid: string) => db2.rpc(id, 'save_personal_data', { p_user: id, p_full_name: '', p_phone: '', p_nid: nid, p_bank: '' });
    for (const nid of ['12345678901234567', '123456789', '12345678901', '১২৩৪৫৬৭৮৯০১২৩৪৫৬৭']) await expect(save(nid), nid).rejects.toThrow('invalid_nid');
    expect((await db2.sql<any>('select count(*)::int as n from app.personal_data where user_id = $1 and nid_hash is not null', [id]))[0].n).toBe(0);
    await save('১২৩৪-৫৬৭৮৯০'); // Bangla digits and dashes are cleaned up first: 10 digits
    await save('1234567890123');
    expect((await db2.sql<any>('select count(*)::int as n from app.personal_data where user_id = $1 and nid_hash is not null', [id]))[0].n).toBe(1);
  });
});

