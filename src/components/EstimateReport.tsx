/** The printed estimate (and its PDF). It has its own layout, so buttons, closed boxes and empty space are never printed. */
import { useEffect, type ReactNode } from 'react';
import { useApp } from '../context/App';
import { bricksPerM3, partEstimate, type CostPart, type PartOptions, openingsFromRooms, scheduleWarnings, type Inputs, type MaterialId, type Result } from '../estimator/calc';
import { SECTIONS, shownField, unitName, type Text } from '../estimator/fields';
import { brickCheck, floorLoad, hasUntestedRule, ownWeight, pileCheck, pileValueKn, SPT_FS, TESTED_FS, testedFs, type Capacity } from '../estimator/strict';
import { deepPileNote, DESIGN, noFoundationNote, foundationFloorsOf, QUAKE, tankLoad } from '../estimator/design';
import { COMBINATIONS, LOADS } from '../estimator/loads';
import { clayShareOf, footingDepthOf, groupFactor } from '../estimator/piling';
import { assumedCapacityKn } from '../estimator/assumedSoil';
import { floorBoq, monthsOf, paymentPlan, phaseName, rodByDia, timeline } from '../estimator/reportParts';
import { ownerGuide } from '../estimator/ownerGuide';
import { DRY_MORTAR, landSqft, SQFT_PER_KATHA, workingToCalendarDays } from '../estimator/calc';
import { boughtAmount, engineerText, partLines, partNote, partTitle } from './CostPart';
import { sourceOf } from '../estimator/design';
import { PilingTables } from './PilingEstimate';
import { SiteGuideList } from './SiteGuide';
import type { SoilFacts } from '../estimator/siteGuide';
import { MaterialsTable } from './MaterialsByPart';
import { SelfCheckTable } from './SelfCheck';
import { buildingOnlyPerSqft, costName, elementIds, ELEMENTS, flatShare, interiorText, localAmount, materialIds, MATERIALS, notIncluded, scheduleText, scopeText, TASKS, valueFields, valueText, wholeCost, wholeMoney } from '../estimator/tables';
import { BarDesignTables } from './BarDesign';
import { OtherWorksTable } from './OtherWorks';
import { useCompany } from '../lib/company';
import { hasLift, highRiseWarnings, serviceWarnings, stairFlights, switchList, wallWarnings, WORKS } from '../estimator/works';
import { isSimple, layoutNotes, roomPlan as roomPlanFor, roomsText } from '../estimator/room';
import { coverageText, farTotalText, landText } from '../estimator/inputs';
import { formatDate, formatNumber, today } from '../lib/format';

/** One numbered part of the printed estimate. `id` is its stable name (data-section), for tests and links. */
function Section({ id, n, title, children, together = false, newPage = false }: { id: string; n: number; title: string; children: ReactNode; together?: boolean; newPage?: boolean }) {
  return (
    <section data-section={id} className={`mt-4 ${together ? 'break-inside-avoid' : ''} ${newPage ? 'break-before-page' : ''}`}>
      <h2 className="report-heading mb-2.5 flex items-center gap-2.5 font-bold text-ink">
        <span className="grid size-6 shrink-0 place-items-center rounded-full border-[1.5px] border-night text-[9pt] text-night">{n}</span>{title}
      </h2>
      {children}
    </section>
  );
}

/** What the soil section prints about the report (the estimate page works it out from the report). */
export interface ReportSoil {
  boreholes: number; water: number | null; bearingTop: number | null; weakest: string | null;
}
/** One rate used, with the date of its price. */
export interface ReportRate { key: string; name: string; unit: string; date: string | null }

export default function EstimateReport({ title, refNo, project, soil, valid, inputs, result: r, capacity, part = 'building', built = 1, partOptions = {}, guide, roomPlan = null, soilWarnings = [],
  address = '', soilInfo = null, why = null, warn = null, warnInfo = false, rates = [], review = null }: {
  /** Why the total is not final (design.ts reviewText): no foundation fits, or piling is off on weak soil. */
  review?: Text | null;
  title: string; refNo: string; project: string; soil: string; valid: boolean; inputs: Inputs; result: Result;
  capacity: Capacity | null;
  /** The guide for the site, printed after the piling estimate. */
  guide?: { perPileKn: number | null; fromReport: boolean; soil: SoilFacts | null; loadTest?: { before: number; after: number; saving: number } | null; sizeWhy?: [string, string] | null };
  /** The part chosen on the screen. Its cost comes first, before the whole building. */
  part?: Exclude<CostPart, 'start'>; built?: number;
  /** Adding floors: the floors the existing foundation was designed for, and the flats on the top new floor. */
  partOptions?: PartOptions;
  /** The rooms that fit, when some asked for do not (space.ts). */
  roomPlan?: [string, string] | null;
  /** What the soil report should warn about (soil/design.ts soilFlags, settlementWarning, rawSptNote). */
  soilWarnings?: [string, string][];
  /** The plot's address, when the estimate's project has one. */
  address?: string;
  /** The soil report's facts for the soil section; null without a report. */
  soilInfo?: ReportSoil | null;
  /** Why this foundation (design.ts chooseFoundation's `why`). */
  why?: [string, string] | null;
  /** The foundation's warning (chooseFoundation's `warn`), printed under the reason as the page shows it (2026-12-20). */
  warn?: [string, string] | null;
  /** The warning is only information: amber, not red. */
  warnInfo?: boolean;
  /** The rates used, with the dates of their prices. */
  rates?: ReportRate[];
}) {
  const { tr, lang } = useApp();
  const company = useCompany();
  const cost = wholeCost(r);
  const m3 = unitName('m³', lang);
  const kn = unitName('kN', lang);
  const whole = (n: number) => formatNumber(Math.round(n));
  const piles = pileCheck(inputs, r, capacity);
  const { removed } = r.volumes;
  const p = part === 'building' ? null : partEstimate(inputs, part, built, partOptions);
  const source = sourceOf(inputs, r);
  /** The piling estimate prints only with piles. */
  const pl = r.quantities.foundation.pile ? 1 : 0;

  // The browser uses the page title at the top of each page and as the name of the PDF.
  useEffect(() => {
    let old = '';
    const before = () => { old = document.title; document.title = `${title} - ${today()}`; };
    const after = () => { if (old) document.title = old; };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => { window.removeEventListener('beforeprint', before); window.removeEventListener('afterprint', after); };
  }, [title]);

  const flats = flatShare(inputs);
  const loadBearingWalls = source === 'strip';
  const short = loadBearingWalls && isSimple(inputs);
  const switches = switchList(inputs);
  // The load text names only the parts that are counted (combined round, 2026-12-21).
  const loadParts: [string, string][] = [
    ...(stairFlights(inputs) > 0 ? [['সিঁড়ি', 'the stairs'] as [string, string]] : []),
    ...(hasLift(inputs) ? [['লিফটের দেয়াল', 'lift walls'] as [string, string]] : []),
    ['প্যারাপেট', 'parapet'],
  ];
  const loadWith: [string, string] = [
    loadParts.map((x) => x[0]).join(', ').replace(/, ([^,]*)$/, ' ও $1'),
    loadParts.map((x) => x[1]).join(', ').replace(/, ([^,]*)$/, ' and $1').replace(/^parapet$/, 'the parapet'),
  ];
  const rooms = roomsText(inputs);
  const roomPlanOf = roomPlanFor(inputs);
  const buildingBoxes: [string, string][] = [
    [tr('নির্মিত এলাকা', 'Built-up area'), `${formatNumber(r.volumes.area.sqft)} ${tr('বর্গফুট', 'sq ft')}`],
    [tr('নির্মিত এলাকার প্রতি বর্গফুটে', 'Per sq ft of built-up area'), wholeMoney(cost.perSqft)],
    ...(buildingOnlyPerSqft(r) !== null ? [[tr('শুধু ভবনের প্রতি বর্গফুটে (সীমানা দেয়াল ও সেপটিক ট্যাংক ছাড়া)', 'Building only, per sq ft (without the boundary wall and septic tank)'), wholeMoney(buildingOnlyPerSqft(r)!)] as [string, string]] : []),
    // Rooms: the inside area beside the built area (combined round, phase 3 item 8), not a carpet area.
    ...(rooms ? [[tr('ভেতরের আয়তন (দেয়াল বাদে)', 'Inside area (walls not included)'), `${formatNumber(Math.round(roomPlanOf!.innerSqft * roomPlanOf!.count * Number(inputs.floors)))} ${tr('বর্গফুট', 'sq ft')}`]] as [string, string][]
      : [[tr('কার্পেট এরিয়ার প্রতি বর্গফুটে', 'Per sq ft of carpet area'), cost.perCarpetSqft === null ? tr('দেওয়া হয়নি', 'Not entered') : wholeMoney(cost.perCarpetSqft)]] as [string, string][]),
    [tr('শুরু থেকে শেষ', 'Start to finish'), tr(`${r.labour.elapsedDays} কর্মদিবস`, `${r.labour.elapsedDays} working days`)],
    ...(rooms ? [[tr('ঘর', 'Rooms'), rooms[lang]]] as [string, string][] : []),
    ...(flats ? [
      [tr('মোট ফ্ল্যাট', 'Flats in all'), tr(`${flats.flats}টি${flats.house ? ' ও একটি বাসা' : ''}`, `${flats.flats}${flats.house ? ' and a house' : ''}`)],
      [tr(`প্রতি ফ্ল্যাটে (${formatNumber(flats.area)} বর্গফুট)`, `Each flat (${formatNumber(flats.area)} sq ft)`), wholeMoney(flats.perFlat)],
    ] as [string, string][] : []),
  ];
  const main: [string, string][] = p ? [
    [part === 'flat' ? tr('ফ্ল্যাটের আয়তন', 'Area of the flat') : tr('নির্মিত এলাকা', 'Built-up area'), `${formatNumber(p.sqft)} ${tr('বর্গফুট', 'sq ft')}`],
    [tr('প্রতি বর্গফুটে', 'Per sq ft'), p.sqft > 0 ? wholeMoney(p.total / p.sqft) : '—'],
    [tr('পুরো ভবনের খরচ', 'Whole building'), wholeMoney(cost.total)],
    [tr('কাজের সময়', 'Time'), p.days ? tr(`প্রায় ${p.days} কর্মদিবস`, `About ${p.days} working days`) : tr(`পুরো ভবন ${r.labour.elapsedDays} কর্মদিবস`, `Whole building ${r.labour.elapsedDays} working days`)],
  ] : buildingBoxes;
  const checks: [string, string][] = [
    ...(foundationFloorsOf(inputs) !== Number(inputs.floors) ? [[tr('ফাউন্ডেশন', 'Foundation'), foundationFloorsOf(inputs) === 0
      ? tr(`পাইল নেই, ফুটিং; এখন ${inputs.floors} তলা`, `No piles, footings; ${inputs.floors} floors built now`)
      : tr(`${foundationFloorsOf(inputs)} তলার জন্য; এখন ${inputs.floors} তলা`, `Designed for ${foundationFloorsOf(inputs)} floors; ${inputs.floors} built now`)]] as [string, string][] : []),
    [tr('কংক্রিট ও দেয়ালের ওজন (পাইল ছাড়া)', 'Weight of concrete and walls, without piles'), `${whole(ownWeight(r))} ${kn}`],
    [tr('মানুষ, আসবাব ও ফিনিশিং (অনুমান)', 'People, furniture and finishes (assumed)'), `${whole(floorLoad(inputs, r))} ${kn}`],
    [tr('প্রকৌশলীর দেওয়া মোট লোড', 'Total load from the engineer'), inputs.buildingLoad === null ? tr('দেওয়া হয়নি', 'Not entered') : `${whole(inputs.buildingLoad)} ${kn}`],
    [tr('যাচাইয়ে ধরা লোড', 'Load used for this check'), `${whole(piles.load)} ${kn}`],
    [tr('প্রতি পাইলের কড়া মান', 'Strict value per pile'), capacity?.complete ? `${formatNumber(pileValueKn(capacity, inputs)!)} ${kn}` : tr('জানা নেই', 'Not known')],
    ...(capacity?.complete ? [
      [tr('রিপোর্টের সবচেয়ে কম মানের বোরহোল', 'Weakest borehole in the report'), `${capacity.lowest_borehole ?? '—'}: ${formatNumber(capacity.design_kn!)} ${kn}`] as [string, string],
      [tr('নিরাপত্তা গুণক ও লোড টেস্ট', 'Safety factor and load test'), `FS ${capacity.fs_stated ?? capacity.fs_used}${capacity.load_tested ? '' : inputs.pileLoadTest === true ? tr('; লোড টেস্ট করা হবে, তাই নিরাপত্তা গুণক 2.0 (টেস্টে নকশার 2 গুণ ভার নিতে হবে)', '; FS 2.0, as a load test is planned (it must carry twice the design load)') : ''}`] as [string, string],
      [tr('পাইল লাগবে', 'Piles needed'), tr(`কমপক্ষে ${piles.atLeast}টি; এস্টিমেটে ${inputs.pileCount}টি`, `at least ${piles.atLeast}; the estimate has ${inputs.pileCount}`)] as [string, string],
    ] : []),
    ...(guide?.sizeWhy ? [[tr('পাইলের মাপ কেন এটি', 'Why this pile size'), tr(...guide.sizeWhy)]] as [string, string][] : []),
    ...(guide?.loadTest ? [[tr('পাইল লোড টেস্ট করলে', 'With a pile load test'), tr(
      `পাইল ${guide.loadTest.before}টি থেকে কমে প্রায় ${guide.loadTest.after}টি, টেস্টের খরচ বাদেও প্রায় ${wholeMoney(guide.loadTest.saving)} কম`,
      `about ${guide.loadTest.after} piles instead of ${guide.loadTest.before}, about ${wholeMoney(guide.loadTest.saving)} less even after the test's cost`)]] as [string, string][] : []),
    [tr('1 ঘনমিটার দেয়ালে', 'In 1 m³ of wall'), tr(
      `${whole(bricksPerM3(inputs))}টি ইট; ইট ও মসলা মিলে ${brickCheck(inputs).filled.toFixed(2)} ${m3}`,
      `${whole(bricksPerM3(inputs))} bricks; bricks and mortar fill ${brickCheck(inputs).filled.toFixed(2)} ${m3}`)],
  ];
  const tooLong = scheduleWarnings(r.labour, inputs.floors).length > 0;
  // The parts worked out for the printed estimate only (reportParts.ts, ownerGuide.ts).
  const phases = timeline(inputs, r);
  const payments = paymentPlan(inputs, r);
  const boq = floorBoq(inputs, r);
  const rods = rodByDia(inputs, r);
  const owner = ownerGuide(inputs, phases);
  const t = (x: { bn: string; en: string }) => x[lang];
  const money = (x: number) => wholeMoney(x);
  const num1 = (x: number, d = 1) => formatNumber(Number(x.toFixed(d)));
  const cft = (m3v: number) => formatNumber(Math.round(m3v * 35.3147));
  const land = landSqft(inputs);
  const pile = r.quantities.foundation.pile;
  const caps = r.quantities.foundation.caps;
  const footing = caps?.footing ? caps : null;
  const column = r.quantities.foundation.column;
  const assumed = source === 'assumedPiles' ? assumedCapacityKn(Number(inputs.pileDia), Number(inputs.pileLength), Number(inputs.pileFriction ?? 6)) : null;
  const sptBoth = capacity?.from_spt && capacity.spt_usual_kn != null && capacity.spt_bnbc_kn != null
    ? { usual: capacity.spt_usual_kn, bnbc: capacity.spt_bnbc_kn } : assumed ? { usual: assumed.usual, bnbc: assumed.bnbc } : null;
  // The factor the pile value is used at (strict.ts pileValueKn): a planned test lowers it only when the report has no
  // rule of its own for untested piles.
  const fs = capacity?.load_tested ? TESTED_FS : inputs.pileLoadTest === true && !hasUntestedRule(capacity, inputs) ? testedFs(inputs)
    : capacity?.complete && !capacity.from_spt ? Number(capacity.fs_stated ?? capacity.fs_used) || SPT_FS : Number(inputs.pileSafetyFactor) || SPT_FS;
  const share = clayShareOf(inputs);
  // The dates of the rates used (combined round, phase 3 item 17): one date, or the first and the last when they differ.
  // Only the rates this estimate uses (combined round): the materials it buys, the labour, the piling work with piles,
  // and the rate of each other work it counts.
  const materialRate: Record<string, MaterialId> = { rateCement: 'cement', rateSand: 'sand', rateLocalSand: 'local_sand', rateStone: 'stone', rateBrickChips: 'brick_chips', rateSteel: 'steel', rateBricks: 'bricks', rateTiles: 'tiles' };
  const usedRate = (key: string) => (materialRate[key] ? r.quantities.total[materialRate[key]] > 0
    : key === 'labourPct' ? true
      : key === 'rateBoredPile' || key === 'ratePrecastPile' ? Number(inputs.pileCount) > 0 && (key === 'rateBoredPile') === (inputs.pileType !== 'precast')
        : cost.works.rows.some((w) => (w.id === 'tinRoof' && inputs.tinFrame === 'wood' ? 'rateTinWood' : WORKS[w.id].rate) === key));
  const ratesUsed = rates.filter((x) => usedRate(x.key));
  const rateDates = ratesUsed.map((x) => x.date).filter((x): x is string => Boolean(x)).sort();
  const ratesDate = rateDates[0] ?? null;
  const ratesDateText = !ratesDate ? tr('জানা নেই', 'Not known') : rateDates.at(-1) === ratesDate ? formatDate(ratesDate) : `${formatDate(ratesDate)} – ${formatDate(rateDates.at(-1)!)}`;
  const kindName = pile ? (caps?.raft ? tr('পাইল ও পাইল র‍্যাফট', 'Piles under a pile raft') : tr('পাইল ও পাইল ক্যাপ', 'Piles with pile caps'))
    : source === 'strip' ? tr('দেয়ালের নিচে ইটের ধাপ ফুটিং', 'Stepped brick strip footing under the walls')
      : footing?.raft ? tr('র‍্যাফট (পুরো ভবনের নিচে একটি ঢালাই)', 'Raft (one slab under the whole building)')
        : footing?.combined ? tr('কম্বাইন্ড ফুটিং', 'Combined footings') : footing ? tr('আলাদা ফুটিং', 'Separate footings') : tr('ধরা যায়নি', 'None counted');
  /** The sections are numbered in the order they print. */
  let k = 0;
  const num = () => { k += 1; return k; };
  const mm = (x: number) => formatNumber(Math.round(x * 1000));

  const summary: [string, string][] = [
    [tr('জমির ঠিকানা', 'Plot address'), address || tr('দেওয়া হয়নি', 'Not entered')],
    [tr('জমির আয়তন', 'Plot size'), land !== null ? tr(`${num1(land / SQFT_PER_KATHA, 2)} কাঠা`, `${num1(land / SQFT_PER_KATHA, 2)} katha`) : tr('দেওয়া হয়নি', 'Not entered')],
    [tr('সামনের রাস্তা', 'Road width'), tr('দেওয়া হয়নি (রাজউকের সীমা ৬ মিটার রাস্তা ধরে আন্দাজ করা)', 'Not entered (the RAJUK limits are guessed for a 6 m road)')],
    rooms ? [tr('ঘর', 'Rooms'), rooms[lang]] : [tr('ফ্ল্যাট', 'Flats'), flats ? tr(`${flats.flats}টি${flats.house ? ' ও একটি বাসা' : ''}`, `${flats.flats}${flats.house ? ' and a house' : ''}`) : '—'],
    [tr('নির্মিত এলাকা', 'Built-up area'), `${formatNumber(r.volumes.area.sqft)} ${tr('বর্গফুট', 'sq ft')}`],
    [tr('মোট খরচ', 'Total cost'), wholeMoney(cost.total)],
    [tr('প্রতি বর্গফুটে', 'Cost per sq ft'), wholeMoney(cost.perSqft)],
    ...(buildingOnlyPerSqft(r) !== null ? [[tr('শুধু ভবনের প্রতি বর্গফুটে', 'Building only, per sq ft'), wholeMoney(buildingOnlyPerSqft(r)!)] as [string, string]] : []),
    [tr('দরের তারিখ', 'Date of the rates'), ratesDateText],
  ];
  const knText = (x: number) => tr(`${num1(x, 0)} কিলোনিউটন`, `${num1(x, 0)} kN`);
  const knM2 = (x: number) => tr(`${num1(x, 1)} কিলোনিউটন/বর্গমিটার`, `${num1(x, 1)} kN/m²`);
  const metres = (x: number, d = 2) => tr(`${num1(x, d)} মিটার`, `${num1(x, d)} m`);

  return (
    <article className="print-only estimate-report">
      <section data-section="summary">
      {/* The estimate's own page header. With it, browsers leave out their own date, time and address. */}
      <style>{`@media print { @page { @top-left { content: ${JSON.stringify(title)}; } @top-right { content: ${JSON.stringify(formatDate(today()))}; } } }`}</style>
      {/* A light header with dark text and a thin navy line (combined round, phase 5): no dark block to print. */}
      <header className="report-band flex items-stretch justify-between gap-6 overflow-hidden border-b-2 border-night bg-[#f6f8fc] text-ink">
        <div className="min-w-0 py-4 pr-2 pl-6">
          <p className="text-[9pt] font-semibold tracking-[0.12em] text-night uppercase">{company.name} · {tr('প্রাথমিক এস্টিমেট', 'Preliminary estimate')}</p>
          <h1 className="mt-1 text-[20pt] leading-tight font-bold text-night">{title}</h1>
          <p className="mt-1 text-muted">{[project, soil || tr('মাটির রিপোর্ট বেছে নেওয়া হয়নি', 'No soil report selected')].filter(Boolean).join(' · ')}</p>
        </div>
        <dl className="grid shrink-0 content-center gap-1 border-l border-[#c9d6e8] px-5 py-4 text-right text-[9pt]">
          {refNo && <div><dt className="text-muted">{tr('নম্বর', 'Reference')}</dt><dd className="font-semibold">{refNo}</dd></div>}
          <div><dt className="text-muted">{tr('তারিখ', 'Date')}</dt><dd className="font-semibold">{formatDate(today())}</dd></div>
          {landText(inputs) && <div><dt className="text-muted">{tr('জমি', 'Land')}</dt><dd className="font-semibold">{tr(...landText(inputs)!)}</dd></div>}
          <div><dt className="text-muted">{tr('ভবন', 'Building')}</dt><dd className="font-semibold">{tr(`${inputs.floors} তলা`, inputs.floors === 1 ? '1 floor' : `${inputs.floors} floors`)}</dd></div>
        </dl>
      </header>

      {!valid && <p className="mt-3 border border-bad p-2 font-semibold text-bad">{tr('কিছু মান ঠিক নেই, তাই শেষ সঠিক হিসাবটি ছাপা হয়েছে।', 'Some values are not valid, so the last correct result is printed.')}</p>}
      <div className="mt-4 grid break-inside-avoid grid-cols-[1.25fr_1fr] gap-3">
        <div className="rounded-lg border border-[#c9d6e8] bg-[#f6f8fc] p-4">
          <p className="text-[8.5pt] font-semibold text-muted">{p && part !== 'building' ? partTitle(part, inputs, built, tr) : costName(r, lang, source)}</p>
          <p className="mt-1 text-[24pt] leading-none font-bold text-night">{wholeMoney(p ? p.total : cost.total)}</p>
          {scopeText(inputs, lang) && <p className="mt-2 text-[8.5pt] font-semibold text-night">{scopeText(inputs, lang)}</p>}
          {farTotalText(inputs) && <p className="mt-2 text-[8.5pt] font-semibold text-bad" data-far>{tr(...farTotalText(inputs)!)}</p>}
          {review && <p className="mt-2 text-[8.5pt] font-semibold text-bad" data-review>{review[lang]}</p>}
          {p && p.pileRateMissing && <p className="mt-2 text-[8.5pt] text-bad">{tr('পাইলিং কাজের দর নেই, তাই এই খরচ আসলের চেয়ে কম।', 'The piling rate is missing, so this cost is too low.')}</p>}
          {!p && cost.piles > 0 && (
            <p className="mt-2 text-[8.5pt] text-muted">
              {tr(`এর মধ্যে ${inputs.pileCount}টি পাইল: ${wholeMoney(cost.piles)} (${Math.round((cost.piles / Math.max(1, cost.total)) * 100)}%) · বাকি কাজ: ${wholeMoney(cost.total - cost.piles)}`,
                `Of this, ${inputs.pileCount} piles: ${wholeMoney(cost.piles)} (${Math.round((cost.piles / Math.max(1, cost.total)) * 100)}%) · Everything else: ${wholeMoney(cost.total - cost.piles)}`)}
            </p>
          )}
        </div>
        <dl className="grid grid-cols-2 gap-2">
          {main.map(([name, value]) => <div key={name} className="rounded-lg bg-sunken px-3 py-2"><dt className="text-[8pt] text-muted">{name}</dt><dd className="font-bold">{value}</dd></div>)}
        </dl>
      </div>
      <div className="mt-3 break-inside-avoid rounded-lg border border-[#c9d6e8] bg-[#f6f8fc] px-4 py-2.5">
        <b>{tr('এটি আনুমানিক হিসাব। নির্মাণের আগে লাইসেন্সপ্রাপ্ত কাঠামো প্রকৌশলী দিয়ে যাচাই করুন।', 'This is a rough estimate. Verify it with a licensed structural engineer before construction.')}</b>
        {coverageText(inputs) && <p className={coverageText(inputs)!.high ? 'font-semibold text-bad' : ''}>{tr(...coverageText(inputs)!.text)}</p>}
        {roomPlan && <p>{tr(roomPlan[0], roomPlan[1])}</p>}
        {[...highRiseWarnings(inputs), ...serviceWarnings(inputs), ...wallWarnings(inputs)].map((w) => <p key={w.en} className="font-semibold text-warn">{w[lang]}</p>)}
        {layoutNotes(inputs).map((w) => <p key={w.en} className="font-semibold text-night">{w[lang]}</p>)}
        {soilWarnings.map((w) => <p key={w[1]} className="font-semibold text-warn">{tr(w[0], w[1])}</p>)}
        {source === 'none' && (
          <p className="font-semibold text-bad">{noFoundationNote(inputs)[lang]}</p>
        )}
        {source === 'assumedPiles' && (
          <p className="font-semibold text-warn">{tr('পাইল: আনুমানিক, মাটির রিপোর্ট লাগবে। পাইলের হিসাব মাটি পরীক্ষা ছাড়া, ধরে নেওয়া মাটিতে (অ্যাপের দুটি নমুনা মাটির রিপোর্টের SPT, যেটায় কম আসে)। মাটি পরীক্ষার পরে পাইলের সংখ্যা ও দৈর্ঘ্য বদলাবে।', 'Piles: approximate, soil report needed. The piles are worked out without a soil test, on an assumed soil (the SPT readings of the app’s two sample soil reports, the lower of the two). Their number and length will change after a soil test.')}</p>
        )}
      </div>

        <dl className="mt-3 grid grid-cols-4 gap-2 text-[8.5pt]">
          {summary.map(([name, value]) => <div key={name} className="rounded-lg border border-line px-2.5 py-1.5"><dt className="text-muted">{name}</dt><dd className="font-semibold">{value}</dd></div>)}
        </dl>
      </section>

      {p && part !== 'building' && (
        <Section id="part" n={num()} title={partTitle(part, inputs, built, tr)} together>
          <table className="table">
            <thead><tr><th>{tr('খাত', 'Item')}</th><th className="num">{tr('পরিমাণ', 'Quantity')}</th><th className="num">{tr('দর', 'Rate')}</th><th className="num">{tr('খরচ', 'Cost')}</th></tr></thead>
            <tbody>
              {materialIds.map((id) => (
                <tr key={id}>
                  <td>{MATERIALS[id].name[lang]}</td>
                  <td className="num">{formatNumber(boughtAmount(id, p.quantities[id]))} {unitName(MATERIALS[id].unit, lang)}</td>
                  <td className="num">{formatNumber(cost.rates[id])}</td><td className="num">{wholeMoney(p.byMaterial[id])}</td>
                </tr>
              ))}
              <tr><td colSpan={3}>{tr(`শ্রমিক ও অন্যান্য (${inputs.labourPct}%)`, `Labour and other (${inputs.labourPct}%)`)}</td><td className="num">{wholeMoney(p.labour)}</td></tr>
              {p.pilingWork > 0 && <tr><td colSpan={3}>{tr('পাইলিং কাজের ভাগ', 'Share of the piling work')}</td><td className="num">{wholeMoney(p.pilingWork)}</td></tr>}
              {p.works > 0 && <tr><td colSpan={3}>{tr('অন্যান্য কাজ ও ফিনিশিং', 'Other work and finishes')}</td><td className="num">{wholeMoney(p.works)}</td></tr>}
            </tbody>
            <tfoot><tr><td colSpan={3}>{tr('মোট', 'Total')}</td><td className="num">{wholeMoney(p.total)}</td></tr></tfoot>
          </table>
          {partLines(p, tr).length > 0 && (
            <table className="table mt-2">
              <tbody>{partLines(p, tr).map(([name, value]) => <tr key={name}><td>{name}</td><td className="num">{wholeMoney(value)}</td></tr>)}</tbody>
            </table>
          )}
          {part === 'floor' && <p className="mt-1">{tr(`শুধু তলাটি (ফাউন্ডেশন ও নিচতলা ছাড়া): ${wholeMoney(p.bare ?? 0)}`, `Only the floor (no foundation or ground floor): ${wholeMoney(p.bare ?? 0)}`)}</p>}
          {p.add?.needsEngineer && <p className="mt-1 font-semibold text-warn">{tr('প্রকৌশলীর যাচাই লাগবে: ', 'Needs engineer check: ')}{engineerText(p, inputs, tr)}</p>}
          <p className="mt-1 text-[8pt] text-muted">{partNote(part, inputs, tr)}{p.days ? ` ${tr(`প্রায় ${p.days} কর্মদিবস।`, `About ${p.days} working days.`)}` : ''}</p>
          <p className="mt-2 font-semibold">{tr('নিচের হিসাব পুরো ভবনের।', 'The sections below are for the whole building.')}</p>
        </Section>
      )}

      <Section id="soil" n={num()} title={tr('মাটি', 'Soil')} together>
        {soil && soilInfo ? (
          <table className="table"><tbody>
            <tr><td>{tr('মাটির রিপোর্ট', 'Soil report')}</td><td className="num">{soil}</td></tr>
            <tr><td>{tr('বোরহোল', 'Boreholes')}</td><td className="num">{formatNumber(soilInfo.boreholes)}</td></tr>
            <tr><td>{tr('পানির স্তর (নকশায়)', 'Water table (for the design)')}</td><td className="num">{soilInfo.water === null ? tr('দেওয়া নেই', 'Not given') : metres(soilInfo.water)}</td></tr>
            <tr><td>{tr('পাইলের ভারবাহী স্তর শুরু', 'Top of the bearing layer for piles')}</td><td className="num">{soilInfo.bearingTop === null ? tr('পাওয়া যায়নি', 'Not found') : metres(soilInfo.bearingTop)}</td></tr>
            {pile && <tr><td>{tr('পাইলের তলা', 'Pile tip')}</td><td className="num">{metres(pile.length, 1)}</td></tr>}
            <tr><td>{tr('সবচেয়ে দুর্বল বোরহোল', 'Weakest borehole')}</td><td className="num">{soilInfo.weakest ?? capacity?.lowest_borehole ?? '—'}</td></tr>
            <tr><td>{tr('ফুটিংয়ের জন্য মাটির ভারবহন ক্ষমতা', 'Bearing used for footings')}</td><td className="num">{footing ? knM2(Number(inputs.soilBearing)) : tr('ফুটিং নয়', 'No footings')}</td></tr>
          </tbody></table>
        ) : (
          <p className="font-semibold text-warn">{tr('মাটির রিপোর্ট নেই: ধরে নেওয়া মাটি, নির্মাণের জন্য নয়।', 'No soil report: assumed soil, not for construction.')} {footing
            ? tr(`ফুটিংয়ে ধরে নেওয়া ভারবহন ক্ষমতা ${num1(Number(inputs.soilBearing), 0)} কিলোনিউটন/বর্গমিটার।`, `Footings use an assumed bearing of ${num1(Number(inputs.soilBearing), 0)} kN/m².`)
            : pile ? tr('পাইল ধরা হয়েছে অ্যাপের দুটি নমুনা মাটির রিপোর্টের এসপিটি থেকে, যেটায় কম আসে।', 'The piles use the SPT readings of the app’s two sample soil reports, the lower of the two.') : ''}</p>
        )}
        {soilWarnings.length > 0 && <ul className="mt-1 list-disc ps-5 text-[8.5pt]">{soilWarnings.map((w) => <li key={w[1]}>{tr(w[0], w[1])}</li>)}</ul>}
      </Section>

      <Section id="design-basis" n={num()} title={tr('নকশার ভিত্তি', 'Design basis')} together>
        <p>{tr('জাতীয় বিল্ডিং কোড (বিএনবিসি) ২০২০, খণ্ড ৬ (কাঠামোর নকশা)। প্রকৌশলীর সাথে মিলিয়ে নিন।', 'BNBC 2020 Part 6 (Structural design). Verify with the engineer.')}</p>
        <table className="table mt-1"><tbody>
          <tr><td>{tr('কংক্রিটের ওজন', 'Concrete')}</td><td className="num">{tr(`${LOADS.concrete} কিলোনিউটন/ঘনমিটার`, `${LOADS.concrete} kN/m³`)}</td></tr>
          <tr><td>{tr('ইটের দেয়ালের ওজন', 'Brickwork')}</td><td className="num">{tr(`${LOADS.brick} কিলোনিউটন/ঘনমিটার`, `${LOADS.brick} kN/m³`)}</td></tr>
          <tr><td>{tr('মেঝের ফিনিশিং', 'Floor finish')}</td><td className="num">{knM2(Number(inputs.finishLoad))}</td></tr>
          <tr><td>{tr('মানুষ ও আসবাব (বাসা)', 'Live load (homes)')}</td><td className="num">{knM2(Number(inputs.liveLoad))}</td></tr>
          {stairFlights(inputs) > 0 && <tr><td>{tr('সিঁড়িতে মানুষ', 'Live load on stairs')}</td><td className="num">{knM2(LOADS.liveStair)}</td></tr>}
          <tr><td>{tr('ছাদে মানুষ', 'Live load on the roof')}</td><td className="num">{knM2(LOADS.liveRoof)}</td></tr>
          <tr><td>{tr('লোডের সমন্বয়', 'Load combinations')}</td><td className="num">{`${COMBINATIONS.gravity.dead}D + ${COMBINATIONS.gravity.live}L; ${COMBINATIONS.quake.dead}D + ${COMBINATIONS.quake.live}L + ${COMBINATIONS.quake.quake}E; ${COMBINATIONS.quakeUplift.dead}D + ${COMBINATIONS.quakeUplift.quake}E`}</td></tr>
          {/* Load-bearing brick has no concrete frame, so the frame's response factor and column steel do not apply (combined round, phase 3 item 15). */}
          <tr><td>{tr('ভূমিকম্প', 'Earthquake')}</td><td className="num">{loadBearingWalls
            ? tr(`অঞ্চল সহগ ${num1(QUAKE.Z, 2)}, মাটির শ্রেণি এসডি; ভারবাহী ইটের দেয়াল, ব্যান্ড ও লিন্টেলসহ (প্রকৌশলীর সাথে মিলিয়ে নিন)`, `Zone coefficient Z ${num1(QUAKE.Z, 2)}, site class SD; load-bearing brick walls with a band and lintels (check with the engineer)`)
            : tr(`অঞ্চল সহগ ${num1(QUAKE.Z, 2)}, মাটির শ্রেণি এসডি, রেসপন্স গুণক ${QUAKE.R}, গুরুত্ব গুণক ${QUAKE.I}`, `Zone coefficient Z ${num1(QUAKE.Z, 2)}, site class SD, R ${QUAKE.R}, I ${QUAKE.I}`)}</td></tr>
          <tr><td>{tr('কংক্রিটের শক্তি', 'Concrete strength')}</td><td className="num">{tr(`${DESIGN.fc} মেগাপাস্কাল`, `${DESIGN.fc} MPa`)}</td></tr>
          <tr><td>{tr('রড', 'Rod')}</td><td className="num">{loadBearingWalls ? tr('গ্রেড 500W', 'Grade 500W') : tr(`গ্রেড 500W (কলামের মাপে ${DESIGN.fy} মেগাপাস্কাল ধরা, নিরাপদ দিকে)`, `Grade 500W (the column sizes take ${DESIGN.fy} MPa, on the safe side)`)}</td></tr>
        </tbody></table>
      </Section>

      <Section id="foundation" n={num()} title={tr('ফাউন্ডেশন', 'Foundation')} together>
        <p className="font-semibold">{kindName}</p>
        {why && <p>{tr(why[0], why[1])}</p>}
        {warn && <p className={warnInfo ? 'font-semibold text-warn' : 'font-semibold text-bad'} data-foundation-warn>{tr(warn[0], warn[1])}</p>}
        {deepPileNote(inputs) && <p className="font-semibold text-warn" data-deep-piles>{tr(deepPileNote(inputs)!.bn, deepPileNote(inputs)!.en)}</p>}
        {pile ? (
          <table className="table mt-1"><tbody>
            <tr><td>{tr('পাইল', 'Piles')}</td><td className="num">{tr(`${formatNumber(pile.count)}টি, ${mm(pile.width)} মিমি × ${num1(pile.length, 1)} মিটার`, `${formatNumber(pile.count)}, ${mm(pile.width)} mm × ${num1(pile.length, 1)} m`)}</td></tr>
            <tr><td>{tr('একটি পাইলের ভার নেওয়ার ক্ষমতা', 'Capacity of one pile')}</td><td className="num">{guide?.perPileKn ? knText(guide.perPileKn) : tr('জানা নেই', 'Not known')}</td></tr>
            {sptBoth && <tr><td>{tr('এসপিটি থেকে: সাধারণ পদ্ধতি / জাতীয় বিল্ডিং কোড ২০২০ (কমটি নেওয়া)', 'From SPT: usual method / BNBC 2020 (the lower is used)')}</td><td className="num">{`${knText(sptBoth.usual)} / ${knText(sptBoth.bnbc)}`}</td></tr>}
            <tr><td>{tr('নিরাপত্তা গুণক', 'Safety factor')}</td><td className="num">{num1(fs, 1)}</td></tr>
            <tr><td>{tr('গ্রুপে কার্যকারিতা (পাইল: গুণক)', 'Group efficiency (piles: factor)')}</td><td className="num">{caps ? caps.groups.map((g) => `${g.piles}: ${num1(groupFactor(g.piles, share), 2)}`).join(', ') : '—'}</td></tr>
            {caps && <tr><td>{caps.raft ? tr('পাইল র‍্যাফট (সংখ্যা × মিটার)', 'Pile raft (number × m)') : tr('ক্যাপ (সংখ্যা × মিটার)', 'Caps (number × m)')}</td><td className="num">{caps.groups.map((g) => `${g.caps} × ${num1(g.a, 2)} × ${num1(g.b, 2)} × ${num1(g.h, 2)}`).join('; ')}</td></tr>}
          </tbody></table>
        ) : footing ? (
          <table className="table mt-1"><tbody>
            <tr><td>{tr('মাপ (সংখ্যা × মিটার)', 'Sizes (number × m)')}</td><td className="num">{footing.groups.map((g) => `${g.caps} × ${num1(g.a, 2)} × ${num1(g.b, 2)} × ${num1(g.h, 2)}`).join('; ')}</td></tr>
            <tr><td>{tr('গভীরতা', 'Depth')}</td><td className="num">{metres(footingDepthOf(inputs))}</td></tr>
            <tr><td>{tr('মাটির ভারবহন ক্ষমতা', 'Soil bearing')}</td><td className="num">{knM2(Number(inputs.soilBearing))}</td></tr>
          </tbody></table>
        ) : null}
      </Section>

      {/* The short report of the simple mode (phase 4 item 7) leaves out what a small load-bearing job does not have. */}
      {!short && (
      <Section id="structure" n={num()} title={tr('কাঠামো', 'Structure')} together>
        <table className="table"><tbody>
          <tr><td>{tr('কলাম', 'Columns')}</td><td className="num">{!(Number(inputs.columnCount) > 0) ? tr('নেই: ভারবাহী ইটের দেয়াল', 'None: load-bearing brick walls') : column && column.stages.length > 1
            ? column.stages.map((st) => tr(`${st.first + 1}–${st.first + st.floors} নম্বর তলা: ${mm(st.width)} × ${mm(st.depth)} মিমি`, `floors ${st.first + 1}–${st.first + st.floors}: ${mm(st.width)} × ${mm(st.depth)} mm`)).join('; ')
            : tr(`প্রতি তলায় ${inputs.columnCount}টি, ${mm(inputs.columnWidth)} × ${mm(inputs.columnDepth)} মিমি`, `${inputs.columnCount} a floor, ${mm(inputs.columnWidth)} × ${mm(inputs.columnDepth)} mm`)}</td></tr>
          <tr><td>{tr('বিম', 'Beams')}</td><td className="num">{!(Number(inputs.beamLength) > 0) ? tr('নেই: দেয়ালের ওপর আরসিসি ব্যান্ড', 'None: an RCC band on the walls') : tr(`প্রতি তলায় ${num1(inputs.beamLength, 1)} মিটার, ${mm(inputs.beamWidth)} × ${mm(inputs.beamDepth)} মিমি`, `${num1(inputs.beamLength, 1)} m a floor, ${mm(inputs.beamWidth)} × ${mm(inputs.beamDepth)} mm`)}</td></tr>
          <tr><td>{tr('ছাদের স্ল্যাব', 'Slab')}</td><td className="num">{tr(`${mm(inputs.slabThickness)} মিমি পুরু`, `${mm(inputs.slabThickness)} mm thick`)}</td></tr>
        </tbody></table>
      </Section>
      )}

      <Section id="quantities" n={num()} title={tr('কোন কাজে কত মালামাল', 'Quantities')}>
        <MaterialsTable inputs={inputs} result={r} />
        <p className="mt-1 text-xs text-muted">{tr(`${inputs.waste}% অপচয়সহ (রডে ${inputs.wasteSteel}%)। সিমেন্ট, ইট ও রড পূর্ণ সংখ্যায়, আর সব কাজ মিলে ঠিক মোট সারির সমান।`, `With ${inputs.waste}% waste (${inputs.wasteSteel}% on steel). Cement, bricks and steel are whole numbers, and the parts add up exactly to the total row.`)}</p>
        <div data-section="rod-by-dia" className="mt-3 break-inside-avoid">
          <h3 className="mb-1 font-semibold text-night">{tr('মাপ অনুযায়ী রড ও প্রধান মালামাল', 'Rod by size and the main materials')}</h3>
          <table className="table">
            <thead><tr><th>{tr('মালামাল', 'Material')}</th><th className="num">{tr('পরিমাণ', 'Quantity')}</th><th className="num">{tr('টনে', 'In tonnes')}</th></tr></thead>
            <tbody>
              {rods.map((x) => <tr key={x.mm ?? 'other'}><td>{x.mm ? tr(`রড ${x.mm} মিমি`, `Rod ${x.mm} mm`) : tr('রড (মাপ দেওয়া নেই)', 'Rod (size not given)')}</td><td className="num">{tr(`${formatNumber(Math.round(x.kg))} কেজি`, `${formatNumber(Math.round(x.kg))} kg`)}</td><td className="num">{num1(x.kg / 1000, 2)}</td></tr>)}
              <tr><td>{tr('সিমেন্ট', 'Cement')}</td><td className="num">{tr(`${formatNumber(Math.ceil(r.quantities.total.cement - 1e-9))} ব্যাগ`, `${formatNumber(Math.ceil(r.quantities.total.cement - 1e-9))} bags`)}</td><td className="num text-muted">—</td></tr>
              <tr><td>{tr('বালি (সিলেট ও লোকাল)', 'Sand (Sylhet and local)')}</td><td className="num">{tr(`${cft(r.quantities.total.sand + r.quantities.total.local_sand)} ঘনফুট`, `${cft(r.quantities.total.sand + r.quantities.total.local_sand)} cft`)}</td><td className="num text-muted">—</td></tr>
              {/* Stone and brick chips (khoa), each only when used (combined round, phase 3 item 13). */}
              {r.quantities.total.stone > 0 && <tr><td>{tr('পাথর কুচি', 'Stone chips')}</td><td className="num">{tr(`${cft(r.quantities.total.stone)} ঘনফুট`, `${cft(r.quantities.total.stone)} cft`)}</td><td className="num text-muted">—</td></tr>}
              {r.quantities.total.brick_chips > 0 && <tr><td>{tr('ইটের খোয়া', 'Brick chips (khoa)')}</td><td className="num">{tr(`${cft(r.quantities.total.brick_chips)} ঘনফুট`, `${cft(r.quantities.total.brick_chips)} cft`)}</td><td className="num text-muted">—</td></tr>}
              <tr><td>{tr('ইট', 'Bricks')}</td><td className="num">{tr(`${formatNumber(Math.ceil(r.quantities.total.bricks - 1e-9))}টি`, formatNumber(Math.ceil(r.quantities.total.bricks - 1e-9)))}</td><td className="num text-muted">—</td></tr>
            </tbody>
          </table>
        </div>
        <h3 className="mt-3 mb-1 font-semibold text-night">{tr('রডের নকশা ও পাথর-খোয়া', 'Bar design, stone and brick chips')}</h3>
        <BarDesignTables inputs={inputs} result={r} print />
      </Section>

      {/* One floor: the floor-by-floor table would repeat the quantities. */}
      {Number(inputs.floors) > 1 && (
      <Section id="boq" n={num()} title={tr('তলা অনুযায়ী মালামালের হিসাব', 'Bill of quantities, floor by floor')}>
        <table className="table">
          <thead><tr><th>{tr('অংশ', 'Part')}</th><th className="num">{tr('সিমেন্ট (ব্যাগ)', 'Cement (bags)')}</th><th className="num">{tr('বালি (ঘনফুট)', 'Sand (cft)')}</th><th className="num">{tr('পাথর বা খোয়া (ঘনফুট)', 'Stone or brick chips (cft)')}</th><th className="num">{tr('রড (কেজি)', 'Rod (kg)')}</th><th className="num">{tr('ইট', 'Bricks')}</th><th className="num">{tr('মালামালের দাম', 'Materials cost')}</th></tr></thead>
          <tbody>{boq.map((x) => (
            <tr key={x.id}><td>{t(x.name)}</td><td className="num">{formatNumber(Math.round(x.amounts.cement))}</td><td className="num">{cft(x.amounts.sand + x.amounts.local_sand)}</td><td className="num">{cft(x.amounts.stone + x.amounts.brick_chips)}</td><td className="num">{formatNumber(Math.round(x.amounts.steel))}</td><td className="num">{formatNumber(Math.round(x.amounts.bricks))}</td><td className="num">{money(x.cost)}</td></tr>
          ))}</tbody>
          {/* The totals bought, the same as the quantities and materials tables (combined round, phase 3 item 9). */}
          <tfoot><tr><td>{tr('মোট', 'Total')}</td><td className="num">{formatNumber(Math.round(boq.reduce((a, x) => a + x.amounts.cement, 0)))}</td><td className="num">{cft(r.quantities.total.sand + r.quantities.total.local_sand)}</td><td className="num">{cft(r.quantities.total.stone + r.quantities.total.brick_chips)}</td><td className="num">{formatNumber(Math.round(r.quantities.total.steel))}</td><td className="num">{formatNumber(Math.round(boq.reduce((a, x) => a + x.amounts.bricks, 0)))}</td><td className="num">{money(boq.reduce((a, x) => a + x.cost, 0))}</td></tr></tfoot>
        </table>
        <p className="mt-1 text-xs text-muted">{tr('অপচয়সহ মালামাল, এস্টিমেটের দরে। শ্রমিক ও অন্যান্য কাজ খরচের অংশে। কলামের রড ও ঢালাই প্রতিটি তলার নিজের কলামের মাপে (ওপরে কলাম ছোট হলে কম); দেয়াল ও প্লাস্টার প্রতিটি তলার ইটের কাজ অনুযায়ী; বিম, ছাদ, সিঁড়ি ও টাইলস সব তলায় সমান ভাগ।', 'Materials with waste, at the estimate’s rates. Labour and other work are in the cost section. Column steel and concrete follow each floor’s own column size (less where the columns get smaller higher up); walls and plaster follow each floor’s brickwork; beams, slabs, stairs and tiles are an equal share a floor.')}</p>
      </Section>
      )}

      <Section id="cost" n={num()} title={tr('মালামাল ও খরচ', 'Materials and cost')}>
        <table className="table">
          <thead><tr><th>{tr('খাত', 'Item')}</th><th className="num">{tr('পরিমাণ', 'Quantity')}</th><th className="num">{tr('দর', 'Rate')}</th><th className="num">{tr('খরচ', 'Cost')}</th></tr></thead>
          <tbody>
            {materialIds.filter((id) => r.quantities.total[id] > 0).map((id) => (
              <tr key={id}>
                <td>{MATERIALS[id].name[lang]}</td>
                <td className="num">{formatNumber(boughtAmount(id, r.quantities.total[id]))} {unitName(MATERIALS[id].unit, lang)}{localAmount(id, r.quantities.total[id], lang) && <span className="block text-[7.5pt] text-muted">{localAmount(id, r.quantities.total[id], lang)}</span>}</td>
                <td className="num">{formatNumber(cost.rates[id])}</td><td className="num">{wholeMoney(cost.byMaterial[id])}</td>
              </tr>
            ))}
            <tr className="font-semibold"><td colSpan={3}>{tr('মোট মালামাল', 'Total materials')}</td><td className="num">{wholeMoney(cost.materials)}</td></tr>
            <tr><td colSpan={3}>{tr('শ্রমিক ও অন্যান্য', 'Labour and other')} ({inputs.labourPct}%{cost.labourByTask.some((t) => t.own) && tr(', কিছু কাজে আলাদা হার', ', with separate rates for some work')})</td><td className="num">{wholeMoney(cost.labour)}</td></tr>
            {(cost.pilingWork > 0 || cost.pileRateMissing) && <tr><td colSpan={3}>{tr('পাইলিং কাজ', 'Piling work')}</td><td className="num">{cost.pileRateMissing ? <b className="text-bad">{tr('দর নেই', 'No rate')}</b> : wholeMoney(cost.pilingWork)}</td></tr>}
            <tr><td colSpan={3}>{tr('অন্যান্য কাজ ও ফিনিশিং (নিচে আলাদা)', 'Other work and finishes (listed below)')}</td><td className="num">{wholeMoney(cost.works.total)}</td></tr>
            {cost.piles > 0 && <tr className="text-muted"><td colSpan={3} className="italic">{tr('ওপরের খরচের মধ্যে পাইল (মালামাল, শ্রমিক ও পাইলিং)', 'Included above: piles (materials, labour and piling)')}</td><td className="num italic">{wholeMoney(cost.piles)}</td></tr>}
          </tbody>
          <tfoot><tr><td colSpan={3}>{costName(r, lang, source)}</td><td className="num">{wholeMoney(cost.total)}</td></tr></tfoot>
        </table>
        <p className="mt-1 text-xs text-muted">{tr(
          `রডে ${inputs.wasteSteel}% ও বাকিতে ${inputs.waste}% অপচয় ধরা আছে; সিমেন্ট, ইট ও রড পূর্ণ সংখ্যায়। হিসাবে পুরো দশমিক ধরা হয়, তাই ছাপা পরিমাণ × দরের সাথে কয়েক টাকার পার্থক্য হতে পারে। মূল কাঠামো ${wholeMoney(cost.shell)}, ভেতরের কাজ (${interiorText(r, 'bn')}) ${wholeMoney(cost.interior)}।`,
          `Includes ${inputs.wasteSteel}% waste on steel and ${inputs.waste}% on the rest, with cement, bricks and steel rounded up. Costs use unrounded quantities, so they can differ by a few taka from the printed quantity × rate. Building shell ${wholeMoney(cost.shell)}; interior (${interiorText(r, 'en')}) ${wholeMoney(cost.interior)}.`,
        )}</p>
        {cost.labourNotRepeated > 0 && <p className="text-xs text-muted">{tr(`পাইলিংয়ের দরে মজুরি আছে, তাই পাইলের মালামালের ওপর ${wholeMoney(cost.labourNotRepeated)} শ্রমিক খরচ আবার যোগ হয়নি।`, `The piling rate includes labour, so ${wholeMoney(cost.labourNotRepeated)} of labour on pile materials is not added again.`)}</p>}
        <h3 className="mt-3 mb-1 font-semibold text-night">{tr('অন্যান্য কাজ ও ফিনিশিং', 'Other work and finishes')}</h3>
        <OtherWorksTable result={r} />
        <p className="mt-1 text-xs text-muted">{tr('এই দরে শ্রমিকসহ পুরো কাজ ধরা, তাই শ্রমিকের হার এখানে আবার যোগ হয়নি।', 'These rates include the labour, so the labour percentage is not added to them.')}</p>
        <p className="mt-2 break-inside-avoid"><b>{tr('এই খরচে যা নেই', 'Not included in this cost')}:</b> {notIncluded(r, lang, source)}</p>
        {/* Which switches were on and off (combined round, phase 5 item 6). */}
        <div className="mt-2 grid break-inside-avoid grid-cols-2 gap-3 text-xs" data-switches>
          <p><b>{tr('চালু (হিসাবে আছে)', 'Switched on (counted)')}:</b> {switches.on.map((x) => x[lang]).join(', ') || tr('কিছু নেই', 'none')}</p>
          <p><b>{tr('বন্ধ (হিসাবে নেই)', 'Switched off (not counted)')}:</b> {switches.off.map((x) => x[lang]).join(', ') || tr('কিছু নেই', 'none')}</p>
        </div>
        {!p && (
          <div className="mt-3 break-inside-avoid">
            <h3 className="mb-1 font-semibold text-night">{tr('কোন খাতে কত খরচ', 'Where the money goes')}</h3>
            <ul className="report-money grid grid-flow-col gap-x-8 gap-y-1" style={{ gridTemplateRows: `repeat(${Math.ceil((materialIds.filter((id) => cost.byMaterial[id] > 0).length + 1 + (cost.pilingWork > 0 ? 1 : 0) + (cost.works.total > 0 ? 1 : 0)) / 2)}, auto)` }}>
              {[...materialIds.filter((id) => cost.byMaterial[id] > 0).map((id) => [MATERIALS[id].name[lang], cost.byMaterial[id]] as const),
                [tr(`শ্রমিক ও অন্যান্য (${inputs.labourPct}%)`, `Labour and other (${inputs.labourPct}%)`), cost.labour] as const,
                ...(cost.pilingWork > 0 ? [[tr('পাইলিং কাজ', 'Piling work'), cost.pilingWork] as const] : []),
                ...(cost.works.total > 0 ? [[tr('অন্যান্য কাজ ও ফিনিশিং', 'Other work and finishes'), cost.works.total] as const] : [])]
                .sort((a, b) => b[1] - a[1]).map(([name, value], _, all) => {
                  const pct = cost.total > 0 ? (value / cost.total) * 100 : 0;
                  const bar = all[0][1] > 0 ? (value / all[0][1]) * 100 : 0;
                  return (
                    <li key={name} className="grid grid-cols-[8rem_1fr_5.5rem_2.25rem] items-center gap-2 text-[8pt] leading-tight">
                      <span>{name}</span>
                      <span className="h-2 overflow-hidden rounded-full bg-sunken"><span className="block h-full rounded-full bg-accent" style={{ width: `${bar}%` }} /></span>
                      <span className="text-right tabular-nums">{wholeMoney(value)}</span>
                      <span className="text-right text-muted tabular-nums">{Math.round(pct)}%</span>
                    </li>
                  );
                })}
            </ul>
            <p className="mt-1.5 text-xs text-muted">{tr(`মালামালে ${inputs.waste}% (রডে ${inputs.wasteSteel}%) অপচয় ধরা আছে।${cost.piles > 0 ? ` পাইলের ${wholeMoney(cost.piles)} ওপরের খাতগুলোর ভেতরেই আছে।` : ''}`, `Includes ${inputs.waste}% waste on materials (${inputs.wasteSteel}% on steel).${cost.piles > 0 ? ` The ${wholeMoney(cost.piles)} for the piles is inside the items above.` : ''}`)}</p>
          </div>
        )}
        {rates.length > 0 && (
          <div className="mt-3 break-inside-avoid">
            <h3 className="mb-1 font-semibold text-night">{tr('ব্যবহৃত দর ও তার তারিখ', 'Rates used and their dates')}</h3>
            <table className="table">
              <thead><tr><th>{tr('দর', 'Rate')}</th><th className="num">{tr('মান', 'Value')}</th><th className="num">{tr('তারিখ', 'Date')}</th></tr></thead>
              <tbody>{ratesUsed.map((x) => <tr key={x.key}><td>{x.name}</td><td className="num">{inputs[x.key] === null || inputs[x.key] === undefined ? '—' : `${formatNumber(Number(inputs[x.key]))} ${x.unit}`}</td><td className="num">{x.date ? formatDate(x.date) : '—'}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </Section>

      {pl > 0 && (
        <Section id="piling" n={num()} title={tr('পাইলিংয়ের হিসাব', 'Piling estimate')}>
          <PilingTables inputs={inputs} result={r} print sptBoth={sptBoth} />
        </Section>
      )}

      {guide && (
        <Section id="site-guide" n={num()} title={tr('মিস্ত্রির জন্য নির্দেশনা', 'Guide for the site')}>
          <SiteGuideList inputs={inputs} result={r} perPileKn={guide.perPileKn} fromReport={guide.fromReport} soil={guide.soil} print />
        </Section>
      )}

      <div className="grid grid-cols-2 items-start gap-5">
        <Section id="volumes" n={num()} title={tr('আয়তন (অপচয় ছাড়া)', 'Volumes (before waste)')} together>
          <table className="table">
            <tbody>
              {elementIds.filter((id) => r.volumes.concrete[id] > 0).map((id) => <tr key={id}><td>{ELEMENTS[id][lang]}</td><td className="num">{formatNumber(r.volumes.concrete[id])} {m3}</td></tr>)}
              <tr className="font-semibold"><td>{tr('মোট কংক্রিট', 'Total concrete')}</td><td className="num">{formatNumber(r.volumes.concreteTotal)} {m3}</td></tr>
              <tr><td>{tr('লিন কংক্রিট', 'Lean concrete')}</td><td className="num">{formatNumber(r.quantities.lean)} {m3}</td></tr>
              <tr><td>{tr('দেয়াল (প্যারাপেটসহ)', 'Walls (with the parapet)')}</td><td className="num">{formatNumber(r.volumes.wall + r.volumes.parapet)} {m3}</td></tr>
              <tr><td>{tr('গাঁথনির মসলা (ভেজা)', 'Mortar (wet)')}</td><td className="num">{formatNumber(r.volumes.mortar)} {m3}</td></tr>
              <tr><td>{tr('গাঁথনির মসলা (শুকনো, মেশানোর আগে)', 'Mortar (dry, before mixing)')}</td><td className="num">{formatNumber(r.volumes.mortar * DRY_MORTAR)} {m3}</td></tr>
              <tr><td>{tr('প্লাস্টার (দেয়াল ও সিলিং)', 'Plaster (walls and ceilings)')}</td><td className="num">{formatNumber(r.volumes.plasterArea + r.volumes.ceilingArea)} {unitName('m²', lang)}</td></tr>
            </tbody>
          </table>
          <p className="mt-1 text-[8pt] text-muted">{tr(
            `${r.volumes.concrete.column > 0 ? `কলাম মাপ অনুযায়ী ${formatNumber(r.volumes.concrete.column + removed.column)} ঘনমিটার; এর ${formatNumber(removed.column)} ঘনমিটার স্ল্যাবের ভেতরে, তাই স্ল্যাবে ধরা। বিমের ${formatNumber(removed.beam)} ঘনমিটারও স্ল্যাবে ধরা। ` : ''}দেয়াল পুরো ${formatNumber(r.volumes.wall + removed.wall)} ঘনমিটার থেকে দরজা-জানালার ${formatNumber(removed.openings)} এবং ${loadBearingWalls ? 'ব্যান্ড, লিন্টেল ও ছাদের' : 'স্ল্যাব, বিম ও লিন্টেলের'} জায়গার ${formatNumber(removed.wall - removed.openings)} ঘনমিটার বাদ।`,
            `${r.volumes.concrete.column > 0 ? `Columns are ${formatNumber(r.volumes.concrete.column + removed.column)} m³ by their sizes; ${formatNumber(removed.column)} m³ of that is inside the slabs and counted there. ${formatNumber(removed.beam)} m³ of the beams is counted in the slabs too. ` : ''}Walls are ${formatNumber(r.volumes.wall + removed.wall)} m³ in all, less ${formatNumber(removed.openings)} m³ for doors and windows and ${formatNumber(removed.wall - removed.openings)} m³ for ${loadBearingWalls ? 'the band, lintels and roof' : 'slabs, beams and lintels'}.`,
          )}</p>
        </Section>
        <Section id="working-days" n={num()} title={tr('কাজের দিন', 'Working days')} together>
          <table className="table">
            <thead><tr><th>{tr('কাজ', 'Task')}</th><th className="num">{tr('দিন', 'Days')}</th><th className="num">{tr('জনবল', 'Crew')}</th><th className="num">{tr('জন-দিন', 'Person-days')}</th></tr></thead>
            <tbody>{r.labour.rows.filter((x) => x.days > 0).map((x) => <tr key={x.task}><td>{TASKS[x.task][lang]}</td><td className="num">{x.days}</td><td className="num">{x.crew || '—'}</td><td className="num">{formatNumber(x.personDays)}</td></tr>)}</tbody>
            <tfoot><tr><td>{tr('মোট', 'Total')}</td><td className="num">{r.labour.totalDays}</td><td /><td className="num">{formatNumber(r.labour.totalPersonDays)}</td></tr>{r.labour.elapsedDays !== r.labour.totalDays && <tr><td>{tr('শুরু থেকে শেষ (কাজ একসাথে চলায়)', 'Start to finish (tasks overlap)')}</td><td className="num">{r.labour.elapsedDays}</td><td /><td /></tr>}</tfoot>
          </table>
          <p className="mt-1 text-xs text-muted">{tr('ওপরের মোট দিন কাজগুলো আলাদা করে যোগ করলে।', 'The total above adds the tasks up one by one.')} {tr(...scheduleText(inputs, r))}</p>
          {tooLong && <p className="text-xs font-semibold text-warn">{tr('জনবল, দৈনিক কাজ ও সময় ঠিকাদারের সাথে মিলিয়ে নিন। সময়সূচিটি বাস্তবসম্মত নাও হতে পারে।', 'Check the crews, their output and the time with the contractor. This schedule may not be realistic.')}</p>}
        </Section>
      </div>

      <Section id="timeline" n={num()} title={tr('কাজের ধাপ ও সময়', 'Timeline')} together>
        <table className="table">
          <thead><tr><th>{tr('ধাপ', 'Phase')}</th><th className="num">{tr('কাজের দিন', 'Days of work')}</th><th className="num">{tr('শুরু (দিন)', 'Starts (day)')}</th><th className="num">{tr('শেষ (দিন)', 'Ends (day)')}</th><th className="num">{tr('মাস (প্রায়)', 'Months (about)')}</th></tr></thead>
          <tbody>{phases.filter((x) => x.days > 0).map((x) => <tr key={x.id} data-days={x.days}><td>{t(phaseName(x.id, r))}</td><td className="num">{formatNumber(x.days)}</td><td className="num">{formatNumber(x.start)}</td><td className="num">{formatNumber(x.end)}</td><td className="num">{num1(x.months, 1)}</td></tr>)}</tbody>
          <tfoot><tr><td>{tr('শুরু থেকে শেষ', 'Start to finish')}</td><td /><td className="num">0</td><td className="num">{formatNumber(r.labour.elapsedDays)}</td><td className="num">{num1(monthsOf(r.labour.elapsedDays), 1)}</td></tr></tfoot>
        </table>
        <p className="mt-1 text-xs text-muted">{loadBearingWalls ? tr(
          `প্রতিটি ধাপের কাজের দিন কাজের হিসাবের টেবিলের সমান; পাশে কোন কর্মদিবসে শুরু ও শেষ। ধাপগুলো একটার পর একটা চলে, আর ছাদ ঢালাইয়ের পর কিউরিংয়ের দিনও ধরা। শুরু থেকে শেষ ${r.labour.elapsedDays} কর্মদিবস (সাপ্তাহিক ছুটিসহ প্রায় ${workingToCalendarDays(r.labour.elapsedDays)} দিন)। ঠিকাদারের সাথে মিলিয়ে নিন।`,
          `Each phase shows its days of work, the same as in the work table, and the working days on which it starts and ends. The phases run one after another, and the curing days after the roof is cast are counted. Start to finish is ${r.labour.elapsedDays} working days (about ${workingToCalendarDays(r.labour.elapsedDays)} days with weekly days off). Check it with the contractor.`,
        ) : tr(
          `প্রতিটি ধাপের কাজের দিন কাজের হিসাবের টেবিলের সমান; পাশে কোন কর্মদিবসে শুরু ও শেষ। ধাপগুলো তলা ধরে ধরে একসাথে চলে (কাঠামো ওঠার সময়েই নিচের তলায় গাঁথনি ও প্লাস্টার শুরু হয়), তাই সব ধাপের দিন যোগ করলে শুরু থেকে শেষের ${r.labour.elapsedDays} কর্মদিবসের (সাপ্তাহিক ছুটিসহ প্রায় ${workingToCalendarDays(r.labour.elapsedDays)} দিন) চেয়ে বেশি হয়। পানি, স্যানিটারি ও বিদ্যুতের কাজ প্লাস্টারের পাশাপাশি। ঠিকাদারের সাথে মিলিয়ে নিন।`,
          `Each phase shows its days of work, the same as in the work table, and the working days on which it starts and ends. The phases overlap floor by floor (brickwork and plaster start on the lower floors while the frame goes up), so their days add up to more than the ${r.labour.elapsedDays} working days from start to finish (about ${workingToCalendarDays(r.labour.elapsedDays)} days with weekly days off). Plumbing and electrical work runs alongside the plaster. Check it with the contractor.`,
        )}</p>
      </Section>

      <Section id="payment" n={num()} title={tr('কখন কত টাকা লাগবে', 'Payment schedule')} together>
        <table className="table">
          <thead><tr><th>{tr('ধাপ', 'Phase')}</th><th className="num">{tr('মালামাল', 'Materials')}</th><th className="num">{tr('শ্রমিক ও অন্যান্য কাজ', 'Labour and other work')}</th><th className="num">{tr('মোট', 'Total')}</th><th className="num">%</th></tr></thead>
          <tbody>{payments.map((x) => <tr key={x.id} data-payment={x.total}><td>{t(phaseName(x.id, r))}</td><td className="num">{money(x.materials)}</td><td className="num">{money(x.other)}</td><td className="num">{money(x.total)}</td><td className="num">{num1(x.pct, 1)}</td></tr>)}</tbody>
          <tfoot><tr><td>{tr('মোট', 'Total')}</td><td /><td /><td className="num" data-payment-total={Math.round(cost.total)}>{money(cost.total)}</td><td className="num">100</td></tr></tfoot>
        </table>
        <p className="mt-1 text-xs text-muted">{tr('টাকা যে ক্রমে লাগবে, সেই ক্রমে। প্রতিটি ধাপে তার মালামাল, শ্রমিক ও অন্যান্য কাজ। চুক্তি অনুযায়ী আসল কিস্তি আলাদা হতে পারে।', 'In the order the money is needed. Each phase has its materials, labour and other work. The real instalments follow the contract and can differ.')}</p>
      </Section>

      {/* The owner guide is for a building with a design and approval; not for a small room. */}
      {!short && (
      <Section id="owner-guide" n={num()} title={tr('মালিকের জন্য নির্দেশিকা', 'Owner’s guide')}>
        <p className="text-xs text-muted">{tr('সাধারণ পরামর্শ, প্রকৌশলীর সাথে মিলিয়ে নিন। কোনো নিশ্চয়তা নয়।', 'General advice, to be checked with the engineer. Nothing here is a promise.')}</p>
        <h3 className="mt-2 mb-1 font-semibold text-night">{tr('কাজের ক্রম', 'Order of work')}</h3>
        <ol className="list-decimal space-y-0.5 ps-5">{owner.order.map((x) => <li key={x.step.en}>{t(x.step)}{x.days !== null ? tr(` প্রায় ${x.days} কর্মদিবস।`, ` About ${x.days} working days.`) : ''}</li>)}</ol>
        <h3 className="mt-2 mb-1 font-semibold text-night">{tr('প্রতিটি ধাপে যা যাচাই করবেন', 'Checks at each stage')}</h3>
        <ul className="list-disc space-y-0.5 ps-5">{owner.checks.map((x) => <li key={x.en}>{t(x)}</li>)}</ul>
        <h3 className="mt-2 mb-1 font-semibold text-night">{tr('সাধারণ ভুল', 'Common mistakes')}</h3>
        <ul className="list-disc space-y-0.5 ps-5">{owner.mistakes.map((x) => <li key={x.en}>{t(x)}</li>)}</ul>
        <h3 className="mt-2 mb-1 font-semibold text-night">{tr('খরচ কমানোর উপায় (সুবিধা-অসুবিধাসহ)', 'Ways to save, with their trade-offs')}</h3>
        <ul className="list-disc space-y-0.5 ps-5">{owner.savings.map((x) => <li key={x.en}>{t(x)}</li>)}</ul>
      </Section>
      )}

      <Section id="checks" n={num()} title={tr('যাচাইয়ের হিসাব', 'How this was checked')}>
        <dl className="grid grid-cols-3 gap-x-5 gap-y-2">
          {checks.map(([name, value]) => <div key={name}><dt className="text-muted">{name}</dt><dd className="font-semibold">{value}</dd></div>)}
        </dl>
        <p className="mt-2 text-xs text-muted">{tr(
          `কংক্রিট প্রতি ঘনমিটারে ${LOADS.concrete} ও দেয়াল ${LOADS.brick} কিলোনিউটন (জাতীয় বিল্ডিং কোড ২০২০), ${loadWith[0]}সহ; নিচতলার মেঝে মাটিতে বসে, তাই বাদ। মানুষ ও আসবাব ${inputs.liveLoad}, ছাদে ${LOADS.liveRoof} এবং ফিনিশিং ${inputs.finishLoad} কিলোনিউটন/বর্গমিটার।${tankLoad(inputs) > 0 ? ' ফাউন্ডেশনে ছাদের পানির ট্যাংকও ধরা;' : ''} বাতাস ও ভূমিকম্প নেই, তাই আসল লোড আরও বেশি হতে পারে।`,
          `Concrete is taken as ${LOADS.concrete} kN/m³ and walls as ${LOADS.brick} kN/m³ (BNBC 2020), with ${loadWith[1]}; the ground-floor slab sits on the ground, so it is left out. ${inputs.liveLoad} kN/m² for people and furniture, ${LOADS.liveRoof} kN/m² on the roof and ${inputs.finishLoad} kN/m² for finishes.${tankLoad(inputs) > 0 ? ' The foundation also carries the roof water tank;' : ''} Wind and earthquakes are not included here, so the real load can be higher.`,
        )}</p>
        {part === 'building' && <div className="mt-3 break-inside-avoid"><h3 className="mb-1 font-semibold text-night">{tr('সাধারণ সীমার সাথে মিলিয়ে দেখা', 'Against the usual ranges')}</h3><SelfCheckTable inputs={inputs} result={r} print /></div>}
      </Section>

      <Section id="values" n={num()} title={tr('ব্যবহৃত মান', 'Values used')}>
        <div className="report-values columns-3 gap-4">
          {SECTIONS.map((s) => (
            <div key={s.id} className="mb-2">
              <h3 className="bg-sunken px-1.5 py-0.5 font-semibold">{s.name[lang]}</h3>
              <dl>
                {valueFields(s.fields, inputs, Boolean(soil)).map((f) => (
                  <div key={f.key} className="flex break-inside-avoid justify-between gap-3 border-b border-line px-1.5">
                    <dt>{shownField(f, inputs).label[lang]}</dt><dd className="shrink-0 text-right font-semibold">{f.key === 'openingArea' && inputs.openingArea === null
                      ? tr(`${formatNumber(openingsFromRooms(inputs))} বর্গমিটার (অটো)`, `${formatNumber(openingsFromRooms(inputs))} m² (auto)`)
                      : valueText(f, inputs, lang)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      </Section>

      {/* The disclaimer and the signatures print on one page, never the signatures alone (PDF check, 2026-12-20). */}
      <div className="break-inside-avoid">
        <Section id="disclaimer" n={num()} title={tr('সতর্কতা', 'Disclaimer')} together>
          <ul className="list-disc space-y-0.5 ps-5">
            <li>{tr('এটি আনুমানিক হিসাব, কাঠামোর নকশা নয়।', 'This is a rough estimate, not a structural design.')}</li>
            <li>{tr('লাইসেন্সপ্রাপ্ত কাঠামো প্রকৌশলীকে নকশা করে সই করতে হবে।', 'A licensed structural engineer must design and sign the building.')}</li>
            <li>{tr('কাজ শুরুর আগে রাজউক বা স্থানীয় কর্তৃপক্ষের অনুমোদন লাগবে।', 'RAJUK or the local authority must approve it before work starts.')}</li>
            <li>{tr('দাম বদলায়।', 'Prices change.')}</li>
            <li>{tr('আসল পরিমাণ ১০–১৫% কম-বেশি হতে পারে।', 'Quantities can differ by 10–15%.')}</li>
          </ul>
        </Section>

        <section data-section="signatures">
        <div className="mt-5 grid break-inside-avoid grid-cols-2 gap-10">
          {[[tr('যিনি তৈরি করেছেন', 'Prepared by'), tr('নাম, সই ও তারিখ', 'Name, signature and date')],
            [tr('কাঠামো প্রকৌশলীর যাচাই', 'Checked by the structural engineer'), tr('নাম, লাইসেন্স নম্বর, সই ও তারিখ', 'Name, licence number, signature and date')]].map(([who, what]) => (
              <div key={who} className="rounded-lg border border-line px-4 pt-3 pb-2"><p className="font-semibold text-night">{who}</p><div className="mt-9 border-t border-dashed border-muted pt-1 text-xs text-muted">{what}</div></div>
          ))}
        </div>
        </section>
      </div>
    </article>
  );
}
