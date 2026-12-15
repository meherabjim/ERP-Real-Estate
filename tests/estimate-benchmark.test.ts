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
import { calculateEstimate, outerWall, type Inputs } from '../src/estimator/calc';
import { chooseFoundation } from '../src/estimator/design';
import { checkInputs, type Limits } from '../src/estimator/inputs';
import { perSqft, selfChecks, USUAL } from '../src/estimator/selfCheck';
import { costName, NO_FOUNDATION, notIncluded } from '../src/estimator/tables';
import { fitSpace } from '../src/estimator/space';
import { TestDb } from './helpers';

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
