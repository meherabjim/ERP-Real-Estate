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
import { earthquakeCheck, loadTestSaving, MAX_PER_CAP, PILE_CHOICES, planFromReport, preliminaryDesign } from '../src/estimator/design';
import { FIELDS } from '../src/estimator/fields';
import { capDetail, columnGrid, columnStages, foundation, foundationCost, pileRoom } from '../src/estimator/piling';
import { selfChecks } from '../src/estimator/selfCheck';
import { pileCheck, pileValueKn, type Capacity } from '../src/estimator/strict';
import { amountStep, boughtAmount, NOT_INCLUDED, notIncluded, valueText } from '../src/estimator/tables';
import { loadTests } from '../src/estimator/works';
import { sqlFiles } from './helpers';

let base: Inputs;
beforeAll(() => {
  base = { ...Object.fromEntries(FIELDS.map((f) => [f.key, f.value])), rateBoredPile: 1800, withElectrical: true, withWater: true, withFinishes: true, withBoundary: true,
    withCarting: true, withIntegrity: true, withFees: true }; // everything ticked, as these checks were written
});
const rows = (i: Inputs) => Object.fromEntries(calculateEstimate(i).cost.works.rows.map((r) => [r.id, r]));
const cap = (strict: number, tested = false): Capacity => ({ complete: true, boreholes: 2, missing: [], strict_kn: strict, design_kn: strict * 2, load_tested: tested });

describe('a planned pile load test', () => {
  it('uses the full pile value only when the report has no load test of its own', () => {
    expect(pileValueKn(cap(300), { pileLoadTest: false })).toBe(300);
    expect(pileValueKn(cap(300), { pileLoadTest: true })).toBe(600);
    expect(pileValueKn(cap(300, true), { pileLoadTest: true })).toBe(300);
    expect(pileValueKn({ complete: false, boreholes: 2, missing: ['BH-1'] }, { pileLoadTest: true })).toBeNull();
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
    expect(pileCheck({ ...i, ...tested.patch, pileLoadTest: true }, r, cap(1)).total).toBe((tested.patch.pileCount as number) * 2);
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
    expect(s.after).toBeLessThan(s.before);
    expect(s.saving).toBeCloseTo(planFromReport(i, choices)!.total - planFromReport({ ...i, pileLoadTest: true }, choices)!.total, 6);
    expect(loadTestSaving({ ...i, pileLoadTest: true }, choices)).toBeNull();
  });
});

describe('a pile raft', () => {
  it('replaces caps that would cover most of the ground under the building', () => {
    // Like the 10-floor estimate on 10 katha: 4 flats of 1,120 sq ft, about 190 piles of 610 mm.
    const i = { ...base, floors: 10, units: 4, unitArea: 1120 };
    const choices = PILE_CHOICES.map((c) => ({ ...c, capacity: cap(c.pileDia * c.pileLength * 22) }));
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
    expect(capDetail({ ...next, pileCount: 30, columnCount: g.columns })?.raft).toBeUndefined();
    // The pit is dug for the whole raft, which is larger than the building.
    const v = calculateEstimate(next).volumes;
    const raftPit = (caps.groups[0].a + 0.6) * (caps.groups[0].b + 0.6);
    expect(raftPit).toBeGreaterThan(v.footprint);
    expect(v.excavation).toBeGreaterThan(v.footprint * 1);
    expect(v.excavation / raftPit).toBeGreaterThanOrEqual(1);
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

  it('lists the settings as they count: paint off with the finishes, and what "Automatic" came to', () => {
    const field = (k: string) => FIELDS.find((f) => f.key === k)!;
    const i: Inputs = { ...base, floors: 10, withFinishes: false, withPaint: true, withLift: 'no', withGenerator: 'auto' };
    expect(valueText(field('withPaint'), i, 'en')).toBe('No (finishes are off)');
    expect(valueText(field('withPaint'), { ...i, withFinishes: true }, 'en')).toBe('Yes');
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

  it('lowers the usual cement by the tile bed when the tiles are not counted', () => {
    const on = calculateEstimate({ ...base, withFinishes: true });
    const off = calculateEstimate({ ...base, withFinishes: false });
    expect(on.quantities.bed.cement).toBeGreaterThan(0);
    expect(off.quantities.bed.cement).toBe(0);
    const usual = (i: Inputs, r: typeof on) => selfChecks(i, r).find((x) => x.id === 'cement')!.usual[1];
    expect(usual({ ...base, withFinishes: true }, on)).toBe('0.35 to 0.55 bags');
    expect(usual({ ...base, withFinishes: false }, off)).toBe('0.33 to 0.53 bags');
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
