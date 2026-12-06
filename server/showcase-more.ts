/**
 * More made-up records for the showcase: separate duties, purchase requests, contractors' bills, flats and rent.
 * This is added once, to a new or an existing showcase, and never changes or deletes what is already there.
 * Like showcase.ts, it uses the same functions as the website, so every rule applies.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import type { Engine } from '../src/backend/engine';
import { splitPrice } from '../src/lib/property';
import { showcasePdf } from './showcase';

const FIRST_UNIT = 'SHOW-3A';
const NEW_UNIT = 'SHOW-5A';

const missing = async (db: PGlite, code: string) => (await db.query('select 1 from public.property_units where code = $1', [code])).rows.length === 0;
export const needsMore = async (db: PGlite): Promise<boolean> => await missing(db, FIRST_UNIT) || await missing(db, NEW_UNIT);

/** Adds every set of examples that is missing. Each set is added only once. */
export async function addMore(db: PGlite, engine: Engine, today: string, photoDir: string) {
  if (await missing(db, FIRST_UNIT)) await addApprovals(db, engine, today);
  if (await missing(db, NEW_UNIT)) await addInvestment(db, engine, today, photoDir);
  await db.query('delete from auth.sessions');
}

/** A project that needs investors, and flats that people can ask to buy or rent. Sales stay closed, as on the real site. */
async function addInvestment(db: PGlite, engine: Engine, today: string, photoDir: string) {
  const one = async (sql: string, values: unknown[] = []) => (await db.query<any>(sql, values)).rows[0];
  const admin = (await one(`select id from public.profiles where role = 'super_admin' and active order by created_at limit 1`))?.id;
  if (!admin) throw new Error('The showcase has no admin.');
  const call = <T = any>(user: string, name: string, args: Record<string, unknown> = {}) => engine.rpc<T>(user, name, args);
  async function upload(kind: string, ref: string, photo: string | null) {
    const data = photo ? readFileSync(join(photoDir, `${photo}.jpg`)) : showcasePdf();
    const path = `${kind}/${ref}/${randomUUID()}.${photo ? 'jpg' : 'pdf'}`;
    await engine.upload(admin, path, photo ? 'image/jpeg' : 'application/pdf', data.length, data.toString('base64'));
    await call(admin, 'register_file', { p_path: path, p_doc_type: null, p_name: photo ? 'illustration.jpg' : 'showcase.pdf' });
  }
  // The newest published project that has started, as on the user dashboard.
  const project = await one(`select p.id, p.name, p.name_en, p.location, p.location_en, p.latitude, p.longitude from public.projects p
    join public.build_plans b on b.project_id = p.id where p.published and b.status = 'running' and b.starts_on <= $1::date and p.latitude is not null
    order by b.starts_on desc limit 1`, [today]);
  if (project) {
    const id = await call<string>(admin, 'save_offer', { p_id: null, p_revision: null, p_doc: {
      kind: 'invest', project_id: project.id, title_bn: 'নতুন প্রকল্পে বিনিয়োগ (কাল্পনিক)', title_en: 'Invest in the new project (made up)',
      description_bn: 'কাল্পনিক উদাহরণ। কোনো বিনিয়োগ নেওয়া হচ্ছে না। লাভের কোনো নিশ্চয়তা নেই।',
      description_en: 'A made-up example. No investment is being accepted, and no profit is guaranteed.',
      address_bn: project.location || 'ঢাকা', address_en: project.location_en || 'Dhaka', latitude: Number(project.latitude), longitude: Number(project.longitude),
      unit_price: 50000, total_units: 200, min_units: 1, max_units: 20, pay_days: 30, opens_on: `${Number(today.slice(0, 4)) + 1}-12-31`,
    } });
    const revision = async () => (await engine.select<{ revision: number }>(admin, 'offers', { eq: { id } }))[0].revision;
    await upload('offer_photo', id, 'skyline');
    await upload('offer_legal', id, null);
    await call(admin, 'record_offer_review', { p_id: id, p_revision: await revision(), p_lawyer: 'কাল্পনিক আইনজীবী', p_lawyer_no: 'SHOWCASE', p_date: today, p_note: 'শুধু দেখানোর জন্য, আসল আইনি যাচাই নয়।' });
    await call(admin, 'set_offer_status', { p_id: id, p_revision: await revision(), p_status: 'upcoming' });
  }
  const unit = (code: string, kind: string, name: string, nameEn: string, floor: number, area: number) => call<string>(admin, 'save_property_unit', {
    p_id: null, p_code: code, p_project: project?.id ?? null, p_kind: kind, p_name_bn: name, p_name_en: nameEn, p_floor: floor, p_area: area,
  });
  const list = (id: string, sale: number | null, rent: number | null) => call(admin, 'set_unit_listing', {
    p_unit: id, p_published: true, p_sale: sale, p_rent: rent, p_bn: 'কাল্পনিক উদাহরণ। ছবিটি প্রতীকী।', p_en: 'A made-up example. The photo is only an illustration.',
  });
  const flat = await unit(NEW_UNIT, 'flat', 'ফ্ল্যাট 5A (কাল্পনিক)', 'Flat 5A (made up)', 5, 1450);
  await upload('unit_photo', flat, 'apartments');
  await list(flat, 10500000, 32000);
  const shop = await unit('SHOW-N1', 'shop', 'দোকান 2 (কাল্পনিক)', 'Shop 2 (made up)', 0, 280);
  await upload('unit_photo', shop, 'mirpur');
  await list(shop, null, 18000);
  // One application waiting for the admin.
  const renter = (await one(`select p.id from public.profiles p join auth.users u on u.id = p.id where u.email = 'tenant@showcase.invalid' and p.active`))?.id;
  if (renter) {
    await call(renter, 'request_flat', { p_unit: shop, p_kind: 'rent', p_price: 18000, p_note: 'কাল্পনিক আবেদন।', p_agree: true, p_request_key: randomUUID() });
  }
}

async function addApprovals(db: PGlite, engine: Engine, today: string) {
  const { rows: admins } = await db.query<{ id: string }>(`select id from public.profiles where role = 'super_admin' and active order by created_at limit 1`);
  if (!admins.length) throw new Error('The showcase has no admin.');
  const admin = admins[0].id;
  const call = <T = any>(user: string, name: string, args: Record<string, unknown> = {}) => engine.rpc<T>(user, name, args);
  const pdf = showcasePdf();
  async function upload(user: string, kind: string, ref: string) {
    const path = `${kind}/${ref}/${randomUUID()}.pdf`;
    await engine.upload(user, path, 'application/pdf', pdf.length, pdf.toString('base64'));
    await call(user, 'register_file', { p_path: path, p_doc_type: null, p_name: 'showcase.pdf' });
  }
  async function person(login: string, name: string, nameEn: string, role: string, modules: string[] | null = null) {
    const id = await engine.createAccount(`${login}@showcase.invalid`, randomBytes(24).toString('base64url'), name, nameEn);
    await call(id, 'accept_legal');
    await call(admin, 'admin_update_user', {
      p_user: id, p_role: role, p_active: true, p_can_pay_online: null, p_can_pay_cash: null, p_threshold: null, p_no_limit: false,
      p_can_verify_cash: null, p_modules: modules, p_queues: [],
    });
    return id;
  }

  /* Separate duties on the project that is being built --------------------------------------------- */

  // There is one admin, and everyone else is a user, so the admin does every step. Each step is still recorded.
  const [engineer, accountant, site] = [admin, admin, admin];
  const { rows: plans } = await db.query<{ project_id: string }>(
    `select p.project_id from public.build_plans p where p.status = 'running'
       and exists (select 1 from public.build_gate_signs g where g.project_id = p.project_id and g.gate = 'ground_floor')
     order by p.created_at limit 1`);
  const project = plans[0]?.project_id;
  if (project) {
    const [{ approval_limit: limit }] = await engine.select<{ approval_limit: number | null }>(admin, 'build_plans', { eq: { project_id: project } });
    if (limit === null) await call(admin, 'set_build_limit', { p_project: project, p_limit: 50000 });

    const supplier = (name: string, nameEn: string) => call<string>(admin, 'save_supplier', { p_id: null, p_name: name, p_name_en: nameEn });
    const first = await supplier('পাহাড় ট্রেডিং (কাল্পনিক)', 'Pahar Trading (made up)');
    const second = await supplier('সাগর বিল্ডার্স মার্ট (কাল্পনিক)', 'Sagor Builders Mart (made up)');
    const contractor = await supplier('আকাশ কনস্ট্রাকশন (কাল্পনিক ঠিকাদার)', 'Akash Construction (made-up contractor)');
    const stages = await engine.select<{ id: string }>(admin, 'build_stages', { eq: { project_id: project }, order: 'sort' });
    const stage = stages[3].id;

    const request = async (item: string, quantity: number, prices: [string, number][]) => {
      const id = await call<string>(site, 'add_build_request', {
        p_project: project, p_item: item, p_quantity: quantity, p_stage: stage, p_needed_by: today, p_note: '', p_request_key: randomUUID(),
      });
      for (const [from, price] of prices) await call(accountant, 'add_build_quote', { p_request: id, p_supplier: from, p_unit_price: price, p_note: '' });
      return id;
    };
    await request('cement', 400, [[first, 545], [second, 538]]); // waiting for the admin
    const steel = await request('steel', 3000, [[first, 97], [second, 95.5]]);
    const all = await call<{ id: string; quotes: { id: string; unit_price: number }[] }[]>(admin, 'list_build_requests', { p_project: project });
    await call(admin, 'decide_build_request', { p_id: steel, p_approve: true, p_quote: all.find((r) => r.id === steel)!.quotes[0].id, p_note: '' });
    await call(accountant, 'buy_build_request', {
      p_id: steel, p_day: today, p_quantity: 1800, p_invoice: 'SHOW-REQ', p_note: '', p_paid_now: 100000, p_paid_by: 'bank', p_request_key: randomUUID(),
    });
    const tiles = await request('tiles', 100, [[first, 1250]]);
    await call(admin, 'decide_build_request', { p_id: tiles, p_approve: false, p_quote: null, p_note: 'এই কাজ এখনো শুরু হয়নি।' });

    /* A contractor's bills: one approved, and one waiting for the admin ------------------------------ */

    const contract = await call<string>(admin, 'add_build_contract', {
      p_project: project, p_supplier: contractor, p_stage: stage, p_title_bn: 'শাটারিং ও ঢালাইয়ের কাজ (কাল্পনিক)', p_title_en: 'Shuttering and casting (made up)',
      p_amount: 2400000, p_retention: 5,
    });
    const bill = async (claimed: number, certified: number, note: string) => {
      const id = await call<string>(site, 'submit_build_bill', { p_contract: contract, p_day: today, p_claimed: claimed, p_note: '', p_request_key: randomUUID() });
      await upload(site, 'bill_doc', id);
      await call(engineer, 'certify_build_bill', { p_id: id, p_percent: certified, p_note: note });
      return id;
    };
    await call(admin, 'decide_build_bill', { p_id: await bill(30, 27.5, 'একটি অংশের কাজ বাকি, তাই কম ধরা হয়েছে।'), p_approve: true, p_note: '' });
    await call(accountant, 'add_supplier_payment', {
      p_project: project, p_supplier: contractor, p_day: today, p_amount: 400000, p_paid_by: 'bank', p_reference: 'SHOWCASE', p_note: '', p_request_key: randomUUID(),
    });
    await bill(45, 45, '');
  }

  /* Flats, rent and instalments ------------------------------------------------------------------------- */

  async function customer(login: string, number: number, name: string, nameEn: string, role: string) {
    const id = await person(login, name, nameEn, role);
    await call(id, 'save_personal_data', { p_user: id, p_full_name: '', p_phone: `010000000${number}`, p_nid: `10000000${number}`, p_bank: '' });
    return id;
  }
  const tenant = await customer('tenant', 81, 'ইমরান আলী (কাল্পনিক)', 'Imran Ali (made up)', 'landowner');
  const buyer = await customer('buyer', 82, 'রুবিনা খানম (কাল্পনিক)', 'Rubina Khanam (made up)', 'landowner');
  // The phone code is made here and never sent.
  await call(tenant, 'request_phone_code', { p_user: tenant });
  const message = (await engine.unsentMessages()).find((m) => m.user_id === tenant && /\d{6}/.test(m.body));
  await call(tenant, 'verify_phone_code', { p_user: tenant, p_code: /\d{6}/.exec(message?.body ?? '')?.[0] ?? '', p_consent: true });
  await upload(tenant, 'nid', tenant); // a page that says it is not a real document
  // The showcase has only made-up people. On the real site, this permission needs a login with a password.
  await db.query('update public.profiles set can_see_personal = true where id = $1', [admin]);
  await call(admin, 'verify_nid', { p_user: tenant });
  await db.query('update public.profiles set can_see_personal = false where id = $1', [admin]);

  const { rows: finished } = await db.query<{ project_id: string }>(`select project_id from public.build_plans where status = 'finished' order by created_at limit 1`);
  const unit = (code: string, kind: string, name: string, nameEn: string, floor: number, area: number) => call<string>(admin, 'save_property_unit', {
    p_id: null, p_code: code, p_project: finished[0]?.project_id ?? null, p_kind: kind, p_name_bn: name, p_name_en: nameEn, p_floor: floor, p_area: area,
  });
  const flat = await unit(FIRST_UNIT, 'flat', 'ফ্ল্যাট 3A (কাল্পনিক)', 'Flat 3A (made up)', 3, 1250);
  const forSale = await unit('SHOW-4B', 'flat', 'ফ্ল্যাট 4B (কাল্পনিক)', 'Flat 4B (made up)', 4, 1380);
  await unit('SHOW-G1', 'shop', 'নিচতলার দোকান 1 (কাল্পনিক)', 'Ground-floor shop 1 (made up)', 0, 320);
  await unit('SHOW-P1', 'parking', 'পার্কিং 1 (কাল্পনিক)', 'Parking space 1 (made up)', 0, 135);
  const agreement = (doc: Record<string, unknown>) => call<string>(admin, 'save_property_agreement', { p_id: null, p_revision: null, p_doc: doc });

  const rent = await agreement({
    unit_id: flat, user_id: tenant, kind: 'rent', starts_on: `${today.slice(0, 7)}-01`, amount: 28000, service_charge: 3500, deposit: 56000, due_day: 10,
  });
  await upload(admin, 'agreement', rent);
  await call(admin, 'activate_agreement', { p_id: rent, p_revision: 1, p_lawyer: '', p_lawyer_no: '', p_legal_date: null });
  const charges = await engine.select<{ kind: string; due_id: string }>(admin, 'property_charges', { eq: { agreement_id: rent, kind: 'deposit' } });
  const payment = await call<string>(tenant, 'create_payment', {
    p_due: charges[0].due_id, p_method: 'cash', p_amount: 56000, p_paid_on: today, p_note: '', p_request_key: randomUUID(),
  });
  const [{ status }] = await engine.select<{ status: string }>(admin, 'payments', { eq: { id: payment } });
  if (status === 'awaiting_approval') await call(admin, 'approve_payment', { p_id: payment });
  await call(admin, 'verify_cash_payment', { p_id: payment, p_receipt_no: 'SHOW-DEPOSIT' });

  // A sale stays a draft, because the website's legal text is not final.
  const first = new Date(Date.parse(today) + 30 * 86400000).toISOString().slice(0, 10);
  await agreement({
    unit_id: forSale, user_id: buyer, kind: 'sale', starts_on: today, amount: 9500000, installments: splitPrice(9500000, 2000000, first, 24),
  });
}
