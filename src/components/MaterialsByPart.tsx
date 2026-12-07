/** Every material for each part of the building, with the work it is for. Shown on the estimate page and printed. */
import { useApp } from '../context/App';
import { materialsByPart } from '../estimator/boq';
import type { Inputs, Result } from '../estimator/calc';
import { unitName } from '../estimator/fields';
import { materialIds, MATERIALS, wholeMoney } from '../estimator/tables';
import { boughtAmount } from './CostPart';
import { formatNumber } from '../lib/format';
import { Card, TableScroll } from './ui';

export function MaterialsTable({ inputs, result }: { inputs: Inputs; result: Result }) {
  const { tr, lang } = useApp();
  const rows = materialsByPart(inputs, result);
  // Only the materials this building uses.
  const ids = materialIds.filter((id) => rows.some((r) => r.amounts[id] > 0));
  const amount = (id: (typeof ids)[number], x: number) => (x > 0 ? formatNumber(id === 'steel' || id === 'cement' || id === 'bricks' ? Math.round(x) : Number(x.toFixed(2))) : '—');
  const total = result.quantities.total;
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
          {rows.map((r) => (
            <tr key={r.id}>
              <td><b className="font-semibold">{r.name[lang]}</b><span className="block text-xs text-muted">{r.work[lang]}</span></td>
              {ids.map((id) => <td key={id} className="num">{amount(id, r.amounts[id])}</td>)}
              <td className="num">{wholeMoney(r.cost)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td>{tr('মোট কিনতে হবে', 'To buy in all')}</td>
            {ids.map((id) => <td key={id} className="num">{formatNumber(boughtAmount(id, total[id]))}</td>)}
            <td className="num">{wholeMoney(result.cost.materials)}</td>
          </tr>
        </tfoot>
      </table>
    </TableScroll>
  );
}

export default function MaterialsByPart({ inputs, result }: { inputs: Inputs; result: Result }) {
  const { tr } = useApp();
  return (
    <Card title={tr('কোন কাজে কত মালামাল', 'Materials for each part')} subtitle={tr(`${inputs.waste}% অপচয়সহ। মোট সারিতে সিমেন্ট ও ইট পূর্ণ সংখ্যায়।`, `With ${inputs.waste}% waste. The total row rounds cement and bricks up.`)}>
      <MaterialsTable inputs={inputs} result={result} />
    </Card>
  );
}
