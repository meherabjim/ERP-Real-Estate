import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Offer } from '../src/lib/models';
import { readOffer } from '../src/pages/Market';
import { TestDb, today } from './helpers';

let db: TestDb;
let admin: string;
let project: string;

const DOC = {
  kind: 'share', title_bn: 'শেয়ার', title_en: 'Shares', description_bn: 'বিস্তারিত বিবরণ', description_en: 'A full description',
  address_bn: 'ঢাকা', address_en: 'Dhaka', latitude: 23.8103, longitude: 90.4125, unit_price: 1000,
  total_units: 10, min_units: 1, max_units: 6, pay_days: 7,
};

beforeAll(async () => {
  db = await TestDb.create();
  admin = await db.user('super_admin');
  project = await db.rpc(admin, 'save_project', { p_id: null, p_name: 'Project', p_location: '', p_description: '', p_latitude: null, p_longitude: null });
  // A lawyer has finalised the legal text.
  await db.sql('update public.legal_documents set is_placeholder = false');
}, 60000);

const verified = { phone_verified_at: '2026-01-01', nid_verified_at: '2026-01-01', can_pay_cash: true };
const buyer = (patch: Record<string, unknown> = {}) => db.user('investor', { ...verified, no_approval_limit: true, ...patch });
const save = (doc: Record<string, unknown> = {}, id: string | null = null, revision: number | null = null, user = admin) =>
  db.rpc<string>(user, 'save_offer', { p_id: id, p_revision: revision, p_doc: { ...DOC, project_id: project, ...doc } });
const record = async (id: string) => (await db.sql('select * from public.offers where id = $1', [id]))[0];
const review = async (id: string, extra: Record<string, unknown> = {}) => db.rpc(admin, 'record_offer_review', {
  p_id: id, p_revision: (await record(id)).revision, p_lawyer: 'Test Lawyer', p_lawyer_no: 'BC-1', p_date: today(), p_note: 'Papers checked', ...extra,
});
const status = async (id: string, to: string, user = admin) =>
  db.rpc(user, 'set_offer_status', { p_id: id, p_revision: (await record(id)).revision, p_status: to });
const seen = async (user: string, id: string) => (await db.rpc<Offer[]>(user, 'list_offers')).find((o) => o.id === id);

async function openOffer(doc: Record<string, unknown> = {}) {
  const id = await save(doc);
  await db.upload(admin, 'offer_photo', id);
  await db.upload(admin, 'offer_legal', id, null, 'application/pdf');
  await review(id);
  await status(id, 'open');
  return id;
}
const book = async (user: string, offer: string, units = 1, extra: Record<string, unknown> = {}) => db.rpc<string>(user, 'book_offer', {
  p_offer: offer, p_revision: (await record(offer)).revision, p_units: units, p_agree: true, p_request_key: randomUUID(), ...extra,
});
const decide = (id: string, approve = true, reason = '', user = admin) => db.rpc(user, 'decide_booking', { p_id: id, p_approve: approve, p_reason: reason });
const booking = async (id: string) => (await db.sql('select * from public.offer_bookings where id = $1', [id]))[0];
const owned = async (user: string) => Number((await db.sql('select coalesce(sum(units), 0) as n from public.ownership_ledger where user_id = $1', [user]))[0].n);
async function pay(user: string, id: string, amount: number) {
  const payment = await db.pay(user, (await booking(id)).due_id, 'cash', amount);
  await db.rpc(admin, 'verify_cash_payment', { p_id: payment, p_receipt_no: randomUUID() });
  return payment;
}
const refund = (payment: string, amount: number) =>
  db.rpc(admin, 'refund_payment', { p_id: payment, p_amount: amount, p_reason: 'Buyer asked', p_request_key: randomUUID() });

describe('publishing an offer', () => {
  it('nobody but admins sees it until a lawyer’s review is recorded', async () => {
    const person = await buyer();
    const id = await save();
    expect(await seen(person, id)).toBeUndefined();
    expect(await db.as(person, 'select id from public.offers')).toEqual([]); // the full record is for admins
    await expect(status(id, 'upcoming')).rejects.toThrow('legal_review_needed');
    await expect(status(id, 'open')).rejects.toThrow('legal_review_needed');
    await expect(review(id)).rejects.toThrow('legal_file_missing');
    await db.upload(admin, 'offer_legal', id, null, 'application/pdf');
    await expect(review(id, { p_lawyer: '' })).rejects.toThrow('lawyer_required');
    await expect(review(id, { p_date: '2999-01-01' })).rejects.toThrow('invalid_date');
    await review(id);
    await expect(status(id, 'upcoming')).rejects.toThrow('photo_required');
    // A new photo cancels the review, and the old legal file no longer counts.
    const photo = await db.upload(admin, 'offer_photo', id);
    expect((await record(id)).legal_at).toBeNull();
    await expect(review(id)).rejects.toThrow('legal_file_missing');
    await db.upload(admin, 'offer_legal', id, null, 'application/pdf');
    await review(id);
    await status(id, 'upcoming');
    const shown = (await seen(person, id))!;
    expect(shown).toMatchObject({ status: 'upcoming', available: 10, can_book: false, reviewed: true, photo_id: photo.id, latitude: 23.8103, address_en: 'Dhaka' });
    expect(shown).not.toHaveProperty('lawyer_name');
    await expect(book(person, id)).rejects.toThrow('offer_not_open');
    // Buyers can open the photo but not the legal file.
    expect(await db.rpc(person, 'open_file', { p_file: photo.id })).toBe(photo.path);
    expect(await db.as(person, `select id from public.files where kind = 'offer_legal'`)).toEqual([]);
    expect((await db.as(person, `select id from public.files where kind = 'offer_photo' and ref_id = $1`, [id])).length).toBe(1);
  });

  it('an edit cancels the review, and an offer on sale cannot be changed', async () => {
    const id = await openOffer();
    await expect(save({ unit_price: 1 }, id, (await record(id)).revision)).rejects.toThrow('offer_locked');
    await expect(db.upload(admin, 'offer_photo', id)).rejects.toThrow();
    const other = await save();
    await db.upload(admin, 'offer_photo', other);
    await db.upload(admin, 'offer_legal', other);
    await review(other);
    await status(other, 'upcoming');
    await expect(save({ unit_price: 2 }, other, 1)).rejects.toThrow('changed_elsewhere');
    await save({ unit_price: 2000 }, other, (await record(other)).revision);
    expect(await record(other)).toMatchObject({ status: 'draft', legal_at: null, lawyer_name: '', unit_price: 2000 });
    await expect(status(other, 'open')).rejects.toThrow('legal_review_needed');
  });

  it('cannot open with placeholder legal text, and booking stops if it becomes a placeholder', async () => {
    const id = await openOffer();
    const person = await buyer();
    await status(id, 'closed');
    await db.sql(`update public.legal_documents set is_placeholder = true where kind = 'terms'`);
    await expect(status(id, 'open')).rejects.toThrow('legal_text_not_ready');
    await db.sql(`update public.legal_documents set is_placeholder = false`);
    await status(id, 'open');
    await db.sql(`update public.legal_documents set is_placeholder = true where kind = 'terms'`);
    expect((await seen(person, id))!.can_book).toBe(false);
    await expect(book(person, id)).rejects.toThrow('legal_text_not_ready');
    await db.sql(`update public.legal_documents set is_placeholder = false`);
    expect((await seen(person, id))!.can_book).toBe(true);
  });

  it('checks the location, price, units and dates, and only admins can manage offers', async () => {
    await expect(save({ latitude: 51.5 })).rejects.toThrow('offer_location');
    await expect(save({ longitude: null })).rejects.toThrow('offer_location');
    await expect(save({ unit_price: 0 })).rejects.toThrow('invalid_amount');
    await expect(save({ unit_price: 10.005 })).rejects.toThrow('invalid_amount');
    await expect(save({ max_units: 11 })).rejects.toThrow('offer_units');
    await expect(save({ min_units: 7 })).rejects.toThrow('offer_units');
    await expect(save({ project_id: null })).rejects.toThrow('project_required');
    await expect(save({ opens_on: '2026-12-10', closes_on: '2026-12-01' })).rejects.toThrow('invalid_date');
    const plot = await save({ kind: 'land', project_id: null, total_units: 50, max_units: 50 });
    expect(await record(plot)).toMatchObject({ total_units: 1, max_units: 1 }); // a plot is sold whole
    const staff = await db.staff({ modules: ['land', 'investment'] });
    const person = await buyer();
    for (const user of [staff, person]) {
      await expect(save({}, null, null, user)).rejects.toThrow('access_denied');
      await expect(status(plot, 'open', user)).rejects.toThrow('access_denied');
      await expect(db.upload(user, 'offer_photo', plot)).rejects.toThrow();
    }
    for (const table of ['offers', 'offer_bookings', 'ownership_ledger']) {
      await expect(db.as(admin, `delete from public.${table}`), table).rejects.toThrow('permission denied');
    }
  });

  it('the form makes a plot one unit, and refuses missing or part units', () => {
    const form = { ...DOC, project_id: '', latitude: '২৩.৮', unit_price: '1,000' };
    expect(readOffer({ ...form, kind: 'land', total_units: '', min_units: '', max_units: '' }))
      .toMatchObject({ latitude: 23.8, unit_price: 1000, total_units: 1, min_units: 1, max_units: 1, project_id: null, opens_on: null });
    expect(() => readOffer({ ...form, total_units: '2.5' })).toThrow('invalid_number');
    expect(() => readOffer({ ...form, title_en: ' ' })).toThrow('fill_required');
  });
});

describe('booking', () => {
  it('needs consent, a phone number and an NID photo, and permission to pay', async () => {
    const id = await openOffer();
    await expect(book(await buyer(), id, 1, { p_agree: false })).rejects.toThrow('consent_required');
    await expect(book(await db.user('investor', verified, false), id)).rejects.toThrow('consent_required');
    await expect(book(await buyer({ nid_verified_at: null }), id)).rejects.toThrow('identity_required');
    await expect(book(await buyer({ phone_verified_at: null }), id)).rejects.toThrow('identity_required');
    // A phone number and an uploaded NID are enough: nobody has to check them by hand.
    const plain = await db.user('investor', { can_pay_cash: true, no_approval_limit: true });
    await db.addPhone(plain);
    await expect(book(plain, id)).rejects.toThrow('identity_required');
    await db.upload(plain, 'nid', plain);
    expect((await db.sql('select nid_verified_at from public.profiles where id = $1', [plain]))[0].nid_verified_at).toBeNull();
    expect(await book(plain, id)).toBeTruthy();
    expect(await db.rpc(plain, 'my_profile')).toMatchObject({ identity_ready: true, has_nid_file: true, has_phone: true });
    await expect(book(await buyer({ can_pay_cash: false, can_pay_online: false }), id)).rejects.toThrow('cannot_pay');
    // Online payment for shares is switched off, so online permission alone is not enough.
    await expect(book(await buyer({ can_pay_cash: false, can_pay_online: true }), id)).rejects.toThrow('cannot_pay');
    await expect(book(admin, id)).rejects.toThrow('staff_cannot_buy');
    await expect(book(await db.staff(verified), id)).rejects.toThrow('staff_cannot_buy');
    await expect(book(await buyer(), id, 1, { p_revision: 1 })).rejects.toThrow('changed_elsewhere');
  });

  it('can never sell more than the total, or more than the limit per person', async () => {
    const id = await openOffer();
    const [a, b, c] = [await buyer(), await buyer(), await buyer()];
    await expect(book(a, id, 0)).rejects.toThrow('offer_units');
    await expect(book(a, id, 7)).rejects.toThrow('person_limit');
    const first = await book(a, id, 4);
    await expect(book(a, id, 3)).rejects.toThrow('person_limit');
    await book(b, id, 5);
    await expect(book(c, id, 2)).rejects.toThrow('not_enough_units');
    await book(c, id, 1);
    expect(await seen(c, id)).toMatchObject({ available: 0, can_book: false });
    await db.rpc(a, 'cancel_booking', { p_id: first });
    expect((await seen(c, id))!.available).toBe(4);
    await expect(db.rpc(b, 'cancel_booking', { p_id: first })).rejects.toThrow('not_found');
  });

  it('the same request twice makes one booking', async () => {
    const id = await openOffer();
    const person = await buyer();
    const p_request_key = randomUUID();
    expect(await book(person, id, 2, { p_request_key })).toBe(await book(person, id, 2, { p_request_key }));
    expect((await seen(person, id))!.available).toBe(8);
  });

  it('only an admin decides, once, and a rejection needs a reason', async () => {
    const id = await openOffer();
    const person = await buyer();
    const one = await book(person, id);
    await expect(decide(one, true, '', person)).rejects.toThrow('access_denied');
    await expect(decide(one, true, '', await db.staff())).rejects.toThrow('access_denied');
    await expect(decide(one, false)).rejects.toThrow('reason_required');
    await decide(one, false, 'Papers are missing');
    await expect(decide(one)).rejects.toThrow('booking_decided');
    const two = await book(person, id, 3);
    await decide(two);
    const [due] = await db.sql('select * from public.payment_dues where id = $1', [(await booking(two)).due_id]);
    expect(due).toMatchObject({ user_id: person, module: 'investment', amount: 3000, project_id: project });
    // People see only their own bookings.
    expect(await db.as(await buyer(), 'select id from public.offer_bookings')).toEqual([]);
    expect(await db.as(person, 'select id from public.offer_bookings')).toHaveLength(2);
  });

  it('sale dates are respected', async () => {
    const id = await openOffer({ opens_on: '2999-01-01' });
    const person = await buyer();
    await expect(book(person, id)).rejects.toThrow('offer_not_open');
    expect((await seen(person, id))!.can_book).toBe(false);
    await db.sql(`update public.offers set opens_on = '2020-01-01', closes_on = '2020-02-01' where id = $1`, [id]);
    await expect(book(person, id)).rejects.toThrow('offer_not_open');
    await status(id, 'closed');
    await expect(status(id, 'open')).rejects.toThrow('offer_dates_over');
  });
});

describe('ownership follows the money', () => {
  it('is added only when fully paid and verified, reversed after a refund, and added again when paid again', async () => {
    const id = await openOffer();
    const person = await buyer();
    const b = await book(person, id, 3);
    await decide(b);
    await pay(person, b, 1000);
    expect([await owned(person), (await booking(b)).status]).toEqual([0, 'approved']);
    const last = await db.pay(person, (await booking(b)).due_id, 'cash', 2000);
    expect(await owned(person)).toBe(0); // cash that has not been verified does not count
    await db.rpc(admin, 'verify_cash_payment', { p_id: last, p_receipt_no: randomUUID() });
    expect([await owned(person), (await booking(b)).status]).toEqual([3, 'completed']);

    await refund(last, 500);
    expect([await owned(person), (await booking(b)).status]).toEqual([0, 'approved']);
    expect((await seen(person, id))!.available).toBe(7); // still reserved
    await pay(person, b, 500);
    expect([await owned(person), (await booking(b)).status]).toEqual([3, 'completed']);
    const rows = await db.as(person, 'select entry, units from public.ownership_ledger order by id');
    expect(rows).toEqual([{ entry: 'issued', units: 3 }, { entry: 'reversed', units: -3 }, { entry: 'issued', units: 3 }]);
    await expect(db.sql('update public.ownership_ledger set units = 100')).rejects.toThrow('append_only');
    await expect(db.sql('delete from public.ownership_ledger')).rejects.toThrow('append_only');
    expect(await db.as(await buyer(), 'select * from public.ownership_ledger')).toEqual([]);
  });

  it('waiving a due never gives away ownership, and needs a full refund first', async () => {
    const id = await openOffer();
    const person = await buyer();
    const b = await book(person, id, 2);
    await decide(b);
    const due = (await booking(b)).due_id;
    const payment = await pay(person, b, 2000);
    const waive = () => db.rpc(admin, 'waive_due', { p_due: due, p_reason: 'Sale cancelled' });
    await expect(waive()).rejects.toThrow('refund_first');
    await refund(payment, 2000);
    await waive();
    expect(await booking(b)).toMatchObject({ status: 'cancelled', reason: 'Sale cancelled' });
    expect([await owned(person), (await seen(person, id))!.available]).toEqual([0, 10]);
  });

  it('an online payment confirmed by the gateway adds ownership too', async () => {
    const id = await openOffer({ kind: 'land', project_id: null, unit_price: 5000 });
    const person = await buyer({ can_pay_online: true });
    const b = await book(person, id);
    await decide(b);
    const payment = await db.pay(person, (await booking(b)).due_id, 'online', 5000);
    const [session] = await db.service<any[]>('begin_gateway_session', { p_payment: payment, p_caller: person });
    expect(await owned(person)).toBe(0);
    await db.service('record_gateway_result', { p_tran_id: session.tran_id, p_success: true, p_val_id: randomUUID(), p_amount: 5000, p_currency: 'BDT' });
    expect([await owned(person), (await seen(person, id))!.available]).toEqual([1, 0]);
  });

  it('buyers can cancel before paying, but not after', async () => {
    const id = await openOffer();
    const person = await buyer();
    const b = await book(person, id);
    await decide(b);
    const due = (await booking(b)).due_id;
    const payment = await db.pay(person, due, 'cash', 400);
    const cancel = () => db.rpc(person, 'cancel_booking', { p_id: b });
    await expect(cancel()).rejects.toThrow('payment_pending');
    await db.rpc(person, 'reject_payment', { p_id: payment, p_reason: 'Changed my mind' });
    await cancel();
    expect((await booking(b)).status).toBe('cancelled');
    await expect(db.pay(person, due, 'cash', 400)).rejects.toThrow('due_closed'); // no money can be paid into it now
  });
});

describe('daily jobs', () => {
  const late = async (b: string) => {
    // Dues cannot be changed, so this turns off their protection for a moment to move the date back.
    const due = (await booking(b)).due_id;
    await db.sql('alter table public.payment_dues disable trigger protect_due');
    await db.sql('update public.payment_dues set due_date = current_date - 2 where id = $1', [due]);
    await db.sql('alter table public.payment_dues enable trigger protect_due');
  };

  it('release only unpaid bookings, and remind each person once', async () => {
    const id = await openOffer();
    const [a, b] = [await buyer(), await buyer()];
    const unpaid = await book(a, id, 5);
    const partPaid = await book(b, id, 5);
    await decide(unpaid);
    await decide(partPaid);
    await pay(b, partPaid, 100);
    await late(unpaid);
    await late(partPaid);
    const first = await db.service('run_daily_jobs');
    expect(first.released).toBe(1);
    expect([(await booking(unpaid)).status, (await booking(partPaid)).status]).toEqual(['expired', 'approved']);
    expect((await seen(a, id))!.available).toBe(5);
    expect(await db.service('run_daily_jobs')).toEqual({ released: 0, reminders: 0 });
    const events = async (user: string) => (await db.as(user, 'select event from public.notifications')).map((n) => n.event);
    expect(await events(a)).toContain('booking_expired');
    expect((await events(b)).filter((e) => e === 'payment_overdue')).toHaveLength(1);
    await expect(db.rpc(admin, 'run_daily_jobs')).rejects.toThrow('permission denied');
  });

  it('a new booking also releases late ones, without waiting for the daily job', async () => {
    const id = await openOffer({ total_units: 1, max_units: 1 });
    const [a, b] = [await buyer(), await buyer()];
    const old = await book(a, id);
    await decide(old);
    await expect(book(b, id)).rejects.toThrow('not_enough_units');
    await late(old);
    expect(await book(b, id)).toBeTruthy();
    expect((await booking(old)).status).toBe('expired');
  });
});

it('admins are not asked to check an uploaded NID: nobody checks it by hand now', async () => {
  const person = await db.user('investor');
  const count = async () => (await db.sql(`select 1 from public.notifications where user_id = $1 and event = 'identity_review'`, [admin])).length;
  const before = await count();
  await db.upload(person, 'nid', person);
  expect(await count()).toBe(before);
});
