import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { TestDb, today } from './helpers';

let db: TestDb;
let admin: string;
let staff: string;
let payer: string; // default landowner: online and cash allowed, limit 50,000

beforeAll(async () => {
  db = await TestDb.create();
  admin = await db.user('super_admin');
  staff = await db.staff({ can_verify_cash: true });
  payer = await db.user('landowner');
}, 60000);

const verify = (user: string, id: string, receipt = randomUUID() as string) =>
  db.rpc(user, 'verify_cash_payment', { p_id: id, p_receipt_no: receipt });
const begin = async (id: string, caller: string) =>
  (await db.service<any[]>('begin_gateway_session', { p_payment: id, p_caller: caller }))[0];
const result = (tran: string, patch: Record<string, unknown> = {}) => db.service<string>('record_gateway_result', {
  p_tran_id: tran, p_success: true, p_val_id: randomUUID(), p_amount: 1000, p_currency: 'BDT', ...patch,
});
const collected = async () => Number((await db.rpc(admin, 'admin_summary')).collected);

describe('payment methods', () => {
  it('a user without online permission cannot pay online, even by calling the API directly', async () => {
    const blocked = await db.user('landowner', { can_pay_online: false });
    const due = await db.due(blocked, 1000);
    await expect(db.pay(blocked, due, 'online', 1000)).rejects.toThrow('online_not_allowed');
    await expect(db.as(blocked, `insert into public.payments (due_id, payer_id, method, amount, status, paid_on, request_key, created_by)
      values ($1, $2, 'online', 1000, 'paid', current_date, gen_random_uuid(), $2)`, [due, blocked])).rejects.toThrow('permission denied');
    for (const [name, args] of [
      ['begin_gateway_session', { p_payment: randomUUID(), p_caller: blocked }],
      ['record_gateway_result', { p_tran_id: 'x', p_success: true, p_val_id: 'x', p_amount: 1000, p_currency: 'BDT', p_detail: '' }],
    ] as const) await expect(db.rpc(blocked, name, args)).rejects.toThrow('permission denied');
  });

  it('losing the permission also blocks a payment that was already created', async () => {
    const user = await db.user('landowner');
    const id = await db.pay(user, await db.due(user, 1000), 'online', 1000);
    await db.sql('update public.profiles set can_pay_online = false where id = $1', [user]);
    await expect(begin(id, user)).rejects.toThrow('online_not_allowed');
  });

  it('a user without cash permission cannot submit cash', async () => {
    const blocked = await db.user('landowner', { can_pay_cash: false });
    await expect(db.pay(blocked, await db.due(blocked, 1000), 'cash', 1000)).rejects.toThrow('cash_not_allowed');
  });

  it('investor payments stay record-only, even if an investor is given online permission', async () => {
    const investor = await db.user('investor', { can_pay_online: true });
    await expect(db.pay(investor, await db.due(investor, 1000, 'investment'), 'online', 1000)).rejects.toThrow('online_not_allowed');
  });
});

describe('approval threshold', () => {
  it('above the limit it waits for approval; at the limit it does not', async () => {
    const atLimit = await db.pay(payer, await db.due(payer, 90000), 'cash', 50000);
    expect((await db.payment(atLimit)).status).toBe('pending_verification');

    const above = await db.pay(payer, await db.due(payer, 90000), 'cash', 50000.01);
    expect((await db.payment(above)).status).toBe('awaiting_approval');
    await expect(verify(admin, above)).rejects.toThrow('payment_bad_step');
    await expect(db.rpc(staff, 'approve_payment', { p_id: above })).rejects.toThrow('access_denied');
    await expect(db.rpc(payer, 'approve_payment', { p_id: above })).rejects.toThrow('access_denied');
    expect((await db.payment(above)).status).toBe('awaiting_approval');
    await db.rpc(admin, 'approve_payment', { p_id: above });
    expect(await db.payment(above)).toMatchObject({ status: 'pending_verification', approved_by: admin });
    await verify(staff, above);
    expect((await db.payment(above)).status).toBe('verified');
  });

  it('cannot be avoided by splitting a payment', async () => {
    const due = await db.due(payer, 120000);
    await db.pay(payer, due, 'cash', 40000);
    const second = await db.pay(payer, due, 'cash', 20000);
    expect((await db.payment(second)).status).toBe('awaiting_approval');
  });

  it('an unapproved online payment cannot reach the gateway', async () => {
    const id = await db.pay(payer, await db.due(payer, 60000), 'online', 60000);
    await expect(begin(id, payer)).rejects.toThrow('awaiting_approval');
    await db.rpc(admin, 'approve_payment', { p_id: id });
    expect((await begin(id, payer)).tran_id).toMatch(/^P[0-9a-f]{24}$/);
  });

  it('a limit set for one user replaces the role default, and can be removed', async () => {
    const strict = await db.user('landowner', { approval_threshold: 100 });
    expect((await db.payment(await db.pay(strict, await db.due(strict, 500), 'cash', 101))).status).toBe('awaiting_approval');
    const free = await db.user('landowner', { no_approval_limit: true });
    expect((await db.payment(await db.pay(free, await db.due(free, 900000), 'cash', 900000))).status).toBe('pending_verification');
  });
});

describe('cash', () => {
  it('only verified cash counts in the reports', async () => {
    const before = await collected();
    const due = await db.due(payer, 1500);
    const id = await db.pay(payer, due, 'cash', 1500);
    expect(await collected()).toBe(before);
    await verify(staff, id, 'R-1');
    expect(await collected()).toBe(before + 1500);
    const mine = (await db.rpc<any[]>(payer, 'list_dues')).find((d) => d.id === due);
    expect([mine.paid, mine.balance].map(Number)).toEqual([1500, 0]);
  });

  it('needs a unique receipt, a permitted checker, and never the payer', async () => {
    const id = await db.pay(payer, await db.due(payer, 100), 'cash', 100);
    await expect(verify(payer, id)).rejects.toThrow('access_denied');
    await expect(verify(await db.staff(), id)).rejects.toThrow('access_denied'); // has the queue but not the permission
    await expect(verify(staff, id, ' ')).rejects.toThrow('receipt_required');
    await verify(staff, id, 'ABC-1');
    const next = await db.pay(payer, await db.due(payer, 100), 'cash', 100);
    await expect(verify(staff, next, 'abc-1')).rejects.toThrow('receipt_in_use');

    const cashAdmin = await db.user('super_admin', { can_pay_cash: true, no_approval_limit: true });
    const own = await db.pay(cashAdmin, await db.due(cashAdmin, 100), 'cash', 100);
    await expect(verify(cashAdmin, own)).rejects.toThrow('own_payment');
  });

  it('cash checkers see only what they need', async () => {
    const id = await db.pay(payer, await db.due(payer, 100), 'cash', 100);
    const row = (await db.rpc<any[]>(staff, 'cash_queue')).find((r) => r.id === id);
    expect(row.payer_name).toBe('Test landowner');
    expect(await db.rpc(payer, 'cash_queue')).toEqual([]);
    expect(await db.as(staff, `select id from public.payments where status <> 'pending_verification'`)).toEqual([]);
  });

  it.each([['zero', 0], ['a negative amount', -5], ['too many decimals', 1.001], ['more than is owed', 100.01]])('rejects %s', async (_name, amount) => {
    await expect(db.pay(payer, await db.due(payer, 100), 'cash', amount)).rejects.toThrow(/invalid_amount|amount_too_high/);
  });

  it('cannot be overpaid, dated in the future, or paid towards someone else’s due', async () => {
    const due = await db.due(payer, 100);
    await db.pay(payer, due, 'cash', 60);
    await expect(db.pay(payer, due, 'cash', 60)).rejects.toThrow('amount_too_high');
    await expect(db.pay(payer, await db.due(payer, 10), 'cash', 10, { p_paid_on: '2999-01-01' })).rejects.toThrow('invalid_date');
    await expect(db.pay(payer, await db.due(admin, 10), 'cash', 10)).rejects.toThrow('not_found');
  });

  it('sending the same request twice creates one payment', async () => {
    const due = await db.due(payer, 100);
    const key = { p_request_key: randomUUID() };
    expect(await db.pay(payer, due, 'cash', 50, key)).toBe(await db.pay(payer, due, 'cash', 50, key));
    expect(await db.sql('select id from public.payments where due_id = $1', [due])).toHaveLength(1);
  });
});

describe('online gateway', () => {
  const start = async () => {
    const id = await db.pay(payer, await db.due(payer, 1000), 'online', 1000);
    return { id, tran: (await begin(id, payer)).tran_id as string };
  };

  it('a confirmed payment is recorded once, even if the message repeats', async () => {
    const before = await collected();
    const { id, tran } = await start();
    expect((await begin(id, payer)).tran_id).toBe(tran); // trying again reuses the same session
    const val = { p_val_id: randomUUID() };
    expect(await result(tran, val)).toBe('paid');
    expect(await result(tran, val)).toBe('duplicate');
    expect(await result(tran, { p_success: false })).toBe('duplicate');
    expect((await db.payment(id)).status).toBe('paid');
    expect(await collected()).toBe(before + 1000);
  });

  it.each([['amount', { p_amount: 1 }], ['currency', { p_currency: 'USD' }], ['validation id', { p_val_id: null }]])(
    'a wrong %s is sent for review and is not counted', async (_name, patch) => {
      const { id, tran } = await start();
      expect(await result(tran, patch)).toBe('review');
      expect((await db.payment(id)).status).toBe('pending_verification');
      expect(await db.sql(`select 1 from public.notifications where user_id = $1 and event = 'gateway_review'`, [admin])).not.toEqual([]);
    });

  it('one gateway confirmation cannot pay for two payments', async () => {
    const a = await start();
    const b = await start();
    const val = { p_val_id: randomUUID() };
    await result(a.tran, val);
    expect(await result(b.tran, val)).toBe('review');
  });

  it('a failure closes the payment, and money that arrives later is flagged for review', async () => {
    const { id, tran } = await start();
    await expect(db.rpc(payer, 'reject_payment', { p_id: id, p_reason: 'changed my mind' })).rejects.toThrow('gateway_open');
    expect(await result(tran, { p_success: false })).toBe('failed');
    expect((await db.payment(id)).status).toBe('rejected');
    expect(await result(tran)).toBe('review');
    expect((await db.payment(id)).status).toBe('rejected');
  });

  it('an admin can close a review with a note, and it never changes the payment', async () => {
    const { id, tran } = await start();
    await result(tran, { p_amount: 1 });
    const open = async () => (await db.rpc<any[]>(admin, 'gateway_reviews')).some((r) => r.tran_id === tran);
    const close = (user: string, note: string) => db.rpc(user, 'resolve_gateway_review', { p_tran_id: tran, p_note: note });
    expect(await open()).toBe(true);
    await expect(close(staff, 'Checked')).rejects.toThrow('access_denied');
    await expect(close(admin, '')).rejects.toThrow('reason_required');
    await close(admin, 'Refunded in the gateway panel');
    expect(await open()).toBe(false);
    await expect(close(admin, 'Again')).rejects.toThrow('not_found');
    expect((await db.payment(id)).status).toBe('pending_verification');
    await result(tran, { p_amount: 2 }); // a new problem opens it again
    expect(await open()).toBe(true);
  });

  it('only the payer can open the gateway', async () => {
    const id = await db.pay(payer, await db.due(payer, 1000), 'online', 1000);
    await expect(begin(id, admin)).rejects.toThrow('not_found');
  });

  it('no column can hold a card or wallet number', async () => {
    expect(await db.sql(`select column_name from information_schema.columns
      where table_schema in ('public','app') and column_name ~ '(card|wallet|cvv|pan_)'`)).toEqual([]);
  });
});

describe('refunds and the ledger', () => {
  it('a refund is a new row, and the original never changes', async () => {
    const before = await collected();
    const id = await db.pay(payer, await db.due(payer, 1000), 'cash', 1000);
    await verify(staff, id);
    const original = await db.payment(id);
    const refund = (amount: number, user = admin, reason = 'Paid too much') =>
      db.rpc<string>(user, 'refund_payment', { p_id: id, p_amount: amount, p_reason: reason, p_request_key: randomUUID() });
    await expect(refund(100, staff)).rejects.toThrow('access_denied');
    await expect(refund(100, admin, '')).rejects.toThrow('reason_required');
    const row = await refund(400);
    expect(await db.payment(row)).toMatchObject({ entry_type: 'refund', status: 'refunded', refund_of: id });
    await expect(refund(601)).rejects.toThrow('amount_too_high');
    expect(await db.payment(id)).toEqual(original);
    expect(await collected()).toBe(before + 600);
  });

  it('even the database owner cannot edit or delete a finished payment', async () => {
    const id = await db.pay(payer, await db.due(payer, 100), 'cash', 100);
    await expect(db.sql('update public.payments set amount = 1 where id = $1', [id])).rejects.toThrow('append_only');
    await verify(staff, id);
    await expect(db.sql(`update public.payments set status = 'rejected', reject_reason = 'xxx' where id = $1`, [id])).rejects.toThrow('payment_final');
    await expect(db.sql('delete from public.payments where id = $1', [id])).rejects.toThrow('append_only');
    await expect(db.sql('update public.payment_dues set amount = 1')).rejects.toThrow('append_only');
  });

  it('a waiver needs an admin, a reason, and no pending payment', async () => {
    const due = await db.due(payer, 100);
    const waive = (user: string, reason = 'Company decision') => db.rpc(user, 'waive_due', { p_due: due, p_reason: reason });
    await expect(waive(staff)).rejects.toThrow('access_denied');
    await expect(waive(admin, '')).rejects.toThrow('reason_required');
    const pending = await db.pay(payer, due, 'cash', 50);
    await expect(waive(admin)).rejects.toThrow('payment_pending');
    await db.rpc(payer, 'reject_payment', { p_id: pending, p_reason: 'made by mistake' });
    await waive(admin);
    await expect(db.pay(payer, due, 'cash', 50)).rejects.toThrow('due_closed');
  });

  it('a later fee change does not affect what people already owe', async () => {
    const id = await db.draft(payer);
    await db.act(payer, id, 'submit');
    await db.as(admin, `update public.payment_items set amount = 9999 where key = 'application_fee'`);
    const [due] = await db.sql('select amount, due_date from public.payment_dues where application_id = $1', [id]);
    expect(Number(due.amount)).toBe(2000);
    expect(today() < new Date(due.due_date).toISOString()).toBe(true);
  });
});
