// Soil uploads with the real PDFs, and the admin's view of every dashboard. Temporary data only.
import { chromium } from 'playwright-core';
import { mkdirSync as makeFolder } from 'node:fs';
import { chdir } from 'node:process';
for (const u of process.argv.slice(2)) if (/:517[3-5]\b/.test(u)) throw new Error('Never test on the real website, the showcase or the old estimator.');
makeFolder(process.env.SHOTS ?? 'browser-results', { recursive: true });
chdir(process.env.SHOTS ?? 'browser-results'); // screenshots and PDFs are saved here
const base = process.argv[2];
if (!base || base.includes(':5174')) throw new Error('Give a test address. Never test on the real server.');
// The folder with the two real PDFs. They are private, so they are not part of this project.
const R = `${process.env.SOIL_PDFS}/`;
if (!process.env.SOIL_PDFS) throw new Error('Set SOIL_PDFS to the full path of the folder with the two soil PDFs.');
const b = await chromium.launch({ channel: 'msedge', headless: true });
let fails = 0; const problems = [];
const ok = (n, c, x = '') => { if (!c) fails += 1; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${c ? '' : String(x).replace(/\s+/g, ' ').slice(0, 600)}`); };
const BN = /[ঀ-৲৴-৿]/;
const bangla = (t) => t.replaceAll('বাংলা', '').split('\n').filter((l) => BN.test(l)).join(' | ');
const EXTRA = /\b(demo|sample data|placeholder|phase \d|test mode|testing)\b|ডেমো|নমুনা ডেটা|পর্ব \d|For example: Uttara|It does not show a project/i;
const watch = (p) => {
  p.setDefaultTimeout(25000);
  p.on('pageerror', (e) => problems.push(e.message));
  p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/400 \(Bad Request\)|401 \(Unauth/.test(m.text())) problems.push(m.text().slice(0, 300)); });
  return p;
};
const profile = async (lang, size = { width: 1400, height: 900 }) => {
  const c = await b.newContext({ viewport: size });
  await c.addInitScript((l) => { try { if (!localStorage.getItem('erp:lang')) localStorage.setItem('erp:lang', l); } catch { /* a blank page has no storage */ } }, lang);
  return watch(await c.newPage());
};
const text = (p) => p.locator('body').innerText();
/** A new estimate asks for the land area first; the checks use 20 katha, where the flats always fit. */
const land = async (p) => { const f = p.locator('#est-plotKatha'); await f.waitFor({ timeout: 10000 }).catch(() => {}); if (await f.count() && await f.isEditable().catch(() => false) && !(await f.inputValue())) { await f.fill('20'); await p.waitForTimeout(400); } };
const go = async (p, r) => { await p.evaluate((x) => { location.hash = `#/${x}`; }, r); await p.waitForTimeout(1000); if (r === 'estimates/new') await land(p); };
const btn = (p, n) => p.getByRole('button', { name: n, exact: true });
const dlg = (p) => p.locator('dialog[open]').last();
const agree = async (p) => {
  // Someone who agreed on the sign-up form goes straight in. Only an account without that agreement sees this page.
  await p.waitForFunction(() => document.querySelector('[data-app]') || document.querySelector('main section input[type=checkbox]'));
  if (await p.locator('[data-app]').count()) return;
  for (const x of await p.locator('main input[type=checkbox]').all()) await x.check();
  await p.locator('main button.btn-primary').click();
};
const group = async (name, fn) => { console.log(`== ${name}`); try { await fn(); } catch (e) { ok(`${name} finished`, false, e.message); let n = 0; for (const c of b.contexts()) for (const q of c.pages()) await q.screenshot({ path: `vf-fail-${n++}.png` }).catch(() => {}); } };
let phones = 0;
const signUp = async (p, n, en) => {
  await p.goto(base); await p.getByText(/^(New account|নতুন অ্যাকাউন্ট)$/).click();
  phones += 1; await p.fill('#auth-phone', `0170000000${phones}`); // made-up numbers
  await p.fill('#auth-name', n); await p.fill('#auth-name_en', en); await p.fill('#auth-email', `${en.split(' ')[0].toLowerCase()}@example.com`); await p.fill('#auth-password', 'customer-pass-1');
  await p.locator('form input[type=checkbox]').check(); await p.locator('form button[type=submit]').click();
  await agree(p); await p.waitForSelector('[data-app=site]');
};
/** Uploads a file on the estimate page, and returns what the dialog said. */
const uploadInEstimate = async (p, file, site) => {
  await p.getByRole('button', { name: /^(Upload soil report|Upload a new report)$/ }).first().click();
  await dlg(p).locator('input[type=file]').setInputFiles(file);
  await dlg(p).locator('[class*=rounded-lg]', { hasText: /found data|will be kept/i }).first().waitFor();
  const said = await dlg(p).innerText();
  if (site) await dlg(p).locator('input:not([type=file])').fill(site);
  return said;
};

const A = await profile('en');
const U = await profile('en');
await group('an admin uploads the real PDFs on the estimate page, without a project', async () => {
  await A.goto(`${base}/admin`); await A.waitForTimeout(800); await btn(A, 'Enter as admin').click(); await agree(A); await A.waitForSelector('[data-app=office]');
  await go(A, 'estimates/new'); await A.waitForSelector('#est-soil'); await A.waitForTimeout(800);
  ok('the soil report box works without a project', await A.locator('#est-soil').isEnabled() && await btn(A, 'Upload soil report').first().isVisible());
  let said = await uploadInEstimate(A, `${R}8b1f94d1.pdf`);
  ok('the 10.4 MB PDF is recognised, with 6 boreholes', said.includes('Found data for 6 boreholes'), said);
  await A.screenshot({ path: 'vf-upload.png' });
  ok('the site address is filled in from the report', /Dhaka/.test(await dlg(A).locator('input:not([type=file])').inputValue()));
  ok('the dialog names the soil consultant from the report', /Soil consultant:\s*[A-Z][a-z]+ Soil [A-Z][a-z]+/.test(said), said.slice(0, 600));
  await dlg(A).locator('input:not([type=file])').fill(''); await btn(A, 'Upload').click(); await A.waitForTimeout(500);
  ok('the site address is required', (await dlg(A).innerText()).includes('Enter the site address'));
  await dlg(A).locator('input:not([type=file])').fill('Ibrahimpur'); await btn(A, 'Upload').click();
  await A.waitForFunction(() => !document.querySelector('dialog[open]'), null, { timeout: 60000 }); await A.waitForTimeout(2500);
  let t = await text(A);
  ok('the report is selected and its capacity is used', (await A.locator('#est-soil').innerText()).includes('Ibrahimpur') && !t.includes('No soil report is selected') && t.includes('from the soil report'), t.slice(600, 2600));
  ok('the page has no extra text or mixed language', !EXTRA.test(t) && !bangla(t), t.match(EXTRA)?.[0] || bangla(t));
  await A.screenshot({ path: 'vf-estimate.png', fullPage: true });
  await A.getByRole('link', { name: 'Open report' }).click(); await A.waitForTimeout(3000); t = await text(A);
  ok('the report page shows its values, questions and file', ['627.6', '313.8', '261.5'].every((x) => t.includes(x)) && t.includes('14 not answered') && t.includes('8b1f94d1.pdf') && t.includes('Ibrahimpur'), t.slice(0, 1200));
  const [down] = await Promise.all([A.waitForEvent('download', { timeout: 60000 }), A.getByRole('button', { name: /8b1f94d1\.pdf/ }).click()]);
  const fs = await import('node:fs');
  ok('the downloaded PDF is exactly the same', fs.readFileSync(await down.path()).equals(fs.readFileSync(`${R}8b1f94d1.pdf`)));
  await go(A, 'estimates/new'); await A.waitForTimeout(800);
  ok('coming back keeps the chosen report', (await A.locator('#est-soil').innerText()).includes('Ibrahimpur'));
  await A.fill('#est-name', 'Ibrahimpur house'); await btn(A, 'Save').click(); await A.waitForFunction(() => /estimates\/[0-9a-f]{8}-/.test(location.hash));
  ok('the estimate is saved with the report', true);
});
await group('a customer uploads their own report', async () => {
  await signUp(U, 'করিম উদ্দিন', 'Karim Uddin');
  await go(U, 'estimates/new'); await U.waitForSelector('#est-soil');
  ok('a customer cannot see the admin’s report', !(await U.locator('#est-soil').innerText()).includes('Ibrahimpur'));
  let said = await uploadInEstimate(U, `${R}d4fedb23.pdf`, 'East Kafrul');
  ok('the 7 MB PDF is recognised, with 5 boreholes', said.includes('Found data for 5 boreholes'), said);
  await btn(U, 'Upload').click(); await U.waitForFunction(() => !document.querySelector('dialog[open]'), null, { timeout: 60000 }); await U.waitForTimeout(2500);
  ok('it is selected', (await U.locator('#est-soil').innerText()).includes('East Kafrul'));
  await U.getByRole('link', { name: 'Open report' }).click(); await U.waitForTimeout(3000); let t = await text(U);
  ok('the customer sees the values but cannot accept the report', ['567.4', '283.7', '236.4'].every((x) => t.includes(x)) && await btn(U, 'Accept signed report').count() === 0, t.slice(0, 900));
  ok('the report shows the firm and the lab tests read from the PDF', /Soil consultant\s*[A-Z][a-z]+ Soil [A-Z][a-z]+/.test(t) && /Grain size:\s*Done/.test(t) && /Consolidation:\s*Done/.test(t) && /Report date\s*Not in the report/.test(t), t.slice(0, 1600));
  ok('it leads back to the estimates', await U.getByRole('link', { name: 'All estimates' }).count() === 1);
  await go(U, 'estimates/new'); await U.waitForSelector('#est-soil'); await U.waitForTimeout(800);
  // A report the app has not seen (one byte added, so its sha256 differs) is read page by page.
  const fsm = await import('node:fs');
  said = await uploadInEstimate(U, { name: 'new-report.pdf', mimeType: 'application/pdf', buffer: Buffer.concat([fsm.readFileSync(`${R}d4fedb23.pdf`), Buffer.from([10])]) });
  ok('an unseen PDF is read page by page', said.includes('Read 42 pages and found data for 5 boreholes') && ['BH-1', 'BH-5', '30.5 m', '508 mm pile at 19.8 m: 65 ton', 'clay 2.5, sand 3'].every((x) => said.includes(x)), said);
  await btn(U, 'Cancel').click();
  // A PDF the app does not know: nothing is guessed.
  said = await uploadInEstimate(U, { name: 'other.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n1 0 obj\n%%EOF') }, 'Uttara');
  ok('an unknown PDF is kept without guessing any numbers', said.includes('will be kept') && said.includes('never guessed'), said);
  await btn(U, 'Upload').click(); await U.waitForFunction(() => !document.querySelector('dialog[open]')); await U.waitForTimeout(2000);
  ok('then the estimate says the report gives no pile capacity, and keeps the footings for now', /the soil report gives no pile capacity/i.test(await U.locator('body').textContent()), (await text(U)).slice(0, 1800));
  await U.getByRole('button', { name: /^(Upload soil report|Upload a new report)$/ }).first().click();
  for (const [name, file, message] of [
    ['a program', { name: 'x.exe', mimeType: 'application/x-msdownload', buffer: Buffer.from('MZ') }, 'Use a JPG, PNG, WebP or PDF'],
    ['a file over 25 MB', { name: 'big.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(26 * 1024 * 1024) }, 'too large'],
    ['a wrong data file', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{}') }, 'not a soil report file'],
  ]) { await dlg(U).locator('input[type=file]').setInputFiles(file); await U.waitForTimeout(900); ok(`${name} is refused`, (await dlg(U).innerText()).includes(message), await dlg(U).innerText()); }
  await btn(U, 'Cancel').click();
  // Reports uploaded for an estimate stay with it: the soil page lists only projects' reports.
  await go(U, 'soil'); await U.waitForTimeout(800); t = await text(U);
  ok('the soil page lists no estimate’s report, and has no upload button', !t.includes('East Kafrul') && !t.includes('Uttara') && !t.includes('Ibrahimpur') && await btn(U, 'Upload report').count() === 0, t.slice(0, 700));
  await go(U, 'estimates/new'); await U.waitForSelector('#est-soil'); await U.waitForTimeout(800);
  await U.getByRole('link', { name: 'Open report' }).click(); await U.waitForTimeout(1500);
  await btn(U, 'Edit details').click(); await dlg(U).getByLabel('Storeys').or(dlg(U).getByLabel('Number of storeys')).first().fill('6'); await dlg(U).getByRole('button', { name: 'Save', exact: true }).click(); await U.waitForFunction(() => !document.querySelector('dialog[open]'));
  await U.waitForTimeout(1500);
  ok('a customer can edit the details of their own report', /Storeys\s*6/.test(await text(U)), (await text(U)).slice(0, 800));
  // After a reload, an estimate that was never saved keeps its values but not the report, which is taken off the list.
  await go(U, 'estimates/new'); await U.waitForSelector('#est-soil'); await U.waitForTimeout(800);
  U.once('dialog', (d) => d.accept()); await U.reload(); await U.waitForSelector('#est-soil'); await U.waitForTimeout(1500);
  ok('after a reload, an unsaved estimate does not keep its report', (await U.locator('#est-soil').innerText()).includes('Not uploaded yet'), await U.locator('#est-soil').innerText());
  await go(A, 'notifications'); ok('the admin is told about it', (await text(A)).includes('A customer uploaded a soil report'));
});
await group('the admin sees how the user dashboard looks, and nobody’s own', async () => {
  await go(A, ''); ok('the side menu has a user dashboard button', await A.getByRole('link', { name: 'User dashboard', exact: true }).count() === 1);
  await A.locator('aside').getByRole('link', { name: 'Customers', exact: true }).click(); await A.waitForTimeout(1200);
  ok('the list shows who opened an account, with no links', (await A.locator('main').innerText()).includes('Karim Uddin') && await A.locator('main a[target=_blank]').count() === 0, await A.locator('main').innerText());
  await go(A, 'users'); await A.waitForTimeout(800);
  ok('nobody’s own dashboard can be opened', await A.getByRole('link', { name: /view dashboard/ }).count() === 0);
  for (const role of ['User']) {
    const [v] = await Promise.all([A.context().waitForEvent('page'), A.getByRole('link', { name: 'User dashboard', exact: true }).click()]);
    watch(v); await v.waitForSelector('[data-app=site]'); await v.waitForTimeout(2500);
    const t = await text(v); const staff = role === 'Staff';
    const right = staff ? t.includes('My work') && t.includes('New applications') && !t.includes('How to buy')
      : ['Apply to sell land', 'New estimate', 'My estimates', 'How to buy'].every((x) => t.includes(x));
    ok(`${role}: the right page, in one language, with no extra text`, right && t.includes('View only') && !EXTRA.test(t) && !bangla(t) && !t.includes('Users & permissions'), t.match(EXTRA)?.[0] || bangla(t) || t.slice(0, 500));
    let bad = '';
    for (const r of ['projects', 'flats', 'applications', 'estimates', 'estimates/new', 'soil', 'payments', 'notifications', 'profile', ...(staff ? ['people'] : [])]) {
      await go(v, r); const x = await text(v);
      if (/could not be shown|do not have access|Something went wrong|had a problem|no longer open/.test(x)) bad += ` ${r}`;
      if (bangla(x)) bad += ` ${r}: ${bangla(x).slice(0, 100)}`;
      if (EXTRA.test(x)) bad += ` ${r}: ${x.match(EXTRA)[0]}`;
    }
    ok(`${role}: every page opens`, !bad, bad);
    if (role === 'User') {
      await go(v, ''); await v.waitForTimeout(1200); await v.screenshot({ path: 'vf-investor.png' });
      await go(v, 'applications'); await btn(v, 'New application').click(); await v.waitForTimeout(400);
      for (const i of await dlg(v).locator('input:not([type=checkbox])').all()) await i.fill('5').catch(() => {});
      await dlg(v).locator('button[type=submit]').click(); await v.waitForTimeout(900);
      ok('a change is refused with a clear message', (await dlg(v).innerText()).includes('You can only look here'), await dlg(v).innerText());
      await v.keyboard.press('Escape');
      await go(v, 'estimates/new'); ok('uploading is hidden while looking', await btn(v, 'Upload soil report').count() === 0);
    }
    if (staff) { await btn(v, 'Back to admin').click(); await v.waitForSelector('[data-app=office]'); ok('Back to admin returns to the admin page', !v.url().includes('view='), v.url()); }
    await v.close();
  }
  const [v] = await Promise.all([A.context().waitForEvent('page'), A.getByRole('link', { name: 'User dashboard', exact: true }).click()]);
  watch(v); await v.waitForSelector('[data-app=site]'); await v.waitForTimeout(1500);
  ok('it shows no one’s name', !(await text(v)).includes('Karim Uddin'));
  await go(v, 'soil'); await v.waitForTimeout(800);
  let t = await text(v); ok('and no one’s records', !t.includes('East Kafrul') && !t.includes('Ibrahimpur'), t.slice(0, 500));
  await v.reload(); await v.waitForSelector('[data-app=site]'); ok('it still works after a reload', (await text(v)).includes('View only'));
  await v.close();
  await go(A, 'customers'); ok('the admin tab did not change', await A.locator('[data-app=office]').count() === 1);
  await go(A, 'audit'); t = await text(A); ok('the audit page works', !/could not be shown/.test(t));
  const before = await U.evaluate(() => document.querySelector('[data-app]')?.getAttribute('data-app')); ok('the customer is still logged in', before === 'site');
  await U.goto(`${base}/?view=staff#/`); await U.waitForTimeout(1500); t = await text(U);
  ok('a customer cannot open another dashboard by its address', !t.includes('My work') && /Access denied/i.test(t) && t.includes('Home'), t.slice(0, 400));
});
await group('Bangla on a phone', async () => {
  const P = await profile('bn', { width: 390, height: 844 });
  await P.goto(base); await P.waitForSelector('#auth-user'); let t = await text(P);
  ok('the login page has no extra text', !EXTRA.test(t) && !t.includes('আপনার অ্যাকাউন্টের তথ্য দিন') && !t.includes('কোনো প্রকল্পের ছবি নয়'), t);
  await P.screenshot({ path: 'vf-phone-login.png', fullPage: true });
  await signUp(P, 'রহিমা খাতুন', 'Rahima Khatun');
  await go(P, 'estimates/new'); await P.waitForSelector('#est-soil'); await P.waitForTimeout(500);
  await btn(P, 'মাটির রিপোর্ট আপলোড').first().click(); await P.waitForTimeout(400);
  t = await text(P); const latin = t.split('\n').filter((l) => /[A-Za-z]{2,}/.test(l.replace(/English|NID|PDF|SMS|CSV|MB|SPT|Save as PDF|UCS|BNBC|RAJUK/g, '')));
  ok('the Bangla upload box has no English words', !latin.length, latin.join(' | '));
  ok('no sideways scrolling', await P.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await P.screenshot({ path: 'vf-phone-upload.png' });
});
const unexpected = problems.filter((x) => !x.includes('BackendError: access_denied')); // that one is the blocked customer
ok('no console problems', unexpected.length === 0, [...new Set(unexpected)].join(' | '));
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
await b.close();
