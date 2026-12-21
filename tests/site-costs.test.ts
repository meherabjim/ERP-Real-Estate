/**
 * Costs a real site has (pile heads, pile tests, carting soil, substation, fire system, fees), a planned pile load
 * test that lets the design use the full pile value, the preference for caps of at most 9 piles, and parts that add
 * up exactly to the totals.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { openDatabase, setUpDatabase } from '../src/backend/localDb';
import { materialsByPart, shareOut } from '../src/estimator/boq';
import { calculateEstimate, partEstimate, type Inputs } from '../src/estimator/calc';
import { assumedPiles, chooseFoundation, designFits, earthquakeCheck, extraPileChoices, footingShare, footingsTooTall, forFoundation, foundationFloorsOf, foundationTooLow, loadTestSaving, MAX_PER_CAP, PILE_CHOICES, planFromReport, preliminaryDesign, shallowSoil, sourceOf, type PileChoice } from '../src/estimator/design';
import { FIELDS } from '../src/estimator/fields';
import { capDetail, columnGrid, columnStages, COMBINED, footingDetail, foundation, foundationCost, pileRoom, RAFT } from '../src/estimator/piling';
import { selfChecks } from '../src/estimator/selfCheck';
import { pileCheck, pileValueKn, type Capacity } from '../src/estimator/strict';
import { amountStep, boughtAmount, costName, flatShareText, NO_FOUNDATION, NOT_INCLUDED, notIncluded, valueText } from '../src/estimator/tables';
import { loadTests } from '../src/estimator/works';
import { OLD_SCOPE, sqlFiles } from './helpers';

let base: Inputs;
beforeAll(() => {
  base = { ...Object.fromEntries(FIELDS.map((f) => [f.key, f.value])), rateBoredPile: 1800, withElectrical: true, withWater: true, withFinishes: true, withBoundary: true,
    withCarting: true, withIntegrity: true, withFees: true, ...OLD_SCOPE }; // everything ticked, as these checks were written
});
const rows = (i: Inputs) => Object.fromEntries(calculateEstimate(i).cost.works.rows.map((r) => [r.id, r]));
/** A report value with the report's own safety factor of 3, as the database gives it (no halving any more). */
const cap = (strict: number, tested = false, more: Partial<Capacity> = {}): Capacity => ({ complete: true, boreholes: 2, missing: [], strict_kn: strict, design_kn: strict, fs_used: 3, fs_stated: 3, load_tested: tested, ...more });

describe('a planned pile load test', () => {
  it('uses the report value as it is, with one safety factor, and FS 2.0 only with a load test', () => {
    // The report's allowable value already has its factor: it is not halved, and not doubled for a planned test.
    expect(pileValueKn(cap(300), { pileLoadTest: false })).toBe(300);
    // A planned test brings the factor down to 2.0: 3 → 2 is 1.5 times, 2.5 → 2 is 1.25 times.
    expect(pileValueKn(cap(300), { pileLoadTest: true })).toBe(450);
    expect(pileValueKn(cap(300, false, { fs_used: 2.5, fs_stated: 2.5 }), { pileLoadTest: true })).toBe(375);
    // The value was cut to the higher stated factor, so the test starts from that one.
    expect(pileValueKn(cap(300, false, { fs_used: 2.5, fs_stated: 3 }), { pileLoadTest: true })).toBe(450);
    // A test already in the report: the database used FS 2.0, nothing more here.
    expect(pileValueKn(cap(300, true), { pileLoadTest: true })).toBe(300);
    // Without the report's factor nothing is scaled.
    expect(pileValueKn(cap(300, false, { fs_used: undefined, fs_stated: undefined }), { pileLoadTest: true })).toBe(300);
    expect(pileValueKn({ complete: false, boreholes: 2, missing: ['BH-1'] }, { pileLoadTest: true })).toBeNull();
  });

  it('uses the engineer’s safety factor for values worked out from SPT readings', () => {
    const spt = cap(300, false, { from_spt: true });
    expect(pileValueKn(spt, {})).toBe(300); // FS 3, as the database worked it out
    expect(pileValueKn(spt, { pileSafetyFactor: 3 })).toBe(300);
    expect(pileValueKn(spt, { pileSafetyFactor: 2.5 })).toBe(360);
    expect(pileValueKn(spt, { pileSafetyFactor: 4 })).toBe(225);
    expect(pileValueKn(spt, { pileSafetyFactor: 4, pileLoadTest: true })).toBe(450);
    expect(pileValueKn(spt, { pileSafetyFactor: 2, pileLoadTest: true })).toBe(450);
    // The report's own values do not use it.
    expect(pileValueKn(cap(300), { pileSafetyFactor: 2 })).toBe(300);
  });

  it('needs fewer piles, and prices 1 test in 100 piles, at least 1', () => {
    const i = { ...base, floors: 10, units: 2 };
    const choices = PILE_CHOICES.map((c) => ({ ...c, capacity: cap(c.pileDia * c.pileLength * 30) }));
    const without = planFromReport(i, choices)!;
    const tested = planFromReport({ ...i, pileLoadTest: true }, choices)!;
    expect(tested.patch.pileCount).toBeLessThan(without.patch.pileCount);
    const r = calculateEstimate({ ...i, ...tested.patch, pileLoadTest: true });
    const test = r.cost.works.rows.find((w) => w.id === 'loadTest')!;
    expect(test.quantity).toBe(Math.max(1, Math.ceil((tested.patch.pileCount as number) / 100)));
    expect(test.cost).toBe(test.quantity * 250000);
    expect(loadTests({ pileLoadTest: true, pileCount: 0 })).toBe(0);
    expect(loadTests({ pileLoadTest: true, pileCount: 250 })).toBe(3);
    // The check of the pile count uses the same value as the plan, so the plan passes it.
    expect(pileCheck({ ...i, ...tested.patch, pileLoadTest: true }, r, cap(1)).total).toBe((tested.patch.pileCount as number) * 1.5);
  });

  it('prefers caps of at most 9 piles, and uses bigger ones only when no size gives smaller', () => {
    const i = { ...base, floors: 10, units: 2 };
    const most = (p: Inputs) => {
      const d = preliminaryDesign({ ...i, ...p }, calculateEstimate({ ...i, ...p }), perPile(p), p.pileDia);
      return Math.max(d.piles!.perColumn.corner, d.piles!.perColumn.edge, d.piles!.perColumn.inner);
    };
    let perPile = (_: Inputs) => 0;
    const weak = PILE_CHOICES.map((c) => ({ ...c, capacity: cap(c.pileDia === 0.61 ? 900 : 60) }));
    const plan = planFromReport(i, weak)!;
    perPile = () => plan.perPileKn;
    expect(most(plan.patch)).toBeLessThanOrEqual(MAX_PER_CAP);
    const tiny = PILE_CHOICES.map((c) => ({ ...c, capacity: cap(40) }));
    const forced = planFromReport(i, tiny)!;
    perPile = () => forced.perPileKn;
    expect(most(forced.patch)).toBeGreaterThan(MAX_PER_CAP);
  });

  it('tells what a load test would save, and nothing once one is planned', () => {
    const i = { ...base, floors: 10, units: 4, unitArea: 1120 };
    const choices = PILE_CHOICES.map((c) => ({ ...c, capacity: cap(c.pileDia * c.pileLength * 22) }));
    const s = loadTestSaving(i, choices)!;
    // 2026-12-18 sanity grid (a pile raft cheaper than the caps is taken): with the test the cheapest is a pile raft of
    // more but much shorter piles (287 of 15.2 m against 271 of 24.4 m), so the check is the metres of pile, not the count.
    const metres = (p: ReturnType<typeof planFromReport>) => (p!.patch.pileCount as number) * (p!.patch.pileLength as number);
    expect(metres(planFromReport({ ...i, pileLoadTest: true }, choices))).toBeLessThan(metres(planFromReport(i, choices)));
    expect(s.after).toBe(planFromReport({ ...i, pileLoadTest: true }, choices)!.patch.pileCount);
    expect(s.saving).toBeCloseTo(planFromReport(i, choices)!.total - planFromReport({ ...i, pileLoadTest: true }, choices)!.total, 6);
    expect(loadTestSaving({ ...i, pileLoadTest: true }, choices)).toBeNull();
  });
});

describe('the contingency on the piles', () => {
  it('is its own line, 10% of the pile cost unless changed, and only with piles', () => {
    const i = { ...base, floors: 6, units: 2, pileCount: 40, pileDia: 0.508, pileLength: 18.3 };
    const r = calculateEstimate(i);
    const line = rows(i).contingency;
    expect(line.cost).toBeCloseTo(r.cost.piles * 0.1, 6);
    expect(line.basis?.en).toBe('10% of the pile cost');
    expect(line.interior).toBe(false);
    // The money is visible: it is outside the pile cost, inside the total, and the same piles are counted.
    const none = calculateEstimate({ ...i, foundationContingencyPct: 0 });
    expect(rows({ ...i, foundationContingencyPct: 0 }).contingency).toBeUndefined();
    expect(r.cost.piles).toBeCloseTo(none.cost.piles, 6);
    expect(r.cost.total - none.cost.total).toBeCloseTo(line.cost, 6);
    expect(rows({ ...i, foundationContingencyPct: 25 }).contingency.cost).toBeCloseTo(r.cost.piles * 0.25, 6);
    expect(rows({ ...i, pileCount: 0 }).contingency).toBeUndefined();
  });

  it('is in the database with the same default, and saved estimates get none and the old factor', () => {
    const sql = readFileSync(new URL('../supabase/migrations/20260101004700_pile_one_safety_factor.sql', import.meta.url), 'utf8');
    expect(sql).toContain("('foundationContingencyPct', 177, 'number', 0, 50, '{}', false, '10', null)");
    expect(sql).toContain("('pileSafetyFactor', 176, 'number', 2, 5, '{}', false, '3', null)");
    expect(sql).toContain('{"pileSafetyFactor":3,"foundationContingencyPct":0}');
    // No halving any more: without a load test the factor is 1.
    expect(sql).toMatch(/v_factor := case when v_tested[\s\S]*?else 1 end;/);
    expect(sql).not.toMatch(/else 0\.5 end/);
  });
});

describe('floors built now and the floors the foundation is for', () => {
  const choices = PILE_CHOICES.map((c) => ({ ...c, capacity: cap(c.pileDia * c.pileLength * 30) }));
  // Piles chosen, as these checks are about the floors, not the choice of foundation (tested below).
  const one = () => ({ ...base, floors: 1, units: 2, unitArea: 1500, plotKatha: 5, foundationType: 'pile' });
  const chosenFoundation = (i: Inputs, plan: ReturnType<typeof planFromReport>) => chooseFoundation(i, { plan, soil: null, report: Boolean(plan) }).inputs;

  it('reads foundationFloors: empty is the floors built now, 0 is footings, never fewer than are built', () => {
    expect(foundationFloorsOf({ floors: 3, foundationFloors: null })).toBe(3);
    expect(foundationFloorsOf({ floors: 3, foundationFloors: '' })).toBe(3);
    expect(foundationFloorsOf({ floors: 3 })).toBe(3);
    expect(foundationFloorsOf({ floors: 3, foundationFloors: 10 })).toBe(10);
    expect(foundationFloorsOf({ floors: 3, foundationFloors: 0 })).toBe(0);
    expect(foundationFloorsOf({ floors: 3, foundationFloors: 2 })).toBe(3);
    expect(foundationTooLow({ floors: 3, foundationFloors: 2 })).toBe(true);
    expect(foundationTooLow({ floors: 3, foundationFloors: 0 })).toBe(false);
    expect(foundationTooLow({ floors: 3, foundationFloors: null })).toBe(false);
    expect(forFoundation({ floors: 1, foundationFloors: 10 })).toMatchObject({ floors: 10, buildingFloors: 10 });
    const same = { floors: 4, foundationFloors: null };
    expect(forFoundation(same)).toBe(same);
  });

  it('sizes the piles for the foundation floors and the columns for the floors built now', () => {
    const i = { ...one(), foundationFloors: 10 };
    const plan = planFromReport(forFoundation(i), choices)!;
    const r = chosenFoundation(i, plan);
    // Piles and caps as for 10 floors...
    expect(r).toMatchObject({ pileCount: plan.patch.pileCount, pileDia: plan.patch.pileDia, pileLength: plan.patch.pileLength, capConcrete: plan.patch.capConcrete });
    const own = chosenFoundation(one(), planFromReport(one(), choices));
    expect(r.pileCount as number).toBeGreaterThan(own.pileCount as number);
    // ...but the columns, and everything else, as for the 1 floor built now.
    expect(r.columnWidth).toBe(own.columnWidth);
    expect(r.columnWidth as number).toBeLessThan(plan.patch.columnWidth as number);
    expect(r.floors).toBe(1);
    expect(calculateEstimate(r).volumes.area.sqft).toBe(calculateEstimate(own).volumes.area.sqft);
    // Left empty, it is the same as before this setting.
    expect(chosenFoundation(one(), planFromReport(one(), choices))).toEqual({ ...one(), ...planFromReport(one(), choices)!.patch });
  });

  it('puts the building on footings for 0 foundation floors, even when tall, and warns then', () => {
    const r = chosenFoundation({ ...one(), foundationFloors: 0 }, null);
    expect(r.pileCount).toBe(0);
    expect(r.capConcrete as number).toBeGreaterThan(0);
    expect(footingsTooTall(r)).toBe(false);
    // 6 floors is above the usual footing limit (5): footings (here a raft) all the same, with a warning.
    const tall = { ...base, floors: 6, units: 2, unitArea: 1500, plotKatha: 10, foundationFloors: 0 };
    const t = chosenFoundation(tall, null);
    expect(t.pileCount).toBe(0);
    expect(t.capConcrete as number).toBeGreaterThan(0);
    expect(footingsTooTall(t)).toBe(true);
    // Without a report and without the setting, a 6-floor building is on piles on the assumed soil friction.
    const piled = chosenFoundation({ ...tall, foundationFloors: null }, null);
    expect([piled.pileCount as number > 0, piled.pileWithoutTest]).toEqual([true, true]);
    // Changed 2026-12-17: 8 floors had no foundation here. The 10% added on top of the load is gone (the stairs, lift
    // walls and parapet were already counted), so on 100 kN/m² a raft now carries 8 floors, with the warning. From 9
    // floors even a raft cannot: no foundation is counted, and the warning stays.
    // 2026-12-18 BNBC loads: the heavier load (finishes, the roof's live load) leaves 8 floors without a raft too; and
    // where neither footings nor a raft fit, piles for the floors built now are counted (the owner's rule: every
    // building gets a foundation), so 8 and 9 floors are on assumed piles.
    const eight = chosenFoundation({ ...tall, floors: 8 }, null);
    expect([eight.pileCount, eight.capConcrete, footingsTooTall(eight), eight.pileWithoutTest]).toEqual([68, 88.2, true, true]);
    const nine = chosenFoundation({ ...tall, floors: 9 }, null);
    expect([(nine.pileCount as number) > 0, (nine.capConcrete as number) > 0, footingsTooTall(nine), nine.pileWithoutTest]).toEqual([true, true, true, true]);
  });

  it('uses a signed pile design only for the floors it was signed for', () => {
    expect(designFits(null, 10)).toBe(false);
    expect(designFits({ floors: 10 }, 10)).toBe(true);
    expect(designFits({ floors: 10 }, 1)).toBe(false); // the bug: a 10-floor design was used for 1 floor
    expect(designFits({ floors: 10 }, 0)).toBe(false);
    expect(designFits({ floors: null }, 1)).toBe(true); // signed before the floors were recorded
    expect(designFits({}, 0)).toBe(false);
  });
});

describe('choosing the foundation', () => {
  const choices = PILE_CHOICES.map((c) => ({ ...c, capacity: cap(c.pileDia * c.pileLength * 30) }));
  const building = (floors: number, more: Inputs = {}) => ({ ...base, floors, units: 2, unitArea: 1500, plotKatha: 5, ...more });
  const choose = (i: Inputs, soil: ReturnType<typeof shallowSoil> = null, report = true) =>
    chooseFoundation(i, { plan: planFromReport(forFoundation(i), choices), soil, report });
  const firm = { bearing: 150, borehole: 'BH-1', depth: 1.5, soil: 'sand', n: 15, factor: 10, soft: null };

  it('reads the bearing capacity and soft ground near footing level from the SPT readings', () => {
    const hole = (code: string, spt: [number, string, number][]) => ({ code, spt: spt.map(([depth_m, soil, n_field]) => ({ depth_m, soil, n_field, n60: null })) });
    // Sand 10 × N, clay and silt 6 × N, the weakest reading from 1.5 to 3 m in any borehole.
    expect(shallowSoil([hole('BH-1', [[0.5, 'clay', 1], [1.5, 'sand', 12], [3, 'sand', 15], [6, 'clay', 2]]), hole('BH-2', [[1.5, 'clay', 20], [3, 'silt', 9]])]))
      .toEqual({ bearing: 54, borehole: 'BH-2', depth: 3, soil: 'silt', n: 9, factor: 6, soft: null });
    // The clay factor is the engineer's: 8 × N instead of 6 × N.
    expect(shallowSoil([hole('BH-2', [[1.5, 'clay', 20], [3, 'silt', 9]])], 8)).toMatchObject({ bearing: 72, factor: 8, n: 9 });
    // N below 4 from 1.5 to 4.5 m is soft ground; above 1.5 m and below 4.5 m it does not count.
    expect(shallowSoil([hole('BH-1', [[0.5, 'clay', 1], [1.5, 'sand', 12], [4.5, 'clay', 3], [6, 'clay', 1]])])!.soft).toEqual({ borehole: 'BH-1', depth: 4.5, n: 3 });
    // Without a reading at footing level, the first one below it, down to 4.5 m.
    expect(shallowSoil([hole('BH-1', [[4, 'sand', 8]])])).toMatchObject({ bearing: 80, depth: 4 });
    expect(shallowSoil([hole('BH-1', [[6, 'sand', 8]])])).toBeNull();
    // N60, when the report has it, is used.
    expect(shallowSoil([{ code: 'BH-1', spt: [{ depth_m: 2, soil: 'sand', n_field: 20, n60: 10 }] }])!.bearing).toBe(100);
  });

  it('puts a small building on firm ground on footings, even with a soil report: no piles', () => {
    for (const floors of [1, 2]) {
      const c = choose(building(floors, { soilBearing: 150 }), firm);
      expect(c.kind, String(floors)).toBe('footing');
      expect(c.inputs.pileCount).toBe(0);
      expect(c.inputs.capConcrete as number).toBeGreaterThan(0);
      expect(c.why.en).toContain('150 kN/m²');
      expect(c.warn).toBeNull();
    }
  });

  it('uses piles above 5 floors, on soft ground, and where the soil cannot carry footings or a raft', () => {
    const ten = choose(building(10, { soilBearing: 150 }), firm);
    // 2026-12-18 BNBC loads: the heavier load puts these piles on a pile raft, where the soil under it carries part of
    // the load, so the plan is compared for the same building on the same 150 kN/m² (180 piles; 188 on 100 kN/m²).
    expect([ten.kind, ten.inputs.pileCount]).toEqual(['pile', planFromReport(building(10, { soilBearing: 150 }), choices)!.patch.pileCount]);
    expect(ten.plan!.pileRaft).toBe(true);
    expect(ten.why.en).toBe('Piles, because 10 floors are too heavy for footings.');
    const soft = choose(building(1, { soilBearing: 150 }), { ...firm, soft: { borehole: 'BH-2', depth: 3.048, n: 2 } });
    expect(soft.kind).toBe('pile');
    expect(soft.why.en).toBe('Piles, because the ground is soft in BH-2 at 3 m (N = 2).');
    const weak = choose(building(3, { soilBearing: 10 }), { ...firm, bearing: 10 });
    expect(weak.kind).toBe('pile');
    expect(weak.why.en).toContain('cannot carry this load');
  });

  it('uses a raft when footings would not fit or cover more than half the ground, while the soil carries the building on it', () => {
    // On the ground only (the user's choice of footings shows what the ground gives), and the app's own choice.
    const ground = (q: number) => chooseFoundation(building(4, { soilBearing: q, foundationType: 'footing' }), { plan: null, soil: null, report: true });
    const auto = (q: number) => choose(building(4, { soilBearing: q }), { ...firm, bearing: q });
    const kinds = new Set<string>();
    for (let q = 10; q <= 400; q += 5) {
      const g = ground(q);
      kinds.add(g.kind);
      // Separate footings only while they cover at most half the ground; a raft above that is not a reason for piles.
      // Since 2026-12-17 combined footings (one long footing under each line of columns) come before the raft: they
      // are 'footing' too, so the check is split by kind (the owner's decision): separate ones at most half the
      // ground, combined ones at most 75% (COMBINED.share).
      const f = g.kind === 'footing' ? footingDetail(g.inputs)! : null;
      if (f && !f.combined) expect(footingShare(g.inputs), String(q)).toBeLessThanOrEqual(RAFT.share);
      if (f?.combined) {
        const grid = columnGrid(g.inputs);
        expect(f.groups.reduce((a, x) => a + x.caps * x.a * x.b, 0) / (grid.lengthM * grid.widthM), String(q)).toBeLessThanOrEqual(COMBINED.share);
      }
      expect(auto(q).kind, String(q)).toBe(g.kind === 'none' ? 'pile' : g.kind);
    }
    // 2026-12-18 (the owner's rule: every building gets a foundation): where footings were asked for and neither they
    // nor a raft fit, piles are counted, not "no foundation".
    expect([...kinds].sort()).toEqual(['footing', 'mat', 'pile']);
  });

  it('follows the type the user chose, and warns when the soil or the building does not support it', () => {
    const mat = choose(building(1, { soilBearing: 150, foundationType: 'mat' }), firm);
    expect([mat.kind, mat.inputs.pileCount, mat.warn]).toEqual(['mat', 0, null]);
    const footing = choose(building(8, { soilBearing: 150, foundationType: 'footing' }), firm);
    expect(footing.inputs.pileCount).toBe(0);
    expect(footing.warn?.en).toContain('8-floor building is not usually on a shallow foundation');
    const piles = choose(building(1, { soilBearing: 150, foundationType: 'pile' }), firm);
    expect([piles.kind, piles.why.en]).toEqual(['pile', 'You chose piles.']);
    const noReport = chooseFoundation(building(1, { foundationType: 'pile' }), { plan: null, soil: null, report: false });
    expect([noReport.kind, noReport.source, noReport.why.en]).toEqual(['pile', 'assumedPiles', 'You chose piles.']);
    expect(noReport.warn?.en).toBe('There is no soil report, so the piles are worked out on an assumed soil: the SPT readings of the app\'s two sample soil reports, the lower of the two, with at least 6 kN/m² of friction in soft layers. Approximate, soil report needed; the number and length of the piles will change after a soil test.');
  });

  it('without a report, puts small buildings on footings or a raft and taller ones on piles on the assumed friction', () => {
    const none = (i: Inputs) => chooseFoundation(i, { plan: null, soil: null, report: false });
    // 1 floor, no report: footings.
    expect(none(building(1))).toMatchObject({ kind: 'footing', source: 'footing', plan: null });
    // Changed 2026-12-17: it was a raft. The footings' own weight was counted twice (in the load that sized them, and in
    // the 10% they add for themselves); without that they cover about 43% of the ground on the assumed 100 kN/m².
    expect(none(building(3)).source).toBe('footing');
    // 8 floors, no report, 100 kN/m²: not footings, so piles on the assumed 6 kN/m², never no foundation.
    const eight = none({ ...base, floors: 8, units: 4, unitArea: 1200, plotKatha: 10, soilBearing: 100 });
    expect([eight.kind, eight.source, eight.inputs.pileWithoutTest]).toEqual(['pile', 'assumedPiles', true]);
    expect(eight.inputs.pileCount as number).toBeGreaterThan(0);
    expect(calculateEstimate(eight.inputs).cost.piles).toBeGreaterThan(0);
    expect(eight.plan!.patch.pileCount).toBe(eight.inputs.pileCount);
    expect(eight.why.en).toBe('Piles, because 8 floors are too heavy for footings.');
    // 2 flats of 1500 sq ft on 5 katha: piles on the assumed soil at 8 and 10 floors as well, up to 80 ft long.
    for (const floors of [8, 10]) {
      const c = none(building(floors));
      expect(c.source, String(floors)).toBe('assumedPiles');
      expect(c.inputs.pileLength as number).toBeLessThanOrEqual(24.4);
    }
    // Where the raft fails (weak ground), assumed piles too.
    expect(none(building(4, { soilBearing: 20 })).source).toBe('assumedPiles');
  });

  it('counts the closest pile raft when even the assumed piles do not fit, and marks a missing foundation incomplete', () => {
    // Changed 2026-12-18: this was 12 floors of one 1200 sq ft flat. With the 10% gone from the load (2026-12-17) and,
    // when no usual pile fits, wider piles, longer piles and a pile raft tried in turn (the owner's order), 12 floors
    // now stand on 80 piles 3 widths apart. 18 floors of the same flat still find nothing that fits.
    const twelve = chooseFoundation(building(12, { units: 1, unitArea: 1200, soilBearing: 100 }), { plan: null, soil: null, report: false });
    // 2026-12-18 sanity grid: 53 piles under a pile raft, not 80 under separate caps: the cheaper of the two is taken.
    // 2026-12-20: 51, as the lift walls now take the place of 8.7 m of brick wall a floor (the owner's order), which
    // makes the building a little lighter.
    expect([twelve.source, twelve.inputs.pileCount, twelve.inputs.pileRaft]).toEqual(['assumedPiles', 51, true]);
    const i = building(18, { units: 1, unitArea: 1200, soilBearing: 100 });
    const c = chooseFoundation(i, { plan: null, soil: null, report: false });
    // The cheapest assumed piles need more room than the building has at the usual spacing.
    const a = assumedPiles(i);
    expect(a.fits).toBe(false);
    expect(a.plan!.patch.pileCount as number).toBeGreaterThan(pileRoom({ ...forFoundation(i), ...a.plan!.patch }));
    // 2026-12-18 (the owner: never no foundation): the pile raft closest to fitting is counted, marked for the engineer.
    expect([c.kind, c.source, c.inputs.pileRaft, c.inputs.pileWithoutTest]).toEqual(['pile', 'assumedPiles', true, true]);
    expect(c.inputs.pileCount as number).toBeGreaterThan(pileRoom({ ...forFoundation(i), ...c.inputs }));
    expect(c.warn!.en).toContain('[VERIFY with the engineer]');
    expect(c.warn!.en).toContain('the closest option is counted');
    expect(notIncluded(calculateEstimate(c.inputs), 'en', c.source)).not.toContain(NO_FOUNDATION.en);
    // An estimate with no foundation (only one saved without piles or footings now) is still marked incomplete.
    const bare = { ...c.inputs, pileCount: 0, capConcrete: 0, quakePiles: 0, pileRaft: false };
    const r = calculateEstimate(bare);
    expect(sourceOf(bare, r)).toBe('none');
    expect(costName(r, 'en', 'none')).toBe('Incomplete – no foundation: subtotal');
    expect(notIncluded(r, 'en', 'none').startsWith(NO_FOUNDATION.en)).toBe(true);
    // The flat's share says it leaves the foundation out.
    expect(flatShareText(bare)![1]).toContain('without the foundation');
    // With a foundation, it is never said to be missing.
    const piled = chooseFoundation(building(6), { plan: null, soil: null, report: false });
    expect(notIncluded(calculateEstimate(piled.inputs), 'en', piled.source)).not.toContain(NO_FOUNDATION.en);
    expect(flatShareText(piled.inputs)![1]).toContain('piles and foundation included');
  });

  it('names the foundation by its source, and says footings only for footings', () => {
    const none = (i: Inputs) => chooseFoundation(i, { plan: null, soil: null, report: false });
    for (const [i, source, name] of [
      [building(1), 'footing', 'Estimated building cost, on footings'],
      // Changed 2026-12-17: building(3) was on a raft until the footings' own weight stopped being counted twice; it is
      // on separate footings now, so a raft is named with the user's choice of one.
      [building(3), 'footing', 'Estimated building cost, on footings'],
      [building(3, { foundationType: 'mat' }), 'raft', 'Estimated building cost, on a raft'],
      [building(6), 'assumedPiles', 'Building cost on assumed piles: approximate, soil report needed'],
    ] as [Inputs, string, string][]) {
      const c = none(i);
      const r = calculateEstimate(c.inputs);
      expect([c.source, sourceOf(c.inputs, r), costName(r, 'en', c.source)]).toEqual([source, source, name]);
      const said = [c.why.en, c.warn?.en ?? '', costName(r, 'en', c.source)].join(' ');
      if (source !== 'footing') expect(said).not.toMatch(/footings are counted|on footings/);
    }
    // A signed design is used as it is, and it is never marked as assumed piles.
    const d = chooseFoundation({ ...building(6), pileCount: 50, pileWithoutTest: true }, { plan: null, soil: null, report: false, design: true });
    expect([d.source, d.inputs.pileCount, d.inputs.pileWithoutTest]).toEqual(['design', 50, false]);
  });

  it('a foundation for 6 floors under 1 floor built now is the 6-floor building’s foundation', () => {
    const none = (i: Inputs) => chooseFoundation(i, { plan: null, soil: null, report: false });
    const one = none(building(1, { foundationFloors: 6 }));
    const six = none(building(6));
    expect(one.source).toBe('assumedPiles');
    for (const k of ['pileCount', 'pileDia', 'pileLength', 'capConcrete']) expect(one.inputs[k], k).toBe(six.inputs[k]);
    // The columns are for the 1 floor built now.
    expect(one.inputs.columnWidth as number).toBeLessThanOrEqual(six.inputs.columnWidth as number);
  });

});

describe('a pile raft', () => {
  it('replaces caps that would cover most of the ground under the building', () => {
    // Like the 10-floor estimate on 10 katha: 4 flats of 1,120 sq ft, about 190 piles of 610 mm.
    // 2026-12-18: with no soil layers known the piles are now taken as in clay, and this building then goes on a pile
    // raft. This test checks caps that merge into one raft, so its soil is set to sand (clay share 0); the clay case is
    // the next test.
    const i = { ...base, floors: 10, units: 4, unitArea: 1120, pileClayShare: 0 };
    const choices = PILE_CHOICES.map((c) => ({ ...c, capacity: cap(c.pileDia * c.pileLength * 22), clayShare: 0 }));
    const plan = planFromReport(i, choices)!;
    const next: Inputs = { ...i, ...plan.patch };
    const caps = capDetail(next)!;
    expect(caps.raft).toBe(true);
    expect(caps.caps).toBe(1);
    expect(caps.groups[0].piles).toBe(next.pileCount);
    const g = columnGrid(next);
    // The raft reaches past the outer piles, and the estimate's cap concrete is the raft's.
    expect(caps.groups[0].a).toBeCloseTo(g.lengthM + (next.pileDia as number) + 0.3, 1);
    expect(next.capConcrete).toBe(Math.ceil(caps.m3 * 10) / 10);
    expect(caps.groups[0].a * caps.groups[0].b).toBeLessThan(1.5 * g.footprintM2);
    // Few piles keep separate caps.
    // 2026-12-18 sanity grid: the plan is now a designed pile raft (cheaper than the caps), so the caps are asked for.
    expect(capDetail({ ...next, pileRaft: false, pileCount: 30, columnCount: g.columns })?.raft).toBeUndefined();
    // The pit is dug for the whole raft, which is larger than the building.
    const v = calculateEstimate(next).volumes;
    const raftPit = (caps.groups[0].a + 0.6) * (caps.groups[0].b + 0.6);
    expect(raftPit).toBeGreaterThan(v.footprint);
    expect(v.excavation).toBeGreaterThan(v.footprint * 1);
    expect(v.excavation / raftPit).toBeGreaterThanOrEqual(1);
  });

  it('with no soil layers known (taken as clay), 4 flats of 1,120 sq ft on 10 floors go on the cheapest pile raft, after every width (2026-12-18)', () => {
    const i: Inputs = { ...base, floors: 10, units: 4, unitArea: 1120 };
    const all: PileChoice[] = [...PILE_CHOICES.map((c) => ({ ...c, stage: 0 })), ...extraPileChoices(27.4)]
      .map((c) => ({ ...c, capacity: cap(c.pileDia * c.pileLength * 22) }));
    const plan = planFromReport(i, all)!;
    expect(plan.pileRaft).toBe(true);
    const next: Inputs = { ...i, ...plan.patch };
    expect(next.pileCount as number).toBeLessThanOrEqual(pileRoom(next));
    expect(capDetail(next)!.raft).toBe(true);
    // Every width was tried: no size of 508, 610 or 762 mm fits under separate caps either.
    for (const c of all.filter((x) => x.pileDia >= 0.5)) {
      const one = planFromReport(i, [c])!;
      if (!one.pileRaft) expect(one.patch.pileCount as number, `${c.pileDia} x ${c.pileLength}`).toBeGreaterThan(pileRoom({ ...i, ...one.patch }));
    }
    // The raft chosen is the cheapest that fits of all the sizes.
    for (const c of all) {
      const one = planFromReport(i, [c])!;
      if (one.pileRaft) expect(plan.total, `${c.pileDia} x ${c.pileLength}`).toBeLessThanOrEqual(one.total);
    }
    // With the earthquake on, the raft has its earthquake piles.
    expect(next.quakePiles as number).toBeGreaterThan(0);
  });

  it('counts how many piles fit under the building 3 widths apart, and says when there are too many', () => {
    const i: Inputs = { ...base, floors: 10, units: 4, unitArea: 1120, pileDia: 0.61 };
    const g = columnGrid(i);
    const along = (m: number) => Math.floor(m / (3 * 0.61) + 1e-9) + 1;
    expect(pileRoom(i)).toBe(along(g.lengthM) * along(g.widthM));
    expect(pileRoom({ ...i, pileDia: 0 })).toBe(0);
    const room = pileRoom(i);
    const row = (n: number) => selfChecks({ ...i, pileCount: n, pileLength: 21 }, calculateEstimate({ ...i, pileCount: n, pileLength: 21 })).find((c) => c.id === 'pileRoom')!;
    expect(row(room).state).toBe('ok');
    expect(row(room + 1).state).toBe('high');
    expect(row(room + 1).why?.[1]).toMatch(/load test/);
  });

  it('chooses piles that fit when one size does, and with too many piles the steel note names the piles', () => {
    const i = { ...base, floors: 10, units: 4, unitArea: 1120 };
    const choices = PILE_CHOICES.map((c) => ({ ...c, capacity: cap(c.pileDia * c.pileLength * 22) }));
    const plan = planFromReport(i, choices)!;
    const next: Inputs = { ...i, ...plan.patch };
    const fits = choices.some((c) => {
      const p = planFromReport(i, [c]);
      return p && (p.patch.pileCount as number) <= pileRoom({ ...i, ...p.patch });
    });
    if (fits) expect(next.pileCount).toBeLessThanOrEqual(pileRoom(next));
    // Steel per sq ft with many piles: the note gives the figure without them.
    const heavy: Inputs = { ...next, pileCount: 400, pileDia: 0.61, pileLength: 24 };
    const steel = selfChecks(heavy, calculateEstimate(heavy)).find((c) => c.id === 'steel')!;
    expect(steel.state).toBe('high');
    expect(steel.why?.[1]).toMatch(/in the piles\. Without the piles it is/);
  });

  it('prices the caps in the piling table the same as the bill of quantities, lean concrete with its own mix', () => {
    const i: Inputs = { ...base, floors: 10, units: 4, unitArea: 1120, pileCount: 120, pileDia: 0.61, pileLength: 21 };
    const r = calculateEstimate(i);
    const boq = materialsByPart(i, r).find((x) => x.id === 'cap')!.amounts;
    const c = foundationCost(i, r).cap.concrete;
    for (const k of ['cement', 'sand', 'local_sand', 'stone', 'brick_chips'] as const) expect(c[k]).toBeCloseTo(boq[k], 6);
    expect(c.local_sand).toBeGreaterThan(0);
  });

  it('checks the earthquake push on the outer columns of a tall building on piles', () => {
    const i: Inputs = { ...base, floors: 10, units: 4, unitArea: 1120, pileCount: 190, pileDia: 0.61, pileLength: 21 };
    const r = calculateEstimate(i);
    const q = earthquakeCheck(i, r)!;
    // 30 m tall: T about 1 s, Sa about 7% of the weight.
    expect(q.T).toBeCloseTo(0.0466 * 30 ** 0.9, 6);
    expect(q.Sa).toBeCloseTo((2 / 3) * (0.2 / 5) * ((2.5 * 1.35 * 0.8) / q.T), 6);
    expect(q.V).toBeCloseTo(q.Sa * q.W, 6);
    expect(q.extraPiles).toBeGreaterThan(0);
    const row = selfChecks(i, r).find((x) => x.id === 'quake')!;
    expect(row.state).toBe(q.edgeIncrease > 0.1 ? 'high' : 'ok');
    expect(earthquakeCheck({ ...i, pileCount: 0 }, r)).toBeNull();
    // A low building has no such row.
    const low: Inputs = { ...i, floors: 3 };
    expect(selfChecks(low, calculateEstimate(low)).some((x) => x.id === 'quake')).toBe(false);
  });

  it('lists the settings as they count: paint on its own switch, and what "Automatic" came to', () => {
    const field = (k: string) => FIELDS.find((f) => f.key === k)!;
    const i: Inputs = { ...base, floors: 10, withFinishes: false, withPaint: true, withLift: 'no', withGenerator: 'auto' };
    // Combined round (owner, 2026-12-21): paint has its own switch; the old finishes switch no longer turns it off.
    expect(valueText(field('withPaint'), i, 'en')).toBe('Yes');
    expect(valueText(field('withPaint'), { ...i, withPaint: false }, 'en')).toBe('No');
    expect(valueText(field('withGenerator'), i, 'en')).toMatch(/\(not counted, as there is no lift\)$/);
    expect(valueText(field('withGenerator'), { ...i, withLift: 'yes' }, 'en')).toMatch(/\(counted\)$/);
    expect(valueText(field('withGenerator'), i, 'bn')).toMatch(/\(ধরা হয়নি, লিফট নেই\)$/);
  });

  it('says when the flats leave no room for the stairs, lift and lobby', () => {
    const i: Inputs = { ...base, floors: 10, units: 4, unitArea: 1120 };
    const row = (carpet: number) => selfChecks({ ...i, carpetArea: carpet }, calculateEstimate({ ...i, carpetArea: carpet })).find((x) => x.id === 'common');
    expect(row(900)?.state).toBe('ok');
    expect(row(1100)?.state).toBe('low');
    expect(selfChecks(i, calculateEstimate(i)).some((x) => x.id === 'common')).toBe(false);
  });

  it('says the foundation is missing, instead of blaming the plaster, when a tall building has none yet', () => {
    const i: Inputs = { ...base, floors: 10, units: 4, unitArea: 1120, pileCount: 0, capConcrete: 0 };
    const checks = selfChecks(i, calculateEstimate(i));
    expect(checks[0]).toMatchObject({ id: 'foundation', state: 'low' });
    const cement = checks.find((x) => x.id === 'cement')!;
    expect(cement.state).toBe('low');
    expect(cement.why?.[1]).toMatch(/foundation .* is not in the estimate/);
    // With a foundation there is no such row.
    expect(selfChecks(base, calculateEstimate(base)).some((x) => x.id === 'foundation')).toBe(false);
  });

  it('keeps the usual cement when the tiles are not counted, as the floors then get a plain cement finish', () => {
    // Step 5: without tiles the floors get a plain cement (net finish) floor on the same 25 mm bed, so there is still a
    // bed and the usual range stays. Only the 12 mm behind the wall tiles goes.
    const on = calculateEstimate({ ...base, withTiles: true });
    const off = calculateEstimate({ ...base, withTiles: false });
    expect(on.quantities.bed.cement).toBeGreaterThan(0);
    expect(off.volumes.cementFloorArea).toBeCloseTo(off.volumes.area.m2, 9);
    expect(off.quantities.bed.cement).toBeGreaterThan(0);
    expect(off.quantities.bed.m3).toBeCloseTo(off.volumes.area.m2 * 0.025, 9);
    const usual = (i: Inputs, r: typeof on) => selfChecks(i, r).find((x) => x.id === 'cement')!.usual[1];
    // The top of the cement range is the admin's default, 0.56 from 2026-12-21 (owner's decision; it was 0.55).
    expect(usual({ ...base, withTiles: true }, on)).toBe('0.35 to 0.56 bags');
    expect(usual({ ...base, withTiles: false }, off)).toBe('0.35 to 0.56 bags');
  });
});

describe('the piling cost table', () => {
  it('uses the steel waste for steel, and lists pile heads and tests on their own lines, not as labour', () => {
    const i: Inputs = { ...base, floors: 10, units: 2, pileCount: 60, pileDia: 0.508, pileLength: 18.3, waste: 5, wasteSteel: 3 };
    const r = calculateEstimate(i);
    const c = foundationCost(i, r);
    expect(c.pile.steel).toBeCloseTo(r.quantities.pileSteel * 1.03, 6);
    expect(c.pile.byBar.reduce((a, [, kg]) => a + kg, 0)).toBeCloseTo(c.pile.steel, 6);
    expect(c.pile.extra.map((x) => x.id)).toEqual(['pileHead', 'integrity']);
    // The piling rate includes labour, so there is none left over on the pile materials.
    expect(c.pile.labour).toBeLessThan(1);
    expect(c.pile.materials + c.pile.labour + c.pile.work + c.pile.extra.reduce((a, x) => a + x.cost, 0)).toBeCloseTo(c.pile.total, 3);
    expect(c.cap.steel).toBeCloseTo(foundation(i).capSteelKg * 1.03, 6);
  });
});

describe('site costs', () => {
  it('breaks every pile head, tests every pile for integrity and carts the dug soil away', () => {
    const i = { ...base, floors: 4, units: 2, pileCount: 40 };
    const r = rows(i);
    expect(r.pileHead.quantity).toBe(40);
    expect(r.integrity.quantity).toBe(40);
    expect(r.loadTest).toBeUndefined();
    expect(r.carting.quantity).toBeCloseTo(calculateEstimate(i).volumes.excavation, 6);
    expect(rows({ ...i, pileCount: 0, capConcrete: 0 }).pileHead).toBeUndefined();
  });

  it('adds a substation and a fire system from 6 floors, and drops them from what is not included', () => {
    const five = { ...base, floors: 5, units: 2 };
    const six = { ...five, floors: 6 };
    expect(rows(five).substation).toBeUndefined();
    expect(rows(five).fire).toBeUndefined();
    expect(rows(six).substation.cost).toBe(3000000);
    expect(rows(six).fire.quantity).toBeCloseTo(calculateEstimate(six).volumes.area.sqft, 6);
    expect(rows({ ...five, withSubstation: 'yes', withFire: 'yes' }).substation).toBeDefined();
    expect(rows({ ...six, withSubstation: 'no', withFire: 'no' }).fire).toBeUndefined();
    const text = notIncluded(calculateEstimate({ ...six, rateBoredPile: 1000, plotKatha: 5 }), 'en');
    expect(text).not.toContain('substation');
    expect(text).not.toContain('fire system');
    expect(text).toContain('RAJUK and design fees');
    expect(notIncluded(calculateEstimate({ ...five, rateBoredPile: 1000, plotKatha: 5 }), 'en')).toBe(NOT_INCLUDED.en);
  });

  it('adds the fees the user enters as one amount', () => {
    const i = { ...base, floors: 5, units: 2, rateBoredPile: 1000, plotKatha: 5 };
    expect(rows(i).fees).toBeUndefined();
    const r = calculateEstimate({ ...i, feesAmount: 1500000 });
    expect(r.cost.works.rows.find((w) => w.id === 'fees')!.cost).toBe(1500000);
    expect(r.cost.total - calculateEstimate(i).cost.total).toBeCloseTo(1500000, 3);
    expect(notIncluded(r, 'bn')).not.toContain('রাজউক');
  });
});

describe('smaller columns higher up', () => {
  it('sizes each 3 floors for the floors above them, never below 300 mm', () => {
    const i = { ...base, floors: 10, columnWidth: 0.6, columnDepth: 0.5 };
    expect(columnStages(i).map((s) => [s.first, s.floors, s.width, s.depth])).toEqual([
      [0, 3, 0.6, 0.5], [3, 3, 0.55, 0.45], [6, 3, 0.4, 0.35], [9, 1, 0.3, 0.3]]);
    expect(columnStages({ ...i, floors: 3 })).toEqual([{ first: 0, floors: 3, width: 0.6, depth: 0.5 }]);
    expect(columnStages({ ...i, columnTaper: false })).toHaveLength(1);
    expect(columnStages({ ...i, columnWidth: 0.25, columnDepth: 0.25 }).every((s) => s.width === 0.25)).toBe(true);
  });

  it('saves concrete and steel, and the bar list matches the steel', () => {
    const i: Inputs = { ...base, floors: 10, columnWidth: 0.6, columnDepth: 0.6, pileCount: 0, capConcrete: 0 };
    const on = calculateEstimate(i); const off = calculateEstimate({ ...i, columnTaper: false });
    const c = i.columnCount * (i.columnHeight - i.slabThickness);
    expect(on.volumes.concrete.column).toBeCloseTo(c * (3 * 0.36 + 3 * 0.3025 + 3 * 0.16 + 0.09), 6);
    expect(off.volumes.concrete.column).toBeCloseTo(c * 10 * 0.36, 6);
    const f = foundation(i).column!;
    expect(f.steelKg).toBeCloseTo(i.columnCount * f.stages.reduce((a, s) => a + s.kgPerFloor * s.floors, 0), 6);
    expect(f.steelKg).toBeLessThan(foundation({ ...i, columnTaper: false }).column!.steelKg);
    expect(on.cost.total).toBeLessThan(off.cost.total);
  });

  it('prices the floors still to build with their own, smaller columns', () => {
    const i = { ...base, floors: 10, columnWidth: 0.6, columnDepth: 0.6 };
    const rest = partEstimate(i, 'addFloors', 7);
    const lowest = partEstimate(i, 'floor').bare!;
    expect(rest.floors).toBe(3);
    expect(rest.total).toBeLessThan(3 * lowest);
  });
});

describe('parts that add up to the total', () => {
  it('shares out whole units and hundredths exactly', () => {
    for (const [values, step] of [[[10.4, 20.4, 30.4], 1], [[0.333, 0.333, 0.334, 0], 0.01], [[1.6, 0, 2.7, 5.9], 1]] as const) {
      const total = boughtAmount(step === 1 ? 'cement' : 'sand', values.reduce((a: number, b: number) => a + b, 0));
      const out = shareOut([...values], total, step);
      expect(Math.round(out.reduce((a, b) => a + b, 0) * 100) / 100).toBe(total);
      out.forEach((o, k) => { expect(Math.abs(o - values[k])).toBeLessThan(step + 1e-9); if (values[k] === 0) expect(o).toBe(0); });
    }
    expect(boughtAmount('steel', 1234.2)).toBe(1235);
    expect(amountStep('steel')).toBe(1);
    expect(amountStep('sand')).toBe(0.01);
  });
});

describe('saved estimates', () => {
  it('keep their totals: new rates are 0, no load test, and their own overlap', async () => {
    const names = readdirSync(new URL('../supabase/migrations', import.meta.url)).sort();
    const split = names.findIndex((n) => n.includes('003700'));
    const pg = await openDatabase();
    await setUpDatabase(pg, { ...sqlFiles, migrations: sqlFiles.migrations.slice(0, split) }, false);
    await pg.exec(`insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-4000-8000-000000000001', 'old@x.local', '{}')`);
    await pg.exec(`insert into public.estimates (name, inputs, created_by)
      select 'Old', jsonb_object_agg(i.key, coalesce(to_jsonb(r.value), i.default_value)) || '{"floors":10,"pileCount":60,"columnWidth":0.6,"columnDepth":0.6}', '00000000-0000-4000-8000-000000000001'
      from public.estimator_inputs i left join public.rates r on r.key = i.rate_key`);
    const before = (await pg.query<{ inputs: Inputs }>('select inputs from public.estimates')).rows[0].inputs;
    await pg.exec(readFileSync(new URL(`../supabase/migrations/${names[split]}`, import.meta.url), 'utf8'));
    const { rows: [e] } = await pg.query<{ inputs: Inputs; missing: number }>(`select inputs,
      (select count(*)::int from public.estimator_inputs i where not e.inputs ? i.key) as missing from public.estimates e`);
    expect(e.missing).toBe(0);
    expect(e.inputs).toMatchObject({ withSubstation: 'auto', withFire: 'auto', pileLoadTest: false, columnTaper: false, ratePileHead: 0, feesAmount: 0, overlapPct: 0 });
    // Before this migration every floor had the same column size.
    expect(calculateEstimate(e.inputs).cost.total).toBe(calculateEstimate({ ...before, columnTaper: false }).cost.total);
    expect((await pg.query<{ d: string }>(`select default_value::text as d from public.estimator_inputs where key = 'overlapPct'`)).rows[0].d).toBe('35');
    await pg.close();
  }, 60000);
});
