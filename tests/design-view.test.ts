/**
 * Design round (2026-12-20), Phase 2: the admin's drawing tables (migration 6500), the setbacks they give, and a
 * plan's measured wall length feeding the estimate only when one is chosen.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { calculateEstimate, type Inputs } from '../src/estimator/calc';
import { parseInputs } from '../src/estimator/inputs';
import { fitSpace } from '../src/estimator/space';
import { DEFAULT_RULES, roomMinimum, rulesFrom, setbacksFor } from '../src/estimator/view/rules';
import { TestDb } from './helpers';

let db: TestDb;
let admin: string;
let staff: string;
beforeAll(async () => {
  db = await TestDb.create();
  admin = await db.user('super_admin');
  staff = await db.user('staff');
});

describe('the drawing tables', () => {
  it('start with the same values as the code', async () => {
    const rows = await db.as<{ key: string; rows: unknown }>(staff, 'select key, rows from public.design_tables order by key');
    expect(rows.map((r) => r.key)).toEqual(['roomMinimums', 'setbacks']);
    expect(rulesFrom(rows)).toEqual(DEFAULT_RULES);
  });
  it('only the admin changes them, and bad rows are refused', async () => {
    const rows = [{ maxKatha: 100000, frontM: 2, rearM: 2, sideM: 2 }];
    await expect(db.rpc(staff, 'set_design_table', { p_key: 'setbacks', p_rows: rows })).rejects.toThrow();
    await expect(db.rpc(admin, 'set_design_table', { p_key: 'setbacks', p_rows: [{ maxKatha: 'x' }] })).rejects.toThrow();
    await expect(db.rpc(admin, 'set_design_table', { p_key: 'other', p_rows: rows })).rejects.toThrow();
    await db.rpc(admin, 'set_design_table', { p_key: 'setbacks', p_rows: rows });
    const back = await db.as<{ key: string; rows: unknown }>(staff, 'select key, rows from public.design_tables');
    expect(rulesFrom(back).setbacks).toEqual(rows);
    await db.rpc(admin, 'set_design_table', { p_key: 'setbacks', p_rows: DEFAULT_RULES.setbacks });
  });
});

describe('setbacks and room minimums', () => {
  it('pick the row for the plot size', () => {
    expect(setbacksFor(DEFAULT_RULES, 5, null)).toMatchObject({ frontM: 1.5, rearM: 2, sideM: 1, roadExtraM: 0 });
    expect(setbacksFor(DEFAULT_RULES, 10, 30)).toMatchObject({ frontM: 1.5, rearM: 2, sideM: 1.5 });
    expect(setbacksFor(DEFAULT_RULES, 18.8, null).frontM).toBe(3);
    expect(setbacksFor(DEFAULT_RULES, 500, null).sideM).toBe(3);
  });
  it('a road narrower than 20 ft pushes the front back by half the shortfall', () => {
    const s = setbacksFor(DEFAULT_RULES, 5, 12);
    expect(s.roadExtraM).toBeCloseTo((8 * 0.3048) / 2, 6);
    expect(s.frontM).toBeCloseTo(1.5 + (8 * 0.3048) / 2, 6);
  });
  it('broken table rows fall back to the defaults', () => {
    expect(rulesFrom([{ key: 'setbacks', rows: [{ maxKatha: 'x' }] }])).toEqual(DEFAULT_RULES);
    expect(rulesFrom(null)).toEqual(DEFAULT_RULES);
    expect(roomMinimum(DEFAULT_RULES, 'bedroom')).toEqual({ kind: 'bedroom', areaM2: 9.5, widthM: 2.6 });
    expect(roomMinimum(DEFAULT_RULES, 'garage')).toBeNull();
  });
});

describe("a plan's wall length", () => {
  let base: Inputs;
  beforeAll(async () => {
    const rows = await db.rpc<any[]>(admin, 'estimate_defaults');
    const start: Inputs = { ...Object.fromEntries(rows.map((r) => [r.key, r.value])), landUnit: 'katha' };
    base = parseInputs({ ...start, floors: 6, units: 2, unitArea: 1200, plotKatha: 10 });
  });
  it('changes nothing until one is chosen', () => {
    expect(calculateEstimate(fitSpace(base, false)).cost.total).toBe(calculateEstimate(fitSpace({ ...base, planWallLength: undefined }, false)).cost.total);
  });
  it('replaces the worked-out wall length when chosen', () => {
    const auto = fitSpace(base, false);
    const planned = fitSpace({ ...base, planWallLength: Number(auto.wallLength) + 40.04 }, false);
    expect(planned.wallLength).toBe(Math.round((Number(auto.wallLength) + 40.04) * 10) / 10);
    expect(calculateEstimate(planned).cost.total).toBeGreaterThan(calculateEstimate(auto).cost.total);
    // A signed design keeps its own lengths.
    expect(fitSpace({ ...base, planWallLength: 999 }, true).wallLength).toBe(fitSpace(base, true).wallLength);
  });
});
