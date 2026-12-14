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
import { calculateEstimate, type Inputs } from '../src/estimator/calc';
import { assumedPileChoices, frameOnly, planFromReport } from '../src/estimator/design';
import { checkInputs, type Limits } from '../src/estimator/inputs';
import { perSqft, selfChecks, USUAL } from '../src/estimator/selfCheck';
import { fitSpace } from '../src/estimator/space';
import { TestDb } from './helpers';

// The same ranges the estimate checks itself against (src/estimator/selfCheck.ts).
const RANGE = (piles: boolean): Record<string, [number, number]> => USUAL(piles);

let base: Inputs;
let limits: Limits;
beforeAll(async () => {
  const db = await TestDb.create();
  const admin = await db.user('super_admin');
  const rows = await db.rpc<any[]>(admin, 'estimate_defaults');
  base = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  limits = Object.fromEntries(rows.map((r) => [r.key, r]));
});

/** The estimate as the page makes it without a soil report, with a rough pile estimate above 5 floors. */
function estimate(floors: number, units: number, unitArea: number, bedrooms: number, washrooms: number, groundUse: string) {
  const raw: Inputs = {
    ...base, floors, units, unitArea, bedrooms, washrooms, groundUse, landUnit: 'katha',
    plotKatha: Math.ceil((units * unitArea) / 0.625 / 720), pileWithoutTest: floors > 5, withLift: floors >= 6 ? 'yes' : 'no', // a real building of 6 floors or more has one
    withFinishes: true, withElectrical: true, withWater: true, withBoundary: true,
  };
  expect(checkInputs(raw, limits)).toEqual({});
  const fitted = fitSpace(raw, false);
  const planned = fitted.pileWithoutTest ? planFromReport(fitted, assumedPileChoices(fitted)) : null;
  const inputs = { ...fitted, ...(planned ? planned.patch : frameOnly(fitted)) };
  return { r: calculateEstimate(inputs), piles: Boolean(planned) };
}

describe('the estimate against published planning figures', () => {
  it('keeps at least 85% of the values in the usual ranges, and every building has a foundation', () => {
    let inside = 0; let checks = 0;
    const outside: string[] = [];
    for (const floors of [1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 15]) {
      for (const [units, area, bed, bath] of [[1, 1200, 2, 2], [2, 1500, 3, 3], [4, 1100, 3, 2], [1, 2500, 4, 4], [3, 1250, 3, 3]]) {
        for (const ground of ['flats', 'parking', 'house']) {
          if ((ground === 'parking' && floors < 4) || (ground === 'house' && floors > 6)) continue;
          const { r, piles } = estimate(floors, units, area, bed, bath, ground);
          expect(r.volumes.concrete.cap, `${floors} floors, ${units} × ${area}: no foundation`).toBeGreaterThan(0);
          const per: Record<string, number> = perSqft(r);
          for (const [k, v] of Object.entries(per)) {
            const [lo, hi] = RANGE(piles)[k];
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
    expect(checks.map((c) => c.id)).toEqual(['steel', 'cement', 'bricks', 'cost']);
    for (const c of checks) {
      const v = perSqft(r)[c.id as keyof ReturnType<typeof perSqft>];
      const [lo, hi] = USUAL(false)[c.id as 'steel'];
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
    expect(ten.elapsedDays).toBeGreaterThan(350);
    expect(ten.elapsedDays).toBeLessThan(800);
    for (const l of [three, five, ten, fifteen]) expect(l.elapsedDays).toBeLessThanOrEqual(l.totalDays);
  });

});
