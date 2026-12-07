import { chromium } from 'playwright-core';
import { mkdirSync as makeFolder } from 'node:fs';
import { chdir } from 'node:process';
for (const u of process.argv.slice(2)) if (/:517[3-5]\b/.test(u)) throw new Error('Never test on the real website, the showcase or the old estimator.');
makeFolder(process.env.SHOTS ?? 'browser-results', { recursive: true });
chdir(process.env.SHOTS ?? 'browser-results'); // screenshots and PDFs are saved here
const b = await chromium.launch({ channel: 'msedge', headless: true });
const errs = []; let fails = 0;
const ok = (n, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${c ? '' : String(x).slice(0, 700)}`); };
const ctx = await b.newContext({ viewport: { width: 1366, height: 900 } });
await ctx.addInitScript(() => localStorage.setItem('erp:lang', 'en'));
const p = await ctx.newPage(); p.setDefaultTimeout(10000);
p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errs.push(m.text().slice(0, 300)); });
p.on('pageerror', (e) => errs.push(`PAGEERROR ${e.message}`));
const wait = (n) => p.waitForTimeout(n);
const go = async (r) => { await p.evaluate((x) => { location.hash = `#/${x}`; }, r); await wait(1200); };
const btn = (name) => p.getByRole('button', { name, exact: true });
const dlg = () => p.locator('dialog[open]').last();
const main = () => p.locator('main').innerText();
const toast = () => p.locator('[popover]').innerText().catch(() => '');
const login = async (u) => { await p.locator(`[data-user=${u}]`).click({ timeout: 60000 }); await p.waitForSelector('[data-app]', { state: 'attached' }); await wait(1800); };
const openAccount = async () => { const a = p.locator('button[aria-controls=account-menu]'); if (await a.count() && await a.getAttribute('aria-expanded') === 'false') { await a.click(); await p.waitForTimeout(250); } };
const logout = async () => { await openAccount(); await btn('Log out').first().click(); await p.waitForSelector('#auth-user'); };
const save = async (n = 'Save') => { await dlg().getByRole('button', { name: n, exact: true }).click(); await wait(1200); };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const photo = { name: 'photo.png', mimeType: 'image/png', buffer: PNG };
await p.goto('http://localhost:5190/');
try {
  await login('investor');
  await p.locator('main').getByText('Badda, Dhaka').first().waitFor({ timeout: 20000 }).catch(() => {});
  // Land and shares are not offered on the user dashboard now (the owner's decision, 2026-12-03). The offers page still works.
  ok('the user dashboard shows no land and shares', !/New land and shares|Buy land or shares/.test(await main()), await main());
  ok('the dashboard shows what they own, have booked and must pay', /Open applications/.test(await main()) && /Total to pay/.test(await main()));
  await go('market'); await p.locator('main a[href*="/market/"]').first().click(); await wait(1500);
  ok('a coming-soon offer cannot be booked', (await main()).includes('Sales have not started yet') && await btn('Book now').count() === 0);
  ok('the map loads only when asked', await p.locator('iframe').count() === 0);
  ok('buyers see no admin tools', !(await main()).includes('Steps to publish'));
  await go('profile'); await btn('Edit').first().click();
  const f = await dlg().innerText(); await dlg().getByLabel(/Mobile/).fill('01700000001'); await dlg().getByLabel(/NID/).fill('1990123456789'); await save();
  ok('personal details saved', await p.locator('dialog[open]').count() === 0, f + await dlg().innerText().catch(() => ''));
  await p.locator('main input[type=file]').first().setInputFiles(photo); await wait(1500); ok('NID image uploaded', (await main()).includes('photo.png'), await toast());
  await btn('Verify').click(); await wait(500); await dlg().getByRole('button', { name: /Send/ }).click(); await wait(1200);
  await dlg().getByRole('button', { name: /SMS/ }).click().catch(() => {}); await wait(800);
  const code = (await p.locator('body').innerText()).match(/\b\d{6}\b/)?.[0]; if (await p.locator('dialog[open]').count() > 1) { await p.keyboard.press('Escape'); await wait(400); }
  const agree = dlg().locator('input[type=checkbox]'); for (const c of await agree.all()) await c.check();
  await dlg().getByLabel(/code/i).first().fill(code ?? ''); await dlg().locator('button[type=submit], button.btn-primary').last().click(); await wait(1500);
  ok('phone verified with the code', !(await main()).match(/Phone:\s*Not verified/), `${code} ${await main()}`);
  await logout();

  await login('admin');
  ok('admins are told there is an NID to check', await p.getByRole('link', { name: /Notifications: [1-9]/ }).count() === 1);
  await go('customers'); await p.locator('main').getByText('Sample investor').first().waitFor({ timeout: 15000 }).catch(() => {}); ok('admins see buyers too', (await main()).includes('Sample investor'));
  await p.locator('main li button', { hasText: 'Sample investor' }).click(); await wait(800); await btn('I checked it, the NID is correct').click(); await wait(1200);
  ok('NID verified', /NID ✓/.test(await main()), await toast());

  await go('market'); await btn('New offer').click();
  const fill = async (l, v) => dlg().getByLabel(l, { exact: false }).first().fill(v);
  await dlg().getByRole('combobox', { name: /^Project/ }).selectOption({ index: 1 });
  await save(); ok('missing details are refused', (await dlg().innerText()).length > 0 && await p.locator('dialog[open]').count() === 1);
  for (const [l, v] of [['Bangla title', 'পরীক্ষার শেয়ার'], ['English title', 'Test shares'], ['Bangla description', 'বিস্তারিত বাংলা বিবরণ'], ['English description', 'A full English description'],
    ['Bangla address', 'মিরপুর, ঢাকা'], ['English address', 'Mirpur, Dhaka'], ['Latitude', '51.5'], ['Longitude', '90.36'], ['Price per share', '10,000'], ['Total shares', '10'], ['Maximum per person', '5']]) await fill(l, v);
  await save(); ok('a place outside Bangladesh is refused', (await dlg().innerText()).includes('latitude and longitude in Bangladesh'));
  await fill('Latitude', '23.80'); await save(); await wait(1200);
  ok('offer created as a draft', /OFR-\d{4}/.test(await main()) && (await main()).includes('Draft'), await toast());
  await btn('Open sales').click(); await wait(800); ok('no sale without a lawyer’s review', (await toast()).includes('lawyer’s review first'), await toast());
  await p.locator('section[aria-labelledby=offer-admin] input[type=file]').nth(0).setInputFiles(photo); await wait(1800);
  await p.locator('section[aria-labelledby=offer-admin] input[type=file]').nth(1).setInputFiles({ ...photo, name: 'review.png' }); await wait(1800);
  await btn('Record').click(); await dlg().getByLabel('Lawyer’s name').fill('Test Lawyer'); await dlg().getByLabel('Enrolment number').fill('BC-1'); await dlg().getByLabel('Review date').fill('2026-11-30'); await dlg().getByLabel('What was checked').fill('Papers and terms'); await save();
  ok('the review is recorded', (await main()).includes('Test Lawyer (BC-1)'), await dlg().innerText().catch(() => ''));
  await btn('Open sales').click(); await wait(800); ok('no sale with placeholder legal text', (await toast()).includes('still a draft'), await toast());
  const offerUrl = await p.evaluate(() => location.hash.slice(2));
  await go('config?page=legal_documents');
  for (let n = 0; n < 3; n += 1) {
    await p.locator('main button', { hasText: /^Edit$/ }).nth(n).click(); await wait(500);
    const c = dlg().locator('input[type=checkbox]').first();
    if (await c.isChecked()) await c.uncheck(); else await c.check();
    await save();
  }
  await go(offerUrl); await btn('Open sales').click(); await wait(1200); ok('sales are open', (await main()).includes('For sale now') && await btn('Close sales').count() === 1, await toast());
  ok('an offer on sale cannot be edited', await btn('Edit offer').count() === 0);
  await logout();

  await login('investor'); await go('market');
  await p.locator('main', { hasText: 'Test shares' }).waitFor({ timeout: 10000 }).catch(() => {}); // the list loads after the page
  ok('the offers page shows it', (await main()).includes('Test shares'), await main());
  if (await p.getByText('Please read and agree').count()) console.log('INFO consent page shown');
  await go(offerUrl); await p.fill('#book-units', '6'); await wait(200); ok('more than the limit is refused on screen', (await main()).includes('whole number from 1 to 5') && await btn('Book now').isDisabled());
  await p.fill('#book-units', '৩'); await wait(200); ok('Bangla digits work, and the total is right', (await main()).includes('30,000'));
  ok('booking needs agreement', await btn('Book now').isDisabled());
  await p.locator('main form input[type=checkbox]').check(); await btn('Book now').click(); await wait(1800);
  ok('the booking is sent', (await main()).includes('BK-000001') && (await main()).includes('Waiting for approval'), await toast() + await main());
  await p.screenshot({ path: 'mk-portfolio-1.png', fullPage: true }); await logout();

  await login('admin'); const tile = p.locator('main li a', { hasText: 'Booking and investment approval' }); ok('the admin dashboard shows the booking', (await tile.innerText()).includes('1')); await p.screenshot({ path: 'mk-admin-home.png', fullPage: true });
  await tile.click(); await wait(1800); ok('the count of units left is right', (await main()).includes('7 shares / 10'), await main());
  await btn('Approve').click(); await wait(1500); ok('booking approved', (await main()).includes('Payment due'), await toast()); await p.screenshot({ path: 'mk-offer-admin.png', fullPage: true }); await logout();

  await login('investor'); await go('portfolio');
  await p.locator('main', { hasText: 'left to pay by' }).waitFor({ timeout: 10000 }).catch(() => {}); // the list loads after the page
  ok('the buyer sees the amount and date', (await main()).includes('৳30,000 left to pay by'), await main());
  await p.getByRole('link', { name: 'Pay', exact: true }).click(); await wait(1200);
  const row = p.locator('main li, main tr, main .card').filter({ hasText: 'BK-000001' }).last(); await row.getByRole('button', { name: /Pay/ }).click(); await wait(600);
  const form = await dlg().innerText(); const method = dlg().getByRole('combobox').first(); if (await method.count()) await method.selectOption('cash').catch(() => {});
  const amount = dlg().getByLabel(/Amount/).first(); if (!(await amount.inputValue())) await amount.fill('30000');
  await dlg().locator('button[type=submit]').click(); await wait(1500); ok('cash payment recorded', await p.locator('dialog[open]').count() === 0, form + await dlg().innerText().catch(() => ''));
  await go('portfolio'); ok('nothing is owned before the cash is verified', (await main()).includes('Nothing yet')); await logout();

  await login('admin'); await go('payments?tab=work'); const pay = p.locator('main li').filter({ hasText: 'BK-000001' }).first();
  await pay.getByRole('button', { name: /Verify/ }).click(); await wait(500); await dlg().getByLabel(/Receipt/).fill('R-9001'); await dlg().locator('button[type=submit]').click(); await wait(1500);
  ok('cash verified', await p.locator('dialog[open]').count() === 0, await dlg().innerText().catch(() => '')); await logout();

  await login('investor'); await go('portfolio');
  await p.locator('main', { hasText: 'Ownership added' }).waitFor({ timeout: 10000 }).catch(() => {});
  const t = await main();
  ok('ownership is added automatically', t.includes('3 shares') && t.includes('Ownership added') && t.includes('Fully paid'), t);
  await p.screenshot({ path: 'mk-portfolio-2.png', fullPage: true });
  await p.emulateMedia({ media: 'print' }); ok('the statement prints without buttons', !(await btn('Print or PDF').isVisible())); await p.emulateMedia({ media: null });
  await logout();
  await login('admin'); await go('audit'); await wait(2000); const a = (await main()).replace(/\s+/g, ' ');
  ok('audit log is readable', /Ownership records|Bookings/.test(a) && !/[a-z]+_[a-z]+|[0-9a-f]{8}-[0-9a-f]{4}/.test(a), (a.match(/[a-z]+_[a-z]+|[0-9a-f]{8}-[0-9a-f]{4}/) ?? [])[0]);
} catch (e) { fails++; console.log('FAIL stopped:', e.message.slice(0, 600)); await p.screenshot({ path: 'mk-fail.png' }); console.log((await p.locator('body').innerText()).slice(0, 900)); }
console.log('console problems:', errs.length ? [...new Set(errs)].join('\n') : 'none'); console.log('failed checks:', fails);
await b.close();
