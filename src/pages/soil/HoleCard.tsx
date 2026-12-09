/** One borehole of a soil report: its layers, SPT readings and lab tests. */
import { ChevronDown, Pencil, Trash2 } from 'lucide-react';
import { useApp } from '../../context/App';
import { formatNumber } from '../../lib/format';
import { KN, LAB_FIELDS, LAB_TYPES, PILE_NAMES, SOIL_NAMES, SOURCE_NAMES, UNIT_NAMES, type Borehole, type SoilDoc } from '../../soil/model';
import { Empty, IconButton, TableScroll } from '../../components/ui';
import { sameSize } from './Capacities';
import { sameLab } from './Dialogs';
import { type Dialog, round } from './shared';

export function HoleCard({ hole: h, canEdit, open }: { hole: Borehole; canEdit: boolean; open: (d: Dialog) => void }) {
  const { tr, pair, lang } = useApp();
  const metre = tr('মিটার', 'm');
  const without = (change: (x: Borehole) => Borehole) => (d: SoilDoc): SoilDoc => ({ ...d, boreholes: d.boreholes.map((x) => (x.code === h.code ? change(x) : x)) });
  return (
    <details className="group card p-0!">
      <summary className="flex min-h-12 list-none flex-wrap items-center gap-x-3 px-4 py-2 [&::-webkit-details-marker]:hidden">
        <b className="font-semibold">{h.code}</b>
        <span className="text-sm text-muted">
          {tr('গভীরতা', 'Depth')} {h.total_depth_m} {metre} · {tr('পানির স্তর', 'Water level')} {h.groundwater_m ?? '—'} {h.groundwater_m !== null && metre}
        </span>
        <ChevronDown size={18} className="ml-auto shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-5 border-t border-line p-4 text-sm">
        {canEdit && (
          <div className="no-print flex flex-wrap gap-2">
            <button type="button" className="btn" onClick={() => open({ kind: 'borehole', hole: h })}><Pencil size={16} aria-hidden />{tr('লগ ও SPT বদলান', 'Edit log and SPT')}</button>
            <button type="button" className="btn" onClick={() => open({ kind: 'lab', hole: h })}>{tr('ল্যাব পরীক্ষা যোগ করুন', 'Add lab test')}</button>
            <button type="button" className="btn" onClick={() => open({ kind: 'piles', hole: h })}>{tr('পাইলের ক্ষমতা যোগ করুন', 'Add pile capacity')}</button>
            <IconButton icon={Trash2} label={tr(`${h.code}: বোরহোল মুছুন`, `${h.code}: remove borehole`)} onClick={() => open({ kind: 'remove', name: h.code, change: (d) => ({ ...d, boreholes: d.boreholes.filter((x) => x.code !== h.code) }) })} />
          </div>
        )}
        {h.layers.length > 0 && (
          <div>
            <h3 className="mb-1 font-semibold">{tr('মাটির স্তর', 'Soil layers')}</h3>
            <ol className="list-decimal pl-5">{h.layers.map((l, n) => <li key={n}>{lang === 'en' ? l.soil_en || l.soil : l.soil}: {l.thickness_m} {metre}</li>)}</ol>
          </div>
        )}
        <div>
          <h3 className="mb-1 font-semibold">{tr('SPT মান', 'SPT values')}</h3>
          <TableScroll>
            <table className="table">
              <thead><tr><th className="num">{tr('গভীরতা (মিটার)', 'Depth (m)')}</th><th>{tr('মাটি', 'Soil')}</th><th className="num">{tr('মাঠের মান', 'Field')}</th><th className="num">{tr('শক্তি সংশোধিত', 'Energy corrected')}</th><th className="num">{tr('পুরো সংশোধিত', 'Fully corrected')}</th></tr></thead>
              <tbody>{h.spt.map((s) => <tr key={s.depth_m}><td className="num">{s.depth_m}</td><td>{pair(SOIL_NAMES[s.soil])}</td><td className="num">{s.n_field}</td><td className="num">{s.n60 ?? '—'}</td><td className="num">{s.n_corrected ?? '—'}</td></tr>)}</tbody>
            </table>
          </TableScroll>
        </div>
        <div>
          <h3 className="mb-1 font-semibold">{tr('ল্যাব পরীক্ষা', 'Lab tests')}</h3>
          {!h.labs.length && <Empty>{tr('কোনো ল্যাব পরীক্ষা নেই।', 'There are no lab tests.')}</Empty>}
          <ul className="divide-y divide-line">
            {h.labs.map((l) => {
              const name = `${pair(LAB_TYPES[l.test_type].name)}, ${l.depth_m} ${metre}`;
              return (
                <li key={`${l.test_type}${l.source}${l.depth_m}`} className="flex items-center gap-2 py-1.5">
                  <span className="min-w-0 flex-1">
                    <b className="font-medium">{name}</b> <span className="text-muted">({pair(SOURCE_NAMES[l.source])}{l.sample_no && `, ${l.sample_no}`})</span>
                    <span className="block">{LAB_TYPES[l.test_type].fields.filter((k) => l.results[k] !== undefined).map((k) => `${pair(LAB_FIELDS[k].name)} ${l.results[k]} ${pair(LAB_FIELDS[k].unit)}`.trim()).join(' · ')}</span>
                  </span>
                  {canEdit && <IconButton icon={Trash2} label={tr(`${name}: মুছুন`, `${name}: remove`)} onClick={() => open({ kind: 'remove', name, change: without((x) => ({ ...x, labs: x.labs.filter((y) => !sameLab(y, l)) })) })} />}
                </li>
              );
            })}
          </ul>
        </div>
        <details>
          <summary className="min-h-10 py-2 font-semibold text-accent">{tr(`রিপোর্টে পাইলের ক্ষমতা (${h.capacities.length}টি)`, `Pile capacity in the report (${h.capacities.length})`)}</summary>
          {!h.capacities.length && <Empty>{tr('পাইলের ক্ষমতার কোনো তথ্য নেই।', 'There is no pile capacity data.')}</Empty>}
          <ul className="divide-y divide-line">
            {h.capacities.map((c) => {
              const name = `${pair(PILE_NAMES[c.pile_type])} ${c.diameter_m} × ${c.depth_m} ${metre}`;
              return (
                <li key={name} className="flex items-center gap-2 py-1.5">
                  <span className="min-w-0 flex-1">
                    <b className="font-medium">{name}</b>: {c.value} {pair(UNIT_NAMES[c.unit])}
                    {c.unit !== 'kN' && ` = ${formatNumber(round(c.value * KN[c.unit], 1))} ${pair(UNIT_NAMES.kN)}`}
                    {c.skin !== null && <span className="block text-muted">{tr('গা', 'Skin')} {c.skin} + {tr('তলা', 'base')} {c.base} − {tr('ওজন', 'weight')} {c.weight}</span>}
                  </span>
                  {canEdit && <IconButton icon={Trash2} label={tr(`${name}: মুছুন`, `${name}: remove`)} onClick={() => open({ kind: 'remove', name: `${h.code}: ${name}`, change: without((x) => ({ ...x, capacities: x.capacities.filter((y) => !sameSize(y, c)) })) })} />}
                </li>
              );
            })}
          </ul>
        </details>
      </div>
    </details>
  );
}
