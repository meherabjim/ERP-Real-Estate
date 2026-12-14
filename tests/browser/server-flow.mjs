// The real server with temporary data: two separate browsers share one database.
import { chromium } from 'playwright-core';
import { mkdirSync as makeFolder } from 'node:fs';
import { chdir } from 'node:process';
for (const u of process.argv.slice(2)) if (/:517[3-5]\b/.test(u)) throw new Error('Never test on the real website, the showcase or the old estimator.');
makeFolder(process.env.SHOTS ?? 'browser-results', { recursive: true });
chdir(process.env.SHOTS ?? 'browser-results'); // screenshots and PDFs are saved here
const base = process.argv[2];
if (!base || base.includes(':5174')) throw new Error('Give a test address. Never test on the real server.');
const b = await chromium.launch({ channel: 'msedge', headless: true });
let fails = 0; const problems = [];
const ok = (n, c, x = '') => { if (!c) fails += 1; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${c ? '' : String(x).replace(/\s+/g, ' ').slice(0, 500)}`); };
const BN = /[ঀ-৲৴-৿]/;
const bangla = (t) => t.replaceAll('বাংলা', '').split('\n').filter((l) => BN.test(l)).join(' | ');
const DEMO = /\b(demo|sample|placeholder|phase \d)\b|ডেমো|নমুনা|পর্ব \d|Not online yet|এখনো অনলাইনে নয়/i;
const profile = async (lang, size = { width: 1400, height: 900 }) => {
  const c = await b.newContext({ viewport: size });
  await c.addInitScript((l) => { if (!localStorage.getItem('erp:lang')) localStorage.setItem('erp:lang', l); }, lang);
  const p = await c.newPage(); p.setDefaultTimeout(20000);
  p.on('pageerror', (e) => problems.push(e.message));
  p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/400 \(Bad Request\)|401 \(Unauth/.test(m.text())) problems.push(m.text().slice(0, 300)); });
  return p;
};
const text = (p) => p.locator('body').innerText();
/** A new estimate asks for the land area first; the checks use 20 katha, where the flats always fit. */
const land = async (p) => { const f = p.locator('#est-plotKatha'); await f.waitFor({ timeout: 10000 }).catch(() => {}); if (await f.count() && await f.isEditable().catch(() => false) && !(await f.inputValue())) { await f.fill('20'); await p.waitForTimeout(400); } };
const go = async (p, r) => { await p.evaluate((x) => { location.hash = `#/${x}`; }, r); await p.waitForTimeout(900); if (r === 'estimates/new') await land(p); };
const btn = (p, n) => p.getByRole('button', { name: n, exact: true });
const dlg = (p) => p.locator('dialog[open]').last();
const save = async (p, n = 'Save') => { await dlg(p).getByRole('button', { name: n, exact: true }).click(); await p.waitForFunction(() => !document.querySelector('dialog[open]')); await p.waitForTimeout(600); };
const agree = async (p) => {
  // Someone who agreed on the sign-up form goes straight in. Only an account without that agreement sees this page.
  await p.waitForFunction(() => document.querySelector('[data-app]') || document.querySelector('main section input[type=checkbox]'));
  if (await p.locator('[data-app]').count()) return;
  for (const x of await p.locator('main input[type=checkbox]').all()) await x.check();
  await p.locator('main button.btn-primary').click();
};
const group = async (name, fn) => { console.log(`== ${name}`); try { await fn(); } catch (e) { ok(`${name} finished`, false, e.message); for (const c of b.contexts()) for (const [n, q] of c.pages().entries()) await q.screenshot({ path: `sf-fail-${n}.png` }).catch(() => {}); } };

const A = await profile('en');
const U = await profile('en');
await group('admin', async () => {
  await A.goto(`${base}/admin`); await A.waitForSelector('text=Admin login');
  ok('/admin opens the admin login', A.url().endsWith('/#/admin'), A.url());
  await A.waitForTimeout(800); await A.screenshot({ path: 'sf-admin-login.png' });
  await btn(A, 'Enter as admin').click(); await agree(A); await A.waitForSelector('[data-app=office]'); await A.waitForTimeout(1500);
  const t = await text(A);
  ok('the admin dashboard opens, all in English with no demo words', t.includes('Users & permissions') && !bangla(t) && !DEMO.test(t), bangla(t) || t.match(DEMO)?.[0]);
  ok('it asks for an email and password', t.includes('anyone using this computer can enter as admin'));
  await A.screenshot({ path: 'sf-admin.png' });
});
await group('a customer in another browser', async () => {
  await U.goto(base); await U.waitForSelector('#auth-user'); await U.screenshot({ path: 'sf-login.png' });
  // One login for everyone, and no admin button: the admin logs in with their own email and password.
  const loginButton = btn(U, 'Log in').last();
  ok('the login page has no admin button, and anyone can create an account', await btn(U, 'Enter as admin').count() === 0
    && await U.getByText('New account', { exact: true }).count() === 1);
  await loginButton.click(); await U.waitForTimeout(700);
  ok('it does not let anyone in without a login', await U.locator('[data-app]').count() === 0);
  await U.getByText('New account', { exact: true }).click();
  await U.fill('#auth-name', 'করিম উদ্দিন'); await U.fill('#auth-name_en', 'Karim Uddin'); await U.fill('#auth-email', 'karim@example.com'); await U.fill('#auth-password', 'customer-pass-1');
  await U.locator('form input[type=checkbox]').check();
  // The new account form asks for a mobile number, and refuses one that is not a Bangladesh mobile number.
  ok('the new account form asks for a mobile number', await U.locator('#auth-phone').count() === 1);
  await U.fill('#auth-phone', '12345'); await U.locator('form button[type=submit]').click(); await U.waitForTimeout(800);
  ok('a wrong mobile number is refused', (await U.locator('form').innerText()).includes('valid mobile number'), await U.locator('form').innerText());
  await U.fill('#auth-phone', '01700000031'); await U.locator('form button[type=submit]').click();
  await agree(U); await U.waitForSelector('[data-app=site]'); await U.waitForTimeout(1500);
  const t = await text(U);
  ok('the customer page has everything a customer can do, all in English', ['Apply to sell land', 'Buy a flat', 'Rent a flat', 'Building estimate', 'Make a payment', 'All my applications', 'My estimates', 'How to buy', 'Common questions'].every((x) => t.includes(x)) && !bangla(t) && !DEMO.test(t), bangla(t) || t.match(DEMO)?.[0] || t);
  ok('it has a navbar, a footer and a clear log out button', await U.locator('header nav').count() > 0 && await U.locator('footer').count() === 1 && await btn(U, 'Log out').first().isVisible());
  await U.screenshot({ path: 'sf-user.png', fullPage: true });
  for (const r of ['users', 'config', 'audit', 'messages']) { await go(U, r); ok(`a customer cannot open ${r}`, (await text(U)).includes('do not have access')); }
  await go(U, 'estimates/new'); await U.waitForTimeout(1500); ok('a customer can open a new estimate', /Total|total/.test(await U.locator('main').innerText()) && !(await text(U)).includes('do not have access'), await U.locator('main').innerText());
  await go(U, 'applications'); await btn(U, 'New application').click(); ok('a customer can offer land', await dlg(U).count() === 1); await dlg(U).getByRole('button', { name: /Close|Cancel/ }).first().click();
});
await group('one database, and the admin can change the site', async () => {
  await go(A, 'users'); ok('the admin sees the customer from the other browser', (await A.locator('main').innerText()).includes('Karim Uddin'), await A.locator('main').innerText());
  await go(A, 'config?page=site_content'); await A.getByRole('button', { name: /From land to building, every project in one place.*: edit/ }).click();
  await dlg(A).getByLabel('Title (English)').fill('বাংলা লেখা'); await dlg(A).getByRole('button', { name: 'Save', exact: true }).click(); await A.waitForTimeout(400);
  ok('Bangla in an English box is refused', (await dlg(A).innerText()).includes('Use English letters in the English boxes'));
  await dlg(A).getByLabel('Title (English)').fill('Homes and land you can check'); await save(A);
  await A.locator('main select').last().selectOption('faq'); await btn(A, 'Add new').click();
  for (const [l, v] of [['Title (Bangla)', 'অফিস কোথায়?'], ['Text (Bangla)', 'নিচের ঠিকানায়।'], ['Title (English)', 'Where is your office?'], ['Text (English)', 'At the address below.']]) await dlg(A).getByLabel(l).fill(v);
  await save(A);
  await A.getByRole('button', { name: 'Where is your office?: move up' }).click(); await A.waitForTimeout(900);
  const order = (await A.locator('main li b').allInnerTexts()); ok('items can be moved', order.indexOf('Where is your office?') === order.length - 2, order.join(' | '));
  await A.screenshot({ path: 'sf-editor.png', fullPage: true });
  await go(A, 'config?page=site_images');
  // A real 600 x 600 picture, made in the browser.
  const png = Buffer.from((await A.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 600; const x = c.getContext('2d'); x.fillStyle = '#0a7a4b'; x.fillRect(0, 0, 600, 600); x.fillStyle = '#fff'; x.font = '300px sans-serif'; x.fillText('K', 200, 400); return c.toDataURL('image/png'); })).split(',')[1], 'base64');
  await A.locator('main input[type=file]').first().setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: png }); await A.waitForTimeout(1500);
  ok('a new logo shows straight away', await A.locator('aside img[src^="data:image/png"]').count() === 1);
  await A.screenshot({ path: 'sf-images.png' });
  await A.locator('main input[type=file]').first().setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') }); await A.waitForTimeout(800);
  ok('a file that is not a picture is refused', /Use a JPG, PNG/.test(await text(A)));
  await go(U, ''); await U.reload(); await U.waitForSelector('[data-app=site]'); await U.waitForTimeout(1500);
  const t = await text(U);
  ok('the customer sees the new heading, question and logo', t.includes('Homes and land you can check') && t.includes('Where is your office?') && await U.locator('header img[src^="data:image/png"]').count() === 1, t.slice(0, 300));
});
await group('there is one admin, and everyone else is a user', async () => {
  await go(A, 'users'); await A.getByRole('button', { name: 'Karim Uddin: edit permissions' }).click();
  const roles = (await dlg(A).locator('select').first().locator('option').allInnerTexts()).sort().join();
  ok('a user can only stay a user: no staff and no second admin', roles === 'User', roles);
  ok('there is no staff work to set', await dlg(A).getByLabel('New applications').count() === 0);
  await A.keyboard.press('Escape'); await A.waitForTimeout(500);
  ok('the page says there is one admin', (await text(A)).includes('There is one admin, and everyone else is a user'));
});
await group('passwords and log out', async () => {
  await go(U, 'profile'); await btn(U, 'Change password').click();
  const boxes = dlg(U).locator('input[type=password]');
  await boxes.nth(0).fill('wrong-pass-1'); await boxes.nth(1).fill('new-pass-123'); await boxes.nth(2).fill('new-pass-123'); await dlg(U).getByRole('button', { name: 'Save', exact: true }).click(); await U.waitForTimeout(800);
  ok('the wrong current password is refused', (await dlg(U).innerText()).includes('current password is not correct'));
  await boxes.nth(0).fill('customer-pass-1'); await save(U);
  // Two tabs: logging out in one also logs out the other.
  const U2 = await U.context().newPage(); await U2.goto(base); await U2.waitForSelector('[data-app=site]');
  ok('a new tab is already logged in', true);
  await btn(U, 'Log out').first().dblclick(); await U.waitForSelector('#auth-user'); await U2.waitForSelector('#auth-user');
  ok('log out works in every tab and returns to the login page', U.url().endsWith('/#/'), U.url());
  await U2.close();

  await U.getByText('Forgot your password?').click(); await U.fill('#auth-email', 'karim@example.com'); await btn(U, 'Ask the admin for help').click(); await U.waitForSelector('#auth-code');
  await go(A, 'notifications'); ok('the admin is told', (await A.locator('main').innerText()).includes('Karim Uddin: needs help with a password'), await A.locator('main').innerText());
  await go(A, 'users'); await A.getByRole('button', { name: 'Karim Uddin: password code' }).click();
  await dlg(A).getByRole('textbox').fill('Checked their NID in person'); await dlg(A).getByRole('button', { name: 'Save', exact: true }).click();
  await A.waitForSelector('text=The code is ready'); const code = (await A.locator('dialog[open] p.select-all').innerText()).trim();
  ok('the admin gets a code', /^[0-9A-F]{12}$/.test(code), code);
  await A.keyboard.press('Escape');
  await U.fill('#auth-code', code); await U.fill('#auth-password', 'after-reset-1'); await U.locator('form button[type=submit]').click(); await U.waitForSelector('#auth-user');
  await U.fill('#auth-user', 'karim@example.com'); await U.fill('#auth-password', 'after-reset-1'); await U.locator('form button[type=submit]').click(); await U.waitForSelector('[data-app=site]');
  ok('the new password works', true);

  // A failed log out must not look like a successful one.
  await U.route('**/api/sign-out', (r) => r.abort()); await btn(U, 'Log out').first().click(); await U.waitForTimeout(900);
  ok('if log out fails, the page says so and stays open', await U.locator('[data-app=site]').count() === 1 && (await text(U)).includes('Could not connect'), (await text(U)).slice(0, 200));
  await U.unroute('**/api/sign-out'); problems.splice(0, problems.length, ...problems.filter((x) => !/ERR_FAILED/.test(x)));
  await btn(U, 'Log out').first().click(); await U.waitForSelector('#auth-user'); ok('then log out works', true);
});
await group('the admin sets a password, and the button stops opening the account', async () => {
  await go(A, 'profile'); await btn(A, 'Set now').click();
  await dlg(A).getByLabel('Email').fill('owner@example.com'); const pw = dlg(A).locator('input[type=password]'); await pw.nth(0).fill('owner-pass-123'); await pw.nth(1).fill('different-123');
  await dlg(A).getByRole('button', { name: 'Save', exact: true }).click(); await A.waitForTimeout(500); ok('two different passwords are refused', (await dlg(A).innerText()).includes('not the same'));
  await pw.nth(1).fill('owner-pass-123'); await save(A);
  await btn(A, 'Log out').click(); await A.waitForSelector('#auth-user'); await A.waitForTimeout(600);
  await A.goto(`${base}/admin`); await A.waitForSelector('text=Admin login'); await A.waitForTimeout(500);
  ok('with a password set, there is no button, only the password page', await A.locator('[data-app]').count() === 0 && await btn(A, 'Enter as admin').count() === 0);
  await A.fill('#auth-user', 'owner@example.com'); await A.fill('#auth-password', 'owner-pass-123'); await A.locator('form button[type=submit]').click(); await A.waitForSelector('[data-app=office]');
  ok('the admin can log in with the new details', true);
  let dirty = '';
  for (const r of ['', 'applications', 'customers', 'projects', 'soil', 'estimates', 'estimates/new', 'payments', 'reports', 'users', 'config', 'config?page=site_content', 'config?page=site_images', 'config?page=legal_documents', 'config?page=rates', 'config?page=payment_items', 'config?page=app_settings', 'audit', 'profile', 'messages', 'notifications']) {
    await go(A, r); await A.waitForTimeout(700); const t = await text(A);
    if (DEMO.test(t)) dirty += ` ${r}: "${t.match(DEMO)[0]}"`;
    if (bangla(t)) dirty += ` ${r}: ${bangla(t).slice(0, 120)}`;
    if (/could not be shown|Something went wrong/.test(t)) dirty += ` ${r}: error`;
  }
  ok('no admin page has demo words, mixed languages or errors', !dirty, dirty);
});
await group('Bangla on a phone, in dark mode', async () => {
  const P = await profile('bn', { width: 390, height: 844 });
  await P.addInitScript(() => localStorage.setItem('erp:theme', 'dark'));
  await P.goto(base); await P.waitForSelector('#auth-user'); await P.waitForTimeout(600); await P.screenshot({ path: 'sf-phone-login.png', fullPage: true });
  await P.getByText('নতুন অ্যাকাউন্ট', { exact: true }).click();
  await P.fill('#auth-name', 'রহিমা খাতুন'); await P.fill('#auth-name_en', 'Rahima Khatun'); await P.fill('#auth-phone', '০১৭০০০০০০৩২'); await P.fill('#auth-email', 'rahima@example.com'); await P.fill('#auth-password', 'customer-pass-2');
  await P.locator('form input[type=checkbox]').check(); await P.locator('form button[type=submit]').click(); await agree(P); await P.waitForSelector('[data-app=site]'); await P.waitForTimeout(1500);
  const t = await text(P); const latin = t.split('\n').filter((l) => /[A-Za-z]{2,}/.test(l.replace(/English|NID|PDF|SMS/g, '')));
  ok('the Bangla page has no English or demo words', !latin.length && !DEMO.test(t), latin.join(' | ') || t.match(DEMO)?.[0]);
  ok('no sideways scrolling', await P.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await P.screenshot({ path: 'sf-phone.png', fullPage: true });
  await P.getByRole('button', { name: 'মেনু খুলুন' }).click(); await P.locator('#site-menu').getByRole('button', { name: 'লগআউট' }).click(); await P.waitForSelector('#auth-user'); ok('log out works on a phone', true);
});
ok('no console problems', problems.length === 0, problems.join(' | '));
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
await b.close();
