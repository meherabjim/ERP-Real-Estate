/** Running a construction project: steps, purchases, stock, work, payments, closed months and reports. */
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { TestDb, today } from './helpers';

let db: TestDb;
let admin: string;
let staff: string;
let other: string;
let customer: string;

beforeAll(async () => {
  db = await TestDb.create();
  admin = await db.user('super_admin');
  staff = await db.staff({ modules: ['land', 'construction'] });
  other = await db.staff({ modules: ['land', 'construction'] });
  customer = await db.user('investor');
}, 60000);

const GATES = ['papers', 'survey', 'soil_test', 'architect', 'settlement', 'structure', 'rajuk', 'site_ready', 'piling', 'ground_floor'];

/** A project managed from 1 January 2022 to 31 December 2025. `gates` is how many steps are signed. */
async function project(gates = 10) {
  const id = await db.rpc<string>(admin, 'save_project', {
    p_id: null, p_name: 'ভবন', p_location: '', p_description: '', p_latitude: null, p_longitude: null, p_name_en: 'Building',
  });
  await db.rpc(admin, 'save_build_plan', {
    p_project: id, p_revision: null, p_starts: '2022-01-01', p_ends: '2025-12-31', p_status: 'running',
    p_budget: { material: 1000000, labour: 500000 }, p_planned: { cement: 5000 },
  });
  await db.rpc(admin, 'set_build_team', { p_project: id, p_users: [staff] });
  for (const gate of GATES.slice(0, gates)) await sign(id, gate, '2022-01-01');
  const stages = await db.sql<{ id: string; needs_gate: string }>('select id, needs_gate from public.build_stages where project_id = $1 order by sort', [id]);
  return { id, stages: stages.map((s) => s.id) };
}
/** A made-up pile design, which step 6 must include. */
const DESIGN = { pile_count: 60, pile_type: 'bored', diameter_m: 0.508, length_m: 19.812, load_test: 'required' };
const sign = (id: string, gate: string, day: string, user = admin) => db.rpc(user, 'sign_build_gate', {
  p_project: id, p_gate: gate, p_day: day, p_signed_by: 'Engineer A', p_role: 'Structural engineer', p_license: 'L-100', p_note: '', p_design: DESIGN,
});
const buy = (id: string, day: string, item: string, quantity: number, price: number, extra: Record<string, unknown> = {}, user = staff) =>
  db.rpc<string>(user, 'add_build_cost', {
    p_project: id, p_day: day, p_item: item, p_quantity: quantity, p_unit_price: price, p_stage: null, p_supplier: null,
    p_invoice: '', p_note: '', p_paid_now: 0, p_paid_by: 'cash', p_request_key: randomUUID(), ...extra,
  });
const use = (id: string, day: string, item: string, quantity: number, stage: string, extra: Record<string, unknown> = {}, user = staff) =>
  db.rpc<string>(user, 'add_build_usage', {
    p_project: id, p_day: day, p_item: item, p_quantity: quantity, p_stage: stage, p_note: '', p_request_key: randomUUID(), ...extra,
  });
const write = (id: string, day: string, stage: string | null, progress: number | null, user = staff, extra: Record<string, unknown> = {}) =>
  db.rpc<string>(user, 'add_build_diary', {
    p_project: id, p_day: day, p_stage: stage, p_body: 'ঢালাই শেষ', p_body_en: 'Casting finished', p_workers: 10, p_progress: progress,
    p_request_key: randomUUID(), ...extra,
  });
const reverse = (kind: string, id: string, reason = 'Typed wrongly', user = admin) =>
  db.rpc(user, 'reverse_build_entry', { p_kind: kind, p_id: id, p_reason: reason });
const close = (id: string, month: string, user = admin) => db.rpc(user, 'close_build_month', { p_project: id, p_month: month });
const report = (id: string, from: string, to: string, user = staff) => db.rpc<any>(user, 'build_report', { p_project: id, p_from: from, p_to: to });
const item = (r: any, key: string) => r.items.find((x: any) => x.key === key);
const supplier = (name = `Supplier ${randomUUID()}`, user = staff) => db.rpc<string>(user, 'save_supplier', { p_id: null, p_name: name, p_name_en: '' });

describe('the ten steps', () => {
  it('are signed in order, by an admin, with a name and number, and never changed', async () => {
    const { id } = await project(0);
    for (const gate of GATES.slice(1)) await expect(sign(id, gate, '2022-01-05'), gate).rejects.toThrow('gate_order');
    await expect(sign(id, 'papers', '2022-01-05', staff)).rejects.toThrow('access_denied');
    await expect(sign(id, 'other', '2022-01-05')).rejects.toThrow('invalid_value');
    await expect(sign(id, 'papers', '2999-01-01')).rejects.toThrow('invalid_date');
    await expect(db.rpc(admin, 'sign_build_gate', { p_project: id, p_gate: 'papers', p_day: '2022-01-05', p_signed_by: 'A', p_role: 'Engineer', p_license: '', p_note: '' }))
      .rejects.toThrow('gate_sign_missing');
    await sign(id, 'papers', '2022-01-05');
    await expect(sign(id, 'papers', '2022-01-06')).rejects.toThrow('append_only');
    await expect(sign(id, 'survey', '2022-01-04')).rejects.toThrow('gate_order'); // before the step it follows
    await sign(id, 'survey', '2022-01-05');
    await expect(db.sql(`update public.build_gate_signs set signed_by = 'Someone'`)).rejects.toThrow('append_only');
    await expect(db.sql('delete from public.build_gate_signs')).rejects.toThrow('append_only');
  });

  it('step 6 must record the pile design from the structural engineer; the other steps keep none', async () => {
    const { id } = await project(5);
    const six = (design: unknown) => db.rpc(admin, 'sign_build_gate', {
      p_project: id, p_gate: 'structure', p_day: '2022-01-05', p_signed_by: 'Engineer A', p_role: 'Structural engineer', p_license: 'L-100', p_note: '', p_design: design,
    });
    for (const design of [null, {}, { ...DESIGN, pile_count: 0 }, { ...DESIGN, pile_count: 2.5 }, { ...DESIGN, pile_type: 'steel' }, { ...DESIGN, diameter_m: 0.1 },
      { ...DESIGN, diameter_m: 3 }, { ...DESIGN, length_m: 1 }, { ...DESIGN, load_test: 'maybe' }, { ...DESIGN, diameter_m: '1; drop table x' },
      { ...DESIGN, floors: 0 }, { ...DESIGN, floors: 41 }, { ...DESIGN, floors: 2.5 }, { ...DESIGN, floors: 'ten' }, { ...DESIGN, floors: '' }]) {
      await expect(six(design), JSON.stringify(design)).rejects.toThrow('design_required');
    }
    await expect(six({ ...DESIGN, load_test: 'not_required' })).rejects.toThrow('reason_required');
    await six({ ...DESIGN, pile_count: '72', diameter_m: 0.6096, load_test: 'not_required', load_test_reason: 'Engineer decided, call 01712345678 for details', floors: '10' });
    const [row] = await db.sql<any>(`select design from public.build_gate_signs where project_id = $1 and gate = 'structure'`, [id]);
    // The floors the design is for are kept, so an estimate for other floors does not reuse it.
    expect(row.design).toMatchObject({ pile_count: 72, pile_type: 'bored', diameter_m: 0.61, length_m: 19.81, load_test: 'not_required', floors: 10 });
    expect(row.design.load_test_reason).not.toContain('01712345678'); // masked like every other reason
    expect((await db.sql<any>(`select design from public.build_gate_signs where project_id = $1 and gate = 'papers'`, [id]))[0].design).toBe(null);
    await expect(db.sql(`update public.build_gate_signs set design = '{}' where project_id = $1`, [id])).rejects.toThrow('append_only');
    // Older callers can still sign without the floors; the design then says its floors are not known.
    const other = (await project(6)).id;
    const [old] = await db.sql<any>(`select design from public.build_gate_signs where project_id = $1 and gate = 'structure'`, [other]);
    expect(old.design).toMatchObject({ pile_count: 60, floors: null });
  });

  it('building work waits for the right step, but materials and fees can be bought before', async () => {
    const { id, stages } = await project(6); // RAJUK approval is not signed yet
    await buy(id, '2022-02-01', 'cement', 100, 500);
    await buy(id, '2022-02-01', 'approvals', 1, 50000);
    await write(id, '2022-02-01', null, null); // a meeting
    for (const stage of stages) {
      await expect(use(id, '2022-02-01', 'cement', 1, stage)).rejects.toThrow('gate_missing');
      await expect(write(id, '2022-02-01', stage, 5)).rejects.toThrow('gate_missing');
      await expect(buy(id, '2022-02-01', 'mistri', 5, 900, { p_stage: stage })).rejects.toThrow('gate_missing');
      await expect(buy(id, '2022-02-01', 'mixer', 1, 900, { p_stage: stage })).rejects.toThrow('gate_missing');
    }
    await expect(buy(id, '2022-02-01', 'mistri', 5, 900)).rejects.toThrow('stage_required');
    await expect(write(id, '2022-02-01', null, 5)).rejects.toThrow('stage_required');

    await sign(id, 'rajuk', '2022-03-01');
    await use(id, '2022-03-01', 'cement', 1, stages[0]);
    await expect(use(id, '2022-02-28', 'cement', 1, stages[0])).rejects.toThrow('gate_missing'); // the day before it was signed
    await expect(use(id, '2022-03-01', 'cement', 1, stages[1])).rejects.toThrow('gate_missing'); // piling needs the site to be ready
    await sign(id, 'site_ready', '2022-03-10');
    await use(id, '2022-03-10', 'cement', 1, stages[1]);
    await expect(use(id, '2022-03-10', 'cement', 1, stages[3])).rejects.toThrow('gate_missing');
  });

  it('cannot be avoided by changing the stage afterwards', async () => {
    const { id, stages } = await project(8);
    await buy(id, '2022-02-01', 'cement', 100, 500);
    await use(id, '2022-02-02', 'cement', 1, stages[1]);
    const change = (stage: string, gate: string) => db.rpc(admin, 'save_build_stage', {
      p_id: stage, p_project: id, p_name_bn: 'পাইলিং', p_name_en: 'Piling', p_gate: gate, p_weight: 14, p_starts: '2022-01-01', p_ends: '2022-06-01', p_sort: 20,
    });
    await expect(change(stages[1], 'rajuk')).rejects.toThrow('stage_in_use');
    await expect(change(stages[1], 'papers')).rejects.toThrow();
    await change(stages[1], 'site_ready');
    const { stages: elsewhere } = await project(10);
    await expect(use(id, '2022-02-02', 'cement', 1, elsewhere[0])).rejects.toThrow('stage_required');
  });
});

describe('stock', () => {
  it('never goes below zero on any day, even when entries are added late', async () => {
    const { id, stages: [stage] } = await project();
    await buy(id, '2022-02-10', 'cement', 100, 500);
    await expect(use(id, '2022-02-09', 'cement', 1, stage)).rejects.toThrow('stock_short'); // before it was bought
    await expect(use(id, '2022-02-10', 'cement', 100.001, stage)).rejects.toThrow('stock_short');
    await use(id, '2022-02-10', 'cement', 60, stage); // the day it was bought
    await use(id, '2022-03-01', 'cement', 40, stage);
    await expect(use(id, '2022-02-20', 'cement', 1, stage)).rejects.toThrow('stock_short'); // it would run out on 1 March
    await buy(id, '2022-03-05', 'cement', 10, 520);
    await expect(use(id, '2022-02-20', 'cement', 1, stage)).rejects.toThrow('stock_short');
    await use(id, '2022-03-05', 'cement', 10, stage);
    await expect(use(id, '2022-03-06', 'sand', 1, stage)).rejects.toThrow('stock_short');
    for (const key of ['mistri', 'mixer', 'nothing']) await expect(use(id, '2022-03-06', key, 1, stage)).rejects.toThrow('item_required');
  });

  it('material from one project cannot be used in another', async () => {
    const one = await project();
    const two = await project();
    await buy(one.id, '2022-02-10', 'cement', 100, 500);
    await expect(use(two.id, '2022-02-11', 'cement', 1, two.stages[0])).rejects.toThrow('stock_short');
  });

  it('a purchase cannot be reversed after its material has been used', async () => {
    const { id, stages: [stage] } = await project();
    const bought = await buy(id, '2022-02-10', 'steel', 500, 95);
    const used = await use(id, '2022-02-12', 'steel', 1, stage);
    await expect(reverse('cost', bought)).rejects.toThrow('stock_short');
    await reverse('usage', used);
    await reverse('cost', bought);
    expect(item(await report(id, '2022-01-01', '2022-12-31'), 'steel')).toMatchObject({ bought: 0, used: 0, closing: 0, cost: 0 });
  });
});

describe('entries', () => {
  it('refuse wrong amounts, dates and items', async () => {
    const { id, stages: [stage] } = await project();
    for (const [quantity, price, code] of [[0, 1, 'invalid_quantity'], [-1, 1, 'invalid_quantity'], [1.0001, 1, 'invalid_quantity'],
      [1, -1, 'invalid_amount'], [1, 1.001, 'invalid_amount'], [NaN, 1, 'invalid_quantity'], [1, NaN, 'invalid_amount']] as const) {
      await expect(buy(id, '2022-02-01', 'cement', quantity, price), `${quantity} ${price}`).rejects.toThrow(code);
    }
    for (const day of ['2999-01-01', '1999-12-31', null as unknown as string]) await expect(buy(id, day, 'cement', 1, 1)).rejects.toThrow('invalid_date');
    await buy(id, today(), 'cement', 1, 1);
    await expect(buy(id, '2022-02-01', 'nothing', 1, 1)).rejects.toThrow('item_required');
    for (const progress of [-1, 101]) await expect(write(id, '2022-02-01', stage, progress)).rejects.toThrow('check constraint');
    await expect(write(id, '2022-02-01', stage, 1, staff, { p_body: ' ' })).rejects.toThrow('diary_required');
  });

  it('pressing save twice creates one entry and one payment', async () => {
    const { id, stages: [stage] } = await project();
    const from = await supplier();
    const key = { p_request_key: randomUUID() };
    const first = await buy(id, '2022-02-01', 'cement', 10, 500, { ...key, p_supplier: from, p_paid_now: 2000 });
    expect(await buy(id, '2022-02-01', 'cement', 10, 500, { ...key, p_supplier: from, p_paid_now: 2000 })).toBe(first);
    const usage = { p_request_key: randomUUID() };
    expect(await use(id, '2022-02-01', 'cement', 1, stage, usage)).toBe(await use(id, '2022-02-01', 'cement', 1, stage, usage));
    const r = await report(id, '2022-01-01', '2022-12-31');
    expect(r.totals).toMatchObject({ spent: 5000, paid: 2000 });
    expect(item(r, 'cement')).toMatchObject({ bought: 10, used: 1, closing: 9 });
    expect(r.suppliers).toEqual([expect.objectContaining({ id: from, bills: 5000, paid: 2000, balance: 3000 })]);
  });

  it('cannot be changed or deleted, and are reversed once, by an admin, with a reason', async () => {
    const { id, stages: [stage] } = await project();
    const from = await supplier();
    const cost = await buy(id, '2022-02-01', 'cement', 10, 500, { p_supplier: from });
    const payment = await db.rpc<string>(staff, 'add_supplier_payment', {
      p_project: id, p_supplier: from, p_day: '2022-02-02', p_amount: 1000, p_paid_by: 'bank', p_reference: 'TRX1', p_note: '', p_request_key: randomUUID(),
    });
    const diary = await write(id, '2022-02-01', stage, 50);
    for (const table of ['build_costs', 'build_usage', 'supplier_payments']) {
      await expect(db.sql(`update public.${table} set note = 'x'`), table).rejects.toThrow('append_only');
      await expect(db.sql(`delete from public.${table}`), table).rejects.toThrow('append_only');
      await expect(db.as(admin, `delete from public.${table}`), table).rejects.toThrow('permission denied');
    }
    await expect(db.sql(`update public.build_diary set body = 'Something else' where id = $1`, [diary])).rejects.toThrow('append_only');
    await expect(db.sql('delete from public.build_diary where id = $1', [diary])).rejects.toThrow('append_only');
    for (const [kind, entry] of [['cost', cost], ['payment', payment], ['diary', diary]]) {
      await expect(reverse(kind, entry, 'Typed wrongly', staff), kind).rejects.toThrow('access_denied');
      await expect(reverse(kind, entry, ''), kind).rejects.toThrow('reason_required');
      await reverse(kind, entry);
      await expect(reverse(kind, entry), kind).rejects.toThrow(/append_only|not_found/);
    }
    await expect(reverse('other', cost)).rejects.toThrow('not_found');
    const [opposite] = await db.sql<{ id: string }>('select id from public.build_costs where reverses = $1', [cost]);
    await expect(reverse('cost', opposite.id)).rejects.toThrow('not_found');
    const r = await report(id, '2022-01-01', '2022-12-31');
    expect(r.totals).toMatchObject({ spent: 0, paid: 0, progress: 0 });
    expect(r.diary).toEqual([]);
    expect((await db.rpc(staff, 'build_entries', { p_project: id, p_from: '2022-01-01', p_to: '2022-12-31' })).costs).toHaveLength(2);
  });

  it('an item that has been used keeps its unit and category', async () => {
    const { id } = await project();
    await buy(id, '2022-02-01', 'paint', 10, 500);
    const set = (key: string, change: string) => db.as(admin, `update public.build_items set ${change} where key = '${key}' returning key`);
    await expect(set('paint', `unit_en = 'kg'`)).rejects.toThrow('item_in_use');
    await expect(set('paint', `category = 'other'`)).rejects.toThrow('item_in_use');
    await expect(set('tiles', `unit_en = 'boxes'`)).rejects.toThrow('item_in_use'); // compared with the estimate
    expect(await set('paint', `label_en = 'Wall paint'`)).toHaveLength(1);
    expect(await db.as(staff, `update public.build_items set label_en = 'x' returning key`)).toEqual([]);
  });
});

describe('closed months', () => {
  it('can never change, and later corrections go into an open month', async () => {
    const { id, stages: [stage] } = await project();
    const wrong = await buy(id, '2022-02-10', 'bricks', 1000, 12);
    const diary = await write(id, '2022-02-11', stage, 20);
    await expect(close(id, '2022-02-01', staff)).rejects.toThrow('access_denied');
    await expect(close(id, today())).rejects.toThrow('month_not_over');
    await close(id, '2022-02-15');
    await expect(close(id, '2022-02-01')).rejects.toThrow('month_closed');
    const february = await report(id, '2022-02-01', '2022-02-28');

    for (const day of ['2022-02-28', '2022-01-31']) {
      await expect(buy(id, day, 'bricks', 1, 12)).rejects.toThrow('month_closed');
      await expect(use(id, day, 'bricks', 1, stage)).rejects.toThrow('month_closed');
      await expect(write(id, day, stage, 30)).rejects.toThrow('month_closed');
    }
    await expect(reverse('diary', diary)).rejects.toThrow('month_closed');
    await reverse('cost', wrong);
    await buy(id, '2022-03-01', 'bricks', 900, 12);
    await write(id, '2022-03-02', stage, 60);
    const [opposite] = await db.sql<{ day: string }>('select day::text as day from public.build_costs where reverses = $1', [wrong]);
    expect(opposite.day).toBe(today());
    // Changing how much each stage counts would also change old progress.
    await expect(db.rpc(admin, 'save_build_stage', {
      p_id: stage, p_project: id, p_name_bn: 'সাইট', p_name_en: 'Site', p_gate: 'rajuk', p_weight: 50, p_starts: '2022-01-01', p_ends: '2022-06-01', p_sort: 10,
    })).rejects.toThrow('month_closed');
    await expect(db.rpc(admin, 'save_build_stage', {
      p_id: null, p_project: id, p_name_bn: 'নতুন', p_name_en: 'New', p_gate: 'rajuk', p_weight: 5, p_starts: '2022-01-01', p_ends: '2022-06-01', p_sort: 10,
    })).rejects.toThrow('month_closed');
    expect(await report(id, '2022-02-01', '2022-02-28')).toEqual(february);
    expect((await report(id, '2022-01-01', today())).totals.spent).toBe(900 * 12);
  });
});

describe('reports', () => {
  it('four years of monthly reports add up to the yearly and final reports', async () => {
    const { id, stages } = await project();
    const from = await supplier();
    const expected = { spent: 0, paid: 0, cement: 0, used: 0, people: 0 };
    const month = (n: number) => `${2022 + Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;
    for (let n = 0; n < 48; n += 1) {
      const bags = 100 + ((n * 37) % 50);
      const price = 500 + n;
      const paid = 20000 + n * 10;
      const bagsUsed = 80 + ((n * 13) % 20);
      const people = 30 + (n % 7);
      await buy(id, `${month(n)}-05`, 'cement', bags, price, { p_supplier: from, p_paid_now: paid, p_stage: stages[n % 8] });
      await buy(id, `${month(n)}-20`, 'mistri', people, 900.5, { p_stage: stages[n % 8] });
      await use(id, `${month(n)}-25`, 'cement', bagsUsed, stages[n % 8]);
      await write(id, `${month(n)}-28`, stages[n % 8], Math.min(100, (Math.floor(n / 8) + 1) * 17));
      expected.spent += bags * price + people * 900.5;
      expected.paid += paid + people * 900.5;
      expected.cement += bags; expected.used += bagsUsed; expected.people += people;
    }
    const final = await report(id, '2022-01-01', '2025-12-31');
    expect(final.totals).toMatchObject({ spent: expected.spent, spent_all: expected.spent, paid: expected.paid, person_days: expected.people, progress: 100 });
    expect(item(final, 'cement')).toMatchObject({
      planned: 5000, opening: 0, bought: expected.cement, used: expected.used, closing: expected.cement - expected.used,
    });
    expect(final.suppliers[0].balance).toBeCloseTo(expected.spent - expected.paid, 2);
    expect(final.months).toHaveLength(48);
    expect(final.diary).toHaveLength(48);
    expect(final.categories.find((c: any) => c.category === 'material')).toMatchObject({ budget: 1000000 });
    expect(final.categories.reduce((a: number, c: any) => a + c.spent, 0)).toBeCloseTo(final.totals.spent, 2);
    expect(final.stages.reduce((a: number, s: any) => a + s.spent, 0)).toBeCloseTo(final.totals.spent, 2);
    expect(final.items.reduce((a: number, x: any) => a + x.cost, 0)).toBeCloseTo(final.totals.spent, 2);

    const sum = { spent: 0, paid: 0, bought: 0, used: 0 };
    let closing = 0; let balance = 0; let progress = 0;
    for (let n = 0; n < 48; n += 1) {
      const end = new Date(Date.UTC(2022 + Math.floor(n / 12), (n % 12) + 1, 0)).toISOString().slice(0, 10);
      const r = await report(id, `${month(n)}-01`, end);
      // Each month starts exactly where the last one ended.
      expect(item(r, 'cement').opening).toBeCloseTo(closing, 3);
      expect(r.suppliers[0].opening).toBeCloseTo(balance, 2);
      expect(r.totals.progress_before).toBe(progress);
      expect(r.months).toHaveLength(1);
      closing = item(r, 'cement').closing; balance = r.suppliers[0].balance; progress = r.totals.progress;
      sum.spent += r.totals.spent; sum.paid += r.totals.paid; sum.bought += item(r, 'cement').bought; sum.used += item(r, 'cement').used;
    }
    expect(sum.spent).toBeCloseTo(final.totals.spent, 2);
    expect(sum.paid).toBeCloseTo(final.totals.paid, 2);
    expect([sum.bought, sum.used]).toEqual([expected.cement, expected.used]);
    expect(progress).toBe(100);
    const years = await Promise.all([2022, 2023, 2024, 2025].map((y) => report(id, `${y}-01-01`, `${y}-12-31`)));
    expect(years.reduce((a, r) => a + r.totals.spent, 0)).toBeCloseTo(final.totals.spent, 2);
    await expect(report(id, '2022-02-01', '2022-01-01')).rejects.toThrow('invalid_date');
  }, 60000);

  it('a project can finish only when every stage is done, and then no more work is added', async () => {
    const { id, stages } = await project();
    const plan = async (status: string) => {
      const [{ revision }] = await db.sql<{ revision: number }>('select revision from public.build_plans where project_id = $1', [id]);
      return db.rpc(admin, 'save_build_plan', {
        p_project: id, p_revision: revision, p_starts: '2022-01-01', p_ends: '2025-12-31', p_status: status, p_budget: {}, p_planned: {},
      });
    };
    for (const stage of stages.slice(1)) await write(id, '2022-05-01', stage, 100);
    await write(id, '2022-05-01', stages[0], 100);
    await write(id, '2022-05-02', stages[0], 99); // a later check found unfinished work
    await expect(plan('finished')).rejects.toThrow('build_not_finished');
    await write(id, '2022-05-03', stages[0], 100);
    await plan('finished');
    await expect(write(id, '2022-05-04', stages[0], 100)).rejects.toThrow('build_not_running');
    await buy(id, '2022-05-04', 'transport', 1, 5000); // final bills can still arrive
    await plan('paused');
    await expect(buy(id, '2022-05-05', 'mistri', 1, 900, { p_stage: stages[0] })).rejects.toThrow('build_not_running');
    await expect(db.rpc(admin, 'save_build_plan', {
      p_project: id, p_revision: 1, p_starts: '2022-01-01', p_ends: '2025-12-31', p_status: 'running', p_budget: {}, p_planned: {},
    })).rejects.toThrow('changed_elsewhere');
  });

  it('the plan refuses wrong budgets, quantities and dates', async () => {
    const { id } = await project();
    const save = (patch: Record<string, unknown>) => db.rpc(admin, 'save_build_plan', {
      p_project: id, p_revision: 1, p_starts: '2022-01-01', p_ends: '2025-12-31', p_status: 'running', p_budget: {}, p_planned: {}, ...patch,
    });
    for (const bad of [{ p_budget: { other_thing: 1 } }, { p_budget: { material: -1 } }, { p_budget: { material: '5' } }, { p_budget: [] },
      { p_planned: { mistri: 5 } }, { p_planned: { cement: -5 } }, { p_planned: { nothing: 1 } }]) {
      await expect(save(bad), JSON.stringify(bad)).rejects.toThrow('invalid_value');
    }
    await expect(save({ p_ends: '2021-12-31' })).rejects.toThrow('invalid_date');
    await expect(save({ p_status: 'other' })).rejects.toThrow('check constraint');
  });
});

describe('who can see and do what', () => {
  const TABLES = ['build_plans', 'build_team', 'build_gate_signs', 'build_stages', 'build_costs', 'supplier_payments', 'build_diary', 'build_usage'];

  it('only admins and the project’s own staff see money and records', async () => {
    const { id, stages: [stage] } = await project();
    const from = await supplier();
    const cost = await buy(id, '2022-02-01', 'cement', 10, 500, { p_supplier: from, p_paid_now: 100 });
    await use(id, '2022-02-01', 'cement', 1, stage);
    const diary = await write(id, '2022-02-01', stage, 40);
    for (const user of [other, customer]) {
      for (const table of TABLES) expect(await db.as(user, `select * from public.${table} where project_id = $1`, [id]), table).toEqual([]);
      expect(await db.as(user, 'select * from public.suppliers')).toEqual([]);
      await expect(report(id, '2022-01-01', '2022-12-31', user)).rejects.toThrow('access_denied');
      await expect(db.rpc(user, 'build_entries', { p_project: id, p_from: '2022-01-01', p_to: '2022-12-31' })).rejects.toThrow('access_denied');
      await expect(buy(id, '2022-02-01', 'cement', 1, 1, {}, user)).rejects.toThrow('access_denied');
      await expect(use(id, '2022-02-01', 'cement', 1, stage, {}, user)).rejects.toThrow('access_denied');
      await expect(write(id, '2022-02-01', stage, 1, user)).rejects.toThrow('access_denied');
      await expect(supplier('X supplier', user)).rejects.toThrow('access_denied');
      await expect(db.upload(user, 'build_receipt', cost)).rejects.toThrow('row-level security');
      expect(await db.rpc(user, 'project_progress')).toEqual([]); // not published, so it stays hidden
    }
    for (const user of [staff, admin]) {
      expect((await db.as(user, 'select id from public.build_costs where project_id = $1', [id]))).toEqual([{ id: cost }]);
      const { id: file } = await db.upload(user, 'build_photo', diary);
      expect(await db.rpc(user, 'open_file', { p_file: file })).toContain(diary);
      await expect(db.rpc(other, 'open_file', { p_file: file })).rejects.toThrow('not_found');
    }
    await expect(db.upload(staff, 'build_photo', diary, null, 'application/pdf')).rejects.toThrow('image_required');
    await db.upload(staff, 'build_receipt', cost, null, 'application/pdf');
    await expect(db.upload(admin, 'build_receipt', randomUUID())).rejects.toThrow('row-level security');
    // Earlier kinds of files still follow their own rules.
    await db.upload(customer, 'nid', customer);

    // Leaving the team, or losing the construction part, ends access.
    await db.sql(`update public.profiles set modules = '{land}' where id = $1`, [staff]);
    await expect(report(id, '2022-01-01', '2022-12-31')).rejects.toThrow('access_denied');
    await db.sql(`update public.profiles set modules = '{land,construction}' where id = $1`, [staff]);
    await db.rpc(admin, 'set_build_team', { p_project: id, p_users: [] });
    await expect(report(id, '2022-01-01', '2022-12-31')).rejects.toThrow('access_denied');
  });

  it('people who can see a project see its progress, but never its money', async () => {
    const { id, stages } = await project();
    await buy(id, '2022-02-01', 'cement', 10, 98765);
    await write(id, '2022-02-01', stages[0], 50);
    await db.sql('update public.projects set published = true where id = $1', [id]);
    const [shown] = (await db.rpc<any[]>(customer, 'project_progress')).filter((p) => p.project_id === id);
    expect(shown).toMatchObject({ status: 'running', progress: 2 }); // half of a stage that counts for 4%
    expect(Object.keys(shown).sort()).toEqual(['ends_on', 'progress', 'project_id', 'stages', 'starts_on', 'status']);
    expect(JSON.stringify(shown)).not.toContain('98765');
    expect(shown.stages[0]).toEqual({ name_bn: 'সাইট প্রস্তুতি', name_en: 'Site preparation', progress: 50 });
  });

  it('only admins plan, choose the team and change suppliers', async () => {
    const { id } = await project();
    const own = await supplier();
    for (const [name, args] of [
      ['save_build_plan', { p_project: id, p_revision: 1, p_starts: '2022-01-01', p_ends: '2023-01-01', p_status: 'running', p_budget: {}, p_planned: {} }],
      ['set_build_team', { p_project: id, p_users: [staff, other] }],
      ['save_build_stage', { p_id: null, p_project: id, p_name_bn: 'নতুন', p_name_en: 'New', p_gate: 'rajuk', p_weight: 1, p_starts: '2022-01-01', p_ends: '2022-02-01', p_sort: 1 }],
      ['save_supplier', { p_id: own, p_name: 'Changed', p_name_en: '' }],
    ] as [string, Record<string, unknown>][]) await expect(db.rpc(staff, name, args), name).rejects.toThrow('access_denied');
    await expect(db.rpc(admin, 'set_build_team', { p_project: id, p_users: [customer] })).rejects.toThrow('not_found');
    await supplier('Same name');
    await expect(supplier('same NAME ')).rejects.toThrow('already_exists');
    for (const table of TABLES) await expect(db.as(admin, `insert into public.${table} (project_id) values ($1)`, [id]), table).rejects.toThrow('permission denied');
  });
});
