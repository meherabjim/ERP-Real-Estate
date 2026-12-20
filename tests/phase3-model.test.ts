/**
 * The full round of 21 Dec 2026, phase 3: one building model with a source for each value, optional plot sides (an
 * assumed rectangle from the area), the plot from a soil report's location sketch, and walls and rooms from a DXF plan.
 * The real sketch is the second sample soil report's page 30 (needs SOIL_PDFS, like tests/soil-pdf.test.ts).
 */
import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { calculateEstimate, type Inputs } from '../src/estimator/calc';
import { chooseFoundation } from '../src/estimator/design';
import { buildingModel, BuildingModelSchema, conflictText, PLOT_ASPECT } from '../src/estimator/buildingModel';
import { findWalls, readDrawing } from '../src/estimator/dxf';
import { parseInputs } from '../src/estimator/inputs';
import { fitSpace } from '../src/estimator/space';
import { feetOf, readPlot, segmentsOfPath, sketchOfPage, looksLikeSketch, type Sketch } from '../src/soil/soilSketch';
import { TestDb } from './helpers';

let start: Inputs;
beforeAll(async () => {
  const db = await TestDb.create();
  const admin = await db.user('super_admin');
  const rows = await db.rpc<any[]>(admin, 'estimate_defaults');
  start = { ...Object.fromEntries(rows.map((r) => [r.key, r.value])), landUnit: 'katha' };
});
function model(more: Inputs, extra: Partial<Parameters<typeof buildingModel>[0]> = {}) {
  const entered = parseInputs({ ...start, ...more });
  const choice = chooseFoundation(fitSpace(entered, false), { plan: null, soil: null, report: false });
  return buildingModel({ entered, start: parseInputs(start), inputs: choice.inputs, result: calculateEstimate(choice.inputs), bearingSource: 'default', ...extra });
}

describe('the building model', () => {
  it('gives each value its source, and assumes a rectangle from the area alone', () => {
    const m = model({ floors: 6, units: 2, unitArea: 1200, plotKatha: 5 });
    expect(BuildingModelSchema.parse(m)).toEqual(m);
    expect(m.floors).toEqual({ value: 6, source: 'user' });
    expect(m.bearingKnM2.source).toBe('default');
    expect(m.plot.shape).toBe('assumedRectangle');
    expect(m.plot.lengthFt!.source).toBe('default');
    expect(m.plot.lengthFt!.value * m.plot.widthFt!.value).toBeCloseTo(3600, 6);
    expect(m.plot.lengthFt!.value / m.plot.widthFt!.value).toBeCloseTo(PLOT_ASPECT, 6);
    expect(m.conflicts).toEqual([]);
  });

  it('uses the sides entered, and shows a conflict when they do not match the area', () => {
    const m = model({ floors: 2, units: 2, unitArea: 1000, plotKatha: 5, plotLength: 80, plotWidth: 50 });
    expect(m.plot.shape).toBe('given');
    expect([m.plot.lengthFt!.value, m.plot.widthFt!.value]).toEqual([80, 50]);
    // 5 katha is 3,600 sq ft; 80 × 50 is 4,000.
    expect(m.conflicts.map((c) => c.field)).toContain('plot.areaSqft');
    const c = m.conflicts.find((x) => x.field === 'plot.areaSqft')!;
    expect(conflictText(c, 'en')).toContain('Plot area (sq ft)');
    expect(conflictText(c, 'bn')).not.toMatch(/[A-Za-z]/);
  });

  it('puts the drawing first and the soil report before the user, with the conflicts', () => {
    const drawing = readDrawing(plan(12000, 9000, 250, [6000]));
    expect(drawing.ok).toBe(true);
    // 80 × 52 ft is 4,160 sq ft; 5 katha is 3,600.
    const sketch = readPlot(square(80, 52));
    expect(sketch).not.toBeNull();
    const m = model({ floors: 2, units: 1, unitArea: 1000, plotKatha: 5 }, { drawing, plotSketch: sketch });
    expect(m.floorAreaSqft.source).toBe('drawing');
    expect(m.plot.areaSqft!.source).toBe('soilReport');
    expect(m.conflicts.map((c) => c.field)).toEqual(expect.arrayContaining(['floorAreaSqft', 'plot.areaSqft']));
  });
});

describe('the plot sides as fields', () => {
  it('are optional numbers in feet that change no number of the estimate', () => {
    const base = { floors: 6, units: 2, unitArea: 1200, plotKatha: 5 };
    const a = calculateEstimate(chooseFoundation(fitSpace(parseInputs({ ...start, ...base }), false), { plan: null, soil: null, report: false }).inputs);
    const b = calculateEstimate(chooseFoundation(fitSpace(parseInputs({ ...start, ...base, plotLength: 72, plotWidth: 50 }), false), { plan: null, soil: null, report: false }).inputs);
    expect(b.cost.total).toBe(a.cost.total);
    expect(b.quantities.total).toEqual(a.quantities.total);
  });
});

/** A square-cornered plot drawn as four thin filled lines with its written sides (a simple sketch). */
function square(lengthFt: number, widthFt: number): Sketch {
  const [w, h] = [lengthFt * 4, widthFt * 4];
  const thin = (x1: number, y1: number, x2: number, y2: number) => {
    const horizontal = y1 === y2;
    return segmentsOfPath(horizontal
      ? [{ x: x1, y: y1 - 0.6 }, { x: x2, y: y2 - 0.6 }, { x: x2, y: y2 + 0.6 }, { x: x1, y: y1 + 0.6 }]
      : [{ x: x1 - 0.6, y: y1 }, { x: x2 - 0.6, y: y2 }, { x: x2 + 0.6, y: y2 }, { x: x1 + 0.6, y: y1 }]);
  };
  return {
    segments: [...thin(100, 100, 100 + w, 100), ...thin(100 + w, 100, 100 + w, 100 + h), ...thin(100 + w, 100 + h, 100, 100 + h), ...thin(100, 100 + h, 100, 100)],
    circles: [],
    labels: [
      { text: `${lengthFt}'-0"`, at: { x: 100 + w / 2, y: 90 } }, { text: `${widthFt}'-0"`, at: { x: 110 + w, y: 100 + h / 2 } },
      { text: `${lengthFt}'-0"`, at: { x: 100 + w / 2, y: 110 + h } }, { text: `${widthFt}'-0"`, at: { x: 90, y: 100 + h / 2 } },
    ],
    notToScale: true,
  };
}

describe('reading a location sketch', () => {
  it('reads written lengths in feet and inches, and in metres', () => {
    expect(feetOf('92’-4”')).toBeCloseTo(92 + 4 / 12, 9);
    expect(feetOf(`120'-3"`)).toBeCloseTo(120.25, 9);
    expect(feetOf('105’-0”')).toBe(105);
    expect(feetOf('30.48 m')).toBeCloseTo(100, 6);
    expect(feetOf('B.H.-2')).toBeNull();
  });

  it('reads a simple plot and its area', () => {
    const r = readPlot(square(70, 52))!;
    expect(r.sides.map((s) => Math.round(s.feet))).toEqual(expect.arrayContaining([70, 52, 70, 52]));
    expect(r.areaSqft).toBeCloseTo(70 * 52, 3);
    expect(r.needsConfirmation).toBe(false);
  });

  it('marks the plot "needs confirmation" when a line inside divides it', () => {
    const s = square(70, 52);
    s.segments.push(...segmentsOfPath([{ x: 100, y: 199.4 }, { x: 380, y: 199.4 }, { x: 380, y: 200.6 }, { x: 100, y: 200.6 }]));
    s.labels.push({ text: `70'-0"`, at: { x: 240, y: 192 } });
    const r = readPlot(s)!;
    expect(r.needsConfirmation).toBe(true);
    expect(r.reasons.map((x) => x.en).join(' ')).toContain('A line inside the plot');
  });

  const DIR = process.env.SOIL_PDFS ?? 'F:/erp-test-temp/soil-pdfs';
  it.skipIf(!existsSync(`${DIR}/8b1f94d1.pdf`))('reads the second sample report’s page 30: written lengths, not to scale, needs confirmation', async () => {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(`${DIR}/8b1f94d1.pdf`)), verbosity: 0 }).promise;
    const page = await doc.getPage(30);
    const words = (await page.getTextContent()).items as { str: string; transform: number[]; width: number; height: number }[];
    expect(looksLikeSketch(words)).toBe(true);
    const sketch = sketchOfPage(await page.getOperatorList(), pdfjs.OPS as never, words);
    await doc.destroy();
    expect(sketch.notToScale).toBe(true);
    const r = readPlot(sketch)!;
    // The four sides as written: 120'-3", 92'-4" + 30'-10", 105'-0", 27'-2" + 90'-10".
    expect(r.sides.map((s) => Math.round(s.feet * 12))).toEqual(expect.arrayContaining([1443, 1478, 1260, 1416]));
    expect(r.sides.every((s) => s.written)).toBe(true);
    // The 110'-2" line across the plot makes the area unclear.
    expect(r.needsConfirmation).toBe(true);
    expect(r.reasons.map((x) => x.en).join(' ')).toContain('110’-2”');
    // The whole outline, about 18.8 katha; the misclosure of a sketch not to scale is under 5% of the perimeter.
    expect(r.areaSqft).toBeGreaterThan(13300);
    expect(r.areaSqft).toBeLessThan(13700);
    expect(r.misclosureFt / r.sides.reduce((a, s) => a + s.feet, 0)).toBeLessThan(0.05);
    // Design round 4C: the six borehole marks, once each, inside the outline's frame; the two road labels.
    expect(r.boreholes!.map((b) => b.code)).toEqual(['BH-1', 'BH-2', 'BH-3', 'BH-4', 'BH-5', 'BH-6']);
    for (const b of r.boreholes!) {
      expect(b.x).toBeGreaterThan(0); expect(b.x).toBeLessThan(125);
      expect(b.y).toBeGreaterThan(0); expect(b.y).toBeLessThan(125);
    }
    expect(r.roads!.length).toBe(2);
  }, 60000);
});

/** A DXF floor plan: an outer wall drawn as two closed rectangles, and inner walls across at the x positions given. */
function plan(lengthMm: number, widthMm: number, wallMm: number, inner: number[], units = 4): string {
  const rect = (x0: number, y0: number, x1: number, y1: number) => ['0', 'LWPOLYLINE', '8', 'WALL', '90', '4', '70', '1',
    '10', x0, '20', y0, '10', x1, '20', y0, '10', x1, '20', y1, '10', x0, '20', y1].join('\n');
  const line = (x0: number, y0: number, x1: number, y1: number) => ['0', 'LINE', '8', 'WALL', '10', x0, '20', y0, '11', x1, '21', y1].join('\n');
  const text = (x: number, y: number, s: string) => ['0', 'TEXT', '8', 'TEXT', '10', x, '20', y, '40', 200, '1', s].join('\n');
  const half = wallMm / 2;
  const walls = inner.flatMap((x) => [line(x - half / 2, wallMm, x - half / 2, widthMm - wallMm), line(x + half / 2, wallMm, x + half / 2, widthMm - wallMm)]);
  return ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', units, '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES',
    rect(0, 0, lengthMm, widthMm), rect(wallMm, wallMm, lengthMm - wallMm, widthMm - wallMm), ...walls,
    text(1500, widthMm / 2, 'Bed room'), text(lengthMm - 1500, widthMm / 2, 'Living'), '0', 'ENDSEC', '0', 'EOF'].join('\n');
}

describe('reading a DXF plan', () => {
  it('finds walls as parallel pairs 100 to 400 mm apart, and the rooms they close', () => {
    const r = readDrawing(plan(12000, 9000, 250, [6000]));
    expect(r.ok).toBe(true);
    expect(r.units).toBe('mm');
    // Four outer walls and one inner wall.
    expect(r.walls.length).toBe(5);
    expect(r.walls.filter((w) => w.thicknessMm === 250).length).toBe(4);
    expect(r.rooms.length).toBe(2);
    expect(r.rooms.map((x) => x.name).sort()).toEqual(['Bed room', 'Living']);
    // Out to the outside of the outer walls: 12 × 9 m.
    expect(r.floorAreaM2).toBeCloseTo(108, 0);
    expect(r.reasons).toEqual([]);
  });

  it('falls back with a reason', () => {
    expect(readDrawing('not a drawing').reasons[0].en).toContain('could not be read');
    // Lines 50 mm apart are not walls.
    const thin = readDrawing(plan(12000, 9000, 50, []));
    expect(thin.ok).toBe(false);
    expect(thin.reasons.map((x) => x.en).join(' ')).toContain('No pairs of parallel lines 100 to 400 mm apart');
    // Without units, millimetres are assumed and said so.
    expect(readDrawing(plan(12000, 9000, 250, [], 0)).reasons.map((x) => x.en).join(' ')).toContain('millimetres are assumed');
    expect(findWalls([])).toEqual([]);
  });
});
