/** Names for the results, and the results as rows for copying and CSV. */
import { formatMoney } from '../lib/format';
import { calculateEstimate, groundUse, homeCount, MATERIAL_IDS, partEstimate, workingToCalendarDays, type Inputs, type MaterialId, type Result, type TaskId } from './calc';
import { deepPileNote, sourceOf, unhandledSource, type FoundationSource } from './design';
import { shareOut } from './boq';
import { landText } from './inputs';
import { SECTIONS, unitName, type InputField, type Text } from './fields';
import { hasFire, hasGenerator, hasLift, hasSubstation, isOn } from './works';
import { roomPlan, roomsText } from './room';
import { fieldApplies } from './inputs';

type Lang = 'bn' | 'en';
const t = (bn: string, en: string): Text => ({ bn, en });

export const MATERIALS: Record<MaterialId, { name: Text; unit: string }> = {
  cement: { name: t('সিমেন্ট', 'Cement'), unit: 'bags' },
  sand: { name: t('সিলেট বালি (মোটা)', 'Sylhet sand (coarse)'), unit: 'm³' },
  local_sand: { name: t('লোকাল বালি (মিহি)', 'Local sand (fine)'), unit: 'm³' },
  stone: { name: t('পাথর কুচি', 'Stone chips'), unit: 'm³' },
  brick_chips: { name: t('ইটের খোয়া', 'Brick chips'), unit: 'm³' },
  steel: { name: t('রড', 'Steel'), unit: 'kg' },
  bricks: { name: t('ইট', 'Bricks'), unit: 'pcs' }, tiles: { name: t('টাইলস (মেঝে ও দেয়াল)', 'Tiles (floors and walls)'), unit: 'm²' },
};
export const ELEMENTS: Record<keyof Result['volumes']['concrete'], Text> = {
  pile: t('পাইল', 'Piles'), cap: t('পাইল ক্যাপ বা ফুটিং', 'Pile caps or footings'),
  gradeBeam: t('গ্রেড বিম', 'Grade beams'), groundSlab: t('নিচতলার মেঝের স্ল্যাব', 'Ground-floor slab'),
  column: t('কলাম', 'Columns'), beam: t('বিম', 'Beams'), slab: t('ছাদ (স্ল্যাব)', 'Slabs'),
  stair: t('সিঁড়ি', 'Stairs'), liftWall: t('লিফট ও কোরের দেয়াল', 'Lift and core walls'), band: t('আরসিসি ব্যান্ড ও লিন্টেল', 'RCC band and lintels'),
};

const CFT_PER_M3 = 35.3147;
const SFT_PER_M2 = 10.7639;
/**
 * A quantity in the units the market uses in Bangladesh: cubic feet for sand, stone and brick chips, square feet for
 * tiles and tonnes for steel. Empty for cement and bricks, which are already in bags and pieces.
 */
export function localAmount(id: MaterialId, qty: number, lang: Lang): string {
  const n = (x: number, d = 0) => new Intl.NumberFormat(lang === 'bn' ? 'bn-BD' : 'en-IN', { maximumFractionDigits: d }).format(x);
  const unit = MATERIALS[id].unit;
  if (unit === 'm³') return `${n(qty * CFT_PER_M3)} ${lang === 'bn' ? 'ঘনফুট' : 'cft'}`;
  if (unit === 'm²') return `${n(qty * SFT_PER_M2)} ${lang === 'bn' ? 'বর্গফুট' : 'sft'}`;
  if (id === 'steel') return `${n(qty / 1000, 2)} ${lang === 'bn' ? 'টন' : 'tonnes'}`;
  return '';
}
/** A rate per cubic or square foot, or per tonne, from the rate per m³, m² or kg. */
export function localRate(id: MaterialId, rate: number, lang: Lang): string {
  const n = (x: number) => new Intl.NumberFormat(lang === 'bn' ? 'bn-BD' : 'en-IN', { maximumFractionDigits: 0 }).format(x);
  const unit = MATERIALS[id].unit;
  if (unit === 'm³') return `৳${n(rate / CFT_PER_M3)}/${lang === 'bn' ? 'ঘনফুট' : 'cft'}`;
  if (unit === 'm²') return `৳${n(rate / SFT_PER_M2)}/${lang === 'bn' ? 'বর্গফুট' : 'sft'}`;
  if (id === 'steel') return `৳${n(rate * 1000)}/${lang === 'bn' ? 'টন' : 'tonne'}`;
  return '';
}
export const TASKS: Record<TaskId, Text> = {
  piling: t('পাইলিং', 'Piling'), concrete: t('কংক্রিট (পাইল ছাড়া)', 'Concrete (without piles)'),
  brick: t('ইটের গাঁথনি', 'Brickwork'), plaster: t('প্লাস্টার', 'Plaster'), tile: t('টাইলস', 'Tiling'),
  earth: t('মাটি কাটা ও ভরাট', 'Excavation and backfill'), footing: t('ইটের ফুটিং', 'Brick footing'), curing: t('ছাদের কিউরিং (ঠেকা খোলার আগে)', 'Curing of the roof (before the props come off)'),
};
export const materialIds = MATERIAL_IDS;
export const elementIds = Object.keys(ELEMENTS) as (keyof typeof ELEMENTS)[];

/** What to buy: whole bags of cement, whole bricks and whole kilograms of steel, rounded up; the rest to 2 decimals. */
export const boughtAmount = (id: string, q: number) => (WHOLE.has(id) ? Math.ceil(q - 1e-9) : Number(q.toFixed(2)));
const WHOLE = new Set(['cement', 'bricks', 'steel']);
/** The step each material is shown in, so the parts can add up exactly to the total. */
export const amountStep = (id: string) => (WHOLE.has(id) ? 1 : 0.01);

/** The app does not price everything, so it never calls this the total cost of a building. */
/**
 * The scope line under the total (step 4): "structure only" when none of the extra works is on, so a low figure is
 * never read as a finished building. Otherwise null.
 */
export function scopeText(i: Inputs, lang: Lang): string | null {
  const extras = ['withPaint', 'withDoors', 'withElectrical', 'withWater', 'withWaterTank', 'withSeptic', 'withBoundary', 'withFees', 'withRoof', 'withFilling'].some((k) => isOn(i, k))
    || hasLift(i) || hasGenerator(i) || hasSubstation(i) || hasFire(i);
  if (extras) return null;
  return lang === 'bn' ? 'পরিধি: শুধু কাঠামো (ফিনিশিং, বিদ্যুৎ, পানি ও অন্য কাজ ধরা হয়নি)' : 'Scope: structure only (finishes, electrical, water and other works not included)';
}

export const costName = (r: Result, lang: Lang, source: FoundationSource = sourceOf({}, r)) => (r.cost.pileRateMissing
  ? t('অসম্পূর্ণ, পাইলিংয়ের দর নেই: আংশিক যোগফল', 'Incomplete – piling rate missing: subtotal')
  : sourceCostName(source))[lang];
/** The total's name by where the foundation comes from; every source is handled (phase 2). */
function sourceCostName(source: FoundationSource): Text {
  switch (source) {
    case 'none': return t('অসম্পূর্ণ, ফাউন্ডেশন নেই: আংশিক যোগফল', 'Incomplete – no foundation: subtotal');
    case 'assumedPiles': return t('নির্মাণ খরচ, ধরে নেওয়া পাইলে: আনুমানিক, মাটির রিপোর্ট লাগবে', 'Building cost on assumed piles: approximate, soil report needed');
    case 'footing': return t('আনুমানিক নির্মাণ খরচ, ফুটিংয়ে', 'Estimated building cost, on footings');
    case 'raft': return t('আনুমানিক নির্মাণ খরচ, র‍্যাফটে', 'Estimated building cost, on a raft');
    case 'strip': return t('আনুমানিক নির্মাণ খরচ, ভারবাহী ইটের দেয়াল', 'Estimated building cost, load-bearing brick walls');
    case 'report': case 'design': return t('আনুমানিক নির্মাণ খরচ', 'Estimated building cost');
    default: return unhandledSource(source);
  }
}
/** No foundation fits (source 'none'): the foundation leads the list of what is not included. */
export const NO_FOUNDATION = t('ফাউন্ডেশন (পাইল বা ফুটিং): ধরে নেওয়া পাইলও ভবনের নিচে ধরে না, তাই মাটির রিপোর্ট ও প্রকৌশলীর নকশা লাগবে', 'The foundation (piles or footings): even assumed piles do not fit under the building, so a soil report and an engineer’s design are needed');
/** What the cost never includes, and the usual items it includes only when they are priced (works.ts). */
const LEFT_OUT: { id?: 'substation' | 'fire' | 'fees'; text: Text; big?: boolean }[] = [
  { text: t('জমির দাম', 'Land') },
  { id: 'fees', text: t('রাজউক ও নকশার ফি', 'RAJUK and design fees') },
  { text: t('ভ্যাট ও কর', 'VAT and taxes') },
  { text: t('বিদ্যুৎ-গ্যাস-পানির সংযোগ ফি', 'utility connection fees') },
  { id: 'substation', text: t('সাবস্টেশন', 'substation') },
  { id: 'fire', text: t('ফায়ার সিস্টেম', 'fire system') },
  { text: t('কিচেন কেবিনেট ও আসবাব', 'kitchen cabinets and furniture'), big: true },
  { text: t('ডেভেলপারের লাভ', 'the developer’s profit') },
];
const joinList = (items: string[], lang: Lang) => (lang === 'bn' ? `${items.join(', ')}।`
  : `${items.length > 1 ? `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}` : items[0]}.`);
export const NOT_INCLUDED = t(joinList(LEFT_OUT.map((x) => x.text.bn), 'bn'), joinList(LEFT_OUT.map((x) => x.text.en), 'en'));

/** When no foundation fits (source 'none'), the foundation leads the list of what is not included. */
export const notIncluded = (r: Result, lang: Lang, source: FoundationSource = sourceOf({}, r)): string => {
  const has = r.cost.works.has ?? {};
  // A small simple job leaves out the big-building items it never has (phase 4).
  const simple = r.cost.works.simple === true;
  const base = joinList(LEFT_OUT.filter((x) => (!x.id || !has[x.id]) && !(simple && (x.id === 'substation' || x.id === 'fire' || x.big))).map((x) => x.text[lang]), lang);
  const extra = [
    ...(source === 'none' ? [NO_FOUNDATION] : []),
    ...r.cost.works.off,
    ...(r.cost.works.noPlot ? [t('সীমানা দেয়াল (প্লটের আয়তন দিলে যোগ হবে)', 'Boundary wall (added once the plot area is entered)')] : []),
  ].map((x) => x[lang]);
  if (!extra.length) return base;
  // In English, every item after the first starts with a small letter.
  const low = (x: string) => (lang === 'en' ? x[0].toLowerCase() + x.slice(1) : x);
  return [extra[0], ...extra.slice(1).map(low), low(base)].join(', ');
};

/** An input value as readable text, with its unit. */
/**
 * The values to list with an estimate: not the land's unit (it is shown with the land), not the values for a building
 * without a soil report when there is one, and not the ground floor's flats when they are not asked for.
 */
export function valueFields(fields: InputField[], i: Inputs, soil: boolean): InputField[] {
  return fields.filter((f) => !f.hidden && f.key !== 'landUnit' && fieldApplies(f.key, i)
    && !(soil && ['pileWithoutTest', 'pileFriction', 'soilBearing'].includes(f.key))
    && !(f.key === 'groundUnits' && (groundUse(i) !== 'flats' || !(i.floors >= 1))));
}

/** One value in words, with the land as "5 katha (3,600 sq ft)". */
export function valueText(f: InputField, i: Inputs, lang: Lang): string {
  if (f.key === 'plotKatha') return landText(i)?.[lang === 'bn' ? 0 : 1] ?? '—';
  const bn = lang === 'bn';
  // "Automatic" says what it came to.
  const decided: Record<string, (x: Inputs) => boolean> = { withLift: hasLift, withGenerator: hasGenerator, withSubstation: hasSubstation, withFire: hasFire };
  if (decided[f.key] && (i[f.key] ?? 'auto') === 'auto') {
    const on = decided[f.key](i);
    const why = f.key === 'withGenerator' && !on ? (bn ? ', লিফট নেই' : ', as there is no lift') : '';
    return `${inputText(f, 'auto', lang)} (${on ? (bn ? 'ধরা হয়েছে' : 'counted') : (bn ? `ধরা হয়নি${why}` : `not counted${why}`)})`;
  }
  return inputText(f, i[f.key], lang);
}

export function inputText(f: InputField, value: unknown, lang: Lang): string {
  if (value === null || value === undefined || value === '') return '—';
  if (f.type === 'checkbox') return value ? (lang === 'bn' ? 'হ্যাঁ' : 'Yes') : lang === 'bn' ? 'না' : 'No';
  if (f.type === 'select') return f.options?.[String(value)]?.[lang] ?? '—';
  const unit = lang === 'en' && value === 1 ? unitName(f.unit, lang).replace(/^piles/, 'pile') : unitName(f.unit, lang);
  const shown = (v: unknown) => (typeof v === 'number' ? +v.toFixed(3) : v); // 0.6000000000000001 shows as 0.6
  return `${Array.isArray(value) ? value.map(shown).join(', ') : shown(value)} ${unit}`.trim();
}

/**
 * The cost in whole taka. The lines are rounded first and the totals are added from them, so every total
 * shown is exactly the sum of the lines above it. Every screen, print and file uses this.
 */
/**
 * How many flats the building has, and what one flat of the floors above costs: the whole building, piles and
 * foundation included, shared by floor area (partEstimate). A house on the ground floor is not a flat.
 */
export function flatShare(i: Inputs): { flats: number; house: boolean; area: number; perFlat: number; noFoundation: boolean } | null {
  // Rooms and shops have no price a room (combined round, phase 3 item 11): the total is theirs.
  if (i.buildingType === 'room') return null;
  const house = groundUse(i) === 'house' && i.floors >= 1;
  const flats = homeCount(i) - (house ? 1 : 0);
  if (!(flats > 0) || !(i.unitArea > 0)) return null;
  return { flats, house, area: i.unitArea, perFlat: Math.round(partEstimate(i, 'flat').total), noFoundation: sourceOf(i, calculateEstimate(i)) === 'none' };
}

/** The flats in words, for the page and the print. */
export function flatShareText(i: Inputs): [string, string] | null {
  // Rooms and shops: how many, and each one's inside area; no price a room (combined round).
  const rooms = roomsText(i);
  const plan = roomPlan(i);
  if (rooms && plan) {
    const sq = Math.round(plan.innerSqft).toLocaleString('en-IN');
    return plan.count === 1
      ? [`মোট ${rooms.bn}, ভেতরে ${sq} বর্গফুট।`, `${rooms.en}, ${sq} sq ft inside.`]
      : [`মোট ${rooms.bn}, প্রতিটির ভেতরে ${sq} বর্গফুট।`, `${rooms.en}, each ${sq} sq ft inside.`];
  }
  const f = flatShare(i);
  if (!f) return null;
  const sq = Math.round(f.area).toLocaleString('en-IN');
  return [
    `মোট ${f.flats}টি ফ্ল্যাট${f.house ? ' ও নিচতলায় একটি বাসা' : ''}। প্রতিটি ${sq} বর্গফুটের ফ্ল্যাটে প্রায় ${wholeMoney(f.perFlat)} ${f.noFoundation ? '(ফাউন্ডেশন ছাড়া: কোনো ফাউন্ডেশন ধরা যায়নি, তাই এই ভাগে তা নেই)' : '(পাইল ও ভিতসহ পুরো ভবনের খরচ আয়তন অনুযায়ী ভাগ করে)'}।`,
    `${f.flats} ${f.flats === 1 ? 'flat' : 'flats'} in all${f.house ? ', and a house on the ground floor' : ''}. Each flat of ${sq} sq ft costs about ${wholeMoney(f.perFlat)} ${f.noFoundation ? '(without the foundation: none could be counted, so this share leaves it out)' : '(the whole building, piles and foundation included, shared by floor area)'}.`,
  ];
}

/**
 * The cost in whole taka, as shown and printed: every part a whole number and the parts adding up to the total. The
 * total is the exact total rounded, and the parts are shared out to it (boq.ts shareOut, each part rounded down or up,
 * the largest fractions up), so the payment rows and the total printed agree to the taka (2026-12-20: rounding each
 * part on its own could leave the total 2 taka from the exact one).
 */
/**
 * What the interior cost holds, by name: only the work that is counted (2026-12-21). With finishes off there are no
 * tiles, paint or doors, so they are not named; with nothing counted it says so.
 */
export function interiorText(r: Result, lang: Lang): string {
  const tr = (bn: string, en: string) => (lang === 'bn' ? bn : en);
  const counted = new Set(r.cost.works.rows.filter((w) => w.interior && w.cost > 0).map((w) => w.id));
  const tiled = r.volumes.tileArea + r.volumes.wallTileArea > 0;
  const parts = [
    ...(tiled ? [tr('টাইলস', 'tiles')] : r.volumes.cementFloorArea > 0 ? [tr('সিমেন্টের মেঝে', 'plain cement floors')] : []),
    ...(counted.has('paint') ? [tr('রং', 'paint')] : []),
    ...(counted.has('doors') ? [tr('দরজা-জানালা', 'doors and windows')] : []),
    ...(counted.has('plumbing') ? [tr('স্যানিটারি', 'sanitary')] : []),
    ...(counted.has('electrical') ? [tr('বিদ্যুৎ', 'electrical')] : []),
  ];
  return parts.length ? parts.join(', ') : tr('কিছুই ধরা হয়নি', 'nothing counted');
}

export function wholeCost(r: Result): Result['cost'] {
  const c = r.cost;
  const exact = [...materialIds.map((id) => c.byMaterial[id]), c.labour, c.pilingWork, ...c.works.rows.map((w) => w.cost)];
  const sum = exact.reduce((a, x) => a + Math.max(0, x), 0);
  const whole = exact.every((x) => x >= 0) && Math.abs(sum - c.total) < 0.01 ? shareOut(exact, Math.round(c.total), 1) : exact.map((x) => Math.round(x));
  const byMaterial = Object.fromEntries(materialIds.map((id, k) => [id, whole[k]])) as typeof c.byMaterial;
  const materials = materialIds.reduce((a, id) => a + byMaterial[id], 0);
  const labour = whole[materialIds.length];
  const pilingWork = whole[materialIds.length + 1];
  const rows = c.works.rows.map((w, k) => ({ ...w, cost: whole[materialIds.length + 2 + k] }));
  const works = { ...c.works, rows, total: rows.reduce((a, w) => a + w.cost, 0) };
  const total = materials + labour + pilingWork + works.total;
  const interior = Math.min(Math.round(c.interior), total);
  return { ...c, byMaterial, materials, labour, pilingWork, works, total, interior, shell: total - interior, piles: Math.min(Math.round(c.piles), total) };
}

export function resultRows(name: string, r: Result, inputs: Inputs, lang: Lang, withInputs: boolean, soil = false): (string | number)[][] {
  const tr = (bn: string, en: string) => (lang === 'bn' ? bn : en);
  const round = (n: number) => Number(n.toFixed(2));
  const cost = wholeCost(r);
  const m3 = unitName('m³', lang);
  const taka = tr('খরচ (৳)', 'Cost (৳)');
  const rows: (string | number)[][] = [
    [name],
    [tr('আনুমানিক হিসাব মাত্র। নির্মাণের আগে লাইসেন্সপ্রাপ্ত কাঠামো প্রকৌশলী দিয়ে যাচাই করুন।', 'Rough estimate only. Verify with a licensed structural engineer before construction.')],
    // Piles below the sample readings: never extended without saying so, in the files too (phase 2).
    ...(deepPileNote(inputs) ? [[deepPileNote(inputs)![lang]]] : []),
    [],
    [tr('মালামাল', 'Material'), tr('পরিমাণ (অপচয়সহ)', 'Quantity (with waste)'), tr('একক', 'Unit'), tr('দর (৳)', 'Rate (৳)'), taka, tr('বাজারের এককে', 'In market units')],
    ...materialIds.map((id) => [MATERIALS[id].name[lang], boughtAmount(id, r.quantities.total[id]), unitName(MATERIALS[id].unit, lang), r.cost.rates[id], cost.byMaterial[id], localAmount(id, r.quantities.total[id], lang)]),
    [],
    [tr('অন্যান্য কাজ ও ফিনিশিং', 'Other work and finishes'), tr('পরিমাণ', 'Quantity'), tr('একক', 'Unit'), tr('দর (৳)', 'Rate (৳)'), taka],
    ...cost.works.rows.map((w) => [w.name[lang], round(w.quantity), unitName(w.unit, lang), w.rate, w.cost]),
    [],
    [tr('আয়তন', 'Volume'), tr('পরিমাণ (অপচয় ছাড়া)', 'Amount (before waste)'), tr('একক', 'Unit')],
    ...elementIds.map((id) => [ELEMENTS[id][lang], round(r.volumes.concrete[id]), m3]),
    [tr('মোট কংক্রিট', 'Total concrete'), round(r.volumes.concreteTotal), m3],
    [tr('দেয়াল', 'Walls'), round(r.volumes.wall), m3],
    [tr('গাঁথনির মসলা (ভেজা)', 'Mortar (wet)'), round(r.volumes.mortar), m3],
    [tr('প্লাস্টার', 'Plaster'), round(r.volumes.plasterArea), unitName('m²', lang)],
    [],
    [tr('খরচের খাত', 'Cost item'), taka],
    [tr('মোট মালামাল', 'Total materials'), cost.materials],
    [`${tr('শ্রমিক ও অন্যান্য', 'Labour and other')} (${inputs.labourPct}%)`, cost.labour],
    [tr('পাইলিং কাজ', 'Piling work'), r.cost.pileRateMissing ? tr('দর দেওয়া হয়নি', 'rate not entered') : cost.pilingWork],
    [tr('অন্যান্য কাজ ও ফিনিশিং', 'Other work and finishes'), cost.works.total],
    [tr('ভবনের মূল কাঠামো', 'Building shell'), cost.shell],
    [`${tr('ভেতরের কাজ', 'Interior')} (${interiorText(r, lang)})`, cost.interior],
    [costName(r, lang, sourceOf(inputs, r)), cost.total],
    [tr('নির্মিত এলাকার প্রতি বর্গফুটে', 'For each sq ft of built-up area'), round(r.cost.perSqft)],
    [tr('কার্পেট এরিয়ার প্রতি বর্গফুটে', 'For each sq ft of carpet area'), r.cost.perCarpetSqft === null ? '—' : round(r.cost.perCarpetSqft)],
    [tr('এই খরচে যা নেই', 'Not included in this cost'), notIncluded(r, lang, sourceOf(inputs, r))],
    [],
    [tr('কাজ', 'Task'), tr('কর্মদিবস', 'Working days'), tr('জনবল', 'Crew'), tr('জন-দিন', 'Person-days')],
    ...r.labour.rows.map((x) => [TASKS[x.task][lang], x.days, x.crew, x.personDays]),
    [tr('মোট কাজের দিন', 'Total days of work'), r.labour.totalDays, '', r.labour.totalPersonDays],
    [tr('শুরু থেকে শেষ', 'From start to finish'), r.labour.elapsedDays],
  ];
  if (withInputs) {
    rows.push([], [tr('ব্যবহৃত মান', 'Values used'), '']);
    for (const s of SECTIONS) for (const f of valueFields(s.fields, inputs, soil)) rows.push([`${s.name[lang]}: ${f.label[lang]}`, valueText(f, inputs, lang)]);
  }
  return rows;
}

export const wholeMoney = (n: number) => formatMoney(Math.round(n));

/** The site works outside the building itself: the boundary wall and the septic tank (works.ts). */
export const SITE_WORKS = ['boundary', 'septic'];
/**
 * The cost for each sq ft of built-up area of the building alone, without the site works (the owner's order of
 * 2026-12-20: shown next to the full per sq ft on the page and in the print). Null when there is no built-up area.
 */
export function buildingOnlyPerSqft(r: Result): number | null {
  const sqft = r.volumes.area.sqft;
  if (!(sqft > 0)) return null;
  const site = r.cost.works.rows.filter((w) => SITE_WORKS.includes(w.id)).reduce((a, w) => a + w.cost, 0);
  // With no boundary wall or septic tank counted it equals the whole cost per sq ft: not shown twice (combined round, 2026-12-21).
  if (!(site > 0)) return null;
  return (r.cost.total - site) / sqft;
}

const TEAM_TASKS: Record<TaskId, [string, string]> = {
  piling: ['পাইলিং', 'piling'], concrete: ['কংক্রিট', 'concrete'], brick: ['ইটের গাঁথনি', 'brickwork'], plaster: ['প্লাস্টার', 'plaster'], tile: ['টাইলস', 'tiles'],
  earth: ['মাটি কাটা', 'excavation'], footing: ['ফুটিং', 'footing'], curing: ['কিউরিং', 'curing'],
};

/** Why the plan did not take the cheapest pile size: its piles do not fit under the building (design.ts PilePlan). */
export function pileSizeWhy(
  c: { pileDia: number; pileLength: number; piles: number; room: number },
  chosen: Inputs,
): [string, string] {
  const mm = (m: number) => Math.round(m * 1000);
  const len = (m: number) => Number(m.toFixed(1));
  return [
    `${mm(c.pileDia)} মিমি × ${len(c.pileLength)} মিটার পাইলে খরচ সবচেয়ে কম হতো, কিন্তু তাতে ${c.piles}টি পাইল লাগে, আর ৩ পাইল-চওড়া দূরে দূরে ভবনের নিচে বড়জোর ${c.room}টি ধরে। তাই ${mm(Number(chosen.pileDia))} মিমি × ${len(Number(chosen.pileLength))} মিটার পাইল ধরা হয়েছে, যা জায়গায় ধরে। পাইল লোড টেস্ট করলে বড় পাইল কম সংখ্যায় লাগবে; প্রকৌশলীর সাথে মিলিয়ে নিন।`,
    `${mm(c.pileDia)} mm × ${len(c.pileLength)} m piles would cost the least, but they need ${c.piles} piles, and at 3 pile widths apart at most ${c.room} fit under the building. So ${mm(Number(chosen.pileDia))} mm × ${len(Number(chosen.pileLength))} m piles are used, which fit. With a pile load test fewer of the larger piles would do; check with the engineer.`,
  ];
}

/** How the working days were put together, with the time from start to finish. */
export function scheduleText(i: Inputs, r: Result): [string, string] {
  const o = i.overlapPct ?? 0;
  const days = r.labour.elapsedDays;
  const calendar = workingToCalendarDays(days);
  const months = Math.round(calendar / 30);
  const two = r.labour.rows.filter((x) => x.gangs > 1 && x.days > 0).map((x) => TEAM_TASKS[x.task]);
  const how: [string, string] = r.volumes.strip
    ? ['ছোট ভারবাহী কাজ: মাটি কাটা, ইটের ফুটিং, দেয়াল, ব্যান্ড ও ছাদ ঢালাই, কিউরিং, প্লাস্টার ও মেঝে একটির পর একটি।', 'A small load-bearing job: excavation, the brick footing, the walls, the band and roof cast, curing, plaster and floors, one after another.']
    : !o
    ? ['একটির পর একটি কাজ ধরা হয়েছে।', 'Tasks are done one after another.']
    : i.floors >= 2
      ? [`কাজ তলা ধরে ধরে চলে: ওপরের তলার ছাদ ঢালাই হলে নিচের তলায় ইটের গাঁথনি শুরু হয়, তার পেছনে প্লাস্টার, তারপর টাইলস। এক তলায় পরপর দুই কাজ ${o}% পর্যন্ত একসাথে চলবে ধরা হয়েছে।`,
        `Work goes floor by floor: brickwork on a floor starts once the slab above it is cast, plaster follows it and tiles follow the plaster. Each task can overlap the next by up to ${o}% on a floor.`]
      : [`পরপর দুই কাজ ${o}% পর্যন্ত একসাথে চলবে ধরা হয়েছে।`, `Each task can overlap the next by up to ${o}%.`];
  const teams: [string, string] = two.length
    ? [` বড় ভবন বলে ${two.map((t) => t[0]).join(', ')} কাজে দুটি দল একসাথে কাজ করবে ধরা হয়েছে।`, ` As the building is large, two teams work side by side on ${two.map((t) => t[1]).join(', ')}.`]
    : ['', ''];
  return [
    `${how[0]}${teams[0]} শুরু থেকে শেষ ${days} কর্মদিবস, সাপ্তাহিক ছুটিসহ প্রায় ${calendar} দিন${months >= 2 ? ` (প্রায় ${months} মাস)` : ''}।${r.volumes.strip ? ' ছাদের কিউরিং ধরা আছে;' : ' কিউরিং,'} বৃষ্টি, ছুটি বা মাল আসতে দেরির সময় ধরা হয়নি।`,
    `${how[1]}${teams[1]} From start to finish it takes ${days} working days, about ${calendar} days with weekly days off${months >= 2 ? ` (about ${months} months)` : ''}.${r.volumes.strip ? ' The roof\'s curing is included; rain' : ' Curing, rain'}, holidays and late deliveries are not included.`,
  ];
}
