/** The foundation the estimate worked out: columns, loads, piles and caps, as an engineer sizes them first. */
import { useApp } from '../context/App';
import type { Inputs, Result } from '../estimator/calc';
import { preliminaryDesign } from '../estimator/design';
import { formatNumber } from '../lib/format';
import { Card } from './ui';

/**
 * `perPileKn` is null when a signed design is used. `assumed` is true until a soil report gives the pile capacity.
 * `emptyReport` is true when a report is attached but has no borehole data to size the piles from.
 */
export default function PreliminaryDesign({ inputs, result, perPileKn, assumed, emptyReport = false }: {
  inputs: Inputs; result: Result; perPileKn: number | null; assumed: boolean; emptyReport?: boolean;
}) {
  const { tr } = useApp();
  const d = preliminaryDesign(inputs, result, perPileKn, inputs.pileDia);
  const n = (x: number, digits = 0) => formatNumber(Number(x.toFixed(digits)));
  const rows: [string, string][] = [
    [tr('ভবনের মাপ', 'Building size'), tr(`প্রায় ${n(d.lengthM, 1)} × ${n(d.widthM, 1)} মিটার, ${n(d.footprintM2)} বর্গমিটার`, `about ${n(d.lengthM, 1)} × ${n(d.widthM, 1)} m, ${n(d.footprintM2)} m²`)],
    [tr('তলা ও ফ্ল্যাট', 'Floors and flats'), tr(`${inputs.floors} তলা, প্রতি তলায় ${inputs.units}টি, মোট ${inputs.units * inputs.floors}টি ফ্ল্যাট`, `${inputs.floors} ${inputs.floors === 1 ? 'floor' : 'floors'}, ${inputs.units} a floor, ${inputs.units * inputs.floors} flats in all`)],
    [tr('কলাম', 'Columns'), tr(`প্রতি তলায় ${inputs.columnCount}টি, ${n(inputs.columnWidth * 1000)} × ${n(inputs.columnDepth * 1000)} মিমি`, `${inputs.columnCount} a floor, ${n(inputs.columnWidth * 1000)} × ${n(inputs.columnDepth * 1000)} mm`)],
    [tr('ভবনের মোট লোড', 'Total building load'), tr(`${n(d.load)} কিলোনিউটন (প্রায় ${n(d.load / 9.81)} টন)`, `${n(d.load)} kN (about ${n(d.load / 9.81)} tonnes)`)],
    [tr('পাইল', 'Piles'), tr(`${inputs.pileCount}টি, ${n(inputs.pileDia * 1000)} মিমি × ${n(inputs.pileLength, 1)} মিটার`, `${inputs.pileCount}, ${n(inputs.pileDia * 1000)} mm × ${n(inputs.pileLength, 1)} m`)],
    ...(perPileKn ? [[tr('একটি পাইলের ভার', 'Load on one pile'),
      assumed && emptyReport ? tr(`${n(perPileKn)} কিলোনিউটন (মাটির রিপোর্টে বোরহোলের তথ্য নেই, তাই কম ধরে)`, `${n(perPileKn)} kN (on the low side: the soil report has no borehole data)`)
        : assumed ? tr(`${n(perPileKn)} কিলোনিউটন (মাটির রিপোর্ট আসার আগে কম ধরে)`, `${n(perPileKn)} kN (on the low side until the soil report)`)
        : tr(`${n(perPileKn)} কিলোনিউটন (মাটির রিপোর্ট থেকে)`, `${n(perPileKn)} kN (from the soil report)`)] as [string, string]] : []),
    [tr('পাইল ক্যাপের কংক্রিট', 'Pile cap concrete'), tr(`${n(inputs.capConcrete, 1)} ঘনমিটার`, `${n(inputs.capConcrete, 1)} m³`)],
  ];
  return (
    <Card title={tr('ভিত্তি ও কাঠামো', 'Foundation and frame')}>
      <dl className="divide-y divide-line text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2">
            <dt className="text-muted">{k}</dt><dd className="font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
