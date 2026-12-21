/**
 * The estimator against published planning figures for Bangladesh, per sq ft of built-up area, over 125 buildings
 * (1 to 15 floors, small and large flats, flats, parking or a house on the ground floor), worked out the way the page
 * does it. A rule of thumb is not a design, so at least 85% of the values must fall in the ranges, not all of them:
 * one-floor buildings and very slender towers on small land are known to sit above them.
 *
 * Ranges [VERIFY with a quantity surveyor]:
 * - steel 3 to 5 kg (4 to 5.5 with piles), cement 0.35 to 0.55 bag, bricks 6 to 11, stone or brick chips 0.8 to 1.6 cft:
 *   common thumb rules, and about 4.5 kg of rod and 0.35 bag of cement for a typical apartment building (REHAB 2022,
 *   https://www.sthapatto-angon.com/blog/building-construction-cost-bangladesh).
 * - the whole cost with finishing: 1,800 to 2,400 taka on footings, 2,400 to 3,200 with piles (2026 guides give
 *   1,800 to 2,000 for a medium-quality RCC building on good soil and 2,500 to 3,000 with piles).
 */
import { writeFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { calculateEstimate, outerWall, STRIP, type Inputs } from '../src/estimator/calc';
import { carriedWeight, chooseFoundation, frameOnly, preliminaryDesign, shallowSoil, TANK, tankLoad } from '../src/estimator/design';
import { columnGrid, footingDetail, RAFT } from '../src/estimator/piling';
import { floorLoad } from '../src/estimator/strict';
import { checkInputs, type Limits } from '../src/estimator/inputs';
import { perSqft, selfChecks, USUAL } from '../src/estimator/selfCheck';
import { costName, NO_FOUNDATION, notIncluded } from '../src/estimator/tables';
import { fitSpace } from '../src/estimator/space';
import { bearingAt, bearingLayer, designWater, footingDepths, pileLengthsFrom, soilFlags } from '../src/soil/design';
import { TestDb } from './helpers';
import { DOC_WITH_CONCLUSION } from './soil-example';

// The same ranges the estimate checks itself against (src/estimator/selfCheck.ts).
const RANGE = (piles: boolean, outer?: number): Record<string, [number, number]> => USUAL(piles, outer);

let base: Inputs;
let limits: Limits;
beforeAll(async () => {
  const db = await TestDb.create();
  const admin = await db.user('super_admin');
  const rows = await db.rpc<any[]>(admin, 'estimate_defaults');
  base = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  limits = Object.fromEntries(rows.map((r) => [r.key, r]));
});

/** The estimate as the page makes it without a soil report: footings or a raft, or piles on the assumed soil friction. */
function estimate(floors: number, units: number, unitArea: number, bedrooms: number, washrooms: number, groundUse: string) {
  const raw: Inputs = {
    ...base, floors, units, unitArea, bedrooms, washrooms, groundUse, landUnit: 'katha',
    plotKatha: Math.ceil((units * unitArea) / 0.625 / 720), withLift: floors >= 6 ? 'yes' : 'no', // a real building of 6 floors or more has one
    // The benchmark is the full cost with finishes: tiles have been their own tick since step 5, so they are ticked too.
    withFinishes: true, withTiles: true, withElectrical: true, withWater: true, withBoundary: true,
    // Combined round (2026-12-21, owner's answer): the benchmark keeps the old piling rule ("Automatic"), and paint,
    // doors, water tanks and the septic tank, which came with the finishes and the water before, have their own ticks.
    withPiling: 'auto', withPaint: true, withDoors: true, withWaterTank: true, withSeptic: true,
  };
  expect(checkInputs(raw, limits)).toEqual({});
  const fitted = fitSpace(raw, false);
  const c = chooseFoundation(fitted, { plan: null, soil: null, report: false });
  return { r: calculateEstimate(c.inputs), piles: c.source === 'assumedPiles', source: c.source, outer: outerWall(c.inputs) };
}

describe('the estimate against published planning figures', () => {
  it('keeps at least 85% of the values in the usual ranges, and every building but one slim tower has a foundation', () => {
    let inside = 0; let checks = 0;
    // Cost a sq ft is reported, never counted (the owner, 20 Dec 2026: quantities are the main output; real rates come later).
    let costInside = 0; let costChecks = 0; const costOutside: string[] = [];
    const outside: string[] = [];
    for (const floors of [1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 15]) {
      for (const [units, area, bed, bath] of [[1, 1200, 2, 2], [2, 1500, 3, 3], [4, 1100, 3, 2], [1, 2500, 4, 4], [3, 1250, 3, 3]]) {
        for (const ground of ['flats', 'parking', 'house']) {
          if ((ground === 'parking' && floors < 4) || (ground === 'house' && floors > 6)) continue;
          const { r, piles, source, outer } = estimate(floors, units, area, bed, bath, ground);
          // 15 floors of one 1200 sq ft flat: even 80 ft piles on the assumed soil do not fit under it (the owner's
          // decision of 2026-12-15: no foundation, the total marked incomplete). Its figures leave out the foundation,
          // so they are not compared with the ranges.
          // The same tower with parking below joined it in step 5 (owner's decision of 2026-12-15): with 250 mm outer
          // walls it is heavy enough that the assumed piles no longer fit (they still did with 127 mm walls).
          // Changed 2026-12-18: both towers had no foundation. Now, when no usual pile fits, wider piles, longer piles
          // and a pile raft are tried in turn (the owner's order); the 10% gone from the load and the group efficiency
          // acting on the clay friction only help too. Both stand on 80 piles of 406 mm, 27.4 m long (the longer
          // piles), 3 widths apart. They stay out of the pool, so the share still compares with the earlier steps.
          if (floors === 15 && units === 1 && area === 1200 && (ground === 'flats' || ground === 'parking')) {
            const p = r.quantities.foundation.pile!;
            // 2026-12-18 BNBC loads: the flats tower is heavier (finishes 1.5 kN/m², the roof's live load), so its
            // 80 piles of 406 mm no longer fit under separate caps; it stands on a pile raft of 51 piles of 508 mm.
            // 2026-12-18 sanity grid: the parking tower too is on a pile raft (50 piles of 508 mm), the cheaper of
            // that and its 80 piles of 406 mm under separate caps.
            // 2026-12-20 (the owner's order: piles past 27.4 m, the last sample reading taken to go on, and one shared
            // core whose walls replace brick walls): 52 piles of 508 mm, 30.5 m long, under the flats tower, and 54 of
            // 457 mm, 33.5 m long, under the parking one, the cheapest pile rafts that fit.
            // Combined round (2026-12-21): with the lintels (heavier than the bricks they replace) the parking tower's
            // cheapest pile raft that fits is 51 piles of 508 mm, 30.5 m long (was 54 of 457 mm, 33.5 m).
            expect([source, p.count, p.width, p.length]).toEqual(ground === 'flats' ? ['assumedPiles', 52, 0.508, 30.5] : ['assumedPiles', 51, 0.508, 30.5]);
            expect(r.volumes.concrete.cap).toBeGreaterThan(0);
            expect(costName(r, 'en', source).startsWith('Incomplete')).toBe(false);
            expect(notIncluded(r, 'en', source).startsWith(NO_FOUNDATION.en)).toBe(false);
            continue;
          }
          expect(source, `${floors} floors, ${units} × ${area} ${ground}`).not.toBe('none');
          expect(r.volumes.concrete.cap, `${floors} floors, ${units} × ${area}: no foundation`).toBeGreaterThan(0);
          const per: Record<string, number> = perSqft(r);
          for (const [k, v] of Object.entries(per)) {
            // The brick limit follows the outer wall thickness, as in the estimate's own check (step 5).
            const [lo, hi] = RANGE(piles, outer)[k];
            if (k === 'cost') {
              costChecks += 1;
              if (v >= lo && v <= hi) costInside += 1;
              else costOutside.push(`${floors} floors ${units} × ${area} ${ground}: cost ${v.toFixed(0)} (${lo} to ${hi})`);
              continue;
            }
            checks += 1;
            if (v >= lo && v <= hi) inside += 1;
            else outside.push(`${floors} floors ${units} × ${area} ${ground}: ${k} ${v.toFixed(2)}`);
          }
        }
      }
    }
    // npm run verify reads the share from this file and compares it with the floor in docs/progress.md.
    // The share is of the quantity checks only (steel, cement, bricks, chips); the cost is a warning beside it.
    if (process.env.BENCHMARK_OUT) writeFileSync(process.env.BENCHMARK_OUT, JSON.stringify({ inside, checks, share: inside / checks, costInside, costChecks, costOutside }));
    expect(inside / checks, outside.join('\n')).toBeGreaterThanOrEqual(0.85);
  }, 120_000);

  it('gives every benchmark building a foundation: footings, a raft, piles or a pile raft (owner, 2026-12-18)', () => {
    const without: string[] = [];
    const kinds = new Set<string>();
    for (const floors of [1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 15]) {
      for (const [units, area, bed, bath] of [[1, 1200, 2, 2], [2, 1500, 3, 3], [4, 1100, 3, 2], [1, 2500, 4, 4], [3, 1250, 3, 3]]) {
        for (const ground of ['flats', 'parking', 'house']) {
          if ((ground === 'parking' && floors < 4) || (ground === 'house' && floors > 6)) continue;
          const { r, source } = estimate(floors, units, area, bed, bath, ground);
          kinds.add(source);
          if (source === 'none' || !(r.volumes.concrete.cap > 0)) without.push(`${floors} floors, ${units} × ${area} ${ground}`);
        }
      }
    }
    expect(without).toEqual([]);
    expect([...kinds].every((k) => ['footing', 'raft', 'assumedPiles'].includes(k)), [...kinds].join(', ')).toBe(true);
  }, 120_000);

  it('a typical building sits in every range', () => {
    // 2 flats of 1,500 sq ft a floor: on footings or a raft up to 5 floors, on piles at 10.
    for (const floors of [2, 3, 5, 10]) {
      const { r, piles } = estimate(floors, 2, 1500, 3, 3, 'flats');
      const sqft = r.volumes.area.sqft;
      const [lo, hi] = RANGE(piles).cost;
      expect(r.cost.total / sqft).toBeGreaterThanOrEqual(lo);
      expect(r.cost.total / sqft).toBeLessThanOrEqual(hi);
      expect(r.quantities.total.steel / sqft).toBeGreaterThanOrEqual(RANGE(piles).steel[0]);
      expect(r.quantities.total.steel / sqft).toBeLessThanOrEqual(RANGE(piles).steel[1]);
    }
  });

  it('the estimate checks itself against the same ranges, and says why a figure may be off', () => {
    const { r } = estimate(5, 2, 1500, 3, 3, 'flats');
    // Combined round (2026-12-21): paint and doors have their own ticks, and the cost check needs them on.
    const i = { ...base, floors: 5, units: 2, unitArea: 1500, withFinishes: true, withElectrical: true, withWater: true, withPaint: true, withDoors: true };
    const checks = selfChecks(i, r);
    // The soling and parapet bricks are shown on their own lines, outside the wall-brick range (step 5).
    expect(checks.map((c) => c.id)).toEqual(['steel', 'cement', 'bricks', 'solingBricks', 'parapetBricks', 'cost']);
    for (const c of checks.filter((x) => !['solingBricks', 'parapetBricks'].includes(x.id))) {
      const v = perSqft(r)[c.id as keyof ReturnType<typeof perSqft>];
      const [lo, hi] = USUAL(false, outerWall(i))[c.id as 'steel'];
      expect(c.state).toBe(v < lo ? 'low' : v > hi ? 'high' : 'ok');
      expect(Boolean(c.why)).toBe(c.state !== 'ok');
    }
    // Without finishing the cost is not comparable, so it is not checked (combined round: paint is its own tick).
    expect(selfChecks({ ...i, withPaint: false }, r).map((c) => c.id)).not.toContain('cost');
    // On piles, a large pile share is pointed out with the load test.
    const tall = estimate(10, 4, 1100, 3, 2, 'parking');
    const piles = selfChecks({ ...base, floors: 10 }, tall.r).find((c) => c.id === 'piles')!;
    expect(piles).toBeTruthy();
    expect(piles.state).toBe(tall.r.cost.piles / tall.r.cost.total > 0.3 ? 'high' : 'ok');
  });

  it('a bigger building takes longer, floor by floor, but not years more than usual', () => {
    const days = (floors: number) => estimate(floors, 2, 1500, 3, 3, floors >= 4 ? 'parking' : 'flats').r.labour;
    const [three, five, ten, fifteen] = [3, 5, 10, 15].map(days);
    expect(three.elapsedDays).toBeLessThan(five.elapsedDays);
    expect(five.elapsedDays).toBeLessThan(ten.elapsedDays);
    expect(ten.elapsedDays).toBeLessThan(fifteen.elapsedDays);
    // Working days: a 10-floor building in about 1.5 to 3 years, never more than the days of work added up.
    // The lower limit was 350 until 2026-12-15. Piles on the assumed soil (section 16) are fewer, 84 instead of 116 on
    // one rig, so piling takes 32 days less and the building 341 working days instead of 378 (the owner lowered it to 330).
    // [DECIDE] Finishing after the structure is only 41 days, and 10 floors take 341 working days: check both against
    // real projects later.
    expect(ten.elapsedDays).toBeGreaterThan(330);
    expect(ten.elapsedDays).toBeLessThan(800);
    for (const l of [three, five, ten, fifteen]) expect(l.elapsedDays).toBeLessThanOrEqual(l.totalDays);
  });

});

/**
 * Cases added after step 9 of the estimate plan. They are kept apart from the 85% pool above, so that share still
 * compares with the earlier steps: one room and a soil-driven design are not the frame buildings the published ranges
 * are for.
 */
describe('cases added after step 9', () => {
  it('a 100 sq ft room with an RCC roof is near the plan\'s hand price (14.5): ±15% of ৳2,33,332, no piles, no stair', () => {
    const raw: Inputs = { ...base, buildingType: 'room', floors: 1, units: 1, unitArea: 100, plotKatha: 1,
      withRoof: true, withFinishes: true, withDoors: true, withPaint: false, withTiles: false, withElectrical: false };
    expect(checkInputs(raw, limits)).toEqual({});
    const c = chooseFoundation(fitSpace(raw, false), { plan: null, soil: null, report: false });
    const r = calculateEstimate(c.inputs);
    expect(c.source).toBe('strip');
    expect(r.cost.total).toBeGreaterThan(233332 * 0.85);
    expect(r.cost.total).toBeLessThan(233332 * 1.15);
    expect([r.volumes.concrete.pile, r.volumes.concrete.stair, r.quantities.frame.ground]).toEqual([0, 0, null]);
  });

  it('a 2-floor house of 1,000 sq ft a floor stands on the ground, without piles or a lift', () => {
    const { r, source, outer } = estimate(2, 1, 1000, 3, 3, 'house');
    expect(['footing', 'raft']).toContain(source);
    expect(r.volumes.concrete.pile).toBe(0);
    expect(r.cost.works.rows.map((w) => w.id)).not.toContain('lift');
    // Its figures against the published ranges, written down (not asserted): until 2026-12-17 its footings' own weight
    // was counted in the load that sized them, so they covered 57% of the ground and it went on a raft at about
    // ৳3,007 a sq ft. Without that double count (design.ts carriedWeight) it is on separate footings: see the next test.
    const per = perSqft(r);
    expect(per.cost).toBeGreaterThan(0);
    expect(outer).toBe(0.25);
  });

  it('the 2-floor house: about 30-40 kN/m² on its footprint, separate footings on 100 kN/m², combined footings before a raft', () => {
    const { r, source, outer } = estimate(2, 1, 1000, 3, 3, 'house');
    const raw: Inputs = { ...base, floors: 2, units: 1, unitArea: 1000, bedrooms: 3, washrooms: 3, groundUse: 'house', landUnit: 'katha',
      plotKatha: 3, withLift: 'no', withFinishes: true, withTiles: true, withElectrical: true, withWater: true, withBoundary: true,
      // The same switches as estimate() above (combined round, 2026-12-21).
      withPiling: 'auto', withPaint: true, withDoors: true, withWaterTank: true, withSeptic: true };
    const on = (extra: Inputs) => chooseFoundation(fitSpace({ ...raw, ...extra }, false), { plan: null, soil: null, report: false });
    const c = on({});
    expect(calculateEstimate(c.inputs).cost.total).toBeCloseTo(r.cost.total, 0);
    const i = c.inputs;
    const g = columnGrid(i);
    // The load the columns bring down, without the footings' own weight: 30 to 40 kN/m² of footprint for 2 floors.
    const kPa = (carriedWeight(i, r) + floorLoad(i, r)) / g.footprintM2;
    expect(kPa).toBeGreaterThan(30);
    expect(kPa).toBeLessThan(40);
    // The outer walls are 250 mm, the inner ones 127 mm, and stop at the slab: the outer part where the beams are is
    // taken off the load only (the bricks are still counted there in the cost, as the field says).
    expect([outer, i.wallThickness]).toEqual([0.25, 0.127]);
    expect(r.volumes.wallInBeams).toBeGreaterThan(0);
    // Separate footings on the assumed 100 kN/m², covering under half the ground (RAFT.share unchanged).
    expect([source, i.soilBearing]).toEqual(['footing', 100]);
    const f = footingDetail(i)!;
    // 2026-12-18 BNBC loads: combined footings now, not separate ones. The service load grew (finishes 1.5 kN/m², the
    // roof's 1.5 kN/m² live load, counted once: the roof is not one of the floors in area.m2), so separate footings
    // would leave too little gap between them.
    expect([f.raft, f.combined]).toEqual([undefined, true]);
    const share = f.groups.reduce((s, x) => s + x.caps * x.a * x.b, 0) / (g.lengthM * g.widthM);
    expect(share).toBeLessThan(RAFT.share);
    // Cement and chips are in the published ranges.
    // 2026-12-18 BNBC loads: steel was in its range too; on combined footings it is just above it (about 5.06 kg a
    // sq ft, range 3 to 5). KNOWN ISSUE, the range is not changed: when steel comes back into it, this fails on purpose.
    const per = perSqft(r);
    const range = RANGE(false, outer);
    expect(per.steel).toBeGreaterThan(range.steel[1]);
    for (const k of ['cement', 'chips'] as const) {
      expect(per[k], k).toBeGreaterThanOrEqual(range[k][0]);
      expect(per[k], k).toBeLessThanOrEqual(range[k][1]);
    }
    // KNOWN ISSUE (2026-12-17, not hidden, the ranges are not changed): bricks and cost are ABOVE the published ranges
    // for this house, about 15.3 bricks a sq ft (range 6 to 14 with 250 mm outer walls) and about ৳2,644 a sq ft (range
    // ৳1,800 to ৳2,400 on the ground). A small house has much wall for its floor, and the boundary wall, water and wiring
    // are all counted. When either comes into its range, this test fails on purpose: then look again and update it.
    expect(per.bricks).toBeGreaterThan(range.bricks[1]);
    expect(per.cost).toBeGreaterThan(range.cost[1]);
    // Cheaper than the raft it had before.
    const raft = on({ foundationType: 'mat' });
    expect(footingDetail(raft.inputs)?.raft).toBe(true);
    expect(per.cost).toBeLessThan(perSqft(calculateEstimate(raft.inputs)).cost);
    // On weaker soil: separate footings would not fit or would cover over half the ground, so one long footing under
    // each line of columns comes first (95 to 50 kN/m²), then the raft when those would leave too little gap or cover
    // over 75% (45 and 40), then piles.
    const kindOn = (q: number) => { const d = footingDetail(on({ soilBearing: q }).inputs); return d?.raft ? 'raft' : d?.combined ? 'combined' : d ? 'footing' : 'none'; };
    // 2026-12-18 BNBC loads: each step one kind heavier (combined from 100, the raft from 50), as the service load grew.
    expect([100, 80, 50, 45].map(kindOn)).toEqual(['combined', 'combined', 'raft', 'raft']);
    const combined = on({ soilBearing: 80 });
    expect(combined.why.en).toMatch(/^Combined footings/);
    expect(perSqft(calculateEstimate(combined.inputs)).cost).toBeLessThan(perSqft(calculateEstimate(on({ soilBearing: 45 }).inputs)).cost);
  });

  it('the foundation load (2026-12-17): pile caps stay in, footings drop out, no 10% on top, the water tank added', () => {
    const raw: Inputs = { ...base, floors: 2, units: 1, unitArea: 1000, bedrooms: 3, washrooms: 3, groundUse: 'house', landUnit: 'katha',
      plotKatha: 3, withLift: 'no', withFinishes: true, withTiles: true, withElectrical: true, withWater: true, withBoundary: true };
    const fitted = fitSpace(raw, false);
    // frameOnly's passes size the columns only: the foundation is the same kind after 1 pass as after 3.
    const kind = (i: Inputs) => { const d = footingDetail({ ...fitted, ...i }); return d?.raft ? 'raft' : d?.combined ? 'combined' : d ? 'footing' : 'none'; };
    const one = frameOnly(fitted, true, true, 1);
    const three = frameOnly(fitted, true, true, 3);
    // 2026-12-18 BNBC loads: combined footings, not separate ones (the service load grew; see the 2-floor house above).
    expect(kind(one)).toBe('combined');
    expect(kind(three)).toBe(kind(one));
    // The concrete under the columns does not change the load: with or without it, the same.
    const i = { ...fitted, ...three };
    const r = calculateEstimate(i);
    expect(carriedWeight(i, r)).toBeCloseTo(carriedWeight({ ...i, capConcrete: 0 }, calculateEstimate({ ...i, capConcrete: 0 })), 6);
    // With piles the caps are on the piles, so their weight stays in the load: 24 kN a m³.
    const piled = { ...i, pileCount: 24, capConcrete: 20 };
    const rp = calculateEstimate(piled);
    expect(carriedWeight(piled, rp) - carriedWeight({ ...piled, capConcrete: 0 }, calculateEstimate({ ...piled, capConcrete: 0 }))).toBeCloseTo(20 * 24, 6);
    // The load is the weight, the floors' people and finishes and the water tank, with no 10% on top. The tank is
    // 10 kN a home unless the engineer enters it: this house has 2 homes (the house below and one flat).
    const d = preliminaryDesign(i, r, null, i.pileDia);
    expect(tankLoad(i)).toBe(TANK.perHome * 2);
    expect(d.load).toBeCloseTo(carriedWeight(i, r) + floorLoad(i, r) + 20, 6);
    expect(tankLoad({ ...i, waterTankLoad: 55 })).toBe(55);
  });

  it('the plan\'s example soil (15.1) drives the design: water, soft top, the pile tip and the report\'s own length', () => {
    const doc = DOC_WITH_CONCLUSION;
    expect(designWater(doc)?.depth).toBe(1.07);
    expect(bearingAt(doc, 1.5)?.bearing).toBe(6);
    expect(bearingLayer(doc)).toMatchObject({ top: 18.3, tip: 19.8, borehole: 'BH-3' });
    expect(pileLengthsFrom(doc)).toEqual([19.8, 21.3, 24.4]);
    expect(soilFlags(doc).map((f) => f.id)).toEqual(['water', 'waterMismatch', 'softTop', 'spread', 'notChecked']);
    // A 10-floor building on it: soft ground at 1.5 m, too heavy for footings, so piles.
    // Piling "Automatic": this report has no pile values, so it does not force piles (2026-12-21, owner's decision 2).
    const raw: Inputs = { ...base, floors: 10, units: 2, unitArea: 1500, bedrooms: 3, washrooms: 3, plotKatha: 10, withLift: 'yes', withPiling: 'auto' };
    const soil = shallowSoil(doc.boreholes, 6)!;
    const ten = chooseFoundation({ ...fitSpace(raw, false), soilBearing: soil.bearing }, { plan: null, soil, report: true, deeper: footingDepths(doc) });
    expect(ten.kind).toBe('pile');
    // A small room on it gets the strip footing with the warning that the soil cannot carry it.
    const room = chooseFoundation(fitSpace({ ...base, buildingType: 'room', floors: 1, units: 1, unitArea: 100, plotKatha: 1 }, false),
      { plan: null, soil: null, report: true, strip: bearingAt(doc, STRIP.dig) });
    expect(room.warn!.en).toMatch(/will not do on this soil/);
  });
});
