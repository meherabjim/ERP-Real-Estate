import { ClipboardList } from 'lucide-react';
/**
 * Choosing which cost to see, asked as plain questions (section 16.2 of the estimate plan): the whole building, only
 * one floor and one flat built now, one flat of the building, one floor, or floors added on a built building.
 */
import { useApp } from '../context/App';
import { calculateEstimate, groundHomes, groundUse, hasGroundStorey, homeCount, partEstimate, type CostPart, type Inputs, type PartOptions, type PartResult } from '../estimator/calc';
import { sourceOf } from '../estimator/design';
import { FIELD_BY_KEY, unitName } from '../estimator/fields';
import { boughtAmount, materialIds, MATERIALS, wholeMoney } from '../estimator/tables';
import { formatNumber } from '../lib/format';
import { Card, Notice } from './ui';

/** Short names, for headings and the print. */
export const PART_NAMES: Record<CostPart, [string, string]> = {
  building: ['পুরো ভবন', 'Whole building'],
  start: ['এখন ১ তলা', 'One floor for now'],
  flat: ['একটি ফ্ল্যাট', 'One flat'],
  floor: ['এক তলা', 'One floor'],
  addFloors: ['তলা বাড়ানো', 'Add floors'],
};

/** The questions on the picker. */
export const PART_QUESTIONS: Record<CostPart, [string, string]> = {
  building: ['পুরো ভবন বানাতে কত লাগবে?', 'What does the whole building cost?'],
  start: ['এখন শুধু ১ তলা (১টি ফ্ল্যাট) বানাব', 'I will build only 1 floor (1 flat) now'],
  flat: ['এই ভবনে একটি ফ্ল্যাটের খরচ কত?', 'What does one flat in this building cost?'],
  floor: ['এক তলার খরচ কত?', 'What does one floor cost?'],
  addFloors: ['ভবন আছে, ওপরে তলা (বা ফ্ল্যাট) বাড়াব', 'I have a building; add a floor (or a flat) on top'],
};

/** The most floors the estimate allows. */
export const MAX_FLOORS = FIELD_BY_KEY.floors?.max ?? 20;

type Tr = (bn: string, en: string) => string;
type Part = Exclude<CostPart, 'building' | 'start'>;

/** The heading for the cost of a part, for the screen and the print. */
export function partTitle(part: Part, inputs: Inputs, built: number, tr: Tr): string {
  const adding = inputs.floors - built;
  return part === 'floor' ? tr(`এক তলার খরচ (${inputs.floors} তলা ভবন)`, `Cost of one floor (${inputs.floors}-floor building)`)
    : part === 'flat' ? tr('একটি ফ্ল্যাটের খরচ', 'Cost of one flat')
    : tr(`${built} তলার ওপর নতুন ${adding} তলার খরচ`, `Cost of ${adding} new floor${adding === 1 ? '' : 's'} on ${built} built floor${built === 1 ? '' : 's'}`);
}

/** True when no foundation could be counted (chooseFoundation's 'none'), so the shares leave it out. */
const noFoundation = (inputs: Inputs) => sourceOf(inputs, calculateEstimate(inputs)) === 'none';

/** The red warning for floors added beyond what the foundation is known to carry. */
export function engineerText(p: PartResult, inputs: Inputs, tr: Tr): string {
  const d = p.add?.designedFloors ?? null;
  return d === null
    ? tr(`আগের ফাউন্ডেশন কত তলার জন্য নকশা করা, তা জানা নেই। তাই মোট ${inputs.floors} তলার ভার এটি নিতে পারবে কি না বলা যায় না। কাজ শুরুর আগে কাঠামো প্রকৌশলীকে দিয়ে যাচাই করাতে হবে।`,
      `It is not known how many floors the existing foundation was designed for, so it may not carry ${inputs.floors} floors in all. A structural engineer must check before work.`)
    : tr(`আগের ফাউন্ডেশন ${d} তলার জন্য নকশা করা, কিন্তু কাজ শেষে ${inputs.floors} তলা হবে। এটি এই ভার নিতে না-ও পারে। কাজ শুরুর আগে কাঠামো প্রকৌশলীকে দিয়ে যাচাই করাতে হবে।`,
      `The existing foundation was designed for ${d} floor${d === 1 ? '' : 's'}, but there will be ${inputs.floors} when the work is finished. It may not carry this. A structural engineer must check before work.`);
}

/** What the cost of a part includes. */
export function partNote(part: Part, inputs: Inputs, tr: Tr): string {
  const none = noFoundation(inputs);
  const bare = part === 'floor' ? partEstimate(inputs, 'floor').bare ?? 0 : 0;
  const ff = Number(inputs.foundationFloors) > inputs.floors ? Math.round(Number(inputs.foundationFloors)) : inputs.floors;
  const without = none ? ` ${tr('কোনো ফাউন্ডেশন ধরা যায়নি, তাই এই ভাগে ফাউন্ডেশন নেই; আসল খরচ বেশি হবে।', 'No foundation could be counted, so this share leaves it out; the real cost will be higher.')}` : '';
  const note = part === 'floor' && inputs.floors === 1 && ff === 1 ? tr(`ভবনটি ১ তলা, তাই এক তলার খরচ পুরো ভবনের সমান। ফাউন্ডেশন, নিচতলার মেঝে ও সাধারণ কাজ বাদ দিয়ে শুধু তলাটি বানাতে লাগে প্রায় ${wholeMoney(bare)}।`,
    `The building has 1 floor, so one floor costs the same as the whole building. Without the foundation, the ground floor and shared work, the floor itself takes about ${wholeMoney(bare)}.`)
    : part === 'floor' ? tr(`ভবনের খরচ (ফাউন্ডেশন ছাড়া) ${inputs.floors} তলায় সমান ভাগ, আর ফাউন্ডেশনের খরচ ${ff} তলায় ভাগ${ff > inputs.floors ? ' (ফাউন্ডেশন পরে বাড়ানো তলার ভারও নেবে)' : ''}। তাই এক তলা = সেই তলার ${inputs.units}টি ফ্ল্যাট মিলে। ফাউন্ডেশন, নিচতলার মেঝে ও সাধারণ কাজ ছাড়া শুধু একটি তলা বানাতে লাগে প্রায় ${wholeMoney(bare)}।`,
      `The building without its foundation is shared equally between its ${inputs.floors} floor${inputs.floors === 1 ? '' : 's'}, and the foundation between the ${ff} floor${ff === 1 ? '' : 's'} it is designed for${ff > inputs.floors ? ' (it also carries the floors added later)' : ''}. So one floor costs the same as its ${inputs.units} flats together. Building just one floor, without the foundation, the ground floor and shared work, takes about ${wholeMoney(bare)}.`)
    : part === 'flat' ? flatNote(inputs, tr)
    : tr('পাইল, পাইল ক্যাপ, গ্রেড বিম, নিচতলার মেঝে, লিফট ও মাটির নিচের ট্যাংক আগেই করা আছে, তাই এই খরচে ধরা হয়নি। নতুন সিঁড়ি, নতুন ছাদের পানিরোধী কাজ আর ছাদের ট্যাংক নতুন ছাদে আবার বানানো ধরা আছে।',
      'The piles, pile caps, grade beams, ground floor, lift and underground tank are already built, so they are not in this cost. The new stair flights, the new roof’s waterproofing and the roof tank built again on the new roof are included.');
  return `${note}${part === 'addFloors' ? '' : without} ${tr(`মালামালে ${inputs.waste}% অপচয় ধরা আছে।`, `Includes ${inputs.waste}% waste on materials.`)}`;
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
    return tr(`নিচতলায় পার্কিং, তাই পুরো ভবনের খরচ (পার্কিংসহ) ${homes}টি ফ্ল্যাটে ভাগ হয়েছে (প্রতি তলায় ${inputs.units}টি, ওপরের ${upper} তলা)।`,
      `The ground floor is parking, so the whole building, parking included, is shared between ${homes} flats (${inputs.units} a floor, on the ${upper} floor${upper === 1 ? '' : 's'} above).`);
  }
  if (use === 'house') {
    const house = (one * floorSqft) / inputs.unitArea;
    return tr(`পুরো ভবনের খরচ আয়তন অনুযায়ী ভাগ: নিচতলার বাসা পুরো তলার ভাগ নেয় (প্রায় ${wholeMoney(house)}), আর ওপরের প্রতিটি ফ্ল্যাট তার আয়তনের ভাগ।`,
      `The whole building is shared by floor area: the house on the ground floor takes a whole floor's share (about ${wholeMoney(house)}), and each flat above its own area's share.`);
  }
  if (g !== inputs.units) {
    const big = floorSqft / g;
    return tr(`পুরো ভবনের খরচ আয়তন অনুযায়ী ভাগ (মোট ${homes}টি ফ্ল্যাট)। এটি ওপরের তলার একটি ফ্ল্যাট। নিচতলার ${g}টি ফ্ল্যাটের প্রতিটি প্রায় ${formatNumber(Math.round(big))} বর্গফুট, খরচ প্রায় ${wholeMoney((one * big) / inputs.unitArea)}।`,
      `The whole building is shared by floor area (${homes} flats in all). This is one flat on a floor above. Each of the ${g} flats on the ground floor is about ${formatNumber(Math.round(big))} sq ft and costs about ${wholeMoney((one * big) / inputs.unitArea)}.`);
  }
  return tr(`পুরো ভবনের খরচ ${homes}টি ফ্ল্যাটে সমান ভাগ করা হয়েছে (প্রতি তলায় ${inputs.units}টি, ${inputs.floors} তলা)।`,
    `The whole building shared equally between ${homes} flats (${inputs.units} a floor, ${inputs.floors} floors).`);
}

/** The lines that make up a part's cost besides its materials: the flat's three shares, or what adding floors adds. */
export function partLines(p: PartResult, tr: Tr): [string, number][] {
  if (p.flat) {
    return [
      [tr('নিজের তলার কাজ (ফ্ল্যাটের অংশ)', 'Its own floor work'), p.flat.ownWork],
      [tr('ফাউন্ডেশনের ভাগ', 'Share of the foundation'), p.flat.foundationShare],
      [tr('সাধারণ অংশের ভাগ (সিঁড়ি, লিফট, ছাদ, নিচতলা)', 'Share of the common parts (stairs, lift, roof, ground floor)'), p.flat.commonShare],
    ];
  }
  if (p.add) {
    return [
      [tr('এর মধ্যে নতুন সিঁড়ি', 'Of which the new stair flights'), p.add.stair],
      [tr('নতুন ছাদের পানিরোধী কাজ', 'The new roof’s waterproofing'), p.add.roof],
      [tr('ছাদের পানির ট্যাংক নতুন ছাদে সরানো', 'Moving the roof water tank to the new roof'), p.add.tank],
    ].filter(([, v]) => (v as number) > 0) as [string, number][];
  }
  return [];
}

/** A material quantity as it is bought: whole bags of cement and whole bricks. */
export { amountStep, boughtAmount } from '../estimator/tables';

export function PartPicker({ part, onPart }: { part: CostPart; onPart: (p: CostPart) => void }) {
  const { tr, lang } = useApp();
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium">{tr('কোন খরচ জানতে চান?', 'Which cost do you want to know?')}</p>
      <div className="grid gap-1 rounded-xl bg-sunken p-1 sm:grid-cols-2" role="group" aria-label={tr('কোন খরচ', 'Which cost')}>
        {(Object.keys(PART_QUESTIONS) as CostPart[]).map((p) => (
          <button
            key={p} type="button" aria-pressed={part === p} onClick={() => onPart(p)}
            className={`min-h-10 rounded-lg px-3 py-1.5 text-start text-sm font-medium ${part === p ? 'bg-surface text-accent shadow-sm' : 'text-muted hover:text-ink'}`}
          >
            {lang === 'bn' ? PART_QUESTIONS[p][0] : PART_QUESTIONS[p][1]}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Only one floor and one flat built now: the whole building's cost is below; asks how tall it will grow. */
function StartNow({ inputs, onFoundationFloors }: { inputs: Inputs; onFoundationFloors: (n: number | null) => void }) {
  const { tr } = useApp();
  const ff = Number(inputs.foundationFloors) > 1 ? Math.round(Number(inputs.foundationFloors)) : null;
  return (
    <div className="space-y-3" data-testid="part-cost">
      <label className="block text-sm font-medium">
        {tr('পরে তলা বাড়াবেন? মোট কত তলা হবে?', 'Will you add floors later? How many in all?')}
        <select className="input mt-1" value={ff ?? ''} onChange={(e) => onFoundationFloors(e.target.value === '' ? null : Number(e.target.value))}>
          <option value="">{tr('না, ১ তলাই থাকবে', 'No, it stays 1 floor')}</option>
          {Array.from({ length: MAX_FLOORS - 1 }, (_, k) => k + 2).map((n) => <option key={n} value={n}>{tr(`মোট ${n} তলা`, `${n} floors in all`)}</option>)}
        </select>
      </label>
      <Notice>
        {ff
          ? tr(`নিচের খরচ একটি ছোট ভবনের পুরো খরচ: ১ তলা, ১টি ফ্ল্যাট, নিজের নিচতলা ও ছাদসহ। ফাউন্ডেশন ${ff} তলার ভারের জন্য ধরা, যাতে পরে তলা বাড়ানো যায়।`,
            `The cost below is the full cost of a small building: 1 floor, 1 flat, with its own ground floor and roof. The foundation is made for ${ff} floors, so floors can be added later.`)
          : tr('নিচের খরচ একটি ছোট ভবনের পুরো খরচ: ১ তলা, ১টি ফ্ল্যাট, নিজের ফাউন্ডেশন, নিচতলা ও ছাদসহ।', 'The cost below is the full cost of a small building: 1 floor, 1 flat, with its own foundation, ground floor and roof.')}
      </Notice>
    </div>
  );
}

/** The cost of the chosen part, with the materials it needs. */
export function PartCost({ inputs, part, built, options, onBuilt, onNewFloors, onOptions, onFoundationFloors }: {
  inputs: Inputs; part: Exclude<CostPart, 'building'>; built: number; options: PartOptions;
  onBuilt: (n: number) => void; onNewFloors: (n: number) => void; onOptions: (o: PartOptions) => void; onFoundationFloors: (n: number | null) => void;
}) {
  const { tr, lang } = useApp();
  if (part === 'start') return <StartNow inputs={inputs} onFoundationFloors={onFoundationFloors} />;
  const p = partEstimate(inputs, part, built, options);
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
  const none = part !== 'addFloors' && noFoundation(inputs);
  const lines = partLines(p, tr);
  return (
    <div className="space-y-3" data-testid="part-cost">
      {part === 'addFloors' && (
        <div className="grid gap-3 sm:grid-cols-2">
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
          <label className="text-sm font-medium">
            {tr('আগের ফাউন্ডেশন কত তলার জন্য নকশা করা', 'Floors the existing foundation was designed for')}
            <select className="input mt-1" value={options.designedFloors ?? ''} onChange={(e) => onOptions({ ...options, designedFloors: e.target.value === '' ? null : Number(e.target.value) })}>
              <option value="">{tr('জানা নেই', 'Not known')}</option>
              {counts(1, MAX_FLOORS).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium">
            {tr('সবচেয়ে ওপরের নতুন তলায় কয়টি ফ্ল্যাট', 'Flats on the top new floor')}
            <select className="input mt-1" value={p.add?.lastUnits ?? inputs.units} onChange={(e) => onOptions({ ...options, lastUnits: Number(e.target.value) })}>
              {counts(1, inputs.units).map((n) => <option key={n} value={n}>{n === inputs.units ? tr(`${n}টি (পুরো তলা)`, `${n} (a full floor)`) : n}</option>)}
            </select>
          </label>
        </div>
      )}
      {part === 'floor' ? (
        <div className="grid gap-3 sm:grid-cols-2" aria-live="polite">
          <div className="rounded-2xl bg-accent p-5 text-on-accent">
            <p className="text-sm font-semibold">{tr('পুরো ভবনের ভাগ (ফাউন্ডেশনের ভাগসহ)', 'Share of the whole building (with the foundation)')}</p>
            <p className="text-3xl font-semibold">{wholeMoney(p.total)}</p>
            <p className="mt-1 text-sm">{tr('প্রতি বর্গফুটে:', 'For each sq ft:')} {wholeMoney(p.total / p.sqft)} · {formatNumber(p.sqft)} {tr('বর্গফুট', 'sq ft')}</p>
          </div>
          <div className="rounded-2xl bg-sunken p-5">
            <p className="text-sm font-semibold">{tr('শুধু তলাটি (ফাউন্ডেশন ও নিচতলা ছাড়া)', 'Only the floor (no foundation or ground floor)')}</p>
            <p className="text-3xl font-semibold">{wholeMoney(p.bare ?? 0)}</p>
            <p className="mt-1 text-sm text-muted">{tr('প্রতি বর্গফুটে:', 'For each sq ft:')} {wholeMoney((p.bare ?? 0) / p.sqft)}</p>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl bg-accent p-5 text-on-accent" aria-live="polite">
          <p className="text-sm font-semibold">{title}{p.add?.needsEngineer ? ` · ${tr('প্রকৌশলীর যাচাই লাগবে', 'needs engineer check')}` : ''}</p>
          <p className="text-3xl font-semibold">{wholeMoney(p.total)}</p>
          <p className="mt-1 text-sm">
            {p.sqft > 0 && <>{tr('প্রতি বর্গফুটে:', 'For each sq ft:')} {wholeMoney(p.total / p.sqft)} · {formatNumber(p.sqft)} {tr('বর্গফুট', 'sq ft')}</>}
            {p.days ? <> · {tr(`প্রায় ${p.days} কর্মদিবস`, `about ${p.days} working days`)}</> : null}
          </p>
        </div>
      )}
      {none && <Notice tone="bad">{tr('কোনো ফাউন্ডেশন ধরা যায়নি, তাই এই ভাগে ফাউন্ডেশন নেই। আসল খরচ বেশি হবে।', 'No foundation could be counted, so this share leaves it out. The real cost will be higher.')}</Notice>}
      {p.add && (p.add.needsEngineer
        ? <Notice tone="bad">{engineerText(p, inputs, tr)}</Notice>
        : <Notice tone="good">{tr(`আগের ফাউন্ডেশন ${p.add.designedFloors} তলার জন্য নকশা করা, কাজ শেষে ${inputs.floors} তলা: সীমার মধ্যে। তবু কাজের আগে নকশাটি প্রকৌশলীকে দেখিয়ে নিন।`,
          `The existing foundation was designed for ${p.add.designedFloors} floors, and there will be ${inputs.floors}: within the design. Still show the design to the engineer before work.`)}</Notice>)}
      {p.pileRateMissing && <Notice tone="bad">{tr('পাইলিং কাজের দর নেই, তাই এই খরচ আসলের চেয়ে কম।', 'The piling rate is missing, so this cost is too low.')}</Notice>}
      {lines.length > 0 && (
        <Card icon={ClipboardList} title={p.flat ? tr('ফ্ল্যাটের খরচ তিন ভাগে', 'The flat’s cost in three parts') : tr('বাড়তি যা ধরা আছে', 'What else is included')}>
          <table className="table">
            <tbody>{lines.map(([name, value]) => <tr key={name}><td>{name}</td><td className="num">{wholeMoney(value)}</td></tr>)}</tbody>
            {p.flat && <tfoot><tr><td>{tr('মোট', 'Total')}</td><td className="num">{wholeMoney(p.total)}</td></tr></tfoot>}
          </table>
        </Card>
      )}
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
