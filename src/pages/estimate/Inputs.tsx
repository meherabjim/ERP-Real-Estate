/** The input sections of the estimate page: one box per value, the soil help and the piles' share of the cost. */
import { useState, type ReactNode } from 'react';
import {
  ArrowDownToLine, BrickWall, ChevronDown, Columns3, FlaskConical, Grid3x3, HardHat, Info, Layers, LayoutGrid, Paintbrush, SlidersHorizontal, Tags,
  type LucideIcon,
} from 'lucide-react';
import { useApp } from '../../context/App';
import { BORING_SPACING, LARGE_BUILDING_FLOORS, soilGuidance, type Inputs, type Result, type SoilWarning } from '../../estimator/calc';
import { SOURCES, unitName, type InputField, type Text } from '../../estimator/fields';
import type { DefaultRow } from '../../estimator/inputs';
import { wholeMoney } from '../../estimator/tables';
import { formatDate, formatNumber } from '../../lib/format';
import { SoilFacts, type ReportSummary } from '../../components/StrictCheck';
import { Badge, Notice } from '../../components/ui';
import { StatusBadge } from '../config/shared';

/** How much of the cost is the piles. For a low building this is often most of it. */
export function PileShare({ cost, count }: { cost: Result['cost']; count: number }) {
  const { tr } = useApp();
  const pct = cost.total > 0 ? Math.round((cost.piles / cost.total) * 100) : 0;
  return (
    <div className="mt-4 rounded-xl border border-line p-3 text-sm">
      <p className="flex flex-wrap justify-between gap-2"><span>{tr(`এর মধ্যে ${count}টি পাইল (মালামাল, শ্রমিক ও পাইলিং)`, `Of this, ${count} piles (materials, labour and piling)`)}</span><b>{wholeMoney(cost.piles)} · {pct}%</b></p>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-sunken" aria-hidden><div className={`h-full rounded-full ${pct > 50 ? 'bg-warn' : 'bg-accent'}`} style={{ width: `${pct}%` }} /></div>
      <p className="mt-1 text-muted">{tr(`পাইল ছাড়া বাকি কাজ: ${wholeMoney(cost.total - cost.piles)}।`, `Everything else: ${wholeMoney(cost.total - cost.piles)}.`)}</p>
    </div>
  );
}

/** A picture for each group of values, so the long form is easy to find one's way in. */
const PART_ICONS: Record<string, LucideIcon> = {
  layout: LayoutGrid, soil: Layers, piling: ArrowDownToLine, structure: Columns3, walls: BrickWall, mix: FlaskConical,
  rates: Tags, labour: HardHat, bars: Grid3x3, works: Paintbrush,
};

export function Part({ id, title, note, open, problems, children, n }: {
  id: string; title: string; note?: string; open: boolean; problems: number; children: ReactNode;
  /** Its place in the form, shown as a number. */
  n?: number;
}) {
  const { tr } = useApp();
  const Icon = PART_ICONS[id] ?? SlidersHorizontal;
  return (
    <details id={`part-${id}`} open={open} className="group card overflow-hidden p-0!">
      <summary className="flex min-h-14 list-none items-center gap-3 px-4 py-2.5 font-semibold transition-colors hover:bg-sunken group-open:bg-accent-soft/60 [&::-webkit-details-marker]:hidden">
        <span className="relative grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent group-open:bg-accent group-open:text-on-accent" aria-hidden>
          <Icon size={18} />
          {n !== undefined && <span className="absolute -end-1.5 -top-1.5 grid size-4.5 place-items-center rounded-full bg-surface text-[10px] font-bold text-accent ring-1 ring-line">{n}</span>}
        </span>
        {title}
        {problems > 0 && <Badge tone="bad">{tr(`${problems}টি ঠিক করুন`, `${problems} to fix`)}</Badge>}
        <ChevronDown size={18} className="ml-auto shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="border-t border-line p-4">
        {note && <Notice tone="warn" className="mb-4">{note}</Notice>}
        {children}
      </div>
    </details>
  );
}

export function InputBox({ field: f, value, error, source, isDefault, onChange, placeholder, locked }: {
  field: InputField; value: Inputs[string]; error?: Text; source?: DefaultRow; isDefault: boolean; onChange: (v: Inputs[string]) => void; placeholder?: string;
  /** A choice the app fixes, with the reason shown under it (the piling switch when the soil report needs piles). */
  locked?: Text | null;
}) {
  const { tr, lang } = useApp();
  const [open, setOpen] = useState(false);
  const id = `est-${f.key}`;
  const common = { id, className: 'input', 'aria-invalid': Boolean(error), 'aria-describedby': error ? `${id}-error` : undefined };
  const wide = ['text', 'depths', 'checkbox'].includes(f.type);
  return (
    <div className={wide ? 'sm:col-span-2' : ''}>
      <div className="mb-1 flex items-center gap-1">
        {f.type === 'checkbox' && (
          <input id={id} type="checkbox" className="mr-1 size-5 shrink-0 accent-accent" checked={value === true} onChange={(e) => onChange(e.target.checked)} />
        )}
        {f.type === 'depths'
          ? <span className="text-sm font-medium">{f.label[lang]} ({unitName(f.unit, lang)})</span>
          : <label htmlFor={id} className="text-sm font-medium">{f.label[lang]}</label>}
        <button
          type="button" className="-my-1 grid size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-sunken hover:text-accent"
          aria-label={tr(`${f.label.bn}: ব্যাখ্যা`, `${f.label.en}: explanation`)} aria-expanded={open} aria-controls={`${id}-info`}
          onClick={() => setOpen((v) => !v)}
        >
          <Info size={16} aria-hidden />
        </button>
      </div>
      <div id={`${id}-info`} hidden={!open} className="mb-2 space-y-1 rounded-lg bg-accent-soft px-3 py-2 text-sm">
        <p>{f.why[lang]}</p>
        <p>{tr('কে দেবেন', 'Who provides it')}: <b>{SOURCES[f.source][lang]}</b></p>
        {source && !source.editable && (
          <div className="flex flex-wrap items-center gap-2">
            {isDefault ? (
              <>
                <StatusBadge status={source.status} />
                <span>{lang === 'bn' ? source.source_bn : source.source_en}</span>
                <span className="text-muted">
                  ({source.price_date ? `${tr('দরের তারিখ', 'price date')} ${formatDate(source.price_date)}, ` : ''}{tr('হালনাগাদ', 'updated')} {formatDate(source.updated_at)})
                </span>
              </>
            ) : <span>{tr('সেটিংসের মানের বদলে এখানে আলাদা মান দেওয়া হয়েছে।', 'This estimate uses its own value instead of the configured one.')}</span>}
          </div>
        )}
      </div>
      {f.type === 'number' && (
        <span className="flex items-center gap-2">
          <input {...common} inputMode={f.integer ? 'numeric' : 'decimal'} autoComplete="off" placeholder={placeholder} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
          {f.unit && <span className="shrink-0 text-sm text-muted">{unitName(f.unit, lang)}</span>}
        </span>
      )}
      {f.type === 'select' && (
        <select {...common} value={locked ? 'yes' : value ?? ''} disabled={Boolean(locked)} onChange={(e) => onChange(e.target.value)}>
          {f.optional && <option value="">{tr('এখনো জানা নেই', 'Not known yet')}</option>}
          {Object.entries(f.options!).map(([k, text]) => <option key={k} value={k}>{text[lang]}</option>)}
        </select>
      )}
      {f.type === 'text' && <textarea {...common} rows={2} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />}
      {f.type === 'depths' && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(value as unknown[]).map((depth, n) => (
            <label key={n} className="text-xs text-muted">
              {tr(`বোরহোল ${n + 1}`, `Borehole ${n + 1}`)}
              <input
                className="input" inputMode="decimal" autoComplete="off" value={(depth as string | number | null) ?? ''} aria-invalid={Boolean(error)}
                onChange={(e) => onChange((value as unknown[]).map((d, i) => (i === n ? e.target.value : d)))}
              />
            </label>
          ))}
        </div>
      )}
      {locked && <p className="mt-1 text-sm text-muted" data-locked>{locked[lang]}</p>}
      {error && <p id={`${id}-error`} className="mt-1 text-sm text-bad">{error[lang]}</p>}
    </div>
  );
}

export function SoilHelp({ inputs, summary }: { inputs: Inputs; summary: ReportSummary | null }) {
  const { tr } = useApp();
  const g = soilGuidance(inputs, summary?.boreholes.map((b) => b.total_depth_m) ?? null);
  const kinds: [string, string][] = [
    ['uniform', tr('একরকম মাটি', 'Uniform soil')], ['average', tr('মাঝারি', 'Average')], ['erratic', tr('অনিয়মিত মাটি', 'Erratic soil')],
  ];
  const text: Record<SoilWarning, string> = {
    erratic: tr('মাটি অনিয়মিত। বোরহোল কাছাকাছি (15 মিটার) করতে হবে, বেশি বোরহোলও লাগতে পারে। প্রকৌশলীর সাথে কথা বলুন।', 'The soil is erratic. Boreholes must be close together (15 m), and more may be needed. Ask the engineer.'),
    smallPlot: tr('প্লট ছোট, তাই শুধু দূরত্বের নিয়ম মানলে বোরহোল খুব কম হতে পারে। সংখ্যা ও জায়গা প্রকৌশলীকে দিয়ে ঠিক করান।', 'The plot is small, so the spacing rule alone can give too few boreholes. Let the engineer set their number and position.'),
    smallPlotGuess: tr('প্লটের আয়তন দেওয়া হয়নি। ভবনের মাপ দেখে প্লটটি ছোট মনে হচ্ছে। বোরহোলের সংখ্যা ও জায়গা প্রকৌশলীকে দিয়ে ঠিক করান।', 'The plot area is missing. Judging by the building size, the plot may be small. Let the engineer set the number and position of boreholes.'),
    shallowBoring: tr('অন্তত একটি বোরহোল পাইলের চেয়ে গভীর নয়। পাইলের তলার নিচের মাটির তথ্যও দরকার।', 'At least one borehole is not deeper than the piles. Soil data below the pile tip is also needed.'),
    doesNotFit: tr('এক তলার আয়তন প্লটের চেয়ে বড়। ইউনিট, আয়তন ও প্লটের মাপ আবার দেখুন।', 'One floor is larger than the plot. Check the units, areas and plot size.'),
  };
  return (
    <div className="mt-5 space-y-3">
      <SoilFacts summary={summary} length={inputs.pileLength} />
      <h3 className="text-sm font-semibold">{tr('BNBC 2020: বোরহোলের মধ্যে দূরত্ব', 'BNBC 2020: distance between boreholes')}</h3>
      <table className="table">
        <thead><tr><th>{tr('মাটি', 'Soil')}</th><th className="num">{tr('ছোট ভবন', 'Small building')}</th><th className="num">{tr('বড় ভবন', 'Large building')}</th></tr></thead>
        <tbody>
          {kinds.map(([id, name]) => (
            <tr key={id} className={inputs.soilVariability === id ? 'bg-accent-soft' : ''}>
              <td>{name}</td>
              {['small', 'large'].map((size) => <td key={size} className={`num ${size === g.size ? 'font-semibold' : 'text-muted'}`}>{BORING_SPACING[size][id]} {tr('মিটার', 'm')}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-sm">{tr('যাচাই করার নিয়ম: বোরহোলের গভীরতা ফাউন্ডেশনের সবচেয়ে ছোট মাপের কমপক্ষে 5 গুণ। এই ভবনে এটি খাটে কি না, প্রকৌশলীর কাছে জেনে নিন।', 'Rule to verify: boreholes should be at least 5 times as deep as the smallest foundation dimension. Ask the engineer if it applies here.')}</p>
      <p className="text-sm">{tr(`${inputs.floors} তলা বলে ভবনটি ${g.size === 'large' ? 'বড়' : 'ছোট'} ধরা হয়েছে (${LARGE_BUILDING_FLOORS} তলা থেকে বড়, অনুমান)।`, `With ${inputs.floors} floor(s), this counts as a ${g.size} building (${LARGE_BUILDING_FLOORS} or more floors is large, assumed).`)} <Badge tone="warn">{tr('উৎস যাচাই বাকি', 'Source not verified')}</Badge></p>
      {g.coverage !== null && (
        <p className="text-sm">{tr(`ভবনটি প্লটের প্রায় ${formatNumber(g.coverage)}% জায়গা নেবে। রাজউকের সীমা স্থপতির সাথে যাচাই করুন।`, `The building covers about ${formatNumber(g.coverage)}% of the plot. Check the RAJUK limit with the architect.`)}</p>
      )}
      {g.warnings.map((w) => <Notice key={w} tone={w === 'doesNotFit' ? 'bad' : 'warn'}>{text[w]}</Notice>)}
    </div>
  );
}
