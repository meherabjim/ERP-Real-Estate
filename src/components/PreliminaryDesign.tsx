import { Columns3 } from 'lucide-react';
/** The foundation the estimate worked out: columns, loads, piles and caps, as an engineer sizes them first. */
import { useApp } from '../context/App';
import { groundHomes, groundUse, homeCount, type Inputs, type Result } from '../estimator/calc';
import { preliminaryDesign, type FoundationSource } from '../estimator/design';
import { capDetail } from '../estimator/piling';
import { formatNumber } from '../lib/format';
import { Card } from './ui';

/**
 * `perPileKn` is the soil report's capacity of one pile, null without one or when a signed design is used.
 * `source` is where the foundation comes from (design.ts chooseFoundation); `report` whether a soil report is linked.
 */
export default function PreliminaryDesign({ inputs, result, perPileKn, source, report }: {
  inputs: Inputs; result: Result; perPileKn: number | null; source: FoundationSource; report: boolean;
}) {
  const guessed = source === 'assumedPiles';
  const { tr } = useApp();
  const d = preliminaryDesign(inputs, result, perPileKn, inputs.pileDia);
  const footing = result.quantities.foundation.caps?.footing ? result.quantities.foundation.caps : null;
  const n = (x: number, digits = 0) => formatNumber(Number(x.toFixed(digits)));
  const ground = groundUse(inputs);
  const rows: [string, string][] = [
    [tr('ভবনের মাপ', 'Building size'), tr(`প্রায় ${n(d.lengthM, 1)} × ${n(d.widthM, 1)} মিটার, ${n(d.footprintM2)} বর্গমিটার`, `about ${n(d.lengthM, 1)} × ${n(d.widthM, 1)} m, ${n(d.footprintM2)} m²`)],
    [tr('তলা ও ফ্ল্যাট', 'Floors and flats'), tr(`${inputs.floors} তলা, প্রতি তলায় ${inputs.units}টি, মোট ${homeCount(inputs)}টি ${ground === 'house' ? 'ঘর (নিচতলার বাসাসহ)' : 'ফ্ল্যাট'}`, `${inputs.floors} ${inputs.floors === 1 ? 'floor' : 'floors'}, ${inputs.units} a floor, ${homeCount(inputs)} ${ground === 'house' ? 'homes with the house on the ground floor' : 'flats in all'}`)],
    ...(ground === 'parking' ? [[tr('নিচতলা', 'Ground floor'), tr('গাড়ি রাখার জায়গা (পার্কিং), একটি গার্ড রুম ও টয়লেট', 'Car parking, with a guard room and a toilet')]] as [string, string][] : []),
    ...(ground === 'house' ? [[tr('নিচতলা', 'Ground floor'), tr('নিজের বাসা (পুরো তলা)', 'A house (the whole floor)')]] as [string, string][] : []),
    ...(ground === 'flats' && groundHomes(inputs) !== inputs.units ? [[tr('নিচতলা', 'Ground floor'), tr(`${groundHomes(inputs)}টি ফ্ল্যাট`, `${groundHomes(inputs)} flats`)]] as [string, string][] : []),
    [tr('কলাম', 'Columns'), tr(`প্রতি তলায় ${inputs.columnCount}টি, ${n(inputs.columnWidth * 1000)} × ${n(inputs.columnDepth * 1000)} মিমি`, `${inputs.columnCount} a floor, ${n(inputs.columnWidth * 1000)} × ${n(inputs.columnDepth * 1000)} mm`)],
    [tr('বিম', 'Beams'), tr(`প্রতি তলায় ${n(inputs.beamLength, 1)} মিটার, ${n(inputs.beamWidth * 1000)} × ${n(inputs.beamDepth * 1000)} মিমি`, `${n(inputs.beamLength, 1)} m a floor, ${n(inputs.beamWidth * 1000)} × ${n(inputs.beamDepth * 1000)} mm`)],
    [tr('ভবনের মোট লোড', 'Total building load'), tr(`${n(d.load)} কিলোনিউটন (প্রায় ${n(d.load / 9.81)} টন)`, `${n(d.load)} kN (about ${n(d.load / 9.81)} tonnes)`)],
    ...(inputs.pileCount > 0 ? [
      [tr('পাইল', 'Piles'), tr(`${inputs.pileCount}টি, ${n(inputs.pileDia * 1000)} মিমি × ${n(inputs.pileLength, 1)} মিটার`, `${inputs.pileCount}, ${n(inputs.pileDia * 1000)} mm × ${n(inputs.pileLength, 1)} m`)],
      ...(perPileKn ? [[tr('একটি পাইলের ভার', 'Load on one pile'), guessed
        ? tr(`${n(perPileKn)} কিলোনিউটন (মাটি পরীক্ষা ছাড়া, ধরে নেওয়া মাটিতে: আনুমানিক, মাটির রিপোর্ট লাগবে)`, `${n(perPileKn)} kN (no soil test, on an assumed soil: approximate, soil report needed)`)
        : tr(`${n(perPileKn)} কিলোনিউটন (মাটির রিপোর্ট থেকে)`, `${n(perPileKn)} kN (from the soil report)`)]] : []),
      [capDetail(inputs)?.raft ? tr('পাইল র‍্যাফটের কংক্রিট (আলাদা ক্যাপ গায়ে গায়ে লেগে যেত)', 'Pile raft concrete (separate caps would almost touch)') : tr('পাইল ক্যাপের কংক্রিট', 'Pile cap concrete'), tr(`${n(inputs.capConcrete, 1)} ঘনমিটার`, `${n(inputs.capConcrete, 1)} m³`)],
    ] as [string, string][] : footing ? [
      footing.raft ? [tr('র‍্যাফট ফাউন্ডেশন', 'Raft foundation'), tr(`আলাদা ফুটিং কলামের মাঝে আঁটে না, তাই পুরো ভবনের নিচে একটি ঢালাই: ${n(footing.groups[0].a, 1)} × ${n(footing.groups[0].b, 1)} মিটার, ${n(footing.groups[0].h * 1000)} মিমি পুরু`,
        `Separate footings would not fit between the columns, so one slab under the whole building: ${n(footing.groups[0].a, 1)} × ${n(footing.groups[0].b, 1)} m, ${n(footing.groups[0].h * 1000)} mm thick`)] :
      footing.combined ? [tr('কম্বাইন্ড ফুটিং', 'Combined footings'), tr(`আলাদা ফুটিং কলামের মাঝে আঁটে না বা অর্ধেকের বেশি জমি ঢাকে, তাই কলামের প্রতিটি সারির নিচে একটি লম্বা ফুটিং, মোট ${footing.caps}টি: ${footing.groups.map((g) => `${n(g.a, 1)} × ${n(g.b, 2)} মি, ${n(g.h * 1000)} মিমি পুরু`).join('; ')}`,
        `Separate footings would not fit or would cover over half the ground, so one long footing under each line of columns, ${footing.caps} in all: ${footing.groups.map((g) => `${n(g.a, 1)} × ${n(g.b, 2)} m, ${n(g.h * 1000)} mm thick`).join('; ')}`)] :
      [tr('ফুটিং', 'Footings'), tr(`প্রতি কলামের নিচে একটি, মোট ${footing.caps}টি; ${footing.groups.map((g) => `${n(g.a, 2)} মি`).join(', ')} চওড়া`,
        `one under each column, ${footing.caps} in all; ${footing.groups.map((g) => `${n(g.a, 2)} m`).join(', ')} wide`)],
      report
        ? [tr('মাটির ভারবহন ক্ষমতা', 'Soil bearing capacity'), tr(`${n(inputs.soilBearing)} কিলোনিউটন/বর্গমিটার`, `${n(inputs.soilBearing)} kN/m²`)]
        : [tr('ধরে নেওয়া মাটির ভারবহন ক্ষমতা', 'Assumed soil bearing capacity'), tr(`${n(inputs.soilBearing)} কিলোনিউটন/বর্গমিটার (মাটি পরীক্ষা ছাড়া)`, `${n(inputs.soilBearing)} kN/m² (no soil test)`)],
      [footing.raft ? tr('র‍্যাফটের কংক্রিট', 'Raft concrete') : tr('ফুটিংয়ের কংক্রিট', 'Footing concrete'), tr(`${n(inputs.capConcrete, 1)} ঘনমিটার`, `${n(inputs.capConcrete, 1)} m³`)],
    ] as [string, string][] : [[tr('ফাউন্ডেশন', 'Foundation'), tr('ধরা যায়নি: ধরে নেওয়া পাইলও ভবনের নিচে ধরে না, আর মাটিতে ফুটিং বা র‍্যাফটও ধরে না। মাটির রিপোর্ট ও প্রকৌশলীর নকশা লাগবে।', 'None counted: even assumed piles do not fit under the building, and the soil will not take footings or a raft. A soil report and an engineer’s design are needed.')]] as [string, string][]),
  ];
  return (
    <Card icon={Columns3} title={tr('ভিত্তি ও কাঠামো', 'Foundation and frame')}>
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
