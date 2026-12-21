/**
 * The full round of 21 Dec 2026, phase 1: the bugs found on the live site, one test (or more) each. Items 13 and 14
 * (the totals kept with a saved estimate, and where the bearing capacity came from) go through the real server in
 * tests/save-reopen.test.ts.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { calculateEstimate, type Inputs } from '../src/estimator/calc';
import { chooseFoundation, pilingSwitch, sourceOf } from '../src/estimator/design';
import { FLAT_ONLY } from '../src/estimator/fields';
import { isHighRise } from '../src/estimator/highRise';
import { checkInputs, farTotalText, parseInputs, type DefaultRow } from '../src/estimator/inputs';
import { ownerGuide } from '../src/estimator/ownerGuide';
import { floorBoq, paymentPlan, timeline } from '../src/estimator/reportParts';
import { selfChecks } from '../src/estimator/selfCheck';
import { fitSpace } from '../src/estimator/space';
import { interiorText } from '../src/estimator/tables';
import { materialsByPart } from '../src/estimator/boq';
import { forcedNote, highRiseWarnings } from '../src/estimator/works';
import { showsDisclaimer } from '../src/components/Layout';
import { TestDb } from './helpers';

let base: Inputs;
let limits: Record<string, DefaultRow>;
beforeAll(async () => {
  const db = await TestDb.create();
  const admin = await db.user('super_admin');
  const rows = await db.rpc<any[]>(admin, 'estimate_defaults');
  limits = Object.fromEntries(rows.map((r) => [r.key, r]));
  base = { ...Object.fromEntries(rows.map((r) => [r.key, r.value])), landUnit: 'katha' };
});

/** As the page makes it, without a soil report: read, rooms fitted, then the foundation. */
function build(more: Inputs) {
  const parsed = parseInputs({ ...base, ...more });
  const fitted = fitSpace(parsed, false);
  const choice = chooseFoundation(fitted, { plan: null, soil: null, report: false });
  const r = calculateEstimate(choice.inputs);
  return { parsed, fitted, choice, r };
}
const noLatin = (bn: string) => expect(bn).not.toMatch(/[A-Za-z]/);

describe('1. the piling switch never drops the foundation', () => {
  // Combined round (owner's answer "Raft, flagged", 2026-12-21): without a soil report the switch is never forced.
  // With piling off, a building that needs piles gets a raft on the assumed soil, flagged for a soil test, not nothing.
  it('piles that are needed become a flagged raft when the switch is "No", and the switch is not locked', () => {
    const b = { floors: 6, units: 2, unitArea: 1200, plotKatha: 5 };
    const on = build({ ...b, withPiling: 'auto' });
    const off = build({ ...b, withPiling: 'no' });
    expect(on.choice.source).toBe('assumedPiles');
    expect(['raft', 'footing']).toContain(off.choice.source);
    expect(off.r.cost.piles).toBe(0);
    expect(off.r.volumes.concrete.cap).toBeGreaterThan(0);
    expect(off.choice.warn!.en).toMatch(/soil test/i);
    noLatin(off.choice.warn!.bn);
    expect(pilingSwitch(on.fitted, on.choice.source, on.choice.needed ?? null).locked).toBeNull();
  });

  it('piles that are only chosen fall back to the foundation on the ground, which is counted', () => {
    const off = build({ floors: 2, units: 2, unitArea: 1200, plotKatha: 5, foundationType: 'pile', withPiling: 'no' });
    expect(['footing', 'raft']).toContain(off.choice.source);
    expect(off.choice.why.en).toContain('"Include piling cost" is off');
    expect(off.r.volumes.concrete.cap).toBeGreaterThan(0);
  });

  it('no building from 1 to 20 floors gets a total without a foundation from the switch', () => {
    for (let floors = 1; floors <= 20; floors += 1) {
      const { choice, r } = build({ floors, units: 2, unitArea: 1200, plotKatha: 10, withPiling: 'no' });
      expect(sourceOf(choice.inputs, r), `${floors} floors`).not.toBe('none');
    }
  });
});

describe('2. the strip footing of a 100 sq ft room', () => {
  it('is in the quantities and the self-check sees it', () => {
    const { choice, r } = build({ buildingType: 'room', floors: 1, unitArea: 100, plotKatha: 1 });
    expect(choice.source).toBe('strip');
    expect(r.volumes.strip).toBeTruthy();
    const foundation = selfChecks(choice.inputs, r).find((c) => c.id === 'foundation');
    expect(foundation).toBeUndefined();
    expect(selfChecks(choice.inputs, r).some((c) => c.usual[1].includes('no foundation'))).toBe(false);
    const parts = materialsByPart(choice.inputs, r);
    expect(parts.some((p) => p.id === 'strip' || /strip/i.test(p.name.en))).toBe(true);
  });
});

describe('3. room mode', () => {
  it('is always 1 room, and the flat questions are hidden', () => {
    const i = parseInputs({ ...base, buildingType: 'room', floors: 1, unitArea: 100, units: 4, groundUse: 'parking', groundUnits: 2 });
    expect([i.units, i.groundUse, i.groundUnits]).toEqual([1, 'flats', null]);
    for (const k of ['units', 'groundUse', 'groundUnits', 'bedrooms', 'washrooms', 'kitchens', 'balconies', 'carpetArea']) expect(FLAT_ONLY).toContain(k);
  });
});

describe('4. the ground floor', () => {
  it('is flats by default, and a 1-floor building cannot be all parking', () => {
    expect(base.groundUse).toBe('flats');
    const one = parseInputs({ ...base, floors: 1, units: 2, unitArea: 1200, plotKatha: 5, groundUse: 'parking' });
    const e = checkInputs(one, limits);
    expect(e.groundUse.en).toContain('cannot be all parking');
    noLatin(e.groundUse.bn);
    expect(checkInputs(parseInputs({ ...base, floors: 2, units: 2, unitArea: 1200, plotKatha: 5 }), limits)).toEqual({});
  });
});

describe('5. high-rise warnings', () => {
  it('warns strongly without a lift, and with only one stair in a high-rise; the high-rise rule stays at 33 m', () => {
    const i = parseInputs({ ...base, floors: 20, units: 2, unitArea: 1200, plotKatha: 10, withLift: 'no', stairCount: 1 });
    expect(isHighRise(i)).toBe(true);
    const w = highRiseWarnings(i);
    expect(w.map((x) => x.en).join(' ')).toContain('needs a lift');
    expect(w.map((x) => x.en).join(' ')).toContain('at least two stairs');
    w.forEach((x) => noLatin(x.bn));
    expect(highRiseWarnings(parseInputs({ ...base, floors: 20, units: 2, unitArea: 1200, plotKatha: 10, withLift: 'yes', stairCount: 2 }))).toEqual([]);
    // 10 floors of 3 m is under 33 m: not a high-rise, so one stair is not warned about.
    expect(isHighRise(parseInputs({ ...base, floors: 10, units: 2, unitArea: 1200, plotKatha: 10 }))).toBe(false);
  });
});

describe('6. items counted although the input says "No"', () => {
  it('the fire fighting system of a high-rise says it was added', () => {
    const { choice, r } = build({ floors: 20, units: 2, unitArea: 1200, plotKatha: 10, withFire: 'no' });
    expect(forcedNote('fire', choice.inputs)!.en).toContain('added because the building is a high-rise');
    noLatin(forcedNote('fire', choice.inputs)!.bn);
    const fire = r.cost.works.rows.find((w) => w.id === 'fire');
    expect(fire?.basis?.en).toContain('added because');
    expect(forcedNote('fire', parseInputs({ ...base, floors: 6, units: 2, unitArea: 1200, plotKatha: 5, withFire: 'no' }))).toBeNull();
  });
});

describe('7. the schedule', () => {
  it('the phases agree with the work-days table, and the owner guide hides steps of 0 days', () => {
    const { choice, r } = build({ floors: 20, units: 2, unitArea: 1200, plotKatha: 10, withLift: 'yes' });
    const phases = timeline(choice.inputs, r);
    const days = Object.fromEntries(r.labour.rows.map((x) => [x.task, x.days]));
    const phase = Object.fromEntries(phases.map((p) => [p.id, p]));
    expect(phase.brickPlaster.days).toBe((days.brick ?? 0) + (days.plaster ?? 0));
    expect(phase.foundation.days + phase.frame.days).toBe(days.concrete);
    // Start to finish as in the work-days table, give or take the rounding of a day.
    expect(Math.abs(Math.max(...phases.map((p) => p.end)) - r.labour.elapsedDays)).toBeLessThanOrEqual(1);
    for (const p of phases) expect(p.end).toBeGreaterThanOrEqual(p.start);
    const guide = ownerGuide(choice.inputs, phases);
    expect(guide.order.every((s) => s.days !== 0)).toBe(true);
  });
});

describe('8. the payment schedule', () => {
  it('shows the materials of the piling stage', () => {
    // Piling on "Automatic" (off by default since the combined round, 2026-12-21).
    const { choice, r } = build({ floors: 6, units: 2, unitArea: 1200, plotKatha: 5, withPiling: 'auto' });
    const piling = paymentPlan(choice.inputs, r).find((p) => p.id === 'piling')!;
    expect(r.cost.pileMaterials).toBeGreaterThan(0);
    // Whole taka a stage, and the plan is scaled to the total to the taka, so a small difference.
    expect(Math.abs(piling.materials / r.cost.pileMaterials - 1)).toBeLessThan(0.01);
    // The rest of the stage: the pile labour, piling work, pile heads, and the contingency on the piles.
    const contingency = r.cost.works.rows.find((w) => w.id === 'contingency')?.cost ?? 0;
    expect(Math.abs(piling.total / (r.cost.piles + contingency) - 1)).toBeLessThan(0.01);
  });
});

describe('9. the floor-wise table', () => {
  it('a parking ground floor gets fewer bricks than a flat floor; flats on every floor get the same', () => {
    const park = build({ floors: 6, units: 2, unitArea: 1200, plotKatha: 5, groundUse: 'parking' });
    const rows = floorBoq(park.choice.inputs, park.r);
    const ground = rows.find((x) => x.id === 'floor-1')!;
    const upper = rows.find((x) => x.id === 'floor-2')!;
    expect(ground.amounts.bricks).toBeLessThan(upper.amounts.bricks * 0.8);
    expect(ground.name.en).toContain('parking');
    // The floors still add up to the whole building.
    const all = rows.reduce((a, x) => a + x.amounts.bricks, 0);
    expect(all).toBeCloseTo(park.r.quantities.total.bricks, -1);
    const flats = build({ floors: 6, units: 2, unitArea: 1200, plotKatha: 5 });
    const f = floorBoq(flats.choice.inputs, flats.r);
    expect(f.find((x) => x.id === 'floor-1')!.amounts.bricks).toBeCloseTo(f.find((x) => x.id === 'floor-2')!.amounts.bricks, 6);
  });
});

describe('10. FAR above the RAJUK limit', () => {
  it('a clear warning goes next to the total', () => {
    const tall = parseInputs({ ...base, floors: 20, units: 2, unitArea: 1200, plotKatha: 10 });
    expect(farTotalText(tall)![1]).toContain('Warning: more floor area than RAJUK usually allows');
    noLatin(farTotalText(tall)![0]);
    expect(farTotalText(parseInputs({ ...base, floors: 2, units: 2, unitArea: 1200, plotKatha: 5 }))).toBeNull();
  });
});

describe('11. interior work and the cement floors', () => {
  it('names only what is counted, and the plain cement floors are not called parking', () => {
    // Combined round (2026-12-21): paint and doors have their own switches; the finishes switch no longer hides them.
    const { choice, r } = build({ floors: 2, units: 2, unitArea: 1200, plotKatha: 5, withPaint: false, withDoors: false, withTiles: false });
    const text = interiorText(r, 'en');
    expect(text).not.toContain('paint');
    expect(text).not.toContain('tiles');
    expect(text).not.toContain('doors');
    const floors = materialsByPart(choice.inputs, r).find((p) => p.id === 'tile')!;
    expect(floors.name.en).toBe('Plain cement floors (net finish)');
    expect(floors.work.en).not.toContain('parking');
    const tiled = build({ floors: 2, units: 2, unitArea: 1200, plotKatha: 5, withFinishes: true, withTiles: true });
    expect(interiorText(tiled.r, 'en')).toContain('tiles');
    expect(interiorText(tiled.r, 'en')).toContain('paint');
  });
});

describe('12. the disclaimer footer', () => {
  it('is not on the land applications and customers pages, and stays on the estimate pages', () => {
    for (const p of ['/applications', '/applications/abc', '/customers']) expect(showsDisclaimer(p), p).toBe(false);
    for (const p of ['/estimates', '/estimates/abc', '/', '/soil']) expect(showsDisclaimer(p), p).toBe(true);
  });
});
