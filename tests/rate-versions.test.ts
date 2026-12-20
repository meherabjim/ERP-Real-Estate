/**
 * Rate versions (the owner's order of 20 Dec 2026, migration 005900): every change to a rate is kept as a new
 * version with its value, date and who made it; new estimates use the latest; a saved estimate keeps its own rates
 * until it is re-priced on purpose.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Inputs } from '../src/estimator/calc';
import { TestDb } from './helpers';

let db: TestDb;
let admin: string;
let worker: string;
let base: Inputs;
const defaults = async () => Object.fromEntries((await db.rpc<any[]>(admin, 'estimate_defaults')).map((r) => [r.key, r]));

beforeAll(async () => {
  db = await TestDb.create();
  admin = await db.user('super_admin');
  worker = await db.user('contractor');
  base = Object.fromEntries((await db.rpc<any[]>(admin, 'estimate_defaults')).map((r) => [r.key, r.value]));
});
afterAll(async () => { await db.pg.close(); });

describe('rate versions', () => {
  it('starts every rate with one version: the built-in value', async () => {
    const d = await defaults();
    for (const key of ['rateCement', 'rateSteel', 'rateLift']) {
      const h = await db.rpc<any[]>(admin, 'rate_history', { p_key: key });
      expect(h, key).toHaveLength(1);
      expect(Number(h[0].value), key).toBe(Number(d[key].value));
      expect(h[0].set_by_name).toBe('system');
    }
  });

  it('keeps each change as a new version, with the value, the date and who, and new estimates use the latest', async () => {
    await db.rpc(admin, 'set_market_rate', { p_key: 'rateCement', p_value: 560 });
    await db.rpc(admin, 'set_market_rate', { p_key: 'rateCement', p_value: 575 });
    // The rates dialog and the settings table write the rates row directly: that is kept too.
    await db.as(admin, `update public.rates set value = 590 where key = 'cement'`);
    const h = await db.rpc<any[]>(admin, 'rate_history', { p_key: 'rateCement' });
    expect(h.map((x) => Number(x.value))).toEqual([590, 575, 560, Number(h[3].value)]);
    expect(h[1]).toMatchObject({ source_en: 'Market price entered by the admin' });
    expect(h[1].price_date).toBeTruthy();
    expect(h[0].set_by_name).not.toBe('system');
    expect((await defaults()).rateCement.value).toBe(590);
    // A rate kept as an estimate default (no row in the rates table).
    await db.rpc(admin, 'set_market_rate', { p_key: 'rateLift', p_value: 4000000 });
    const lift = await db.rpc<any[]>(admin, 'rate_history', { p_key: 'rateLift' });
    expect(lift.map((x) => Number(x.value)).slice(0, 2)).toEqual([4000000, Number(lift[1].value)]);
    expect(lift[0].set_by_name).not.toBe('system');
    // Saving the same value again is no new version.
    await db.as(admin, `update public.rates set value = 590 where key = 'cement'`);
    expect(await db.rpc<any[]>(admin, 'rate_history', { p_key: 'rateCement' })).toHaveLength(4);
  });

  it('can never be changed or deleted, and only the admin changes a rate', async () => {
    await expect(db.sql('update public.rate_versions set value = 1')).rejects.toThrow('append_only');
    await expect(db.sql('delete from public.rate_versions')).rejects.toThrow('append_only');
    await expect(db.as(admin, 'delete from public.rate_versions')).rejects.toThrow();
    await expect(db.rpc(worker, 'set_market_rate', { p_key: 'rateCement', p_value: 1 })).rejects.toThrow('access_denied');
    // Everyone who uses estimates can read the history.
    expect((await db.rpc<any[]>(worker, 'rate_history', { p_key: 'rateCement' })).length).toBeGreaterThan(0);
  });

  it('leaves a saved estimate on the rates it was made with', async () => {
    const inputs = { ...(base as Record<string, unknown>), rateCement: 600 };
    const id = await db.rpc<string>(worker, 'save_estimate', {
      p_id: null, p_revision: null, p_name: 'Priced estimate', p_project: null, p_inputs: inputs, p_confirmed: {},
    });
    await db.rpc(admin, 'set_market_rate', { p_key: 'rateCement', p_value: 640 });
    const [row] = await db.as(worker, 'select inputs from public.estimates where id = $1', [id]);
    expect(row.inputs.rateCement).toBe(600);
    expect((await defaults()).rateCement.value).toBe(640);
  });
});
