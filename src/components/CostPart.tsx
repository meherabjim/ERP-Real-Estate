import { ClipboardList } from 'lucide-react';
/** Choosing which part of the building to price: the whole building, one floor, one flat, or floors added on a built building. */
import { useApp } from '../context/App';
import { groundHomes, groundUse, hasGroundStorey, homeCount, partEstimate, type CostPart, type Inputs } from '../estimator/calc';
import { FIELD_BY_KEY, unitName } from '../estimator/fields';
import { boughtAmount, materialIds, MATERIALS, wholeMoney } from '../estimator/tables';
import { formatNumber } from '../lib/format';
import { Card, Notice } from './ui';

export const PART_NAMES: Record<CostPart, [string, string]> = {
  building: ['পুরো ভবন', 'Whole building'],
  floor: ['এক তলা', 'One floor'],
  flat: ['একটি ফ্ল্যাট', 'One flat'],
  addFloors: ['তলা বাড়ানো', 'Add floors'],
};

/** The most floors the estimate allows. */
export const MAX_FLOORS = FIELD_BY_KEY.floors?.max ?? 20;

type Tr = (bn: string, en: string) => string;

/** The heading for the cost of a part, for the screen and the print. */
export function partTitle(part: Exclude<CostPart, 'building'>, inputs: Inputs, built: number, tr: Tr): string {
  const adding = inputs.floors - built;
  return part === 'floor' ? tr(`এক তলার খরচ (${inputs.floors} তলা ভবন)`, `Cost of one floor (${inputs.floors}-floor building)`)
    : part === 'flat' ? tr('একটি ফ্ল্যাটের খরচ', 'Cost of one flat')
    : tr(`${built} তলার ওপর নতুন ${adding} তলার খরচ`, `Cost of ${adding} new floor${adding === 1 ? '' : 's'} on ${built} built floor${built === 1 ? '' : 's'}`);
}

/** What the cost of a part includes. */
export function partNote(part: Exclude<CostPart, 'building'>, inputs: Inputs, tr: Tr): string {
  const bare = part === 'floor' ? partEstimate(inputs, 'floor').bare ?? 0 : 0;
  const note = part === 'floor' && inputs.floors === 1 ? tr(`ভবনটি ১ তলা, তাই এক তলার খরচ পুরো ভবনের সমান। পাইল বা ভিত, নিচতলার মেঝে ও সাধারণ কাজ বাদ দিয়ে শুধু তলাটি বানাতে লাগে প্রায় ${wholeMoney(bare)}।`,
    `The building has 1 floor, so one floor costs the same as the whole building. Without the piles or foundation, the ground floor and shared work, the floor itself takes about ${wholeMoney(bare)}.`)
    : part === 'floor' ? tr(`পুরো ভবনের খরচ ${inputs.floors} তলায় সমান ভাগ করা হয়েছে, পাইল ও ভিতের ভাগসহ; তাই এক তলা = সেই তলার ${inputs.units}টি ফ্ল্যাট মিলে। পাইল, ভিত, নিচতলার মেঝে ও সাধারণ কাজ ছাড়া শুধু একটি তলা বানাতে লাগে প্রায় ${wholeMoney(bare)}।`,
    `The whole building shared equally between its ${inputs.floors} floor${inputs.floors === 1 ? '' : 's'}, with its share of the piles and foundation, so one floor costs the same as its ${inputs.units} flats together. Building just one floor, without the piles, foundation, ground floor and shared work, takes about ${wholeMoney(bare)}.`)
    : part === 'flat' ? flatNote(inputs, tr)
    : tr('পাইল, পাইল ক্যাপ, গ্রেড বিম, নিচতলার মেঝে, লিফট ও ট্যাংক আগেই করা আছে, তাই এই খরচে ধরা হয়নি।', 'The piles, pile caps, grade beams, ground floor, lift and tanks are already built, so they are not in this cost.');
  return `${note} ${tr(`মালামালে ${inputs.waste}% অপচয় ধরা আছে।`, `Includes ${inputs.waste}% waste on materials.`)}`;
}

/** How the cost of one flat is worked out, with the ground floor's use. */
function flatNote(inputs: Inputs, tr: Tr): string {
  const use = hasGroundStorey(inputs) ? groundUse(inputs) : 'flats';
  const homes = homeCount(inputs);
  const g = groundHomes(inputs);
  const one = partEstimate(inputs, 'flat').total;
  const floorSqft = inputs.units * inputs.unitArea;
  const upper = inputs.floors - 1;
  if (homes === 0) {
    return tr('এই ভবনে কোনো ফ্ল্যাট নেই, শুধু পার্কিং। তাই খরচটি পুরো ভবনের।', 'This building has no flats, only parking, so the cost is for the whole building.');
  }
  if (use === 'parking') {
    return tr(`নিচতলায় পার্কিং, তাই পুরো ভবনের খরচ (পার্কিংসহ) ${homes}টি ফ্ল্যাটে ভাগ হয়েছে (প্রতি তলায় ${inputs.units}টি, ওপরের ${upper} তলা)। পাইল ও ভিতের ভাগও এর মধ্যে আছে।`,
      `The ground floor is parking, so the whole building, parking included, is shared between ${homes} flats (${inputs.units} a floor, on the ${upper} floor${upper === 1 ? '' : 's'} above). Its share of the piles and foundation is included.`);
  }
  if (use === 'house') {
    const house = (one * floorSqft) / inputs.unitArea;
    return tr(`পুরো ভবনের খরচ আয়তন অনুযায়ী ভাগ: নিচতলার বাসা পুরো তলার ভাগ নেয় (প্রায় ${wholeMoney(house)}), আর ওপরের প্রতিটি ফ্ল্যাট তার আয়তনের ভাগ। পাইল ও ভিতের ভাগও এর মধ্যে আছে।`,
      `The whole building is shared by floor area: the house on the ground floor takes a whole floor's share (about ${wholeMoney(house)}), and each flat above its own area's share. The piles and foundation are included.`);
  }
  if (g !== inputs.units) {
    const big = floorSqft / g;
    return tr(`পুরো ভবনের খরচ আয়তন অনুযায়ী ভাগ (মোট ${homes}টি ফ্ল্যাট)। এটি ওপরের তলার একটি ফ্ল্যাট। নিচতলার ${g}টি ফ্ল্যাটের প্রতিটি প্রায় ${formatNumber(Math.round(big))} বর্গফুট, খরচ প্রায় ${wholeMoney((one * big) / inputs.unitArea)}।`,
      `The whole building is shared by floor area (${homes} flats in all). This is one flat on a floor above. Each of the ${g} flats on the ground floor is about ${formatNumber(Math.round(big))} sq ft and costs about ${wholeMoney((one * big) / inputs.unitArea)}.`);
  }
  return tr(`পুরো ভবনের খরচ ${homes}টি ফ্ল্যাটে সমান ভাগ করা হয়েছে (প্রতি তলায় ${inputs.units}টি, ${inputs.floors} তলা)। পাইল ও ভিতের ভাগও এর মধ্যে আছে।`,
    `The whole building shared equally between ${homes} flats (${inputs.units} a floor, ${inputs.floors} floors). Its share of the piles and foundation is included.`);
}

/** A material quantity as it is bought: whole bags of cement and whole bricks. */
export { amountStep, boughtAmount } from '../estimator/tables';

export function PartPicker({ part, onPart }: { part: CostPart; onPart: (p: CostPart) => void }) {
  const { tr, lang } = useApp();
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium">{tr('কিসের খরচ দেখবেন?', 'Which cost do you want to see?')}</p>
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-sunken p-1 sm:grid-cols-4" role="group" aria-label={tr('কিসের খরচ', 'Which cost')}>
        {(Object.keys(PART_NAMES) as CostPart[]).map((p) => (
          <button
            key={p} type="button" aria-pressed={part === p} onClick={() => onPart(p)}
            className={`min-h-10 rounded-lg px-2 text-sm font-medium ${part === p ? 'bg-surface text-accent shadow-sm' : 'text-muted hover:text-ink'}`}
          >
            {lang === 'bn' ? PART_NAMES[p][0] : PART_NAMES[p][1]}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The cost of the chosen part, with the materials it needs. */
export function PartCost({ inputs, part, built, onBuilt, onNewFloors }: {
  inputs: Inputs; part: Exclude<CostPart, 'building'>; built: number;
  onBuilt: (n: number) => void; onNewFloors: (n: number) => void;
}) {
  const { tr, lang } = useApp();
  const p = partEstimate(inputs, part, built);
  const adding = inputs.floors - built;
  const title = partTitle(part, inputs, built, tr);
  const counts = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, k) => from + k);
  if (part === 'addFloors' && adding < 1) {
    return (
      <div data-testid="part-cost">
        <Notice tone="warn">
          {tr('নতুন তলার খরচ দেখতে ওপরে "কত তলা" ঘরে কাজ শেষে মোট তলার সংখ্যা দিন, কমপক্ষে ২।',
            'To see the cost of new floors, enter the total number of floors when the work is finished in "Number of floors" above: at least 2.')}
        </Notice>
      </div>
    );
  }
  return (
    <div className="space-y-3" data-testid="part-cost">
      {part === 'addFloors' && (
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm font-medium">
            {tr('কত তলা আগেই করা আছে', 'Floors already built')}
            <select className="input mt-1" value={built} onChange={(e) => onBuilt(Number(e.target.value))}>
              {counts(1, MAX_FLOORS - 1).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium">
            {tr('কত তলা নতুন করবেন', 'New floors to build')}
            <select className="input mt-1" value={adding} onChange={(e) => onNewFloors(Number(e.target.value))}>
              {counts(1, MAX_FLOORS - built).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        </div>
      )}
      <div className="rounded-2xl bg-accent p-5 text-on-accent" aria-live="polite">
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-3xl font-semibold">{wholeMoney(p.total)}</p>
        <p className="mt-1 text-sm">
          {p.sqft > 0 && <>{tr('প্রতি বর্গফুটে:', 'For each sq ft:')} {wholeMoney(p.total / p.sqft)} · {formatNumber(p.sqft)} {tr('বর্গফুট', 'sq ft')}</>}
          {p.days ? <> · {tr(`প্রায় ${p.days} কর্মদিবস`, `about ${p.days} working days`)}</> : null}
        </p>
      </div>
      {part === 'addFloors' && (
        <Notice tone="warn">
          {tr(`আগের ${built} তলার পাইল, কলাম ও ছাদ মোট ${inputs.floors} তলার ভার নিতে পারবে কি না, কাজ শুরুর আগে কাঠামো প্রকৌশলীকে দিয়ে যাচাই করাতে হবে। নিচের পাইল যাচাই মোট ${inputs.floors} তলা ধরে করা হয়েছে।`,
            `Before any work, a structural engineer must check that the piles, columns and roof of the ${built} built floor${built === 1 ? '' : 's'} can carry ${inputs.floors} floors in all. The pile check below is for all ${inputs.floors} floors.`)}
        </Notice>
      )}
      {p.pileRateMissing && <Notice tone="bad">{tr('পাইলিং কাজের দর নেই, তাই এই খরচ আসলের চেয়ে কম।', 'The piling rate is missing, so this cost is too low.')}</Notice>}
      <Card icon={ClipboardList} title={tr('কোনটায় কত লাগবে', 'What it needs')}>
        <table className="table">
          <thead><tr><th>{tr('মালামাল', 'Material')}</th><th className="num">{tr('পরিমাণ', 'Quantity')}</th><th className="num">{tr('খরচ', 'Cost')}</th></tr></thead>
          <tbody>
            {materialIds.filter((id) => p.quantities[id] > 0).map((id) => (
              <tr key={id}>
                <td>{MATERIALS[id].name[lang]}</td>
                <td className="num">{formatNumber(boughtAmount(id, p.quantities[id]))} {unitName(MATERIALS[id].unit, lang)}</td>
                <td className="num">{wholeMoney(p.byMaterial[id])}</td>
              </tr>
            ))}
            <tr><td colSpan={2}>{tr('শ্রমিক ও অন্যান্য', 'Labour and other')} ({inputs.labourPct}%)</td><td className="num">{wholeMoney(p.labour)}</td></tr>
            {p.pilingWork > 0 && <tr><td colSpan={2}>{tr('পাইলিং কাজের ভাগ', 'Share of the piling work')}</td><td className="num">{wholeMoney(p.pilingWork)}</td></tr>}
            {p.works > 0 && <tr><td colSpan={2}>{tr('অন্যান্য কাজ ও ফিনিশিং', 'Other work and finishes')}</td><td className="num">{wholeMoney(p.works)}</td></tr>}
          </tbody>
          <tfoot><tr><td colSpan={2}>{tr('মোট', 'Total')}</td><td className="num">{wholeMoney(p.total)}</td></tr></tfoot>
        </table>
        <p className="mt-2 text-sm text-muted">{partNote(part, inputs, tr)}</p>
      </Card>
      <h3 className="pt-2 font-semibold text-muted">{tr('পুরো ভবনের হিসাব', 'The whole building')}</h3>
    </div>
  );
}
