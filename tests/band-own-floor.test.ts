// The random check (estimate-random.test.ts, "more of something never makes the building cheaper") found on 2026-12-21
// a load-bearing building whose total dropped when its wall length went from 0 to 2,500 m: the RCC band of the upper
// floor, where openings and lintels fill the whole wall, was taken out of the ground floor's brickwork. A band now takes
// the place of its own floor's brickwork only. The case is kept in random-band-own-floor.json so it cannot come back.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { calculateEstimate, type Inputs } from '../src/estimator/calc';

const found: Inputs = JSON.parse(readFileSync(new URL('./random-band-own-floor.json', import.meta.url), 'utf-8'));

describe('the RCC band replaces its own floor\'s brickwork only (2026-12-21)', () => {
  it('more wall never makes this building cheaper, and the ground floor keeps its brick wall', () => {
    expect([found.structure, found.wallLength, found.groundUse]).toEqual(['loadBearing', 0, 'parking']);
    const before = calculateEstimate(found);
    const after = calculateEstimate({ ...found, wallLength: 2500 });
    expect(after.cost.total).toBeGreaterThan(before.cost.total);
    // The parking floor's brick wall (its guard room) is the same in both: the upper floor's band has no brick to take.
    expect(after.volumes.wall).toBeCloseTo(before.volumes.wall, 9);
    expect(before.volumes.wall).toBeGreaterThan(0);
    expect(after.quantities.total.bricks).toBeGreaterThanOrEqual(before.quantities.total.bricks);
  });
});
