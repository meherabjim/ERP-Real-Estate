/** Flats, shops and parking: sale instalments, rent and service charges. */
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { addMonths, splitPrice } from '../src/lib/property';
import { TestDb, today } from './helpers';

let db: TestDb;
let admin: string;
let person: string;
let other: string;

const day = (n: number) => new Date(Date.parse(today()) + n * 86400000).toISOString().slice(0, 10);
const monthStart = (n: number) => new Date(Date.UTC(Number(today().slice(0, 4)), Number(today().slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 10);
const daysInMonth = (first: string) => new Date(Date.UTC(Number(first.slice(0, 4)), Number(first.slice(5, 7)), 0)).getUTCDate();

beforeAll(async () => {
  db = await TestDb.create();
  admin = await db.user('super_admin');
  const verified = { phone_verified_at: new Date().toISOString(), nid_verified_at: new Date().toISOString() };
  person = await db.user('tenant', verified);
  other = await db.user('investor', verified);
}, 60000);

const unit = (code = randomUUID().slice(0, 8)) => db.rpc<string>(admin, 'save_property_unit', {
  p_id: null, p_code: code, p_project: null, p_kind: 'flat', p_name_bn: 'ফ্ল্যাট', p_name_en: 'Flat', p_floor: 3, p_area: 1200,
});
const save = (doc: Record<string, unknown>, id: string | null = null, revision: number | null = null, user = admin) =>
  db.rpc<string>(user, 'save_property_agreement', { p_id: id, p_revision: revision, p_doc: doc });
const rent = async (patch: Record<string, unknown> = {}) => save({
  unit_id: await unit(), user_id: person, kind: 'rent', starts_on: monthStart(0), amount: 30000, service_charge: 3000, deposit: 60000, due_day: 10, ...patch,
});
const sale = async (patch: Record<string, unknown> = {}) => save({
  unit_id: await unit(), user_id: person, kind: 'sale', starts_on: today(), amount: 1000000, service_charge: 0,
  installments: [{ due_on: day(1), amount: 400000 }, { due_on: day(40), amount: 600000 }], ...patch,
});
const sign = (id: string) => db.upload(admin, 'agreement', id, null, 'application/pdf');
const activate = async (id: string, lawyer = true, user = admin) => {
  const [row] = await db.sql<{ revision: number }>('select revision from public.property_agreements where id = $1', [id]);
  return db.rpc(user, 'activate_agreement', {
    p_id: id, p_revision: row.revision, p_lawyer: lawyer ? 'Lawyer A' : '', p_lawyer_no: lawyer ? 'B-100' : '', p_legal_date: lawyer ? today() : null,
  });
};
const charges = (id: string) => db.sql<any>(
  `select c.kind, c.period::text as period, d.amount::float8 as amount, d.due_date::text as due, d.module, d.user_id
   from public.property_charges c join public.payment_dues d on d.id = c.due_id where c.agreement_id = $1 order by c.kind, c.period`, [id]);
const end = (id: string, when: string | null = today(), reason = 'The family moved', user = admin) =>
  db.rpc(user, 'end_agreement', { p_id: id, p_day: when, p_reason: reason });

describe('rent', () => {
  it('needs a signed copy and a checked identity, then charges the deposit, rent and service charge', async () => {
    const id = await rent();
    await expect(activate(id, false)).rejects.toThrow('agreement_file_missing');
    await sign(id);
    await activate(id, false);
    expect((await charges(id)).filter((c) => c.kind === 'deposit')).toEqual([expect.objectContaining({ amount: 60000, module: 'property', user_id: person })]);
    expect((await charges(id)).filter((c) => c.kind === 'rent')[0]).toMatchObject({ period: monthStart(0), amount: 30000 });
    expect((await charges(id)).filter((c) => c.kind === 'service')[0]).toMatchObject({ period: monthStart(0), amount: 3000 });
    await expect(activate(id, false)).rejects.toThrow('agreement_locked');

    const unchecked = await rent({ user_id: await db.user('tenant') });
    await sign(unchecked);
    await expect(activate(unchecked, false)).rejects.toThrow('identity_required');
    for (const user of [admin, await db.staff()]) await expect(rent({ user_id: user })).rejects.toThrow('customer_required');
  });

  it('charges each month once, however often the daily job runs', async () => {
    const id = await rent();
    await sign(id);
    await activate(id, false);
    // As if it had been active since three months ago.
    await db.sql(`update public.property_agreements set starts_on = $2::date, activated_at = $2::timestamptz + interval '12 hours' where id = $1`, [id, monthStart(-3)]);
    const before = (await charges(id)).length;
    expect(await db.service('run_property_jobs')).toBeGreaterThanOrEqual(6); // rent and service charge for three months
    const after = await charges(id);
    expect(after.length).toBe(before + 6);
    expect(after.filter((c) => c.kind === 'rent').map((c) => c.period).slice(0, 4)).toEqual([monthStart(-3), monthStart(-2), monthStart(-1), monthStart(0)]);
    expect(after.filter((c) => c.kind === 'rent').every((c) => c.amount === 30000)).toBe(true);
    expect(await db.service('run_property_jobs')).toBe(0);
    expect(await charges(id)).toEqual(after);
    await expect(db.sql('delete from public.property_charges')).rejects.toThrow('append_only');
    await expect(db.rpc(admin, 'run_property_jobs')).rejects.toThrow('permission denied');
  });

  it('charges part of a month by the day, and never charges months before it became active', async () => {
    const start = `${monthStart(0).slice(0, 8)}11`;
    const id = await rent({ starts_on: start, ends_on: `${monthStart(0).slice(0, 8)}20`, deposit: 0 });
    await sign(id);
    await activate(id, false);
    const total = daysInMonth(monthStart(0));
    expect(await charges(id)).toEqual([
      expect.objectContaining({ kind: 'rent', amount: Math.round((30000 * 10 / total) * 100) / 100 }),
      expect.objectContaining({ kind: 'service', amount: Math.round((3000 * 10 / total) * 100) / 100 }),
    ]);
    // The agreement started a year ago, but it was only added to the website today.
    const old = await rent({ starts_on: monthStart(-12), deposit: 0, service_charge: 0 });
    await sign(old);
    await activate(old, false);
    const list = await charges(old);
    expect(list[0]).toMatchObject({ period: monthStart(0), amount: 30000 });
    expect(list.every((c) => c.due >= today())).toBe(true);
  });

  it('still charges every month up to the end, even if the daily job never ran', async () => {
    const id = await rent({ deposit: 0, service_charge: 0 });
    await sign(id);
    await activate(id, false);
    await db.sql(`update public.property_agreements set starts_on = $2::date, activated_at = $2::timestamptz + interval '12 hours' where id = $1`, [id, monthStart(-2)]);
    await end(id, `${monthStart(-1).slice(0, 8)}10`);
    const list = (await charges(id)).filter((c) => c.period < monthStart(0));
    expect(list.map((c) => [c.period, c.amount])).toEqual([
      [monthStart(-2), 30000], [monthStart(-1), Math.round((300000 / daysInMonth(monthStart(-1))) * 100) / 100],
    ]);
  });

  it('stops when the agreement ends, and the unit is free again', async () => {
    const place = await unit();
    const id = await rent({ unit_id: place });
    await sign(id);
    await activate(id, false);
    const second = await rent({ unit_id: place, user_id: other });
    await sign(second);
    await expect(activate(second, false)).rejects.toThrow('unit_taken');
    await expect(end(id, today(), '')).rejects.toThrow('reason_required');
    await expect(end(id, day(1))).rejects.toThrow('invalid_date');
    await expect(end(id, today(), 'The family moved', person)).rejects.toThrow('access_denied');
    await end(id);
    const before = await charges(id);
    await db.service('run_property_jobs');
    expect(await charges(id)).toEqual(before);
    await activate(second, false);
    await expect(end(id)).rejects.toThrow('agreement_locked');
    await expect(db.rpc(admin, 'save_property_unit', {
      p_id: place, p_code: 'NEW', p_project: null, p_kind: 'shop', p_name_bn: 'দোকান', p_name_en: 'Shop', p_floor: 1, p_area: 10,
    })).rejects.toThrow('unit_in_use');
  });
});

describe('sales', () => {
  it('stay closed until a lawyer has finalised the legal text, then need a lawyer’s review', async () => {
    const id = await sale();
    await sign(id);
    await expect(activate(id)).rejects.toThrow('legal_text_not_ready');
    await db.sql('update public.legal_documents set is_placeholder = false');
    await expect(activate(id, false)).rejects.toThrow('lawyer_required');
    await activate(id);
    expect(await charges(id)).toEqual([
      expect.objectContaining({ kind: 'installment', period: day(1), due: day(1), amount: 400000 }),
      expect.objectContaining({ kind: 'installment', period: day(40), due: day(40), amount: 600000 }),
    ]);
  });

  it('have instalments that add up to exactly the price', async () => {
    for (const installments of [
      [], [{ due_on: day(1), amount: 999999.99 }], [{ due_on: day(1), amount: 1000000.01 }], [{ due_on: day(-1), amount: 1000000 }],
      [{ due_on: day(1), amount: 500000 }, { due_on: day(1), amount: 500000 }], [{ due_on: day(1), amount: 1500000 }, { due_on: day(2), amount: -500000 }],
      [{ amount: 1000000 }], [{ due_on: day(1) }], {}, [{ due_on: day(1), amount: 333333.333 }, { due_on: day(2), amount: 666666.667 }],
    ]) await expect(sale({ installments }), JSON.stringify(installments)).rejects.toThrow('installments_wrong');
    await expect(rent({ installments: [{ due_on: day(1), amount: 5 }] })).rejects.toThrow('installments_wrong');
  });

  it('cannot be changed once signed, or cancelled while any money is still held', async () => {
    const id = await sale({ user_id: other });
    const doc = async () => ({ unit_id: await unit(), user_id: other, kind: 'sale', starts_on: today(), amount: 5, installments: [{ due_on: day(1), amount: 5 }] });
    await expect(save(await doc(), id, 99)).rejects.toThrow('changed_elsewhere');
    await save(await doc(), id, 1);
    await sign(id);
    await expect(save(await doc(), id, 2)).rejects.toThrow('agreement_signed');
    await activate(id);
    await expect(save(await doc(), id, 3)).rejects.toThrow('agreement_locked');
    await expect(db.upload(admin, 'agreement', id)).rejects.toThrow('row-level security'); // the signed copy cannot be replaced

    const [{ due_id: due }] = await db.sql<{ due_id: string }>('select due_id from public.property_charges where agreement_id = $1', [id]);
    await expect(end(id)).rejects.toThrow('agreement_has_money');
    const payment = await db.pay(other, due, 'cash', 5);
    await expect(end(id)).rejects.toThrow('agreement_has_money');
    await db.rpc(admin, 'verify_cash_payment', { p_id: payment, p_receipt_no: randomUUID() });
    await expect(end(id)).rejects.toThrow('agreement_has_money');
    // A full refund and a waiver together clear all the money, so now it can be cancelled.
    await db.rpc(admin, 'refund_payment', { p_id: payment, p_amount: 5, p_reason: 'The sale was cancelled', p_request_key: randomUUID() });
    await expect(end(id)).rejects.toThrow('agreement_has_money');
    await db.rpc(admin, 'waive_due', { p_due: due, p_reason: 'The sale was cancelled' });
    await end(id);
    expect(await db.sql('select status from public.property_agreements where id = $1', [id])).toEqual([{ status: 'cancelled' }]);
  });

  it('can be cancelled before any money is paid, after its charges are waived', async () => {
    const id = await sale();
    await sign(id);
    await activate(id);
    for (const { due_id: due } of await db.sql<{ due_id: string }>('select due_id from public.property_charges where agreement_id = $1', [id])) {
      await db.rpc(admin, 'waive_due', { p_due: due, p_reason: 'The sale was cancelled' });
    }
    await end(id);
    expect(await db.sql('select status from public.property_agreements where id = $1', [id])).toEqual([{ status: 'cancelled' }]);
  });
});

describe('who can see and do what', () => {
  it('people see only their own agreements, and never drafts', async () => {
    const mine = await rent();
    for (const table of ['property_agreements', 'property_units', 'property_charges']) {
      expect((await db.as(person, `select * from public.${table}`)).some((r: any) => r.id === mine || r.agreement_id === mine), table).toBe(false);
    }
    const { id: file } = await sign(mine);
    await expect(db.rpc(person, 'open_file', { p_file: file })).rejects.toThrow('not_found');
    await activate(mine, false);
    expect(await db.rpc(person, 'open_file', { p_file: file })).toContain(mine);
    expect(await db.as(person, 'select id from public.property_agreements where id = $1', [mine])).toEqual([{ id: mine }]);
    for (const user of [other, await db.staff(), await db.user('landowner')]) {
      expect(await db.as(user, 'select id from public.property_agreements where id = $1', [mine])).toEqual([]);
      expect(await db.as(user, 'select due_id from public.property_charges where agreement_id = $1', [mine])).toEqual([]);
      await expect(db.rpc(user, 'open_file', { p_file: file })).rejects.toThrow('not_found');
    }
    const dues = (await db.rpc<any[]>(person, 'list_dues')).filter((d) => d.module === 'property');
    expect(dues.length).toBeGreaterThan(0);
    expect(dues.every((d) => d.user_id === person)).toBe(true);
  });

  it('only admins manage units and agreements', async () => {
    const place = await unit();
    for (const user of [person, await db.staff()]) {
      await expect(save({ unit_id: place, user_id: user, kind: 'rent', starts_on: today(), amount: 1 }, null, null, user)).rejects.toThrow('access_denied');
      await expect(db.rpc(user, 'save_property_unit', { p_id: null, p_code: 'x', p_project: null, p_kind: 'flat', p_name_bn: 'ক খ', p_name_en: 'ab', p_floor: 1, p_area: 1 })).rejects.toThrow('access_denied');
      await expect(db.as(user, `update public.property_agreements set amount = 1`)).rejects.toThrow('permission denied');
    }
    await expect(unit('SAME')).resolves.toBeTruthy();
    await expect(unit('SAME')).rejects.toThrow('duplicate key');
    expect((await db.rpc(await db.user('landowner'), 'my_profile')).modules).toContain('property');
  });
});

describe('equal instalments', () => {
  it('always add up to exactly the price, for 3,000 random plans', () => {
    let seed = 7;
    const random = (max: number) => { seed = (seed * 1664525 + 1013904223) % 4294967296; return Math.floor((seed / 4294967296) * max); };
    for (let n = 0; n < 3000; n += 1) {
      const price = 100000 + random(5000000000);   // in paisa
      const first = random(2) ? random(price / 2) : 0;
      const count = 1 + random(239);
      const list = splitPrice(price / 100, first / 100, '2027-01-31', count);
      expect(list).toHaveLength(count + (first ? 1 : 0));
      expect(list.reduce((sum, x) => sum + Math.round(x.amount * 100), 0)).toBe(price);
      expect(new Set(list.map((x) => x.due_on)).size).toBe(list.length);
      expect(list.every((x) => x.amount > 0 && Math.abs(x.amount * 100 - Math.round(x.amount * 100)) < 1e-4)).toBe(true);
    }
  });

  it('refuse impossible plans, and use the last day of shorter months', () => {
    for (const [price, first, count] of [[100, 150, 5], [100, 100, 5], [100, 50, 0], [0, 0, 5], [100, -5, 5], [100, 0, 2.5], [0.02, 0, 5]]) {
      expect(splitPrice(price, first, '2027-01-31', count), `${price} ${first} ${count}`).toEqual([]);
    }
    expect(splitPrice(100, 100, '2027-01-31', 0)).toEqual([{ due_on: '2027-01-31', amount: 100 }]);
    expect([0, 1, 2, 13, 11].map((n) => addMonths('2027-01-31', n))).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2028-02-29', '2027-12-31']);
  });
});
