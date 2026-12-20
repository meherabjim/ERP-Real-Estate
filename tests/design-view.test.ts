/**
 * Design round (2026-12-20), Phase 2: the admin's drawing tables (migration 6500), the setbacks they give, and a
 * plan's measured wall length feeding the estimate only when one is chosen.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { calculateEstimate, type Inputs } from '../src/estimator/calc';
import { parseInputs } from '../src/estimator/inputs';
import { fitSpace } from '../src/estimator/space';
import { DEFAULT_RULES, roomMinimum, rulesFrom, setbacksFor } from '../src/estimator/view/rules';
import { TestDb } from './helpers';

let db: TestDb;
let admin: string;
let staff: string;
beforeAll(async () => {
  db = await TestDb.create();
  admin = await db.user('super_admin');
  staff = await db.user('staff');
});

describe('the drawing tables', () => {
  it('start with the same values as the code', async () => {
    const rows = await db.as<{ key: string; rows: unknown }>(staff, 'select key, rows from public.design_tables order by key');
    expect(rows.map((r) => r.key)).toEqual(['roomMinimums', 'setbacks']);
    expect(rulesFrom(rows)).toEqual(DEFAULT_RULES);
  });
  it('only the admin changes them, and bad rows are refused', async () => {
    const rows = [{ maxKatha: 100000, frontM: 2, rearM: 2, sideM: 2 }];
    await expect(db.rpc(staff, 'set_design_table', { p_key: 'setbacks', p_rows: rows })).rejects.toThrow();
    await expect(db.rpc(admin, 'set_design_table', { p_key: 'setbacks', p_rows: [{ maxKatha: 'x' }] })).rejects.toThrow();
    await expect(db.rpc(admin, 'set_design_table', { p_key: 'other', p_rows: rows })).rejects.toThrow();
    await db.rpc(admin, 'set_design_table', { p_key: 'setbacks', p_rows: rows });
    const back = await db.as<{ key: string; rows: unknown }>(staff, 'select key, rows from public.design_tables');
    expect(rulesFrom(back).setbacks).toEqual(rows);
    await db.rpc(admin, 'set_design_table', { p_key: 'setbacks', p_rows: DEFAULT_RULES.setbacks });
  });
});

describe('setbacks and room minimums', () => {
  it('pick the row for the plot size', () => {
    expect(setbacksFor(DEFAULT_RULES, 5, null)).toMatchObject({ frontM: 1.5, rearM: 2, sideM: 1, roadExtraM: 0 });
    expect(setbacksFor(DEFAULT_RULES, 10, 30)).toMatchObject({ frontM: 1.5, rearM: 2, sideM: 1.5 });
    expect(setbacksFor(DEFAULT_RULES, 18.8, null).frontM).toBe(3);
    expect(setbacksFor(DEFAULT_RULES, 500, null).sideM).toBe(3);
  });
  it('a road narrower than 20 ft pushes the front back by half the shortfall', () => {
    const s = setbacksFor(DEFAULT_RULES, 5, 12);
    expect(s.roadExtraM).toBeCloseTo((8 * 0.3048) / 2, 6);
    expect(s.frontM).toBeCloseTo(1.5 + (8 * 0.3048) / 2, 6);
  });
  it('broken table rows fall back to the defaults', () => {
    expect(rulesFrom([{ key: 'setbacks', rows: [{ maxKatha: 'x' }] }])).toEqual(DEFAULT_RULES);
    expect(rulesFrom(null)).toEqual(DEFAULT_RULES);
    expect(roomMinimum(DEFAULT_RULES, 'bedroom')).toEqual({ kind: 'bedroom', areaM2: 9.5, widthM: 2.6 });
    expect(roomMinimum(DEFAULT_RULES, 'garage')).toBeNull();
  });
});

describe("a plan's wall length", () => {
  let base: Inputs;
  beforeAll(async () => {
    const rows = await db.rpc<any[]>(admin, 'estimate_defaults');
    const start: Inputs = { ...Object.fromEntries(rows.map((r) => [r.key, r.value])), landUnit: 'katha' };
    base = parseInputs({ ...start, floors: 6, units: 2, unitArea: 1200, plotKatha: 10 });
  });
  it('changes nothing until one is chosen', () => {
    expect(calculateEstimate(fitSpace(base, false)).cost.total).toBe(calculateEstimate(fitSpace({ ...base, planWallLength: undefined }, false)).cost.total);
  });
  it('replaces the worked-out wall length when chosen', () => {
    const auto = fitSpace(base, false);
    const planned = fitSpace({ ...base, planWallLength: Number(auto.wallLength) + 40.04 }, false);
    expect(planned.wallLength).toBe(Math.round((Number(auto.wallLength) + 40.04) * 10) / 10);
    expect(calculateEstimate(planned).cost.total).toBeGreaterThan(calculateEstimate(auto).cost.total);
    // A signed design keeps its own lengths.
    expect(fitSpace({ ...base, planWallLength: 999 }, true).wallLength).toBe(fitSpace(base, true).wallLength);
  });
});

// ---- Phases 2, 3 and 5: the building view (site, plan options, section, files). ----
import { buildingModel } from '../src/estimator/buildingModel';
import { buildingViews } from '../src/estimator/view';
import { wallLength, wallSegments } from '../src/estimator/view/plan';
import { siteView } from '../src/estimator/view/site';
import { sectionView } from '../src/estimator/view/section';
import { viewsDxf, viewsPdf } from '../src/estimator/view/exportView';
import { shapes, fit } from '../src/estimator/view/render';
import type { View } from '../src/estimator/view/scene';

async function caseOf(values: Inputs) {
  const rows = await db.rpc<any[]>(admin, 'estimate_defaults');
  const start: Inputs = { ...Object.fromEntries(rows.map((r) => [r.key, r.value])), landUnit: 'katha' };
  const entered = parseInputs({ ...start, ...values });
  const i = fitSpace(entered, false);
  const r = calculateEstimate(i);
  const model = buildingModel({ entered, start: parseInputs(start), inputs: i, result: r, bearingSource: 'default' });
  return { i, r, model };
}
const textsOf = (v: View, lang: 'bn' | 'en') => [
  ...v.items.flatMap((it) => (it.kind === 'text' || it.kind === 'dim' ? [it.text] : [])),
  ...v.notes.map((n) => n.text[lang === 'bn' ? 0 : 1]), ...v.legend.map((l) => l.label[lang === 'bn' ? 0 : 1]), v.title[lang === 'bn' ? 0 : 1],
];

describe('the walls a plan measures', () => {
  it('counts a wall between two rooms once, and none between two parts of one room', () => {
    const two = [{ r: { x: 0, y: 0, w: 1, h: 1 } }, { r: { x: 1, y: 0, w: 1, h: 1 } }];
    expect(wallLength(two)).toBeCloseTo(7, 9);
    const lShape = [{ r: { x: 0, y: 0, w: 2, h: 2 }, parts: [{ x: 0, y: 0, w: 2, h: 1 }, { x: 0, y: 1, w: 1, h: 1 }] }];
    expect(wallLength(lShape)).toBeCloseTo(8, 9);
    expect(wallSegments(two).length).toBe(5);
  });
});

describe('the plot', () => {
  it('places the building inside the setbacks, the road on its side, coverage and FAR in red above the limits', async () => {
    const { i, model } = await caseOf({ floors: 20, units: 2, unitArea: 1200, plotKatha: 10, groundUse: 'parking' });
    const s = siteView(i, model, DEFAULT_RULES, 'en');
    expect(s.fits).toBe(true);
    expect(s.coveragePct).toBeCloseTo(33.3, 1);
    expect(s.farHigh).toBe(true);
    expect(s.view.notes.some((n) => n.warn && /Floor area ratio/.test(n.text[1]))).toBe(true);
    // A footprint larger than the setbacks allow is drawn red.
    const big = await caseOf({ floors: 2, units: 2, unitArea: 2000, plotKatha: 5 });
    const tight = siteView(big.i, big.model, DEFAULT_RULES, 'en');
    expect(tight.fits).toBe(false);
    expect(tight.view.items.some((it) => it.kind === 'poly' && it.tone === 'over')).toBe(true);
    // The road on the left: the road's band is left of the plot.
    const left = siteView({ ...i, roadSide: 'left', roadWidth: 12 }, model, DEFAULT_RULES, 'en');
    const road = left.view.items.find((it) => it.kind === 'poly' && it.tone === 'road')!;
    const plot = left.view.items.find((it) => it.kind === 'poly' && it.tone === 'plot')!;
    if (road.kind !== 'poly' || plot.kind !== 'poly') throw new Error('no road');
    expect(Math.max(...road.pts.map((p) => p.x))).toBeLessThanOrEqual(Math.min(...plot.pts.map((p) => p.x)) + 1e-6);
    expect(left.setbacks.roadExtraM).toBeCloseTo((8 * 0.3048) / 2, 6);
  });
  it("shows the soil report sketch's boreholes", async () => {
    const { i, model } = await caseOf({ floors: 10, units: 2, unitArea: 1200, plotKatha: 18 });
    const sketched = { ...model, plot: { ...model.plot, outline: [{ x: 0, y: 0 }, { x: 118, y: 0 }, { x: 115, y: 124 }, { x: 8, y: 118 }], boreholes: [{ code: 'BH-1', x: 53, y: 25 }, { code: 'BH-2', x: 112, y: 22 }], roads: [{ x: 60, y: -6, widthFt: null }] } };
    const s = siteView(i, sketched, DEFAULT_RULES, 'bn');
    expect(s.view.items.filter((it) => it.kind === 'circle' && it.tone === 'borehole').length).toBe(2);
    expect(s.view.legend.some((l) => l.tone === 'borehole')).toBe(true);
  });
});

describe('the plan options', () => {
  it('two or three layouts; for 2 × 1200 sq ft flats every room rule is met', async () => {
    const { i, r } = await caseOf({ floors: 6, units: 2, unitArea: 1200, plotKatha: 10, withLift: 'yes' });
    const v = buildingViews({ inputs: i, result: r, model: (await caseOf({ floors: 6, units: 2, unitArea: 1200, plotKatha: 10, withLift: 'yes' })).model, lang: 'en' });
    expect(v.options.length).toBeGreaterThanOrEqual(2);
    for (const o of v.options) {
      expect(o.checks.filter((c) => !c.ok).map((c) => c.text[1])).toEqual([]);
      expect(o.rooms.filter((q) => q.kind === 'bedroom').length).toBe(2 * Number(i.bedrooms));
      expect(o.lifts).toBeGreaterThan(0);
      // The measured walls are of the same order as the estimate's.
      expect(o.wallM / o.estimateWallM).toBeGreaterThan(0.7);
      expect(o.wallM / o.estimateWallM).toBeLessThan(1.6);
    }
  });
  it('flags a tall building with one stair and no lift; draws the parking floor', async () => {
    const c = await caseOf({ floors: 20, units: 2, unitArea: 1200, plotKatha: 10, groundUse: 'parking' });
    const o = buildingViews({ inputs: c.i, result: c.r, model: c.model, lang: 'en' }).options[0];
    const bad = o.checks.filter((x) => !x.ok).map((x) => x.text[1]).join(' ');
    expect(bad).toMatch(/needs two stairs/);
    expect(bad).toMatch(/lift is needed/);
    expect(o.parking).not.toBeNull();
    expect(o.parkingBays).toBeGreaterThan(0);
  });
  it('a single room is one room with a door and windows', async () => {
    const c = await caseOf({ buildingType: 'room', units: 1, unitArea: 100, floors: 1, plotKatha: 1 });
    const v = buildingViews({ inputs: c.i, result: c.r, model: c.model, lang: 'en' });
    expect(v.options).toHaveLength(1);
    expect(v.options[0].rooms.map((q) => q.kind)).toEqual(['room']);
    expect(v.options[0].checks.every((x) => x.ok)).toBe(true);
  });
});

describe('the section and the summary', () => {
  it('draws the piles to their length and the water table when known', async () => {
    const c = await caseOf({ floors: 20, units: 2, unitArea: 1200, plotKatha: 10 });
    const s = sectionView({ ...c.i, pileCount: 98, pileLength: 18.3 }, 'en', 2.5);
    const piles = s.items.filter((it) => it.kind === 'poly' && it.tone === 'pile');
    expect(piles.length).toBeGreaterThan(0);
    const p = piles[0]; if (p.kind !== 'poly') throw new Error('x');
    expect(Math.max(...p.pts.map((q) => q.y)) - Math.min(...p.pts.map((q) => q.y))).toBeCloseTo(18.3, 6);
    expect(s.items.some((it) => it.kind === 'line' && it.tone === 'water')).toBe(true);
    expect(s.items.filter((it) => it.kind === 'poly' && it.tone === 'slab' && it.pts[0].y <= 0).length).toBeGreaterThanOrEqual(21);
  });
  it('the summary line, in Bangla digits', async () => {
    const c = await caseOf({ floors: 20, units: 2, unitArea: 1200, plotKatha: 10 });
    const v = buildingViews({ inputs: { ...c.i, pileCount: 98 }, result: c.r, model: c.model, lang: 'bn' });
    expect(v.summary).toMatch(/^১০ কাঠা জমি, .* ফুট .*, ২,৪০০ বর্গফুট ভবন \(৩৩%\), ২০ তলা, ৯৮টি পাইল$/);
  });
  it('no English words in the Bangla drawings', async () => {
    for (const values of [{ floors: 20, units: 2, unitArea: 1200, plotKatha: 10, groundUse: 'parking' }, { buildingType: 'room', units: 1, unitArea: 100, floors: 1, plotKatha: 1 }]) {
      const c = await caseOf(values);
      const v = buildingViews({ inputs: c.i, result: c.r, model: c.model, lang: 'bn', waterTableM: 3 });
      const all = [v.site.view, v.section, ...v.options.flatMap((o) => [o.view, ...(o.parking ? [o.parking] : [])])].flatMap((x) => textsOf(x, 'bn'))
        .concat(v.options.flatMap((o) => o.checks.map((x) => x.text[0])), v.summary);
      for (const t of all) expect(t, t).not.toMatch(/[A-Za-z]{2,}/);
    }
  });
});

describe('the files', () => {
  it('a PDF with a sheet per drawing and a DXF with its layers, from the same shapes as the screen', async () => {
    const c = await caseOf({ floors: 6, units: 2, unitArea: 1200, plotKatha: 10 });
    const v = buildingViews({ inputs: c.i, result: c.r, model: c.model, lang: 'en' });
    const sheets = [v.site.view, v.options[0].view, v.section];
    const pdf = await viewsPdf(sheets, { lang: 'en', estimate: 'Trial estimate', date: '2026-12-20', summary: v.summary });
    const { PDFDocument } = await import('pdf-lib');
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(3);
    const dxf = await viewsDxf(sheets);
    for (const layer of ['PLOT', 'BUILDING', 'WALL', 'WINDOW', 'DOOR', 'PILE']) expect(dxf).toContain(`\n${layer}\n`);
    // The screen and the files draw the same number of shapes.
    const screen = shapes(v.options[0].view, fit(v.options[0].view.bounds, 800, 600, 20));
    expect(screen.filter((s) => s.t === 'path').length).toBe(shapes(v.options[0].view, { k: 1, ox: 0, oy: 0, unit: 0.025 }).filter((s) => s.t === 'path').length);
  });
});
