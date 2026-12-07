import { chromium } from 'playwright-core';
import fs from 'node:fs';
import { mkdirSync as makeFolder } from 'node:fs';
import { chdir } from 'node:process';
for (const u of process.argv.slice(2)) if (/:517[3-5]\b/.test(u)) throw new Error('Never test on the real website, the showcase or the old estimator.');
makeFolder(process.env.SHOTS ?? 'browser-results', { recursive: true });
chdir(process.env.SHOTS ?? 'browser-results'); // screenshots and PDFs are saved here
const b = await chromium.launch({ channel: 'msedge', headless: true });
const errs = []; let fails = 0;
const ok = (n, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${c ? '' : String(x).slice(0, 500)}`); };
const ctx = await b.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true, geolocation: { latitude: 23.81, longitude: 90.41 }, permissions: ['geolocation'] });
await ctx.addInitScript(() => localStorage.setItem('erp:lang', 'en'));
const p = await ctx.newPage();
p.setDefaultTimeout(15000);
p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errs.push(m.text().slice(0, 300)); });
p.on('pageerror', (e) => errs.push(`PAGEERROR ${e.message}`));
const wait = (n) => p.waitForTimeout(n * 2);
const go = async (r) => { await p.evaluate((x) => { location.hash = `#/${x}`; }, r); await wait(800); };
const btn = (name, exact = true) => p.getByRole('button', { name, exact });
const dlg = () => p.locator('dialog[open]').last();
const main = () => p.locator('main').innerText();
const toast = () => p.locator('[popover]').innerText().catch(() => '');
// Right after logging out the page can still be settling, so the login is tried again if it did not go through.
const login = async (u, pw = 'changeme') => {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await p.waitForSelector('#auth-user', { timeout: 30000 }); await wait(400);
    await p.fill('#auth-user', u); await p.fill('#auth-password', pw); await p.click('form button[type=submit]');
    // Logged in once the login form is gone: the site or the consent page is showing.
    if (await p.waitForSelector('#auth-user', { state: 'detached', timeout: 6000 }).then(() => true, () => false)) { await wait(800); return; }
    if (await p.locator('form').getByText('not correct').count()) return; // a wrong password stays on the login page
  }
};
const openAccount = async () => { const a = p.locator('button[aria-controls=account-menu]'); if (await a.count() && await a.getAttribute('aria-expanded') === 'false') { await a.click(); await p.waitForTimeout(250); } };
const logout = async () => { await openAccount(); await p.getByRole('button', { name: 'Log out' }).first().click(); await p.waitForSelector('#auth-user'); };
const saveDlg = async (name = 'Save') => { await dlg().getByRole('button', { name, exact: true }).click(); await wait(900); };
const step = async (n, f) => { try { await f(); } catch (e) { fails++; console.log('FAIL step', n, String(e.message).slice(0, 500)); await p.screenshot({ path: `erp-fail-${n}.png` }); } };
const png = { name: 'receipt.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') };
const smsCode = async () => { const t = await dlg().innerText(); return t.match(/\d{6}/)?.[0]; };
let appUrl = '';

await p.goto('http://localhost:5190/');
await step('login', async () => {
  await login('admin', 'wrong'); ok('wrong password refused', (await p.locator('form').innerText()).includes('not correct'));
});

await step('staff-create', async () => {
  await login('staff'); await go('people');
  await btn('Create landowner account').click();
  await dlg().getByLabel('Full name').fill('Test Rahim'); await dlg().getByLabel('mobile number').fill('123'); await saveDlg('Create account');
  ok('bad phone refused', (await dlg().innerText()).includes('valid mobile number'));
  await dlg().getByLabel('mobile number').fill('01811-222333'); await saveDlg('Create account');
  ok('landowner created', (await main()).includes('Test Rahim'));
  await btn('Verify with a code').click(); await saveDlg('Send code');
  ok('moves on to the code step', (await dlg().innerText()).includes('Enter the code'));
  await btn('Unsent SMS').click(); await wait(800);
  const code = await smsCode(); ok('code in demo SMS', Boolean(code));
  await p.keyboard.press('Escape'); await wait(300);
  await dlg().getByLabel('6-digit code').fill(code); await saveDlg('Verify');
  ok('consent needed for staff', (await dlg().innerText()).includes('must be accepted'));
  await dlg().getByRole('checkbox').check(); await dlg().getByLabel('6-digit code').fill('000001'); await saveDlg('Verify');
  ok('wrong code refused', (await dlg().innerText()).includes('wrong or has expired'));
  await dlg().getByLabel('6-digit code').fill(code); await saveDlg('Verify');
  ok('phone verified', (await main()).includes('Phone ✓'));
  await btn('I checked it, the NID is correct').click(); await wait(600);
  ok('NID check needs the NID', (await toast()).includes('add the NID'));
  await btn('Add or edit details').click(); await dlg().getByLabel('NID number').fill('1234567890'); await saveDlg();
  await p.locator('main input[type=file]').setInputFiles(png); await wait(1200);
  await btn('I checked it, the NID is correct').click(); await wait(800);
  ok('NID verified', (await main()).includes('NID ✓'));
  ok('staff cannot show full details', await p.getByRole('button', { name: /show in full|View phone/ }).count() === 0);
});
await step('on-behalf', async () => {
  await go('applications'); await btn('New application').click();
  const d = dlg();
  await d.getByLabel('Area / mouza').fill('Badda test'); await saveDlg('Save and add papers');
  appUrl = (await p.evaluate(() => location.hash)).slice(2);
  ok('draft opened', appUrl.startsWith('applications/'));
  await btn('Submit').click(); await wait(800);
  ok('incomplete form names the field', (await toast()).includes('Please fill in this form field: District and upazila or thana'), await toast());
  await btn('Edit').click();
  await dlg().getByLabel('Land address').fill('Road 5'); await dlg().getByLabel('Dag').fill('12'); await dlg().getByLabel('Khatian number').fill('34');
  await dlg().getByLabel('District and upazila').fill('Dhaka, Badda'); await dlg().getByLabel('Deed number').fill('1234/2010');
  await dlg().getByLabel('Number of owners').fill('1'); await dlg().getByLabel('How the land was acquired').selectOption('bought');
  await dlg().getByLabel('Is the land mortgaged').selectOption('no');
  await dlg().getByLabel('Land area').fill('৫'); await dlg().getByLabel('Type of land').selectOption('vacant'); await dlg().getByRole('checkbox').check(); await saveDlg();
  ok('form saved, Bangla digits read', (await main()).includes('Vacant') && /Land area \(katha\)\s+5/.test(await main()));
  await btn('Submit').click(); await wait(800); ok('missing document named', (await toast()).includes('Land deed'));
  for (const doc of ['Land deed', 'Earlier deeds', 'Latest khatian', 'Mutation khatian', 'DCR', 'land tax receipt', 'Photos of the land', 'NID of every owner']) {
    await p.locator('main li').filter({ has: p.getByText(doc, { exact: false }) }).filter({ has: p.locator('input[type=file]') }).first().locator('input[type=file]').setInputFiles(png); await wait(900);
  }
  await btn('Submit').click(); const t0 = Date.now(); await p.locator('[popover]').getByText('moved to the next stage').waitFor({ timeout: 8000 }).catch(() => {}); console.log('INFO submit took ms', Date.now() - t0); await wait(1500);
  ok('submitted on behalf', (await main()).includes('on behalf of the owner') && (await main()).includes('Submitted'), await toast());
  ok('staff cannot review own submission', await btn('Start review').count() === 0);
  await logout();
});
await step('activate', async () => {
  await btn('Activate account').first().click();
  await p.fill('#auth-phone', '01811222333'); await btn('Send code').click(); await wait(900);
  await btn('Unsent SMS').click(); await wait(900); const code = await smsCode(); await p.keyboard.press('Escape'); await wait(300);
  await p.fill('#auth-code', code); await p.fill('#auth-password', 'short'); await p.click('form button[type=submit]'); await wait(700);
  ok('weak password refused', (await p.locator('form').innerText()).includes('at least 8'));
  await p.fill('#auth-password', 'my-demo-pass'); await p.click('form button[type=submit]'); await wait(1200);
  await login('01811222333', 'my-demo-pass');
  ok('owner sees consent first', (await main()).includes('Please read and agree'));
  ok('placeholder legal warning', (await main()).includes('A lawyer has not reviewed it yet'));
  for (const c of await p.locator('main input[type=checkbox]').all()) await c.check();
  await btn('Continue').click(); await wait(1200);
  await wait(1500); ok('owner sees the application staff made', (await main()).includes('Badda test'), (await main()).slice(0, 1500));
});
await step('pay-online', async () => {
  await go('payments'); await btn('Pay').first().click();
  await dlg().getByLabel('Amount').fill('9999'); await saveDlg('Continue');
  ok('overpayment refused', (await dlg().innerText()).includes('more than what is left'));
  await dlg().getByLabel('Amount').fill('2000'); await saveDlg('Continue'); await wait(600);
  ok('demo gateway opens', (await main()).includes('not a real gateway'), await main());
  await btn('Simulate success').click(); await wait(1200);
  await go('payments?tab=ledger'); ok('marked paid', (await main()).includes('Paid') && (await main()).includes('2,000'));
  await logout();
});
await step('resubmit', async () => {
  await login('landowner'); await p.getByRole('link', { name: 'Fix and re-submit' }).click(); await wait(900);
  await wait(1500); ok('reason is shown', (await main()).includes('খাজনার রসিদ হালনাগাদ'));
  await btn('Fix and re-submit').click(); await wait(800); ok('cannot re-submit unfixed', (await toast()).includes('land tax receipt'));
  await p.locator('main li').filter({ hasText: 'land tax receipt' }).locator('input[type=file]').first().setInputFiles(png); await wait(1200);
  ok('new version, old kept', (await main()).includes('Older versions (1)'));
  await btn('Fix and re-submit').click(); await wait(1000);
  ok('re-submitted', (await main()).includes('Document review'));
  await btn('receipt.png (v2)').click(); await wait(900); ok('file opens', await p.locator('dialog[open] img').count() === 1); await p.keyboard.press('Escape');
  await logout();
});
await step('review', async () => {
  await login('admin'); await go(appUrl);
  await btn('Start review').click(); await wait(900);
  const [papers] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), btn('Download PDF').click()]);
  const pdfBytes = fs.readFileSync(await papers.path());
  fs.writeFileSync(`${process.env.SHOTS ?? '.'}/application.pdf`, pdfBytes); // kept to look at
  ok('the admin gets the whole application in one PDF', /^LA-\d+\.pdf$/.test(papers.suggestedFilename()) && pdfBytes.subarray(0, 4).toString() === '%PDF' && pdfBytes.length > 2000, `${papers.suggestedFilename()} ${pdfBytes.length}`);
  await btn('Papers OK').click(); await wait(800); ok('needs accepted documents', (await toast()).includes('has not been accepted'));
  await btn('Problem').first().click(); await saveDlg(); ok('problem needs a note', (await dlg().innerText()).includes('Write a reason')); await p.keyboard.press('Escape'); await wait(300);
  // The Approve button beside each document; the application's own Approve action is outside the list.
  for (let i = 0; i < 8; i += 1) { await p.locator('main li').getByRole('button', { name: 'Approve', exact: true }).first().click(); await wait(800); }
  ok('each document approved', await p.locator('main li').getByRole('button', { name: 'Approve', exact: true }).count() === 0);
  await p.getByPlaceholder('Write a message').fill('Please bring the original deed to the visit'); await btn('Send').click(); await wait(1000);
  ok('message to the applicant', (await main()).includes('Please bring the original deed'));
  await btn('Papers OK').click(); await wait(1000); ok('moved to site visit', (await main()).includes('Site visit'));
  await btn('Set a time').click(); await dlg().getByLabel('Date and time').fill('2030-01-15T10:30'); await saveDlg();
  ok('visit time is Dhaka time', (await main()).includes('15/01/2030, 10:30'));
  await btn('Approve').click(); await wait(800); ok('approval needs a visit', (await toast()).includes('must be completed first'));
  await btn('Get GPS and enter the result').click(); await p.waitForSelector('dialog[open]');
  ok('GPS filled in', await dlg().getByLabel('Latitude').inputValue() === '23.810000');
  await saveDlg('Save result'); ok('checklist item named', (await dlg().innerText()).includes('answer'), await dlg().innerText());
  for (const l of ['road access', 'flood', 'boundary', 'possession', 'khas']) await dlg().getByLabel(l).selectOption('yes');
  await dlg().getByLabel('Suitability score').fill('80'); await dlg().getByLabel('Is the site suitable').selectOption('yes'); await saveDlg('Save result');
  ok('photo required', (await dlg().innerText()).includes('at least one photo')); await p.keyboard.press('Escape'); await wait(300);
  await p.locator('main label').filter({ hasText: 'Add photo' }).locator('input').setInputFiles(png); await wait(1200);
  await btn('Get GPS and enter the result').click(); await p.waitForSelector('dialog[open]');
  for (const l of ['road access', 'flood', 'boundary', 'possession', 'khas']) await dlg().getByLabel(l).selectOption('yes');
  await dlg().getByLabel('Suitability score').fill('80'); await dlg().getByLabel('Is the site suitable').selectOption('yes'); await saveDlg('Save result');
  ok('visit saved', (await main()).includes('Suitable'), await toast());
  await btn('Approve').click(); await wait(1000); ok('approved', await btn('Link to a project').count() === 1);
  await btn('Link to a project').click(); await dlg().getByLabel('New project name').fill('Badda Project'); await saveDlg();
  await p.locator('main', { hasText: 'PRJ-0003' }).waitFor({ timeout: 8000 }).catch(() => {}); // the page reloads after linking
  ok('project linked', (await main()).includes('PRJ-0003'), await main());
  await p.screenshot({ path: 'erp-application.png', fullPage: true });
  await go('projects'); await btn('Publish').first().click(); await wait(800); ok('a project without approved land is not published', /approved land application/.test(await toast()) && !/published\./i.test(await toast()), `toast: ${await toast()}`);
});
await step('reject', async () => {
  await go('applications?show=new_applications'); await p.locator('main a[href*="applications/"]').first().click(); await wait(900);
  await btn('Reject').click(); await dlg().getByRole('button', { name: 'Reject', exact: true }).click(); await wait(700);
  ok('reject needs a reason', (await dlg().innerText()).includes('Write a reason'));
  await dlg().getByLabel('Reason').fill('Owner asked to withdraw'); await dlg().getByRole('button', { name: 'Reject', exact: true }).click(); await wait(1000);
  ok('rejected', (await main()).includes('Rejected') && (await main()).includes('Owner asked to withdraw'));
});
await step('payments-admin', async () => {
  await go('payments?tab=work');
  await btn('Approve').first().click(); await wait(1000); ok('approved payment moves to cash check', (await main()).split('PAY-000005').length === 2 && (await main()).includes('Nothing is waiting'));
  await btn('Verify').first().click(); await saveDlg('Verify'); ok('receipt number needed', (await dlg().innerText()).includes('Enter the receipt number'));
  await dlg().getByLabel('Receipt number').fill('demo-0001'); await saveDlg('Verify'); ok('used receipt refused', (await dlg().innerText()).includes('already been used'));
  await dlg().getByLabel('Receipt number').fill('R-900'); await saveDlg('Verify');
  await go('payments?tab=ledger'); await btn('Refund').first().click();
  await dlg().getByLabel('Refund amount').fill('500'); await dlg().getByLabel('Reason').fill('Test refund'); await saveDlg('Record refund');
  ok('refund is a new row', (await main()).includes('Refunded') && (await main()).includes('−৳500'));
});
await step('permissions', async () => {
  await go('users'); await btn('Sample landowner: edit permissions').click();
  ok('staff boxes are hidden for an owner', await dlg().getByText('Work queues').count() === 0 && await dlg().getByLabel('Own limit').count() === 0);
  await dlg().getByLabel('Can pay online?').selectOption('no'); await dlg().getByLabel('Approval limit').selectOption('custom'); await saveDlg();
  ok('own limit needs an amount', (await dlg().innerText()).includes('valid amount'));
  await dlg().getByLabel('Own limit (৳)').fill('1000'); await saveDlg(); await logout();
  await login('landowner'); await go('payments?tab=dues'); await btn('Pay').first().click();
  const methods = await dlg().getByLabel('Method').locator('option').allInnerTexts(); ok('online is hidden', methods.join() === 'Cash', methods);
  ok('new limit is shown', (await dlg().innerText()).includes('৳1,000'));
  await saveDlg('Continue'); await go('payments?tab=ledger'); ok('above limit waits for approval', (await main()).includes('Awaiting approval'));
  await go('users'); ok('admin page is closed', (await main()).includes('do not have access'));
  await logout(); await login('admin');
});
await step('config', async () => {
  await go('config?page=form_fields'); await btn('Add new').click();
  await saveDlg(); ok('empty form explains what is missing', (await dlg().innerText()).includes('marked with a star'));
  await dlg().getByLabel('Bangla name').first().fill('জমির দিক'); await dlg().getByLabel('English name').first().fill('Facing');
  await dlg().getByLabel('Type of answer').selectOption('select'); await saveDlg();
  ok('a list needs options', (await dlg().innerText()).includes('Add at least one option'));
  for (const [i, bn, en] of [[1, 'উত্তর', 'North'], [2, 'দক্ষিণ', 'South']]) { await btn('Add option').click(); await dlg().getByLabel(`Option ${i}: Bangla name`).fill(bn); await dlg().getByLabel(`Option ${i}: English name`).fill(en); }
  ok('no codes or JSON in the form', !/JSON|key|\{|\[/.test(await dlg().innerText()));
  await saveDlg(); ok('list field added without JSON', (await main()).includes('Facing') && (await main()).includes('North, South'), await dlg().innerText().catch(() => ''));
  await p.getByRole('switch', { name: 'Facing: on' }).click(); await wait(800);
  ok('switched off from the list', await p.getByRole('switch', { name: 'Facing: on' }).getAttribute('aria-checked') === 'false');

  await go('config?page=workflow');
  await btn('Approve: edit button').click(); await dlg().getByLabel('Visit result: suitable').uncheck(); await saveDlg();
  ok('protected rule stays', (await dlg().innerText()).includes('Approval always needs')); await p.keyboard.press('Escape'); await wait(300);
  await btn('New stage').click(); await dlg().getByLabel('Bangla name').fill('আইনি যাচাই'); await dlg().getByLabel('English name').fill('Legal check'); await dlg().getByLabel('Position in the list').fill('55'); await saveDlg();
  ok('stage added, and warns it has no buttons', (await main()).includes('Legal check') && (await main()).includes('applications would get stuck'));
  const card = p.locator('main li.card').filter({ hasText: 'Legal check' }).last();
  await card.getByRole('button', { name: 'Add button' }).click();
  await dlg().getByLabel('Bangla name').fill('বাদ দিন'); await dlg().getByLabel('English name').fill('Reject here'); await dlg().getByLabel('Moves to stage').selectOption({ label: 'Rejected' }); await saveDlg();
  ok('a reject button needs a reason', (await dlg().innerText()).includes('must always need a reason'));
  await dlg().getByLabel('A reason is needed').check(); await saveDlg(); ok('button added', (await main()).includes('Reject here'));
  await p.getByRole('switch', { name: 'Site visit: on' }).click(); await wait(800); ok('a stage in use stays on', (await toast()).includes('in use'));

  await go('config?page=rates'); await btn('Cement (50 kg): edit').click();
  ok('the unit is shown but cannot be changed', (await dlg().innerText()).includes('৳/bag') && await dlg().getByLabel('Unit').count() === 0);
  await dlg().getByRole('textbox', { name: 'Rate' }).fill('520'); await dlg().getByLabel('Source (English)').fill('Local shop'); await saveDlg();
  ok('rate updated', (await main()).includes('520') && (await main()).includes('Local shop'), await dlg().innerText().catch(() => ''));
  await go('config?page=estimator_inputs'); await btn('Slab thickness: edit').click(); await dlg().getByLabel('Slab thickness').fill('0.5'); await saveDlg();
  ok('a default outside its limits is refused', (await dlg().innerText()).includes('not valid'));
  await dlg().getByLabel('Slab thickness').fill('0.15'); await saveDlg(); ok('default changed', (await main()).includes('0.15 m'));
  await btn('Plot area: edit').click(); await dlg().getByLabel('Plot area').fill('5'); await saveDlg(); await btn('Plot area: edit').click(); await dlg().getByLabel('Plot area').fill(''); await saveDlg();
  ok('a default can be cleared', (await main()).includes('Empty'));

  await go('config?page=app_settings'); await p.getByRole('switch', { name: 'Landowners must verify' }).click(); await wait(800);
  ok('rule switched on', await p.getByRole('switch', { name: 'Landowners must verify' }).getAttribute('aria-checked') === 'true');
  await p.getByLabel('Payment approved: Email').check(); await btn('Save').click(); await wait(800); await go(''); await go('config?page=app_settings');
  ok('message choice saved', await p.getByLabel('Payment approved: Email').isChecked() && await p.getByLabel('Application returned: SMS').isChecked());
  await go('config?page=legal_documents'); await btn('Terms of use: edit').click();
  ok('published text shows only the lawyer mark', await dlg().getByRole('textbox').count() === 0); await saveDlg(); ok('lawyer mark saves', await p.locator('dialog[open]').count() === 0);

  await go('audit'); await wait(1500); const t = (await main()).replace(/\s+/g, ' ');
  ok('audit shows readable changes', /Value: ?500 ?520/.test(t) && t.includes('Material rates: Cement (50 kg)') && /Default value: ?0\.125 m ?0\.15 m/.test(t), t.slice(0, 900));
  ok('audit has no database names or IDs', !/[a-z]+_[a-z]+|[0-9a-f]{8}-[0-9a-f]{4}/.test(t), (t.match(/[a-z]+_[a-z]+|[0-9a-f]{8}-[0-9a-f]{4}/) ?? [])[0]);
  await go('people'); await p.locator('main button').filter({ hasText: 'NID ✓' }).first().click(); await wait(800);
  await p.getByRole('button', { name: 'NID: show in full' }).click(); await dlg().getByLabel('Why do you need').fill('Checking with NID'); await saveDlg('View'); await wait(600);
  ok('an admin with the permission sees only the NID', /\d{10}/.test(await main()) && !(await main()).includes('8801811222333'));
  await go('audit'); await wait(1200);
  await btn('Personal data access').click(); await wait(600); ok('access log has the reason', (await main()).includes('Checking with NID'));
});
await step('estimate', async () => {
  await go(''); await p.locator('main').getByRole('link', { name: 'Building estimate', exact: true }).click(); await p.getByTestId('total').waitFor();
  const total = () => p.getByTestId('total').innerText();
  ok('dashboard button opens the estimator with the new defaults', (await p.locator('#est-slabThickness').inputValue()) === '0.15' && (await p.locator('#est-rateCement').inputValue()) === '520');
  await p.evaluate(() => document.querySelectorAll('main details').forEach((d) => { d.open = true; }));
  await p.fill('#est-rateBoredPile', ''); // the hand calculation has no piling work rate
  await p.fill('#est-slabThickness', '0.125'); await p.fill('#est-rateCement', '500'); await p.fill('#est-pileCount', '16'); await p.fill('#est-bricksPerM3', '500'); await wait(300);
  // The same total as calculateEstimate() with these values. Doors and windows are taken off the walls (assumed from the rooms),
  // and mortar is wet mortar. Pile caps, column bars and pile reinforcement are worked out bar by bar (see piling.ts).
  ok('matches the hand calculation', (await total()).includes('34,69,682'), await total());
  await btn('Save').click(); await wait(700); ok('name is needed', (await toast()).includes('Enter a name'));
  await p.fill('#est-name', 'My house'); await p.fill('#est-slabThickness', '0.9'); await btn('Save').click(); await wait(500);
  ok('wrong value is named and focused', (await toast()).includes('Must be between 0.1 and 0.2') && await p.evaluate(() => document.activeElement.id) === 'est-slabThickness');
  ok('keeps the last correct total', (await total()).includes('34,69,682'));
  await p.fill('#est-slabThickness', '০.১২৫'); await p.fill('#est-floors', '2'); await wait(300);
  ok('two floors cost more, with a foundation warning', !(await total()).includes('34,69,682') && (await main()).includes('6,000') && (await main()).includes('With more than one floor'));
  ok('no boreholes are made up without a report', await p.locator('#est-boreholes').count() === 0 && (await main()).includes('No soil report selected'));
  await p.fill('#est-pileCount', '60'); await wait(200);
  await btn('Pile count: confirm value').click(); await wait(200); ok('confirmed value leaves the list', await btn('Pile count: confirm value').count() === 0);
  await go('payments'); await go('estimates/new'); ok('unsaved work is kept', await p.locator('#est-name').inputValue() === 'My house' && await p.locator('#est-floors').inputValue() === '2');
  // Both estimates need a piling rate before their costs can be compared.
  await p.evaluate(() => document.querySelectorAll('main details').forEach((d) => { d.open = true; }));
  await p.fill('#est-rateBoredPile', '1800'); await wait(300);
  await btn('Save').click(); await wait(1200);
  ok('saved with a number', /EST-\d{4}/.test(await main()) && (await p.evaluate(() => location.hash)).match(/estimates\/[0-9a-f-]{36}/) !== null, await toast());
  ok('confirmation is saved', await btn('Pile count: confirm value').count() === 0);
  await p.evaluate(() => document.querySelectorAll('main details').forEach((d) => { d.open = true; }));
  await p.fill('#est-units', '3'); await btn('Save').click(); await wait(1000); await p.fill('#est-units', '2'); await btn('Save').click(); await wait(1000);
  ok('can be saved again and again', await btn('Save').isDisabled() && await p.locator('#est-units').inputValue() === '2', await toast());
  await btn('Use current rates').click(); await saveDlg('Use them'); ok('current rates are used', await p.locator('#est-rateCement').inputValue() === '520');
  await btn('Discard').click(); await saveDlg('Discard'); ok('changes can be discarded', await p.locator('#est-rateCement').inputValue() === '500');
  const [dl] = await Promise.all([p.waitForEvent('download'), btn('CSV').click()]);
  const csv = fs.readFileSync(await dl.path(), 'utf8'); ok('estimate CSV', csv.includes('My house') && csv.includes('Building shell'));
  await p.pdf({ path: 'erp-estimate.pdf', preferCSSPageSize: true });
  await go('estimates'); for (const n of ['My house', '2 ইউনিটের']) await p.locator('main li.card', { hasText: n }).getByRole('checkbox').check(); await wait(300);
  ok('two estimates compared', (await main()).includes('Differences are from the first one') && /[+−]৳/.test(await main()));
  await btn('My house: remove from list').click(); await saveDlg('Remove from list'); ok('removed from the list', !(await main()).includes('My house'));
});
await step('soil', async () => {
  await go('config?page=rates'); await btn('Cement (50 kg): edit').click();
  await dlg().getByLabel('Is it confirmed?').selectOption('confirmed'); await saveDlg();
  ok('a confirmed rate needs a date', (await dlg().innerText()).includes('enter the price date'));
  await dlg().getByLabel('Date of this price').fill('2026-11-30'); await saveDlg(); ok('dated rate confirmed', (await main()).includes('Price date: 30/11/2026'));

  await go('soil'); await p.locator('main li a', { hasText: 'Soil report A' }).click(); await wait(2500);
  let t = (await main()).replace(/\s+/g, ' ');
  ok('lowest borehole and 50% are shown', t.includes('BH-6') && t.includes('627.6') && t.includes('313.8') && t.includes('261.5'), t.slice(0, 600));
  await p.evaluate(() => document.querySelectorAll('main details').forEach((d) => { d.open = true; }));
  t = (await main()).replace(/\s+/g, ' ');
  // 15 checks of the paper itself, and 7 for missing borehole dates and lab results.
  ok('22 findings, with the copied UCS result', t.includes('22 found') && t.includes('BH-3, BH-6'), `${t.match(/\d+ found/)?.[0]} | ${t.match(/.{0,80}exactly the same.{0,80}/)?.[0]}`);
  await btn('Add as question').first().click(); await wait(1500); ok('a finding becomes a question', (await main()).includes('13 not answered'), (await main()).match(/.{0,60}not answered.{0,60}/s)?.[0]);
  await btn('Record answer').first().click(); await dlg().getByLabel('Answer in Bangla').fill('প্রকৌশলী উত্তর দেবেন'); await dlg().getByLabel('Answer in English').fill('The engineer will reply'); await saveDlg(); await wait(700);
  ok('answer recorded', (await main()).includes('12 not answered'));
  await btn('Accept signed report').click(); await dlg().getByLabel('What you checked').fill('Seal checked'); await saveDlg('Accept');
  ok('an unsigned report cannot be accepted', (await dlg().innerText()).includes('licence number')); await p.keyboard.press('Escape'); await wait(300);

  await go('soil'); await btn('New report').click();
  await dlg().getByLabel('Title in Bangla').fill('পরীক্ষার রিপোর্ট'); await dlg().getByLabel('Title in English').fill('Second site report'); await dlg().getByRole('combobox', { name: 'Project' }).selectOption({ index: 1 });
  for (const [l, v] of [['Used in the pile tables', '2.5'], ['Stated for clay', '2.5'], ['Stated for sand', '3']]) await dlg().getByLabel(l).fill(v);
  await saveDlg(); await wait(1200); ok('report created', (await main()).includes('Second site report') && (await main()).includes('There is no borehole data'), await toast());
  await btn('Add borehole').click();
  await dlg().getByLabel('Borehole number').fill('BH-1'); await dlg().getByLabel('Total boring depth').fill('100');
  await dlg().getByLabel('SPT values').fill('5, clay, 4, 4, 4\n10, rock, 9'); await saveDlg();
  ok('the length unit is needed', await p.locator('dialog[open]').count() === 1);
  await dlg().getByLabel('Length unit').selectOption('imperial'); await saveDlg(); ok('the wrong line is named', (await dlg().innerText()).includes('This line is not valid: 2'));
  await dlg().getByLabel('SPT values').fill('5, clay, 4, 4, 4\n10, sand, 9'); await dlg().getByLabel('Soil layers').fill('20, clay, soft'); await saveDlg(); await wait(1000);
  await p.evaluate(() => document.querySelectorAll('main details').forEach((d) => { d.open = true; }));
  t = await main(); ok('feet become metres', t.includes('30.48') && t.includes('3.048') && t.includes('6.096'));
  await btn('Add pile capacity').click();
  await dlg().getByLabel('Pile type').selectOption('bored'); await dlg().getByLabel('Length unit').selectOption('imperial'); await dlg().getByLabel('Capacity table').fill('20, 60, 70.55, 77.88, 108.23, 9.74'); await saveDlg();
  ok('a force unit must be chosen', (await dlg().innerText()).includes('"Ton" alone is not accepted'));
  await dlg().getByLabel('Force unit').selectOption('short_ton'); await saveDlg(); await wait(1500);
  t = await main(); ok('capacity is worked out in kN', t.includes('627.6') && t.includes('313.8'));
  await btn('Add lab test').click(); await dlg().getByLabel('Test type').selectOption('ucs'); await dlg().getByLabel('Page in the report').selectOption('sheet');
  await dlg().getByLabel('Length unit').selectOption('imperial'); await dlg().getByLabel('Sample depth').fill('8'); await dlg().getByLabel('Pressure and unit weight units').selectOption('us');
  await dlg().getByLabel('Strength').fill('13.10'); await saveDlg(); await wait(1200);
  ok('psi becomes kPa', (await main()).includes('90.32'), await toast());
  await btn('Add test').click(); await dlg().getByLabel('Pile type').selectOption('bored'); await dlg().getByLabel('Test date').fill('2026-11-01');
  for (const [l, v] of [['Pile diameter', '0.508'], ['Pile length', '18.3'], ['Highest test load', '1300'], ['Engineer’s name', 'Test Engineer'], ['Licence number', 'L-1']]) await dlg().getByLabel(l).fill(v);
  await dlg().getByLabel('Result').selectOption('pass'); await saveDlg(); await wait(1500);
  ok('a passed load test gives the full value', !(await main()).includes('313.8') && (await main()).includes('523'), await toast());
  await btn('Remove from list').click(); await saveDlg('Remove from list'); await wait(800);
  ok('report removed from the list', !(await main()).includes('Second site report'));

  await go('estimates/new'); await p.getByTestId('total').waitFor(); await wait(500);
  ok('no soil report yet', (await main()).includes('No soil report selected'));
  await p.locator('#est-project').selectOption({ index: 1 }); await wait(300);
  // The project's report is used by itself: there is no list to choose from.
  const noReport = async () => (await p.locator('#est-soil').innerText()).includes('Not uploaded yet');
  let projectIndex = 1;
  if (await noReport()) { projectIndex = 2; await p.locator('#est-project').selectOption({ index: 2 }); await wait(300); }
  ok('the project’s report is used by itself', !(await noReport()) && await p.locator('select#est-soil').count() === 0);
  await wait(1200);
  await p.evaluate(() => document.querySelectorAll('main details').forEach((d) => { d.open = true; }));
  await p.fill('#est-slabThickness', '0.125'); await p.fill('#est-floors', '10'); await p.fill('#est-pileCount', '16'); await wait(500);
  t = await main(); ok('16 piles are not enough for 10 floors', t.includes('16 piles are not enough') && t.includes('at least 118') && t.includes('Do not start piling'), t.match(/.{0,60}piles are not enough.{0,300}/s)?.[0] ?? t.match(/.{0,200}pile.{0,200}/is)?.[0]);
  ok('the bricks fit in the wall', t.includes('402 bricks') && !t.includes('The bricks do not fit in the wall'));
  await p.fill('#est-rateBoredPile', '1000'); await wait(300); ok('piling labour is added once', (await main()).includes('is not added again'));
  await p.fill('#est-name', 'Ten floors'); await btn('Save').click(); await wait(1500);
  ok('saved with its soil report', (await main()).includes('EST-') && !(await noReport()), await toast());
  await p.getByText('16 piles are not enough').first().waitFor({ timeout: 10000 }).catch(() => {}); // the check reloads after saving
  const [dl2] = await Promise.all([p.waitForEvent('download'), btn('CSV').click()]);
  ok('CSV has the warnings', fs.readFileSync(await dl2.path(), 'utf8').includes('16 piles are not enough'));
  await p.pdf({ path: 'erp-strict.pdf', preferCSSPageSize: true });
  await go('estimates/new'); await p.getByTestId('total').waitFor(); await p.evaluate(() => document.querySelectorAll('main details').forEach((d) => { d.open = true; }));
  await p.locator('#est-project').selectOption({ index: projectIndex }); await wait(300);
  await wait(1500); await p.fill('#est-slabThickness', '0.125'); await p.fill('#est-floors', '10'); await p.fill('#est-pileCount', '16'); await p.fill('#est-rateBoredPile', '1000'); await p.fill('#est-name', 'Copy'); await wait(400);
  await btn('Save').click(); await wait(1000); ok('an exact copy is refused, with the number of the saved one', /already saved.*EST-\d{4}/.test(await toast()), await toast());
  await btn('Discard').click(); await saveDlg('Discard');
  await go('estimates'); await wait(1500); ok('the list says preliminary', (await main()).includes('Preliminary:'));
  await go('audit'); await wait(2000); const a = (await main()).replace(/\s+/g, ' ');
  ok('soil changes are readable in the audit log', a.includes('Soil reports') && !/[a-z]+_[a-z]+|[0-9a-f]{8}-[0-9a-f]{4}/.test(a), (a.match(/[a-z]+_[a-z]+|[0-9a-f]{8}-[0-9a-f]{4}/) ?? [])[0]);
});
await step('reports', async () => {
  await go('reports');
  const [dl] = await Promise.all([p.waitForEvent('download'), btn('CSV').first().click()]);
  const csv = fs.readFileSync(await dl.path(), 'utf8'); ok('CSV has the refund', csv.charCodeAt(0) === 0xfeff && csv.includes('Refunded') && csv.includes('-500'));
  await p.pdf({ path: 'erp-reports.pdf', preferCSSPageSize: true });
  await go('notifications'); await btn('Mark all as read').click(); await wait(800); ok('notifications read', await p.getByRole('link', { name: 'Notifications: 0 new' }).count() === 1);
  await p.reload(); await p.waitForSelector('[data-app]', { state: 'attached', timeout: 30000 }); await go('projects'); ok('data survives a reload', (await main()).includes('Badda Project'), (await main()).slice(0, 600));
});
await step('second-tab', async () => {
  const q = await ctx.newPage(); q.on('pageerror', (e) => errs.push(`TAB2 ${e.message}`)); await q.goto('http://localhost:5190/');
  await q.waitForSelector('#auth-user', { timeout: 20000 }); ok('the new tab works', true);
  await p.getByText('now running in another tab').waitFor(); ok('the old tab explains what happened', true);
  await q.locator('[data-user=tenant]').click(); await q.getByText('Welcome').first().waitFor(); await q.locator('main').getByText('My projects').first().waitFor({ timeout: 30000 }).catch(() => {}); ok('one-press demo login', (await q.locator('main').innerText()).includes('My projects'));
  await q.evaluate(() => { location.hash = '#/estimates/new'; }); await q.getByTestId('total').waitFor(); ok('every customer can make an estimate', (await q.locator('main').innerText()).includes('floor building estimate'));
  await p.getByRole('button', { name: /Use it here/ }).click();
  await p.waitForSelector('[data-app]', { state: 'attached', timeout: 30000 }); await q.getByText('now running in another tab').waitFor();
  await go('projects'); ok('the old tab can take it back, with its data', (await main()).includes('Badda Project')); await q.close();
});
await step('register', async () => {
  await logout(); await btn('New account').click();
  await p.fill('#auth-name', 'নতুন মানুষ'); await p.fill('#auth-name_en', 'New Person'); await p.fill('#auth-email', 'new@example.com'); await p.fill('#auth-password', 'demo-pass-1'); await p.click('form button[type=submit]'); await wait(600);
  ok('must agree to register', (await p.locator('form').innerText()).includes('must be accepted'));
  await p.locator('form input[type=checkbox]').check(); await p.click('form button[type=submit]'); await wait(1200);
  for (const c of await p.locator('main input[type=checkbox]').all()) await c.check();
  await btn('Continue').click(); await wait(1200);
  await wait(2500); ok('new landowner sees only their own (empty) data', (await main()).includes('no applications yet') && !(await main()).includes('LA-0'));
});
console.log('console problems:', errs.length ? [...new Set(errs)].join('\n') : 'none');
console.log('failed checks:', fails);
await b.close();
