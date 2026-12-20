/**
 * The soil report's piles worked out with and without a pile load test, side by side (combined round, phase 1): which
 * value of the report is used, the factors on it, the load, the count, the spacing and whether they fit under the
 * building.
 */
import type { PileWorking } from '../../estimator/design';
import { formatNumber } from '../../lib/format';
import { useApp } from '../../context/App';

export function PileWorkingTable({ rows, chosen }: { rows: PileWorking[]; chosen: boolean }) {
  const { tr } = useApp();
  if (rows.length < 2) return null;
  const n = (x: number, d = 0) => formatNumber(Number(x.toFixed(d)));
  const mm = (x: number) => formatNumber(Math.round(x * 1000));
  const lines: [string, (w: PileWorking) => string][] = [
    [tr('পাইলের মাপ', 'Pile size'), (w) => tr(`${mm(w.pileDia)} মিমি × ${n(w.pileLength, 1)} মিটার`, `${mm(w.pileDia)} mm × ${n(w.pileLength, 1)} m`)],
    [tr('রিপোর্টের মান (একটি পাইল)', 'Report value (one pile)'), (w) => (w.reportKn === null ? '—'
      : tr(`${n(w.reportKn)} কিলোনিউটন, ${w.fromSpt ? 'SPT থেকে' : 'রিপোর্টের টেবিল'}${w.borehole ? `, ${w.borehole}` : ''}`,
        `${n(w.reportKn)} kN, ${w.fromSpt ? 'from the SPT' : "the report's table"}${w.borehole ? `, ${w.borehole}` : ''}`))],
    [tr('নিরাপত্তা গুণক (রিপোর্ট → ধরা হয়েছে)', 'Safety factor (report → used)'), (w) => `${w.fsReport ?? '—'} → ${w.fsUsed ?? '—'}`],
    [tr('টেস্ট ছাড়া নিয়ম', 'Rule for untested piles'), (w) => (w.share < 1 ? tr(`${n(w.share * 100)}% ধরা হয়েছে`, `${n(w.share * 100)}% taken`) : tr('প্রযোজ্য নয়', 'Does not apply'))],
    [tr('একটি পাইলে ধরা হয়েছে', 'Used for one pile'), (w) => tr(`${n(w.perPileKn)} কিলোনিউটন`, `${n(w.perPileKn)} kN`)],
    [tr('ভবনের মোট ভার', 'Building load'), (w) => tr(`${n(w.loadKn)} কিলোনিউটন`, `${n(w.loadKn)} kN`)],
    [tr('পাইল', 'Piles'), (w) => tr(`${n(w.piles)}টি${w.pileRaft ? ', পাইল র‍্যাফটে' : ''}`, `${n(w.piles)}${w.pileRaft ? ', under a pile raft' : ''}`)],
    [tr('দূরত্ব (ব্যাসের ৩ গুণ)', 'Spacing (3 widths)'), (w) => tr(`${n(w.spacingM, 2)} মিটার`, `${n(w.spacingM, 2)} m`)],
    [tr('ভবনের নিচে ধরে', 'Fit under the building'), (w) => tr(`${n(w.room)}টি`, `${n(w.room)}`)],
    [tr('ক্যাপের আয়তন / ভবনের নিচে', 'Cap area / building area'), (w) => tr(`${n(w.capAreaM2)} / ${n(w.footprintM2)} বর্গমিটার`, `${n(w.capAreaM2)} / ${n(w.footprintM2)} m²`)],
    [tr('ফল', 'Result'), (w) => (w.fits ? tr('ধরে', 'Fits') : tr('ধরে না: প্রকৌশলীর পর্যালোচনা দরকার', 'Does not fit: needs engineer review'))],
  ];
  return (
    <div className="mt-4 overflow-x-auto rounded-xl border border-line" data-testid="pile-working">
      <table className="w-full min-w-[30rem] text-sm">
        <caption className="px-3 pt-2 text-start font-semibold">{tr('পাইলের হিসাব: লোড টেস্ট ছাড়া ও সহ', 'Pile working: without and with a load test')}</caption>
        <thead>
          <tr className="border-b border-line text-start">
            <th className="px-3 py-2 text-start font-medium" scope="col">{tr('ধাপ', 'Step')}</th>
            {rows.map((w) => (
              <th key={String(w.loadTest)} className={`px-3 py-2 text-start font-medium ${w.loadTest === chosen ? 'bg-accent-soft' : ''}`} scope="col">
                {w.loadTest ? tr('লোড টেস্টসহ', 'With a load test') : tr('লোড টেস্ট ছাড়া', 'Without a load test')}
                {w.loadTest === chosen && <span className="ms-1 text-xs text-muted">({tr('ধরা হয়েছে', 'counted')})</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lines.map(([name, value]) => (
            <tr key={name} className="border-b border-line last:border-0 align-top">
              <th className="px-3 py-1.5 text-start font-normal text-muted" scope="row">{name}</th>
              {rows.map((w) => <td key={String(w.loadTest)} className={`px-3 py-1.5 ${!w.fits && name === lines[lines.length - 1][0] ? 'font-semibold text-bad' : ''}`}>{value(w)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
