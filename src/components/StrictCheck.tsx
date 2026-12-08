/** Facts from the soil report and where each material rate came from, shown next to the estimate. */
import { ChevronDown } from 'lucide-react';
import { useApp } from '../context/App';
import type { Inputs } from '../estimator/calc';
import { formatDate, formatNumber } from '../lib/format';
import { Badge, Notice, TableScroll } from './ui';

export interface ReportSummary {
  boreholes: { code: string; total_depth_m: number; groundwater_m: number | null }[];
  groundwater: number | null;
  /** A level the engineer chose instead, with the reason. */
  design: { value: number; reason: string } | null;
}

/** Facts from the selected soil report. Without a report, nothing is shown as if it were real. */
export function SoilFacts({ summary, length }: { summary: ReportSummary | null; length: number }) {
  const { tr } = useApp();
  if (!summary) return <Notice tone="warn">{tr('মাটির রিপোর্ট বেছে নেওয়া হয়নি। বোরহোল ও পানির স্তরের তথ্য রিপোর্ট থেকেই আসে।', 'No soil report selected. Borehole and groundwater details come only from the report.')}</Notice>;
  const levels = summary.boreholes.map((b) => b.groundwater_m).filter((x): x is number => x !== null);
  // The highest water is the smallest depth below the ground.
  const highest = levels.length ? Math.min(...levels) : null;
  const differs = highest !== null && summary.groundwater !== null && Math.abs(summary.groundwater - highest) > 0.1;
  return (
    <div className="space-y-3">
      <TableScroll>
        <table className="table">
          <caption className="mb-2 text-start text-sm font-semibold">{tr(`মাটির রিপোর্টের ${summary.boreholes.length}টি বোরহোল`, `${summary.boreholes.length} boreholes in the soil report`)}</caption>
          <thead><tr><th>{tr('বোরহোল', 'Borehole')}</th><th className="num">{tr('গভীরতা', 'Depth')}</th><th className="num">{tr('মাটির নিচে পানি', 'Water below ground')}</th></tr></thead>
          <tbody>
            {summary.boreholes.map((b) => (
              <tr key={b.code}>
                <td>{b.code}</td>
                <td className={`num ${b.total_depth_m <= length ? 'font-semibold text-bad' : ''}`}>{formatNumber(b.total_depth_m)} {tr('মিটার', 'm')}</td>
                <td className="num">{b.groundwater_m === null ? tr('নেই', 'Missing') : `${formatNumber(b.groundwater_m)} ${tr('মিটার', 'm')}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
      {summary.design && <Notice>{tr(`প্রকৌশলীর নেওয়া পানির স্তর: মাটির ${formatNumber(summary.design.value)} মিটার নিচে। কারণ: ${summary.design.reason}`, `The engineer’s groundwater level: ${formatNumber(summary.design.value)} m below ground. Reason: ${summary.design.reason}`)}</Notice>}
      {highest !== null && !summary.design && <p className="text-sm">{tr(`নকশার জন্য সবচেয়ে ওপরের পানির স্তর: মাটির ${formatNumber(highest)} মিটার নিচে। প্রকৌশলী অন্য মান নিলে কারণ লিখিত দেবেন।`, `Highest groundwater, used for the design: ${formatNumber(highest)} m below ground. If the engineer uses another value, get the reason in writing.`)}</p>}
      {differs && <Notice tone="warn">{tr(`রিপোর্টের মূল অংশে পানির স্তর ${formatNumber(summary.groundwater!)} মিটার, কিন্তু বোরহোলে ${formatNumber(Math.min(...levels))} থেকে ${formatNumber(Math.max(...levels))} মিটার। প্রকৌশলীকে জিজ্ঞেস করুন।`, `The main report says ${formatNumber(summary.groundwater!)} m, but the boreholes show ${formatNumber(Math.min(...levels))} to ${formatNumber(Math.max(...levels))} m. Ask the engineer.`)}</Notice>}
      <p className="text-xs text-muted">{tr('রিপোর্টটি শুধু বোরিং করা জায়গাগুলোর মাটি দেখায়, মাঝের মাটি আলাদা হতে পারে।', 'The report covers only the places that were bored. The soil between them can be different.')}</p>
    </div>
  );
}
export interface RateRow {
  key: string; name: string; unit: string; status: string; source: string; date: string | null;
  /** This estimate does not use the configured value. */
  own: boolean;
}

/** The value, source and date of every material rate. */
export function RateSources({ inputs, rates, onRates }: { inputs: Inputs; rates: RateRow[]; onRates?: () => void }) {
  const { tr } = useApp();
  return (
    <details className="group card">
      <summary className="flex min-h-10 list-none flex-wrap items-center gap-2 font-semibold [&::-webkit-details-marker]:hidden">
        {tr('দরের উৎস ও তারিখ', 'Where the rates come from')}
        <span className="text-sm font-normal text-muted">{tr('শুধু অ্যাডমিন দেখেন', 'Only the admin sees this')}</span>
        <ChevronDown size={18} className="ml-auto shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      {onRates && <div className="mt-3 flex justify-end"><button type="button" className="btn" onClick={onRates}>{tr('হালনাগাদ', 'Update')}</button></div>}
      <div className="mt-3">
      <TableScroll>
        <table className="table min-w-[30rem]">
          <thead><tr><th>{tr('দর', 'Rate')}</th><th className="num">{tr('মান', 'Value')}</th><th>{tr('উৎস', 'Source')}</th><th>{tr('তারিখ', 'Date')}</th></tr></thead>
          <tbody>
            {rates.map((r) => {
              const { own } = r;
              return (
                <tr key={r.key}>
                  <td className="font-medium">{r.name}</td>
                  <td className="num">{inputs[r.key] === null ? '—' : formatNumber(inputs[r.key])}<span className="block text-xs text-muted">{r.unit}</span></td>
                  <td>{own ? tr('এই এস্টিমেটে নিজে দেওয়া', 'Entered in this estimate') : r.source || '—'}
                    {(own || r.status !== 'confirmed') && <span className="mt-1 block"><Badge tone="warn">{tr('যাচাই বাকি', 'Not verified')}</Badge></span>}</td>
                  <td>{!own && r.date ? formatDate(r.date) : <Badge tone="bad">{tr('তারিখ নেই', 'No date')}</Badge>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableScroll>
      </div>
    </details>
  );
}
