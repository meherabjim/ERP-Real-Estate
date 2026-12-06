// Separate duties, purchase requests, contractors' bills, flats and rent, in real browsers with separate logins.
// node approvals-flow.mjs <address of an empty trial site> <address of a trial showcase>
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const [base, show] = process.argv.slice(2);
for (const u of [base, show]) if (!u || /:517[3-5]\b/.test(u)) throw new Error('Give two trial addresses. Never test on the real website or the showcase.');
const SHOTS = process.env.SHOTS ?? 'browser-results';
mkdirSync(SHOTS, { recursive: true });
const b = await chromium.launch({ channel: 'msedge', headless: true });
let fails = 0;
const problems = [];
const ok = (n, c, x = '') => { if (!c) fails += 1; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${c ? '' : String(x).replace(/\s+/g, ' ').slice(0, 700)}`); };
const BN = /[ঀ-৲৴-৿]/; // Bangla letters, except the taka sign
const bangla = (t) => t.replaceAll('বাংলা', '').split('\n').filter((l) => BN.test(l)).join(' | ');
const open = async (lang = 'en', size = { width: 1400, height: 950 }) => {
  const c = await b.newContext({ viewport: size });
  await c.addInitScript((l) => { try { if (!localStorage.getItem('erp:lang')) localStorage.setItem('erp:lang', l); } catch { /* a blank page has no storage */ } }, lang);
  const p = await c.newPage();
  p.setDefaultTimeout(20000);
  p.on('pageerror', (e) => problems.push(e.message));
  p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/400 \(Bad Request\)/.test(m.text())) problems.push(m.text().slice(0, 300)); });
  return p;
};
const main = (p) => p.locator('main').innerText();
const go = async (p, r) => { await p.evaluate((x) => { location.hash = `#/${x}`; }, r); await p.waitForTimeout(1700); };
const btn = (p, n) => p.getByRole('button', { name: n, exact: true });
const dlg = (p) => p.locator('dialog[open]').last();
const closed = async (p) => { await p.waitForFunction(() => !document.querySelector('dialog[open]')); await p.waitForTimeout(1500); };
const save = async (p, n = 'Save') => { await dlg(p).getByRole('button', { name: n, exact: true }).click(); await closed(p); };
const refused = async (p, words, label, n = 'Save') => {
  await dlg(p).getByRole('button', { name: n, exact: true }).click();
  await p.waitForTimeout(1000);
  const t = await dlg(p).innerText();
  ok(label, t.includes(words), t);
};
const field = (p, l) => dlg(p).getByLabel(l, { exact: false }).first();
/** Calls the server as the person logged in on this page. Only for setting things up quickly. */
const api = async (p, action, body) => {
  const r = await p.evaluate(async ([a, x]) => (await fetch(`/api/${a}`, { method: 'POST', headers: { 'X-ERP': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(x) })).json(), [action, body]);
  if (r.error) throw new Error(`${action} ${body.name ?? ''}: ${JSON.stringify(r)}`);
  return r.data;
};
const rpc = (p, name, args = {}) => api(p, 'rpc', { name, args });
const group = async (name, fn) => {
  console.log(`== ${name}`);
  try { await fn(); } catch (e) {
    ok(`${name} finished`, false, e.message);
    let n = 0;
    for (const c of b.contexts()) for (const q of c.pages()) await q.screenshot({ path: `${SHOTS}/failed-${n++}.png` }).catch(() => {});
  }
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
const PDF = { name: 'signed.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') };
const GATES = ['papers', 'survey', 'soil_test', 'architect', 'settlement', 'structure', 'rajuk', 'site_ready', 'piling', 'ground_floor'];

const A = await open();
const people = {};
const ids = {};
let project = '';
const at = (tab) => `construction/${project}?tab=${tab}`;

await group('an empty real site shows what to do first', async () => {
  await enter(A, base);
  const t = await main(A);
  ok('the dashboard lists five first steps, with no staff', t.includes('Get started') && t.includes('0 of 5 done') && !t.includes('Set up staff') && t.includes('Add your first project') && t.includes('Make a building estimate'), t);
  ok('every step opens its page', await A.locator('main ol a').count() >= 5);
  await A.screenshot({ path: `${SHOTS}/first-steps.png`, fullPage: true });
});

await group('setting up people and a project', async () => {
  // There is one admin, and everyone else is a user. Only the admin does construction work.
  for (const [who, en] of [['tenant', 'Tenant Person']]) {
    const p = await open();
    await p.goto(base);
    ids[who] = await api(p, 'sign-up', { email: `${who}@example.com`, password: 'person-pass-1', name: 'ব্যক্তি ঘ', name_en: en });
    await rpc(p, 'accept_legal');
    people[who] = p;
    await p.reload(); await p.waitForSelector('[data-app]'); await p.waitForTimeout(800);
  }
  const refusedRole = await A.evaluate(async ([user]) => (await fetch('/api/rpc', { method: 'POST', headers: { 'X-ERP': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'admin_update_user', args: {
    p_user: user, p_role: 'super_admin', p_active: true, p_can_pay_online: null, p_can_pay_cash: null, p_threshold: null, p_no_limit: false, p_can_verify_cash: null, p_modules: null, p_queues: [] } }) })).json(), [ids.tenant]);
  ok('nobody else can be made an admin', refusedRole.error === 'one_admin', JSON.stringify(refusedRole));
  project = await rpc(A, 'save_project', { p_id: null, p_name: 'পরীক্ষা ভবন', p_name_en: 'Trial building', p_location: '', p_location_en: '', p_description: '', p_description_en: '', p_latitude: null, p_longitude: null });
  await rpc(A, 'save_build_plan', { p_project: project, p_revision: null, p_starts: day(-30), p_ends: day(700), p_status: 'running', p_budget: { material: 7654321 }, p_planned: { cement: 500 } });
  for (const g of GATES) await rpc(A, 'sign_build_gate', { p_project: project, p_gate: g, p_day: day(-30), p_signed_by: 'Engineer', p_role: 'Structural engineer', p_license: 'L-1', p_note: '', p_design: { pile_count: 60, pile_type: 'bored', diameter_m: 0.508, length_m: 19.812, load_test: 'required' } });
  for (const n of ['One', 'Two', 'Builder']) await rpc(A, 'save_supplier', { p_id: null, p_name: `দোকান ${n === 'One' ? '১' : n === 'Two' ? '২' : 'ঠিকাদার'}`, p_name_en: `Supplier ${n}` });
  await A.reload();
  await A.waitForSelector('[data-app=office]');
});

const entry = async (p, name) => {
  await btn(p, 'Add an entry').click();
  await dlg(p).getByRole('button', { name: new RegExp(`^${name}`) }).click();
};

await group('one button for every entry, and a new item from the form', async () => {
  await go(A, at('overview'));
  ok('there is one button to add an entry', await btn(A, 'Add an entry').count() === 1 && await btn(A, 'Add a cost').count() === 0 && await btn(A, 'Use material').count() === 0);
  await btn(A, 'Add an entry').click();
  const choices = await dlg(A).innerText();
  ok('it offers every kind of entry', ['A purchase or cost', 'Material used', 'Work done', 'Pay a supplier'].every((x) => choices.includes(x)), choices);
  await dlg(A).getByRole('button', { name: /^A purchase or cost/ }).click();
  await field(A, 'Category').selectOption('material');
  await field(A, 'What it was for').selectOption('__new_item__');
  await field(A, 'New item name (Bangla)').fill('টাইলস আঠা'); await field(A, 'New item name (English)').fill('Tile adhesive'); await field(A, 'Unit, such as').fill('bag');
  await field(A, 'Quantity').fill('20'); await field(A, 'Price for each unit').fill('450');
  await save(A);
  await go(A, at('stock'));
  ok('the new item is saved and bought', (await main(A)).includes('Tile adhesive'), await main(A));

  await entry(A, 'Material used');
  await field(A, 'Material').selectOption({ label: 'Tile adhesive (bag)' });
  await field(A, 'Quantity').fill('25');
  await A.waitForTimeout(1500);
  let t = await dlg(A).innerText();
  ok('using material shows the stock, its average price and its value', t.includes('In stock on this day') && t.includes('20 bag') && t.includes('৳450') && t.includes('৳11,250') && t.includes('not this much in stock'), t);
  await field(A, 'Quantity').fill('5'); await field(A, 'Stage of work').selectOption({ index: 1 });
  await A.waitForTimeout(800);
  t = await dlg(A).innerText();
  ok('the value follows the quantity', t.includes('৳2,250') && !t.includes('not this much'), t);
  await save(A);
  await A.screenshot({ path: `${SHOTS}/one-button.png`, fullPage: true });
});

await group('approval before buying, by the admin alone', async () => {
  await go(A, at('requests'));
  await btn(A, 'New request').click();
  await field(A, 'Category').selectOption('material');
  await field(A, 'What is needed').selectOption('cement');
  await field(A, 'Quantity').fill('১০০');
  await dlg(A).getByRole('button', { name: 'Send request', exact: true }).dblclick(); await closed(A);
  let t = await main(A);
  ok('pressing Send twice makes one request', (t.match(/REQ-/g) ?? []).length === 1 && t.includes('Cement (50 kg) · 100 bags'), t);
  for (const [name, price] of [['Supplier One', '540'], ['Supplier Two', '520']]) {
    await btn(A, 'Add a quote').click();
    await field(A, 'Supplier').selectOption({ label: name });
    await field(A, 'Price for each unit').fill(price);
    await save(A);
  }
  t = await main(A);
  ok('prices are compared, lowest first', t.indexOf('Supplier Two') < t.indexOf('Supplier One') && t.includes('Lowest') && t.includes('৳52,000') && t.includes('৳54,000'), t);
  await btn(A, 'Approve').click();
  await field(A, 'Buy from').selectOption({ label: 'Supplier One · ৳540' });
  await refused(A, 'Say why you did not choose the lowest price', 'a higher price needs a reason', 'Approve');
  await field(A, 'Buy from').selectOption({ label: 'Supplier Two · ৳520' });
  await save(A, 'Approve');
  await btn(A, 'Record the purchase').click();
  await field(A, 'Quantity').fill('101');
  await refused(A, 'more than the approved quantity', 'more than the approved quantity is refused');
  await field(A, 'Quantity').fill('60');
  await field(A, 'Paid now').fill('11200');
  await save(A);
  t = await main(A);
  ok('the admin can ask, approve and buy alone, and the rest is still shown', t.includes('40 bags left to buy'), t);
  await A.screenshot({ path: `${SHOTS}/requests.png`, fullPage: true });
});

await group('contractors’ bills, by the admin alone', async () => {
  await go(A, at('bills'));
  await btn(A, 'New contract').click();
  await field(A, 'Work, in Bangla').fill('গাঁথনির কাজ'); await field(A, 'Work, in English').fill('Brickwork');
  await field(A, 'Contractor').selectOption({ label: 'Supplier Builder' });
  await field(A, 'Stage of work').selectOption({ index: 1 });
  await field(A, 'Total amount').fill('1000000'); await field(A, 'Kept back').fill('10');
  await save(A);
  await btn(A, 'Submit a bill').click();
  await field(A, 'All work done so far').fill('40');
  await save(A);
  await A.locator('main input[type=file]').first().setInputFiles(PDF); await A.waitForTimeout(1800);
  await btn(A, 'Certify the work').click();
  await field(A, 'Measured work').fill('45');
  await refused(A, 'no more than the claim', 'more than the claim is refused', 'Certify');
  await field(A, 'Measured work').fill('35');
  await refused(A, 'Write a reason', 'less than the claim needs a reason', 'Certify');
  await field(A, 'Measurement note').fill('One wall is unfinished');
  await save(A, 'Certify');
  await btn(A, 'Approve').click(); await save(A, 'Approve');
  let t = await main(A);
  ok('the admin can submit, certify and approve alone, and the amounts are right', t.includes('৳3,50,000') && t.includes('৳35,000 kept back') && t.includes('35% approved'), t);
  await A.screenshot({ path: `${SHOTS}/bills.png`, fullPage: true });

  await go(A, at('overview'));
  await entry(A, 'Pay a supplier');
  await field(A, 'Supplier').selectOption({ label: 'Supplier Builder' });
  await field(A, 'Amount').fill('315000.01');
  await refused(A, 'must be kept back', 'the part kept back cannot be paid');
  await field(A, 'Amount').fill('315000');
  await save(A);
  ok('the rest can be paid, and the overview says what is kept back', (await main(A)).includes('৳35,000 kept back now'), await main(A));
  await go(A, at('costs'));
  ok('a bill’s cost has no button that would correct it on its own', (await main(A)).includes('Contractor work')
    && await A.locator('main tr', { hasText: 'Contractor work' }).getByRole('button', { name: /correct this/ }).count() === 0);
  await go(A, at('bills'));
  await btn(A, 'Reverse this bill').click(); await field(A, 'Reason').fill('Measured wrongly'); await save(A);
  t = await main(A);
  ok('reversing a bill keeps it on record and takes back its progress', t.includes('Reversed') && t.includes('0% approved'), t);
});

await group('rent', async () => {
  const { tenant } = people;
  await go(A, 'property');
  for (const [code, bn, en] of [['3A', 'ফ্ল্যাট ৩এ', 'Flat 3A'], ['4B', 'ফ্ল্যাট ৪বি', 'Flat 4B']]) {
    await btn(A, 'New flat or shop').click();
    await field(A, 'Number').fill(code); await field(A, 'Name in Bangla').fill(bn); await field(A, 'Name in English').fill(en);
    await field(A, 'Floor').fill('3'); await field(A, 'Area').fill('1250');
    await save(A);
  }
  await btn(A, 'New agreement').click();
  await field(A, 'Flat, shop or parking').selectOption({ label: '3A · Flat 3A' });
  await field(A, 'Customer').selectOption({ label: 'Tenant Person' });
  await field(A, 'Start date').fill(`${day(0).slice(0, 7)}-01`);
  await field(A, 'Monthly rent').fill('৩০,০০০'); await field(A, 'Monthly service charge').fill('3000'); await field(A, 'Deposit').fill('60000');
  await save(A);
  ok('a draft cannot be activated without a signed copy', await btn(A, 'Activate').count() === 0 && (await main(A)).includes('Draft'));
  await go(tenant, 'property');
  ok('the customer cannot see a draft', (await main(tenant)).includes('You have no flat'), await main(tenant));
  await A.locator('main input[type=file]').first().setInputFiles(PDF); await A.waitForTimeout(1800);
  await btn(A, 'Activate').click();
  await refused(A, 'Fill in every box', 'the admin must confirm the signed copy was checked', 'Activate');
  await dlg(A).getByRole('checkbox').check();
  await refused(A, 'phone and NID must be verified', 'an unchecked customer is refused', 'Activate');
  await A.keyboard.press('Escape'); await closed(A);

  await rpc(tenant, 'save_personal_data', { p_user: ids.tenant, p_full_name: '', p_phone: '01000000091', p_nid: '1000000091', p_bank: '' });
  await rpc(tenant, 'request_phone_code', { p_user: ids.tenant });
  const code = /\d{6}/.exec((await api(A, 'unsent', {})).find((m) => m.user_name === 'ব্যক্তি ঘ' && /\d{6}/.test(m.body)).body)[0];
  await rpc(tenant, 'verify_phone_code', { p_user: ids.tenant, p_code: code, p_consent: true });
  await tenant.evaluate(async (id) => {
    const path = `nid/${id}/${crypto.randomUUID()}.pdf`;
    const headers = { 'X-ERP': '1' };
    await fetch(`/api/upload?path=${encodeURIComponent(path)}`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/pdf' }, body: new Blob(['%PDF-1.4\n%%EOF']) });
    await fetch('/api/rpc', { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'register_file', args: { p_path: path, p_doc_type: null, p_name: 'nid.pdf' } }) });
  }, ids.tenant);
  await api(A, 'claim', { email: 'test01@example.com', password: 'made-up-pass-1' });
  await rpc(A, 'set_personal_access', { p_user: await api(A, 'session', {}), p_allowed: true, p_reason: 'Checks identities' });
  await rpc(A, 'verify_nid', { p_user: ids.tenant });
  await btn(A, 'Activate').click(); await dlg(A).getByRole('checkbox').check(); await save(A, 'Activate');
  let t = await main(A);
  ok('the unit is now rented', t.includes('Rented') && t.includes('Active') && t.includes('৳60,000'), t);

  await go(tenant, ''); t = await main(tenant);
  ok('the customer’s dashboard shows the flat', t.includes('My flat and rent') && t.includes('Flat 3A') && t.includes('৳30,000 a month'), t);
  await go(tenant, 'property'); t = await main(tenant);
  ok('the customer sees the rent, service charge, deposit and signed copy', ['Rent ', 'Service charge', 'Deposit', '৳30,000', '৳3,000', 'Signed agreement 1'].every((x) => t.includes(x)) && !bangla(t), bangla(t) || t);
  ok('the customer has nothing to edit', await btn(tenant, 'New agreement').count() === 0 && await btn(tenant, 'End agreement').count() === 0);
  await tenant.screenshot({ path: `${SHOTS}/tenant.png`, fullPage: true });
  await go(tenant, 'payments');
  ok('the charges can be paid from the payments page', (await main(tenant)).includes('Rent') && (await main(tenant)).includes('Flat 3A'), await main(tenant));
});

await group('selling with instalments', async () => {
  await btn(A, 'New agreement').click();
  await field(A, 'Agreement for').selectOption('sale');
  await field(A, 'Flat, shop or parking').selectOption({ label: '4B · Flat 4B' });
  await field(A, 'Customer').selectOption({ label: 'Tenant Person' });
  await field(A, 'Full price').fill('1000000'); await field(A, 'First payment (').fill('100000'); await field(A, 'Monthly instalments after that').fill('7');
  await save(A);
  await A.locator('main summary', { hasText: 'All instalments (8)' }).click();
  let t = await main(A);
  // 900,000 ÷ 7 = 128,571.428…, so the last instalment is 0.04 more than the others (128,571.42 × 6 + 128,571.48).
  ok('the instalments add up to exactly the price', t.includes('৳1,28,571.42') && t.includes('৳1,28,571.48') && t.includes('৳10,00,000'), t);
  const card = A.locator('main section.card', { hasText: 'Flat 4B' });
  await card.locator('input[type=file]').setInputFiles(PDF); await A.waitForTimeout(1800);
  await card.getByRole('button', { name: 'Activate' }).click();
  await field(A, 'Lawyer’s name').fill('Lawyer A'); await field(A, 'enrolment').fill('B-1'); await field(A, 'Date of the lawyer').fill(day(0)); await dlg(A).getByRole('checkbox').check();
  await refused(A, 'still', 'a sale cannot start while the legal text is a draft', 'Activate');
  await A.keyboard.press('Escape'); await closed(A);
  t = await main(A);
  ok('the property page is all in English', !bangla(t), bangla(t));
  await A.screenshot({ path: `${SHOTS}/property.png`, fullPage: true });
});

await group('the admin can see each person’s dashboard, but change nothing', async () => {
  const v = await A.context().newPage();
  await v.goto(`${base}/?view=${ids.tenant}`); await v.waitForSelector('[data-app=site]');
  await go(v, at('bills'));
  ok('a user cannot open the construction pages, even by their address', (await main(v)).includes('do not have access'), await main(v));
  await go(v, 'property');
  ok('the tenant’s view shows their flat', (await main(v)).includes('Flat 3A'), await main(v));
  await v.close();
});

await group('the showcase has an example of everything', async () => {
  const S = await open();
  await enter(S, show);
  let t = await main(S);
  ok('the dashboard shows waiting work, construction, flats and rent', /Purchase requests\s+1/.test(t) && /Contractor bills\s+1/.test(t) && t.includes('Flats and rent') && t.includes('Total cost, all projects'), t);
  await S.screenshot({ path: `${SHOTS}/showcase-home.png`, fullPage: true });
  await S.locator('main a[href*="tab="]', { hasText: /Purchase requests\s*\d+\s*$/ }).click(); await S.waitForTimeout(2000); t = await main(S);
  ok('it has waiting, approved and refused requests', ['Waiting for approval', 'Approved', 'Not approved', 'left to buy'].every((x) => t.includes(x)), t);
  await go(S, 'property'); t = await main(S);
  ok('it has free, rented and draft examples', t.includes('Free') && t.includes('Rented') && t.includes('Draft') && t.includes('৳95,00,000'), t);
  await S.screenshot({ path: `${SHOTS}/showcase-property.png`, fullPage: true });
});

await group('Bangla on a phone, in dark mode', async () => {
  const P = await open('bn', { width: 390, height: 844 });
  await P.addInitScript(() => { try { localStorage.setItem('erp:theme', 'dark'); } catch { /* no storage */ } });
  await enter(P, show, 'অ্যাডমিন হিসেবে ঢুকুন');
  let bad = '';
  const check = async (name) => {
    const t = await main(P);
    const latin = t.split('\n').filter((l) => /[A-Za-z]{3,}/.test(l.replace(/English|PDF|CSV|NID|SPT|SHOW(CASE)?[-\w]*|(EXP|PRJ|REQ|CON|BILL|AGR|FLT|OFR|BK)-\d+/g, '')));
    if (latin.length) bad += ` ${name}: ${latin.slice(0, 3).join(' / ')}`;
    if (/NaN|undefined|null/.test(t)) bad += ` ${name}: a missing value`;
    const cut = await P.evaluate(() => [...document.querySelectorAll('main p, main b, main span, main dd')]
      .filter((e) => !e.children.length && e.textContent.includes('৳') && e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0 && !e.closest('.overflow-x-auto')).map((e) => e.textContent));
    if (cut.length) bad += ` ${name}: cut-off money ${cut.join(', ')}`;
    if (!await P.evaluate(() => document.documentElement.scrollWidth <= innerWidth)) bad += ` ${name}: scrolls sideways`;
  };
  await check('home'); await P.screenshot({ path: `${SHOTS}/phone-home.png`, fullPage: true });
  await go(P, 'property'); await check('property'); await P.screenshot({ path: `${SHOTS}/phone-property.png`, fullPage: true });
  await go(P, ''); await P.locator('main a[href*="tab="]', { hasText: /ঠিকাদারের বিল\s*\d+\s*$/ }).click(); await P.waitForTimeout(2000);
  await check('bills'); await P.screenshot({ path: `${SHOTS}/phone-bills.png`, fullPage: true });
  for (const tab of ['requests', 'plan']) {
    await P.evaluate((x) => { location.hash = `${location.hash.split('?')[0]}?tab=${x}`; }, tab); await P.waitForTimeout(1800);
    await check(tab); await P.screenshot({ path: `${SHOTS}/phone-${tab}.png`, fullPage: true });
  }
  ok('no English words, missing values, cut-off money or sideways scrolling', !bad, bad);
});

ok('no console problems', problems.length === 0, [...new Set(problems)].join(' | '));
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
await b.close();
process.exitCode = fails ? 1 : 0;
