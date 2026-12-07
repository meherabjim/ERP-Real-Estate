// The estimate page: clear checks, soil facts, pile sizes, walls, bricks and costs.
// node estimate-flow.mjs <address of an empty trial site>. Fake data only.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const [base] = process.argv.slice(2);
if (!base || /:517[3-5]\b/.test(base)) throw new Error('Give a trial address. Never test on the real website, the showcase or the old estimator.');
const SHOTS = process.env.SHOTS ?? 'browser-results';
mkdirSync(SHOTS, { recursive: true });
const b = await chromium.launch({ channel: 'msedge', headless: true });
let fails = 0;
const problems = [];
const ok = (n, c, x = '') => { if (!c) fails += 1; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${c ? '' : String(x).replace(/\s+/g, ' ').slice(0, 600)}`); };
const BN = /[ঀ-৲৴-৿]/; // Bangla letters, except the taka sign
const open = async (lang, size, theme = 'light') => {
  const c = await b.newContext({ viewport: size });
  await c.addInitScript(([l, t]) => { try { localStorage.setItem('erp:lang', l); localStorage.setItem('erp:theme', t); } catch { /* no storage */ } }, [lang, theme]);
  const p = await c.newPage();
  p.setDefaultTimeout(20000);
  p.on('pageerror', (e) => problems.push(e.message));
  p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/400 \(Bad Request\)/.test(m.text())) problems.push(m.text().slice(0, 300)); });
  return p;
};
const enter = async (p, label) => {
  await p.goto(`${base}/admin`);
  await p.getByRole('button', { name: label, exact: true }).click();
  await p.waitForFunction(() => document.querySelector('[data-app]') || document.querySelector('main section input[type=checkbox]'));
  if (!await p.locator('[data-app]').count()) {
    for (const x of await p.locator('main input[type=checkbox]').all()) await x.check();
    await p.locator('main button.btn-primary').click();
  }
  await p.waitForSelector('[data-app=office]');
};
const go = async (p, r) => { await p.evaluate((x) => { location.hash = `#/${x}`; }, r); await p.waitForTimeout(1500); };
const main = (p) => p.locator('main').innerText();
const total = (p) => p.getByTestId('total').innerText();
const expectRefused = async (p, name, args, code) => {
  const r = await p.evaluate(async ([n, a]) => (await fetch('/api/rpc', { method: 'POST', headers: { 'X-ERP': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ name: n, args: a }) })).json(), [name, args]);
  ok(`${name} is refused with ${code}`, JSON.stringify(r.error ?? '').includes(code), JSON.stringify(r).slice(0, 300));
};
const rpc = async (p, name, args) => {
  const r = await p.evaluate(async ([n, a]) => (await fetch('/api/rpc', { method: 'POST', headers: { 'X-ERP': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ name: n, args: a }) })).json(), [name, args]);
  if (r.error) throw new Error(`${name}: ${JSON.stringify(r)}`);
  return r.data;
};

try {
  const p = await open('en', { width: 1500, height: 950 });
  await enter(p, 'Enter as admin');
  await go(p, 'estimates/new');
  await p.getByTestId('total').waitFor();
  ok('the title follows the number of floors', (await main(p)).includes('1-floor building estimate'));
  await p.evaluate(() => document.querySelectorAll('main details[id^=part-]').forEach((d) => { d.open = true; }));
  // These checks were written for an estimate without a piling rate, and with every warning open.
  await p.fill('#est-rateBoredPile', '');
  await p.fill('#est-floors', '10'); await p.waitForTimeout(600);
  ok('the things to check are folded until asked for', await p.getByRole('button', { name: /^Show \d+ things to check$/ }).count() === 1);
  await p.getByRole('button', { name: /^Show \d+ things to check$/ }).click(); await p.waitForTimeout(300);
  let t = await main(p);
  ok('it never says 6 floors for 10', t.includes('10-floor building estimate') && !/6[- ]floor|6 তলা/.test(t));
  ok('checks say who must act and what to do', ['What to fix before building', 'Structural engineer', 'Contractor and prices', 'You can fix this here', 'Enter the real values below', 'Total building load is missing'].every((x) => t.includes(x)), t.slice(0, 900));
  ok('without a report, no boreholes are made up', t.includes('No soil report selected') && await p.locator('#est-boreholes, #est-buildingSize').count() === 0 && !t.includes('Depth of each borehole'));
  ok('10 floors is a large building, and the source still needs checking', t.includes('counts as a large building') && t.includes('Source not verified'));
  ok('60 piles are not confirmed', await p.locator('#est-pileCount').inputValue() === '60' && t.includes('Not confirmed: from the structural design'));
  ok('the cost is incomplete without a piling rate', (await total(p)).includes('Incomplete – piling rate missing: subtotal') && !/Estimated total cost|Total cost/.test(t), await total(p));
  ok('built-up and carpet areas are separate', (await total(p)).includes('built-up area') && (await total(p)).includes('carpet area: not entered'));
  ok('bricks come from the brick size, after the doors and windows assumed from the rooms', t.includes('402 bricks per m³') && /2,00,048/.test(t)
    && t.includes('Doors and windows assumed from the rooms: 57.72 m² taken off each floor'), t.match(/Bricks[^\n]*|Doors and windows[^.]*/g)?.join(' | '));
  ok('the shared concrete is explained', t.includes('No concrete is counted twice') && t.includes('57.5 m³ of the beams') && t.includes('2.7 m³ of the columns'));
  ok('the rates are folded away for the admin', t.includes('Where the rates come from') && t.includes('Only the admin sees this') && !t.includes('No date'));
  await p.locator('main details', { hasText: 'Where the rates come from' }).locator('summary').click();
  ok('opened, every rate shows its source and date', (await main(p)).includes('No date') && (await main(p)).includes('Not verified'));
  ok('the sand rate is marked, and not changed', t.includes('Check the sand rate') && await p.locator('#est-rateSand').inputValue() === '1800');
  await p.screenshot({ path: `${SHOTS}/estimate-top.png` });

  ok('it says which wall length is used', t.includes('Using the total entered: 150 m') && t.includes('rooms (100 m) is not used'));
  await p.check('#est-autoWall'); await p.waitForTimeout(400); t = await main(p);
  ok('the rooms can be used instead', t.includes('Using the rooms: 100 m') && t.includes('total of 150 m entered above is not used'));
  await p.uncheck('#est-autoWall');
  await p.fill('#est-bricksPerM3', '500'); await p.waitForTimeout(400);
  ok('500 bricks are refused as impossible', (await main(p)).includes('The bricks do not fit in the wall'));
  await p.fill('#est-bricksPerM3', ''); await p.fill('#est-pileDia', '0.610'); await p.fill('#est-overlapPct', '50'); await p.fill('#est-carpetArea', '1200'); await p.waitForTimeout(500);
  t = await main(p);
  ok('a 0.610 m pile is accepted', await p.locator('#est-pileDia[aria-invalid=true]').count() === 0);
  ok('overlap is explained', t.includes('Each task can overlap the next by up to 50%') && t.includes('very long'));
  ok('carpet area is shown once entered', !(await total(p)).includes('not entered'));
  await p.fill('#est-rateBoredPile', '1000'); await p.waitForTimeout(400);
  ok('with a piling rate, it is still called a partial cost', (await total(p)).includes('Partial cost (materials + labour + piling)'), await total(p));
  await p.fill('#est-rateBoredPile', ''); await p.waitForTimeout(400);

  // The printed report, before anything is fixed
  const report = p.locator('.estimate-report');
  await p.emulateMedia({ media: 'print' });
  const paper = await report.innerText();
  ok('the print has its own layout, with no buttons or closed boxes', await p.locator('main button:visible, main details:visible, main input:visible').count() === 0 && !/Details|Go there/.test(paper), paper.slice(0, 300));
  ok('it says what is needed in full, and from whom', [/Needed before construction: \d+ must be solved/, "The engineer's building load is not entered yet", 'To get from the engineer', 'No soil report selected', 'Not saved', 'Checked by the structural engineer'].every((x) => (typeof x === 'string' ? paper.includes(x) : x.test(paper))), paper.match(/Needed before[\s\S]{0,700}/)?.[0]);
  const money = (label) => Number(paper.match(new RegExp(`${label}[^\\n]*?৳([\\d,]+)`))?.[1].replace(/,/g, ''));
  ok('the printed total is exactly the sum of its lines', money('Total materials') > 1e6 && money('Total materials') + money('Labour and other') === Number(paper.match(/৳([\d,]+)/)[1].replace(/,/g, '')), [money('Total materials'), money('Labour and other'), paper.match(/৳([\d,]+)/)[1]].join());
  ok('the print keeps every warning about the cost', ['Incomplete – piling rate missing', 'Not included in this cost', 'Some rates have no date', 'rough estimate', '60 piles', 'This schedule may not be realistic'].every((x) => paper.includes(x)));
  const pdf = await p.pdf({ path: `${SHOTS}/estimate.pdf`, preferCSSPageSize: true, printBackground: true });
  const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length;
  ok('the PDF is short (it used to be 9 pages), with the piling estimate', pages > 0 && pages <= 5, pages);
  ok('the PDF has the piling estimate with its bar list and cost', ['Piling estimate', 'Bars in one pile', 'Main bars', 'Spiral', 'Pile caps', 'Cost of the piling', 'Piles and pile caps'].every((x) => paper.includes(x)), (paper.match(/Piling estimate[\s\S]{0,600}/) ?? [''])[0]);
  ok('the PDF has no rates table, which is only for the admin', !paper.includes('Where the rates come from'));
  await p.emulateMedia({ media: 'screen' });
  await p.locator('main section.card', { hasText: 'What to fix before building' }).first().screenshot({ path: `${SHOTS}/estimate-checks.png` });

  // Every value that the app can accept is entered in the warning itself
  const row = (title) => p.locator('main section.card li', { hasText: title }).first();
  await row('No piling rate').locator('input').fill('abc'); await row('No piling rate').getByRole('button', { name: 'Enter', exact: true }).click();
  ok('a wrong value is refused', (await row('No piling rate').innerText()).includes('Enter a valid value') && (await total(p)).includes('Incomplete'));
  await row('No piling rate').locator('input').fill('1500');
  ok('the warning stays while typing', await row('No piling rate').count() === 1);
  await row('No piling rate').getByRole('button', { name: 'Enter', exact: true }).click(); await p.waitForTimeout(500);
  ok('then it goes, and the total is no longer incomplete', await row('No piling rate').count() === 0 && (await total(p)).includes('Partial cost'));
  await row('Total building load is missing').locator('input').fill('40000'); await row('Total building load').getByRole('button', { name: 'Enter', exact: true }).click(); await p.waitForTimeout(500);
  ok('the load from the engineer can be entered there', await row('Total building load is missing').count() === 0 && await p.locator('#est-buildingLoad').inputValue() === '40000');
  await row('Check the sand rate').getByRole('button', { name: /This rate is right/ }).click(); await p.waitForTimeout(500);
  ok('a checked sand price stops its warning', await row('Check the sand rate').count() === 0 && await p.locator('#est-rateSand').inputValue() === '1800');

  await row('Some rates have no date').getByRole('button', { name: 'Enter rates, sources and dates' }).click();
  const dlg = p.locator('dialog[open]');
  await dlg.locator('input[type=date]').first().waitFor();
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
  for (const x of await dlg.locator('input[type=checkbox]').all()) await x.check();
  await dlg.getByRole('button', { name: 'Save and use here' }).click(); await p.waitForTimeout(400);
  ok('a checked rate needs a date', (await dlg.innerText()).includes('A checked rate needs a date'));
  for (const x of await dlg.locator('input[type=date]').all()) await x.fill(day);
  for (const x of await dlg.locator('input[id$=-source]').all()) await x.fill('Test supplier quote');
  await dlg.getByRole('button', { name: 'Save and use here' }).click();
  await p.waitForFunction(() => !document.querySelector('dialog[open]')); await p.waitForTimeout(1500);
  ok('with dates and sources, the rate warnings go', await row('Some rates have no date').count() === 0 && (await main(p)).includes('Test supplier quote'));

  const before = Number((await main(p)).match(/(\d+) defaults to confirm/)[1]);
  await p.locator('#needed-info details', { hasText: 'Architect' }).locator('summary').click();
  await p.locator('#needed-info details', { hasText: 'Architect' }).getByRole('button', { name: /values together/ }).click();
  await dlg.getByRole('button', { name: 'Confirm all' }).click(); await p.waitForTimeout(400);
  ok('values can be confirmed together only after checking them', (await dlg.innerText()).includes('Fill in every box'));
  await dlg.getByRole('checkbox').check(); await dlg.getByRole('button', { name: 'Confirm all' }).click(); await p.waitForTimeout(800);
  ok('then they are all confirmed', Number((await main(p)).match(/(\d+) defaults to confirm/)[1]) < before - 5);
  ok('but the piles must still come from the design', (await main(p)).includes('60 piles are not confirmed'));

  // A made-up report. BH-2 is the lowest, its tip is in sand, and its groundwater does not match the main report.
  const sizes = [0.4572, 0.508, 0.6096].flatMap((diameter_m) => [18.288, 19.812].map((depth_m) => ({ pile_type: 'bored', diameter_m, depth_m })));
  const hole = (code, value, water) => ({
    code, total_depth_m: 30.48, groundwater_m: water, layers: [], labs: [],
    spt: [18.288, 19.812].map((depth_m) => ({ depth_m, soil: 'sand', n_field: 30, n60: null, n_corrected: null })),
    capacities: sizes.map((s) => ({ ...s, value, unit: 'short_ton', skin: null, base: null, weight: null })),
  });
  const doc = {
    project_id: null, site_name: 'Test site', title: 'পরীক্ষার মাটির রিপোর্ট', title_en: 'Test soil report', consultant: '', engineer_name: '', license_no: '',
    report_date: null, storeys: 10, groundwater_m: 3.048, fs_used: 2.5, fs_clay: 2.5, fs_sand: 3,
    boreholes: [hole('BH-1', 60, 1.2), hole('BH-2', 50, 2.1)], conclusions: [{ ...sizes[2], value: 55, unit: 'short_ton' }],
  };
  // A report is no longer chosen from a list: it is the paper of the one estimate it belongs to. So the estimate is
  // saved with it here, as the upload on the estimate page does, and then opened.
  const reportId = await rpc(p, 'save_soil_report', { p_id: null, p_revision: null, p_doc: doc });
  const defaults = Object.fromEntries((await rpc(p, 'estimate_defaults', {})).map((r) => [r.key, r.value]));
  const soilEstimate = await rpc(p, 'save_estimate', {
    p_id: null, p_revision: null, p_name: 'Soil test estimate', p_project: null, p_inputs: { ...defaults, floors: 10, rateBoredPile: null }, p_confirmed: {}, p_soil_report: reportId,
  });
  await expectRefused(p, 'save_estimate', { p_id: null, p_revision: null, p_name: 'Another', p_project: null, p_inputs: defaults, p_confirmed: {}, p_soil_report: reportId }, 'soil_other_estimate');
  await p.reload(); await p.waitForSelector('[data-app=office]'); await go(p, `estimates/${soilEstimate}`); await p.getByTestId('total').waitFor();
  await p.evaluate(() => document.querySelectorAll('main details[id^=part-]').forEach((d) => { d.open = true; }));
  await p.waitForTimeout(2500); t = await main(p);
  ok('the estimate shows its own report, and no list of reports', (await p.locator('#est-soil').innerText()).includes('SOIL-') && await p.locator('select#est-soil').count() === 0, await p.locator('#est-soil').innerText());
  ok('borehole facts come from the report', t.includes('2 boreholes in the soil report') && t.includes('30.48 m') && t.includes('Highest groundwater, used for the design: 1.2 m'), t.match(/boreholes[^\n]*/g)?.join(' | '));
  ok('different groundwater levels are a warning', t.includes('The main report says 3.05 m') || t.includes('The main report says 3.048 m'), t.match(/main report[^\n]*/)?.[0]);
  // 50 short tons x 8.896443 = 444.82 kN. x 2.5 / 3, then 50%, is 185.3 kN.
  ok('pile sizes use the lowest borehole, a safety factor of 3 and 50%', t.includes('BH-2') && t.includes('185.3 kN') && t.includes('FS 3') && t.includes('50%') && t.includes('This is not a pile design'), t.match(/18″[\s\S]{0,300}/)?.[0]);
  ok('too few piles is always fully explained', t.includes('60 piles are not enough') && t.includes('Do not start piling'));
  ok('a conclusion above the lowest value is a stop', t.includes('The conclusion is above the lowest value'));
  ok('each pile size has its cost, and the cheapest one is named', t.includes('Piling cost') && /Lowest cost: \d+ bored piles of .+, about ৳[\d,]+/.test(t) && t.includes('Best'), (t.match(/Lowest cost.{0,160}/) ?? [''])[0]);
  await p.getByRole('button', { name: 'Choose 24″ × 65′', exact: true }).click(); await p.waitForTimeout(1500);
  ok('choosing a size fills in the pile boxes', await p.locator('#est-pileDia').inputValue() === '0.61' && await p.locator('#est-pileLength').inputValue() === '19.8' && (await main(p)).includes('Chosen'));
  {
    const card = p.locator('section.card', { hasText: 'Preliminary design estimate' });
    const text = await card.innerText();
    ok('the preliminary design shows columns, load and piles', /Columns\s+\d+ × \d+ rows/.test(text) && text.includes('Total building load') && /Total piles\s+\d+/.test(text) && text.includes('not a structural design'), text.slice(0, 400));
    const columns = text.match(/(\d+) a floor, about 5 m apart/)?.[1];
    await card.getByRole('button', { name: 'Use in the estimate' }).click(); await p.waitForTimeout(600);
    ok('it can be used in the estimate', await p.locator('#est-columnCount').inputValue() === columns, `${await p.locator('#est-columnCount').inputValue()} vs ${columns}`);
  }
  {
    const card = p.locator('section.card', { hasText: 'Piling estimate' });
    const text = await card.innerText();
    ok('the piling estimate lists the bars, rings, caps and columns', ['Bars in one pile', 'Main bars', 'mm apart in the top 3 m', 'Stiffener rings', 'Clear cover to the bars: 75 mm', 'Corner columns', 'Inner columns', 'Bars in one column for one floor', 'Boring and piling work'].every((x) => text.includes(x)), text.slice(0, 900));
    const share = (await main(p)).match(/Of this, \d+ piles \(materials, labour and piling\)\s*৳([\d,]+)/)?.[1];
    const own = text.match(/Piles in all\s*৳([\d,]+)/)?.[1];
    ok('its pile cost is the same as in the whole estimate', Boolean(share) && share === own, `${share} vs ${own}`);
  }
  t = await main(p);
  const bn = t.split('\n').filter((l) => BN.test(l) && !l.startsWith('SOIL-')); // a report's name is shown as its owner typed it
  ok('it is all in English', bn.length === 0, bn.join(' | '));
  await p.screenshot({ path: `${SHOTS}/estimate-full.png`, fullPage: true });

  // The door and window area is automatic until someone types their own
  ok('the door and window box shows its automatic value', await p.locator('#est-openingArea').getAttribute('placeholder') === 'Auto: 57.72' && await p.locator('#est-openingArea').inputValue() === '');
  // The two percentages: one estimate's own, and the defaults for new ones
  await p.getByRole('button', { name: 'Change', exact: true }).click();
  const pd = p.locator('dialog[open]');
  await pd.getByLabel('Waste on materials (%)').fill('8'); await pd.getByLabel('Labour and other costs (%)').fill('20');
  await pd.getByRole('button', { name: 'Save', exact: true }).click(); await p.waitForTimeout(600);
  ok('one estimate can change its waste and labour', (await main(p)).includes('Waste on materials 8% · Labour and other 20%') && (await main(p)).includes('Labour and other (20%)'));
  await p.emulateMedia({ media: 'print' });
  const paper2 = await p.locator('.estimate-report').innerText();
  ok('the print shows where the money goes', paper2.includes('Where the money goes') && paper2.includes('Labour and other (20%)') && paper2.includes('Includes 8% waste on materials'), paper2.slice(0, 200));
  await p.emulateMedia({ media: 'screen' });
  await go(p, 'estimates'); await p.getByRole('button', { name: 'Percentage settings', exact: true }).click();
  await pd.getByLabel('Waste on materials (%)').fill('25');
  await pd.getByRole('button', { name: 'Save', exact: true }).click(); await p.waitForTimeout(600);
  ok('the defaults refuse a waste above 20%', (await pd.innerText()).includes('valid'), await pd.innerText());
  await pd.getByLabel('Waste on materials (%)').fill('6'); await pd.getByLabel('Labour and other costs (%)').fill('17');
  await pd.getByRole('button', { name: 'Save', exact: true }).click(); await p.waitForTimeout(800);
  const saved = Object.fromEntries((await rpc(p, 'estimate_defaults', {})).map((d) => [d.key, Number(d.value)]));
  ok('new estimates start with the new defaults', saved.waste === 6 && saved.labourPct === 17, JSON.stringify({ waste: saved.waste, labour: saved.labourPct }));

  // Which cost: one floor, one flat, or floors added on a built building
  await go(p, 'estimates/new'); await p.getByTestId('total').waitFor();
  const wholeTotal = await p.getByTestId('total').innerText();
  await p.getByRole('button', { name: 'One floor', exact: true }).click();
  let part = await p.getByTestId('part-cost').innerText();
  ok('one floor shows its own cost and materials', part.includes('Cost of one floor') && part.includes('Steel') && part.includes('Without the piles'), part.slice(0, 200));
  await p.getByRole('button', { name: 'One flat', exact: true }).click();
  part = await p.getByTestId('part-cost').innerText();
  ok('one flat shows its share', part.includes('Cost of one flat') && part.includes('shared equally'), part.slice(0, 200));
  await p.getByRole('button', { name: 'Add floors', exact: true }).click();
  await p.getByLabel('Floors already built').selectOption('1'); await p.getByLabel('New floors to build').selectOption('1');
  part = await p.getByTestId('part-cost').innerText();
  ok('adding a floor on a 1-floor building prices one new floor', part.includes('Cost of 1 new floor') && part.includes('structural engineer must check') && part.includes('not in this cost'), part.slice(0, 300));
  const oneFloor = part.match(/৳[\d,]+/)?.[0];
  await p.getByRole('button', { name: 'One floor', exact: true }).click();
  ok('one new floor costs the same as one floor', (await p.getByTestId('part-cost').innerText()).includes(oneFloor ?? 'x'), oneFloor);
  await p.emulateMedia({ media: 'print' });
  const partPaper = await p.locator('.estimate-report').innerText();
  ok('the print starts with the cost of one floor', partPaper.indexOf('Cost of one floor') >= 0 && partPaper.indexOf('Cost of one floor') < partPaper.indexOf('Materials and cost')
    && partPaper.includes(oneFloor ?? 'x') && partPaper.includes('The sections below are for the whole building'), partPaper.slice(0, 300));
  await p.pdf({ path: `${SHOTS}/estimate-one-floor.pdf`, preferCSSPageSize: true, printBackground: true });
  await p.emulateMedia({ media: 'screen' });
  await p.getByRole('button', { name: 'One flat', exact: true }).click();
  await p.emulateMedia({ media: 'print' });
  ok('the print can be for one flat', (await p.locator('.estimate-report').innerText()).includes('Cost of one flat'));
  await p.emulateMedia({ media: 'screen' });
  // Rooms must fit: 800 sq ft cannot hold 3 bedrooms with 3 washrooms, a kitchen and 2 balconies
  await p.fill('#est-carpetArea', ''); await p.fill('#est-unitArea', '800'); await p.waitForTimeout(500);
  ok('too many rooms for the flat are refused', (await main(p)).includes('These rooms do not fit in this flat') && (await main(p)).includes('at most 2 bedrooms'), (await main(p)).match(/These rooms[^\n]*/)?.[0]);
  await p.fill('#est-bedrooms', '2'); await p.waitForTimeout(500);
  ok('fewer rooms are accepted', !(await main(p)).includes('These rooms do not fit'));
  await p.fill('#est-unitArea', '1500'); await p.fill('#est-bedrooms', '3'); await p.waitForTimeout(400);
  await p.getByRole('button', { name: 'Whole building', exact: true }).click();
  ok('the whole building has no part card', (await p.getByTestId('part-cost').count()) === 0 && (await p.getByTestId('total').innerText()) !== wholeTotal);

  const q = await open('bn', { width: 390, height: 844 }, 'dark');
  await enter(q, 'অ্যাডমিন হিসেবে ঢুকুন');
  await go(q, 'estimates/new'); await q.getByTestId('total').waitFor();
  await q.getByRole('button', { name: 'তলা বাড়ানো', exact: true }).click();
  await q.getByTestId('part-cost').screenshot({ path: `${SHOTS}/estimate-part.png` });
  ok('Bangla: adding floors works', (await q.getByTestId('part-cost').innerText()).includes('নতুন 1 তলার খরচ'));
  await go(q, `estimates/${soilEstimate}`); await q.getByTestId('total').waitFor(); await q.waitForTimeout(2500);
  await q.locator('main section.card', { hasText: 'ভবন তৈরির আগে যা ঠিক করতে হবে' }).first().screenshot({ path: `${SHOTS}/estimate-phone-checks.png` });
  await q.evaluate(() => document.querySelectorAll('main details').forEach((d) => { d.open = true; })); await q.waitForTimeout(500);
  t = await main(q);
  const latin = t.split('\n').filter((l) => !l.startsWith('SOIL-') && !/^EST-\d+$/.test(l.trim()) && !l.includes('Test supplier quote') && !l.includes('Soil test estimate') && /[A-Za-z]{3,}/.test(l.replace(/BNBC|CSV|SPT|UCS|RAJUK|SOIL-\d+|English/g, '')));
  ok('Bangla has no English words', latin.length === 0, latin.slice(0, 8).join(' | '));
  ok('no missing values', !/NaN|undefined|Infinity/.test(t));
  ok('the phone page does not scroll sideways', await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await q.evaluate(() => window.scrollTo(0, 0));
  await q.screenshot({ path: `${SHOTS}/estimate-phone.png`, fullPage: true });
} catch (e) {
  ok('the test finished', false, e.stack);
  let n = 0;
  for (const c of b.contexts()) for (const x of c.pages()) await x.screenshot({ path: `${SHOTS}/failed-${n++}.png` }).catch(() => {});
}
ok('no console problems', problems.length === 0, [...new Set(problems)].join(' | '));
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
await b.close();
process.exitCode = fails ? 1 : 0;
