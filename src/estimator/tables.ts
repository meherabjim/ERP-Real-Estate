/** Names for the results, and the results as rows for copying and CSV. */
import { formatMoney } from '../lib/format';
import type { Inputs, MaterialId, Result, TaskId } from './calc';
import { SECTIONS, unitName, type InputField, type Text } from './fields';
import type { Issue } from './strict';

type Lang = 'bn' | 'en';
const t = (bn: string, en: string): Text => ({ bn, en });

export const MATERIALS: Record<MaterialId, { name: Text; unit: string }> = {
  cement: { name: t('সিমেন্ট', 'Cement'), unit: 'bags' }, sand: { name: t('বালি', 'Sand'), unit: 'm³' },
  stone: { name: t('পাথর কুচি', 'Stone chips'), unit: 'm³' }, steel: { name: t('রড', 'Steel'), unit: 'kg' },
  bricks: { name: t('ইট', 'Bricks'), unit: 'pcs' }, tiles: { name: t('টাইলস', 'Tiles'), unit: 'm²' },
};
export const ELEMENTS: Record<keyof Result['volumes']['concrete'], Text> = {
  pile: t('পাইল', 'Piles'), cap: t('পাইল ক্যাপ বা ফুটিং', 'Pile caps or footings'),
  column: t('কলাম', 'Columns'), beam: t('বিম', 'Beams'), slab: t('স্ল্যাব', 'Slabs'),
};
export const TASKS: Record<TaskId, Text> = {
  piling: t('পাইলিং', 'Piling'), concrete: t('কংক্রিট (পাইল ছাড়া)', 'Concrete (without piles)'),
  brick: t('ইটের গাঁথনি', 'Brickwork'), plaster: t('প্লাস্টার', 'Plaster'), tile: t('টাইলস', 'Tiling'),
};
export const materialIds = Object.keys(MATERIALS) as MaterialId[];
export const elementIds = Object.keys(ELEMENTS) as (keyof typeof ELEMENTS)[];

/** The app does not price everything, so it never calls this the total cost of a building. */
export const costName = (r: Result, lang: Lang) => (r.cost.pileRateMissing
  ? t('অসম্পূর্ণ, পাইলিংয়ের দর নেই: আংশিক যোগফল (মালামাল + শ্রমিক)', 'Incomplete – piling rate missing: subtotal (materials + labour)')
  : r.quantities.foundation.pile ? t('আংশিক খরচ (মালামাল + শ্রমিক + পাইলিং)', 'Partial cost (materials + labour + piling)')
  : t('আংশিক খরচ (মালামাল + শ্রমিক), পাইলিং ছাড়া', 'Partial cost (materials + labour), without piling'))[lang];
export const NOT_INCLUDED = t(
  'মাটি কাটা ও ভরাট, নিচতলার স্ল্যাব ও তার নিচের স্তর, শাটারিং (ঠিকাদারের দরে না থাকলে), মাটির নিচের কলাম, গ্রেড বিম, কলাম ও বিমের বাড়তি প্লাস্টার, সিঁড়ি, লিফট, ছাদের বাড়তি কাজ, প্লাম্বিং, বিদ্যুৎ, স্যানিটারি, দরজা-জানালা, গ্রিল, রং, সিলিং, দেয়ালের টাইলস, সেপটিক ট্যাংক, সীমানা দেয়াল, ভ্যাট, রাজউক ও নকশার ফি।',
  'Excavation and filling, the ground-floor slab and the layers under it, shuttering (unless it is in the contractor’s price), columns below ground, grade beams, extra plaster on columns and beams, stairs, lift, roof extras, plumbing, electrical work, sanitary fittings, doors and windows, grilles, paint, ceiling, wall tiles, septic tank, boundary wall, VAT, and RAJUK and design fees.',
);

/** Without a soil report there are no piles or pile caps in the cost, so they lead the list of what is not included. */
export const notIncluded = (r: Result, lang: Lang): string => (r.quantities.foundation.pile ? NOT_INCLUDED[lang]
  : lang === 'bn' ? `পাইল ও পাইল ক্যাপ (মাটির রিপোর্ট দিলে যোগ হবে), ${NOT_INCLUDED.bn}`
  : `Piles and pile caps (added once there is a soil report), excavation${NOT_INCLUDED.en.slice('Excavation'.length)}`);

/** An input value as readable text, with its unit. */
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
export function wholeCost(r: Result): Result['cost'] {
  const c = r.cost;
  const byMaterial = Object.fromEntries(materialIds.map((id) => [id, Math.round(c.byMaterial[id])])) as typeof c.byMaterial;
  const materials = materialIds.reduce((a, id) => a + byMaterial[id], 0);
  const labour = Math.round(c.labour);
  const pilingWork = Math.round(c.pilingWork);
  const total = materials + labour + pilingWork;
  const interior = Math.round(c.interior);
  return { ...c, byMaterial, materials, labour, pilingWork, total, interior, shell: total - interior, piles: Math.min(Math.round(c.piles), total) };
}

export function resultRows(name: string, r: Result, inputs: Inputs, lang: Lang, withInputs: boolean, issues: Issue[]): (string | number)[][] {
  const tr = (bn: string, en: string) => (lang === 'bn' ? bn : en);
  const round = (n: number) => Number(n.toFixed(2));
  const cost = wholeCost(r);
  const m3 = unitName('m³', lang);
  const taka = tr('খরচ (৳)', 'Cost (৳)');
  const rows: (string | number)[][] = [
    [name],
    [tr('আনুমানিক হিসাব মাত্র। নির্মাণের আগে লাইসেন্সপ্রাপ্ত কাঠামো প্রকৌশলী দিয়ে যাচাই করুন।', 'Rough estimate only. Verify with a licensed structural engineer before construction.')],
    [],
    ...(issues.length ? [
      [tr('প্রাথমিক হিসাব: আগে এগুলো ঠিক করুন', 'Preliminary: fix these first')],
      ...issues.map((x) => [x.level === 'stop' ? tr('আগে সমাধান করুন', 'Must be solved') : x.level === 'note' ? tr('প্রকৌশলীর কাছ থেকে নিন', 'Get from the engineer') : tr('যাচাই করুন', 'Check'), x.text[lang]]),
      [],
    ] : []),
    [tr('মালামাল', 'Material'), tr('পরিমাণ (অপচয়সহ)', 'Quantity (with waste)'), tr('একক', 'Unit'), tr('দর (৳)', 'Rate (৳)'), taka],
    ...materialIds.map((id) => [MATERIALS[id].name[lang], round(r.quantities.total[id]), unitName(MATERIALS[id].unit, lang), r.cost.rates[id], cost.byMaterial[id]]),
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
    [tr('ভবনের মূল কাঠামো', 'Building shell'), cost.shell],
    [tr('ভেতরের কাজ (টাইলস)', 'Interior (tiles)'), cost.interior],
    [costName(r, lang), cost.total],
    [tr('নির্মিত এলাকার প্রতি বর্গফুটে', 'For each sq ft of built-up area'), round(r.cost.perSqft)],
    [tr('কার্পেট এরিয়ার প্রতি বর্গফুটে', 'For each sq ft of carpet area'), r.cost.perCarpetSqft === null ? '—' : round(r.cost.perCarpetSqft)],
    [tr('এই খরচে যা নেই', 'Not included in this cost'), notIncluded(r, lang)],
    [],
    [tr('কাজ', 'Task'), tr('কর্মদিবস', 'Working days'), tr('জনবল', 'Crew'), tr('জন-দিন', 'Person-days')],
    ...r.labour.rows.map((x) => [TASKS[x.task][lang], x.days, x.crew, x.personDays]),
    [tr('মোট কাজের দিন', 'Total days of work'), r.labour.totalDays, '', r.labour.totalPersonDays],
    [tr('শুরু থেকে শেষ', 'From start to finish'), r.labour.elapsedDays],
  ];
  if (withInputs) {
    rows.push([], [tr('ব্যবহৃত মান', 'Values used'), '']);
    for (const s of SECTIONS) for (const f of s.fields.filter((x) => !x.hidden)) rows.push([`${s.name[lang]}: ${f.label[lang]}`, inputText(f, inputs[f.key], lang)]);
  }
  return rows;
}

export const wholeMoney = (n: number) => formatMoney(Math.round(n));
