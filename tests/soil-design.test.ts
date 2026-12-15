/**
 * Step 8 of the estimate plan (sections 15.1 and 15.2): the soil report drives the design. The water level to design
 * with, the bearing at a depth, the pile bearing layer and the pile lengths from it, the warnings, and the check of a
 * load-bearing wall's strip footing against the soil.
 *
 * The report here is made up. Its numbers follow the plan's worked example (15.1): water 1.07–2.29 m in the logs but
 * 3.05 m on the summary page; soft clayey silt on top (N 1–5 at 1.5 m); firm from 4.6–6.1 m; sand from 7.6 m; N 30 or
 * more from 13.7 m, but only from 18.3 m in the weakest borehole.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { calculateEstimate, STRIP, type Inputs } from '../src/estimator/calc';
import { chooseFoundation, PILE_CHOICES, stripPressure } from '../src/estimator/design';
import { fitSpace } from '../src/estimator/space';
import {
  bearingAt, bearingLayer, designWater, pileChoicesFrom, pileLengthsFrom, soilFlags, UCS_FACTOR,
} from '../src/soil/design';
import type { Borehole, SoilDoc, SoilType } from '../src/soil/model';
import { TestDb } from './helpers';

const DEPTHS = [1.5, 3.0, 4.6, 6.1, 7.6, 9.1, 10.7, 12.2, 13.7, 15.2, 16.8, 18.3, 19.8, 21.3];
const soilAt = (n: number): SoilType => (n === 0 ? 'clay' : n < 4 ? 'silt' : 'sand');
const hole = (code: string, water: number | null, ns: number[], labs: Borehole['labs'] = []): Borehole => ({
  code, total_depth_m: 21.5, groundwater_m: water, layers: [], labs, capacities: [],
  spt: ns.map((n, k) => ({ depth_m: DEPTHS[k], soil: soilAt(k), n_field: n, n60: null, n_corrected: null })),
});
const report = (boreholes: Borehole[], water: number | null = 3.05): SoilDoc => ({
  project_id: null, site_name: 'Test site', title: 'Test report', consultant: '', engineer_name: '', license_no: '', report_date: null,
  storeys: null, groundwater_m: water, fs_used: 3, fs_clay: null, fs_sand: null, boreholes, conclusions: [],
});
const DOC = report([
  hole('BH-1', 1.52, [2, 4, 8, 10, 17, 20, 22, 26, 31, 34, 36, 40, 42, 45]),
  hole('BH-2', 2.29, [5, 7, 9, 11, 18, 21, 24, 27, 32, 35, 38, 41, 44, 47]),
  hole('BH-3', 1.68, [1, 3, 6, 9, 17, 19, 21, 24, 27, 28, 29, 41, 43, 46]),
  hole('BH-4', 1.07, [3, 3, 8, 10, 18, 20, 23, 25, 30, 33, 35, 38, 40, 44]),
  hole('BH-5', 1.98, [4, 6, 8, 12, 19, 22, 25, 28, 31, 34, 37, 40, 43, 46]),
]);
/** No English letters in the Bangla, apart from borehole codes and the N of an SPT reading. */
const plainBangla = (s: string) => s.replace(/BH-\d+/g, '').replace(/\bN\b/g, '');

describe('the water level to design with', () => {
  it('is the shallowest of the logs and the summary page, and a big gap is pointed out', () => {
    expect(designWater(DOC)).toEqual({ depth: 1.07, borehole: 'BH-4', logs: [1.07, 2.29], stated: 3.05, differs: true });
    expect(designWater(report([hole('A', 2.4, [5])], 2.2))).toEqual({ depth: 2.2, borehole: null, logs: [2.4, 2.4], stated: 2.2, differs: false });
    expect(designWater(report([hole('A', null, [5])], null))).toBeNull();
  });
});

describe('the bearing at a depth', () => {
  it('is from the weakest borehole: 6 × N for clay and silt, 10 × N for sand', () => {
    // At 1.5 m: readings from 1.5 to 3.0 m. BH-3 has N 1 in clay at 1.5 m.
    expect(bearingAt(DOC, 1.5)).toMatchObject({ bearing: 6, borehole: 'BH-3', depth: 1.5, n: 1, method: 'spt', factor: 6 });
    // At 7.6 m all are sand: BH-1 and BH-3 have N 17, so 170.
    expect(bearingAt(DOC, 7.6)).toMatchObject({ bearing: 170, soil: 'sand', factor: 10 });
    // The engineer's clay factor is used.
    expect(bearingAt(DOC, 1.5, 4)?.bearing).toBe(4);
  });

  it('uses a strength test of the clay when it gives less', () => {
    const ucs = (qu: number): Borehole['labs'] => [{ test_type: 'ucs', source: 'sheet', sample_no: '1', depth_m: 1.6, results: { qu_kpa: qu } }];
    // N 5 in clay: 30 kN/m². A test of 20 kPa gives 20 × 5.14 / 2 / 3 = 17.1, so 17.
    const low = bearingAt(report([hole('A', null, [5, 9], ucs(20))]), 1.5)!;
    expect(UCS_FACTOR).toBeCloseTo(5.14 / 6, 12);
    expect(low).toMatchObject({ bearing: 17, method: 'ucs', qu: 20 });
    // A strong test does not raise it above the SPT.
    expect(bearingAt(report([hole('A', null, [5, 9], ucs(200))]), 1.5)).toMatchObject({ bearing: 30, method: 'spt' });
  });
});

describe('the pile bearing layer and the pile lengths', () => {
  it('starts where every reading below stays at N 30 or more; the weakest borehole decides, and the tip is 2 m in', () => {
    const layer = bearingLayer(DOC)!;
    expect(layer).toMatchObject({ top: 18.3, tip: 20.3, borehole: 'BH-3' });
    expect(layer.holes.map((h) => h.top)).toEqual([13.7, 13.7, 18.3, 13.7, 13.7]);
  });

  it('only asks the report for lengths that reach the tip', () => {
    expect(pileLengthsFrom(DOC)).toEqual([21.3, 24.4]);
    const c = pileChoicesFrom(DOC);
    expect(c.reach).toBe('ok');
    expect(c.choices).toEqual(PILE_CHOICES.filter((s) => s.pileLength >= 21.3));
  });

  it('keeps every usual size when there is no layer, or it is deeper than every length', () => {
    const shallowHole = report([hole('A', 2, [5, 8, 12, 15, 18])]);
    expect(bearingLayer(shallowHole)).toBeNull();
    expect(pileChoicesFrom(shallowHole)).toMatchObject({ choices: PILE_CHOICES, reach: 'noLayer' });
    // N 30 or more only from 23 m: the tip at 25 m is below the longest length tried (24.4 m).
    const deepHole = hole('A', 2, [5, 8, 12, 15, 18, 20, 20, 20, 20, 20, 20, 20, 20, 20]);
    const deep = report([{ ...deepHole, spt: [...deepHole.spt, { depth_m: 23, soil: 'sand', n_field: 35, n60: null, n_corrected: null }] }]);
    expect(pileChoicesFrom(deep)).toMatchObject({ choices: PILE_CHOICES, reach: 'tooDeep' });
    expect(soilFlags(deep).map((f) => f.id)).toContain('tooDeep');
    expect(soilFlags(shallowHole).map((f) => f.id)).toContain('noLayer');
  });
});

describe('the warnings from the report', () => {
  it('points out high water, the water gap, soft top soil, boreholes that differ, and the checks the app cannot find', () => {
    const flags = soilFlags(DOC);
    expect(flags.map((f) => f.id)).toEqual(['water', 'waterMismatch', 'softTop', 'spread', 'notChecked']);
    expect(flags.find((f) => f.id === 'softTop')!.text[1]).toContain('down to 6.1 m in BH-3');
    expect(flags.find((f) => f.id === 'water')!.text[1]).toContain('1.07 m in BH-4');
    for (const f of flags) expect(plainBangla(f.text[0]), f.id).not.toMatch(/[A-Za-z]/);
  });

  it('finds loose sand under the water, and no firm ground', () => {
    const loose = report([{ ...hole('A', 1, [2, 3]), spt: [{ depth_m: 3, soil: 'sand', n_field: 6, n60: null, n_corrected: null }] }]);
    expect(soilFlags(loose).map((f) => f.id)).toEqual(expect.arrayContaining(['loose', 'neverFirm']));
  });

  it('says only liquefaction is missing when the report has a consolidation test', () => {
    const cons = report([hole('A', 3, [10, 12, 31, 35], [{ test_type: 'consolidation', source: 'sheet', sample_no: '1', depth_m: 3, results: { cc: 0.2 } }])]);
    const f = soilFlags(cons).find((x) => x.id === 'notChecked')!;
    expect(f.text[1]).not.toMatch(/settlement/);
  });
});

describe('a load-bearing room on this soil', () => {
  let base: Inputs;
  beforeAll(async () => {
    const db = await TestDb.create();
    const admin = await db.user('super_admin');
    base = Object.fromEntries((await db.rpc<any[]>(admin, 'estimate_defaults')).map((r) => [r.key, r.value]));
  });
  const room = (strip: { bearing: number; borehole: string; depth: number } | null) =>
    chooseFoundation(fitSpace({ ...base, buildingType: 'room', floors: 1, units: 1, unitArea: 100, plotKatha: 1, withRoof: true }, false),
      { plan: null, soil: null, report: Boolean(strip), strip });

  it('puts about 35–50 kN/m² on the soil (plan 15.1)', () => {
    const c = room(null);
    const p = stripPressure(c.inputs)!;
    expect(p).toBeGreaterThan(35);
    expect(p).toBeLessThan(50);
    expect(stripPressure({ ...base, floors: 3, units: 2, unitArea: 1000 })).toBeNull();
    expect(stripPressure(c.inputs, calculateEstimate(c.inputs))).toBe(p);
  });

  it('is not OK on the soft top soil: the strip stays, with a warning to the engineer', () => {
    const soft = bearingAt(DOC, STRIP.dig)!;
    expect(soft).toMatchObject({ bearing: 6, borehole: 'BH-3' });
    const c = room(soft);
    expect(c.source).toBe('strip');
    expect(c.warn!.en).toMatch(/will not do on this soil/);
    expect(c.warn!.en).toContain('BH-3');
    expect(plainBangla(c.warn!.bn)).not.toMatch(/[A-Za-z]/);
    // Firm soil, or no report: the usual note only.
    expect(room({ bearing: 200, borehole: 'X', depth: 0.9 }).warn!.en).toBe('Check the roof and the footing of load-bearing walls with an engineer.');
    expect(room(null).warn!.en).toBe('Check the roof and the footing of load-bearing walls with an engineer.');
  });
});
