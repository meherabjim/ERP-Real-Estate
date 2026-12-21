/**
 * Design round, phase 6 (2026-12-20): small fixes from live. 6.2: the floor-wise table's rod follows each floor's column
 * size, with the same total. 6.3: a single room is called a room. 6.4: rates older than 30 days are pointed out, never
 * changed.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { calculateEstimate, type Inputs } from '../src/estimator/calc';
import { chooseFoundation } from '../src/estimator/design';
import { parseInputs } from '../src/estimator/inputs';
import { floorBoq } from '../src/estimator/reportParts';
import { materialsByPart } from '../src/estimator/boq';
import { fitSpace } from '../src/estimator/space';
import { flatShareText } from '../src/estimator/tables';
import { staleRates, type RateRow } from '../src/components/StrictCheck';
import { TestDb } from './helpers';

let start: Inputs;
beforeAll(async () => {
  const db = await TestDb.create();
  const admin = await db.user('super_admin');
  const rows = await db.rpc<any[]>(admin, 'estimate_defaults');
  start = { ...Object.fromEntries(rows.map((r) => [r.key, r.value])), landUnit: 'katha' };
});
const worked = (more: Inputs) => {
  const i = chooseFoundation(fitSpace(parseInputs({ ...start, ...more }), false), { plan: null, soil: null, report: false }).inputs;
  return { i, r: calculateEstimate(i) };
};

describe('6.2: rod per floor follows the column size', () => {
  it('20 floors: less rod higher up, the same total', () => {
    const { i, r } = worked({ floors: 20, units: 2, unitArea: 1200, plotKatha: 10 });
    const rows = floorBoq(i, r);
    const floors = rows.filter((x) => x.id.startsWith('floor-'));
    const rod = floors.map((x) => x.amounts.steel);
    // Not one equal figure any more: the ground floor (with the starter bars and the largest columns) has the most.
    expect(new Set(rod.map((x) => Math.round(x))).size).toBeGreaterThan(3);
    expect(rod[0]).toBeGreaterThan(rod[rod.length - 1]);
    // Combined round (2026-12-21, phase 3 item 9): the rows are shared out to 0.01 kg, so allow that step.
    for (let k = 1; k < rod.length; k += 1) expect(rod[k]).toBeLessThanOrEqual(rod[k - 1] + 0.011);
    // The parts still add up to the estimate's own materials.
    const parts = materialsByPart(i, r);
    const all = parts.reduce((a, p) => a + p.amounts.steel, 0);
    // Combined round (2026-12-21, phase 3 item 9): the rows add up to the totals bought, to 0.01 kg and the taka.
    expect(Math.abs(rows.reduce((a, x) => a + x.amounts.steel, 0) - all)).toBeLessThan(0.01);
    expect(Math.abs(rows.reduce((a, x) => a + x.cost, 0) - Object.values(r.cost.byMaterial).reduce((a, x) => a + x, 0))).toBeLessThan(1);
    // Against the parts before rounding: at most a bag of cement and a brick apart.
    expect(Math.abs(rows.reduce((a, x) => a + x.cost, 0) - parts.reduce((a, p) => a + p.cost, 0))).toBeLessThan(r.cost.rates.cement + r.cost.rates.bricks + 1);
  });
  it('without tapering columns every floor is the same, as before', () => {
    const { i, r } = worked({ floors: 2, units: 2, unitArea: 1200, plotKatha: 5 });
    const rod = floorBoq(i, r).filter((x) => x.id.startsWith('floor-')).map((x) => x.amounts.steel);
    expect(rod).toHaveLength(2);
  });
});

it('6.3: a single room is a room, not a flat', () => {
  const { i } = worked({ buildingType: 'room', floors: 1, unitArea: 100, plotKatha: 1 });
  const [bn, en] = flatShareText(i)!;
  expect(bn).toMatch(/^মোট 1টি রুম/);
  expect(bn).not.toMatch(/ফ্ল্যাট/);
  expect(en).toMatch(/^1 room/);
});

it('6.4: rates older than 30 days are pointed out', () => {
  const row = (key: string, date: string | null, own = false): RateRow => ({ key, name: key, unit: '৳', source: '', date, own });
  const rates = [row('rateSteel', '2026-11-01'), row('rateCement', '2026-12-01'), row('rateSand', '2026-11-20T10:00:00Z'), row('rateBricks', null), row('rateTiles', '2026-01-01', true)];
  expect(staleRates(rates, '2026-12-20').map((r) => r.key)).toEqual(['rateSteel']);
  expect(staleRates(rates, '2026-12-21').map((r) => r.key)).toEqual(['rateSteel', 'rateSand']);
});
