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
/** A new estimate asks for the land area first; the checks use 20 katha, where the flats always fit. */
const land = async (p) => { const f = p.locator('#est-plotKatha'); await f.waitFor({ timeout: 10000 }).catch(() => {}); if (await f.count() && await f.isEditable().catch(() => false) && !(await f.inputValue())) { await f.fill('20'); await p.waitForTimeout(400); } };
const go = async (p, r) => { await p.evaluate((x) => { location.hash = `#/${x}`; }, r); await p.waitForTimeout(1500); if (r === 'estimates/new') await land(p); };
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
  await p.screenshot({ path: `${SHOTS}/estimate-start.png` }); // how a client first sees it
  await p.evaluate(() => document.querySelectorAll('main details[id^=part-]').forEach((d) => { d.open = true; }));
  // These checks were written for an estimate without a piling rate.
  await p.fill('#est-rateBoredPile', '');
  // Without a soil report there are no piles: only the columns are worked out.
  const frame = async () => (await p.locator('section.card', { hasText: 'Foundation and frame' }).innerText()).match(/Columns\s+([^\n]+)/)?.[1] ?? '';
  const oneFrame = await frame(); const oneTotal = await total(p);
  await p.fill('#est-floors', '10'); await p.waitForTimeout(800);
  let t = await main(p);
  // The rule "6 floors or more" (lift, fire system) is not the building's own size.
  ok('it never says 6 floors for 10', t.includes('10-floor building estimate') && !/6[- ]floor|6 তলা/.test(t.replace(/6 floors or more|counted from 6/g, '')), (t.match(/.{0,60}6[- ]floor.{0,60}/) ?? [''])[0]);
  ok('10 floors work out their own columns and cost, with nothing to press', (await frame()) !== oneFrame && (await total(p)) !== oneTotal && await p.getByRole('button', { name: 'Use in the estimate' }).count() === 0, `${oneFrame} -> ${await frame()}`);
  ok('the foundation is not asked for, and there are no warning lists', await p.locator('#est-pileCount, #est-columnCount, #est-capConcrete').count() === 0
    && !['What to fix before building', 'To get from the engineer', 'Information needed', 'things to check'].some((x) => t.includes(x)), t.slice(0, 900));
  {
    const order = await p.evaluate(() => ['est-soil', 'est-floors'].map((id) => (document.getElementById(id)?.getBoundingClientRect().top ?? -1e9) + scrollY)
      .concat([...document.querySelectorAll('main section.card')].filter((c) => c.textContent?.includes('Foundation and frame')).map((c) => c.getBoundingClientRect().top + scrollY)));
    ok('the values come right after the soil report, before the worked-out foundation', order[0] > 0 && order[0] < order[1] && order[1] < order[2], order.join());
    const guide = await p.locator('section.card', { hasText: 'Guide for the site' }).innerText();
    ok('the guide for the site says how thick the bars are and how far apart the rings go', ['Columns', 'Beams', 'Slab', 'mm apart'].every((x) => guide.includes(x)), guide.slice(0, 600));
    ok('without a report, the guide has no piles or pile caps and says why', guide.includes('There is no soil report, so the piles and pile caps are not in this estimate') && !guide.includes('Spiral:') && !guide.includes('caps of'), guide.slice(0, 600));
  }
  ok('without a report, no boreholes are made up', t.includes('No soil report selected') && await p.locator('#est-boreholes, #est-buildingSize').count() === 0 && !t.includes('Depth of each borehole'));
  ok('until there is a report, the piles are not worked out', (await p.locator('section.card', { hasText: 'Foundation and frame' }).innerText()).includes('Worked out once there is a soil report'));
  ok('the cost says it has no piling', (await total(p)).includes('Estimated building cost, without piles') && !/Estimated total cost|Total cost/.test(t), await total(p));
  ok('built-up and carpet areas are separate', (await total(p)).includes('built-up area') && (await total(p)).includes('carpet area: not entered'));
  const values = await p.locator('section[aria-label="Enter values"]').innerText();
  ok('today’s market rates are in the values column, just above other work', values.indexOf('Today’s market rates') > 0 && values.indexOf('Today’s market rates') < values.indexOf('Other work and finishes') && !(await p.locator('section[aria-label="Results"]').innerText()).includes('market rates'));
  if (!await p.locator('#part-market-rates').evaluate((d) => d.open)) await p.locator('#part-market-rates summary').click();
  await p.locator('#part-market-rates').getByRole('button', { name: 'Change rates' }).waitFor({ timeout: 5000 }).catch(() => {});
  const market = await p.locator('#part-market-rates').innerText();
  await p.locator('#part-market-rates').screenshot({ path: `${SHOTS}/market-rates.png` });
  ok('opened, every rate has a date and the admin can change them', /\d{4}|\d{1,2} \w{3}/.test(market) && !/No date|Not verified/.test(market) && market.includes('Change rates'), market.slice(0, 400));
  await p.screenshot({ path: `${SHOTS}/estimate-top.png` });

  // 2 flats of 1500 sq ft with 3 bedrooms are the building the starting lengths are for.
  ok('the wall and beam lengths are worked out from the size, not asked for', t.includes('Worked out from the size and the rooms: 150 m of wall on each floor')
    && (await p.locator('section.card', { hasText: 'Foundation and frame' }).innerText()).includes('200 m a floor')
    && await p.locator('#est-wallLength, #est-beamLength, #est-autoWall').count() === 0);
  ok('without a report, the pile size is worked out and not asked for', await p.locator('#est-pileDia, #est-pileLength').count() === 0);
  await p.fill('#est-overlapPct', '50'); await p.fill('#est-carpetArea', '1200'); await p.waitForTimeout(500);
  t = await main(p);
  // A building of this size is not flagged as taking too long: the time is counted from start to finish, floor by floor.
  ok('overlap is explained', t.includes('Each task can overlap the next by up to 50%') && !t.includes('working days from start to finish is very long'));
  {
    const check = p.getByTestId('self-check').first();
    const text = await check.innerText().catch(() => '');
    ok('the estimate checks itself against the usual ranges', ['Steel per sq ft', 'Cement per sq ft', 'Bricks per sq ft', 'Usually'].every((x) => text.includes(x)), text.slice(0, 400));
    ok('the schedule goes floor by floor', t.includes('Work goes floor by floor') || t.includes('Tasks are done one after another'));
  }
  ok('carpet area is shown once entered', !(await total(p)).includes('not entered'));
  await p.fill('#est-rateBoredPile', '1000'); await p.waitForTimeout(400);
  ok('a piling rate adds no piles without a report', (await total(p)).includes('Estimated building cost, without piles'), await total(p));
  await p.fill('#est-rateBoredPile', ''); await p.waitForTimeout(400);

  // The printed report
  const report = p.locator('.estimate-report');
  await p.emulateMedia({ media: 'print' });
  const paper = await report.innerText();
  ok('the print has its own layout, with no buttons or closed boxes', await p.locator('main button:visible, main details:visible, main input:visible').count() === 0 && !/Details|Go there/.test(paper), paper.slice(0, 300));
  ok('the print has no lists of things to sort out', !/Needed before construction|To get from the engineer/.test(paper) && !paper.includes('Not saved'), paper.slice(0, 600));
  const money = (label) => Number(paper.match(new RegExp(`${label}[^\\n]*?৳([\\d,]+)`))?.[1].replace(/,/g, ''));
  ok('the printed total is exactly the sum of its lines', money('Total materials') > 1e6 && money('Total materials') + money('Labour and other') + money('Other work and finishes') === Number(paper.match(/৳([\d,]+)/)[1].replace(/,/g, '')), [money('Total materials'), money('Labour and other'), money('Other work and finishes'), paper.match(/৳([\d,]+)/)[1]].join());
  ok('the print keeps what the cost leaves out', ['without piles', 'Not included in this cost', 'Piles and pile caps (added once there is a soil report)'].every((x) => paper.includes(x)));
  const pdf = await p.pdf({ path: `${SHOTS}/estimate.pdf`, preferCSSPageSize: true, printBackground: true });
  const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length;
  ok('the PDF is short, with the guide for the site', pages > 0 && pages <= 7, pages);
  ok('without a report, the PDF has no piling estimate', !['Piling estimate', 'Bars in one pile', 'Cost of the piling', 'Of this,'].some((x) => paper.includes(x)), (paper.match(/Piling estimate[\s\S]{0,300}/) ?? [''])[0]);
  ok('the PDF has no rates table, which is only for the admin', !paper.includes('market rates'));
  ok('the PDF has the guide for the site, with bars and ring spacing for every part', ['Guide for the site', 'Main bars:', 'Stirrups:', 'Ties:', 'Bottom:', 'Concrete 1 :'].every((x) => paper.includes(x)), (paper.match(/Guide for the site[\s\S]{0,900}/) ?? [''])[0]);
  await p.emulateMedia({ media: 'screen' });
  const dlg = p.locator('dialog[open]');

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
    p_id: null, p_revision: null, p_name: 'Soil test estimate', p_project: null, p_inputs: { ...defaults, floors: 10, rateBoredPile: null, plotKatha: 20 }, p_confirmed: {}, p_soil_report: reportId,
  });
  await expectRefused(p, 'save_estimate', { p_id: null, p_revision: null, p_name: 'Another', p_project: null, p_inputs: defaults, p_confirmed: {}, p_soil_report: reportId }, 'soil_other_estimate');
  await p.reload(); await p.waitForSelector('[data-app=office]'); await go(p, `estimates/${soilEstimate}`); await p.getByTestId('total').waitFor();
  await p.evaluate(() => document.querySelectorAll('main details[id^=part-]').forEach((d) => { d.open = true; }));
  await p.waitForTimeout(2500); t = await main(p);
  ok('the estimate shows its own report, and no list of reports', (await p.locator('#est-soil').innerText()).includes('SOIL-') && await p.locator('select#est-soil').count() === 0, await p.locator('#est-soil').innerText());
  {
    const text = (await p.locator('section.card', { hasText: 'Foundation and frame' }).innerText()).replace(/\s+/g, ' ');
    ok('the piles come from the report, the cheapest size it covers', text.includes('from the soil report') && /Piles \d+, \d+ mm × [\d.]+ m/.test(text) && text.includes('Total building load'), text);
    ok('the pile size is not asked for once the report gives it', await p.locator('#est-pileDia, #est-pileLength, #est-pileCount').count() === 0);
    const guide = (await p.locator('section.card', { hasText: 'Guide for the site' }).innerText()).replace(/\s+/g, ' ');
    ok('the guide reads the soil report: the weakest borehole, its soil and the pile it needs', guide.includes('The report has') && guide.includes('is used') && guide.includes('By the report'), guide.slice(0, 700));
  }
  {
    const card = p.locator('section.card', { hasText: /Piling estimate/ });
    const text = await card.innerText();
    ok('the piling estimate lists the bars, rings, caps and columns', ['Bars in one pile', 'Main bars', 'mm apart in the top 3 m', 'Stiffener rings', 'Clear cover to the bars: 75 mm', ...(text.includes('Pile raft') ? ['Under the whole building (raft)', 'one pile raft under the whole building'] : ['Corner columns', 'Inner columns']), 'Bars in one column for one floor', 'Boring and piling work'].every((x) => text.includes(x)), text.slice(0, 900));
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
  ok('one estimate can change its waste and labour', (await main(p)).includes('Waste on materials 8% (steel 3%) · Labour and other 20%') && (await main(p)).includes('Labour and other (20%)'));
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

  // New estimates start with the extra work left out. Switches changed stay changed after a reload, until changed again.
  await go(p, 'estimates/new'); await p.getByTestId('total').waitFor();
  const SWITCHES = ['#est-withElectrical', '#est-withWater', '#est-withFinishes', '#est-withBoundary'];
  const states = async () => Promise.all(SWITCHES.map((s) => p.locator(s).isChecked()));
  ok('a new estimate starts with the extra work switched off', (await states()).every((x) => !x), JSON.stringify(await states()));
  {
    const floors = Number(await p.locator('#est-floors').inputValue());
    const t0 = await main(p);
    ok('a new estimate has no lift until one is chosen, whatever the floors', await p.locator('#est-withLift').inputValue() === 'no' && !t0.includes('must have a lift'), floors);
    const flats = await p.getByTestId('flats').innerText();
    ok('the total says how many flats there are and what one costs', /\d+ flats in all\. Each flat of [\d,]+ sq ft costs about ৳[\d,]+/.test(flats), flats);
  }
  for (const s of SWITCHES) await p.locator(s).check();
  await p.locator('#est-withLift').selectOption('yes'); await p.waitForTimeout(600);
  p.once('dialog', (d) => d.accept());
  await p.reload(); await p.waitForSelector('[data-app=office]'); await p.getByTestId('total').waitFor(); await p.waitForTimeout(800);
  ok('switches turned on stay on after a reload', (await states()).every(Boolean) && await p.locator('#est-withLift').inputValue() === 'yes', JSON.stringify(await states()));
  await p.locator('#est-withElectrical').uncheck(); await p.waitForTimeout(600);
  p.once('dialog', (d) => d.accept());
  await p.reload(); await p.waitForSelector('[data-app=office]'); await p.getByTestId('total').waitFor(); await p.waitForTimeout(800);
  ok('a switch turned off again stays off after a second reload', !(await p.locator('#est-withElectrical').isChecked()) && await p.locator('#est-withWater').isChecked() && (await main(p)).includes('electrical work'));
  await p.getByRole('button', { name: 'Discard', exact: true }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Discard', exact: true }).click(); await p.waitForTimeout(600);
  ok('discarding brings back the starting switches', !(await p.locator('#est-withWater').isChecked()));

  // The land comes first: without it there is no estimate, and flats that do not fit on it are refused.
  await go(p, 'estimates/new'); await p.locator('#est-plotKatha').fill(''); await p.waitForTimeout(800);
  ok('the land area is the first value', await p.evaluate(() => document.querySelector('main section[aria-label="Enter values"] input')?.id) === 'est-plotKatha');
  ok('without the land there is no estimate, only what to do', await p.getByTestId('total').count() === 0 && (await main(p)).includes('First enter the land area'));
  await p.locator('#est-plotKatha').fill('5'); await p.locator('#est-units').fill('4'); await p.locator('#est-unitArea').fill('1500'); await p.waitForTimeout(800);
  t = await main(p);
  ok('flats that do not fit on the land are refused, saying what fits', await p.getByTestId('total').count() === 0 && t.includes('This is not possible on this land') && t.includes('At most 2 flats of 1500 sq ft'), t.slice(0, 1500));
  ok('without a soil report, it says a report gives a proper piling estimate, with a switch', t.includes('With a report, a proper piling estimate can be given') && await p.getByRole('switch', { name: 'Show a rough piling cost without a soil test' }).count() === 1);
  await p.locator('#est-units').fill('2'); await p.waitForTimeout(800);
  ok('flats that fit give the estimate again', await p.getByTestId('total').count() === 1);
  await p.getByRole('switch', { name: 'Show a rough piling cost without a soil test' }).click(); await p.waitForTimeout(1500);
  t = await main(p);
  ok('the switch at the top is the same as the one under Piling, and gives the piles for this building', await p.locator('#est-pileWithoutTest').isChecked() && /For this 1-floor building's weight, on assumed soil values: \d+ piles, \d+ mm × [\d.]+ m/.test(t), t.slice(0, 1500));
  // The land in sq ft: the same land, and the print says how much of it the building covers.
  await p.locator('#est-landUnit').selectOption('sqft'); await p.locator('#est-plotKatha').fill('3600'); await p.waitForTimeout(800);
  t = await main(p);
  ok('the land can be given in sq ft, and the page says how much of it a floor covers', await p.getByTestId('total').count() === 1 && t.includes('On 3,600 sq ft (5 katha) of land, a building of 3,000 sq ft a floor, 83.3% of the land') && t.includes('RAJUK usually allows about 62.5%'), t.slice(0, 2000));
  await p.emulateMedia({ media: 'print' });
  const printed = await p.locator('.estimate-report').innerText();
  ok('the print shows the land', printed.includes('3,600 sq ft (5 katha)'));
  ok('the print shows the flats and what one costs', /Flats in all\s*2\b/.test(printed) && /Each flat \(1,500 sq ft\)\s*৳[\d,]+/.test(printed), (printed.match(/Flats in all[\s\S]{0,80}/) ?? [''])[0]);
  await p.emulateMedia({ media: 'screen' });
  // The app works out the flats that fit on the land by itself, and one press uses the suggestion.
  const auto = p.locator('#auto-plan');
  t = await auto.innerText();
  ok('the land gives a suggested plan, within the usual coverage, and the choices made automatically', t.includes('Suggested from the land') && t.includes('about 2,250 sq ft a floor') && t.includes('Choices made automatically') && t.includes('Lift: not counted'), t);
  await auto.screenshot({ path: `${SHOTS}/auto-plan.png` });
  const suggested = auto.locator('li', { hasText: 'Suggested' });
  const [, flats, size] = (await suggested.innerText()).match(/(\d+) flats? a floor × ([\d,]+) sq ft/) ?? [];
  await suggested.getByRole('button').click(); await p.waitForTimeout(800);
  t = await main(p);
  ok('one press uses the suggestion, and it fits the land', await p.locator('#est-units').inputValue() === flats && await p.locator('#est-unitArea').inputValue() === size.replace(/,/g, '')
    && await p.getByTestId('total').count() === 1 && !t.includes('RAJUK usually allows') && (await auto.innerText()).includes('In use'), [flats, size]);
  ok('the suggestion says how many floors the land usually allows', (await auto.innerText()).includes('about 5 floors of this size'), await auto.innerText());
  await p.locator('#est-floors').fill('10'); await p.waitForTimeout(800);
  t = await main(p);
  ok('too many floors for the land are pointed out', t.includes('All the floors together are 6.22 times the land') && t.includes('RAJUK usually allows about 3.5 times'), t.slice(0, 2500));
  await p.locator('#est-floors').fill('1'); await p.waitForTimeout(800);
  await p.locator('#est-units').fill('2'); await p.locator('#est-unitArea').fill('1500'); await p.waitForTimeout(800);
  // With one floor, the ground floor is the only floor: its own number of flats is not asked for.
  ok('one floor does not ask for the ground floor flats', await p.locator('#est-groundUnits').count() === 0);
  await p.locator('#est-floors').fill('3'); await p.waitForTimeout(800);
  ok('more floors ask for the ground floor flats', await p.locator('#est-groundUnits').count() === 1);
  await p.locator('#est-groundUnits').fill('6'); await p.waitForTimeout(800);
  t = await main(p);
  ok('ground floor flats too small for the rooms are refused', t.includes('Each ground-floor flat is about 500 sq ft') && t.includes('not possible in 500 sq ft'), t.slice(0, 2000));
  await p.getByRole('button', { name: 'Discard', exact: true }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Discard', exact: true }).click(); await p.waitForTimeout(600);

  // Without a soil report there are no piles, unless asked for: then a rough estimate on an assumed friction.
  await go(p, 'estimates/new'); await p.getByTestId('total').waitFor();
  await p.evaluate(() => document.querySelectorAll('main details[id^=part-]').forEach((d) => { d.open = true; }));
  await p.locator('#est-floors').fill('1'); await p.waitForTimeout(800);
  ok('no piling estimate without a soil report', await p.locator('section.card', { hasText: /Piling estimate/ }).count() === 0);
  await p.locator('#est-pileWithoutTest').check(); await p.waitForTimeout(1500);
  {
    const text = (await p.locator('section.card', { hasText: 'Foundation and frame' }).innerText()).replace(/\s+/g, ' ');
    ok('piles without a soil test, when ticked, even for 1 floor', /Piles \d+, \d+ mm/.test(text) && text.includes('no soil test') && await p.locator('section.card', { hasText: /Piling estimate/ }).count() === 1, text);
    ok('the assumed friction is shown under its switch', await p.locator('#est-pileFriction').count() === 1);
  }
  // The ground floor's use: parking asks for no number of flats and is shown with the foundation.
  ok('with one floor the ground floor flats are not asked for', await p.locator('#est-groundUnits').count() === 0);
  await p.locator('#est-floors').fill('2'); await p.waitForTimeout(1000);
  ok('flats on the ground floor ask how many', await p.locator('#est-groundUnits').count() === 1);
  await p.locator('#est-groundUse').selectOption('parking'); await p.waitForTimeout(1000);
  {
    const text = (await p.locator('section.card', { hasText: 'Foundation and frame' }).innerText()).replace(/\s+/g, ' ');
    ok('parking on the ground floor is shown, and no number of flats is asked', text.includes('Car parking') && await p.locator('#est-groundUnits').count() === 0, text);
  }
  ok('every work priced on its own has a switch', await p.locator('#est-withEarthwork, #est-withShuttering, #est-withRoof, #est-withCarting, #est-withFees').count() === 5);
  await p.getByRole('button', { name: 'Discard', exact: true }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Discard', exact: true }).click(); await p.waitForTimeout(600);

  // A price the admin types and saves becomes the market price: the next new estimate starts with it.
  await go(p, 'estimates/new'); await p.getByTestId('total').waitFor();
  await p.evaluate(() => document.querySelectorAll('main details[id^=part-]').forEach((d) => { d.open = true; }));
  await p.locator('#est-rateLift').fill('3900000'); await p.fill('#est-name', 'Market price estimate'); await p.waitForTimeout(600);
  await p.getByRole('button', { name: 'Save', exact: true }).click(); await p.waitForTimeout(2000);
  ok('saving a new price keeps it as the market price', (await p.locator('body').innerText()).includes("kept as today's market price"));
  await go(p, 'estimates/new'); await p.getByTestId('total').waitFor();
  await p.evaluate(() => document.querySelectorAll('main details[id^=part-]').forEach((d) => { d.open = true; }));
  ok('the next estimate starts with the new price', (await p.locator('#est-rateLift').inputValue()).replace(/\D/g, '') === '3900000', await p.locator('#est-rateLift').inputValue());

  // Which cost: one floor, one flat, or floors added on a built building
  await go(p, 'estimates/new'); await p.getByTestId('total').waitFor();
  const wholeTotal = await p.getByTestId('total').innerText();
  await p.getByRole('button', { name: 'One floor', exact: true }).click();
  let part = await p.getByTestId('part-cost').innerText();
  ok('one floor shows its own cost and materials', part.includes('Cost of one floor') && part.includes('Steel') && (part.includes('shared equally between its') || part.includes('costs the same as the whole building')), part.slice(0, 200));
  await p.getByRole('button', { name: 'One flat', exact: true }).click();
  part = await p.getByTestId('part-cost').innerText();
  ok('one flat shows its share', part.includes('Cost of one flat') && part.includes('shared equally'), part.slice(0, 200));
  await p.getByRole('button', { name: 'Add floors', exact: true }).click();
  await p.getByLabel('Floors already built').selectOption('1'); await p.getByLabel('New floors to build').selectOption('1');
  part = await p.getByTestId('part-cost').innerText();
  ok('adding a floor on a 1-floor building prices one new floor', part.includes('Cost of 1 new floor') && part.includes('structural engineer must check') && part.includes('not in this cost'), part.slice(0, 300));
  const oneFloor = part.match(/৳[\d,]+/)?.[0];
  // Lowering the number of floors below the floors already built keeps one new floor, and 1 floor asks for at least 2.
  const floorsBefore = await p.inputValue('#est-floors');
  await p.getByLabel('Floors already built').selectOption('3'); await p.getByLabel('New floors to build').selectOption('2');
  await p.fill('#est-floors', '2'); await p.waitForTimeout(600);
  part = await p.getByTestId('part-cost').innerText();
  ok('fewer floors than built still prices one new floor', part.includes('Cost of 1 new floor on 1 built floor') && await p.getByLabel('New floors to build').inputValue() === '1', part.slice(0, 200));
  await p.fill('#est-floors', '1'); await p.waitForTimeout(600);
  part = await p.getByTestId('part-cost').innerText();
  ok('with 1 floor it asks for at least 2', part.includes('at least 2') && !part.includes('new floor on'), part.slice(0, 200));
  await p.fill('#est-floors', floorsBefore); await p.getByLabel('Floors already built').selectOption('1'); await p.getByLabel('New floors to build').selectOption('1'); await p.waitForTimeout(600);
  await p.getByRole('button', { name: 'One floor', exact: true }).click();
  ok('one new floor costs the same as building one floor alone', (await p.getByTestId('part-cost').innerText()).includes(oneFloor ?? 'x'), oneFloor);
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
  // 200 sq ft cannot hold 3 bedrooms: refused at the area, saying what fits and what the rooms need.
  await p.fill('#est-carpetArea', ''); await p.fill('#est-unitArea', '200'); await p.waitForTimeout(600);
  t = await main(p);
  ok('3 bedrooms in 200 sq ft are not possible, and it says what fits', t.includes('3 bedrooms, 3 washrooms, 1 kitchen are not possible in 200 sq ft. At most 1 bedroom, 1 washroom fit here. These rooms need at least 799 sq ft, or ask for fewer rooms.')
    && t.includes('Some values are not valid'), t.match(/not possible[^\n]*/)?.[0]);
  // 1 bedroom and 1 washroom do fit: the bedroom is also the living room.
  const before200 = await p.getByTestId('total').innerText();
  await p.fill('#est-bedrooms', '1'); await p.fill('#est-washrooms', '1'); await p.fill('#est-kitchens', ''); await p.fill('#est-balconies', ''); await p.waitForTimeout(600);
  t = await main(p);
  ok('200 sq ft with 1 bedroom and 1 washroom is worked out', t.includes('Not all the rooms fit in 200 sq ft. The estimate uses 1 bedroom that is also the living room (about 105 sq ft), 1 washroom (about 31 sq ft).')
    && !t.includes('Some values are not valid') && (await p.getByTestId('total').innerText()) !== before200, t.match(/Not all the rooms[^\n]*/)?.[0]);
  const walls = (await p.locator('main').textContent()).match(/Worked out from the size and the rooms: ([\d.]+) m of wall/)?.[1];
  ok('a small flat gets short walls', Number(walls) > 0 && Number(walls) < 50, walls);
  await p.emulateMedia({ media: 'print' });
  ok('the print says which rooms were used', (await p.locator('.estimate-report').innerText()).includes('Not all the rooms fit in 200 sq ft'));
  await p.emulateMedia({ media: 'screen' });
  await p.fill('#est-unitArea', '150'); await p.waitForTimeout(500);
  ok('an area too small for even one room is refused at the area', (await main(p)).includes('1 bedroom, 1 washroom are not possible in 150 sq ft. No room fits here. These rooms need at least 195 sq ft'));
  await p.fill('#est-unitArea', '1500'); await p.fill('#est-bedrooms', '3'); await p.fill('#est-washrooms', '3'); await p.fill('#est-kitchens', '1'); await p.fill('#est-balconies', '2'); await p.waitForTimeout(400);
  ok('back to 1500 sq ft, all the rooms fit again', !(await main(p)).includes('Not all the rooms fit') && !(await main(p)).includes('not possible'));
  await p.fill('#est-carpetArea', '333'); await p.waitForTimeout(500);
  ok('a carpet area far below the unit area is pointed out', (await main(p)).includes('The carpet area is only 22% of the unit area'));
  await p.fill('#est-carpetArea', ''); await p.waitForTimeout(400);
  // A room nobody wants is left empty: no kitchen and no balcony.
  await p.fill('#est-kitchens', ''); await p.fill('#est-balconies', ''); await p.waitForTimeout(500);
  ok('empty rooms mean none, and the estimate still works', !(await main(p)).includes('This value is needed') && !(await main(p)).includes('Some values are not valid'));
  await p.fill('#est-kitchens', '1'); await p.fill('#est-balconies', '2'); await p.waitForTimeout(400);
  await p.getByRole('button', { name: 'Whole building', exact: true }).click();
  ok('the whole building has no part card', (await p.getByTestId('part-cost').count()) === 0 && (await p.getByTestId('total').innerText()) !== wholeTotal);

  const q = await open('bn', { width: 390, height: 844 }, 'dark');
  await enter(q, 'অ্যাডমিন হিসেবে ঢুকুন');
  await go(q, 'estimates/new'); await q.getByTestId('total').waitFor();
  await q.getByRole('button', { name: 'তলা বাড়ানো', exact: true }).click();
  await q.getByTestId('part-cost').screenshot({ path: `${SHOTS}/estimate-part.png` });
  ok('Bangla: adding floors works', (await q.getByTestId('part-cost').innerText()).includes('নতুন 1 তলার খরচ'));
  await go(q, `estimates/${soilEstimate}`); await q.getByTestId('total').waitFor(); await q.waitForTimeout(2500);
  await q.locator('main section.card', { hasText: 'ভিত্তি ও কাঠামো' }).first().screenshot({ path: `${SHOTS}/estimate-phone-checks.png` });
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
