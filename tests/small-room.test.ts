/**
 * Step 6 of the estimate plan: one small room. A "one room" building type with no rooms fitted inside and no minimum
 * area, and load-bearing brick walls on a stepped brick strip footing with an RCC band (no columns, beams, grade beams,
 * footings or piles) for a small job, automatic up to 2 floors and 400 sq ft.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { openDatabase, setUpDatabase } from '../src/backend/localDb';
import { materialsByPart } from '../src/estimator/boq';
import { calculateEstimate, isLoadBearing, MATERIAL_IDS, STRIP, type Inputs } from '../src/estimator/calc';
import { chooseFoundation, sourceOf } from '../src/estimator/design';
import { checkInputs, type Limits } from '../src/estimator/inputs';
import { fitRooms, fitSpace } from '../src/estimator/space';
import { costName } from '../src/estimator/tables';
import { sqlFiles, TestDb } from './helpers';

let base: Inputs;
let limits: Limits;
beforeAll(async () => {
  const db = await TestDb.create();
  const admin = await db.user('super_admin');
  const rows = await db.rpc<any[]>(admin, 'estimate_defaults');
  base = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  limits = Object.fromEntries(rows.map((r) => [r.key, r]));
});

/** A room as the page makes it: rooms fitted, lengths sized, the foundation chosen. */
const room = (extra: Inputs = {}, report = false) => {
  const raw = { ...base, buildingType: 'room', floors: 1, units: 1, unitArea: 100, plotKatha: 1, ...extra };
  const c = chooseFoundation(fitSpace(raw, false), { plan: null, soil: null, report });
  return { raw, c, r: calculateEstimate(c.inputs) };
};

describe('one room', () => {
  it('takes 100 sq ft as it is: no rooms inside and no minimum area', () => {
    const { raw, r } = room();
    expect(checkInputs(raw, limits)).toEqual({});
    expect(fitRooms(raw).counts).toEqual({ bedrooms: 0, washrooms: 0, kitchens: 0, balconies: 0 });
    expect(r.volumes.area.sqft).toBeCloseTo(100, 9);
    // The flats' 100 sq ft with the default 3 bedrooms is still not possible.
    expect(Object.keys(checkInputs({ ...raw, buildingType: 'flats' }, limits))).toContain('unitArea');
  });

  it('is load-bearing on its own: a strip footing and a band, no frame, no piles and no stair', () => {
    const { c, r } = room();
    expect([c.kind, c.source, sourceOf(c.inputs, r)]).toEqual(['strip', 'strip', 'strip']);
    expect(costName(r, 'en', c.source)).toBe('Estimated building cost, load-bearing brick walls');
    const k = r.volumes.concrete;
    expect([k.pile, k.cap, k.column, k.beam, k.gradeBeam, k.stair]).toEqual([0, 0, 0, 0, 0, 0]);
    expect(r.quantities.foundation.pile).toBeFalsy();
    // The walls are the room's four sides, 250 mm thick; the strip footing runs under them.
    const side = Math.sqrt(100 * 0.09290304 * 1.3) + (100 * 0.09290304) / Math.sqrt(100 * 0.09290304 * 1.3);
    expect(r.volumes.wallLength).toBeCloseTo(Math.round(2 * side * 10) / 10, 9);
    expect(r.volumes.strip!.length).toBe(r.volumes.wallLength);
    // (The 12.3 m wall length is rounded from the 12.298 m perimeter, so it matches to the millimetre.)
    expect(r.volumes.strip!.brick).toBeCloseTo(STRIP.widthPerThickness * r.volumes.wallLength * 0.25 * STRIP.brickHeight, 3);
    // One band on the walls: 250 mm wide, 150 mm deep, with its steel.
    expect(k.band).toBeCloseTo(r.volumes.wallLength * 0.25 * STRIP.band, 3);
    expect(r.quantities.frame.bandKg).toBeCloseTo(r.volumes.wallLength * STRIP.bandKgPerM, 9);
  });

  it('costs about ৳2.3 lakh (±15%) with an RCC roof, waterproofing, a door and a window, and no wiring (plan 14.5)', () => {
    // The plan's hand price at the app's default rates: ৳2,33,332 for 10-inch walls. [VERIFY with a real small job]
    const { r } = room({ withRoof: true, withFinishes: true, withDoors: true, withPaint: false, withTiles: false, withElectrical: false });
    expect(r.cost.total).toBeGreaterThan(233332 * 0.85);
    expect(r.cost.total).toBeLessThan(233332 * 1.15);
    expect(r.volumes.concrete.slab).toBeGreaterThan(0); // the RCC roof
    expect(r.cost.works.rows.map((w) => w.id)).not.toContain('electrical');
  });

  it('stays on a strip footing with a soil report too', () => {
    expect(room({}, true).c.source).toBe('strip');
  });

  it('shares every material between the parts of the work', () => {
    const { c, r } = room();
    const parts = materialsByPart(c.inputs, r);
    expect(parts.map((p) => p.id)).toEqual(expect.arrayContaining(['strip', 'band', 'wall', 'slab', 'groundSlab']));
    for (const k of MATERIAL_IDS) {
      const sum = parts.reduce((a, p) => a + p.amounts[k], 0);
      // Cement and bricks are bought whole, so the total is at most one more.
      expect(r.quantities.total[k] - sum, k).toBeGreaterThanOrEqual(-1e-6);
      expect(r.quantities.total[k] - sum, k).toBeLessThan(['cement', 'bricks'].includes(k) ? 1 : 1e-6);
    }
  });
});

describe('when a building is load-bearing', () => {
  it('on automatic: up to 2 floors and 400 sq ft, and no foundation type chosen', () => {
    const b = { ...base, units: 1, unitArea: 400, floors: 2 };
    expect(isLoadBearing(b)).toBe(true);
    expect(isLoadBearing({ ...b, floors: 3 })).toBe(false);
    expect(isLoadBearing({ ...b, unitArea: 401 })).toBe(false);
    expect(isLoadBearing({ ...b, units: 2, unitArea: 200 })).toBe(true);
    expect(isLoadBearing({ ...b, foundationType: 'footing' })).toBe(false);
    // The user's choice wins.
    expect(isLoadBearing({ ...b, structure: 'frame' })).toBe(false);
    expect(isLoadBearing({ ...b, floors: 4, unitArea: 1500, structure: 'loadBearing' })).toBe(true);
  });

  it('a room on a frame keeps its columns and a foundation on the ground, with beams only on the column lines', () => {
    const { c, r } = room({ structure: 'frame' });
    expect(['footing', 'raft']).toContain(c.source); // a raft here: footings this close together would overlap
    expect(r.volumes.concrete.column).toBeGreaterThan(0);
    expect(r.volumes.strip).toBeNull();
    expect(c.inputs.beamLength).toBeLessThan(base.beamLength);
    expect(r.cost.total).toBeGreaterThan(room().r.cost.total);
  });

  it('leaves the usual buildings on a frame', () => {
    expect(isLoadBearing({ ...base, floors: 1 })).toBe(false); // 2 flats of 1,500 sq ft
  });
});

describe('the migration', () => {
  it('adds the two fields before the ground floor and keeps saved estimates on a frame', async () => {
    const names = readdirSync(new URL('../supabase/migrations', import.meta.url)).sort();
    const split = names.findIndex((n) => n.includes('005400'));
    const pg = await openDatabase();
    await setUpDatabase(pg, { ...sqlFiles, migrations: sqlFiles.migrations.slice(0, split) }, false);
    await pg.exec(`insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-4000-8000-000000000001', 'old@x.local', '{}')`);
    await pg.exec(`insert into public.estimates (name, inputs, created_by)
      select 'Small', jsonb_object_agg(i.key, coalesce(to_jsonb(r.value), i.default_value)) || '{"units":1,"unitArea":300,"floors":1}'::jsonb, '00000000-0000-4000-8000-000000000001'
      from public.estimator_inputs i left join public.rates r on r.key = i.rate_key`);
    await pg.exec(readFileSync(new URL(`../supabase/migrations/${names[split]}`, import.meta.url), 'utf8'));
    const { rows: [e] } = await pg.query<{ inputs: Inputs }>('select inputs from public.estimates');
    expect([e.inputs.buildingType, e.inputs.structure]).toEqual(['flats', 'frame']);
    expect(isLoadBearing(e.inputs)).toBe(false);
    const keys = (await pg.query<{ key: string }>('select key from public.estimator_inputs order by sort')).rows.map((r) => r.key);
    expect(keys.slice(keys.indexOf('buildingType'), keys.indexOf('buildingType') + 3)).toEqual(['buildingType', 'structure', 'groundUse']);
    await pg.close();
  }, 60000);
});
