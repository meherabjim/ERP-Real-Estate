/** A soil report's pile capacities for each size. */
import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useApp } from '../../context/App';
import { formatNumber } from '../../lib/format';
import { PILE_NAMES, type PileValue } from '../../soil/model';
import { AddButton, Card, Empty, IconButton, TableScroll } from '../../components/ui';
import type { PileSize, SizeResult } from './shared';

export const sameSize = (a: PileSize, b: PileSize) => a.pile_type === b.pile_type && a.diameter_m === b.diameter_m && a.depth_m === b.depth_m;

export function Capacities({ sizes, conclusions, canEdit, onAdd, onRemove }: {
  sizes: SizeResult[]; conclusions: PileValue[]; canEdit: boolean; onAdd: () => void; onRemove: (c: PileValue, name: string) => void;
}) {
  const { tr, pair } = useApp();
  const depths = [...new Set(sizes.map((s) => s.depth_m))].sort((a, b) => a - b);
  const [chosen, setChosen] = useState<string | null>(null);
  // Starts at the depth of the report's own conclusion.
  const depth = chosen ?? String(conclusions[0]?.depth_m ?? depths[0] ?? '');
  const shown = depth === 'all' ? sizes : sizes.filter((s) => String(s.depth_m) === depth);
  const kn = (x: number | null | undefined) => (x === null || x === undefined ? '—' : formatNumber(x));
  return (
    <Card
      title={tr('পাইলের ক্ষমতা (কিলোনিউটন)', 'Pile capacity (kN)')} subtitle={tr('প্রতিটি পাইলের জন্য, রিপোর্টের টেবিল থেকে', 'For one pile, from the tables in the report')}
      action={canEdit && <AddButton onClick={onAdd}>{tr('রিপোর্টের সিদ্ধান্ত যোগ করুন', 'Add a conclusion value')}</AddButton>}
    >
      {!sizes.length && <Empty>{tr('পাইলের ক্ষমতার কোনো তথ্য নেই।', 'There is no pile capacity data.')}</Empty>}
      {sizes.length > 0 && (
        <label className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          {tr('পাইলের গভীরতা', 'Pile depth')}
          <select className="input w-auto!" value={depth} onChange={(e) => setChosen(e.target.value)}>
            {depths.map((d) => <option key={d} value={d}>{tr(`${d} মিটার (প্রায় ${Math.round(d / 0.3048)} ফুট)`, `${d} m (about ${Math.round(d / 0.3048)} ft)`)}</option>)}
            <option value="all">{tr('সব গভীরতা', 'All depths')}</option>
          </select>
        </label>
      )}
      {sizes.length > 0 && (
        <TableScroll>
          <table className="table">
            <thead>
              <tr>
                <th>{tr('পাইল (মিটার)', 'Pile (m)')}</th><th>{tr('সবচেয়ে দুর্বল', 'Weakest')}</th>
                <th className="num">{tr('সবচেয়ে কম মান', 'Lowest value')}</th><th className="num">{tr('রিপোর্টের সিদ্ধান্ত', 'Conclusion')}</th>
                <th className="num">{tr('লেখা গুণকে', 'At stated factor')}</th><th className="num">{tr('অনুমোদিত ক্ষমতা', 'Allowed')}</th>
                <th className="num">{tr('কড়া যাচাইয়ের মান', 'Strict check')}</th>
                {canEdit && <th className="no-print"><span className="sr-only">{tr('সিদ্ধান্ত মুছুন', 'Remove conclusion')}</span></th>}
              </tr>
            </thead>
            <tbody>
              {shown.map((s) => {
                const c = s.capacity;
                const name = `${pair(PILE_NAMES[s.pile_type])} ${s.diameter_m} × ${s.depth_m}`;
                const own = conclusions.find((x) => sameSize(x, s));
                return (
                  <tr key={name}>
                    <td>{name}</td>
                    {c.complete ? (
                      <>
                        <td>{c.lowest_borehole}</td>
                        <td className="num">{kn(c.design_kn)}</td>
                        <td className={`num ${c.conclusion_above ? 'font-semibold text-bad' : ''}`}>{kn(c.conclusion_kn)}</td>
                        <td className="num">{kn(c.fs_adjusted_kn)} ({c.fs_stated})</td>
                        <td className="num">{kn(c.allowable_kn)}</td>
                        <td className="num font-semibold">{kn(c.strict_kn)}</td>
                      </>
                    ) : (
                      <td colSpan={6} className="whitespace-normal! text-bad">
                        {c.boreholes ? tr(`এই বোরহোলের মান নেই: ${c.missing.join(', ')}`, `No value for: ${c.missing.join(', ')}`) : tr('কোনো বোরহোল নেই', 'No boreholes')}
                      </td>
                    )}
                    {canEdit && <td className="no-print">{own && <IconButton icon={Trash2} label={tr(`${name}: সিদ্ধান্ত মুছুন`, `${name}: remove conclusion`)} onClick={() => onRemove(own, name)} />}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableScroll>
      )}
      <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-muted">
        <li>{tr('অনুমোদিত ক্ষমতা: সবচেয়ে কম বোরহোলের মান। উপযুক্ত লোড টেস্ট না থাকলে এর 50%।', 'Allowed: the lowest borehole value, or 50% of it without a suitable load test.')}</li>
        <li>{tr('কড়া যাচাইয়ের মান: সবচেয়ে কম বোরহোল, রিপোর্টের সিদ্ধান্ত এবং রিপোর্টে লেখা নিরাপত্তা গুণকের মধ্যে যেটি সবচেয়ে কম। লোড টেস্ট না থাকলে এরও 50%। এস্টিমেটের সতর্কতায় এটি লাগে, নকশায় নয়।', 'Strict check: the lowest of the lowest borehole, the conclusion and the value at the stated safety factor, also cut to 50% without a load test. Estimates use it for warnings. It is not for design.')}</li>
        <li>{tr('টেস্টের লোড সবচেয়ে কম মানের অন্তত দ্বিগুণ হতে হবে। এটি একটি অনুমান, প্রকৌশলীকে দিয়ে নিশ্চিত করুন।', 'The test load must be at least twice the lowest value. This is an assumption, so confirm it with the engineer.')}</li>
      </ul>
    </Card>
  );
}
