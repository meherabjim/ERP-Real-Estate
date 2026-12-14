/** Work priced as finished work (works.ts): earthwork, shuttering, paint, doors and windows, plumbing and the rest. */
import { useApp } from '../context/App';
import type { Result } from '../estimator/calc';
import { unitName } from '../estimator/fields';
import { wholeCost, wholeMoney } from '../estimator/tables';
import { formatNumber } from '../lib/format';

export function OtherWorksTable({ result: r }: { result: Result }) {
  const { tr, lang } = useApp();
  const works = wholeCost(r).works;
  if (works.rows.length === 0) return <p className="text-sm text-muted">{tr('কোনো কাজের দর দেওয়া নেই।', 'No rates are entered for this work.')}</p>;
  return (
    <table className="table">
      <thead><tr><th>{tr('কাজ', 'Work')}</th><th className="num">{tr('পরিমাণ', 'Quantity')}</th><th className="num">{tr('দর', 'Rate')}</th><th className="num">{tr('খরচ', 'Cost')}</th></tr></thead>
      <tbody>
        {works.rows.map((w) => (
          <tr key={w.id}>
            <td>{w.name[lang]}{w.basis && <span className="block text-xs text-muted">{w.basis[lang]}</span>}</td>
            <td className="num">{formatNumber(Number(w.quantity.toFixed(w.unit === 'pcs' || w.unit === 'rooms' || w.unit === 'people' ? 0 : 1)))} {unitName(w.unit, lang)}</td>
            <td className="num">{formatNumber(w.rate)}</td><td className="num">{wholeMoney(w.cost)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot><tr><td colSpan={3}>{tr('মোট অন্যান্য কাজ', 'Total other work')}</td><td className="num">{wholeMoney(works.total)}</td></tr></tfoot>
    </table>
  );
}
