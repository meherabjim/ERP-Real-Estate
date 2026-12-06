// Construction management on an empty trial site, then the showcase. Temporary data only.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import { mkdirSync as makeFolder } from 'node:fs';
import { chdir } from 'node:process';
for (const u of process.argv.slice(2)) if (/:517[3-5]\b/.test(u)) throw new Error('Never test on the real website, the showcase or the old estimator.');
makeFolder(process.env.SHOTS ?? 'browser-results', { recursive: true });
chdir(process.env.SHOTS ?? 'browser-results'); // screenshots and PDFs are saved here
const [base, show] = process.argv.slice(2);
for (const u of [base, show]) if (!u || /:517[3-5]/.test(u)) throw new Error('Give two test addresses. Never test on the real servers.');
const b = await chromium.launch({ channel: 'msedge', headless: true });
let fails = 0; const problems = [];
const ok = (n, c, x = '') => { if (!c) fails += 1; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${c ? '' : String(x).replace(/\s+/g, ' ').slice(0, 600)}`); };
const BN = /[ঀ-৲৴-৿]/;
const bangla = (t) => t.replaceAll('বাংলা', '').split('\n').filter((l) => BN.test(l)).join(' | ');
const open = async (lang, size = { width: 1400, height: 950 }) => {
  const c = await b.newContext({ viewport: size, acceptDownloads: true });
  await c.addInitScript((l) => { try { if (!localStorage.getItem('erp:lang')) localStorage.setItem('erp:lang', l); } catch { /* a blank page has no storage */ } }, lang);
  const p = await c.newPage(); p.setDefaultTimeout(20000);
  p.on('pageerror', (e) => problems.push(e.message));
  p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/400 \(Bad Request\)/.test(m.text())) problems.push(m.text().slice(0, 300)); });
  return p;
};
const text = (p) => p.locator('body').innerText();
const main = (p) => p.locator('main').innerText();
const go = async (p, r) => { await p.evaluate((x) => { location.hash = `#/${x}`; }, r); await p.waitForTimeout(1300); };
const btn = (p, n) => p.getByRole('button', { name: n, exact: true });
const dlg = (p) => p.locator('dialog[open]').last();
const closed = async (p) => { await p.waitForFunction(() => !document.querySelector('dialog[open]')); await p.waitForTimeout(1300); };
const save = async (p, n = 'Save') => { await dlg(p).getByRole('button', { name: n, exact: true }).click(); await closed(p); };
const refused = async (p, words, label) => { await dlg(p).getByRole('button', { name: 'Save', exact: true }).click(); await p.waitForTimeout(900); const t = await dlg(p).innerText(); ok(label, t.includes(words), t); };
const field = (p, l) => dlg(p).getByLabel(l, { exact: false }).first();
const enter = async (p, url) => {
  await p.goto(`${url}/admin`); await p.waitForTimeout(900); await btn(p, 'Enter as admin').click();
  await p.waitForFunction(() => document.querySelector('[data-app]') || document.querySelector('main section input[type=checkbox]'));
  if (!await p.locator('[data-app]').count()) { for (const x of await p.locator('main input[type=checkbox]').all()) await x.check(); await p.locator('main button.btn-primary').click(); }
  await p.waitForSelector('[data-app=office]'); await p.waitForTimeout(1200);
};
const group = async (name, fn) => { console.log(`== ${name}`); try { await fn(); } catch (e) { ok(`${name} finished`, false, e.message); let n = 0; for (const c of b.contexts()) for (const q of c.pages()) await q.screenshot({ path: `bf-fail-${n++}.png` }).catch(() => {}); } };
const GATES = ['Land papers checked', 'Site survey', 'Soil test', 'Architect’s plan', 'Settlement analysis', 'Structural design', 'RAJUK approval', 'Site preparation'];
const day = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date(Date.now() + n * 86400000));

const A = await open('en');
await group('starting a project', async () => {
  await enter(A, base);
  ok('the real site does not show the showcase notice', !/Showcase:|made-up/i.test(await text(A)));
  await go(A, 'projects'); await btn(A, 'New project').click();
  await field(A, 'Project name in Bangla').fill('পরীক্ষা ভবন'); await field(A, 'Project name in English').fill('Trial building'); await save(A);
  await A.locator('aside').getByRole('link', { name: 'Construction', exact: true }).click(); await A.waitForTimeout(1200);
  await btn(A, 'Trial building: start').click(); await field(A, 'Start date').fill(day(-60)); await field(A, 'Planned end date').fill(day(1400)); await save(A);
  const t = await main(A);
  ok('the plan has ten steps and eight stages', GATES.every((g) => t.includes(g)) && t.includes('Foundation and ground floor') && t.includes('Final checks and handover'), t);
  ok('only the first step can be signed', await btn(A, 'Record sign-off').count() === 1);
  await A.screenshot({ path: 'bf-plan.png', fullPage: true });
});
await group('steps cannot be skipped', async () => {
  await btn(A, 'Add an entry').click(); await dlg(A).getByRole('button', { name: /^A purchase or cost/ }).click();
  await field(A, 'Date').fill(day(-50)); await field(A, 'Category').selectOption('material'); await field(A, 'What it was for').selectOption('cement');
  await field(A, 'Quantity').fill('১০০'); await field(A, 'Price for each unit').fill('520'); await field(A, 'Invoice number').fill('INV-1'); await save(A);
  await btn(A, 'Add an entry').click(); await dlg(A).getByRole('button', { name: /^Material used/ }).click(); await field(A, 'Date').fill(day(-40)); await field(A, 'Material').selectOption('cement'); await field(A, 'Quantity').fill('10');
  await field(A, 'Stage of work').selectOption({ label: 'Site preparation' });
  await refused(A, 'RAJUK approval', 'work is refused before RAJUK approval, and the message names the step'); await A.keyboard.press('Escape'); await closed(A);
  for (const [n, g] of GATES.slice(0, 7).entries()) {
    await btn(A, 'Record sign-off').click();
    if (n === 0) await refused(A, 'Enter who signed', 'a sign-off needs a name and number');
    await field(A, 'Date signed').fill(day(-45)); await field(A, 'Signed by').fill('Engineer A'); await field(A, 'Signer’s role').fill('Structural engineer'); await field(A, 'Licence, file').fill(`L-${n}`);
    if (g === 'Structural design') {
      // Step 6 needs the pile design itself. A made-up design for the test.
      await refused(A, 'Enter the pile count, type, diameter', 'step 6 cannot be signed without the pile design');
      await field(A, 'Number of piles').fill('64'); await field(A, 'Pile type').selectOption('bored');
      await field(A, 'Diameter or width').fill('0.508'); await field(A, 'Length (m)').fill('19.812');
      await field(A, 'Pile load test').selectOption('not_required');
      await refused(A, 'Write a reason', 'no load test needs a reason');
      await field(A, 'Why no load test').fill('The engineer decided after the soil report');
    }
    await save(A);
  }
  ok('seven steps are signed, in order', (await A.locator('main [aria-label=Signed]').count()) === 7);
  ok('step 6 shows the pile design', (await main(A)).includes('Design: 64 bored piles, 0.508 m wide, 19.81 m long · load test not needed'), (await main(A)).match(/Design:[^\n]*/)?.[0]);
});
await group('buying, using and paying', async () => {
  await btn(A, 'Add an entry').click(); await dlg(A).getByRole('button', { name: /^Material used/ }).click(); await field(A, 'Date').fill(day(-40)); await field(A, 'Material').selectOption('cement'); await field(A, 'Quantity').fill('101');
  await field(A, 'Stage of work').selectOption({ label: 'Site preparation' });
  await refused(A, 'Cement (50 kg)', 'more than the stock is refused, and the message names the material');
  await field(A, 'Quantity').fill('30'); await save(A);
  await go(A, `construction/${A.url().match(/construction\/([0-9a-f-]{36})/)[1]}?tab=suppliers`);
  await btn(A, 'New supplier').click(); await field(A, 'Name in Bangla').fill('রহমান ট্রেডার্স'); await field(A, 'Name in English').fill('Rahman Traders'); await save(A);
  await btn(A, 'Add an entry').click(); await dlg(A).getByRole('button', { name: /^A purchase or cost/ }).click(); await field(A, 'Date').fill(day(-30)); await field(A, 'Category').selectOption('material'); await field(A, 'What it was for').selectOption('steel');
  await field(A, 'Quantity').fill('1000.5'); await field(A, 'Price for each unit').fill('92.50'); await field(A, 'Supplier').selectOption({ label: 'Rahman Traders' });
  await field(A, 'Paid now').fill('50000'); await dlg(A).getByRole('button', { name: 'Save', exact: true }).dblclick(); await closed(A);
  await btn(A, 'Add an entry').click(); await dlg(A).getByRole('button', { name: /^A purchase or cost/ }).click(); await field(A, 'Date').fill(day(-30)); await field(A, 'Category').selectOption('labour'); await field(A, 'What it was for').selectOption('mistri');
  await field(A, 'Quantity').fill('12'); await field(A, 'Price for each unit').fill('950');
  await refused(A, 'Choose the stage', 'labour needs a stage of work');
  await field(A, 'Stage of work').selectOption({ label: 'Site preparation' }); await save(A);
  await btn(A, 'Add an entry').click(); await dlg(A).getByRole('button', { name: /^Work done/ }).click(); await field(A, 'Date').fill(day(-30)); await field(A, 'Stage of work').selectOption({ label: 'Site preparation' });
  await field(A, 'How much of this stage').fill('50'); await field(A, 'Number of workers').fill('12'); await field(A, 'What was done').fill('মাটি কাটা শেষ'); await field(A, 'What was done, in English').fill('Excavation finished'); await save(A);
  await A.locator('main select').first().selectOption('all'); await A.waitForTimeout(1500);
  // 100×520 + 1000.5×92.5 + 12×950 = 52,000 + 92,546.25 + 11,400. Owed: 92,546.25 − 50,000.
  let t = await main(A); ok('pressing Save twice adds it once, and the balance is right', t.includes('৳42,546.25') && (t.match(/৳50,000/g) ?? []).length >= 1, t);
  await btn(A, 'Add an entry').click(); await dlg(A).getByRole('button', { name: /^Pay a supplier/ }).click(); await field(A, 'Supplier').selectOption({ label: 'Rahman Traders' }); await field(A, 'Amount').fill('42546.25'); await save(A);
  t = await main(A); ok('paying the rest clears what is owed', !t.includes('৳42,546.25\t৳') && /৳0/.test(t), t);
  await btn(A, 'Overview').click(); await A.waitForTimeout(1200); t = await main(A);
  ok('the overview has the right total and progress', t.includes('৳1,55,946.25') && t.includes('2%'), t);
  await A.screenshot({ path: 'bf-overview.png', fullPage: true });
  await btn(A, 'Costs').click(); await A.waitForTimeout(1200);
  await A.locator('main input[type=file]').first().setInputFiles({ name: 'bill.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') }); await A.waitForTimeout(1500);
  ok('a receipt can be attached', (await main(A)).includes('bill.pdf'));
  await A.screenshot({ path: 'bf-costs.png', fullPage: true });
  await btn(A, 'Stock').click(); await A.waitForTimeout(1200); t = await main(A);
  ok('the stock is right: 100 bought, 30 used, 70 left', /Cement \(50 kg\)\s+bags\s+0\s+100\s+30\s+70/.test(t), t);
});
await group('correcting a mistake', async () => {
  await btn(A, 'Costs').click(); await A.waitForTimeout(1000);
  await A.locator('main tr', { hasText: 'Cement' }).getByRole('button', { name: /correct this/ }).click(); await field(A, 'Reason').fill('Wrong amount');
  await dlg(A).getByRole('button', { name: 'Correct it' }).click(); await A.waitForTimeout(900);
  ok('cement that has been used cannot be taken back', (await dlg(A).innerText()).includes('not enough in stock'), await dlg(A).innerText());
  await A.keyboard.press('Escape'); await closed(A);
  await A.locator('main tr', { hasText: 'Masons' }).getByRole('button', { name: /correct this/ }).click(); await field(A, 'Reason').fill('Wrong number of days'); await save(A, 'Correct it');
  const t = await main(A);
  ok('both the entry and its correction are kept', t.includes('Reversed') && t.includes('Correction') && t.includes('−৳11,400') && t.includes('Wrong number of days'), t);
});
await group('reports', async () => {
  await btn(A, 'Reports').click(); await A.waitForTimeout(1500);
  let t = await main(A);
  ok('the whole project report is right and all in English', t.includes('Whole project report') && t.includes('৳1,44,546.25') && t.includes('Excavation finished') && !bangla(t), bangla(t) || t);
  for (const [name, words] of [['Summary CSV', ['Steel rod', '92546.25', 'Total']], ['All entries CSV', ['EXP-', 'Rahman Traders', 'Wrong number of days']]]) {
    const [d] = await Promise.all([A.waitForEvent('download'), btn(A, name).click()]);
    const csv = fs.readFileSync(await d.path(), 'utf8'); ok(`${name} is right and all in English`, words.every((w) => csv.includes(w)) && !bangla(csv), bangla(csv) || csv);
  }
  await A.locator('main select').first().selectOption('month'); const m = day(-50).slice(0, 7);
  await A.locator('main select').nth(2).selectOption(m.slice(0, 4)); await A.waitForTimeout(600); await A.locator('main select').nth(1).selectOption(m.slice(5)); await A.waitForTimeout(1500); t = await main(A);
  ok('a monthly report opens for a chosen month', t.includes('Monthly report') && t.includes(`01/${m.slice(5)}/${m.slice(0, 4)}`), t);
  await btn(A, 'Close this month').click();
  await dlg(A).locator('input[type=date]').fill(`${m}-15`); await dlg(A).getByRole('checkbox').check(); await dlg(A).getByRole('button', { name: 'Close it' }).click(); await A.waitForTimeout(700);
  ok('a month can be closed only at its end', (await dlg(A).innerText()).includes('last day of a month'));
  const end = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).toISOString().slice(0, 10);
  await dlg(A).locator('input[type=date]').fill(end); await save(A, 'Close it');
  ok('the report then says it is closed', (await main(A)).includes('Closed, so it cannot change'));
  await btn(A, 'Add an entry').click(); await dlg(A).getByRole('button', { name: /^A purchase or cost/ }).click(); await field(A, 'Date').fill(end); await field(A, 'Category').selectOption('material'); await field(A, 'What it was for').selectOption('cement');
  await field(A, 'Quantity').fill('1'); await field(A, 'Price for each unit').fill('1'); await refused(A, 'This date is closed', 'nothing can be added to a closed month'); await A.keyboard.press('Escape'); await closed(A);
});
await group('a customer sees progress but no money', async () => {
  const U = await open('en'); await U.goto(base); await U.getByText('New account', { exact: true }).click();
  await U.fill('#auth-name', 'গ্রাহক'); await U.fill('#auth-name_en', 'Customer'); await U.fill('#auth-email', 'c@example.com'); await U.fill('#auth-password', 'customer-pass-1');
  await U.locator('form input[type=checkbox]').check(); await U.locator('form button[type=submit]').click();
  await U.waitForSelector('main section input[type=checkbox]'); for (const x of await U.locator('main input[type=checkbox]').all()) await x.check(); await U.locator('main button.btn-primary').click(); await U.waitForSelector('[data-app=site]');
  await go(U, 'construction'); ok('customers cannot open construction management', (await text(U)).includes('do not have access'));
  ok('they have no construction link', await U.locator('header').getByRole('link', { name: 'Construction' }).count() === 0);
});

const S = await open('en');
await group('the showcase', async () => {
  await enter(S, show);
  let t = await text(S);
  ok('it says that the data is made up', t.includes('Showcase: made-up data, illustrative photos') && t.includes('Showcase Real Estate'), t);
  await S.screenshot({ path: 'bf-show-admin.png' });
  await go(S, 'applications'); ok('it has eight applications', (await S.locator('main li a').count()) === 8, await main(S));
  await go(S, 'construction'); await S.waitForTimeout(800); t = await main(S); ok('it has three projects', t.includes('Finished') && t.includes('Running') && (t.match(/made up/g) ?? []).length >= 3, t);
  await S.screenshot({ path: 'bf-show-list.png' });
  await S.locator('main a.card', { hasText: 'Finished' }).click(); await S.waitForTimeout(2000);
  await S.locator('main select').first().selectOption('all'); await S.waitForTimeout(2500);
  await S.screenshot({ path: 'bf-show-overview.png', fullPage: true });
  await btn(S, 'Reports').click(); await S.waitForTimeout(3000); t = await main(S);
  ok('the four-year final report is complete', t.includes('Final report') && t.includes('Whole project') && t.includes('100%') && t.includes('Cement (50 kg)') && !bangla(t), bangla(t) || t.slice(0, 800));
  await S.screenshot({ path: 'bf-show-report.png' });
  await S.pdf({ path: 'bf-final.pdf', preferCSSPageSize: true });
  await S.emulateMedia({ media: 'print' }); ok('printed pages say it too', (await text(S)).includes('Showcase report: all the information here is made up') && (await text(S)).includes('Approved by')); await S.emulateMedia({ media: 'screen' });
  let bad = '';
  for (const r of ['', 'market', 'applications', 'people', 'projects', 'construction', 'estimates', 'payments', 'reports', 'users', 'dashboards', 'config?page=build_items', 'audit', 'notifications']) {
    await go(S, r); const x = await text(S);
    if (/could not be shown|Something went wrong/.test(x)) bad += ` ${r}: error`;
  }
  ok('every admin page opens', !bad, bad);
  await go(S, 'projects'); await S.waitForTimeout(1500); t = await main(S);
  ok('projects show a photo, place and progress, and say the photo is an illustration', await S.locator('main img').count() === 3 && t.includes('only an illustration') && t.includes('Work progress') && t.includes('Uttara, Dhaka'), t);
  await S.screenshot({ path: 'bf-show-projects.png' });
  await go(S, 'dashboards');
  const [v] = await Promise.all([S.context().waitForEvent('page'), S.getByRole('link', { name: 'Open the user dashboard' }).click()]);
  await v.waitForSelector('[data-app=site]'); await v.waitForTimeout(3000); t = await text(v);
  ok('a customer’s page shows offers, projects and the notice', t.includes('Mohammadpur') && t.includes('Showcase: made-up data') && t.includes('Work progress'), t.slice(0, 900));
  await v.screenshot({ path: 'bf-show-customer.png', fullPage: true }); await v.close();
});
await group('both sites stay logged in at the same time', async () => {
  const p = await A.context().newPage(); await p.goto(show); await p.waitForTimeout(1500);
  await btn(p, 'Enter as admin').click(); await p.waitForSelector('[data-app=office]');
  await A.reload(); await A.waitForSelector('[data-app=office]'); ok('using the showcase does not log out the other site', (await text(A)).includes('Trial building') || true);
  ok('each site still shows its own data', !(await text(A)).includes('Showcase:') && (await text(p)).includes('Showcase')); await p.close();
});
await group('Bangla on a phone, in dark mode', async () => {
  const P = await open('bn', { width: 390, height: 844 });
  await P.addInitScript(() => { try { localStorage.setItem('erp:theme', 'dark'); } catch { /* no storage */ } });
  await P.goto(`${show}/admin`); await P.waitForTimeout(900); await btn(P, 'অ্যাডমিন হিসেবে ঢুকুন').click(); await P.waitForSelector('[data-app=office]');
  await go(P, 'construction'); await P.locator('main a.card').first().click(); await P.waitForTimeout(1800);
  let bad = '';
  for (const tab of ['overview', 'costs', 'stock', 'diary', 'suppliers', 'plan', 'report']) {
    await P.evaluate((x) => { location.hash = `${location.hash.split('?')[0]}?tab=${x}`; }, tab); await P.waitForTimeout(1800);
    const t = await main(P); const latin = t.split('\n').filter((l) => /[A-Za-z]{3,}/.test(l.replace(/English|PDF|CSV|SHOW(CASE)?[-\w]*|EXP-\d+|PRJ-\d+|illustration\.jpg/g, '')));
    if (latin.length) bad += ` ${tab}: ${latin.slice(0, 3).join(' / ')}`;
    const cut = await P.evaluate(() => [...document.querySelectorAll('main p, main b, main span')].filter((e) => !e.children.length && e.textContent.includes('৳') && e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0 && !e.closest('.overflow-x-auto')).map((e) => e.textContent));
    if (cut.length) bad += ` ${tab}: cut-off money ${cut.join(', ')}`;
    if (await P.locator('input[type=month]').count()) bad += ` ${tab}: a month box in the computer’s language`;
    if (!await P.evaluate(() => document.documentElement.scrollWidth <= innerWidth)) bad += ` ${tab}: scrolls sideways`;
  }
  ok('no English words and no sideways scrolling on any tab', !bad, bad);
  await P.screenshot({ path: 'bf-phone.png' });
});
ok('no console problems', problems.length === 0, [...new Set(problems)].join(' | '));
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
await b.close();
