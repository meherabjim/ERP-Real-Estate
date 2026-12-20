import { Package } from 'lucide-react';
/** Every material for each part of the building, with the work it is for. Shown on the estimate page and printed. */
import { useApp } from '../context/App';
import { materialsByPart, shareOut } from '../estimator/boq';
import type { Inputs, Result } from '../estimator/calc';
import { unitName } from '../estimator/fields';
import { materialIds, MATERIALS, wholeCost, wholeMoney } from '../estimator/tables';
import { amountStep, boughtAmount } from './CostPart';
import { formatNumber } from '../lib/format';
import { Card, TableScroll } from './ui';

export function MaterialsTable({ inputs, result }: { inputs: Inputs; result: Result }) {
  const { tr, lang } = useApp();
  const rows = materialsByPart(inputs, result);
  // Only the materials this building uses.
  const ids = materialIds.filter((id) => rows.some((r) => r.amounts[id] > 0));
  const total = result.quantities.total;
  // Each column is shared out so that its parts add up to the total row.
  const shown = Object.fromEntries(ids.map((id) => [id, shareOut(rows.map((r) => r.amounts[id]), boughtAmount(id, total[id]), amountStep(id))]));
  // Money too: the parts add up to the materials total printed in the cost table.
  const materials = wholeCost(result).materials;
  const money = shareOut(rows.map((r) => r.cost), materials, 1);
  const amount = (id: (typeof ids)[number], k: number) => (rows[k].amounts[id] > 0 ? formatNumber(shown[id][k]) : '—');
  return (
    <TableScroll>
      <table className="table min-w-[44rem]">
        <thead>
          <tr>
            <th>{tr('কাজ', 'Part')}</th>
            {ids.map((id) => <th key={id} className="num">{MATERIALS[id].name[lang]}<span className="block text-xs font-normal">{unitName(MATERIALS[id].unit, lang)}</span></th>)}
            <th className="num">{tr('মালামালের দাম', 'Materials')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, k) => (
            <tr key={r.id}>
              <td className="min-w-36"><b className="font-semibold">{r.name[lang]}</b><span className="block text-xs text-muted">{r.work[lang]}</span></td>
              {ids.map((id) => <td key={id} className="num">{amount(id, k)}</td>)}
              <td className="num">{wholeMoney(money[k])}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td>{tr('মোট কিনতে হবে', 'To buy in all')}</td>
            {ids.map((id) => <td key={id} className="num">{formatNumber(boughtAmount(id, total[id]))}</td>)}
            <td className="num">{wholeMoney(materials)}</td>
          </tr>
        </tfoot>
      </table>
    </TableScroll>
  );
}

export default function MaterialsByPart({ inputs, result }: { inputs: Inputs; result: Result }) {
  const { tr } = useApp();
  return (
    <Card icon={Package} title={tr('কোন কাজে কত মালামাল', 'Materials for each part')} subtitle={tr(`${inputs.waste}% অপচয়সহ। মোট সারিতে সিমেন্ট, ইট ও রড পূর্ণ সংখ্যায়, আর সব কাজ মিলে ঠিক মোটের সমান।`, `With ${inputs.waste}% waste. The total row rounds cement, bricks and steel up, and the parts add up to it.`)}>
      <MaterialsTable inputs={inputs} result={result} />
    </Card>
  );
}
