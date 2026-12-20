/**
 * The owner's orders of 2026-12-20: one shared core (lifts in one bank, the stairs against it, shared walls counted
 * once), the core walls taking the place of brick walls, larger and longer bored piles on the assumed soil, the pile
 * caps' split found by halving (the same answer as trying every load in turn), and the engineer's mark when a
 * high-rise building's steel is above 7 kg a sq ft.
 */
import { describe, expect, it } from 'vitest';
import { coreM3, FRAME, stairShaft } from '../src/estimator/bars';
import { calculateEstimate, type Inputs } from '../src/estimator/calc';
import { assumedPileChoices, extraPileChoices, LARGE_PILES, PILE_CHOICES } from '../src/estimator/design';
import { FIELDS } from '../src/estimator/fields';
import { columnPiles, groupFactor, pilesPerColumn } from '../src/estimator/piling';
import { CORE_STEEL_VERIFY, selfChecks } from '../src/estimator/selfCheck';
import { OLD_SCOPE } from './helpers';

const base: Inputs = { ...Object.fromEntries(FIELDS.map((f) => [f.key, f.value])), rateBoredPile: 1800, ...OLD_SCOPE };

describe('one shared core', () => {
  it('counts the wall between two lifts, and between a lift and a stair, once', () => {
    const t = 0.25; const h = 3;
    const one = coreM3(h, 20, t, 1, 0);
    // One lift alone: its four walls on the centre line, less the door.
    expect(one.length).toBeCloseTo(2 * (2.1 + t + 2.4 + t) - 1.1, 9);
    // Two lifts side by side: twice one lift, less the one wall (2.4 m inside + t) they share.
    expect(coreM3(h, 20, t, 2, 0).length).toBeCloseTo(2 * one.length - (2.4 + t), 9);
    // A stair alone, and against the bank: one wall shared with the lifts.
    const s = stairShaft(h);
    const stair = 2 * (s.across + t + s.along + t) - FRAME.lift.door;
    expect(coreM3(h, 20, t, 0, 1).length).toBeCloseTo(stair, 9);
    expect(coreM3(h, 20, t, 2, 1).length).toBeCloseTo(2 * one.length - (2.4 + t) + stair - (2.4 + t), 9);
    // Two stairs, one at each end of the bank; a third has no lift wall left to share.
    expect(coreM3(h, 20, t, 2, 3).length).toBeCloseTo(2 * one.length - (2.4 + t) + 3 * stair - 2 * (2.4 + t), 9);
    // The concrete: the walls for the floor, and the lift pit shared over the floors (lift walls only).
    const c = coreM3(h, 20, t, 2, 1);
    const lifts = 2 * one.length - (2.4 + t);
    expect(c.m3).toBeCloseTo(c.length * t * h + (lifts * t * FRAME.lift.pit) / 20, 9);
  });

  it('leaves out the inner brick wall the core walls stand in, never more than the inner walls', () => {
    const i: Inputs = { ...base, floors: 8, units: 2, unitArea: 1200, withLift: 'yes' };
    const withLift = calculateEstimate(i);
    const noLift = calculateEstimate({ ...i, withLift: 'no' });
    const core = coreM3(i.columnHeight, 8, FRAME.lift.wall, 1, 0).length;
    // The same rooms: the walls differ by the core's length a floor, at the inner wall's thickness and clear height.
    const height = Math.min(i.wallHeight, i.columnHeight - i.slabThickness);
    const solid = { ...i, openingArea: 0, wallUnderBeam: 0 };
    const a = calculateEstimate({ ...solid, withLift: 'yes' }).volumes.wall;
    const b = calculateEstimate({ ...solid, withLift: 'no' }).volumes.wall;
    expect(b - a).toBeCloseTo(8 * core * height * i.wallThickness, 6);
    expect(withLift.volumes.wall).toBeLessThan(noLift.volumes.wall);
    // A floor with almost no inner walls loses at most those.
    const tiny = calculateEstimate({ ...solid, units: 1, unitArea: 300, bedrooms: 0, washrooms: 0, kitchens: 0, balconies: 0, withLift: 'yes' });
    expect(tiny.volumes.wall).toBeGreaterThanOrEqual(0);
  });
});

describe('the piles under each column', () => {
  it('splits the piles exactly as trying every load in turn did', () => {
    for (const share of [0, 0.1, 0.35, 0.8, 1]) {
      for (const [corners, edges, inner] of [[4, 0, 0], [4, 2, 0], [4, 4, 1], [4, 10, 6], [4, 40, 100]]) {
        const g = { corners, edges, inner };
        const sum = (c: ReturnType<typeof pilesPerColumn>) => corners * c.corner + edges * c.edge + inner * c.inner;
        for (let total = 2 * (corners + edges + inner); total < 2 * (corners + edges + inner) + 600; total += 3) {
          // The old search, written out: every load where a column gets one more pile, in order, until too many.
          let old = pilesPerColumn(0, share);
          const steps = [...new Set(Array.from({ length: total }, (_, m) => { const k = (m + 1) * groupFactor(m + 1, share); return [k, k / 2, k / 4]; }).flat())].sort((x, y) => x - y);
          for (const r of steps) { const c = pilesPerColumn(r, share); if (sum(c) > total) break; old = c; }
          expect(columnPiles(total, share, g), `${share} ${corners}/${edges}/${inner} ${total}`).toEqual(old);
        }
      }
    }
  });
});

describe('larger and longer piles on the assumed soil', () => {
  it('tries 900, 1,000 and 1,200 mm piles last, at every length, and lengths past 27.4 m', () => {
    const extra = extraPileChoices(36.58);
    expect(LARGE_PILES).toEqual([0.9, 1.0, 1.2]);
    const large = extra.filter((c) => c.stage === 3);
    expect([...new Set(large.map((c) => c.pileDia))]).toEqual(LARGE_PILES);
    expect(Math.max(...extra.map((c) => c.pileLength))).toBe(36.6);
    expect(extra.filter((c) => c.stage === 2).map((c) => c.pileLength)).toContain(30.5);
    // Every one of them gets a value on the assumed soil, past the readings too.
    const all = assumedPileChoices(base);
    expect(all).toHaveLength(PILE_CHOICES.length + extra.length);
    for (const c of all) expect(c.capacity?.design_kn, `${c.pileDia} x ${c.pileLength}`).toBeGreaterThan(0);
    // A wider pile carries more, and so does a longer one.
    const kn = (d: number, l: number) => all.find((c) => c.pileDia === d && c.pileLength === l)!.capacity!.design_kn as number;
    expect(kn(1.2, 36.6)).toBeGreaterThan(kn(0.9, 36.6));
    expect(kn(0.406, 36.6)).toBeGreaterThan(kn(0.406, 27.4));
  });
});

describe('steel in a high-rise building', () => {
  it('is marked for the engineer above 7 kg a sq ft', () => {
    expect(CORE_STEEL_VERIFY).toBe(7);
    // A slim tower: 20 floors of one 600 sq ft flat, its core a large share of the small floor.
    const check = (more: Inputs) => {
      const i: Inputs = { ...base, units: 1, withLift: 'yes', ...more };
      const r = calculateEstimate(i);
      return { per: r.quantities.total.steel / r.volumes.area.sqft, why: selfChecks(i, r).find((c) => c.id === 'steel')!.why?.[1] ?? '' };
    };
    const slim = check({ floors: 20, unitArea: 600, bedrooms: 2, washrooms: 1 });
    expect(slim.per).toBeGreaterThan(CORE_STEEL_VERIFY);
    expect(slim.why).toContain('[VERIFY with the engineer]');
    expect(slim.why).toContain('concrete core');
    // A high-rise building at or below 7 kg, and a building below 33 m, never get this mark.
    const wide = check({ floors: 12, units: 4, unitArea: 2500, bedrooms: 4, washrooms: 4 });
    expect(wide.per).toBeLessThanOrEqual(CORE_STEEL_VERIFY);
    expect(wide.why).not.toContain('concrete core');
    const low = check({ floors: 10, unitArea: 600, bedrooms: 2, washrooms: 1 });
    expect(low.why).not.toContain('concrete core');
  });
});
