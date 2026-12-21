/**
 * The owner's orders of 2026-12-20, round 3:
 * - the "soil report needed below 27.4 m" note on assumed piles longer than the sample readings (item 5);
 * - the engineer's core fields: wall thickness and which shafts are concrete, defaults unchanged (item 6);
 * - the building-only cost per sq ft (item 7);
 * - the piling switch: strip footing for a small load-bearing job, an option on 2 floors, off without a report means
 *   "foundation not included" and an incomplete total, locked on when a report or a signed design needs piles (item 8).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { calculateEstimate, isLoadBearing, type Inputs } from '../src/estimator/calc';
import {
  chooseFoundation, deepPileNote, forFoundation, noFoundationNote, PILE_CHOICES, pilingSwitch, planFromReport, SAMPLE_DEPTH, sourceOf,
} from '../src/estimator/design';
import { FIELDS } from '../src/estimator/fields';
import { coreWallThickness, concreteStairs } from '../src/estimator/highRise';
import { columnGrid, spanOf } from '../src/estimator/piling';
import { SANITY_RANGES } from '../src/estimator/sanityRanges';
import { siteGuide } from '../src/estimator/siteGuide';
import { fitSpace, secondaryBeamFactor, sizedLengths } from '../src/estimator/space';
import type { Capacity } from '../src/estimator/strict';
import { buildingOnlyPerSqft, costName } from '../src/estimator/tables';
import { TestDb } from './helpers';

let base: Inputs;
beforeAll(async () => {
  const db = await TestDb.create();
  const admin = await db.user('super_admin');
  const rows = await db.rpc<any[]>(admin, 'estimate_defaults');
  base = { ...Object.fromEntries(rows.map((r) => [r.key, r.value])), landUnit: 'katha' };
});

const cap = (strict: number): Capacity => ({ complete: true, boreholes: 3, missing: [], strict_kn: strict, design_kn: strict, fs_used: 3, fs_stated: 3, load_tested: false,
  from_spt: true, spt_usual_kn: strict * 1.1, spt_bnbc_kn: strict, lowest_borehole: 'BH-2' });

/** As the page makes it: rooms fitted, then the foundation, with or without a soil report's piles. */
function build(more: Inputs, report = false) {
  const fitted = fitSpace({ ...base, withLift: Number(more.floors) >= 6 ? 'yes' : 'no', ...more }, false);
  const plan = report ? planFromReport(forFoundation(fitted), PILE_CHOICES.map((c) => ({ ...c, capacity: cap(c.pileDia * c.pileLength * 22) }))) : null;
  const choice = chooseFoundation(fitted, { plan, soil: null, report });
  return { fitted, choice, r: calculateEstimate(choice.inputs) };
}

describe('the database has the new inputs with the defaults that change nothing', () => {
  it('core fields and the piling switch', () => {
    expect(base.coreWallMm).toBeNull();
    expect(base.coreLiftWalls).toBe('yes');
    expect(base.coreStairWalls).toBe('auto');
    // Combined round (owner, 2026-12-21): piling is off by default.
    expect(base.withPiling).toBe('no');
    for (const key of ['coreWallMm', 'coreLiftWalls', 'coreStairWalls', 'withPiling']) expect(FIELDS.find((f) => f.key === key)?.source).toBe('engineer');
  });
});

describe('piles longer than the sample readings', () => {
  it('say "soil report needed below 27.4 m" only for assumed piles past the readings', () => {
    expect(SAMPLE_DEPTH).toBeCloseTo(27.432, 3);
    const deep = { pileWithoutTest: true, pileCount: 120, pileLength: 36.6 };
    expect(deepPileNote(deep)!.en).toContain('Approximate, soil report needed below 27.4 m');
    expect(deepPileNote(deep)!.en).toContain('36.6 m');
    expect(deepPileNote(deep)!.bn).not.toMatch(/[A-Za-z]/);
    // At the readings' end, from a real report, or with no piles: no note.
    expect(deepPileNote({ ...deep, pileLength: 27.4 })).toBeNull();
    expect(deepPileNote({ ...deep, pileWithoutTest: false })).toBeNull();
    expect(deepPileNote({ ...deep, pileCount: 0 })).toBeNull();
  });

  it('a 30-floor tower on assumed piles gets the note when its piles go past 27.4 m', () => {
    // Piling on "Automatic" (off by default since the combined round, 2026-12-21).
    const { choice } = build({ floors: 30, units: 4, unitArea: 1500, plotKatha: 20, withPiling: 'auto' });
    expect(choice.source).toBe('assumedPiles');
    const long = Number(choice.inputs.pileLength) > SAMPLE_DEPTH + 0.05;
    expect(deepPileNote(choice.inputs) !== null).toBe(long);
  });
});

describe('the engineer’s core fields', () => {
  it('keep the BNBC planning values when empty', () => {
    const i = { ...base, columnHeight: 3 };
    expect(coreWallThickness({ ...i, floors: 10 }, 0.2)).toBe(0.2);
    expect(coreWallThickness({ ...i, floors: 15 }, 0.2)).toBe(0.25);
    expect(coreWallThickness({ ...i, floors: 25 }, 0.2)).toBe(0.3);
    expect(coreWallThickness({ ...i, floors: 40 }, 0.2)).toBe(0.35);
    expect(coreWallThickness({ ...i, floors: 15, coreWallMm: 300 }, 0.2)).toBe(0.3);
    expect(coreWallThickness({ ...i, floors: 8, coreWallMm: 250 }, 0.2)).toBe(0.25);
  });

  it('change the core concrete only when the engineer changes them', () => {
    const tower = { floors: 20, units: 4, unitArea: 1200, plotKatha: 15, withLift: 'yes' };
    const before = build(tower).r;
    expect(build({ ...tower, coreWallMm: null, coreLiftWalls: 'yes', coreStairWalls: 'auto' }).r.cost.total).toBe(before.cost.total);
    expect(concreteStairs({ ...base, ...tower })).toBe(Number(base.stairCount));
    // Thicker walls: more core concrete; no stair walls or no lift walls: less.
    const fixed = build(tower).choice.inputs;
    const core = (more: Inputs) => calculateEstimate({ ...fixed, ...more }).volumes.concrete.liftWall;
    expect(core({ coreWallMm: 400 })).toBeGreaterThan(core({}));
    expect(core({ coreStairWalls: 'no' })).toBeLessThan(core({}));
    expect(core({ coreLiftWalls: 'no' })).toBeLessThan(core({}));
    expect(core({ coreLiftWalls: 'no', coreStairWalls: 'no' })).toBe(0);
    // A mid-rise building: stair walls only when asked for.
    const mid = build({ floors: 8, units: 2, unitArea: 1200, plotKatha: 6 }).choice.inputs;
    expect(concreteStairs(mid)).toBe(0);
    expect(calculateEstimate({ ...mid, coreStairWalls: 'yes' }).volumes.concrete.liftWall).toBeGreaterThan(calculateEstimate(mid).volumes.concrete.liftWall);
  });
});

describe('building-only cost per sq ft', () => {
  it('is the total less the boundary wall and the septic tank, over the built-up area', () => {
    const { r } = build({ floors: 6, units: 2, unitArea: 1200, plotKatha: 5, withBoundary: true, withWater: true });
    const site = r.cost.works.rows.filter((w) => w.id === 'boundary' || w.id === 'septic').reduce((a, w) => a + w.cost, 0);
    expect(site).toBeGreaterThan(0);
    expect(buildingOnlyPerSqft(r)!).toBeCloseTo((r.cost.total - site) / r.volumes.area.sqft, 6);
    expect(buildingOnlyPerSqft(r)!).toBeLessThan(r.cost.perSqft);
  });
});

describe('the piling switch', () => {
  it('a small 1-floor room: strip footing, no piles, no switch', () => {
    const { fitted, choice } = build({ buildingType: 'room', floors: 1, units: 1, unitArea: 100, plotKatha: 1 });
    expect(choice.source).toBe('strip');
    expect(pilingSwitch(fitted, choice.source).show).toBe(false);
    // Even 'yes' does not put a 1-floor room on piles.
    expect(build({ buildingType: 'room', floors: 1, units: 1, unitArea: 100, plotKatha: 1, withPiling: 'yes' }).choice.source).toBe('strip');
  });

  it('a small 2-floor job: strip footing by default, piles as an option', () => {
    const job = { buildingType: 'room', floors: 2, units: 1, unitArea: 300, plotKatha: 1 };
    const off = build(job);
    expect(off.choice.source).toBe('strip');
    expect(pilingSwitch(off.fitted, off.choice.source)).toEqual({ show: true, locked: null });
    const on = build({ ...job, withPiling: 'yes' });
    expect(isLoadBearing(on.fitted)).toBe(false);
    expect(on.choice.kind).toBe('pile');
    expect(on.r.quantities.foundation.pile).toBeTruthy();
  });

  // Owner, 21 Dec 2026 (full round, item 1): "No" never leaves the foundation out. Replaced the same day by the combined
  // round's rule (owner's answer "Raft, flagged"): without a soil report the switch is never forced; with piling off a
  // building that needs piles gets a raft on the assumed soil, flagged for a soil test, with no pile cost.
  it('without a soil report: piling off counts a flagged raft, never nothing, and the switch is not locked', () => {
    const b = { floors: 6, units: 2, unitArea: 1200, plotKatha: 5 };
    const on = build({ ...b, withPiling: 'auto' });
    expect(on.choice.source).toBe('assumedPiles');
    expect(on.choice.needed).toBeTruthy();
    expect(pilingSwitch(on.fitted, on.choice.source, on.choice.needed ?? null).locked).toBeNull();
    const off = build({ ...b, withPiling: 'no' });
    expect(off.choice.kind).not.toBe('pile');
    expect(off.choice.source).not.toBe('none');
    expect(off.r.quantities.foundation.pile).toBeFalsy();
    expect(off.r.cost.piles).toBe(0);
    expect(off.choice.warn!.en).toMatch(/soil test/i);
    expect(off.choice.warn!.bn).not.toMatch(/[A-Za-z]/);
    expect(costName(off.r, 'en', sourceOf(off.choice.inputs, off.r))).not.toContain('Incomplete');
    expect(noFoundationNote().en).toContain('no foundation could be counted');
    // Footings do not need piles, so the switch changes nothing there but the soil-test note from 3 floors.
    const low = { floors: 3, units: 2, unitArea: 1000, plotKatha: 4 };
    expect(build({ ...low, withPiling: 'no' }).r.cost.total).toBe(build({ ...low, withPiling: 'auto' }).r.cost.total);
  });

  it('with a soil report that needs piles: always on and locked, with the reason', () => {
    const b = { floors: 10, units: 2, unitArea: 1500, plotKatha: 5 };
    const on = build(b, true);
    expect(on.choice.source).toBe('report');
    const off = build({ ...b, withPiling: 'no' }, true);
    expect(off.choice.source).toBe('report');
    expect(off.r.cost.total).toBe(on.r.cost.total);
    const sw = pilingSwitch(off.fitted, off.choice.source);
    expect(sw.show).toBe(true);
    expect(sw.locked!.en).toContain('soil report');
    expect(pilingSwitch(off.fitted, 'design').locked!.en).toContain('signed design');
    expect(sw.locked!.bn).not.toMatch(/[A-Za-z]/);
  });
});

describe('fixes from the PDF check', () => {
  it('the site guide of load-bearing walls has no beams', () => {
    const { choice, r } = build({ buildingType: 'room', floors: 1, units: 1, unitArea: 100, plotKatha: 1 });
    const parts = siteGuide(choice.inputs, r, null, false, null);
    expect(parts.map((p) => p.id)).not.toContain('beams');
    const text = JSON.stringify(parts);
    expect(text).toContain('Over the walls');
    expect(text).not.toContain('Over the beams');
    // A frame building keeps its beams.
    const frame = build({ floors: 6, units: 2, unitArea: 1200, plotKatha: 5 });
    expect(siteGuide(frame.choice.inputs, frame.r, null, false, null).map((p) => p.id)).toContain('beams');
  });
});

describe('the owner’s decisions on part 4 (2026-12-20)', () => {
  it('large towers: steel to 7.0 with a core from 25 floors; steel from 3.5 and bricks from 2.0 on floors of 15,000 sq ft', () => {
    const r = (floors: number, floorSqft: number, core: boolean) => SANITY_RANGES.large(true, 0.25, { floors, floorSqft, core });
    expect(r(20, 5000, true).steel).toEqual([4, 6]);
    expect(r(25, 5000, true).steel).toEqual([4, 7]);
    expect(r(25, 5000, false).steel).toEqual([4, 6]);
    expect(r(20, 15000, true).steel).toEqual([3.5, 6]);
    expect(r(30, 20000, true)).toMatchObject({ steel: [3.5, 7], bricks: [2, 14], cement: [0.28, 0.55] });
    expect(r(20, 10000, true).bricks).toEqual([3, 14]);
  });

  it('the span limit and the secondary-beam factor keep today’s results by default', () => {
    const raw = { ...base, floors: 6, units: 1, unitArea: 1500, plotKatha: 4 };
    expect(base.maxColumnSpan).toBe(5);
    expect(base.secondaryBeamFactor).toBeNull();
    expect(spanOf(raw)).toBe(5);
    expect(secondaryBeamFactor(raw)).toBeCloseTo(1.34, 2);
    // The 1,500 sq ft floor: 4 × 4 columns at 5 m, 4 × 3 at 6 m.
    expect([columnGrid(raw).columnsX, columnGrid(raw).columnsY]).toEqual([4, 4]);
    expect([columnGrid({ ...raw, maxColumnSpan: 6 }).columnsX, columnGrid({ ...raw, maxColumnSpan: 6 }).columnsY]).toEqual([4, 3]);
    // Beams: the grid's beams times the factor; 1 leaves only the beams on the column lines.
    const one = sizedLengths({ ...raw, secondaryBeamFactor: 1 }).beamLength;
    expect(sizedLengths(raw).beamLength / one).toBeCloseTo(secondaryBeamFactor(raw), 1);
    // A wider span and no secondary beams: less steel.
    const steel = (more: Inputs) => build({ floors: 6, units: 1, unitArea: 1500, plotKatha: 4, ...more }).r.quantities.total.steel;
    expect(steel({ maxColumnSpan: 6, secondaryBeamFactor: 1 })).toBeLessThan(steel({}));
  });
});
