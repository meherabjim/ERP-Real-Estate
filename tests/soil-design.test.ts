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
import { chooseFoundation, PILE_CHOICES, shallowSoil, stripPressure } from '../src/estimator/design';
import { fitSpace } from '../src/estimator/space';
import {
  bearingAt, bearingLayer, designWater, footingDepths, pileChoicesFrom, pileLengthsFrom, soilFlags, UCS_FACTOR,
} from '../src/soil/design';
import type { Borehole } from '../src/soil/model';
import { DOC, hole, report } from './soil-example';
import { TestDb } from './helpers';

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
  // Changed after step 9 by the owner's decision: the tip goes 1.5 m into the layer (it was 2 m, a tip at 20.3 m).
  it('starts where every reading below stays at N 30 or more; the weakest borehole decides, and the tip is 1.5 m in', () => {
    const layer = bearingLayer(DOC)!;
    expect(layer).toMatchObject({ top: 18.3, tip: 19.8, borehole: 'BH-3' });
    expect(layer.holes.map((h) => h.top)).toEqual([13.7, 13.7, 18.3, 13.7, 13.7]);
  });

  it('only asks the report for lengths that reach the tip', () => {
    // With the tip at 19.8 m (1.5 m in), 19.8 m piles now reach it; they were left out at 2 m in.
    expect(pileLengthsFrom(DOC)).toEqual([19.8, 21.3, 24.4]);
    const c = pileChoicesFrom(DOC);
    expect(c.reach).toBe('ok');
    expect(c.choices).toEqual(PILE_CHOICES.filter((s) => s.pileLength >= 19.8));
  });

  it('always keeps the length the report itself recommends', () => {
    const says = (ft: number) => ({ ...DOC, conclusions: [{ pile_type: 'bored' as const, diameter_m: 0.508, depth_m: Math.round(ft * 0.3048 * 1000) / 1000, value: 65, unit: 'short_ton' as const }] });
    // 65 ft (19.812 m) is the usual 19.8 m.
    expect(pileLengthsFrom(says(65))).toEqual([19.8, 21.3, 24.4]);
    // 60 ft (18.288 m) stops above the tip, but the report says so: the usual 18.3 m is kept.
    expect(pileLengthsFrom(says(60))).toEqual([18.3, 19.8, 21.3, 24.4]);
    // 56 ft (17.069 m) is not a usual length: it is added for every usual width.
    const odd = pileChoicesFrom(says(56)).choices.filter((c) => c.pileLength === 17.07);
    expect(odd.map((c) => c.pileDia)).toEqual([...new Set(PILE_CHOICES.map((c) => c.pileDia))]);
    // With no bearing layer, all the usual sizes and the report's length.
    const shallowHole = { ...report([hole('A', 2, [5, 8, 12, 15, 18])]), conclusions: says(56).conclusions };
    expect(pileLengthsFrom(shallowHole)).toContain(17.07);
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
    // 2026-12-18 BNBC loads: about 55.6 kN/m², above the plan's 50: finishes 1.5 kN/m² (was 1) and the roof's
    // 1.5 kN/m² live load are on the walls now.
    // Combined round (2026-12-21): 55.55 → 56.23 kN/m², the walls on their centre line and the concrete lintels over
    // the door and windows (heavier than the bricks they replace).
    expect(p).toBeCloseTo(56.23, 1);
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
    // Combined round (2026-12-21, phase 3 item 16): the note starts with the footing's width against the bearing.
    for (const c of [room({ bearing: 200, borehole: 'X', depth: 0.9 }), room(null)]) {
      expect(c.warn!.en).toMatch(/^Footing width: about \d+ kN a metre of wall/);
      expect(c.warn!.en).not.toContain('too narrow');
      expect(c.warn!.en).toMatch(/Check the roof and the footing of load-bearing walls with an engineer\.$/);
      expect(c.warnInfo).toBe(true);
    }
    expect(c.warnInfo).toBeFalsy();
  });
});

describe('footings deeper down, before a raft or piles (after step 9)', () => {
  let base: Inputs;
  beforeAll(async () => {
    const db = await TestDb.create();
    const admin = await db.user('super_admin');
    base = Object.fromEntries((await db.rpc<any[]>(admin, 'estimate_defaults')).map((r) => [r.key, r.value]));
  });
  // Soft clay and silt to 3 m, then firm silt (N 18 and more) at 4.6 m and sand below.
  const SOFT_TOP = report([hole('BH-1', 2, [2, 2, 20, 22, 25]), hole('BH-2', 2, [3, 2, 18, 24, 26])]);
  const house = (floors: number, deeper: ReturnType<typeof footingDepths>) => {
    // Piling "Automatic" (2026-12-21, owner's decision 2): this report has no pile values, so it no longer forces piles
    // and the default "no" would give a raft; the test is about where the chooser goes when piles are allowed.
    const raw = { ...base, floors, units: 1, unitArea: 1200, bedrooms: 3, washrooms: 2, plotKatha: 3, groundUse: 'house', withPiling: 'auto' };
    const soil = shallowSoil(SOFT_TOP.boreholes, 6)!;
    return chooseFoundation({ ...fitSpace(raw, false), soilBearing: soil.bearing }, { plan: null, soil, report: true, deeper });
  };

  it('lists each depth below 1.5 m down to firm ground, with its bearing and soft ground under it', () => {
    expect(footingDepths(SOFT_TOP)).toEqual([
      { depth: 3, bearing: 12, borehole: 'BH-1', soft: true },
      { depth: 4.6, bearing: 108, borehole: 'BH-2', soft: false }, // silt in the fixture at 4.6 m: 6 × N 18
    ]);
    expect(footingDepths(DOC).map((d) => [d.depth, d.bearing, d.soft])).toEqual([[3, 18, true], [4.6, 36, false], [6.1, 54, false]]);
    // A borehole that never reaches firm ground: no deeper footings.
    expect(footingDepths(report([hole('A', 2, [2, 2, 3, 3, 2])]))).toEqual([]);
  });

  it('puts a 2-floor house on footings at 4.6 m instead of piles, and digs deeper for them', () => {
    const deep = house(2, footingDepths(SOFT_TOP));
    expect([deep.kind, deep.source]).toEqual(['footing', 'footing']);
    expect([deep.inputs.footingDepth, deep.inputs.soilBearing]).toEqual([4.6, 108]);
    expect(deep.why.en).toMatch(/^Separate footings, 4\.6 m deep: the soil there carries 108 kN\/m² in BH-2/);
    expect(deep.warn!.en).toMatch(/pumping out/);
    // Without the deeper depths it is piles, as before.
    expect(house(2, []).source).toBe('assumedPiles');
    // The footing pits go down to 4.6 m.
    const at = (d: number) => calculateEstimate({ ...deep.inputs, footingDepth: d }).volumes.excavation;
    expect(at(4.6)).toBeGreaterThan(at(1.5));
  });

  it('goes on to piles when the soil at every depth cannot carry footings', () => {
    // In the plan's example soil, 36 and 54 kN/m² at 4.6 and 6.1 m are too little for this house.
    // Piling "Automatic": a report with no pile values does not force piles (2026-12-21, owner's decision 2).
    const raw = { ...base, floors: 2, units: 1, unitArea: 1200, bedrooms: 3, washrooms: 2, plotKatha: 3, groundUse: 'house', withPiling: 'auto' };
    const soil = shallowSoil(DOC.boreholes, 6)!;
    const c = chooseFoundation({ ...fitSpace(raw, false), soilBearing: soil.bearing }, { plan: null, soil, report: true, deeper: footingDepths(DOC) });
    expect(c.source).toBe('assumedPiles');
    expect(c.inputs.footingDepth ?? null).toBeNull();
  });
});
