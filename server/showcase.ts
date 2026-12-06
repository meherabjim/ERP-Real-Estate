/**
 * Fills a separate, empty database with made-up records for showing how the website works.
 * It acts as ordinary users through the same functions as the website, so every rule applies.
 *
 * Everything here is invented: people, phone numbers (010 is not used by any operator), NIDs,
 * companies, sign-offs, prices and quantities. Nothing comes from a real person or soil report.
 * Photos are CC0 and only illustrate (see showcase-photos/credits.json). The website always says this.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import type { Engine } from '../src/backend/engine';
import { calculateEstimate } from '../src/estimator/calc';
import { createFirstAdmin } from './app';

/** A made-up pile design for step 6. It is not from any engineer. */
const SHOWCASE_DESIGN = { pile_count: 60, pile_type: 'bored', diameter_m: 0.508, length_m: 18.288, load_test: 'required' };
const GATES = ['papers', 'survey', 'soil_test', 'architect', 'settlement', 'structure', 'rajuk', 'site_ready', 'piling', 'ground_floor'];

/** The smallest useful PDF. It says what it is, so nobody can mistake it for a real document. */
export function showcasePdf(): Buffer {
  const text = 'BT /F1 22 Tf 60 740 Td (Showcase file. This is not a real document.) Tj ET';
  const parts = [
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const at = parts.map((p, n) => { const start = pdf.length; pdf += `${n + 1} 0 obj\n${p}\nendobj\n`; return start; });
  const table = pdf.length;
  pdf += `xref\n0 6\n0000000000 65535 f \n${at.map((x) => `${String(x).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${table}\n%%EOF`;
  return Buffer.from(pdf, 'latin1');
}

/** Repeatable "random" numbers from 0 to 1, so the showcase looks the same every time. */
function numbers(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

/** When each material is used, as shares of the project's length, and its starting price. */
const USE: Record<string, { from: number; to: number; price: number }> = {
  cement: { from: 0.06, to: 0.75, price: 510 }, sand: { from: 0.06, to: 0.75, price: 1850 }, stone: { from: 0.06, to: 0.62, price: 3300 },
  steel: { from: 0.06, to: 0.62, price: 92 }, wire: { from: 0.06, to: 0.62, price: 125 }, bricks: { from: 0.5, to: 0.75, price: 12 },
  pipes: { from: 0.6, to: 0.85, price: 140 }, cables: { from: 0.6, to: 0.85, price: 48 }, sanitary: { from: 0.74, to: 0.85, price: 24000 },
  windows: { from: 0.74, to: 0.92, price: 4200 }, doors: { from: 0.76, to: 0.92, price: 9500 }, tiles: { from: 0.74, to: 0.95, price: 940 },
  paint: { from: 0.85, to: 0.97, price: 430 },
};
/** The stage (0 to 7) that most work belongs to at this point in the project. */
const stageAt = (f: number) => (f < 0.06 ? 0 : f < 0.18 ? 1 : f < 0.32 ? 2 : f < 0.62 ? 3 : f < 0.75 ? 4 : f < 0.97 ? 6 : 7);
const stageFor = (item: string, f: number) => (['pipes', 'cables', 'sanitary'].includes(item) ? 5 : item === 'bricks' ? 4 : stageAt(f));
const WINDOWS = [[0, 0.06], [0.06, 0.18], [0.18, 0.32], [0.32, 0.62], [0.5, 0.75], [0.6, 0.85], [0.72, 0.97], [0.96, 1]];
const WORK: [string, string][] = [
  ['সাইট পরিষ্কার করে বেড়া ও পানির ব্যবস্থা করা হয়েছে।', 'The site was cleared, fenced and given a water supply.'],
  ['নকশা অনুযায়ী পাইলের খাঁচা বসিয়ে ঢালাই করা হয়েছে।', 'Pile cages were placed and cast as shown in the design.'],
  ['পাইল ক্যাপ ও নিচতলার কলামের রড বাঁধা ও ঢালাই হয়েছে।', 'Steel was fixed and concrete cast for pile caps and ground-floor columns.'],
  ['ওপরের তলার কলাম, বিম ও ছাদের কাজ হয়েছে।', 'Columns, beams and slabs were built on the upper floors.'],
  ['দেয়ালের গাঁথনি ও প্লাস্টারের কাজ হয়েছে।', 'Wall brickwork and plastering were done.'],
  ['পানির পাইপ ও বিদ্যুতের তার বসানো হয়েছে।', 'Water pipes and electric cables were installed.'],
  ['টাইলস, দরজা, জানালা ও রঙের কাজ হয়েছে।', 'Tiles, doors, windows and painting were done.'],
  ['শেষ পরীক্ষা করে হস্তান্তরের কাজ গোছানো হয়েছে।', 'Final checks were made and the handover was prepared.'],
];

export async function fillShowcase(db: PGlite, engine: Engine, photoDir: string, today: string) {
  const { rows } = await db.query<{ n: number }>('select count(*)::int as n from auth.users');
  if (rows[0].n > 0) throw new Error('The showcase can only be added to an empty database.');
  const random = numbers(42);
  const pdf = showcasePdf();
  const photo = (name: string) => readFileSync(join(photoDir, `${name}.jpg`));
  const call = <T = any>(user: string, name: string, args: Record<string, unknown> = {}) => engine.rpc<T>(user, name, args);
  async function upload(user: string, kind: string, ref: string, data: Buffer, type: string, name: string, docType: string | null = null) {
    const path = `${kind}/${ref}/${randomUUID()}.${type === 'application/pdf' ? 'pdf' : 'jpg'}`;
    await engine.upload(user, path, type, data.length, data.toString('base64'));
    return call<string>(user, 'register_file', { p_path: path, p_doc_type: docType, p_name: name });
  }

  /* People and settings ------------------------------------------------------------------- */

  const admin = await createFirstAdmin(db, 'admin@button.invalid', randomBytes(32).toString('base64url'), 'অ্যাডমিন', 'Admin');
  await call(admin, 'accept_legal');
  await engine.update(admin, 'company_profile', { key: 'main' }, {
    name_bn: 'প্রদর্শনী রিয়েল এস্টেট', name_en: 'Showcase Real Estate',
    about_bn: 'ওয়েবসাইট কীভাবে কাজ করে তা দেখানোর জন্য তৈরি। এখানকার সব তথ্য কাল্পনিক।',
    about_en: 'Made to show how this website works. All the information here is made up.',
  });
  for (const key of ['application_fee', 'site_visit_fee']) await engine.update(admin, 'payment_items', { key }, { active: true });

  let number = 0;
  async function person(name: string, nameEn: string, role: string, more: Record<string, unknown> = {}) {
    number += 1;
    const id = await engine.createAccount(`person${number}@showcase.invalid`, randomBytes(24).toString('base64url'), name, nameEn);
    await call(id, 'accept_legal');
    await call(admin, 'admin_update_user', {
      p_user: id, p_role: role, p_active: true, p_can_pay_online: null, p_can_pay_cash: null, p_threshold: null, p_no_limit: false,
      p_can_verify_cash: null, p_modules: null, p_queues: [], ...more,
    });
    return id;
  }
  // There is one admin, and everyone else is a user, so the admin does all the office and construction work.
  const staff = admin;
  const customers: string[] = [];
  for (const [bn, en, role] of [
    ['রাশেদ করিম', 'Rashed Karim', 'landowner'], ['নাসরিন আক্তার', 'Nasrin Akter', 'landowner'], ['ফারহানা ইসলাম', 'Farhana Islam', 'landowner'],
    ['কামরুল হাসান', 'Kamrul Hasan', 'landowner'], ['সাবিনা ইয়াসমিন', 'Sabina Yasmin', 'landowner'], ['জাহিদ হোসেন', 'Jahid Hossain', 'landowner'],
  ]) {
    const id = await person(`${bn} (কাল্পনিক)`, `${en} (made up)`, role);
    await call(id, 'save_personal_data', { p_user: id, p_full_name: '', p_phone: `010000000${String(number).padStart(2, '0')}`, p_nid: `10000000${String(number).padStart(2, '0')}`, p_bank: '' });
    customers.push(id);
  }

  /* Land applications at every stage --------------------------------------------------------- */

  const PLACES: [string, string, number, number, number][] = [
    ['উত্তরা', 'Uttara', 5, 23.8759, 90.3795], ['মোহাম্মদপুর', 'Mohammadpur', 6, 23.7662, 90.3589], ['মিরপুর', 'Mirpur', 4, 23.8223, 90.3654],
    ['বাড্ডা', 'Badda', 7, 23.7805, 90.4267], ['খিলগাঁও', 'Khilgaon', 5, 23.7509, 90.4253], ['বসুন্ধরা', 'Bashundhara', 8, 23.8151, 90.4255],
    ['ধানমন্ডি', 'Dhanmondi', 5, 23.7461, 90.3742], ['যাত্রাবাড়ী', 'Jatrabari', 3, 23.7104, 90.4349],
  ];
  const GOALS = ['approved', 'approved', 'approved', 'site_visit', 'document_review', 'returned', 'submitted', 'draft'];
  const docs = await engine.select<{ key: string; required: boolean }>(admin, 'document_types');
  const act = (user: string, id: string, action: string, reason = '') => call(user, 'transition_application', { p_id: id, p_action: action, p_reason: reason });
  const approved: string[] = [];
  for (const [n, goal] of GOALS.entries()) {
    const [area, , katha, latitude, longitude] = PLACES[n];
    const owner = customers[n % customers.length];
    const id = await call<string>(owner, 'save_application', {
      p_id: null, p_owner: owner,
      p_form: { area_name: area, address: `${area}, ঢাকা (কাল্পনিক ঠিকানা)`, dag_no: String(100 + n), khatian_no: String(200 + n), area_katha: katha, road_width: 20, land_type: 'vacant', declaration: true },
    });
    for (const d of docs.filter((x) => x.required)) await upload(owner, 'application_doc', id, pdf, 'application/pdf', 'showcase.pdf', d.key);
    if (goal === 'draft') continue;
    await act(owner, id, 'submit');
    if (goal === 'submitted') continue;
    await act(staff, id, 'start_review');
    if (goal === 'document_review') continue;
    const files = await engine.select<{ id: string; doc_type: string }>(staff, 'files', { eq: { kind: 'application_doc', ref_id: id } });
    if (goal === 'returned') {
      await call(staff, 'review_document', { p_file: files[0].id, p_status: 'problem', p_note: 'লেখা পরিষ্কার নয়। আবার দিন।' });
      await act(staff, id, 'return', 'একটি কাগজ পরিষ্কার করে আবার দিন।');
      continue;
    }
    for (const f of files) await call(staff, 'review_document', { p_file: f.id, p_status: 'accepted' });
    for (const due of await engine.select<{ id: string; amount: number; item_key: string }>(admin, 'payment_dues', { eq: { application_id: id } })) {
      const payment = await call<string>(owner, 'create_payment', { p_due: due.id, p_method: 'cash', p_amount: due.amount, p_paid_on: today, p_note: '', p_request_key: randomUUID() });
      const [{ status }] = await engine.select<{ status: string }>(admin, 'payments', { eq: { id: payment } });
      if (status === 'awaiting_approval') await call(admin, 'approve_payment', { p_id: payment });
      await call(admin, 'verify_cash_payment', { p_id: payment, p_receipt_no: `SHOW-${n + 1}-${due.item_key}` });
    }
    await act(staff, id, 'papers_ok');
    await call(staff, 'schedule_visit', { p_id: id, p_at: new Date(Date.now() + 2 * 86400000).toISOString() });
    if (goal === 'site_visit') continue;
    await upload(staff, 'site_photo', id, photo(n === 1 ? 'skyline' : 'mirpur'), 'image/jpeg', 'illustration.jpg');
    await call(staff, 'complete_visit', {
      p_id: id, p_checklist: { access_road: true, road_width_ft: 20, flood_risk: false, boundary_clear: true, utilities: 'পানি ও বিদ্যুৎ আছে' },
      p_latitude: latitude, p_longitude: longitude, p_score: 80 + n, p_suitable: true, p_notes: 'কাল্পনিক পরিদর্শন।',
    });
    await act(admin, id, 'approve');
    approved.push(id);
  }

  /* Projects ------------------------------------------------------------------------------------ */

  const PHOTOS = ['apartments', 'site', 'skyline'];
  const NAMES = [['উত্তরা ভবন (কাল্পনিক)', 'Uttara building (made up)'], ['মোহাম্মদপুর ভবন (কাল্পনিক)', 'Mohammadpur building (made up)'], ['মিরপুর ভবন (কাল্পনিক)', 'Mirpur building (made up)']];
  const projects: string[] = [];
  for (const [n, app] of approved.entries()) {
    const id = await call<string>(admin, 'link_application_project', { p_id: app, p_project: null, p_name: NAMES[n][0] });
    const [area, areaEn, , latitude, longitude] = PLACES[n];
    await call(admin, 'save_project', {
      p_id: id, p_name: NAMES[n][0], p_name_en: NAMES[n][1], p_location: `${area}, ঢাকা`, p_location_en: `${areaEn}, Dhaka`,
      p_description: 'কাল্পনিক প্রকল্প। ছবিটি প্রতীকী, এই প্রকল্পের নয়। ম্যাপে শুধু এলাকাটি দেখানো হয়েছে।',
      p_description_en: 'A made-up project. The photo is only an illustration, not this project. The map shows only the area.',
      p_latitude: latitude, p_longitude: longitude,
    });
    await upload(admin, 'project_photo', id, photo(PHOTOS[n]), 'image/jpeg', 'illustration.jpg');
    await call(admin, 'set_project_published', { p_id: id, p_published: true });
    projects.push(id);
  }

  // Land and shares are shown as "coming soon". They cannot be sold, because the legal text is only a draft.
  for (const offer of [
    { kind: 'share', project_id: projects[1], title_bn: 'মোহাম্মদপুর প্রকল্পের শেয়ার (কাল্পনিক)', title_en: 'Mohammadpur project shares (made up)', address_bn: 'মোহাম্মদপুর, ঢাকা', address_en: 'Mohammadpur, Dhaka', latitude: 23.7662, longitude: 90.3589, land_katha: 6, unit_price: 100000, total_units: 100, min_units: 1, max_units: 10, picture: 'site' },
    { kind: 'land', project_id: null, title_bn: '5 কাঠার প্লট, খিলগাঁও (কাল্পনিক)', title_en: '5 katha plot, Khilgaon (made up)', address_bn: 'খিলগাঁও, ঢাকা', address_en: 'Khilgaon, Dhaka', latitude: 23.7509, longitude: 90.4253, land_katha: 5, unit_price: 5000000, total_units: 1, min_units: 1, max_units: 1, picture: 'mirpur' },
  ]) {
    const { picture, ...doc } = offer;
    const id = await call<string>(admin, 'save_offer', {
      p_id: null, p_revision: null,
      p_doc: {
        ...doc, pay_days: 14, opens_on: `${Number(today.slice(0, 4)) + 1}-12-31`,
        description_bn: 'কাল্পনিক অফার। কিছু বিক্রি হচ্ছে না, ছবিটিও প্রতীকী।', description_en: 'A made-up offer. Nothing is for sale, and the photo is only an illustration.',
      },
    });
    const revision = async () => (await engine.select<{ revision: number }>(admin, 'offers', { eq: { id } }))[0].revision;
    await upload(admin, 'offer_photo', id, photo(picture), 'image/jpeg', 'illustration.jpg');
    await upload(admin, 'offer_legal', id, pdf, 'application/pdf', 'showcase.pdf');
    await call(admin, 'record_offer_review', {
      p_id: id, p_revision: await revision(), p_lawyer: 'কাল্পনিক আইনজীবী', p_lawyer_no: 'SHOWCASE', p_date: today, p_note: 'শুধু দেখানোর জন্য। এটি আসল আইনি যাচাই নয়।',
    });
    await call(admin, 'set_offer_status', { p_id: id, p_revision: await revision(), p_status: 'upcoming' });
  }

  /* Construction ----------------------------------------------------------------------------------- */

  const suppliers: string[] = [];
  for (const [bn, en] of [['মেঘ ট্রেডার্স (কাল্পনিক)', 'Megh Traders (made up)'], ['নদী স্টিল (কাল্পনিক)', 'Nodi Steel (made up)'], ['আলো হার্ডওয়্যার (কাল্পনিক)', 'Alo Hardware (made up)']]) {
    suppliers.push(await call<string>(admin, 'save_supplier', { p_id: null, p_name: bn, p_name_en: en }));
  }
  const supplierFor = (item: string) => suppliers[['cement', 'sand', 'stone', 'bricks'].includes(item) ? 0 : ['steel', 'wire'].includes(item) ? 1 : 2];

  // The planned materials come from the website's own estimate, with its starting values and 6 floors.
  const defaults = await call<{ key: string; value: unknown }[]>(admin, 'estimate_defaults');
  const inputs = { ...Object.fromEntries(defaults.map((d) => [d.key, d.value])), floors: 6, pileCount: 60 };
  await call(admin, 'save_estimate', {
    p_id: null, p_revision: null, p_name: '6 তলা ভবন (কাল্পনিক)', p_project: projects[0], p_inputs: inputs, p_confirmed: {}, p_soil_report: null,
  });
  const { total } = calculateEstimate(inputs).quantities;
  const planned: Record<string, number> = { ...Object.fromEntries(Object.entries(total).map(([k, v]) => [k, Math.round(v)])),
    wire: 450, pipes: 3200, cables: 14000, sanitary: 36, windows: 620, doors: 110, paint: 2600 };

  const addMonths = (month: string, n: number) => {
    const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + n, 1));
    return d.toISOString().slice(0, 7);
  };
  const monthEnd = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const lastMonth = addMonths(today.slice(0, 7), -1); // the last month that has ended

  /** Adds `elapsed` months of records to a project planned to take `length` months. They end last month. */
  async function build(project: string, length: number, elapsed: number) {
    const first = addMonths(lastMonth, 1 - elapsed);
    const month = (n: number) => addMonths(first, n);
    const save = async (status: string, revision: number | null, budget: Record<string, number>) => call(admin, 'save_build_plan', {
      p_project: project, p_revision: revision, p_starts: `${first}-01`, p_ends: monthEnd(month(length - 1)), p_status: status, p_budget: budget, p_planned: planned,
    });
    const BUDGET = { material: 52000000, labour: 13500000, equipment: 4200000, service: 3600000, fee: 900000, other: 1500000 };
    await save('running', null, BUDGET);
    const stages = (await engine.select<{ id: string }>(admin, 'build_stages', { eq: { project_id: project }, order: 'sort' })).map((s) => s.id);

    // The first seven steps are signed before work starts. The last three are signed as the work reaches them.
    const ahead = [0, 0, 0, 0, 0, 0, 0, 0.06, 0.18, 0.32];
    const signDay = ahead.map((f) => (f === 0 ? `${first}-01` : `${month(Math.floor(f * length))}-01`));
    for (const [n, gate] of GATES.entries()) {
      if (signDay[n] > monthEnd(lastMonth)) break;
      await call(admin, 'sign_build_gate', {
        p_project: project, p_gate: gate, p_day: signDay[n], p_signed_by: 'কাল্পনিক প্রকৌশলী', p_role: 'কাল্পনিক পদবি', p_license: `SHOWCASE-${n + 1}`, p_note: 'শুধু দেখানোর জন্য, আসল সই নয়।', p_design: SHOWCASE_DESIGN,
      });
    }

    const cost = (day: string, item: string, quantity: number, price: number, more: Record<string, unknown> = {}) => call<string>(staff, 'add_build_cost', {
      p_project: project, p_day: day, p_item: item, p_quantity: quantity, p_unit_price: Math.round(price * 100) / 100, p_stage: null, p_supplier: null,
      p_invoice: '', p_note: '', p_paid_now: 0, p_paid_by: 'bank', p_request_key: randomUUID(), ...more,
    });
    const owed = new Map<string, number>();
    const pay = async (supplier: string, day: string, amount: number) => {
      const value = Math.round(amount * 100) / 100;
      if (value <= 0) return;
      owed.set(supplier, (owed.get(supplier) ?? 0) - value);
      await call(staff, 'add_supplier_payment', {
        p_project: project, p_supplier: supplier, p_day: day, p_amount: value, p_paid_by: 'bank', p_reference: 'SHOWCASE', p_note: '', p_request_key: randomUUID(),
      });
    };

    const bought: Record<string, number> = {};
    const used: Record<string, number> = {};
    await cost(`${first}-01`, 'design', 1, 1850000);
    await cost(`${first}-01`, 'approvals', 1, 780000);

    for (let n = 0; n < elapsed; n += 1) {
      const m = month(n);
      const from = n / length;
      const middle = (n + 0.5) / length;
      const rise = 1 + n * 0.004; // prices go up slowly
      for (const s of suppliers) await pay(s, `${m}-04`, owed.get(s) ?? 0); // last month's balance

      for (const [item, u] of Object.entries(USE)) {
        if (middle < u.from || middle > u.to) continue;
        // How much should have been used by the end of this month, plus a little kept in stock.
        const share = Math.min(1, ((n + 1) / length - u.from) / (u.to - u.from));
        const target = Math.round(planned[item] * share * 0.985);
        const buy = Math.round(target * (1 + random() * 0.03)) - (bought[item] ?? 0);
        if (buy > 0) {
          const price = u.price * rise * (0.98 + random() * 0.05);
          const supplier = supplierFor(item);
          const amount = Math.round(buy * Math.round(price * 100)) / 100;
          const paid = Math.round(amount * 0.7);
          await cost(`${m}-06`, item, buy, price, { p_supplier: supplier, p_stage: stages[stageFor(item, middle)], p_invoice: `SHOW-${m}-${item}`, p_paid_now: paid });
          owed.set(supplier, (owed.get(supplier) ?? 0) + amount - paid);
          bought[item] = (bought[item] ?? 0) + buy;
        }
        const use = Math.min(target, bought[item] ?? 0) - (used[item] ?? 0);
        if (use > 0) {
          await call(staff, 'add_build_usage', {
            p_project: project, p_day: `${m}-22`, p_item: item, p_quantity: use, p_stage: stages[stageFor(item, middle)], p_note: '', p_request_key: randomUUID(),
          });
          used[item] = (used[item] ?? 0) + use;
        }
      }

      const main = stages[stageAt(middle)];
      const crew = async (item: string, days: number, price: number, stage = main) => cost(`${m}-25`, item, Math.round(days * (0.9 + random() * 0.2)), price * rise, { p_stage: stage });
      await crew('mistri', 90, 950);
      await crew('helper', 150, 650);
      if (middle >= 0.06 && middle < 0.62) {
        await crew('rod_crew', 70, 900);
        await crew('mixer', 12, 2500);
        await crew('shuttering', 22, 3000);
      }
      if (middle >= 0.06 && middle < 0.18) await crew('piling_rig', 20, 14000, stages[1]);
      if (middle >= 0.6 && middle < 0.85) await crew('fitters', 60, 1000, stages[5]);
      if (middle >= 0.85 && middle < 0.97) await crew('painters', 80, 850, stages[6]);
      await cost(`${m}-26`, 'transport', 4 + Math.round(random() * 5), 4500 * rise);
      if (n % 4 === 1) await cost(`${m}-27`, 'testing', 3, 6500 * rise);
      await cost(`${m}-27`, 'site_costs', 1, 21000 * rise * (0.9 + random() * 0.2));

      // Each stage that was worked on this month gets a diary entry. The last month reaches its planned end exactly.
      for (const [s, [a, b]] of WINDOWS.entries()) {
        const end = (n + 1) / length;
        if (end <= a || from >= b || signDay[[6, 7, 8, 9, 9, 9, 9, 9][s]] > `${m}-28`) continue;
        const progress = Math.min(100, Math.round(((end - a) / (b - a)) * 100));
        const diary = await call<string>(staff, 'add_build_diary', {
          p_project: project, p_day: `${m}-28`, p_stage: stages[s], p_body: WORK[s][0], p_body_en: WORK[s][1],
          p_workers: 12 + Math.round(random() * 14), p_progress: progress, p_request_key: randomUUID(),
        });
        const picture = s === 0 ? 'digger' : s < 3 ? 'rebar' : s === 3 ? 'site' : null;
        if (picture && n % 3 === 0) await upload(staff, 'build_photo', diary, photo(picture), 'image/jpeg', 'illustration.jpg');
      }
    }

    // A wrong entry and its correction, to show that nothing is ever deleted.
    const wrong = await cost(`${lastMonth}-27`, 'transport', 40, 4500);
    await call(admin, 'reverse_build_entry', { p_kind: 'cost', p_id: wrong, p_reason: '4 ট্রিপের জায়গায় ভুলে 40 লেখা হয়েছিল।' });

    const [{ revision }] = await engine.select<{ revision: number }>(admin, 'build_plans', { eq: { project_id: project } });
    if (elapsed === length) {
      for (const s of suppliers) await pay(s, monthEnd(lastMonth), owed.get(s) ?? 0);
      await save('finished', revision, BUDGET);
      await call(admin, 'close_build_month', { p_project: project, p_month: `${lastMonth}-01` });
    } else {
      await call(admin, 'close_build_month', { p_project: project, p_month: `${addMonths(lastMonth, -1)}-01` });
    }
  }
  await build(projects[0], 48, 48); // a finished four-year project
  await build(projects[1], 36, 14); // still being built
  // The third has only just been approved. Its first three steps are signed, so no building work can start.
  await call(admin, 'save_build_plan', { p_project: projects[2], p_revision: null, p_starts: today, p_ends: monthEnd(addMonths(today.slice(0, 7), 29)), p_status: 'running', p_budget: {}, p_planned: planned });
  for (const [n, gate] of GATES.slice(0, 3).entries()) {
    await call(admin, 'sign_build_gate', { p_project: projects[2], p_gate: gate, p_day: today, p_signed_by: 'কাল্পনিক প্রকৌশলী', p_role: 'কাল্পনিক পদবি', p_license: `SHOWCASE-${n + 1}`, p_note: 'শুধু দেখানোর জন্য, আসল সই নয়।' , p_design: SHOWCASE_DESIGN });
  }
  await db.query('delete from auth.sessions');
}
