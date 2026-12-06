// The one user dashboard: the newest project, investing, flats, all applications, and masked personal details.
// node user-flow.mjs <address of an empty trial site> <address of a trial showcase>. Fake data only.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const [base, show] = process.argv.slice(2);
for (const u of [base, show]) if (!u || /:517[3-5]\b/.test(u)) throw new Error('Give two trial addresses. Never test on the real website or the showcase.');
const SHOTS = process.env.SHOTS ?? 'browser-results';
mkdirSync(SHOTS, { recursive: true });
const b = await chromium.launch({ channel: 'msedge', headless: true });
let fails = 0;
const problems = [];
const ok = (n, c, x = '') => { if (!c) fails += 1; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${c ? '' : String(x).replace(/\s+/g, ' ').slice(0, 600)}`); };
const BN = /[ঀ-৲৴-৿]/; // Bangla letters, except the taka sign
const bangla = (t) => t.replaceAll('বাংলা', '').split('\n').filter((l) => BN.test(l)).join(' | ');
const watch = (p) => {
  p.setDefaultTimeout(20000);
  p.on('pageerror', (e) => problems.push(e.message));
  p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/400 \(Bad Request\)/.test(m.text())) problems.push(m.text().slice(0, 300)); });
  return p;
};
const open = async (lang = 'en', size = { width: 1440, height: 950 }, theme = 'light') => {
  const c = await b.newContext({ viewport: size });
  await c.addInitScript(([l, t]) => { try { localStorage.setItem('erp:lang', l); localStorage.setItem('erp:theme', t); } catch { /* no storage */ } }, [lang, theme]);
  return watch(await c.newPage());
};
const text = (p) => p.locator('body').innerText();
const main = (p) => p.locator('main').innerText();
const go = async (p, r) => { await p.evaluate((x) => { location.hash = `#/${x}`; }, r); await p.waitForTimeout(1800); };
const btn = (p, n) => p.getByRole('button', { name: n, exact: true });
const dlg = (p) => p.locator('dialog[open]').last();
const field = (p, l) => dlg(p).getByLabel(l, { exact: false }).first();
const save = async (p, n = 'Save') => { await dlg(p).getByRole('button', { name: n, exact: true }).click(); await p.waitForFunction(() => !document.querySelector('dialog[open]')); await p.waitForTimeout(1500); };
/** Calls the server as the person logged in on this page. Only for setting things up quickly. */
const api = async (p, action, body) => {
  const r = await p.evaluate(async ([a, x]) => (await fetch(`/api/${a}`, { method: 'POST', headers: { 'X-ERP': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(x) })).json(), [action, body]);
  if (r.error) throw new Error(`${action} ${body.name ?? ''}: ${r.error} ${r.detail ?? ''}`);
  return r.data;
};
const rpc = (p, name, args = {}) => api(p, 'rpc', { name, args });
const upload = async (p, kind, ref, pdf, docType = null) => {
  const path = await p.evaluate(async ([k, r, isPdf]) => {
    const name = `${k}/${r}/${crypto.randomUUID()}.${isPdf ? 'pdf' : 'png'}`;
    let body = new Blob(['%PDF-1.4\n%%EOF']);
    if (!isPdf) {
      const c = document.createElement('canvas'); c.width = 640; c.height = 400;
      const x = c.getContext('2d'); x.fillStyle = '#2f6f9f'; x.fillRect(0, 0, 640, 400);
      body = await new Promise((done) => { c.toBlob(done, 'image/png'); });
    }
    await fetch(`/api/upload?path=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'X-ERP': '1', 'Content-Type': isPdf ? 'application/pdf' : 'image/png' }, body });
    return name;
  }, [kind, ref, pdf]);
  return rpc(p, 'register_file', { p_path: path, p_doc_type: docType, p_name: pdf ? 'test.pdf' : 'test.png' });
};
const enter = async (p, url, label = 'Enter as admin') => {
  await p.goto(`${url}/admin`);
  await btn(p, label).click();
  await p.waitForFunction(() => document.querySelector('[data-app]') || document.querySelector('main section input[type=checkbox]'));
  if (!await p.locator('[data-app]').count()) {
    for (const x of await p.locator('main input[type=checkbox]').all()) await x.check();
    await p.locator('main button.btn-primary').click();
  }
  await p.waitForSelector('[data-app=office]');
  await p.waitForTimeout(1500);
};
const day = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date(Date.now() + n * 86400000));
const group = async (name, fn) => {
  console.log(`== ${name}`);
  try { await fn(); } catch (e) {
    ok(`${name} finished`, false, e.message);
    let n = 0;
    for (const c of b.contexts()) for (const q of c.pages()) await q.screenshot({ path: `${SHOTS}/failed-${n++}.png` }).catch(() => {});
  }
};

const FAKE = { email: 'test02@example.com', phone: '01000000034', nid: '1234567890' };
const full = (t) => [FAKE.nid, FAKE.phone, FAKE.email].filter((x) => t.includes(x)).length; // counts only, so nothing is printed
const A = await open();
const U = await open();
let user = '';
let offer = '';

await group('setting up', async () => {
  await enter(A, base);
  let refused = '';
  const me = await api(A, 'session', {});
  await rpc(A, 'set_personal_access', { p_user: me, p_allowed: true, p_reason: 'Checks identities' }).catch((e) => { refused = e.message; });
  ok('the account that opens without a password cannot see full details', refused.includes('password_first'), refused);
  await api(A, 'claim', { email: 'test01@example.com', password: 'made-up-pass-1' });
  await rpc(A, 'set_personal_access', { p_user: me, p_allowed: true, p_reason: 'Checks identities' });

  await U.goto(base);
  user = await api(U, 'sign-up', { email: FAKE.email, password: 'made-up-pass-1', name: 'পরীক্ষার ব্যবহারকারী', name_en: 'Test Owner 02' });
  await rpc(U, 'accept_legal');
  await rpc(U, 'save_personal_data', { p_user: user, p_full_name: '', p_phone: FAKE.phone, p_nid: FAKE.nid, p_bank: '' });
  await rpc(U, 'request_phone_code', { p_user: user });
  const code = /\d{6}/.exec((await api(A, 'unsent', {})).find((m) => m.user_id === user && /\d{6}/.test(m.body)).body)[0];
  await rpc(U, 'verify_phone_code', { p_user: user, p_code: code, p_consent: true });
  await upload(U, 'nid', user, true);
  await rpc(A, 'verify_nid', { p_user: user });

  const add = async (bn, en, starts, status = 'running') => {
    const id = await rpc(A, 'save_project', { p_id: null, p_name: bn, p_name_en: en, p_location: 'উত্তরা, ঢাকা', p_location_en: 'Uttara, Dhaka', p_description: 'পরীক্ষার প্রকল্প', p_description_en: 'A test project', p_latitude: 23.87, p_longitude: 90.38 });
    await upload(A, 'project_photo', id, false);
    // A project can be published only with approved land, so each one goes through all the steps.
    const app = await rpc(U, 'save_application', { p_id: null, p_owner: user, p_form: { area_name: en, address: 'Test address', dag_no: '1', khatian_no: '2', area_katha: 5, land_type: 'vacant', declaration: true } });
    for (const d of (await api(U, 'select', { table: 'document_types', query: {} })).filter((x) => x.required)) await upload(U, 'application_doc', app, true, d.key);
    const act = (who, action) => rpc(who, 'transition_application', { p_id: app, p_action: action, p_reason: '' });
    await act(U, 'submit');
    await act(A, 'start_review');
    for (const f of await api(A, 'select', { table: 'files', query: { eq: { kind: 'application_doc', ref_id: app } } })) await rpc(A, 'review_document', { p_file: f.id, p_status: 'accepted' });
    await act(A, 'papers_ok');
    await rpc(A, 'schedule_visit', { p_id: app, p_at: new Date(Date.now() + 86400000).toISOString() });
    await upload(A, 'site_photo', app, false);
    await rpc(A, 'complete_visit', { p_id: app, p_checklist: { access_road: true, road_width_ft: 20, flood_risk: false, boundary_clear: true, utilities: 'আছে' }, p_latitude: 23.87, p_longitude: 90.38, p_score: 80, p_suitable: true, p_notes: '' });
    await act(A, 'approve');
    await rpc(A, 'link_application_project', { p_id: app, p_project: id, p_name: null });
    await rpc(A, 'set_project_published', { p_id: id, p_published: true });
    await rpc(A, 'save_build_plan', { p_project: id, p_revision: null, p_starts: starts, p_ends: day(900), p_status: status, p_budget: {}, p_planned: {} });
    return id;
  };
  const newest = await add('নতুন ভবন', 'Newest building', day(-2));
  await add('পুরোনো ভবন', 'Older building', day(-200));
  await add('ভবিষ্যতের ভবন', 'Future building', day(60));

  // A lawyer's final text, which everyone accepts again.
  for (const d of await api(A, 'select', { table: 'legal_documents', query: {} })) {
    await api(A, 'insert', { table: 'legal_documents', row: { kind: d.kind, version: d.version + 1, title_bn: d.title_bn, title_en: d.title_en, body_bn: 'পরীক্ষার চূড়ান্ত লেখা', body_en: 'Final test text', is_placeholder: false, published: true } });
  }
  await rpc(A, 'accept_legal');
  offer = await rpc(A, 'save_offer', { p_id: null, p_revision: null, p_doc: {
    kind: 'invest', project_id: newest, title_bn: 'নতুন ভবনে বিনিয়োগ', title_en: 'Invest in Newest building', description_bn: 'পরীক্ষার বিনিয়োগের বিবরণ', description_en: 'A test investment',
    address_bn: 'উত্তরা, ঢাকা', address_en: 'Uttara, Dhaka', latitude: 23.87, longitude: 90.38, unit_price: 50000, total_units: 100, min_units: 1, max_units: 10, pay_days: 15,
  } });
  await upload(A, 'offer_photo', offer, false);
  await upload(A, 'offer_legal', offer, true);
  const rev = async () => (await api(A, 'select', { table: 'offers', query: { eq: { id: offer } } }))[0].revision;
  await rpc(A, 'record_offer_review', { p_id: offer, p_revision: await rev(), p_lawyer: 'Test Lawyer', p_lawyer_no: 'BC-1', p_date: day(0), p_note: 'Checked' });
  await rpc(A, 'set_offer_status', { p_id: offer, p_revision: await rev(), p_status: 'open' });
  for (const [code2, bn, en] of [['5A', 'ফ্ল্যাট ৫এ', 'Flat 5A'], ['6B', 'ফ্ল্যাট ৬বি', 'Flat 6B']]) {
    await rpc(A, 'save_property_unit', { p_id: null, p_code: code2, p_project: newest, p_kind: 'flat', p_name_bn: bn, p_name_en: en, p_floor: 5, p_area: 1400 });
  }
  await rpc(U, 'accept_legal');
  for (const p of [A, U]) { await p.goto(base); await p.waitForSelector('[data-app]'); await p.waitForTimeout(2500); }
});

await group('the dashboard starts with the newest project', async () => {
  const t = await main(U);
  const first = await U.locator('main section').first().innerText();
  ok('the project that started most recently comes first', first.includes('Newly started project') && first.includes('Newest building') && first.includes('Uttara, Dhaka') && first.includes('Work progress'), first);
  ok('one that has not started yet is never first', !first.includes('Future building'));
  ok('its investment is one press away', first.includes('Apply to invest') && first.includes('Welcome, Test Owner 02'), first);
  ok('everything can be started from here', ['Apply to sell land', 'Buy a flat', 'Rent a flat', 'Invest in a project', 'Building estimate', 'Make a payment', 'All my applications', 'Older building'].every((x) => t.includes(x)), t.slice(0, 1200));
  ok('the user dashboard has no land and shares', !/Buy land or shares|My land and shares|Land and shares|Buy project shares|Buy shares|Buy land/.test(t), t.match(/.{0,60}(land|Land) and shares.{0,60}/)?.[0]);
  ok('the dashboard is all in English', !bangla(t), bangla(t));
  await U.screenshot({ path: `${SHOTS}/dashboard-top.png` });
  await U.screenshot({ path: `${SHOTS}/dashboard.png`, fullPage: true });
});

await group('applying to sell land', async () => {
  await U.locator('main').getByRole('link', { name: 'Apply to sell land' }).first().click(); await U.waitForTimeout(1500);
  await btn(U, 'New application').click();
  ok('the form asks what they want to do, and the price', await field(U, 'What you want to do with the land').count() === 1 && await field(U, 'Expected price').count() === 1);
  await field(U, 'What you want to do with the land').selectOption('sell');
  await field(U, 'Area / mouza').fill('My test plot'); await field(U, 'Expected price').fill('5000000');
  await dlg(U).locator('button[type=submit]').click(); await U.waitForTimeout(2000);
  await go(U, '');
  ok('it is in the list with its next step', (await main(U)).includes('My test plot') && (await main(U)).includes('Sell or develop land') && (await main(U)).includes('Add the details and papers, then submit'));
});

await group('investing: apply, approval, then pay by shares', async () => {
  await U.locator('main section').first().getByRole('link', { name: 'Apply to invest' }).click(); await U.waitForTimeout(1800);
  let t = await main(U);
  ok('the page explains the payment and the risk', t.includes('the number of shares × ৳50,000') && t.includes('You could lose money'), t.slice(0, 1500));
  await U.fill('#book-units', '৩'); await U.fill('#book-note', `My NID is ${FAKE.nid}`);
  ok('3 shares cost ৳1,50,000', (await main(U)).includes('৳1,50,000'));
  ok('they must agree first', await btn(U, 'Send investment application').isDisabled());
  await U.locator('main input[type=checkbox]').last().check();
  await btn(U, 'Send investment application').dblclick(); await U.waitForTimeout(2500);
  await go(U, ''); t = await main(U);
  ok('pressing twice sends one application, and nothing is due yet', (t.match(/BK-\d+/g) ?? []).length === 1 && t.includes('Waiting for approval. Do not pay yet'), t.match(/All my applications[\s\S]{0,500}/)?.[0]);

  await go(A, 'profile'); await go(A, ''); await A.locator('main li a', { hasText: 'Booking and investment approval' }).click(); await A.waitForTimeout(2000);
  t = await main(A);
  ok('the admin sees the application, with the NID in its note masked', t.includes('Test Owner 02') && t.includes('My NID is ****7890') && full(t) === 0);
  await btn(A, 'Approve').click(); await A.waitForTimeout(1800);
  await go(U, 'profile'); await go(U, ''); t = await main(U);
  ok('after approval, the user is told to pay the exact amount', t.includes('Pay now') && t.includes('৳1,50,000'), t.match(/All my applications[\s\S]{0,400}/)?.[0]);
  await go(U, 'payments?tab=dues');
  ok('the payment page has the same amount', (await main(U)).includes('1,50,000'), (await main(U)).slice(0, 600));
});

await group('asking for a flat', async () => {
  await go(A, 'property');
  await A.getByRole('button', { name: 'Flat 5A: price, photos and publishing' }).click();
  await field(A, 'Show to users').check();
  await dlg(A).getByRole('button', { name: 'Save', exact: true }).click(); await A.waitForTimeout(900);
  ok('it cannot be shown without a price', (await dlg(A).innerText()).includes('Enter a sale price or a monthly rent'));
  await field(A, 'Sale price').fill('9500000'); await field(A, 'Monthly rent').fill('30000');
  await field(A, 'Details, in Bangla').fill('দক্ষিণমুখী'); await field(A, 'Details, in English').fill('South facing');
  await save(A);
  ok('the admin can see that it is shown', (await main(A)).includes('Shown to users') && (await main(A)).includes('Sale ৳95,00,000'));

  await go(U, 'profile'); await go(U, ''); await U.waitForTimeout(800);
  ok('the flat appears on the project', (await U.locator('main section').first().innerText()).includes('Buy a flat or shop (1)'), await U.locator('main section').first().innerText());
  await U.locator('main section').first().getByRole('link', { name: 'Buy a flat or shop (1)' }).click(); await U.waitForTimeout(1800);
  await go(U, ''); await U.waitForTimeout(800);
  ok('buying a flat is its own choice, without investing', (await main(U)).includes('No investment needed') && (await main(U)).includes('You can buy one without investing'));
  await U.screenshot({ path: `${SHOTS}/user-dashboard.png`, fullPage: true });
  await U.getByRole('link', { name: 'Flat 5A: apply to buy' }).click(); await U.waitForTimeout(1800);
  ok('"Apply to buy" on the dashboard opens that flat\'s form', (await dlg(U).innerText()).includes('Flat 5A') && (await dlg(U).innerText()).includes('৳95,00,000'));
  await U.keyboard.press('Escape'); await U.waitForTimeout(500);
  let t = await main(U);
  ok('it shows the price, rent and details, but not unpublished flats', ['Flat 5A', '৳95,00,000', '৳30,000', 'South facing', 'Newest building'].every((x) => t.includes(x)) && !t.includes('Flat 6B') && !bangla(t), bangla(t) || t);
  await U.screenshot({ path: `${SHOTS}/flats.png`, fullPage: true });
  await U.getByRole('button', { name: 'Flat 5A: apply to buy' }).click();
  await dlg(U).getByRole('button', { name: 'Send application' }).click(); await U.waitForTimeout(700);
  ok('they must agree first', (await dlg(U).innerText()).includes('Fill in every box'));
  await dlg(U).getByRole('checkbox').check(); await save(U, 'Send application');
  t = await main(U);
  ok('the application is saved, and cannot be sent twice', t.includes('You have applied') && /FLT-\d+/.test(t) && await U.getByRole('button', { name: 'Flat 5A: apply to buy' }).count() === 0, t);

  await go(A, ''); await A.locator('main li a', { hasText: 'Flat applications' }).click(); await A.waitForTimeout(1800);
  await btn(A, 'Approve').click(); await A.waitForTimeout(2500);
  t = await main(A);
  ok('approval makes a draft agreement for the full price', t.includes('Approved, agreement next') && t.includes('Draft') && t.includes('All instalments (1)') && t.includes('৳95,00,000'), t);
  await go(U, 'profile'); await go(U, 'flats');
  ok('nobody can apply for it any more', await U.getByRole('button', { name: /apply to/i }).count() === 0 && (await main(U)).includes('Approved, agreement next'), await main(U));
});

await group('personal details are masked for admins too', async () => {
  await go(A, 'users');
  let t = await main(A);
  ok('the list shows only masked details', t.includes('+880*****034') && t.includes('****7890') && t.includes('t***@example.com') && full(t) === 0, `${full(t)} full values shown`);
  ok('there is one admin, and everyone else is a user', !/\b(Investor(?!\s+documents)|Contractor|Tenant|Staff)\b/.test(t) && t.includes('User') && t.includes('There is one admin'), t.match(/\b(Investor|Contractor|Tenant|Staff)\b/)?.[0]);
  await A.getByRole('button', { name: 'Test Owner 02: edit permissions' }).click();
  ok('and those are the only roles to choose from', (await dlg(A).locator('select').first().locator('option').allInnerTexts()).sort().join() === 'User', (await dlg(A).locator('select').first().locator('option').allInnerTexts()).join());
  await A.keyboard.press('Escape'); await A.waitForTimeout(600);
  await go(A, 'people'); await A.locator('main button', { hasText: 'Test Owner 02' }).click(); await A.waitForTimeout(1500);
  ok('the details page starts masked', full(await main(A)) === 0 && (await main(A)).includes('****7890'));
  await A.getByRole('button', { name: 'NID: show in full' }).click();
  await dlg(A).getByRole('button', { name: 'View', exact: true }).click(); await A.waitForTimeout(800);
  ok('seeing it needs a reason', (await dlg(A).innerText()).includes('Write a reason') && full(await main(A)) === 0);
  await field(A, 'Why do you need to see this').fill('Checking the original card'); await save(A, 'View');
  t = await main(A);
  ok('only the detail asked for is shown', t.includes(FAKE.nid) && !t.includes(FAKE.phone) && !t.includes(FAKE.email));
  await A.getByRole('button', { name: 'NID: hide' }).click(); await A.waitForTimeout(400);
  ok('it can be hidden again', full(await main(A)) === 0);
  const [entry] = (await api(A, 'select', { table: 'pii_access_log', query: { order: 'id', desc: true, limit: 1 } }));
  ok('who, which detail and why are logged', entry.what === 'nid' && entry.reason === 'Checking the original card' && entry.subject === user);
  await go(A, 'audit'); ok('the audit log shows no full details', full(await main(A)) === 0);
});

await group('the admin opens the user dashboard directly', async () => {
  const opened = Date.now();
  const [v] = await Promise.all([A.context().waitForEvent('page'), A.locator('aside').getByRole('link', { name: 'User dashboard', exact: true }).click()]);
  watch(v); await v.getByText('Newest building').first().waitFor({ timeout: 15000 });
  const took = Date.now() - opened;
  console.log(`user dashboard: project name after ${took} ms`);
  ok('the project name shows within 2 seconds', took < 2000, `${took} ms`);
  await v.waitForTimeout(1500);
  ok('one press opens it, with the newest project first', (await v.locator('main section').first().innerText()).includes('Newest building') && (await text(v)).includes('View only'));
  await v.close();
  await go(A, 'dashboards');
  const t = await main(A);
  ok('there is one user dashboard, no staff one, and each person', t.includes('Open the user dashboard') && !t.includes('staff dashboard') && t.includes('Test Owner 02') && !/Investor\b(?! documents)|Contractor|Tenant/.test(t), t);
  await A.screenshot({ path: `${SHOTS}/dashboards.png`, fullPage: true });
  const [w] = await Promise.all([A.context().waitForEvent('page'), A.getByRole('link', { name: 'Test Owner 02: view dashboard' }).click()]);
  watch(w); await w.waitForSelector('[data-app=site]'); await w.waitForTimeout(2500);
  ok('pressing a name opens that person’s dashboard, with their applications', (await main(w)).includes('Welcome, Test Owner 02') && /BK-\d+/.test(await main(w)));
  await go(w, 'flats'); ok('nothing can be changed there', await w.getByRole('button', { name: /apply to|Cancel/i }).count() === 0);
  await w.close();
});

await group('one press opens the user dashboard on the showcase', async () => {
  const V = await open();
  await V.goto(show); await btn(V, 'Enter as user').waitFor();
  ok('the user button is above the admin button', (await btn(V, 'Enter as user').boundingBox()).y < (await btn(V, 'Enter as admin').boundingBox()).y);
  await V.screenshot({ path: `${SHOTS}/login.png` });
  await btn(V, 'Enter as user').click(); await V.waitForSelector('[data-app=site]'); await V.waitForTimeout(3500);
  const t = await main(V);
  ok('it opens the dashboard of a made-up user, with flats to buy', t.includes('made up') && t.includes('Flats and shops for sale') && t.includes('No investment needed') && !bangla(t), bangla(t) || t.slice(0, 500));
  await V.screenshot({ path: `${SHOTS}/showcase-dashboard.png`, fullPage: true });
  await V.getByRole('link', { name: /Flat 5A.*: apply to buy/ }).click(); await V.waitForTimeout(1800);
  await dlg(V).getByRole('checkbox').check(); await save(V, 'Send application');
  ok('they can really apply to buy a flat, without investing', (await main(V)).includes('You have applied'));
});

await group('the showcase, in Bangla on a phone in dark mode', async () => {
  const P = await open('bn', { width: 390, height: 844 }, 'dark');
  await enter(P, show, 'অ্যাডমিন হিসেবে ঢুকুন');
  await P.goto(`${show}/?view=landowner`); await P.waitForSelector('[data-app=site]'); await P.waitForTimeout(3500);
  let bad = '';
  for (const r of ['', 'flats', 'market?show=invest', 'projects', 'portfolio', 'property']) {
    await go(P, r); await P.waitForTimeout(800);
    const t = await main(P);
    if (r === '') {
      const first = await P.locator('main section').first().innerText();
      ok('the newest project comes first', first.includes('নতুন শুরু হওয়া প্রকল্প') && first.includes('বিনিয়োগের আবেদন'), first);
      await P.screenshot({ path: `${SHOTS}/phone-dashboard.png` });
    }
    const latin = t.split('\n').filter((l) => /[A-Za-z]{3,}/.test(l.replace(/NID|PDF|RAJUK|English|SHOW[-\w]*|(PRJ|OFR|BK|FLT|AGR|LA)-\d+/g, '')));
    if (latin.length) bad += ` ${r || 'home'}: ${latin.slice(0, 3).join(' / ')}`;
    if (/NaN|undefined/.test(t)) bad += ` ${r}: a missing value`;
    if (!await P.evaluate(() => document.documentElement.scrollWidth <= innerWidth)) bad += ` ${r || 'home'}: scrolls sideways`;
  }
  ok('no English words, missing values or sideways scrolling', !bad, bad);
  await go(P, 'flats'); ok('two flats and shops are free', (await main(P)).includes('ফ্ল্যাট 5A') && (await main(P)).includes('দোকান 2'));
  await P.screenshot({ path: `${SHOTS}/phone-flats.png`, fullPage: true });
});

ok('no console problems', problems.length === 0, [...new Set(problems)].join(' | '));
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
await b.close();
process.exitCode = fails ? 1 : 0;
