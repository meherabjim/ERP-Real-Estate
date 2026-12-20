/**
 * The full round of 21 Dec 2026, phase 4: the 2D drawings. One display list, drawn on the screen, in a vector PDF and
 * in a DXF; the column, stair and flat counts and the floor area must be the estimate's own.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import DxfParser from 'dxf-parser';
import { calculateEstimate, isLoadBearing, type Inputs } from '../src/estimator/calc';
import { chooseFoundation } from '../src/estimator/design';
import { buildingModel } from '../src/estimator/buildingModel';
import { buildPlan, buildSitePlan, WEIGHT } from '../src/estimator/drawing';
import { drawingDxf, drawingPdf } from '../src/estimator/drawingOut';
import { parseInputs } from '../src/estimator/inputs';
import { columnGrid } from '../src/estimator/piling';
import { fitSpace } from '../src/estimator/space';
import { hasStair } from '../src/estimator/works';
import { TestDb } from './helpers';

let start: Inputs;
beforeAll(async () => {
  const db = await TestDb.create();
  const admin = await db.user('super_admin');
  const rows = await db.rpc<any[]>(admin, 'estimate_defaults');
  start = { ...Object.fromEntries(rows.map((r) => [r.key, r.value])), landUnit: 'katha' };
});
function sheets(more: Inputs, lang: 'bn' | 'en' = 'en') {
  const entered = parseInputs({ ...start, ...more });
  const choice = chooseFoundation(fitSpace(entered, false), { plan: null, soil: null, report: false });
  const i = choice.inputs;
  const r = calculateEstimate(i);
  const model = buildingModel({ entered, start: parseInputs(start), inputs: i, result: r, bearingSource: 'default' });
  const l = { lang, project: lang === 'bn' ? 'নকশা যাচাই' : 'Drawing check', date: '21-12-2026' };
  return { i, r, model, plan: buildPlan(i, r, l), site: buildSitePlan(i, model, l) };
}

const CASES: [string, Inputs][] = [
  ['1 room of 100 sq ft', { buildingType: 'room', floors: 1, unitArea: 100, plotKatha: 1 }],
  ['2 floors, 2 × 1200, 5 katha', { floors: 2, units: 2, unitArea: 1200, plotKatha: 5 }],
  ['6 floors, 2 × 1200, 10 katha', { floors: 6, units: 2, unitArea: 1200, plotKatha: 10 }],
  ['20 floors, 2 × 1200, 10 katha', { floors: 20, units: 2, unitArea: 1200, plotKatha: 10, withLift: 'yes', stairCount: 2 }],
];

describe('the floor plan matches the estimate', () => {
  for (const [name, more] of CASES) {
    it(name, () => {
      const { i, r, plan } = sheets(more);
      const columns = isLoadBearing(i) ? 0 : columnGrid(i).columns;
      expect(plan.counts.columns).toBe(columns);
      expect(plan.items.filter((x) => x.layer === 'column').length).toBe(columns);
      expect(plan.counts.stairs).toBe(hasStair(i) ? Number(i.stairCount ?? 1) : 0);
      expect(plan.counts.flats).toBe(i.buildingType === 'room' ? 1 : i.units);
      expect(plan.counts.floorAreaSqft).toBeCloseTo(r.volumes.area.sqft / i.floors, 6);
      // The outer wall drawn is the column grid's footprint, the floor the estimate prices.
      const outer = plan.items.find((x) => x.kind === 'poly' && x.layer === 'wall')!;
      expect(outer.kind === 'poly' && outer.fill).toBe('grey');
      expect(plan.scale).toBeGreaterThanOrEqual(100);
    });
  }

  it('draws to the standard: cut walls 0.5 mm, columns 0.6 mm, grid bubbles, title block, north arrow, scale bar', () => {
    const { plan, site } = sheets({ floors: 6, units: 2, unitArea: 1200, plotKatha: 10 });
    expect(WEIGHT.cut).toBeGreaterThanOrEqual(0.5);
    expect(WEIGHT.cut).toBeLessThanOrEqual(0.6);
    expect(plan.items.some((x) => x.layer === 'wall' && 'weight' in x && x.weight === WEIGHT.cut)).toBe(true);
    expect(plan.items.some((x) => x.layer === 'column' && 'weight' in x && x.weight === WEIGHT.column)).toBe(true);
    const texts = plan.items.filter((x) => x.kind === 'text').map((x) => (x.kind === 'text' ? x.text : ''));
    expect(texts).toContain('A');
    expect(texts).toContain('1');
    expect(texts).toContain('Preliminary, not for construction');
    expect(texts).toContain('N');
    expect(texts.some((x) => /Scale 1:100/.test(x))).toBe(true);
    expect(texts.some((x) => /Bedroom/.test(x))).toBe(true);
    expect(texts.some((x) => /m²$/.test(x))).toBe(true);
    expect(plan.scale).toBe(100);
    expect(site.scale).toBe(200);
    expect(site.items.some((x) => x.kind === 'text' && /Plot 7,200 sq ft/.test(x.text))).toBe(true);
    expect(site.items.some((x) => x.kind === 'text' && /a rectangle is assumed/.test(x.text))).toBe(true);
  });

  it('in Bangla has no English words', () => {
    const { plan, site } = sheets({ floors: 6, units: 2, unitArea: 1200, plotKatha: 10 }, 'bn');
    for (const x of [...plan.items, ...site.items]) {
      if (x.kind === 'text') expect(x.text, x.text).not.toMatch(/[A-Za-z]/);
    }
  });
});

describe('the drawing as files', () => {
  it('a vector PDF of two A3 pages and a DXF with the same lines', async () => {
    const { plan, site } = sheets({ floors: 6, units: 2, unitArea: 1200, plotKatha: 10 });
    const pdf = await drawingPdf([plan, site]);
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe('%PDF-');
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(2);
    expect(Math.round(doc.getPage(0).getWidth())).toBe(1191);
    const dxf = await drawingDxf([plan]);
    const read = new DxfParser().parseSync(dxf) as { entities: { type: string; layer: string }[] };
    const lines = plan.items.filter((x) => x.kind === 'line').length;
    expect(read.entities.filter((e) => e.type === 'LINE').length).toBe(lines);
    expect(read.entities.filter((e) => e.layer === 'COLUMN').length).toBe(plan.counts.columns);
  });
});
