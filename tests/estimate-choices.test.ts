/**
 * An estimate of only what the user wants (switches for the lift, generator, electrical work, water and sanitary work,
 * finishes and the boundary wall), and footings for a small building without a soil report.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { openDatabase, setUpDatabase } from '../src/backend/localDb';
import { calculateEstimate, homeCount, partEstimate, type Inputs } from '../src/estimator/calc';
import { assumedPileChoices, frameOnly, planFromReport } from '../src/estimator/design';
import { assumedCapacityKn } from '../src/estimator/assumedSoil';
import { pileValueKn } from '../src/estimator/strict';
import { FIELDS } from '../src/estimator/fields';
import { footingDetail, footingSize } from '../src/estimator/piling';
import { costName, notIncluded, NO_FOUNDATION } from '../src/estimator/tables';
import { COMBINED_SAVED, OLD_SCOPE, sqlFiles, step4Saved } from './helpers';

let base: Inputs;
beforeAll(() => {
  base = { ...Object.fromEntries(FIELDS.map((f) => [f.key, f.value])), rateBoredPile: 1800, withElectrical: true, withWater: true, withFinishes: true, withBoundary: true,
    withCarting: true, withIntegrity: true, withFees: true, ...OLD_SCOPE }; // everything ticked, as these checks were written
});

const noReport = (extra: Inputs): Inputs => {
  const i = { ...base, ...extra };
  return { ...i, ...frameOnly(i) };
};
const rows = (i: Inputs) => calculateEstimate(i).cost.works.rows.map((r) => r.id);

describe('what to include', () => {
  it('starts a new estimate with electrical, water, finishes and the boundary wall left out', () => {
    for (const k of ['withFinishes', 'withBoundary']) expect(FIELDS.find((f) => f.key === k)!.value, k).toBe(false);
    // Combined round (owner, 2026-12-21): electrical, water and paint are empty, which means by the kind of job (on
    // for flats of 2 floors or more, off for rooms and 1 floor; inputs.ts modeDefault).
    for (const k of ['withElectrical', 'withWater', 'withPaint']) expect(FIELDS.find((f) => f.key === k)!.value, k).toBeNull();
    expect(FIELDS.find((f) => f.key === 'pileWithoutTest')!.value).toBe(false);
  });

  it('with everything ticked, has a lift and generator only when the lift is chosen, even at 10 floors', () => {
    const ten = { ...base, floors: 10, units: 2, pileCount: 0, capConcrete: 0 };
    expect(rows(ten)).toEqual(expect.arrayContaining(['electrical', 'plumbing', 'water', 'septic', 'paint', 'doors']));
    expect(rows(ten)).not.toContain('lift');
    expect(rows(ten)).not.toContain('generator');
    expect(calculateEstimate(ten).volumes.concrete.liftWall).toBe(0);
    // Left out where the rules ask for one: listed as not included, with a warning.
    expect(notIncluded(calculateEstimate(ten), 'en')).toContain('lift');
    expect(notIncluded(calculateEstimate({ ...ten, floors: 3 }), 'en')).not.toContain('lift');
    expect(rows({ ...ten, withLift: 'yes' })).toEqual(expect.arrayContaining(['lift', 'generator']));
    expect(calculateEstimate({ ...ten, withLift: 'yes' }).volumes.concrete.liftWall).toBeGreaterThan(0);
  });

  it('turns each item off, and lists it as not included', () => {
    const six = { ...base, floors: 6, units: 2, pileCount: 0, capConcrete: 0, plotKatha: 5 };
    const all = calculateEstimate(six);
    // Tiles are their own tick since step 5, no longer under the finishes, so they are turned off on their own.
    const none = calculateEstimate({ ...six, withLift: 'no', withGenerator: 'no', withElectrical: false, withWater: false, withFinishes: false, withTiles: false, withBoundary: false, withSubstation: 'no', withFire: 'no',
      // Combined round (2026-12-21): paint, doors, the tanks and the DPC have their own switches.
      withPaint: false, withDoors: false, withWaterTank: false, withSeptic: false, withDpc: false });
    expect(none.cost.works.rows.map((r) => r.id).sort()).toEqual(['carting', 'earthwork', 'filling', 'roof', 'shuttering']);
    expect(none.volumes.concrete.liftWall).toBe(0);
    expect(none.quantities.total.tiles).toBe(0);
    expect(none.cost.total).toBeLessThan(all.cost.total * 0.8);
    const text = notIncluded(none, 'en');
    // Combined round (2026-12-21): the water lines, the tanks, paint and doors are listed on their own.
    for (const x of ['lift', 'generator', 'electrical work', 'water and sanitary lines', 'water tanks', 'septic tank', 'paint', 'doors and windows', 'boundary wall', 'substation', 'fire system']) expect(text).toContain(x);
    expect(notIncluded(all, 'en')).not.toContain('Electrical work');
  });

  it('adds a lift to a small building when asked, and a generator alone', () => {
    const three = { ...base, floors: 3, pileCount: 0, capConcrete: 0 };
    expect(rows({ ...three, withLift: 'yes' })).toEqual(expect.arrayContaining(['lift', 'generator']));
    expect(calculateEstimate({ ...three, withLift: 'yes' }).volumes.concrete.liftWall).toBeGreaterThan(0);
    expect(rows({ ...three, withGenerator: 'yes' })).toContain('generator');
    expect(rows({ ...three, withGenerator: 'yes' })).not.toContain('lift');
  });

  it('opens older estimates, which have no switches, with everything in once migration 5200 has written them in', () => {
    const old: Inputs = { ...base, floors: 6, pileCount: 0, capConcrete: 0 };
    // The combined round's switches (COMBINED_SAVED, migration 6600) are kept: this check is about migration 5200.
    for (const k of ['withLift', 'withGenerator', 'withElectrical', 'withWater', 'withFinishes', 'withBoundary', ...Object.keys(OLD_SCOPE).filter((k) => !(k in COMBINED_SAVED))]) delete old[k];
    // Since step 4 a missing switch is off, so without the migration such an estimate is the structure only.
    expect(calculateEstimate(old).cost.total).toBeLessThan(calculateEstimate({ ...base, floors: 6, pileCount: 0, capConcrete: 0 }).cost.total);
    // Their lift follows the old rule (from 6 floors), as "auto".
    expect(calculateEstimate(step4Saved(old)).cost.total).toBe(calculateEstimate({ ...base, floors: 6, pileCount: 0, capConcrete: 0, withLift: 'auto', withGenerator: 'auto' }).cost.total);
  });
});

describe('footings without a soil report', () => {
  it('sizes a footing on the assumed bearing capacity', () => {
    // 400 kN × 1.1 / 100 kN/m² = 4.4 m², so 2.1 m square (2.098 rounded up to 50 mm); 0.15 + 2.1 / 5 = 0.57, so 0.6 m deep.
    expect(footingSize(400, 100)).toEqual({ b: 2.1, h: 0.6 });
    // A small load still gets 1 m and 300 mm.
    expect(footingSize(20, 100)).toEqual({ b: 1, h: 0.35 });
  });

  it('puts a one-floor village house on footings, priced in full', () => {
    const i = noReport({ floors: 1, units: 1, unitArea: 1200 });
    const r = calculateEstimate(i);
    const f = footingDetail(i)!;
    expect(f.footing).toBe(true);
    expect(f.caps).toBe(i.columnCount);
    expect(i.capConcrete).toBeCloseTo(Math.ceil(f.m3 * 10) / 10, 6);
    expect(r.volumes.concrete.cap).toBeGreaterThan(5);
    expect(r.quantities.foundation.capSteelKg).toBeGreaterThan(0);
    expect(costName(r, 'en')).toBe('Estimated building cost, on footings');
    expect(notIncluded(r, 'en')).not.toContain(NO_FOUNDATION.en);
    // Bigger footings with weaker ground.
    expect(noReport({ floors: 1, units: 1, unitArea: 1200, soilBearing: 50 }).capConcrete).toBeGreaterThan(i.capConcrete);
  });

  it('uses one raft under the building when separate footings would not fit between the columns', () => {
    // Changed 2026-12-17: on 100 kN/m² this building was on a raft. The 10% added on top of the load is gone (the
    // stairs, lift walls and parapet were already counted), and combined footings are tried before the raft: on
    // 100 kN/m² it is on combined footings now, and the raft below is checked on 90 kN/m².
    const combined = footingDetail(noReport({ floors: 5, units: 2, unitArea: 1200, soilBearing: 100 }))!;
    // 2026-12-18 BNBC loads: a raft on 100 kN/m² too, as the service load grew (finishes 1.5 kN/m², the roof's live load).
    expect([combined.combined, combined.raft]).toEqual([undefined, true]);
    const i = noReport({ floors: 5, units: 2, unitArea: 1200, soilBearing: 90 });
    const r = calculateEstimate(i);
    const f = r.quantities.foundation.caps!;
    expect(f.raft).toBe(true);
    expect(f.caps).toBe(1);
    // The footprint plus 0.5 m all round, 0.25 + 5 × 0.05 = 0.5 m thick.
    const g = f.groups[0];
    expect(g.kind).toBe('raft');
    expect(g.h).toBe(0.5);
    expect(g.a * g.b).toBeGreaterThan(r.volumes.footprint);
    expect(i.capConcrete).toBeCloseTo(Math.ceil(f.m3 * 10) / 10, 6);
    expect(r.quantities.foundation.capSteelKg / (g.a * g.b)).toBeGreaterThan(20);
    expect(costName(r, 'en')).toBe('Estimated building cost, on a raft');
    // A raft costs more than footings would, and never less than nothing: 5 floors cost more a sq ft than 4 without it.
    const four = calculateEstimate(noReport({ floors: 4, units: 2, unitArea: 1200, soilBearing: 300 }));
    expect(r.cost.total).toBeGreaterThan(four.cost.total);
    // Ground too weak even for a raft: no foundation until there is a report.
    expect(noReport({ floors: 5, units: 2, unitArea: 1200, soilBearing: 40 }).capConcrete).toBe(0);
  });

  it('gives no footings above 5 floors', () => {
    expect(noReport({ floors: 6 }).capConcrete).toBe(0);
    expect(noReport({ floors: 5, units: 2, unitArea: 1200, soilBearing: 300 }).capConcrete).toBeGreaterThan(0);
    const tall = calculateEstimate(noReport({ floors: 6 }));
    // No foundation at all: the total is marked incomplete and the foundation leads what is not included.
    expect(costName(tall, 'en')).toBe('Incomplete – no foundation: subtotal');
    expect(notIncluded(tall, 'en').startsWith(NO_FOUNDATION.en)).toBe(true);
  });

  it('gives no footings when a soil report is attached but has no pile capacity', () => {
    const i: Inputs = { ...base, floors: 2 };
    expect({ ...i, ...frameOnly(i, false) }.capConcrete).toBe(0);
  });
});

describe('updating saved estimates', () => {
  it('adds the switches with everything on, and the assumed bearing capacity', async () => {
    const names = readdirSync(new URL('../supabase/migrations', import.meta.url)).sort();
    const split = names.findIndex((n) => n.includes('003600'));
    const pg = await openDatabase();
    await setUpDatabase(pg, { ...sqlFiles, migrations: sqlFiles.migrations.slice(0, split) }, false);
    await pg.exec(`insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-4000-8000-000000000001', 'old@x.local', '{}')`);
    await pg.exec(`insert into public.estimates (name, inputs, created_by)
      select 'Old', jsonb_object_agg(i.key, coalesce(to_jsonb(r.value), i.default_value)), '00000000-0000-4000-8000-000000000001'
      from public.estimator_inputs i left join public.rates r on r.key = i.rate_key`);
    const before = (await pg.query<{ inputs: Inputs }>('select inputs from public.estimates')).rows[0].inputs;
    await pg.exec(readFileSync(new URL(`../supabase/migrations/${names[split]}`, import.meta.url), 'utf8'));
    const { rows: [e] } = await pg.query<{ inputs: Inputs; missing: number }>(`select inputs,
      (select count(*)::int from public.estimator_inputs i where not e.inputs ? i.key) as missing from public.estimates e`);
    expect(e.missing).toBe(0);
    expect(e.inputs).toMatchObject({ withLift: 'auto', withGenerator: 'auto', withElectrical: true, withWater: true, withFinishes: true, withBoundary: true, soilBearing: 100, footingLoad: null });
    // Both as they are today, after the step-4 migration writes in the switches that were on when missing.
    expect(calculateEstimate(step4Saved(e.inputs)).cost.total).toBe(calculateEstimate(step4Saved(before)).cost.total);
    await pg.close();
  }, 60000);
});

describe('piles without a soil report', () => {
  it('sizes piles on the assumed soil, even for 1 floor', () => {
    const one = { ...base, floors: 1 };
    // The two sample reports' SPT readings, by the report's own method (friction and tip): the weaker report's weakest
    // borehole carries 475.2 kN on a 508 mm × 18.3 m pile (the report's own table gives 523 kN for its weakest).
    expect((one as Inputs).pileFriction).toBe(6);
    const c = assumedPileChoices(one).find((x) => x.pileDia === 0.508 && x.pileLength === 18.3)!.capacity!;
    // 2026-12-18 BNBC loads: 452.6 kN, not 475.2: the capacity is now the lower of the usual SPT method and BNBC's.
    expect(c).toMatchObject({ complete: true, from_spt: true, fs_used: 3, load_tested: false, strict_kn: 452.6 });
    expect(c.strict_kn).toBe(assumedCapacityKn(0.508, 18.3, 6)!.kn);
    const plan = planFromReport(one, assumedPileChoices(one))!;
    expect(plan.patch.pileCount).toBeGreaterThan(0);
    const piled = calculateEstimate({ ...one, ...plan.patch });
    expect(piled.quantities.foundation.pile).toBeTruthy();
    // A higher friction floor gives fewer or the same piles. A planned load test acts as with a report's SPT values:
    // the safety factor comes down from 3 to 2.
    const firm = planFromReport({ ...one, pileFriction: 40 }, assumedPileChoices({ ...one, pileFriction: 40 }))!;
    expect(firm.perPileKn).toBeGreaterThanOrEqual(plan.perPileKn);
    expect(pileValueKn(c, { ...one, pileLoadTest: true })).toBeCloseTo((c.strict_kn! * 3) / 2, 6);
  });
});

describe('the ground floor', () => {
  const six = () => ({ ...base, floors: 6, units: 2, pileCount: 0, capConcrete: 0 });

  it('with flats, the same as before: every floor alike', () => {
    expect(calculateEstimate({ ...six(), groundUse: 'flats', groundUnits: null }).cost.total).toBe(calculateEstimate(six()).cost.total);
    expect(calculateEstimate({ ...six(), groundUnits: 2 }).cost.total).toBe(calculateEstimate(six()).cost.total);
  });

  it('as parking, has no flats, inner walls or tiles there, and the flats pay for it', () => {
    const flats = calculateEstimate(six());
    const parking = calculateEstimate({ ...six(), groundUse: 'parking' });
    expect(homeCount({ ...six(), groundUse: 'parking' })).toBe(10);
    expect(parking.volumes.wall).toBeLessThan(flats.volumes.wall);
    expect(parking.volumes.tileArea).toBeLessThan(flats.volumes.tileArea);
    expect(parking.volumes.concrete.slab).toBe(flats.volumes.concrete.slab); // the frame is the same
    // One flat's share: the whole building over the 10 flats above the parking.
    expect(partEstimate({ ...six(), groundUse: 'parking' }, 'flat').total).toBeCloseTo(parking.cost.total / 10, 6);
    // One floor is still the building over its 6 floors.
    expect(partEstimate({ ...six(), groundUse: 'parking' }, 'floor').total).toBeCloseTo(parking.cost.total / 6, 6);
  });

  it('as one house, counts one home and shares the cost by floor area', () => {
    const i = { ...six(), groundUse: 'house' };
    expect(homeCount(i)).toBe(11);
    // The house takes a whole floor (2 flats' area), so a flat pays 1/12 of the building.
    expect(partEstimate(i, 'flat').total).toBeCloseTo(calculateEstimate(i).cost.total / 12, 6);
  });

  it('with fewer, larger flats, changes the room walls and shares by area', () => {
    const one = { ...six(), groundUnits: 1 };
    expect(homeCount(one)).toBe(11);
    expect(calculateEstimate(one).volumes.wall).toBeLessThan(calculateEstimate(six()).volumes.wall);
    expect(partEstimate(one, 'flat').total).toBeCloseTo(calculateEstimate(one).cost.total / 12, 6);
  });
});

describe('a switch for every work priced on its own', () => {
  it('turns each one off and lists it as not included', () => {
    const i = { ...base, floors: 3, pileCount: 40, capConcrete: 10 };
    const all = calculateEstimate(i).cost.works.rows.map((r) => r.id);
    for (const id of ['earthwork', 'filling', 'shuttering', 'roof', 'carting', 'pileHead', 'integrity']) expect(all, id).toContain(id);
    const off = calculateEstimate({ ...i, withEarthwork: false, withFilling: false, withShuttering: false, withRoof: false, withCarting: false, withPileHead: false, withIntegrity: false, withFees: false });
    const ids = off.cost.works.rows.map((r) => r.id);
    for (const id of ['earthwork', 'filling', 'shuttering', 'roof', 'carting', 'pileHead', 'integrity', 'fees']) expect(ids, id).not.toContain(id);
    const text = notIncluded(off, 'en');
    for (const x of ['Excavation for the foundation', 'Sand filling under the ground floor', 'Shuttering', 'Roof waterproofing', 'Carting away dug soil', 'Breaking the pile heads', 'Pile integrity tests']) expect(text.toLowerCase()).toContain(x.toLowerCase());
  });

  it('starts new estimates without carting, integrity tests, fees, sand filling and roof waterproofing', () => {
    const v = (k: string) => FIELDS.find((f) => f.key === k)!.value;
    expect([v('withEarthwork'), v('withShuttering'), v('withPileHead')]).toEqual([true, true, true]);
    // Structure only by default (step 4 of the plan): roof waterproofing and sand filling are ticked by the user.
    expect([v('withCarting'), v('withIntegrity'), v('withFees'), v('withRoof'), v('withFilling')]).toEqual([false, false, false, false, false]);
  });
});

describe('the parts of the finishes', () => {
  it('paint, doors and windows, and tiles each turn off on their own', () => {
    const i = { ...base, floors: 3, pileCount: 0, capConcrete: 0, withFinishes: true };
    const ids = (x: Inputs) => calculateEstimate(x).cost.works.rows.map((r) => r.id);
    expect(ids(i)).toEqual(expect.arrayContaining(['paint', 'doors']));
    expect(ids({ ...i, withPaint: false })).not.toContain('paint');
    expect(ids({ ...i, withPaint: false })).toContain('doors');
    expect(ids({ ...i, withDoors: false })).not.toContain('doors');
    expect(calculateEstimate({ ...i, withTiles: false }).quantities.total.tiles).toBe(0);
    expect(calculateEstimate({ ...i, withTiles: false }).cost.works.rows.map((r) => r.id)).toContain('paint');
    expect(notIncluded(calculateEstimate({ ...i, withTiles: false }), 'en').toLowerCase()).toContain('tiles');
    // Combined round (owner, 2026-12-21): each item has its own switch; the old finishes switch no longer hides paint.
    expect(ids({ ...i, withFinishes: false, withPaint: true })).toContain('paint');
    expect(calculateEstimate({ ...i, withFinishes: false, withPaint: true }).cost.total).toBeGreaterThan(calculateEstimate({ ...i, withFinishes: false, withPaint: false }).cost.total);
  });
});
