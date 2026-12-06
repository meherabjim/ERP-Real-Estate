/** One kind of user: the role change, investing in projects, and asking to buy or rent a flat. */
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { openDatabase, setUpDatabase } from '../src/backend/localDb';
import { sqlFiles, TestDb, today } from './helpers';

let db: TestDb;
let admin: string;
let project: string;
const verified = { phone_verified_at: '2026-01-01', nid_verified_at: '2026-01-01', can_pay_cash: true, no_approval_limit: true };
const legal = (draft: boolean) => db.sql('update public.legal_documents set is_placeholder = $1', [draft]);

beforeAll(async () => {
  db = await TestDb.create();
  admin = await db.user('super_admin');
  project = await db.rpc(admin, 'save_project', { p_id: null, p_name: 'Project', p_location: '', p_description: '', p_latitude: null, p_longitude: null });
  await legal(false);
}, 60000);

describe('one kind of user', () => {
  it('keeps every old user’s permissions when their role becomes "User"', async () => {
    const names = readdirSync(new URL('../supabase/migrations', import.meta.url)).sort();
    const split = names.findIndex((n) => n.includes('001600'));
    const pg = await openDatabase();
    await setUpDatabase(pg, { ...sqlFiles, migrations: sqlFiles.migrations.slice(0, split) }, false);
    const people: [string, string][] = [];
    for (const [n, role] of ['landowner', 'investor', 'contractor', 'tenant', 'staff', 'super_admin', 'investor', 'tenant'].entries()) {
      const id = `00000000-0000-4000-8000-00000000000${n + 1}`;
      await pg.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, '{}')`, [id, `test0${n + 1}@example.com`]);
      await pg.query('update public.profiles set role = $2 where id = $1', [id, role]);
      people.push([id, role]);
    }
    await pg.exec(`update public.profiles set can_pay_online = true, approval_threshold = 777, modules = array['land'] where id = '${people[6][0]}';
      update public.profiles set no_approval_limit = true where id = '${people[7][0]}';`);
    // Some defaults an admin could have changed, including a role with no limit at all.
    await pg.exec(`update public.role_defaults set approval_threshold = null where role = 'investor';
      update public.role_defaults set modules = array['property','land'] where role = 'tenant';`);
    const read = async () => Promise.all(people.map(async ([id]) => {
      const { role, modules, ...rest } = (await pg.query<any>('select * from app.permissions($1)', [id])).rows[0];
      return { ...rest, modules: [...modules].sort(), role };
    }));
    const before = await read();
    await pg.exec(readFileSync(new URL(`../supabase/migrations/${names[split]}`, import.meta.url), 'utf8'));
    const after = await read();
    expect(after.map((x) => x.role)).toEqual(['landowner', 'landowner', 'landowner', 'landowner', 'staff', 'super_admin', 'landowner', 'landowner']);
    expect(after.map(({ role, ...rest }) => rest)).toEqual(before.map(({ role, ...rest }) => rest));
    await pg.close();
  }, 30000);

  it('old roles can no longer be given to anyone', async () => {
    const id = await db.user('landowner');
    for (const role of ['investor', 'contractor', 'tenant', 'landowner']) {
      await db.rpc(admin, 'admin_update_user', {
        p_user: id, p_role: role, p_active: true, p_can_pay_online: null, p_can_pay_cash: null, p_threshold: null, p_no_limit: false,
        p_can_verify_cash: null, p_modules: null, p_queues: [],
      });
      expect((await db.sql('select role from public.profiles where id = $1', [id]))[0].role).toBe('landowner');
    }
    expect((await db.sql(`select label_bn, label_en from public.role_defaults where role = 'landowner'`))[0]).toEqual({ label_bn: 'ব্যবহারকারী', label_en: 'User' });
  });

  it('the land form asks what the owner wants, but older applications still work without it', async () => {
    const fields = await db.sql<any>(`select key, required, active from public.form_fields where key in ('purpose','expected_price') order by key`);
    expect(fields).toEqual([{ key: 'expected_price', required: false, active: true }, { key: 'purpose', required: false, active: true }]);
    const owner = await db.user('landowner', verified);
    const id = await db.draft(owner, owner, { area_name: 'Uttara', address: 'Test address', dag_no: '1', khatian_no: '2', area_katha: 5, land_type: 'vacant', declaration: true, purpose: 'sell', expected_price: 5000000 });
    await db.act(owner, id, 'submit');
    expect((await db.sql('select form_data from public.land_applications where id = $1', [id]))[0].form_data).toMatchObject({ purpose: 'sell', expected_price: 5000000 });
  });
});

describe('investing in a project', () => {
  const DOC = {
    kind: 'invest', title_bn: 'বিনিয়োগ', title_en: 'Investment', description_bn: 'বিস্তারিত বিবরণ', description_en: 'A full description',
    address_bn: 'ঢাকা', address_en: 'Dhaka', latitude: 23.8103, longitude: 90.4125, unit_price: 50000, total_units: 10, min_units: 2, max_units: 6, pay_days: 7,
  };
  const save = (doc: object = {}) => db.rpc<string>(admin, 'save_offer', { p_id: null, p_revision: null, p_doc: { ...DOC, project_id: project, ...doc } });
  const rev = async (id: string) => (await db.sql<{ revision: number }>('select revision from public.offers where id = $1', [id]))[0].revision;
  async function open() {
    const id = await save();
    await expect(db.rpc(admin, 'set_offer_status', { p_id: id, p_revision: 1, p_status: 'open' })).rejects.toThrow('legal_review_needed');
    await db.upload(admin, 'offer_photo', id);
    await db.upload(admin, 'offer_legal', id, null, 'application/pdf');
    await db.rpc(admin, 'record_offer_review', { p_id: id, p_revision: await rev(id), p_lawyer: 'Test Lawyer', p_lawyer_no: 'BC-1', p_date: today(), p_note: 'Checked' });
    await db.rpc(admin, 'set_offer_status', { p_id: id, p_revision: await rev(id), p_status: 'open' });
    return id;
  }
  const apply = async (user: string, offer: string, units: number, extra: object = {}) => db.rpc<string>(user, 'apply_offer', {
    p_offer: offer, p_revision: await rev(offer), p_units: units, p_agree: true, p_note: '', p_request_key: randomUUID(), ...extra,
  });

  it('goes from application to approval, payment by shares, and the record', async () => {
    const offer = await open();
    const person = await db.user('landowner', verified); // any user can invest
    const key = { p_request_key: randomUUID(), p_note: 'My phone is 01712345678' };
    const id = await apply(person, offer, 3, key);
    expect(await apply(person, offer, 3, key)).toBe(id); // pressing the button twice
    const row = async () => (await db.sql<any>('select status, units, amount::float8 as amount, note, due_id from public.offer_bookings where id = $1', [id]))[0];
    expect(await row()).toEqual({ status: 'requested', units: 3, amount: 150000, note: 'My phone is ****5678', due_id: null }); // nothing to pay yet
    await expect(db.rpc(person, 'decide_booking', { p_id: id, p_approve: true, p_reason: '' })).rejects.toThrow('access_denied');
    await db.rpc(admin, 'decide_booking', { p_id: id, p_approve: true, p_reason: '' });
    const { due_id: due } = await row();
    expect((await db.sql<any>('select module, amount::float8 as amount, user_id, project_id from public.payment_dues where id = $1', [due]))[0])
      .toEqual({ module: 'investment', amount: 150000, user_id: person, project_id: project });
    const payment = await db.pay(person, due, 'cash', 100000);
    await db.rpc(admin, 'verify_cash_payment', { p_id: payment, p_receipt_no: randomUUID() });
    expect((await row()).status).toBe('approved'); // part paid, so nothing is owned yet
    const rest = await db.pay(person, due, 'cash', 50000);
    await db.rpc(admin, 'verify_cash_payment', { p_id: rest, p_receipt_no: randomUUID() });
    expect((await row()).status).toBe('completed');
    expect(await db.sql('select units, entry from public.ownership_ledger where booking_id = $1', [id])).toEqual([{ units: 3, entry: 'issued' }]);
    const [note] = await db.sql<any>(`select title_en from public.notifications where user_id = $1 and event = 'booking_approved'`, [person]);
    expect(note.title_en).toContain('investment application approved');
  });

  it('keeps the same limits and checks as selling shares', async () => {
    await expect(save({ project_id: null })).rejects.toThrow('project_required');
    const offer = await open();
    const person = await db.user('landowner', verified);
    await expect(apply(person, offer, 1)).rejects.toThrow('offer_units'); // below the minimum
    await expect(apply(person, offer, 7)).rejects.toThrow('person_limit');
    await expect(apply(person, offer, 2, { p_agree: false })).rejects.toThrow('consent_required');
    await expect(apply(await db.user('landowner'), offer, 2)).rejects.toThrow('identity_required');
    await expect(apply(await db.staff(verified), offer, 2)).rejects.toThrow('staff_cannot_buy');
    await expect(apply(person, offer, 2, { p_note: 'x'.repeat(501) })).rejects.toThrow('too_long');
    await apply(person, offer, 6);
    await expect(apply(await db.user('landowner', verified), offer, 5)).rejects.toThrow('not_enough_units');
    await legal(true);
    await expect(apply(await db.user('landowner', verified), offer, 2)).rejects.toThrow('legal_text_not_ready');
    await legal(false);
    expect(await db.as(person, 'select id from public.offer_bookings where user_id <> $1', [person])).toEqual([]);
  });
});

describe('asking for a flat', () => {
  const unit = () => db.rpc<string>(admin, 'save_property_unit', {
    p_id: null, p_code: randomUUID().slice(0, 8), p_project: project, p_kind: 'flat', p_name_bn: 'ফ্ল্যাট', p_name_en: 'Flat', p_floor: 3, p_area: 1200,
  });
  const list = (id: string, extra: object = {}, user = admin) => db.rpc(user, 'set_unit_listing', {
    p_unit: id, p_published: true, p_sale: 9000000, p_rent: 25000, p_bn: '', p_en: '', ...extra,
  });
  const listed = async () => { const id = await unit(); await list(id); return id; };
  const ask = (user: string, id: string, kind = 'sale', extra: object = {}) => db.rpc<string>(user, 'request_flat', {
    p_unit: id, p_kind: kind, p_price: kind === 'sale' ? 9000000 : 25000, p_note: '', p_agree: true, p_request_key: randomUUID(), ...extra,
  });
  const decide = (id: string, approve = true, reason = '', user = admin) => db.rpc<string>(user, 'decide_flat_request', { p_id: id, p_approve: approve, p_reason: reason });
  const find = async (user: string, id: string) => (await db.rpc<any[]>(user, 'list_flats')).find((x) => x.id === id);

  it('a flat is shown only when it is published with a price and is free', async () => {
    const person = await db.user('landowner', verified);
    const id = await unit();
    expect(await find(person, id)).toBeUndefined();
    await expect(list(id, { p_sale: null, p_rent: null })).rejects.toThrow('listing_price');
    await expect(list(id, { p_sale: 10.001 })).rejects.toThrow('invalid_amount');
    await expect(list(id, { p_bn: 'শুধু বাংলা' })).rejects.toThrow('both_languages');
    for (const user of [person, await db.staff()]) await expect(list(id, {}, user)).rejects.toThrow('access_denied');
    await list(id);
    expect(await find(person, id)).toMatchObject({ sale_price: 9000000, rent_price: 25000, can_buy: true, can_rent: true, requested: false, project_name: null });
    // Only the listing is public, and only through this function.
    expect(await db.as(person, 'select id from public.property_units where id = $1', [id])).toEqual([]);
    const { id: photo } = await db.upload(admin, 'unit_photo', id);
    expect(await db.rpc(person, 'open_file', { p_file: photo })).toContain(id);
    await expect(db.upload(person, 'unit_photo', id)).rejects.toThrow('row-level security');
    await list(id, { p_published: false });
    expect(await find(person, id)).toBeUndefined();
    await expect(db.rpc(person, 'open_file', { p_file: photo })).rejects.toThrow('not_found');
    await expect(ask(person, id)).rejects.toThrow('not_found');
  });

  it('approval makes a draft agreement, nothing is owed yet, and the flat is held', async () => {
    const id = await listed();
    const person = await db.user('landowner', verified);
    const second = await db.user('landowner', verified);
    const key = { p_request_key: randomUUID(), p_note: 'NID 1234567890123' };
    const request = await ask(person, id, 'sale', key);
    expect(await ask(person, id, 'sale', key)).toBe(request);
    expect((await db.sql('select note from public.flat_requests where id = $1', [request]))[0].note).toBe('NID ****0123');
    await expect(ask(person, id, 'rent')).rejects.toThrow('already_exists'); // one open request each
    const other = await ask(second, id, 'rent');
    expect(await db.as(second, 'select id from public.flat_requests')).toEqual([{ id: other }]); // only their own
    expect((await find(person, id)).requested).toBe(true);

    for (const user of [person, await db.staff()]) await expect(decide(request, true, '', user)).rejects.toThrow('access_denied');
    const agreement = await decide(request);
    const [a] = await db.sql<any>('select status, kind, user_id, amount::float8 as amount, installments from public.property_agreements where id = $1', [agreement]);
    expect(a).toMatchObject({ status: 'draft', kind: 'sale', user_id: person, amount: 9000000 });
    expect(a.installments.reduce((sum: number, x: any) => sum + x.amount, 0)).toBe(9000000);
    expect(await db.sql('select 1 from public.payment_dues where user_id = $1', [person])).toEqual([]);
    expect(await db.as(person, 'select id from public.property_agreements')).toEqual([]); // a draft is not shown
    await expect(decide(request)).rejects.toThrow('booking_decided');

    // Nobody else can get the flat while the agreement is being prepared.
    await expect(decide(other)).rejects.toThrow('unit_taken');
    expect(await find(await db.user('landowner'), id)).toBeUndefined();
    await expect(ask(await db.user('landowner', verified), id)).rejects.toThrow('unit_taken');
    await db.rpc(admin, 'end_agreement', { p_id: agreement, p_day: null, p_reason: 'The buyer changed their mind' });
    expect((await find(person, id)).can_buy).toBe(true);
    const rented = await decide(other);
    expect((await db.sql<any>('select kind, amount::float8 as amount, installments from public.property_agreements where id = $1', [rented]))[0])
      .toEqual({ kind: 'rent', amount: 25000, installments: [] });
    await db.upload(admin, 'agreement', rented, null, 'application/pdf');
    await db.rpc(admin, 'activate_agreement', { p_id: rented, p_revision: 1, p_lawyer: '', p_lawyer_no: '', p_legal_date: null });
    expect((await db.sql('select 1 from public.payment_dues where user_id = $1', [second])).length).toBeGreaterThan(0);
  });

  it('checks the price, the legal text, the identity and who is asking', async () => {
    const id = await listed();
    const person = await db.user('landowner', verified);
    await expect(ask(person, id, 'sale', { p_price: 1 })).rejects.toThrow('changed_elsewhere'); // not the price they saw
    await expect(ask(person, id, 'sale', { p_agree: false })).rejects.toThrow('consent_required');
    await expect(ask(person, id, 'gift')).rejects.toThrow('listing_price');
    for (const user of [admin, await db.staff(verified)]) await expect(ask(user, id)).rejects.toThrow('staff_cannot_buy');
    await legal(true);
    // Anyone can apply before the legal text is final, without investing. Nothing can be approved or held until then.
    expect(await find(person, id)).toMatchObject({ can_buy: true, can_rent: true });
    const waiting = await ask(person, id);
    await expect(decide(waiting)).rejects.toThrow('legal_text_not_ready');
    expect((await db.sql('select 1 from public.property_agreements where unit_id = $1', [id])).length).toBe(0);
    expect(await find(await db.user('landowner', verified), id)).toMatchObject({ can_buy: true }); // it is not held for anyone
    await db.rpc(person, 'cancel_flat_request', { p_id: waiting });
    await legal(false);

    const unchecked = await db.user('landowner');
    const early = await ask(unchecked, id, 'rent'); // they can ask first, and finish the identity check later
    await expect(decide(early)).rejects.toThrow('identity_required');
    await expect(decide(early, false)).rejects.toThrow('reason_required');
    await decide(early, false, 'Please finish your identity check');
    const mine = await ask(person, id);
    await expect(db.rpc(unchecked, 'cancel_flat_request', { p_id: mine })).rejects.toThrow('booking_decided');
    await db.rpc(person, 'cancel_flat_request', { p_id: mine });
    await expect(db.as(person, `update public.flat_requests set status = 'approved'`)).rejects.toThrow('permission denied');
  });

  it('limits how many open requests one person can have', async () => {
    const person = await db.user('landowner', verified);
    for (let n = 0; n < 10; n += 1) await ask(person, await listed(), 'rent');
    const last = await listed();
    await expect(ask(person, last, 'rent')).rejects.toThrow('too_many_requests');
  }, 60000);
});

describe('construction steps', () => {
  it('need the signer’s role as well as their name and the date, and cannot be skipped', async () => {
    const id = await db.rpc<string>(admin, 'save_project', { p_id: null, p_name: 'Steps', p_location: '', p_description: '', p_latitude: null, p_longitude: null });
    await db.rpc(admin, 'save_build_plan', { p_project: id, p_revision: null, p_starts: '2026-01-01', p_ends: '2027-12-31', p_status: 'running', p_budget: {}, p_planned: {} });
    const sign = (gate: string, extra: object = {}) => db.rpc(admin, 'sign_build_gate', {
      p_project: id, p_gate: gate, p_day: '2026-01-02', p_signed_by: 'Test Engineer', p_role: 'Lawyer', p_license: 'L-1', p_note: '', p_design: { pile_count: 60, pile_type: 'bored', diameter_m: 0.508, length_m: 19.812, load_test: 'required' }, ...extra,
    });
    for (const gate of ['survey', 'rajuk', 'piling', 'ground_floor']) await expect(sign(gate), gate).rejects.toThrow('gate_order');
    for (const bad of [{ p_role: ' ' }, { p_role: null }, { p_signed_by: '' }]) await expect(sign('papers', bad)).rejects.toThrow('gate_sign_missing');
    await expect(sign('papers', { p_day: null })).rejects.toThrow('invalid_date');
    await sign('papers');
    expect((await db.sql('select signed_by, signed_role, signed_on::text as day from public.build_gate_signs where project_id = $1', [id])))
      .toEqual([{ signed_by: 'Test Engineer', signed_role: 'Lawyer', day: '2026-01-02' }]);
    await expect(db.rpc(admin, 'sign_gate', {})).rejects.toThrow(); // the older function cannot be called
  });
});

describe('one admin, and everyone else is a user', () => {
  it('nobody can be made staff or a second admin, and the admin cannot stop being the admin', async () => {
    const admin = await db.user('super_admin');
    const person = await db.user('landowner');
    const set = (user: string, role: string, active = true) => db.rpc(admin, 'admin_update_user', {
      p_user: user, p_role: role, p_active: active, p_can_pay_online: null, p_can_pay_cash: null, p_threshold: null, p_no_limit: false,
      p_can_verify_cash: null, p_modules: null, p_queues: ['new_applications'],
    });
    await set(person, 'staff');
    expect((await db.sql<any>('select role, queues from public.profiles where id = $1', [person]))[0]).toEqual({ role: 'landowner', queues: [] });
    await expect(set(person, 'super_admin')).rejects.toThrow('one_admin');
    await set(person, 'super_admin', false); // an inactive account can keep the name, but can never sign in as admin
    expect((await db.sql<any>('select role, active from public.profiles where id = $1', [person]))[0]).toEqual({ role: 'super_admin', active: false });
    await expect(set(admin, 'landowner')).rejects.toThrow('own_account');
  });
});
