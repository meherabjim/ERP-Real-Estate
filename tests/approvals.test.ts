/** Separate duties, purchase requests and contractors' bills. */
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { TestDb, today } from './helpers';

let db: TestDb;
let admin: string;
let admin2: string;
const team: Record<string, string> = {};
let outsider: string;

beforeAll(async () => {
  db = await TestDb.create();
  admin = await db.user('super_admin');
  admin2 = await db.user('super_admin');
  for (const duty of ['manager', 'engineer', 'accountant', 'site']) team[duty] = await db.staff({ modules: ['construction'] });
  outsider = await db.staff({ modules: ['construction'] });
}, 60000);

async function project(limit: number | null = null) {
  const id = await db.rpc<string>(admin, 'save_project', { p_id: null, p_name: 'ভবন', p_location: '', p_description: '', p_latitude: null, p_longitude: null });
  await db.rpc(admin, 'save_build_plan', {
    p_project: id, p_revision: null, p_starts: '2024-01-01', p_ends: '2030-12-31', p_status: 'running', p_budget: { material: 987654 }, p_planned: { cement: 500 },
  });
  await db.rpc(admin, 'set_build_duties', { p_project: id, p_team: Object.fromEntries(Object.entries(team).map(([duty, user]) => [user, duty])) });
  if (limit !== null) await db.rpc(admin, 'set_build_limit', { p_project: id, p_limit: limit });
  for (const gate of ['papers', 'survey', 'soil_test', 'architect', 'settlement', 'structure', 'rajuk', 'site_ready', 'piling', 'ground_floor']) {
    await db.rpc(admin, 'sign_build_gate', { p_project: id, p_gate: gate, p_day: '2024-01-01', p_signed_by: 'Engineer', p_role: 'Structural engineer', p_license: 'L-1', p_note: '', p_design: { pile_count: 60, pile_type: 'bored', diameter_m: 0.508, length_m: 19.812, load_test: 'required' } });
  }
  const stages = await db.sql<{ id: string }>('select id from public.build_stages where project_id = $1 order by sort', [id]);
  return { id, stage: stages[0].id };
}
const supplier = () => db.rpc<string>(admin, 'save_supplier', { p_id: null, p_name: `Supplier ${randomUUID()}`, p_name_en: '' });
const buy = (user: string, id: string, amount: number, extra: Record<string, unknown> = {}) => db.rpc<string>(user, 'add_build_cost', {
  p_project: id, p_day: today(), p_item: 'cement', p_quantity: 1, p_unit_price: amount, p_stage: null, p_supplier: null, p_invoice: '', p_note: '',
  p_paid_now: 0, p_paid_by: 'cash', p_request_key: randomUUID(), ...extra,
});
const use = (user: string, id: string, stage: string) => db.rpc(user, 'add_build_usage', {
  p_project: id, p_day: today(), p_item: 'cement', p_quantity: 0.1, p_stage: stage, p_note: '', p_request_key: randomUUID(),
});
const write = (user: string, id: string, stage: string) => db.rpc(user, 'add_build_diary', {
  p_project: id, p_day: today(), p_stage: stage, p_body: 'কাজ হয়েছে', p_body_en: 'Work done', p_workers: 5, p_progress: 10, p_request_key: randomUUID(),
});
const pay = (user: string, id: string, to: string, amount: number) => db.rpc(user, 'add_supplier_payment', {
  p_project: id, p_supplier: to, p_day: today(), p_amount: amount, p_paid_by: 'bank', p_reference: '', p_note: '', p_request_key: randomUUID(),
});
const report = (user: string, id: string) => db.rpc<any>(user, 'build_report', { p_project: id, p_from: '2024-01-01', p_to: today() });

describe('duties', () => {
  it('each person can add only the records for their duty', async () => {
    const { id, stage } = await project();
    const from = await supplier();
    const can = { manager: [true, true], accountant: [true, false], engineer: [false, true], site: [false, true] };
    for (const [duty, [money, work]] of Object.entries(can)) {
      const user = team[duty];
      const check = async (allowed: boolean, act: Promise<unknown>, what: string) => (allowed
        ? expect(act, `${duty} ${what}`).resolves.toBeTruthy()
        : expect(act, `${duty} ${what}`).rejects.toThrow('access_denied'));
      if (duty === 'manager') await buy(admin, id, 500);
      await check(money, buy(user, id, 500), 'buys');
      await check(money, pay(user, id, from, 10), 'pays');
      await check(work, use(user, id, stage), 'uses');
      await check(work, write(user, id, stage), 'writes');
    }
    await expect(buy(outsider, id, 500)).rejects.toThrow('access_denied');
  });

  it('engineers and site staff never receive any money, in any way', async () => {
    const { id, stage } = await project(777.31);
    const from = await supplier();
    const cost = await buy(admin, id, 123456.78, { p_supplier: from, p_paid_now: 23456.78 });
    await write(admin, id, stage);
    const { id: receipt } = await db.upload(admin, 'build_receipt', cost);
    const contract = await db.rpc<string>(admin, 'add_build_contract', {
      p_project: id, p_supplier: from, p_stage: stage, p_title_bn: 'কাজ', p_title_en: 'Work', p_amount: 654321, p_retention: 10,
    });
    const request = await db.rpc<string>(team.site, 'add_build_request', {
      p_project: id, p_item: 'steel', p_quantity: 5, p_stage: null, p_needed_by: today(), p_note: '', p_request_key: randomUUID(),
    });
    await db.rpc(team.accountant, 'add_build_quote', { p_request: request, p_supplier: from, p_unit_price: 4321.09, p_note: '' });
    const secrets = ['123456', '23456.78', '987654', '654321', '4321.09', '777.31'];
    const everything = async (user: string) => JSON.stringify([
      await report(user, id), await db.rpc(user, 'build_entries', { p_project: id, p_from: '2024-01-01', p_to: today() }),
      await db.rpc(user, 'my_builds'), await db.rpc(user, 'list_build_requests', { p_project: id }), await db.rpc(user, 'list_build_contracts', { p_project: id }),
      await db.rpc(user, 'project_progress'),
      ...await Promise.all(['build_costs', 'supplier_payments', 'build_plans', 'build_diary', 'build_usage', 'build_stages', 'suppliers', 'files', 'audit_log']
        .map((t) => db.as(user, `select * from public.${t}`))),
    ]);
    for (const duty of ['engineer', 'site']) {
      const seen = await everything(team[duty]);
      for (const s of secrets) expect(seen, `${duty} sees ${s}`).not.toContain(s);
      expect(seen).toContain(contract); // they do see the contract itself
      expect((await report(team[duty], id)).money).toBe(false);
      await expect(db.rpc(team[duty], 'open_file', { p_file: receipt })).rejects.toThrow('not_found');
      await expect(db.upload(team[duty], 'build_receipt', cost)).rejects.toThrow('row-level security');
    }
    for (const user of [admin, team.manager, team.accountant]) {
      const seen = await everything(user);
      for (const s of secrets) expect(seen, s).toContain(s);
    }
    for (const table of ['build_requests', 'build_quotes', 'build_contracts', 'build_bills']) {
      for (const user of [team.manager, admin]) await expect(db.as(user, `select * from public.${table}`), table).rejects.toThrow('permission denied');
    }
    for (const name of ['my_builds']) expect(await db.rpc(outsider, name)).toEqual([]);
    for (const name of ['list_build_requests', 'list_build_contracts']) await expect(db.rpc(outsider, name, { p_project: id })).rejects.toThrow('access_denied');
  });

  it('only admins choose duties, and only for staff', async () => {
    const { id } = await project();
    const set = (user: string, value: unknown) => db.rpc(user, 'set_build_duties', { p_project: id, p_team: value });
    await expect(set(team.manager, {})).rejects.toThrow('access_denied');
    await expect(set(admin, { [await db.user('investor')]: 'manager' })).rejects.toThrow('not_found');
    await expect(set(admin, { [team.site]: 'boss' })).rejects.toThrow('check constraint');
    await expect(set(admin, [])).rejects.toThrow('invalid_value');
    await set(admin, { [team.site]: 'engineer' });
    expect(await db.sql('select user_id, duty from public.build_team where project_id = $1', [id])).toEqual([{ user_id: team.site, duty: 'engineer' }]);
    await expect(report(team.manager, id)).rejects.toThrow('access_denied');
  });
});

describe('purchase requests', () => {
  const ask = (user: string, id: string, extra: Record<string, unknown> = {}) => db.rpc<string>(user, 'add_build_request', {
    p_project: id, p_item: 'cement', p_quantity: 100, p_stage: null, p_needed_by: today(), p_note: '', p_request_key: randomUUID(), ...extra,
  });
  const quote = (request: string, from: string, price: number, user = team.accountant) =>
    db.rpc(user, 'add_build_quote', { p_request: request, p_supplier: from, p_unit_price: price, p_note: '' });
  const decide = (request: string, approve: boolean, chosen: string | null, note = '', user = admin) =>
    db.rpc(user, 'decide_build_request', { p_id: request, p_approve: approve, p_quote: chosen, p_note: note });
  const quotes = async (id: string, request: string) => (await db.rpc<any[]>(admin, 'list_build_requests', { p_project: id })).find((r) => r.id === request).quotes;
  const buyIt = (request: string, quantity: number, extra: Record<string, unknown> = {}, user = team.accountant) => db.rpc<string>(user, 'buy_build_request', {
    p_id: request, p_day: today(), p_quantity: quantity, p_invoice: '', p_note: '', p_paid_now: 0, p_paid_by: 'cash', p_request_key: randomUUID(), ...extra,
  });

  it('staff cannot buy above the limit, even by splitting it or changing the date', async () => {
    const { id, stage } = await project(10000);
    const [{ key: other }] = await db.sql<{ key: string }>(`select key from public.build_items where category = 'other' limit 1`);
    await buy(team.accountant, id, 6000);
    await expect(buy(team.accountant, id, 4000.01)).rejects.toThrow('request_needed');
    await expect(buy(team.manager, id, 4000.01)).rejects.toThrow('request_needed'); // another person’s purchases count too
    const day = (n: number) => new Date(Date.parse(today()) + n * 86400000).toISOString().slice(0, 10);
    await expect(buy(team.accountant, id, 4000.01, { p_day: day(-7) })).rejects.toThrow('request_needed');
    await buy(team.accountant, id, 4000);
    await expect(buy(team.accountant, id, 0.01)).rejects.toThrow('request_needed');
    await buy(team.accountant, id, 10000, { p_item: 'sand' }); // each item has its own total
    await buy(team.accountant, id, 10000, { p_day: day(-8) });
    await buy(team.accountant, id, 50000, { p_item: 'approvals' }); // government fees have a fixed price
    await buy(team.accountant, id, 50000, { p_item: 'mistri', p_stage: stage });
    await buy(admin, id, 500000); // admins approve purchases, so the limit does not apply to them
    await expect(buy(team.accountant, id, 10001, { p_item: other })).rejects.toThrow('request_needed'); // "Other" costs are covered too
    const none = await project();
    await buy(team.accountant, none.id, 5000000);
    const zero = await project(0);
    await expect(buy(team.accountant, zero.id, 0.01)).rejects.toThrow('request_needed');
    await expect(db.rpc(team.manager, 'set_build_limit', { p_project: id, p_limit: 1e9 })).rejects.toThrow('access_denied');
  });

  it('go from request to quotes to approval to buying, at the approved price and supplier', async () => {
    const { id } = await project(0);
    const [cheap, dear] = [await supplier(), await supplier()];
    const request = await ask(team.site, id);
    await expect(quote(request, cheap, 500, team.site)).rejects.toThrow('access_denied');
    await expect(decide(request, true, null)).rejects.toThrow('quote_required');
    await quote(request, cheap, 510);
    await quote(request, dear, 560);
    await quote(request, cheap, 500); // a better price from the same supplier
    const [low, high] = await quotes(id, request);
    expect([low.unit_price, high.unit_price]).toEqual([500, 560]);
    await expect(decide(request, true, high.id)).rejects.toThrow('quote_reason');
    await expect(decide(request, true, low.id, '', team.manager)).rejects.toThrow('access_denied');
    await expect(buyIt(request, 1)).rejects.toThrow('request_not_approved');
    const otherRequest = await ask(team.site, id);
    await quote(otherRequest, cheap, 1);
    await expect(decide(request, true, (await quotes(id, otherRequest))[0].id)).rejects.toThrow('quote_required'); // a quote for another request
    await decide(request, true, low.id);
    await expect(decide(request, false, null, 'Changed my mind')).rejects.toThrow('request_decided');
    await expect(quote(request, dear, 1)).rejects.toThrow('request_decided');

    await expect(buyIt(request, 10, {}, team.site)).rejects.toThrow('access_denied');
    const key = { p_request_key: randomUUID(), p_paid_now: 1000 };
    const first = await buyIt(request, 60, key);
    expect(await buyIt(request, 60, key)).toBe(first); // pressing Save twice
    await expect(buyIt(request, 40.001)).rejects.toThrow('request_quantity');
    await buyIt(request, 40);
    await expect(buyIt(request, 0.001)).rejects.toThrow('request_quantity');
    expect(await db.sql('select supplier_id, unit_price::float8 as price, sum(quantity)::float8 as n from public.build_costs where request_id = $1 group by 1, 2', [request]))
      .toEqual([{ supplier_id: cheap, price: 500, n: 100 }]);
    const r = await report(admin, id);
    expect(r.totals.spent).toBe(50000);
    expect(r.suppliers.find((s: any) => s.id === cheap).balance).toBe(49000);
    // Reversing a purchase lets that quantity be bought again.
    await db.rpc(admin, 'reverse_build_entry', { p_kind: 'cost', p_id: first, p_reason: 'Returned to the supplier' });
    await buyIt(request, 60);
    await expect(db.rpc(admin, 'cancel_build_request', { p_id: request })).rejects.toThrow('request_decided');
  });

  it('cannot be approved by the person who asked, and need a reason when refused', async () => {
    const { id } = await project(0);
    const request = await ask(admin, id);
    await quote(request, await supplier(), 500);
    const [only] = await quotes(id, request);
    await expect(decide(request, true, only.id)).rejects.toThrow('own_request');
    await expect(decide(request, false, null, '', admin2)).rejects.toThrow('reason_required');
    await decide(request, false, null, 'Too much for now', admin2);
    await expect(buyIt(request, 1)).rejects.toThrow('request_not_approved');
    const mine = await ask(team.site, id);
    await expect(db.rpc(team.engineer, 'cancel_build_request', { p_id: mine })).rejects.toThrow('access_denied');
    await db.rpc(team.site, 'cancel_build_request', { p_id: mine });
    for (const bad of [{ p_item: 'mistri' }, { p_item: 'contract_work' }, { p_item: 'nothing' }]) await expect(ask(team.site, id, bad)).rejects.toThrow('item_required');
    await expect(ask(team.site, id, { p_needed_by: '2020-01-01' })).rejects.toThrow('invalid_date');
    await expect(ask(team.site, id, { p_quantity: 0 })).rejects.toThrow('invalid_quantity');
    await expect(ask(outsider, id)).rejects.toThrow('access_denied');
  });
});

describe('contractors’ bills', () => {
  async function contract(amount = 1000000, retention = 10) {
    const { id, stage } = await project();
    const to = await supplier();
    const c = await db.rpc<string>(admin, 'add_build_contract', {
      p_project: id, p_supplier: to, p_stage: stage, p_title_bn: 'গাঁথনির কাজ', p_title_en: 'Brickwork', p_amount: amount, p_retention: retention,
    });
    return { id, to, c };
  }
  const submit = (c: string, percent: number, user = team.site, extra: Record<string, unknown> = {}) => db.rpc<string>(user, 'submit_build_bill', {
    p_contract: c, p_day: today(), p_claimed: percent, p_note: '', p_request_key: randomUUID(), ...extra,
  });
  const certify = (bill: string, percent: number, note = '', user = team.engineer) => db.rpc(user, 'certify_build_bill', { p_id: bill, p_percent: percent, p_note: note });
  const decide = (bill: string, approve: boolean, note = '', user = admin) => db.rpc(user, 'decide_build_bill', { p_id: bill, p_approve: approve, p_note: note });
  const full = async (c: string, percent: number) => {
    const bill = await submit(c, percent);
    await certify(bill, percent);
    await decide(bill, true);
    return bill;
  };
  const balance = async (id: string, to: string) => (await report(admin, id)).suppliers.find((s: any) => s.id === to)?.balance ?? 0;

  it('an admin working alone can submit, certify and approve a bill; with staff on the project, three people are still needed', async () => {
    // A project with no staff team: the admin does every step, and each one is recorded.
    const solo = await db.rpc<string>(admin, 'save_project', { p_id: null, p_name: 'একা', p_location: '', p_description: '', p_latitude: null, p_longitude: null });
    await db.rpc(admin, 'save_build_plan', {
      p_project: solo, p_revision: null, p_starts: '2024-01-01', p_ends: '2030-12-31', p_status: 'running', p_budget: {}, p_planned: {},
    });
    for (const gate of ['papers', 'survey', 'soil_test', 'architect', 'settlement', 'structure', 'rajuk', 'site_ready', 'piling', 'ground_floor']) {
      await db.rpc(admin, 'sign_build_gate', { p_project: solo, p_gate: gate, p_day: '2024-01-01', p_signed_by: 'Engineer', p_role: 'Structural engineer', p_license: 'L-1', p_note: '',
        p_design: { pile_count: 60, pile_type: 'bored', diameter_m: 0.508, length_m: 19.812, load_test: 'required' } });
    }
    const [stage] = await db.sql<{ id: string }>('select id from public.build_stages where project_id = $1 order by sort limit 1', [solo]);
    const c = await db.rpc<string>(admin, 'add_build_contract', {
      p_project: solo, p_supplier: await supplier(), p_stage: stage.id, p_title_bn: 'কাজ', p_title_en: 'Work', p_amount: 100000, p_retention: 0,
    });
    const bill = await submit(c, 30, admin);
    await certify(bill, 30, '', admin);
    await decide(bill, true, '', admin);
    expect((await db.sql<any>('select status, submitted_by = certified_by and certified_by = decided_by as same from public.build_bills where id = $1', [bill]))[0])
      .toEqual({ status: 'approved', same: true });
    // On a project with staff, the admin still cannot check their own bill.
    const { c: team } = await contract();
    const own = await submit(team, 10, admin);
    await expect(certify(own, 10, '', admin)).rejects.toThrow('own_bill');
  });

  it('need three different people, in order', async () => {
    const { c } = await contract();
    const bill = await submit(c, 40, team.manager);
    await expect(submit(c, 50)).rejects.toThrow('bill_open');
    await expect(decide(bill, true)).rejects.toThrow('bill_wrong_step');
    await expect(certify(bill, 40, '', team.manager)).rejects.toThrow('own_bill');
    for (const user of [team.site, team.accountant]) await expect(certify(bill, 40, '', user)).rejects.toThrow('access_denied');
    await expect(certify(bill, 41)).rejects.toThrow('bill_percent');
    await expect(certify(bill, 30)).rejects.toThrow('reason_required');
    await certify(bill, 30, 'One wall is not finished');
    await expect(decide(bill, true, '', team.manager)).rejects.toThrow('access_denied');
    await decide(bill, true);
    await expect(decide(bill, true)).rejects.toThrow('bill_wrong_step');

    const own = await submit(c, 60, admin);
    await expect(certify(own, 60, '', admin)).rejects.toThrow('own_bill');
    await certify(own, 60, '', admin2);
    for (const user of [admin, admin2]) await expect(decide(own, true, '', user)).rejects.toThrow('own_bill');
    await expect(decide(own, false)).rejects.toThrow('reason_required');
    await decide(own, false, 'Submit it again');
    for (const percent of [30, 20, 100.5, 45.123]) await expect(submit(c, percent)).rejects.toThrow('bill_percent');
    await expect(submit(c, 50, outsider)).rejects.toThrow('not_found');
  });

  it('add up to exactly the contract amount, however they are split', async () => {
    const { id, to, c } = await contract(999999.99, 7.5);
    for (const percent of [13.33, 33.34, 47.01, 66.67, 99.99, 100]) await full(c, percent);
    const [sum] = await db.sql<any>('select sum(gross)::float8 as gross, sum(retention)::float8 as kept from public.build_bills where contract_id = $1', [c]);
    expect(sum).toEqual({ gross: 999999.99, kept: 75000 });
    expect((await report(admin, id)).totals.spent).toBe(999999.99);
    expect(await balance(id, to)).toBe(999999.99);
    await expect(submit(c, 100)).rejects.toThrow('bill_percent');
  });

  it('keep part of the money back until all the work is done', async () => {
    const { id, to, c } = await contract(1000000, 10);
    await full(c, 50);
    expect((await report(admin, id)).retention).toBe(50000);
    await expect(pay(team.accountant, id, to, 450000.01)).rejects.toThrow('retention_held');
    await expect(pay(admin, id, to, 450000.01)).rejects.toThrow('retention_held');
    await pay(team.accountant, id, to, 450000);
    await expect(db.rpc(admin, 'release_retention', { p_contract: c })).rejects.toThrow('contract_not_done');
    await full(c, 100);
    await expect(db.rpc(team.accountant, 'release_retention', { p_contract: c })).rejects.toThrow('access_denied');
    await expect(pay(team.accountant, id, to, 450000.01)).rejects.toThrow('retention_held');
    await db.rpc(admin, 'release_retention', { p_contract: c });
    await pay(team.accountant, id, to, 550000);
    expect(await balance(id, to)).toBe(0);
    await expect(db.rpc(admin, 'release_retention', { p_contract: c })).rejects.toThrow('append_only');
  });

  it('are reversed with their cost, newest first', async () => {
    const { id, to, c } = await contract();
    const first = await full(c, 30);
    const second = await full(c, 50);
    const undo = (bill: string, reason = 'Measured wrongly', user = admin) => db.rpc(user, 'reverse_build_bill', { p_id: bill, p_reason: reason });
    const [cost] = await db.sql<{ id: string }>('select id from public.build_costs where bill_id = $1', [second]);
    await expect(db.rpc(admin, 'reverse_build_entry', { p_kind: 'cost', p_id: cost.id, p_reason: 'Wrong' })).rejects.toThrow('bill_cost');
    await expect(undo(first)).rejects.toThrow('bill_wrong_step');
    await expect(undo(second, '', admin)).rejects.toThrow('reason_required');
    await expect(undo(second, 'Measured wrongly', team.manager)).rejects.toThrow('access_denied');
    await undo(second);
    await expect(undo(second)).rejects.toThrow('bill_wrong_step');
    expect(await balance(id, to)).toBe(300000);
    await full(c, 45);
    expect(await balance(id, to)).toBe(450000);
    await expect(buy(admin, id, 5, { p_item: 'contract_work' })).rejects.toThrow('item_required'); // only a bill can add it
  });

  it('cannot have files added after they are certified', async () => {
    const { c } = await contract();
    const bill = await submit(c, 10);
    const { id: file } = await db.upload(team.site, 'bill_doc', bill, null, 'application/pdf');
    expect(await db.rpc(team.engineer, 'open_file', { p_file: file })).toContain(bill);
    await expect(db.rpc(outsider, 'open_file', { p_file: file })).rejects.toThrow('not_found');
    await certify(bill, 10);
    await expect(db.upload(team.site, 'bill_doc', bill)).rejects.toThrow('row-level security');
  });
});

describe('the admin’s trends', () => {
  it('cover 12 months, and count money, refunds and overdue payments correctly', async () => {
    const read = () => db.rpc<any>(admin, 'admin_trends');
    const before = await read();
    expect(before.months).toHaveLength(12);
    expect(before.months[11].month).toBe(`${today().slice(0, 7)}-01`);
    expect(new Set(before.months.map((m: any) => m.month)).size).toBe(12);

    const { id } = await project();
    await buy(admin, id, 1234.56);
    await buy(admin, id, 1000, { p_day: before.months[8].month });
    await buy(admin, id, 99999, { p_day: '2024-01-15' }); // older than 12 months, so only in the project's total
    const customer = await db.user('investor');
    const day = (n: number) => new Date(Date.parse(today()) + n * 86400000).toISOString().slice(0, 10);
    const due = async (amount: number, n: number) => (await db.sql<{ id: string }>(
      `insert into public.payment_dues (user_id, module, label_bn, label_en, amount, due_date) values ($1, 'property', 'ভাড়া', 'Rent', $2, $3) returning id`,
      [customer, amount, day(n)]))[0].id;
    const late = await due(5000, -1);
    await due(700, 0); // due today, so it is not late yet
    await due(300, 30);
    await due(900, 31);
    const waived = await due(8000, -3);
    await db.rpc(admin, 'waive_due', { p_due: waived, p_reason: 'Not needed' });
    const payment = await db.pay(customer, late, 'cash', 2000);
    const middle = await read();
    expect(middle.overdue.amount - before.overdue.amount).toBe(5000); // an unchecked payment does not count yet
    await db.rpc(admin, 'verify_cash_payment', { p_id: payment, p_receipt_no: randomUUID() });
    await db.rpc(admin, 'refund_payment', { p_id: payment, p_amount: 500, p_reason: 'Paid too much', p_request_key: randomUUID() });

    const after = await read();
    const diff = (n: number, key: string) => Math.round((after.months[n][key] - before.months[n][key]) * 100) / 100;
    expect([diff(11, 'spent'), diff(8, 'spent'), diff(11, 'collected')]).toEqual([1234.56, 1000, 1500]);
    expect([after.overdue.amount - before.overdue.amount, after.overdue.count - before.overdue.count]).toEqual([3500, 1]);
    expect([after.soon.amount - before.soon.amount, after.soon.count - before.soon.count]).toEqual([1000, 2]);
    expect([after.customers - before.customers, after.new_customers - before.new_customers]).toEqual([1, 1]);
    expect(after.projects.find((p: any) => p.project_id === id)).toEqual({ project_id: id, budget: 987654, spent: 102233.56 });
    for (const user of [team.manager, team.accountant, customer]) await expect(db.rpc(user, 'admin_trends')).rejects.toThrow('access_denied');
  });
});

describe('the admin summary', () => {
  it('counts what is waiting, and is only for admins', async () => {
    const before = await db.rpc<any>(admin, 'admin_overview');
    const { id } = await project();
    await buy(admin, id, 100);
    await db.rpc(team.site, 'add_build_request', { p_project: id, p_item: 'sand', p_quantity: 1, p_stage: null, p_needed_by: today(), p_note: '', p_request_key: randomUUID() });
    const after = await db.rpc<any>(admin, 'admin_overview');
    expect([after.running - before.running, after.requests - before.requests]).toEqual([1, 1]);
    expect(after.spent - before.spent).toBeCloseTo(100, 2);
    for (const user of [team.manager, outsider]) await expect(db.rpc(user, 'admin_overview')).rejects.toThrow('access_denied');
  });
});
