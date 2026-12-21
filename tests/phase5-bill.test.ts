/**
 * The full round of 21 Dec 2026, phase 5: the bill of quantities. Numbered items by floor with subtotals and a grand
 * total equal to the estimate's, a measurement sheet for each item, the waste and the materials and labour, an empty
 * PWD code list, comparing saved versions, and the Excel file with formulas. The rates are the estimate's own.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { calculateEstimate, MATERIAL_IDS, type Inputs } from '../src/estimator/calc';
import { chooseFoundation } from '../src/estimator/design';
import { parseInputs } from '../src/estimator/inputs';
import { columnFloorWeights, floorBoq } from '../src/estimator/reportParts';
import { fitSpace } from '../src/estimator/space';
import { billOfQuantities, compareBills, PWD_SOR, versionsFromAudit, type Bill } from '../src/estimator/bill';
import { billWorkbook } from '../src/estimator/billExcel';
import { TestDb } from './helpers';

let start: Inputs;
beforeAll(async () => {
  const db = await TestDb.create();
  const admin = await db.user('super_admin');
  const rows = await db.rpc<any[]>(admin, 'estimate_defaults');
  start = { ...Object.fromEntries(rows.map((r) => [r.key, r.value])), landUnit: 'katha' };
});
function worked(more: Inputs) {
  const entered = parseInputs({ ...start, ...more });
  const i = chooseFoundation(fitSpace(entered, false), { plan: null, soil: null, report: false }).inputs;
  return { i, r: calculateEstimate(i) };
}

const CASES: [string, Inputs][] = [
  ['1 room of 100 sq ft', { buildingType: 'room', floors: 1, unitArea: 100, plotKatha: 1 }],
  ['2 floors, 2 × 1200, 5 katha', { floors: 2, units: 2, unitArea: 1200, plotKatha: 5 }],
  ['6 floors, 2 × 1200, 10 katha', { floors: 6, units: 2, unitArea: 1200, plotKatha: 10 }],
  ['6 floors with parking below', { floors: 6, units: 2, unitArea: 1200, plotKatha: 10, groundUse: 'parking' }],
  ['20 floors, 2 × 1200, 10 katha', { floors: 20, units: 2, unitArea: 1200, plotKatha: 10, withLift: 'yes', stairCount: 2 }],
];
const items = (b: Bill) => b.sections.flatMap((s) => s.items);

describe('the bill adds up to the estimate', () => {
  for (const [name, more] of CASES) {
    it(name, () => {
      const { i, r } = worked(more);
      const bill = billOfQuantities(i, r);
      // The grand total is the estimate's total, and each subtotal the sum of its items.
      expect(Math.abs(bill.total - r.cost.total)).toBeLessThan(0.01);
      for (const s of bill.sections) expect(Math.abs(s.subtotal - s.items.reduce((a, x) => a + x.amount, 0))).toBeLessThan(1e-6);
      // Materials and labour add up to each amount, and to the estimate's materials and labour.
      for (const x of items(bill)) {
        if (x.material !== null) expect(Math.abs((x.material ?? 0) + (x.labour ?? 0) - x.amount)).toBeLessThan(1e-6);
        expect(Math.abs(x.qty * x.rate - x.amount)).toBeLessThan(1e-6 * Math.max(1, x.amount));
        // The measurement sheet: the lines add up to the whole building, and the share of it is the item's quantity.
        expect(Math.abs(x.measure.lines.reduce((a, l) => a + l.qty, 0) - x.measure.building)).toBeLessThan(1e-9 * Math.max(1, x.measure.building));
        expect(Math.abs(x.measure.building * x.measure.share - x.qty)).toBeLessThan(1e-9 * Math.max(1, x.qty));
        expect(x.wastage).toBeGreaterThanOrEqual(0);
      }
      const sum = (k: 'material' | 'labour') => items(bill).reduce((a, x) => a + (x[k] ?? 0), 0);
      expect(Math.abs(sum('material') - r.cost.materials)).toBeLessThan(0.01);
      expect(Math.abs(sum('labour') - r.cost.labour)).toBeLessThan(0.01);
      // The rounding to whole bags and bricks is small next to the materials.
      const balance = items(bill).find((x) => x.part === 'balance');
      if (balance) expect(Math.abs(balance.amount)).toBeLessThan(0.02 * r.cost.materials);
      // Each floor's materials are the floor-wise table's (reportParts.ts floorBoq).
      // Combined round (2026-12-21, phase 3 item 9): the floor-wise rows are rounded to the whole bags and bricks
      // bought, which the bill keeps in its own balance line, so each floor may differ by its share of that rounding.
      // At most one bag of cement, one brick and a taka of money a row.
      const slack = r.cost.rates.cement + r.cost.rates.bricks + 1;
      for (const row of floorBoq(i, r)) {
        const s = bill.sections.find((x) => x.id === row.id);
        expect(Math.abs((s?.items.reduce((a, x) => a + (x.material ?? 0), 0) ?? 0) - row.cost)).toBeLessThan(slack);
      }
      // The boring of the piles is the piling work, and the other work is calc.ts's own list.
      expect(items(bill).find((x) => x.part === 'boring')?.amount ?? 0).toBeCloseTo(r.cost.pilingWork, 6);
      for (const w of r.cost.works.rows.filter((x) => x.cost !== 0)) {
        const x = items(bill).find((y) => y.key === `works/${w.id}`);
        expect(x?.amount).toBe(w.cost);
        expect(x?.rate).toBeCloseTo(w.quantity > 0 ? w.rate : w.cost, 6);
      }
      // Numbered 1.1, 1.2 … in each section, with a key that does not depend on the numbering.
      bill.sections.forEach((s, n) => s.items.forEach((x, k) => expect(x.no).toBe(`${n + 1}.${k + 1}`)));
      expect(new Set(items(bill).map((x) => x.key)).size).toBe(items(bill).length);
    });
  }
});

it('one section a floor, with the ground floor and the roof parapet', () => {
  const { i, r } = worked({ floors: 6, units: 2, unitArea: 1200, plotKatha: 10, groundUse: 'parking' });
  const ids = billOfQuantities(i, r).sections.map((s) => s.id);
  expect(ids).toEqual(['foundation', 'floor-1', 'floor-2', 'floor-3', 'floor-4', 'floor-5', 'floor-6', 'roof', 'works']);
  const bill = billOfQuantities(i, r);
  expect(bill.sections[1].name.en).toBe('Ground floor (parking)');
  // The parapet's brickwork is the roof's.
  const roof = bill.sections.find((s) => s.id === 'roof')!.items.find((x) => x.part === 'wall')!;
  expect(roof.qty).toBeCloseTo(r.volumes.parapet, 9);
  // The columns' measurement lines are each column size × floors.
  const col = bill.sections[1].items.find((x) => x.part === 'column')!;
  expect(col.measure.building).toBeCloseTo(r.volumes.concrete.column, 9);
  // Each floor's share follows its own column size (design round 6.2, 2026-12-20; it was an equal 1/6 before).
  const cw = columnFloorWeights(i, r);
  expect(col.measure.share).toBeCloseTo(cw.concrete[0], 12);
  const top = bill.sections[6].items.find((x) => x.part === 'column')!;
  expect(col.measure.share).toBeGreaterThan(top.measure.share);
  expect(col.material!).toBeGreaterThan(top.material!);
});

it('no PWD code is made up', () => {
  expect(Object.keys(PWD_SOR)).toHaveLength(0);
  const { i, r } = worked({ floors: 6, units: 2, unitArea: 1200, plotKatha: 10 });
  expect(items(billOfQuantities(i, r)).every((x) => x.sor === null)).toBe(true);
});

it('the Bangla bill has no English words', () => {
  const allowed = /\b(ERP|GPS|NID|CSV|PDF|SMS|BNBC|RAJUK|SPT|UCS|BBS|JPG|PNG|WebP|MB|BH)\b/g;
  for (const [, more] of CASES) {
    const { i, r } = worked(more);
    const bill = billOfQuantities(i, r);
    const texts = [...bill.sections.map((s) => s.name.bn), ...items(bill).flatMap((x) => [x.description.bn, x.detail?.bn ?? '', x.measure.shareText?.bn ?? '', ...x.measure.lines.map((l) => l.text.bn)])];
    for (const s of texts) expect(s.replace(allowed, ''), s).not.toMatch(/[A-Za-z]{2,}/);
  }
});

it('compares two versions item by item', () => {
  const a = worked({ floors: 6, units: 2, unitArea: 1200, plotKatha: 10 });
  const b = worked({ floors: 7, units: 2, unitArea: 1200, plotKatha: 10 });
  const ba = billOfQuantities(a.i, a.r);
  const bb = billOfQuantities(b.i, b.r);
  const d = compareBills(ba, bb);
  expect(d.totalBefore).toBe(ba.total);
  expect(d.totalAfter).toBe(bb.total);
  // A new floor is a new section: its items were not there before.
  expect(d.changes.some((c) => c.key.startsWith('floor-7/') && c.amountBefore === 0 && c.amountAfter > 0)).toBe(true);
  // The changes add up to the change of the total.
  const moved = d.changes.reduce((s, c) => s + c.amountAfter - c.amountBefore, 0);
  expect(Math.abs(moved - (bb.total - ba.total))).toBeLessThan(0.5 * d.changes.length + 1);
  expect(compareBills(ba, ba).changes).toHaveLength(0);
});

it('rebuilds the saved versions from the audit log', () => {
  const v = versionsFromAudit([
    { id: 1, at: '2026-12-20T10:00:00Z', action: 'INSERT', old_value: null, new_value: { id: 'e', revision: 1, inputs: { floors: 5 } } },
    // Saving the totals changes only the totals: no new version.
    { id: 2, at: '2026-12-20T10:00:01Z', action: 'UPDATE', old_value: { totals: null }, new_value: { totals: { total: 1 } } },
    { id: 4, at: '2026-12-21T09:00:00Z', action: 'UPDATE', old_value: { revision: 1, inputs: { floors: 5 } }, new_value: { revision: 2, inputs: { floors: 6 } } },
    // A rename keeps the revision and the values.
    { id: 3, at: '2026-12-20T11:00:00Z', action: 'UPDATE', old_value: { name: 'a' }, new_value: { name: 'b' } },
    { id: 5, at: '2026-12-22T09:00:00Z', action: 'UPDATE', old_value: { revision: 2, name: 'b' }, new_value: { revision: 3, name: 'c' } },
  ]);
  expect(v.map((x) => [x.revision, x.inputs.floors])).toEqual([[1, 5], [2, 6], [3, 6]]);
});

it('the Excel file has formulas that give the bill', async () => {
  const { i, r } = worked({ floors: 6, units: 2, unitArea: 1200, plotKatha: 10 });
  const bill = billOfQuantities(i, r);
  const wb = await billWorkbook(bill, { lang: 'en', title: 'Excel check', date: '21-12-2026' });
  const back = new ExcelJS.Workbook();
  await back.xlsx.load(await wb.xlsx.writeBuffer());
  const boq = back.getWorksheet('Bill of quantities')!;
  const ms = back.getWorksheet('Measurement')!;
  const result = (v: ExcelJS.CellValue) => (v && typeof v === 'object' && 'formula' in v ? Number(v.result) : Number(v));
  let found = 0;
  let amounts = 0;
  let grand: number | null = null;
  boq.eachRow((row) => {
    const no = row.getCell(1).value;
    if (typeof no === 'string' && /^\d+\.\d+$/.test(no)) {
      found += 1;
      const amount = row.getCell(6).value as ExcelJS.CellFormulaValue;
      expect(amount.formula).toBe(`D${row.number}*E${row.number}`);
      // The quantity is the measurement sheet's cell for the item.
      const q = row.getCell(4).value as ExcelJS.CellFormulaValue;
      expect(q.formula).toMatch(/^'Measurement'!G\d+$/);
      const ref = Number(q.formula.split('!G')[1]);
      expect(result(ms.getRow(ref).getCell(7).value)).toBeCloseTo(Number(q.result), 9);
      // What Excel works out, quantity × rate, is the amount.
      expect(Number(q.result) * Number(row.getCell(5).value)).toBeCloseTo(Number(amount.result), 4);
      amounts += Number(amount.result);
    }
    if (row.getCell(2).value === 'Grand total') {
      const g = row.getCell(6).value as ExcelJS.CellFormulaValue;
      expect(g.formula).toMatch(/^F\d+(\+F\d+)*$/);
      grand = Number(g.result);
    }
  });
  expect(found).toBe(items(bill).length);
  expect(Math.abs(amounts - r.cost.total)).toBeLessThan(0.01);
  expect(Math.abs((grand ?? 0) - r.cost.total)).toBeLessThan(0.01);
  // The materials are the estimate's, at its rates.
  expect(MATERIAL_IDS.every((k) => r.cost.rates[k] === (k === 'local_sand' ? i.rateLocalSand ?? i.rateSand : k === 'brick_chips' ? i.rateBrickChips ?? i.rateStone : i[`rate${k[0].toUpperCase()}${k.slice(1)}`]))).toBe(true);
});
