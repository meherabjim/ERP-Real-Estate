// The owner's rules of 2026-12-17 and 2026-12-18 for piles: the group efficiency acts only on the friction in clay and
// silt (all of it when the soil is not known), the sizes tried in turn when the piles do not fit (wider, then longer,
// then a pile raft), "no foundation" only after all of them, with the reason, and earthquake piles on a pile raft too.
import { describe, expect, it } from 'vitest';
import { calculateEstimate, type Inputs } from '../src/estimator/calc';
import { claySharePart, clayShareOfHoles } from '../src/estimator/assumedSoil';
import { assumedPiles, chooseFoundation, forFoundation, pileRaftQuake, planFromReport, preliminaryDesign, type PileChoice } from '../src/estimator/design';
import { FIELDS } from '../src/estimator/fields';
import { clayShareOf, groupEfficiency, groupFactor, pileRoom, pilesFor } from '../src/estimator/piling';
import type { Capacity } from '../src/estimator/strict';
import { OLD_SCOPE } from './helpers';

const base: Inputs = { ...Object.fromEntries(FIELDS.map((f) => [f.key, f.value])), rateBoredPile: 1800, ...OLD_SCOPE };
/** A slim tower: one 1200 sq ft flat a floor on 5 katha, the ground at 100 kN/m². */
const tower = (floors: number, more: Inputs = {}): Inputs => ({ ...base, floors, units: 1, unitArea: 1200, plotKatha: 5, soilBearing: 100, ...more });
const cap = (strict: number): Capacity => ({ complete: true, boreholes: 2, missing: [], strict_kn: strict, design_kn: strict, fs_used: 3, fs_stated: 3, load_tested: false });
const sand = (to: number): [number, string, number][] => Array.from({ length: Math.round(to / 1.524) }, (_, k) => [1.524 * (k + 1), 'sand', 30]);
const clay = (to: number): [number, string, number][] => Array.from({ length: Math.round(to / 1.524) }, (_, k) => [1.524 * (k + 1), 'clay', 8]);

describe('group efficiency by soil layer', () => {
  it('does not reduce sand: a share of 0 keeps every pile whole, however many', () => {
    for (const n of [2, 4, 9, 16, 40]) expect(groupFactor(n, 0)).toBe(1);
    // A pile in sand only has no clay friction to reduce.
    expect(claySharePart(sand(18.3), 0.406, 18)).toBe(0);
    expect(clayShareOfHoles([sand(18.3)], 0.406, 18)).toBe(0);
    expect(pilesFor(8, 0)).toBe(8);
  });

  it('reduces clay: all clay friction takes the full Converse-Labarre efficiency, a mixed pile only its clay part', () => {
    expect(groupEfficiency(1)).toBe(1);
    for (const n of [4, 9, 16]) {
      expect(groupEfficiency(n)).toBeLessThan(1);
      expect(groupFactor(n, 1)).toBeCloseTo(groupEfficiency(n), 12);
      // Half the load from clay friction: half the loss.
      expect(groupFactor(n, 0.5)).toBeCloseTo(1 - 0.5 * (1 - groupEfficiency(n)), 12);
    }
    expect(claySharePart(clay(18.3), 0.406, 18)!).toBeGreaterThan(0.5);
    // Clay over sand: some share, less than all clay.
    const mixed: [number, string, number][] = [...clay(6.1), ...sand(18.3).filter(([d]) => d > 6.2)];
    const share = claySharePart(mixed, 0.406, 18)!;
    expect(share).toBeGreaterThan(0);
    expect(share).toBeLessThan(claySharePart(clay(18.3), 0.406, 18)!);
    // More piles are needed in clay than in sand for the same load.
    expect(pilesFor(8, 1)).toBeGreaterThan(pilesFor(8, 0));
  });

  it('takes unknown soil as all clay, the safer side (owner, 2026-12-18)', () => {
    for (const v of [null, undefined, '']) expect(clayShareOf({ pileClayShare: v })).toBe(1);
    expect(clayShareOf({ pileClayShare: 0.25 })).toBe(0.25);
    expect(clayShareOf({ pileClayShare: 0 })).toBe(0);
    // A pile size without a share is planned as all clay: more piles than the same size in sand.
    const i = tower(6);
    const size = (clayShare?: number): PileChoice => ({ pileDia: 0.406, pileLength: 18, capacity: cap(400), clayShare, stage: 0 });
    const unknown = planFromReport(i, [size()])!;
    expect(unknown.patch.pileClayShare).toBe(1);
    expect(unknown.patch.pileCount).toBe(planFromReport(i, [size(1)])!.patch.pileCount);
    expect(unknown.patch.pileCount as number).toBeGreaterThan(planFromReport(i, [size(0)])!.patch.pileCount as number);
  });
});

describe('pile sizes tried in turn when they do not fit', () => {
  // 10 floors: 406 mm piles at 18 m (150 kN) need 218, only 80 fit. A 762 mm pile (stage 1) or a 30.4 m one (stage 2)
  // fit; 24 of either would do.
  const usual: PileChoice = { pileDia: 0.406, pileLength: 18, capacity: cap(150), clayShare: 0.2, stage: 0 };
  const wide: PileChoice = { pileDia: 0.762, pileLength: 18, capacity: cap(3500), clayShare: 0.2, stage: 1 };
  const long: PileChoice = { pileDia: 0.406, pileLength: 30.4, capacity: cap(2500), clayShare: 0.2, stage: 2 };

  it('tries the wider piles first, then the longer ones', () => {
    const i = tower(10);
    const only = planFromReport(i, [usual])!;
    expect(only.patch.pileCount as number).toBeGreaterThan(pileRoom({ ...i, ...only.patch }));
    // The wider piles fit, so they are taken, though longer ones would fit too.
    const all = planFromReport(i, [usual, wide, long])!;
    expect([all.patch.pileDia, all.patch.pileLength, all.pileRaft ?? false]).toEqual([0.762, 18, false]);
    expect(all.patch.pileCount as number).toBeLessThanOrEqual(pileRoom({ ...i, ...all.patch }));
    // Without them, the longer piles.
    const longer = planFromReport(i, [usual, long])!;
    expect([longer.patch.pileDia, longer.patch.pileLength, longer.pileRaft ?? false]).toEqual([0.406, 30.4, false]);
    // When the usual size fits, nothing else is looked at.
    const easy = planFromReport(tower(4), [{ ...usual, capacity: cap(600) }, wide, long])!;
    expect([easy.patch.pileDia, easy.patch.pileLength]).toEqual([0.406, 18]);
  });

  it('then a pile raft, the soil under it carrying part of the load', () => {
    // 2026-12-18 BNBC loads: 13 floors, not 14: the heavier load (finishes, the roof's live load) leaves 14 floors with
    // the earthquake piles without a foundation (see the last test below).
    // 13 floors on the assumed soil: no separate caps fit, wider or longer; one pile raft does.
    const a = assumedPiles(tower(13));
    expect([a.fits, a.plan!.pileRaft]).toEqual([true, true]);
    expect(a.plan!.patch.pileCount as number).toBeLessThanOrEqual(pileRoom({ ...forFoundation(tower(13)), ...a.plan!.patch }));
    const c = chooseFoundation(tower(13), { plan: null, soil: null, report: false });
    expect([c.kind, c.source]).toEqual(['pile', 'assumedPiles']);
    expect(c.warn!.en).toContain('one pile raft under the whole building');
  });

  it('says "no foundation" for 18 floors only after all of them, with the reason', () => {
    const c = chooseFoundation(tower(18), { plan: null, soil: null, report: false });
    expect([c.kind, c.source, c.inputs.pileCount, c.inputs.capConcrete]).toEqual(['none', 'none', 0, 0]);
    const why = c.warn!.en;
    expect(why).toContain('not with 762 mm piles');
    expect(why).toContain('ft long');
    expect(why).toContain('not under a pile raft');
    expect(why).toMatch(/The nearest try needs \d+ piles\./);
    expect(why).toContain('the total is incomplete');
    expect(c.warn!.bn).toContain('পাইল র‍্যাফটেও নয়');
  });
});

describe('earthquake piles on a pile raft (owner, 2026-12-18)', () => {
  it('adds the piles the outer columns miss for the push, by the larger-of-the-two rule', () => {
    // 2026-12-18 BNBC loads: 13 floors, not 14, the tallest slim tower still on a pile raft with the earthquake piles.
    const on = assumedPiles(tower(13));
    const off = assumedPiles(tower(13, { withQuakePiles: false }));
    expect(on.plan!.pileRaft).toBe(true);
    const quake = on.plan!.patch.quakePiles as number;
    expect(quake).toBeGreaterThan(0);
    // The raft's own piles plus the earthquake ones.
    const i = { ...forFoundation(tower(13)), ...on.plan!.patch };
    const r = calculateEstimate(i);
    const d = preliminaryDesign(i, r, null, Number(i.pileDia));
    const n = (on.plan!.patch.pileCount as number) - quake;
    expect(n).toBeGreaterThan(0);
    // Without the earthquake there is nothing to add.
    expect(pileRaftQuake({ ...i, withQuakePiles: false }, r, d, n, 0.3, on.plan!.perPileKn, clayShareOf(i))).toBe(0);
    expect(off.plan!.patch.quakePiles ?? 0).toBe(0);
    // More push on the piles (the soil carrying less) never needs fewer.
    const less = pileRaftQuake(i, r, d, n, 0.4, on.plan!.perPileKn, clayShareOf(i));
    const more = pileRaftQuake(i, r, d, n, 0, on.plan!.perPileKn, clayShareOf(i));
    expect(more).toBeGreaterThanOrEqual(less);
  });

  it('can leave a taller slim tower without a foundation, as the earthquake piles no longer fit', () => {
    // 15 floors: the raft fits only without the earthquake piles.
    const off = assumedPiles(tower(15, { withQuakePiles: false }));
    expect([off.fits, off.plan!.pileRaft]).toEqual([true, true]);
    const on = chooseFoundation(tower(15), { plan: null, soil: null, report: false });
    expect(on.source).toBe('none');
    // 2026-12-18 BNBC loads: 14 floors too now (the heavier load); without the earthquake piles a pile raft still fits.
    const off14 = assumedPiles(tower(14, { withQuakePiles: false }));
    expect([off14.fits, off14.plan!.pileRaft]).toEqual([true, true]);
    expect(chooseFoundation(tower(14), { plan: null, soil: null, report: false }).source).toBe('none');
  });
});
