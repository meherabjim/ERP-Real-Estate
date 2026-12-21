/**
 * Step 4 of the estimate plan: a missing switch is off, stairs follow the floors (auto from 2) or the user's choice,
 * the stair to the roof is its own tick, sand filling is apart from excavation, and a new estimate is the structure
 * only (no substation, fire system, lift or roof waterproofing unless chosen), with a "structure only" line.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { openDatabase, setUpDatabase } from '../src/backend/localDb';
import { sqlFiles, step4Saved } from './helpers';
import { describe, expect, it } from 'vitest';
import { calculateEstimate, type Inputs } from '../src/estimator/calc';
import { FIELDS } from '../src/estimator/fields';
import { notIncluded, scopeText } from '../src/estimator/tables';
import { hasFire, hasLift, hasStair, hasSubstation, isOn, stairFlights } from '../src/estimator/works';

const defaults = (): Inputs => Object.fromEntries(FIELDS.map((f) => [f.key, f.value]));
const rows = (i: Inputs) => Object.fromEntries(calculateEstimate(i).cost.works.rows.map((r) => [r.id, r]));

describe('a missing switch is off', () => {
  it('only an explicit true turns a switch on', () => {
    expect(isOn({} as Inputs, 'withFinishes')).toBe(false);
    expect(isOn({ withFinishes: true } as Inputs, 'withFinishes')).toBe(true);
    expect(isOn({ withFinishes: false } as Inputs, 'withFinishes')).toBe(false);
  });

  it('substation and fire system are not added on their own, even at 10 floors; a blank lift follows the 6-floor rule', () => {
    const i = { ...defaults(), floors: 10, buildingFloors: 10 };
    expect(FIELDS.find((f) => f.key === 'withSubstation')?.value).toBe('no');
    expect(FIELDS.find((f) => f.key === 'withFire')?.value).toBe('no');
    expect(FIELDS.find((f) => f.key === 'withRoof')?.value).toBe(false);
    expect(hasSubstation(i)).toBe(false);
    expect(hasFire(i)).toBe(false);
    expect(hasLift(i)).toBe(false);
    for (const k of ['withSubstation', 'withFire', 'withLift']) delete (i as Record<string, unknown>)[k];
    expect(hasSubstation(i) || hasFire(i)).toBe(false);
    // Changed after step 9 by the owner's decision: a blank lift choice is on from 6 floors and off below (it was off).
    expect(hasLift(i)).toBe(true);
    expect(hasLift({ ...i, floors: 5, buildingFloors: 5 })).toBe(false);
    // "auto" still follows the 6-floor rule.
    expect(hasSubstation({ ...i, withSubstation: 'auto' })).toBe(true);
    expect(hasFire({ ...i, withFire: 'auto' })).toBe(true);
  });

  it('a structure-only estimate says so; one extra work removes the line', () => {
    // Combined round (owner, 2026-12-21): doors and windows are on by default, so a structure-only estimate turns them off.
    const i = { ...defaults(), withDoors: false };
    expect(scopeText(i, 'en')).toMatch(/^Scope: structure only/);
    expect(scopeText(i, 'bn')).toMatch(/^পরিধি: শুধু কাঠামো/);
    expect(scopeText({ ...i, withElectrical: true }, 'en')).toBeNull();
    expect(scopeText({ ...i, withSubstation: 'yes' }, 'en')).toBeNull();
  });
});

describe('stairs', () => {
  it('auto: none for 1 floor, from 2 floors one flight between each two floors', () => {
    const one = { ...defaults(), floors: 1, buildingFloors: 1 };
    expect(hasStair(one)).toBe(false);
    expect(stairFlights(one)).toBe(0);
    expect(calculateEstimate(one).volumes.concrete.stair).toBe(0);
    const five = { ...defaults(), floors: 5, buildingFloors: 5 };
    expect(stairFlights(five)).toBe(4);
    expect(stairFlights({ ...five, stairCount: 2 })).toBe(8);
  });

  it('the stair to the roof adds one flight when ticked, also on 1 floor', () => {
    expect(stairFlights({ ...defaults(), floors: 1, buildingFloors: 1, withRoofStair: true })).toBe(1);
    expect(stairFlights({ ...defaults(), floors: 5, buildingFloors: 5, withRoofStair: true })).toBe(5);
  });

  it('yes and no override the floors', () => {
    expect(stairFlights({ ...defaults(), floors: 1, buildingFloors: 1, withStair: 'yes', withRoofStair: true })).toBe(1);
    expect(stairFlights({ ...defaults(), floors: 3, buildingFloors: 3, withStair: 'yes' })).toBe(2);
    const none = { ...defaults(), floors: 5, buildingFloors: 5, withStair: 'no' };
    expect(stairFlights(none)).toBe(0);
    expect(notIncluded(calculateEstimate(none), 'en')).toMatch(/, stairs,/);
  });

  it('a saved estimate with stairs "yes" and the roof stair keeps the old count of one flight a floor', () => {
    const old = { ...defaults(), floors: 6, buildingFloors: 6, withStair: 'yes', withRoofStair: true };
    expect(stairFlights(old)).toBe(6);
  });

  it('floors added on top get a flight up to each new floor', () => {
    expect(stairFlights({ ...defaults(), firstFloor: 4, floors: 2, buildingFloors: 6 })).toBe(2);
  });
});

describe('excavation and sand filling are separate', () => {
  it('filling is off by default and has its own tick', () => {
    const i = { ...defaults(), fillDepth: 0.6 };
    expect(rows(i).filling?.quantity ?? 0).toBe(0);
    expect(rows({ ...i, withFilling: true }).filling?.quantity ?? 0).toBeGreaterThan(0);
    expect(notIncluded(calculateEstimate(i), 'en')).toMatch(/sand filling under the ground floor/i);
  });
});

describe('the migration keeps saved estimates as they were', () => {
  it('writes the old switches into saved estimates and adds the new fields', () => {
    const sql = readFileSync('supabase/migrations/20260101005200_scope_switches.sql', 'utf8');
    for (const k of ['withFilling', 'withStair', 'withRoofStair']) expect(sql).toContain(`'${k}'`);
    for (const k of ['withFinishes', 'withRoof', 'withEarthwork', 'withWater', 'withElectrical']) expect(sql).toContain(`"${k}":true`);
    expect(sql).toContain('"withStair":"yes","withRoofStair":true');
    expect(sql).toContain('"withSubstation":"auto","withFire":"auto","withLift":"auto"');
  });
  it('on a database: an estimate saved without the switches gets them, and its total is the old one', async () => {
    const names = readdirSync(new URL('../supabase/migrations', import.meta.url)).sort();
    const split = names.findIndex((n) => n.includes('005200'));
    const pg = await openDatabase();
    await setUpDatabase(pg, { ...sqlFiles, migrations: sqlFiles.migrations.slice(0, split) }, false);
    await pg.exec(`insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-4000-8000-000000000001', 'old@x.local', '{}')`);
    // A saved estimate from before the switches were written in: every switch missing.
    await pg.exec(`insert into public.estimates (name, inputs, created_by)
      select 'Old', jsonb_object_agg(i.key, coalesce(to_jsonb(r.value), i.default_value)) - array['withBoundary','withCarting','withDoors','withEarthwork',
        'withElectrical','withFees','withFinishes','withIntegrity','withPaint','withPileHead','withRoof','withShuttering','withTiles','withWater',
        'withSubstation','withFire','withLift'], '00000000-0000-4000-8000-000000000001'
      from public.estimator_inputs i left join public.rates r on r.key = i.rate_key`);
    const before = (await pg.query<{ inputs: Inputs }>('select inputs from public.estimates')).rows[0].inputs;
    await pg.exec(readFileSync(new URL(`../supabase/migrations/${names[split]}`, import.meta.url), 'utf8'));
    const { rows: [e] } = await pg.query<{ inputs: Inputs; missing: number }>(`select inputs,
      (select count(*)::int from public.estimator_inputs i where not e.inputs ? i.key) as missing from public.estimates e`);
    expect(e.missing).toBe(0);
    expect(e.inputs).toEqual(step4Saved(before));
    expect(e.inputs).toMatchObject({ withFinishes: true, withRoof: true, withFilling: true, withStair: 'yes', withRoofStair: true, withSubstation: 'auto', withFire: 'auto', withLift: 'auto' });
    const { rows: d } = await pg.query<{ key: string; default_value: unknown }>(`select key, default_value from public.estimator_inputs where key in ('withSubstation','withFire','withRoof','withFilling','withStair','withRoofStair') order by key`);
    expect(Object.fromEntries(d.map((r) => [r.key, r.default_value]))).toEqual({ withFilling: false, withFire: 'no', withRoof: false, withRoofStair: false, withStair: 'auto', withSubstation: 'no' });
    await pg.close();
  }, 60000);
});
