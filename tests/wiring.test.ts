/**
 * Step 7 of the estimate plan (section 14.4): wiring is a tick box, off by default, priced at an average rate for each
 * sq ft, and the labels say it is an average, not a design.
 */
import { describe, expect, it } from 'vitest';
import { calculateEstimate, type Inputs } from '../src/estimator/calc';
import { FIELDS } from '../src/estimator/fields';
import { notIncluded } from '../src/estimator/tables';
import { WORKS } from '../src/estimator/works';
import { sqlFiles } from './helpers';
import { openDatabase, setUpDatabase } from '../src/backend/localDb';

const field = (k: string) => FIELDS.find((f) => f.key === k)!;
const defaults = (): Inputs => Object.fromEntries(FIELDS.map((f) => [f.key, f.value]));

describe('wiring at an average rate', () => {
  // Combined round (owner, 2026-12-21): empty by default, which means by the kind of job: off for rooms and 1 floor,
  // on for flats of 2 floors or more (inputs.ts modeDefault).
  it('is empty (by the kind of job) by default, here and in the database', async () => {
    expect(field('withElectrical').value).toBeNull();
    expect(field('rateElectrical').value).toBe(150);
    const pg = await openDatabase();
    await setUpDatabase(pg, sqlFiles, false);
    const row = (await pg.query<{ default_value: unknown }>(`select default_value from public.estimator_inputs where key = 'withElectrical'`)).rows[0];
    expect(row.default_value).toBeNull();
    await pg.close();
  }, 60000);

  it('says it is an average, not a design, in both languages and with no English in the Bangla', () => {
    for (const k of ['withElectrical', 'rateElectrical']) {
      const f = field(k);
      expect(f.label.en, k).toMatch(/average/i);
      expect(f.label.bn, k).toMatch(/গড় দর/);
      expect(f.label.bn + f.why.bn, k).not.toMatch(/[A-Za-z]/);
      expect(f.why.en, k).toMatch(/number of points/);
    }
    expect(field('withElectrical').why.en).toMatch(/not a design/);
    expect(WORKS.electrical.name.en).toMatch(/average rate/);
    expect(WORKS.electrical.name.bn).toMatch(/গড় দর/);
  });

  it('costs the built area times the rate when ticked, and is listed as left out when not', () => {
    const i = { ...defaults(), floors: 3, units: 2, unitArea: 1000 };
    const off = calculateEstimate(i);
    const on = calculateEstimate({ ...i, withElectrical: true });
    const row = on.cost.works.rows.find((w) => w.id === 'electrical')!;
    expect(row.quantity).toBeCloseTo(on.volumes.area.sqft, 9);
    expect(row.cost).toBeCloseTo(on.volumes.area.sqft * 150, 6);
    expect(off.cost.works.rows.find((w) => w.id === 'electrical')?.cost ?? 0).toBe(0);
    expect(notIncluded(off, 'en').toLowerCase()).toContain('electrical work');
    expect(notIncluded(on, 'en').toLowerCase()).not.toContain('electrical work');
  });
});
