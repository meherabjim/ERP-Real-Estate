/** Facts from the soil report and where each material rate came from, shown next to the estimate. */
import { ChevronDown } from 'lucide-react';
import { useApp } from '../context/App';
import type { Inputs } from '../estimator/calc';
import { daysBetween, formatDate, formatNumber, today } from '../lib/format';
import { Notice, TableScroll } from './ui';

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
  key: string; name: string; unit: string; source: string;
  /** The price date, or the day the rate was last changed. */
  date: string | null;
  /** This estimate does not use the configured value. */
  own: boolean;
}

/** Rates older than this are pointed out to the admin (design round 6.4). The rates themselves are never changed. */
export const RATE_STALE_DAYS = 30;
/** The configured rates last dated more than RATE_STALE_DAYS ago (not the ones entered in this estimate). */
export const staleRates = (rates: RateRow[], on: string = today()) =>
  rates.filter((r) => !r.own && r.date && daysBetween(r.date.slice(0, 10), on) > RATE_STALE_DAYS);

/** Today's market rates, in the values column. The admin can change them for every new estimate. */
export function RateSources({ inputs, rates, onRates }: { inputs: Inputs; rates: RateRow[]; onRates?: () => void }) {
  const { tr } = useApp();
  const stale = staleRates(rates);
  return (
    <>
    {stale.length > 0 && (
      <Notice tone="warn" data-testid="stale-rates">
        {tr(`${stale.length}টি দর ${RATE_STALE_DAYS} দিনের বেশি পুরোনো: ${stale.map((r) => `${r.name} (${formatDate(r.date)})`).join(', ')}। বাজার দেখে দর হালনাগাদ করুন।`,
          `${stale.length} ${stale.length === 1 ? 'rate is' : 'rates are'} more than ${RATE_STALE_DAYS} days old: ${stale.map((r) => `${r.name} (${formatDate(r.date)})`).join(', ')}. Check the market and update ${stale.length === 1 ? 'it' : 'them'}.`)}
        {onRates && <button type="button" className="btn mt-2 flex" onClick={onRates}>{tr('দর বদলান', 'Change rates')}</button>}
      </Notice>
    )}
    <details id="part-market-rates" className="group card p-0!">
      <summary className="flex min-h-12 list-none items-center gap-2 px-4 py-2 font-semibold [&::-webkit-details-marker]:hidden">
        {tr('আজকের বাজারদর', 'Today’s market rates')}
        <ChevronDown size={18} className="ml-auto shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-3 border-t border-line p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted">{tr('এখানে দর বদলালে নতুন সব এস্টিমেটে নতুন দর বসবে।', 'A rate changed here is used in every new estimate.')}</p>
          {onRates && <button type="button" className="btn" onClick={onRates}>{tr('দর বদলান', 'Change rates')}</button>}
        </div>
        <TableScroll>
          <table className="table min-w-[26rem]">
            <thead><tr><th>{tr('দর', 'Rate')}</th><th className="num">{tr('মান', 'Value')}</th><th>{tr('তারিখ', 'Date')}</th></tr></thead>
            <tbody>
              {rates.map((r) => (
                <tr key={r.key}>
                  <td className="font-medium">{r.name}{r.source && !r.own && <span className="block text-xs font-normal text-muted">{r.source}</span>}</td>
                  <td className="num">{inputs[r.key] === null ? '—' : formatNumber(inputs[r.key])}<span className="block text-xs text-muted">{r.unit}</span></td>
                  <td>{r.own ? tr('এই এস্টিমেটে নিজে দেওয়া', 'Entered in this estimate') : r.date ? formatDate(r.date) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </div>
    </details>
    </>
  );
}
