/** The preliminary design on the estimate page: columns, loads, piles and caps, as an engineer sizes them first. */
import { Ruler } from 'lucide-react';
import { useApp } from '../context/App';
import type { Inputs, Result } from '../estimator/calc';
import { preliminaryDesign } from '../estimator/design';
import type { Capacity } from '../estimator/strict';
import { formatNumber } from '../lib/format';
import { Card, Notice } from './ui';

export default function PreliminaryDesign({ inputs, result, capacity, onUse }: {
  inputs: Inputs; result: Result; capacity: Capacity | null; onUse: (patch: Inputs) => void;
}) {
  const { tr } = useApp();
  const perPile = capacity?.complete ? capacity.strict_kn ?? null : null;
  const d = preliminaryDesign(inputs, result, perPile, inputs.pileDia);
  const n = (x: number, digits = 0) => formatNumber(Number(x.toFixed(digits)));
  const rows: [string, string][] = [
    [tr('ভবনের মাপ (আন্দাজ)', 'Building size (estimate)'), tr(`প্রায় ${n(d.lengthM, 1)} × ${n(d.widthM, 1)} মিটার, ${n(d.footprintM2)} বর্গমিটার`, `about ${n(d.lengthM, 1)} × ${n(d.widthM, 1)} m, ${n(d.footprintM2)} m²`)],
    [tr('ফ্ল্যাট', 'Flats'), tr(`প্রতি তলায় ${inputs.units}টি, মোট ${inputs.units * inputs.floors}টি`, `${inputs.units} a floor, ${inputs.units * inputs.floors} in all`)],
    [tr('কলাম', 'Columns'), tr(`${d.columnsX} × ${d.columnsY} সারি, প্রতি তলায় ${d.columns}টি, প্রায় 5 মিটার পরপর`, `${d.columnsX} × ${d.columnsY} rows, ${d.columns} a floor, about 5 m apart`)],
    [tr('ভবনের মোট লোড', 'Total building load'), tr(`${n(d.load)} কিলোনিউটন (প্রায় ${n(d.load / 9.81)} টন)`, `${n(d.load)} kN (about ${n(d.load / 9.81)} tonnes)`)],
    [tr('সবচেয়ে বেশি লোডের কলাম', 'Most loaded column'), tr(`${n(d.columnLoad)} কিলোনিউটন`, `${n(d.columnLoad)} kN`)],
    [tr('নিচতলার কলামের মাপ', 'Ground-floor column size'), tr(`${n(d.columnSide * 1000)} × ${n(d.columnSide * 1000)} মিমি, রড প্রায় ${n(d.columnSteelKgPerM, 1)} কেজি প্রতি মিটারে`, `${n(d.columnSide * 1000)} × ${n(d.columnSide * 1000)} mm, about ${n(d.columnSteelKgPerM, 1)} kg of steel a metre`)],
    ...(d.piles ? [
      [tr('কলামপ্রতি পাইল', 'Piles under each column'), tr(`কোণে ${d.piles.perColumn.corner}টি, পাশে ${d.piles.perColumn.edge}টি, ভেতরে ${d.piles.perColumn.inner}টি`, `corner ${d.piles.perColumn.corner}, edge ${d.piles.perColumn.edge}, inner ${d.piles.perColumn.inner}`)] as [string, string],
      [tr('মোট পাইল', 'Total piles'), tr(`${d.piles.total}টি (${n(inputs.pileDia * 1000)} মিমি × ${n(inputs.pileLength, 1)} মিটার)`, `${d.piles.total} (${n(inputs.pileDia * 1000)} mm × ${n(inputs.pileLength, 1)} m)`)] as [string, string],
      [tr('পাইল ক্যাপের কংক্রিট', 'Pile cap concrete'), tr(`${n(d.piles.capConcrete, 1)} ঘনমিটার`, `${n(d.piles.capConcrete, 1)} m³`)] as [string, string],
    ] : []),
  ];
  return (
    <Card title={tr('প্রাথমিক নকশার আন্দাজ', 'Preliminary design estimate')} subtitle={tr('প্রকৌশলী শুরুতে যেভাবে আন্দাজ করেন', 'The way an engineer sizes a building first')}>
      <dl className="divide-y divide-line text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2">
            <dt className="text-muted">{k}</dt><dd className="font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
      {!d.piles && (
        <Notice tone="warn" className="mt-3">{tr('পাইলের হিসাবের জন্য ওপরে মাটির রিপোর্ট বেছে নিন।', 'Choose a soil report above to work out the piles.')}</Notice>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button" className="btn btn-primary"
          onClick={() => onUse({
            columnCount: d.columns, columnWidth: d.columnSide, columnDepth: d.columnSide,
            ...(d.piles ? { pileCount: d.piles.total, capConcrete: Number(d.piles.capConcrete.toFixed(1)) } : {}),
          })}
        >
          <Ruler size={16} aria-hidden />{tr('এস্টিমেটে বসান', 'Use in the estimate')}
        </button>
      </div>
      <p className="mt-3 text-xs text-muted">{tr(
        'এটি কাঠামোর নকশা নয়। ভূমিকম্প, বাতাস, বিম, ছাদ আর বিস্তারিত হিসাব এতে নেই। কলাম প্রায় 5 মিটার পরপর, লোডে 10% বাড়তি (সিঁড়ি, লিফট, পানির ট্যাংক), প্রতি কলামের নিচে অন্তত 2টি পাইল ধরা হয়েছে। বাজেট আর প্রকৌশলীর সংখ্যা মিলিয়ে দেখার জন্য। নির্মাণের আগে লাইসেন্সপ্রাপ্ত প্রকৌশলীর সই করা নকশা লাগবে।',
        'This is not a structural design. Earthquake, wind, beams, slabs and every detail are left out. Columns are about 5 m apart, 10% is added to the load (stairs, lift, water tanks), and every column has at least 2 piles. It is for the budget and for checking the engineer’s numbers. A design signed by a licensed engineer is needed before building.',
      )}</p>
    </Card>
  );
}
