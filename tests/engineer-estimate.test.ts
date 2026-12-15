/**
 * The estimate worked out the way an engineer does: beam and slab bars with their ring spacing, stairs, lift walls,
 * stone or brick chips, two sands, plaster, and the work priced as finished work. The numbers are worked out by hand.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { openDatabase, setUpDatabase } from '../src/backend/localDb';
import { beamDetail, slabDetail, stairM3 } from '../src/estimator/bars';
import { steelBySize } from '../src/estimator/boq';
import { aggregates, calculateEstimate, type Inputs } from '../src/estimator/calc';
import { FIELDS } from '../src/estimator/fields';
import { localAmount, localRate, resultRows } from '../src/estimator/tables';
import { workQuantities } from '../src/estimator/works';
import { OLD_SCOPE, sqlFiles } from './helpers';

let base: Inputs;
beforeAll(() => {
  base = { ...Object.fromEntries(FIELDS.map((f) => [f.key, f.value])), rateBoredPile: 1800, withElectrical: true, withWater: true, withFinishes: true, withBoundary: true,
    withCarting: true, withIntegrity: true, withFees: true, ...OLD_SCOPE }; // everything ticked, as these checks were written
});

describe('beam bars', () => {
  it('a 230 x 450 mm beam: 4 bottom and 2 top bars of 16 mm, 1 more on top near the columns, 10 mm rings at 90 and 190 mm', () => {
    // d = 450 - 40 cover - 10 ring - 8 (half a 16 mm bar) = 392 mm.
    // Bottom: 0.8% of 230 x 392 = 721 mm², a 16 mm bar is 201 mm², so 4. Top over the columns: 0.6% = 541 mm², so 3: 2 run through, 1 extra.
    const b = beamDetail(base, 0.23, 0.45, 100)!;
    expect([b.main, b.bottom, b.top, b.topExtra]).toEqual([16, 4, 2, 1]);
    // Near the columns: d/4 = 98, 8 x 16 = 128, 24 x 10 = 240, 300: 98, rounded down to 90 mm. Middle: d/2 = 196, so 190 mm.
    expect(b.rings).toMatchObject({ mm: 10, closeAt: 0.09, at: 0.19, closeLength: 0.9 });
    // A deep beam takes 20 mm bars; the engineer's sizes replace the rules.
    expect(beamDetail(base, 0.3, 0.6, 10)!.main).toBe(20);
    expect(beamDetail({ ...base, beamBarMm: 12, beamStirrupCloseAt: 100, beamStirrupAt: 150 }, 0.23, 0.45, 10)!.rings).toMatchObject({ mm: 8, closeAt: 0.1, at: 0.15 });
    // A grade beam has the same bars at the top as at the bottom.
    const gb = beamDetail(base, 0.25, 0.45, 50, true)!;
    expect(gb.top).toBe(gb.bottom);
    expect(gb.topExtra).toBe(0);
  });
});

describe('slab bars', () => {
  it('a 125 mm slab: 10 mm at 150 across, 200 along and on top over the beams, about 11.3 kg a m²', () => {
    const s = slabDetail(base, 100, 0.125)!;
    expect([s.mm, s.at, s.longAt]).toEqual([10, 0.15, 0.2]);
    // (1/0.15 + 1/0.2 + 2 x 0.5/0.2) bars a metre x 0.617 kg/m x 1.1 for laps.
    expect(s.kgPerM2).toBeCloseTo((1 / 0.15 + 1 / 0.2 + 1 / 0.2) * (100 / 162) * 1.1, 9);
    // Never further apart than 3 times the thickness, and never less than 0.18% each way.
    expect(slabDetail({ ...base, slabBarAt: 450 }, 100, 0.1)!.at).toBeCloseTo(0.3, 9);
    expect(slabDetail({ ...base, slabBarMm: 8, slabBarAt: 400 }, 100, 0.15)!.at).toBeCloseTo((Math.PI * 16) / (0.0018 * 150000), 9);
  });
});

describe('stairs and lift', () => {
  it('one stair between floors 3 m apart is about 2.32 m³', () => {
    // 20 risers of 150 mm, 10 a flight, 9 treads of 250 mm: each flight 2.25 m long and 1.5 m high, 2.704 m on the slope.
    // Waist 2 x 2.704 x 1.2 x 0.15 = 0.973, steps 20 x ½ x 0.15 x 0.25 x 1.2 = 0.45, landings 2 x 2.5 x 1.2 x 0.15 = 0.9.
    expect(stairM3(3)).toBeCloseTo(0.9735 + 0.45 + 0.9, 3);
    const r = calculateEstimate({ ...base, floors: 4, stairCount: 2 });
    expect(r.volumes.concrete.stair).toBeCloseTo(8 * stairM3(3), 9);
  });
  it('a lift only when chosen, whatever the floors; a second one above 40 flats, and a generator with it', () => {
    const v = (floors: number, units: number, withLift: string) => {
      const i = { ...base, floors, units, withLift };
      return workQuantities(i, calculateEstimate(i).volumes);
    };
    // A new estimate starts without a lift, even at 10 floors.
    expect(base.withLift).toBe('no');
    expect([v(10, 2, 'no').lift, v(10, 2, 'no').generator]).toEqual([0, 0]);
    expect([v(3, 2, 'yes').lift, v(3, 2, 'yes').generator]).toEqual([1, 1]);
    expect(v(11, 4, 'yes').lift).toBe(2);
    expect(calculateEstimate({ ...base, floors: 10 }).volumes.concrete.liftWall).toBe(0);
    expect(calculateEstimate({ ...base, floors: 6, withLift: 'yes' }).volumes.concrete.liftWall).toBeGreaterThan(0);
    // Older estimates saved with "auto" keep the old rule: a lift from 6 floors.
    expect([v(5, 2, 'auto').lift, v(6, 2, 'auto').lift]).toEqual([0, 1]);
  });
});

describe('stone or brick chips', () => {
  it('piles always stone, lean concrete always brick chips, the frame stone from 5 floors, or as the engineer chooses', () => {
    expect(aggregates({ ...base, floors: 4 })).toMatchObject({ pile: 'stone', frame: 'brick', lean: 'brick', auto: true });
    expect(aggregates({ ...base, floors: 5 }).frame).toBe('stone');
    expect(aggregates({ ...base, floors: 10, aggregate: 'brick' })).toMatchObject({ frame: 'brick', auto: false });
    expect(aggregates({ ...base, floors: 2, aggregate: 'stone' }).frame).toBe('stone');
    // A 4-floor building with piles buys stone only for the piles; everything else in concrete uses brick chips.
    const four = calculateEstimate({ ...base, floors: 4 });
    const q = four.quantities;
    expect(q.net.stone).toBeCloseTo(q.pileMix * base.stonePerM3, 6);
    expect(q.net.brick_chips).toBeCloseTo(q.frameMix * base.stonePerM3 + q.lean * 0.92, 6);
    // Brick chips cost less, so the same building costs less with them.
    expect(calculateEstimate({ ...base, floors: 4, aggregate: 'brick' }).cost.total).toBeLessThan(calculateEstimate({ ...base, floors: 4, aggregate: 'stone' }).cost.total);
  });
  it('concrete takes Sylhet sand; mortar, plaster and lean concrete take local sand', () => {
    const r = calculateEstimate(base);
    const q = r.quantities;
    expect(q.net.sand).toBeCloseTo(q.mix * base.sandPerM3, 6);
    expect(q.net.local_sand).toBeCloseTo(q.lean * 0.46 + r.volumes.mortar * base.mortarSand + q.plaster * base.plasterSand + q.bed.sand, 6);
  });
});

describe('plaster and waste', () => {
  it('12 mm of 1:4 plaster takes 0.09 bags a m², and a ceiling half of that', () => {
    // 0.012 m wet x 1.33 dry = 0.016 m³, a fifth of it cement = 0.0032 m³ = 0.092 bags of 0.0347 m³.
    expect(base.plasterCement).toBe(0.09);
    const r = calculateEstimate(base);
    expect(r.quantities.plaster).toBeCloseTo(r.volumes.plasterArea + r.volumes.ceilingArea / 2, 9);
  });
  it('steel has its own waste', () => {
    const a = calculateEstimate({ ...base, wasteSteel: 0 });
    const b = calculateEstimate({ ...base, wasteSteel: 10 });
    expect(b.quantities.total.steel / a.quantities.total.steel).toBeCloseTo(1.1, 9);
    expect(b.quantities.total.cement).toBe(a.quantities.total.cement);
  });
  it('every bar has a size, and the sizes add up to the steel', () => {
    for (const i of [base, { ...base, floors: 8, units: 3 }, { ...base, pileCount: 0, capConcrete: 0 }]) {
      const r = calculateEstimate(i);
      const by = steelBySize(i, r);
      expect(Object.values(by).reduce((a, x) => a + x, 0)).toBeCloseTo(r.quantities.total.steel, 6);
      expect(by.steel ?? 0).toBeLessThan(1e-6);
    }
  });
});

describe('work priced as finished work', () => {
  it('earthwork, filling, roof and boundary wall from the plot and the footprint', () => {
    const i = { ...base, plotKatha: 5 };
    const r = calculateEstimate(i);
    const q = workQuantities(i, r.volumes);
    const footprint = 2 * 1500 * 0.09290304;
    // The floor is raised 0.6 m: the slab (0.125), lean concrete (0.075) and soling (0.075) take 0.275 m of it, and
    // the 250 mm wide grade beams the rest of their 450 mm below those; only the rest is sand.
    const gradeBeams = r.quantities.frame.gradeBeam!.length;
    expect(q.filling).toBeCloseTo(footprint * (0.6 - 0.275) - 0.25 * gradeBeams * (0.45 - 0.275), 6);
    expect(q.filling).toBeLessThan(footprint * 0.6 * 0.55);
    expect(workQuantities({ ...i, fillDepth: 0.2 }, calculateEstimate({ ...i, fillDepth: 0.2 }).volumes).filling).toBe(0);
    expect(q.roof).toBeCloseTo(footprint, 6);
    // 5 katha = 3,600 sq ft, 60 ft a side: 4 x 18.288 m less 4 m for the gate.
    expect(q.boundary).toBeCloseTo(4 * 18.288 - 4, 6);
    // 2 flats of 5 people, 135 litres a day for 2 days.
    expect(q.water).toBeCloseTo(10 * 135 * 2 / 1000, 9);
    expect(q.plumbing).toBe(2 * (3 + 1));
    // A rate of 0 leaves the work out.
    expect(calculateEstimate({ ...i, rateLift: 0, ratePaint: 0 }).cost.works.rows.map((w) => w.id)).not.toContain('paint');
    // Adding floors leaves out the ground work.
    expect(workQuantities({ ...i, noGround: true }, calculateEstimate({ ...i, noGround: true }).volumes)).toMatchObject({ earthwork: 0, filling: 0, roof: 0, boundary: 0, septic: 0 });
  });
  it('a 6-floor building of 2 flats of 1,200 sq ft costs about ৳2,000–3,000 a sq ft, without the land, as builders say', () => {
    const r = calculateEstimate({ ...base, floors: 6, withLift: 'yes', units: 2, unitArea: 1200, beamLength: 179, wallLength: 134, columnCount: 20, columnWidth: 0.45, columnDepth: 0.45, pileCount: 0, capConcrete: 0 });
    expect(r.cost.perSqft).toBeGreaterThan(2000);
    expect(r.cost.perSqft).toBeLessThan(3000);
    // Steel 3.5–4.5 kg and cement 0.3–0.45 bags a sq ft, as the thumb rules say.
    expect(r.quantities.total.steel / r.volumes.area.sqft).toBeGreaterThan(3.5);
    expect(r.quantities.total.steel / r.volumes.area.sqft).toBeLessThan(4.5);
    expect(r.quantities.total.cement / r.volumes.area.sqft).toBeGreaterThan(0.28);
  });
});

describe('market units', () => {
  it('cubic feet, square feet and tonnes', () => {
    expect(localAmount('stone', 1, 'en')).toBe('35 cft');
    expect(localAmount('tiles', 10, 'en')).toBe('108 sft');
    expect(localAmount('steel', 2500, 'en')).toBe('2.5 tonnes');
    expect(localAmount('cement', 10, 'en')).toBe('');
    expect(localRate('stone', 7800, 'en')).toBe('৳221/cft');
    expect(localRate('steel', 95, 'en')).toBe('৳95,000/tonne');
    expect(localAmount('stone', 1, 'bn')).toBe('৩৫ ঘনফুট');
    // The file has the other work, and every material in both units.
    const rows = resultRows('Test', calculateEstimate(base), base, 'en', false).map((x) => x.join('|')).join('\n');
    expect(rows).toContain('Other work and finishes');
    expect(rows).toContain('Brick chips');
  });
});

describe('updating saved estimates', () => {
  it('adds the new inputs, and corrects the plaster unless somebody confirmed it', async () => {
    const names = readdirSync(new URL('../supabase/migrations', import.meta.url)).sort();
    const split = names.findIndex((n) => n.includes('003400'));
    const pg = await openDatabase();
    await setUpDatabase(pg, { ...sqlFiles, migrations: sqlFiles.migrations.slice(0, split) }, false);
    await pg.exec(`insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-4000-8000-000000000001', 'old@x.local', '{}')`);
    for (const [name, confirmed] of [['Plain', '{}'], ['Confirmed', '{"plasterCement": 0.25}']]) {
      await pg.exec(`insert into public.estimates (name, inputs, confirmed, created_by)
        select '${name}', jsonb_object_agg(i.key, coalesce(to_jsonb(r.value), i.default_value)), '${confirmed}', '00000000-0000-4000-8000-000000000001'
        from public.estimator_inputs i left join public.rates r on r.key = i.rate_key`);
    }
    await pg.exec(readFileSync(new URL(`../supabase/migrations/${names[split]}`, import.meta.url), 'utf8'));
    const { rows } = await pg.query<{ name: string; inputs: Inputs; missing: number }>(`select name, inputs,
      (select count(*)::int from public.estimator_inputs i where not e.inputs ? i.key) as missing from public.estimates e order by name`);
    const [confirmed, plain] = rows;
    expect([plain.missing, confirmed.missing]).toEqual([0, 0]);
    expect(plain.inputs).toMatchObject({ plasterCement: 0.09, plasterSand: 0.013, cementPerM3: 6.5, rateStone: 3200, rateLocalSand: 800, aggregate: 'auto', stairCount: 1 });
    expect(confirmed.inputs.plasterCement).toBe(0.25);
    expect(Number.isFinite(calculateEstimate(plain.inputs).cost.total)).toBe(true);
    // New defaults, and the market rates the admin had not changed.
    const d = await pg.query<{ key: string; value: unknown }>(`select i.key, coalesce(to_jsonb(r.value), i.default_value) as value
      from public.estimator_inputs i left join public.rates r on r.key = i.rate_key where i.key in ('cementPerM3','rateStone','labourPct','plasterCement')`);
    expect(Object.fromEntries(d.rows.map((x) => [x.key, Number(x.value)]))).toEqual({ cementPerM3: 8, rateStone: 7800, labourPct: 25, plasterCement: 0.09 });
    const items = await pg.query<{ key: string }>(`select key from public.build_items where key in ('local_sand','brick_chips') order by key`);
    expect(items.rows.map((x) => x.key)).toEqual(['brick_chips', 'local_sand']);
    await pg.close();
  }, 60000);
});
