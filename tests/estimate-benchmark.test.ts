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
import { beforeAll, describe, expect, it } from 'vitest';
import { calculateEstimate, outerWall, STRIP, type Inputs } from '../src/estimator/calc';
import { chooseFoundation, shallowSoil } from '../src/estimator/design';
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
  };
  expect(checkInputs(raw, limits)).toEqual({});
  const fitted = fitSpace(raw, false);
  const c = chooseFoundation(fitted, { plan: null, soil: null, report: false });
  return { r: calculateEstimate(c.inputs), piles: c.source === 'assumedPiles', source: c.source, outer: outerWall(c.inputs) };
}

describe('the estimate against published planning figures', () => {
  it('keeps at least 85% of the values in the usual ranges, and every building but one slim tower has a foundation', () => {
    let inside = 0; let checks = 0;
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
          if (floors === 15 && units === 1 && area === 1200 && (ground === 'flats' || ground === 'parking')) {
            expect([source, r.volumes.concrete.cap, r.volumes.concrete.pile]).toEqual(['none', 0, 0]);
            expect(costName(r, 'en', source)).toBe('Incomplete – no foundation: subtotal');
            expect(notIncluded(r, 'en', source).startsWith(NO_FOUNDATION.en)).toBe(true);
            continue;
          }
          expect(source, `${floors} floors, ${units} × ${area} ${ground}`).not.toBe('none');
          expect(r.volumes.concrete.cap, `${floors} floors, ${units} × ${area}: no foundation`).toBeGreaterThan(0);
          const per: Record<string, number> = perSqft(r);
          for (const [k, v] of Object.entries(per)) {
            // The brick limit follows the outer wall thickness, as in the estimate's own check (step 5).
            const [lo, hi] = RANGE(piles, outer)[k];
            checks += 1;
            if (v >= lo && v <= hi) inside += 1;
            else outside.push(`${floors} floors ${units} × ${area} ${ground}: ${k} ${v.toFixed(2)}`);
          }
        }
      }
    }
    expect(inside / checks, outside.join('\n')).toBeGreaterThanOrEqual(0.85);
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
    const i = { ...base, floors: 5, units: 2, unitArea: 1500, withFinishes: true, withElectrical: true, withWater: true };
    const checks = selfChecks(i, r);
    // The soling and parapet bricks are shown on their own lines, outside the wall-brick range (step 5).
    expect(checks.map((c) => c.id)).toEqual(['steel', 'cement', 'bricks', 'solingBricks', 'parapetBricks', 'cost']);
    for (const c of checks.filter((x) => !['solingBricks', 'parapetBricks'].includes(x.id))) {
      const v = perSqft(r)[c.id as keyof ReturnType<typeof perSqft>];
      const [lo, hi] = USUAL(false, outerWall(i))[c.id as 'steel'];
      expect(c.state).toBe(v < lo ? 'low' : v > hi ? 'high' : 'ok');
      expect(Boolean(c.why)).toBe(c.state !== 'ok');
    }
    // Without finishing the cost is not comparable, so it is not checked.
    expect(selfChecks({ ...i, withFinishes: false }, r).map((c) => c.id)).not.toContain('cost');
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
    // Its figures against the published ranges, written down (not asserted): with the 250 mm outer walls of step 5
    // its footings would cover 57% of the ground, so it is on a raft (over half, RAFT.share) and above the ranges:
    // about ৳3,007 a sq ft, 6.6 kg of steel, 0.61 bag of cement, 15.3 bricks, 1.94 cft of chips. With 127 mm outer
    // walls it stays on footings at about ৳2,620 a sq ft. [DECIDE with the engineer: the raft share or the wall.]
    const per = perSqft(r);
    expect(per.cost).toBeGreaterThan(0);
    expect(outer).toBe(0.25);
  });

  it('the plan\'s example soil (15.1) drives the design: water, soft top, the pile tip and the report\'s own length', () => {
    const doc = DOC_WITH_CONCLUSION;
    expect(designWater(doc)?.depth).toBe(1.07);
    expect(bearingAt(doc, 1.5)?.bearing).toBe(6);
    expect(bearingLayer(doc)).toMatchObject({ top: 18.3, tip: 19.8, borehole: 'BH-3' });
    expect(pileLengthsFrom(doc)).toEqual([19.8, 21.3, 24.4]);
    expect(soilFlags(doc).map((f) => f.id)).toEqual(['water', 'waterMismatch', 'softTop', 'spread', 'notChecked']);
    // A 10-floor building on it: soft ground at 1.5 m, too heavy for footings, so piles.
    const raw: Inputs = { ...base, floors: 10, units: 2, unitArea: 1500, bedrooms: 3, washrooms: 3, plotKatha: 10, withLift: 'yes' };
    const soil = shallowSoil(doc.boreholes, 6)!;
    const ten = chooseFoundation({ ...fitSpace(raw, false), soilBearing: soil.bearing }, { plan: null, soil, report: true, deeper: footingDepths(doc) });
    expect(ten.kind).toBe('pile');
    // A small room on it gets the strip footing with the warning that the soil cannot carry it.
    const room = chooseFoundation(fitSpace({ ...base, buildingType: 'room', floors: 1, units: 1, unitArea: 100, plotKatha: 1 }, false),
      { plan: null, soil: null, report: true, strip: bearingAt(doc, STRIP.dig) });
    expect(room.warn!.en).toMatch(/will not do on this soil/);
  });
});
