/**
 * Step 5 of the estimate plan: outer walls have their own thickness (250 mm for a new estimate), tiles are their own
 * tick and replace the plaster (and paint) on the walls they cover, and floors without tiles get a plain cement finish.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { openDatabase, setUpDatabase } from '../src/backend/localDb';
import { calculateEstimate, OPENING_SIZES, outerOpeningsFromRooms, outerWall, outerWallLength, type Inputs } from '../src/estimator/calc';
import { FIELDS } from '../src/estimator/fields';
import { columnGrid } from '../src/estimator/piling';
import { notIncluded } from '../src/estimator/tables';
import { wallWarnings } from '../src/estimator/works';
import { sqlFiles } from './helpers';

const defaults = (): Inputs => Object.fromEntries(FIELDS.map((f) => [f.key, f.value]));
const value = (k: string) => FIELDS.find((f) => f.key === k)!.value;

describe('outer and inner walls', () => {
  it('starts with 250 mm outer walls and 127 mm inner walls', () => {
    expect([value('outerWallThickness'), value('wallThickness')]).toEqual([0.25, 0.127]);
    // An estimate saved before there was an outer thickness keeps one thickness for all walls.
    expect(outerWall({ wallThickness: 0.127 } as Inputs)).toBe(0.127);
  });

  it('counts the perimeter less its columns at the outer thickness and the rest at the inner one', () => {
    const i: Inputs = { ...defaults(), floors: 1, openingArea: 0, wallUnderBeam: null, noGround: true };
    const five = calculateEstimate({ ...i, outerWallThickness: 0.127 }).volumes;
    const ten = calculateEstimate(i).volumes;
    const g = columnGrid(i);
    const perimeter = 2 * (g.lengthM + g.widthM);
    const height = Math.min(i.wallHeight, i.columnHeight - i.slabThickness);
    // The columns on the edge of the grid stand in the outer wall line, and wall lengths leave out the parts inside
    // columns: a 5 x 4 grid of 20 columns has 14 on its edge; the default 24 columns give 24 x 14 / 20 = 16.8 edge
    // columns of 300 mm (the default 300 x 300 column).
    expect([g.columnsX, g.columnsY, i.columnCount, g.columns - (g.columnsX - 2) * (g.columnsY - 2)]).toEqual([5, 4, 24, 14]);
    expect(outerWallLength(i, perimeter)).toBeCloseTo(perimeter - 16.8 * 0.3, 9);
    // Solid walls: only the outer walls get thicker, by their face times the extra thickness.
    expect(ten.wall - five.wall).toBeCloseTo(Math.min(outerWallLength(i, perimeter), five.wallLength) * height * (0.25 - 0.127), 6);
    // All at 127 mm is the old single thickness.
    expect(five.wall).toBeCloseTo(five.wallLength * height * 0.127, 6);
  });
});

describe('doors and windows', () => {
  it('puts the windows, ventilators and balcony doors in the outer walls and the other doors in the inner ones', () => {
    const i: Inputs = { ...defaults(), floors: 1, openingArea: null, wallUnderBeam: null, noGround: true };
    const s = OPENING_SIZES;
    // 2 flats: living 4.5, 3 bedroom windows 1.8, 3 ventilators 0.36, a kitchen window 1.08, 2 balcony doors 1.89.
    expect(outerOpeningsFromRooms(i)).toBeCloseTo(2 * (s.living + 3 * s.bedroomWindow + 3 * s.ventilator + s.kitchenWindow + 2 * s.balconyDoor), 9);
    const a = calculateEstimate(i).volumes;
    const solid = calculateEstimate({ ...i, openingArea: 0 }).volumes;
    const all = a.openings; const outer = outerOpeningsFromRooms(i);
    // The wall taken off for the openings: the outer ones at 250 mm, the rest at 127 mm.
    // Combined round (2026-12-21): and the lintels over them, concrete in place of brickwork.
    expect(a.lintelM3).toBeGreaterThan(0);
    expect(solid.wall - a.wall).toBeCloseTo(outer * 0.25 + (all - outer) * 0.127 + a.lintelM3, 6);
    expect(a.removed.openings).toBeCloseTo(outer * 0.25 + (all - outer) * 0.127, 6);
  });
});

describe('tiles replace plaster', () => {
  it('is its own tick, off for a new estimate, and works without the finishes', () => {
    expect(value('withTiles')).toBe(false);
    const i = { ...defaults(), floors: 2, withFinishes: false, withTiles: true };
    expect(calculateEstimate(i).volumes.wallTileArea).toBeGreaterThan(0);
    expect(notIncluded(calculateEstimate({ ...i, withTiles: false }), 'en').toLowerCase()).toContain('tiles (the floors are priced as plain cement)');
  });

  it('takes the tiled wall area off the plaster and the paint', () => {
    const i: Inputs = { ...defaults(), floors: 3, withFinishes: true, withPaint: true };
    const plain = calculateEstimate({ ...i, withTiles: false });
    const tiled = calculateEstimate({ ...i, withTiles: true });
    expect(plain.volumes.plasterArea - tiled.volumes.plasterArea).toBeCloseTo(tiled.volumes.wallTileArea, 9);
    const paint = (r: typeof plain) => r.cost.works.rows.find((w) => w.id === 'paint')!.cost;
    expect(paint(plain) - paint(tiled)).toBeCloseTo(tiled.volumes.wallTileArea * i.ratePaint, 6);
  });

  it('gives floors without tiles a plain cement finish', () => {
    const i = { ...defaults(), floors: 3 };
    const r = calculateEstimate({ ...i, withTiles: false });
    expect(r.volumes.tileArea).toBe(0);
    expect(r.volumes.cementFloorArea).toBeCloseTo(r.volumes.area.m2, 9);
    const parking = calculateEstimate({ ...i, floors: 5, groundUse: 'parking', withTiles: true });
    expect(parking.volumes.cementFloorArea).toBeCloseTo(parking.volumes.footprint, 9);
  });
});

describe('the migration', () => {
  it('keeps saved walls and tiles as they were, and adds the outer wall field', async () => {
    const names = readdirSync(new URL('../supabase/migrations', import.meta.url)).sort();
    const split = names.findIndex((n) => n.includes('005300'));
    const pg = await openDatabase();
    await setUpDatabase(pg, { ...sqlFiles, migrations: sqlFiles.migrations.slice(0, split) }, false);
    await pg.exec(`insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-4000-8000-000000000001', 'old@x.local', '{}')`);
    const add = (name: string, extra: string) => pg.exec(`insert into public.estimates (name, inputs, created_by)
      select '${name}', jsonb_object_agg(i.key, coalesce(to_jsonb(r.value), i.default_value)) || '${extra}'::jsonb, '00000000-0000-4000-8000-000000000001'
      from public.estimator_inputs i left join public.rates r on r.key = i.rate_key`);
    await add('Finished', '{"withFinishes":true,"withTiles":true,"wallThickness":0.2}');
    await add('Bare', '{"withFinishes":false,"withTiles":true}');
    await pg.exec(readFileSync(new URL(`../supabase/migrations/${names[split]}`, import.meta.url), 'utf8'));
    const rows = Object.fromEntries((await pg.query<{ name: string; inputs: Inputs }>('select name, inputs from public.estimates')).rows.map((r) => [r.name, r.inputs]));
    expect([rows.Finished.outerWallThickness, rows.Finished.withTiles]).toEqual([0.2, true]);
    expect([rows.Bare.outerWallThickness, rows.Bare.withTiles]).toEqual([0.127, false]);
    const keys = (await pg.query<{ key: string }>('select key from public.estimator_inputs order by sort')).rows.map((r) => r.key);
    expect(keys.indexOf('outerWallThickness')).toBe(keys.indexOf('wallThickness') + 1);
    const def = (await pg.query<{ key: string; default_value: unknown }>(`select key, default_value from public.estimator_inputs where key in ('outerWallThickness', 'withTiles') order by key`)).rows;
    expect(def.map((r) => r.default_value)).toEqual([0.25, false]);
    await pg.close();
  }, 60000);
});

describe('a warning when the inner walls are thicker than the outer walls', () => {
  it('warns only when the inner wall is thicker, and never blocks the estimate', () => {
    const base = defaults();
    expect(wallWarnings(base)).toEqual([]);
    expect(wallWarnings({ ...base, wallThickness: 0.25, outerWallThickness: 0.25 })).toEqual([]);
    // An estimate saved before there was an outer thickness has one thickness for all walls: no warning.
    expect(wallWarnings({ ...base, wallThickness: 0.25, outerWallThickness: null })).toEqual([]);
    const w = wallWarnings({ ...base, wallThickness: 0.3, outerWallThickness: 0.127 });
    expect(w).toHaveLength(1);
    expect(w[0].bn).not.toMatch(/[A-Za-z]/);
    expect(w[0].en).toMatch(/inner walls are thicker/);
    expect(calculateEstimate({ ...base, wallThickness: 0.3, outerWallThickness: 0.127 }).cost.total).toBeGreaterThan(0);
  });
});
