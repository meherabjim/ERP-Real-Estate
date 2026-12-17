// A 1-floor building uses the ground floor's own number of flats (the owner's decision of 2026-12-17).
//
// Found by estimate-random ("more of something never makes the building cheaper", seed 7, after the waterTankLoad
// field shifted its random draws): 20 flats a floor, 7 on the ground floor, load-bearing walls. At 1 floor the ground
// floor took the 20 flats of a typical floor, at 2 floors its own 7, so the second floor made the walls under it,
// and the brick strip footing, smaller: the building got cheaper. The exact input is kept in
// random-one-floor-ground-flats.json so it cannot come back.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { calculateEstimate, groundHomes, homeCount, type Inputs } from '../src/estimator/calc';
import { FIELDS } from '../src/estimator/fields';

const found: Inputs = JSON.parse(readFileSync(new URL('./random-one-floor-ground-flats.json', import.meta.url), 'utf-8'));
const defaults = (): Inputs => Object.fromEntries(FIELDS.map((f) => [f.key, f.value]));

describe('one floor with another number of flats on the ground floor', () => {
  it('the input estimate-random found: a second floor never makes the building cheaper', () => {
    expect([found.floors, found.units, found.groundUnits, found.groundUse]).toEqual([1, 20, 7, 'flats']);
    const one = calculateEstimate(found);
    const two = calculateEstimate({ ...found, floors: 2 });
    expect(two.cost.total).toBeGreaterThanOrEqual(one.cost.total);
    // The brick strip footing is under the same ground floor (7 flats) either way.
    expect(two.volumes.strip?.length).toBeCloseTo(one.volumes.strip!.length, 6);
  });

  it('a 1-floor building has the ground floor\'s flats; left empty, the flats per floor', () => {
    const i: Inputs = { ...defaults(), floors: 1, units: 4, unitArea: 900, groundUse: 'flats', groundUnits: 2 };
    expect([groundHomes(i), homeCount(i)]).toEqual([2, 2]);
    expect(homeCount({ ...i, groundUnits: null })).toBe(4);
    // Two larger flats have fewer room walls than four smaller ones on the same floor.
    expect(calculateEstimate(i).volumes.wall).toBeLessThan(calculateEstimate({ ...i, groundUnits: null }).volumes.wall);
  });
});
