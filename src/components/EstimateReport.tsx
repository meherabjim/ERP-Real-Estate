/** The printed estimate (and its PDF). It has its own layout, so buttons, closed boxes and empty space are never printed. */
import { useEffect, type ReactNode } from 'react';
import { useApp } from '../context/App';
import { bricksPerM3, partEstimate, type CostPart, type PartOptions, openingsFromRooms, scheduleWarnings, type Inputs, type Result } from '../estimator/calc';
import { SECTIONS, shownField, unitName } from '../estimator/fields';
import { brickCheck, floorLoad, ownWeight, pileCheck, pileValueKn, type Capacity } from '../estimator/strict';
import { foundationFloorsOf } from '../estimator/design';
import { boughtAmount, engineerText, partLines, partNote, partTitle } from './CostPart';
import { sourceOf } from '../estimator/design';
import { PilingTables } from './PilingEstimate';
import { SiteGuideList } from './SiteGuide';
import type { SoilFacts } from '../estimator/siteGuide';
import { MaterialsTable } from './MaterialsByPart';
import { SelfCheckTable } from './SelfCheck';
import { costName, elementIds, ELEMENTS, flatShare, localAmount, materialIds, MATERIALS, notIncluded, scheduleText, scopeText, TASKS, valueFields, valueText, wholeCost, wholeMoney } from '../estimator/tables';
import { BarDesignTables } from './BarDesign';
import { OtherWorksTable } from './OtherWorks';
import { useCompany } from '../lib/company';
import { serviceWarnings, wallWarnings } from '../estimator/works';
import { coverageText, farText, landText } from '../estimator/inputs';
import { formatDate, formatNumber, today } from '../lib/format';

function Section({ n, title, children, together = false, newPage = false }: { n: number; title: string; children: ReactNode; together?: boolean; newPage?: boolean }) {
  return (
    <section className={`mt-4 ${together ? 'break-inside-avoid' : ''} ${newPage ? 'break-before-page' : ''}`}>
      <h2 className="report-heading mb-2.5 flex items-center gap-2.5 font-bold text-ink">
        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-night text-[8.5pt] text-white">{n}</span>{title}
      </h2>
      {children}
    </section>
  );
}

export default function EstimateReport({ title, refNo, project, soil, valid, inputs, result: r, capacity, part = 'building', built = 1, partOptions = {}, guide, roomPlan = null, soilWarnings = [] }: {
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
  /** What the soil report should warn about (soil/design.ts soilFlags). */
  soilWarnings?: [string, string][];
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
  /** With a part, its own section comes first and the others move down by one. The piling estimate adds one more. */
  const o = p ? 1 : 0;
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
  const buildingBoxes: [string, string][] = [
    [tr('নির্মিত এলাকা', 'Built-up area'), `${formatNumber(r.volumes.area.sqft)} ${tr('বর্গফুট', 'sq ft')}`],
    [tr('নির্মিত এলাকার প্রতি বর্গফুটে', 'Per sq ft of built-up area'), wholeMoney(cost.perSqft)],
    [tr('কার্পেট এরিয়ার প্রতি বর্গফুটে', 'Per sq ft of carpet area'), cost.perCarpetSqft === null ? tr('দেওয়া হয়নি', 'Not entered') : wholeMoney(cost.perCarpetSqft)],
    [tr('শুরু থেকে শেষ', 'Start to finish'), tr(`${r.labour.elapsedDays} কর্মদিবস`, `${r.labour.elapsedDays} working days`)],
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

  return (
    <article className="print-only estimate-report">
      {/* The estimate's own page header. With it, browsers leave out their own date, time and address. */}
      <style>{`@media print { @page { @top-left { content: ${JSON.stringify(title)}; } @top-right { content: ${JSON.stringify(formatDate(today()))}; } } }`}</style>
      <header className="report-band flex items-stretch justify-between gap-6 overflow-hidden rounded-lg bg-night text-white">
        <div className="min-w-0 py-4 pr-2 pl-6">
          <p className="text-[8.5pt] font-semibold tracking-[0.12em] text-gold uppercase">{company.name} · {tr('প্রাথমিক এস্টিমেট', 'Preliminary estimate')}</p>
          <h1 className="mt-1 text-[20pt] leading-tight font-bold">{title}</h1>
          <p className="mt-1 text-white/80">{[project, soil || tr('মাটির রিপোর্ট বেছে নেওয়া হয়নি', 'No soil report selected')].filter(Boolean).join(' · ')}</p>
        </div>
        <dl className="grid shrink-0 content-center gap-1 bg-white/8 px-5 py-4 text-right text-[8.5pt]">
          {refNo && <div><dt className="text-white/60">{tr('নম্বর', 'Reference')}</dt><dd className="font-semibold">{refNo}</dd></div>}
          <div><dt className="text-white/60">{tr('তারিখ', 'Date')}</dt><dd className="font-semibold">{formatDate(today())}</dd></div>
          {landText(inputs) && <div><dt className="text-white/60">{tr('জমি', 'Land')}</dt><dd className="font-semibold">{tr(...landText(inputs)!)}</dd></div>}
          <div><dt className="text-white/60">{tr('ভবন', 'Building')}</dt><dd className="font-semibold">{tr(`${inputs.floors} তলা`, inputs.floors === 1 ? '1 floor' : `${inputs.floors} floors`)}</dd></div>
        </dl>
      </header>

      {!valid && <p className="mt-3 border border-bad p-2 font-semibold text-bad">{tr('কিছু মান ঠিক নেই, তাই শেষ সঠিক হিসাবটি ছাপা হয়েছে।', 'Some values are not valid, so the last correct result is printed.')}</p>}
      <div className="mt-4 grid break-inside-avoid grid-cols-[1.25fr_1fr] gap-3">
        <div className="rounded-lg border border-[#c9d6e8] bg-[#f6f8fc] p-4">
          <p className="text-[8.5pt] font-semibold text-muted">{p && part !== 'building' ? partTitle(part, inputs, built, tr) : costName(r, lang, source)}</p>
          <p className="mt-1 text-[24pt] leading-none font-bold text-night">{wholeMoney(p ? p.total : cost.total)}</p>
          {scopeText(inputs, lang) && <p className="mt-2 text-[8.5pt] font-semibold text-night">{scopeText(inputs, lang)}</p>}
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
        {farText(inputs)?.high && <p className="font-semibold text-bad">{tr(...farText(inputs)!.text)}</p>}
        {roomPlan && <p>{tr(roomPlan[0], roomPlan[1])}</p>}
        {[...serviceWarnings(inputs), ...wallWarnings(inputs)].map((w) => <p key={w.en} className="font-semibold text-bad">{w[lang]}</p>)}
        {soilWarnings.map((w) => <p key={w[1]} className="font-semibold text-bad">{tr(w[0], w[1])}</p>)}
        {source === 'none' && (
          <p className="font-semibold text-bad">{tr('মোট খরচ অসম্পূর্ণ: কোনো ফাউন্ডেশন ধরা যায়নি, কারণ ধরে নেওয়া পাইলও ভবনের নিচে ধরে না। মাটির রিপোর্ট ও প্রকৌশলীর নকশা লাগবে। ফ্ল্যাট ও তলার ভাগেও ফাউন্ডেশন নেই।', 'The total is incomplete: no foundation could be counted, as even assumed piles do not fit under the building. A soil report and an engineer’s design are needed. The flat and floor shares leave it out too.')}</p>
        )}
        {source === 'assumedPiles' && (
          <p className="font-semibold text-bad">{tr('পাইল: আনুমানিক, মাটির রিপোর্ট লাগবে। পাইলের হিসাব মাটি পরীক্ষা ছাড়া, ধরে নেওয়া মাটিতে (অ্যাপের দুটি নমুনা মাটির রিপোর্টের SPT, যেটায় কম আসে)। মাটি পরীক্ষার পরে পাইলের সংখ্যা ও দৈর্ঘ্য বদলাবে।', 'Piles: approximate, soil report needed. The piles are worked out without a soil test, on an assumed soil (the SPT readings of the app’s two sample soil reports, the lower of the two). Their number and length will change after a soil test.')}</p>
        )}
      </div>

      {p && part !== 'building' && (
        <Section n={1} title={partTitle(part, inputs, built, tr)} together>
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
          {p.add?.needsEngineer && <p className="mt-1 font-semibold text-bad">{tr('প্রকৌশলীর যাচাই লাগবে: ', 'Needs engineer check: ')}{engineerText(p, inputs, tr)}</p>}
          <p className="mt-1 text-[8pt] text-muted">{partNote(part, inputs, tr)}{p.days ? ` ${tr(`প্রায় ${p.days} কর্মদিবস।`, `About ${p.days} working days.`)}` : ''}</p>
          <p className="mt-2 font-semibold">{tr('নিচের হিসাব পুরো ভবনের।', 'The sections below are for the whole building.')}</p>
        </Section>
      )}

      <Section n={1 + o} title={tr('মালামাল ও খরচ', 'Materials and cost')}>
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
            <tr><td colSpan={3}>{tr('পাইলিং কাজ', 'Piling work')}</td><td className="num">{cost.pileRateMissing ? <b className="text-bad">{tr('দর নেই', 'No rate')}</b> : wholeMoney(cost.pilingWork)}</td></tr>
            <tr><td colSpan={3}>{tr('অন্যান্য কাজ ও ফিনিশিং (নিচে আলাদা)', 'Other work and finishes (listed below)')}</td><td className="num">{wholeMoney(cost.works.total)}</td></tr>
            {cost.piles > 0 && <tr className="text-muted"><td colSpan={3} className="italic">{tr('ওপরের খরচের মধ্যে পাইল (মালামাল, শ্রমিক ও পাইলিং)', 'Included above: piles (materials, labour and piling)')}</td><td className="num italic">{wholeMoney(cost.piles)}</td></tr>}
          </tbody>
          <tfoot><tr><td colSpan={3}>{costName(r, lang, source)}</td><td className="num">{wholeMoney(cost.total)}</td></tr></tfoot>
        </table>
        <p className="mt-1 text-xs text-muted">{tr(
          `রডে ${inputs.wasteSteel}% ও বাকিতে ${inputs.waste}% অপচয় ধরা আছে; সিমেন্ট, ইট ও রড পূর্ণ সংখ্যায়। হিসাবে পুরো দশমিক ধরা হয়, তাই ছাপা পরিমাণ × দরের সাথে কয়েক টাকার পার্থক্য হতে পারে। মূল কাঠামো ${wholeMoney(cost.shell)}, ভেতরের কাজ (টাইলস, রং, দরজা-জানালা, স্যানিটারি, বিদ্যুৎ) ${wholeMoney(cost.interior)}।`,
          `Includes ${inputs.wasteSteel}% waste on steel and ${inputs.waste}% on the rest, with cement, bricks and steel rounded up. Costs use unrounded quantities, so they can differ by a few taka from the printed quantity × rate. Building shell ${wholeMoney(cost.shell)}; interior (tiles, paint, doors and windows, sanitary, electrical) ${wholeMoney(cost.interior)}.`,
        )}</p>
        {cost.labourNotRepeated > 0 && <p className="text-xs text-muted">{tr(`পাইলিংয়ের দরে মজুরি আছে, তাই পাইলের মালামালের ওপর ${wholeMoney(cost.labourNotRepeated)} শ্রমিক খরচ আবার যোগ হয়নি।`, `The piling rate includes labour, so ${wholeMoney(cost.labourNotRepeated)} of labour on pile materials is not added again.`)}</p>}
        <h3 className="mt-3 mb-1 font-semibold text-night">{tr('অন্যান্য কাজ ও ফিনিশিং', 'Other work and finishes')}</h3>
        <OtherWorksTable result={r} />
        <p className="mt-1 text-xs text-muted">{tr('এই দরে শ্রমিকসহ পুরো কাজ ধরা, তাই শ্রমিকের হার এখানে আবার যোগ হয়নি।', 'These rates include the labour, so the labour percentage is not added to them.')}</p>
        <p className="mt-2 break-inside-avoid"><b>{tr('এই খরচে যা নেই', 'Not included in this cost')}:</b> {notIncluded(r, lang, source)}</p>
      </Section>

      <Section n={2 + o} title={tr('রডের নকশা ও পাথর-খোয়া', 'Bar design, stone and brick chips')}>
        <BarDesignTables inputs={inputs} result={r} print />
      </Section>

      <Section n={3 + o} title={tr('কোন কাজে কত মালামাল', 'Materials for each part')}>
        <MaterialsTable inputs={inputs} result={r} />
        <p className="mt-1 text-xs text-muted">{tr(`${inputs.waste}% অপচয়সহ (রডে ${inputs.wasteSteel}%)। সিমেন্ট, ইট ও রড পূর্ণ সংখ্যায়, আর সব কাজ মিলে ঠিক মোট সারির সমান।`, `With ${inputs.waste}% waste (${inputs.wasteSteel}% on steel). Cement, bricks and steel are whole numbers, and the parts add up exactly to the total row.`)}</p>
      </Section>

      {pl > 0 && (
        <Section n={4 + o} title={tr('পাইলিংয়ের হিসাব', 'Piling estimate')}>
          <PilingTables inputs={inputs} result={r} print />
        </Section>
      )}

      {guide && (
        <Section n={4 + o + pl} title={tr('মিস্ত্রির জন্য নির্দেশনা', 'Guide for the site')}>
          <SiteGuideList inputs={inputs} result={r} perPileKn={guide.perPileKn} fromReport={guide.fromReport} soil={guide.soil} print />
        </Section>
      )}

      <div className="grid grid-cols-2 items-start gap-5">
        <Section n={5 + o + pl} title={tr('আয়তন (অপচয় ছাড়া)', 'Volumes (before waste)')} together>
          <table className="table">
            <tbody>
              {elementIds.map((id) => <tr key={id}><td>{ELEMENTS[id][lang]}</td><td className="num">{formatNumber(r.volumes.concrete[id])} {m3}</td></tr>)}
              <tr className="font-semibold"><td>{tr('মোট কংক্রিট', 'Total concrete')}</td><td className="num">{formatNumber(r.volumes.concreteTotal)} {m3}</td></tr>
              <tr><td>{tr('লিন কংক্রিট', 'Lean concrete')}</td><td className="num">{formatNumber(r.quantities.lean)} {m3}</td></tr>
              <tr><td>{tr('দেয়াল (প্যারাপেটসহ)', 'Walls (with the parapet)')}</td><td className="num">{formatNumber(r.volumes.wall + r.volumes.parapet)} {m3}</td></tr>
              <tr><td>{tr('গাঁথনির মসলা (ভেজা)', 'Mortar (wet)')}</td><td className="num">{formatNumber(r.volumes.mortar)} {m3}</td></tr>
              <tr><td>{tr('প্লাস্টার (দেয়াল ও সিলিং)', 'Plaster (walls and ceilings)')}</td><td className="num">{formatNumber(r.volumes.plasterArea + r.volumes.ceilingArea)} {unitName('m²', lang)}</td></tr>
            </tbody>
          </table>
          <p className="mt-1 text-[8pt] text-muted">{tr(
            `কলাম মাপ অনুযায়ী ${formatNumber(r.volumes.concrete.column + removed.column)} ঘনমিটার; এর ${formatNumber(removed.column)} ঘনমিটার স্ল্যাবের ভেতরে, তাই স্ল্যাবে ধরা। বিমের ${formatNumber(removed.beam)} ঘনমিটারও স্ল্যাবে ধরা। দেয়াল পুরো ${formatNumber(r.volumes.wall + removed.wall)} ঘনমিটার থেকে দরজা-জানালার ${formatNumber(removed.openings)} এবং স্ল্যাব ও বিমের নিচের ${formatNumber(removed.wall - removed.openings)} ঘনমিটার বাদ।`,
            `Columns are ${formatNumber(r.volumes.concrete.column + removed.column)} m³ by their sizes; ${formatNumber(removed.column)} m³ of that is inside the slabs and counted there. ${formatNumber(removed.beam)} m³ of the beams is counted in the slabs too. Walls are ${formatNumber(r.volumes.wall + removed.wall)} m³ in all, less ${formatNumber(removed.openings)} m³ for doors and windows and ${formatNumber(removed.wall - removed.openings)} m³ for slabs and beams.`,
          )}</p>
        </Section>
        <Section n={6 + o + pl} title={tr('কাজের দিন', 'Working days')} together>
          <table className="table">
            <thead><tr><th>{tr('কাজ', 'Task')}</th><th className="num">{tr('দিন', 'Days')}</th><th className="num">{tr('জনবল', 'Crew')}</th><th className="num">{tr('জন-দিন', 'Person-days')}</th></tr></thead>
            <tbody>{r.labour.rows.map((x) => <tr key={x.task}><td>{TASKS[x.task][lang]}</td><td className="num">{x.days}</td><td className="num">{x.crew}</td><td className="num">{formatNumber(x.personDays)}</td></tr>)}</tbody>
            <tfoot><tr><td>{tr('মোট', 'Total')}</td><td className="num">{r.labour.totalDays}</td><td /><td className="num">{formatNumber(r.labour.totalPersonDays)}</td></tr></tfoot>
          </table>
          <p className="mt-1 text-xs text-muted">{tr('ওপরের মোট দিন কাজগুলো আলাদা করে যোগ করলে।', 'The total above adds the tasks up one by one.')} {tr(...scheduleText(inputs, r))}</p>
          {tooLong && <p className="text-xs font-semibold text-warn">{tr('জনবল, দৈনিক কাজ ও সময় ঠিকাদারের সাথে মিলিয়ে নিন। সময়সূচিটি বাস্তবসম্মত নাও হতে পারে।', 'Check the crews, their output and the time with the contractor. This schedule may not be realistic.')}</p>}
        </Section>
      </div>

      {!p && (
      <Section n={7 + pl} title={tr('কোন খাতে কত খরচ', 'Where the money goes')} together>
        <ul className="report-money grid grid-flow-col gap-x-8 gap-y-1" style={{ gridTemplateRows: `repeat(${Math.ceil((materialIds.length + 1 + (cost.pilingWork > 0 ? 1 : 0) + (cost.works.total > 0 ? 1 : 0)) / 2)}, auto)` }}>
          {[...materialIds.map((id) => [MATERIALS[id].name[lang], cost.byMaterial[id]] as const),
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
        <p className="mt-1.5 text-xs text-muted">{tr(`মালামালে ${inputs.waste}% (রডে ${inputs.wasteSteel}%) অপচয় ধরা আছে। পাইলের ${wholeMoney(cost.piles)} ওপরের খাতগুলোর ভেতরেই আছে।`, `Includes ${inputs.waste}% waste on materials (${inputs.wasteSteel}% on steel). The ${wholeMoney(cost.piles)} for the piles is inside the items above.`)}</p>
      </Section>
      )}

      <Section n={8 + pl} title={tr('যাচাইয়ের হিসাব', 'How this was checked')}>
        <dl className="grid grid-cols-3 gap-x-5 gap-y-2">
          {checks.map(([name, value]) => <div key={name}><dt className="text-muted">{name}</dt><dd className="font-semibold">{value}</dd></div>)}
        </dl>
        <p className="mt-2 text-xs text-muted">{tr(
          `কংক্রিট প্রতি ঘনমিটারে 24 ও দেয়াল 18 কিলোনিউটন (অনুমান), সিঁড়ি, লিফটের দেয়াল ও প্যারাপেটসহ; নিচতলার মেঝে মাটিতে বসে, তাই বাদ। মানুষ ও আসবাব ${inputs.liveLoad} এবং ফিনিশিং ${inputs.finishLoad} কিলোনিউটন/বর্গমিটার (অনুমান)। পানির ট্যাংক, বাতাস ও ভূমিকম্পের লোড নেই, তাই আসল লোড আরও বেশি হবে।`,
          `Concrete is taken as 24 kN/m³ and walls as 18 kN/m³ (assumed), with the stairs, lift walls and parapet; the ground-floor slab sits on the ground, so it is left out. ${inputs.liveLoad} kN/m² for people and furniture and ${inputs.finishLoad} kN/m² for finishes (assumed). Water tanks, wind and earthquakes are not included, so the real load is higher.`,
        )}</p>
        {part === 'building' && <div className="mt-3 break-inside-avoid"><h3 className="mb-1 font-semibold text-night">{tr('সাধারণ সীমার সাথে মিলিয়ে দেখা', 'Against the usual ranges')}</h3><SelfCheckTable inputs={inputs} result={r} print /></div>}
      </Section>

      <Section n={9 + pl} title={tr('ব্যবহৃত মান', 'Values used')}>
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

      <div className="mt-5 grid break-inside-avoid grid-cols-2 gap-10">
        {[[tr('যিনি তৈরি করেছেন', 'Prepared by'), tr('নাম, সই ও তারিখ', 'Name, signature and date')],
          [tr('কাঠামো প্রকৌশলীর যাচাই', 'Checked by the structural engineer'), tr('নাম, লাইসেন্স নম্বর, সই ও তারিখ', 'Name, licence number, signature and date')]].map(([who, what]) => (
            <div key={who} className="rounded-lg border border-line px-4 pt-3 pb-2"><p className="font-semibold text-night">{who}</p><div className="mt-9 border-t border-dashed border-muted pt-1 text-xs text-muted">{what}</div></div>
        ))}
      </div>
    </article>
  );
}
