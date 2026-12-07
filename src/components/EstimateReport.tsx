/** The printed estimate (and its PDF). It has its own layout, so buttons, closed boxes and empty space are never printed. */
import { useEffect, type ReactNode } from 'react';
import { useApp } from '../context/App';
import { bricksPerM3, partEstimate, type CostPart, openingsFromRooms, scheduleWarnings, workingToCalendarDays, type Inputs, type Result } from '../estimator/calc';
import { SECTIONS, unitName } from '../estimator/fields';
import { HELP, WHO } from '../estimator/help';
import type { InfoItem } from '../estimator/inputs';
import { brickCheck, floorLoad, ownWeight, pileCheck, type Capacity, type Issue } from '../estimator/strict';
import { boughtAmount, partNote, partTitle } from './CostPart';
import { PilingTables } from './PilingEstimate';
import { MaterialsTable } from './MaterialsByPart';
import { costName, elementIds, ELEMENTS, inputText, materialIds, MATERIALS, NOT_INCLUDED, TASKS, wholeCost, wholeMoney } from '../estimator/tables';
import { useCompany } from '../lib/company';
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

export default function EstimateReport({ title, refNo, saved, project, soil, valid, inputs, result: r, issues, info, capacity, part = 'building', built = 1 }: {
  title: string; refNo: string; saved: boolean; project: string; soil: string; valid: boolean; inputs: Inputs; result: Result;
  issues: Issue[]; info: InfoItem[]; capacity: Capacity | null;
  /** The part chosen on the screen. Its cost comes first, before the whole building. */
  part?: CostPart; built?: number;
}) {
  const { tr, lang } = useApp();
  const company = useCompany();
  const cost = wholeCost(r);
  const m3 = unitName('m³', lang);
  const kn = unitName('kN', lang);
  const whole = (n: number) => formatNumber(Math.round(n));
  const piles = pileCheck(inputs, r, capacity);
  const stops = issues.filter((x) => x.level === 'stop').length;
  const problems = issues.filter((x) => x.level !== 'note');
  const notes = issues.filter((x) => x.level === 'note');
  const pending = new Set(info.map((x) => x.field.key));
  const { removed } = r.volumes;
  const p = part === 'building' ? null : partEstimate(inputs, part, built);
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

  const buildingBoxes: [string, string][] = [
    [tr('নির্মিত এলাকা', 'Built-up area'), `${formatNumber(r.volumes.area.sqft)} ${tr('বর্গফুট', 'sq ft')}`],
    [tr('নির্মিত এলাকার প্রতি বর্গফুটে', 'Per sq ft of built-up area'), wholeMoney(cost.perSqft)],
    [tr('কার্পেট এরিয়ার প্রতি বর্গফুটে', 'Per sq ft of carpet area'), cost.perCarpetSqft === null ? tr('দেওয়া হয়নি', 'Not entered') : wholeMoney(cost.perCarpetSqft)],
    [tr('শুরু থেকে শেষ', 'Start to finish'), tr(`${r.labour.elapsedDays} কর্মদিবস`, `${r.labour.elapsedDays} working days`)],
  ];
  const main: [string, string][] = p ? [
    [part === 'flat' ? tr('ফ্ল্যাটের আয়তন', 'Area of the flat') : tr('নির্মিত এলাকা', 'Built-up area'), `${formatNumber(p.sqft)} ${tr('বর্গফুট', 'sq ft')}`],
    [tr('প্রতি বর্গফুটে', 'Per sq ft'), p.sqft > 0 ? wholeMoney(p.total / p.sqft) : '—'],
    [tr('পুরো ভবনের খরচ', 'Whole building'), wholeMoney(cost.total)],
    [tr('কাজের সময়', 'Time'), p.days ? tr(`প্রায় ${p.days} কর্মদিবস`, `About ${p.days} working days`) : tr(`পুরো ভবন ${r.labour.elapsedDays} কর্মদিবস`, `Whole building ${r.labour.elapsedDays} working days`)],
  ] : buildingBoxes;
  const checks: [string, string][] = [
    [tr('কংক্রিট ও দেয়ালের ওজন (পাইল ছাড়া)', 'Weight of concrete and walls, without piles'), `${whole(ownWeight(r))} ${kn}`],
    [tr('মানুষ, আসবাব ও ফিনিশিং (অনুমান)', 'People, furniture and finishes (assumed)'), `${whole(floorLoad(inputs, r))} ${kn}`],
    [tr('প্রকৌশলীর দেওয়া মোট লোড', 'Total load from the engineer'), inputs.buildingLoad === null ? tr('দেওয়া হয়নি', 'Not entered') : `${whole(inputs.buildingLoad)} ${kn}`],
    [tr('যাচাইয়ে ধরা লোড', 'Load used for this check'), `${whole(piles.load)} ${kn}`],
    [tr('প্রতি পাইলের কড়া মান', 'Strict value per pile'), capacity?.complete ? `${formatNumber(capacity.strict_kn!)} ${kn}` : tr('জানা নেই', 'Not known')],
    ...(capacity?.complete ? [
      [tr('রিপোর্টের সবচেয়ে কম মানের বোরহোল', 'Weakest borehole in the report'), `${capacity.lowest_borehole ?? '—'}: ${formatNumber(capacity.design_kn!)} ${kn}`] as [string, string],
      [tr('নিরাপত্তা গুণক ও লোড টেস্ট', 'Safety factor and load test'), `FS ${capacity.fs_stated ?? capacity.fs_used}${capacity.load_tested ? '' : tr('; লোড টেস্ট নেই, তাই 50%', '; no load test, so 50%')}`] as [string, string],
      [tr('পাইল লাগবে', 'Piles needed'), tr(`কমপক্ষে ${piles.atLeast}টি; এস্টিমেটে ${inputs.pileCount}টি`, `at least ${piles.atLeast}; the estimate has ${inputs.pileCount}`)] as [string, string],
    ] : []),
    [tr('1 ঘনমিটার দেয়ালে', 'In 1 m³ of wall'), tr(
      `${whole(bricksPerM3(inputs))}টি ইট; ইট ও মসলা মিলে ${brickCheck(inputs).filled.toFixed(2)} ${m3}`,
      `${whole(bricksPerM3(inputs))} bricks; bricks and mortar fill ${brickCheck(inputs).filled.toFixed(2)} ${m3}`)],
  ];
  const tooLong = scheduleWarnings(r.labour).length > 0;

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
          <div><dt className="text-white/60">{tr('ভবন', 'Building')}</dt><dd className="font-semibold">{tr(`${inputs.floors} তলা`, inputs.floors === 1 ? '1 floor' : `${inputs.floors} floors`)}</dd></div>
          {!saved && <dd className="mt-1 rounded bg-bad px-2 py-0.5 text-center font-semibold text-white">{tr('সেভ করা হয়নি', 'Not saved')}</dd>}
        </dl>
      </header>

      {!valid && <p className="mt-3 border border-bad p-2 font-semibold text-bad">{tr('কিছু মান ঠিক নেই, তাই শেষ সঠিক হিসাবটি ছাপা হয়েছে।', 'Some values are not valid, so the last correct result is printed.')}</p>}
      <div className="mt-4 grid break-inside-avoid grid-cols-[1.25fr_1fr] gap-3">
        <div className="rounded-lg border border-[#c9d6e8] bg-[#f6f8fc] p-4">
          <p className="text-[8.5pt] font-semibold text-muted">{p && part !== 'building' ? partTitle(part, inputs, built, tr) : costName(r, lang)}</p>
          <p className="mt-1 text-[24pt] leading-none font-bold text-night">{wholeMoney(p ? p.total : cost.total)}</p>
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
        {info.some((x) => x.field.design) && <p>{tr(`${inputs.pileCount}টি পাইলসহ পাইল ও ফাউন্ডেশনের কিছু মান নিশ্চিত নয়। এগুলো কাঠামো প্রকৌশলীর নকশা থেকে নিতে হবে।`, `Some pile and foundation values, such as the ${inputs.pileCount} piles, are not confirmed. They must come from the structural engineer’s design.`)}</p>}
        {inputs.floors > 1 && <p>{tr('একাধিক তলা হলে পাইল, পাইল ক্যাপ, কলাম ও বিমের মাপ বদলাতে পারে। অ্যাপ এসব মাপ নিজে ঠিক করে না।', 'With more than one floor, the piles, pile caps, columns and beams may need other sizes. The app does not work these out.')}</p>}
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
            </tbody>
            <tfoot><tr><td colSpan={3}>{tr('মোট', 'Total')}</td><td className="num">{wholeMoney(p.total)}</td></tr></tfoot>
          </table>
          <p className="mt-1 text-[8pt] text-muted">{partNote(part, inputs, tr)}{part === 'addFloors' ? ` ${tr(`আগের ${built} তলার পাইল, কলাম ও ছাদ মোট ${inputs.floors} তলার ভার নিতে পারবে কি না, কাজ শুরুর আগে কাঠামো প্রকৌশলীকে দিয়ে যাচাই করাতে হবে।`, `Before any work, a structural engineer must check that the piles, columns and roof of the built floors can carry ${inputs.floors} floors in all.`)}` : ''}{p.days ? ` ${tr(`প্রায় ${p.days} কর্মদিবস।`, `About ${p.days} working days.`)}` : ''}</p>
          <p className="mt-2 font-semibold">{tr('নিচের হিসাব পুরো ভবনের।', 'The sections below are for the whole building.')}</p>
        </Section>
      )}

      <Section n={1 + o} title={tr('মালামাল ও খরচ', 'Materials and cost')}>
        <table className="table">
          <thead><tr><th>{tr('খাত', 'Item')}</th><th className="num">{tr('পরিমাণ', 'Quantity')}</th><th className="num">{tr('দর', 'Rate')}</th><th className="num">{tr('খরচ', 'Cost')}</th></tr></thead>
          <tbody>
            {materialIds.map((id) => (
              <tr key={id}>
                <td>{MATERIALS[id].name[lang]}</td><td className="num">{formatNumber(Number(r.quantities.total[id].toFixed(2)))} {unitName(MATERIALS[id].unit, lang)}</td>
                <td className="num">{formatNumber(cost.rates[id])}</td><td className="num">{wholeMoney(cost.byMaterial[id])}</td>
              </tr>
            ))}
            <tr className="font-semibold"><td colSpan={3}>{tr('মোট মালামাল', 'Total materials')}</td><td className="num">{wholeMoney(cost.materials)}</td></tr>
            <tr><td colSpan={3}>{tr('শ্রমিক ও অন্যান্য', 'Labour and other')} ({inputs.labourPct}%{cost.labourByTask.some((t) => t.own) && tr(', কিছু কাজে আলাদা হার', ', with separate rates for some work')})</td><td className="num">{wholeMoney(cost.labour)}</td></tr>
            <tr><td colSpan={3}>{tr('পাইলিং কাজ', 'Piling work')}</td><td className="num">{cost.pileRateMissing ? <b className="text-bad">{tr('দর নেই', 'No rate')}</b> : wholeMoney(cost.pilingWork)}</td></tr>
            {cost.piles > 0 && <tr className="text-muted"><td colSpan={3} className="italic">{tr('ওপরের খরচের মধ্যে পাইল (মালামাল, শ্রমিক ও পাইলিং)', 'Included above: piles (materials, labour and piling)')}</td><td className="num italic">{wholeMoney(cost.piles)}</td></tr>}
          </tbody>
          <tfoot><tr><td colSpan={3}>{costName(r, lang)}</td><td className="num">{wholeMoney(cost.total)}</td></tr></tfoot>
        </table>
        <p className="mt-1 text-xs text-muted">{tr(
          `${inputs.waste}% অপচয় ধরা আছে; সিমেন্ট ও ইট পূর্ণ সংখ্যায়। হিসাবে পুরো দশমিক ধরা হয়, তাই ছাপা পরিমাণ × দরের সাথে কয়েক টাকার পার্থক্য হতে পারে। মূল কাঠামো ${wholeMoney(cost.shell)}, ভেতরের কাজ (শুধু টাইলস) ${wholeMoney(cost.interior)}।`,
          `Includes ${inputs.waste}% waste, with cement and bricks rounded up. Costs use unrounded quantities, so they can differ by a few taka from the printed quantity × rate. Building shell ${wholeMoney(cost.shell)}; interior (tiles only) ${wholeMoney(cost.interior)}.`,
        )}</p>
        {cost.labourNotRepeated > 0 && <p className="text-xs text-muted">{tr(`পাইলিংয়ের দরে মজুরি আছে, তাই পাইলের মালামালের ওপর ${wholeMoney(cost.labourNotRepeated)} শ্রমিক খরচ আবার যোগ হয়নি।`, `The piling rate includes labour, so ${wholeMoney(cost.labourNotRepeated)} of labour on pile materials is not added again.`)}</p>}
        <p className="mt-2 break-inside-avoid"><b>{tr('এই খরচে যা নেই', 'Not included in this cost')}:</b> {NOT_INCLUDED[lang]}</p>
      </Section>

      <Section n={2 + o} title={tr('কোন কাজে কত মালামাল', 'Materials for each part')}>
        <MaterialsTable inputs={inputs} result={r} />
        <p className="mt-1 text-xs text-muted">{tr(`${inputs.waste}% অপচয়সহ। মোট সারিতে সিমেন্ট ও ইট পূর্ণ সংখ্যায়।`, `With ${inputs.waste}% waste. The total row rounds cement and bricks up.`)}</p>
      </Section>

      {pl > 0 && (
        <Section n={3 + o} title={tr('পাইলিংয়ের হিসাব', 'Piling estimate')}>
          <PilingTables inputs={inputs} result={r} print />
        </Section>
      )}

      <Section n={3 + o + pl} title={stops
        ? tr(`নির্মাণের আগে যা লাগবে: ${stops}টি জরুরি, ${problems.length - stops}টি যাচাই`, `Needed before construction: ${stops} must be solved, ${problems.length - stops} to check`)
        : tr(`যাচাই করতে হবে: ${problems.length}টি`, `To check: ${problems.length}`)}>
        {problems.length === 0
          ? <p>{tr('এই যাচাইয়ে কোনো সমস্যা পাওয়া যায়নি। এতে নকশা নিরাপদ প্রমাণ হয় না, প্রকৌশলীর অনুমোদন লাগবেই।', 'These checks found no problems. This does not prove that the design is safe. The engineer’s approval is still needed.')}</p>
          : (
            <table className="table">
              <thead><tr><th>{tr('অবস্থা', 'Status')}</th><th>{tr('কী লাগবে', 'What is needed')}</th><th>{tr('কে দেবেন', 'From whom')}</th></tr></thead>
              <tbody>
                {problems.map((x) => (
                  <tr key={x.id}>
                    <td className={`whitespace-nowrap font-semibold ${x.level === 'stop' ? 'text-bad' : 'text-warn'}`}>{x.level === 'stop' ? tr('জরুরি', 'Must solve') : tr('যাচাই', 'Check')}</td>
                    <td><b>{HELP[x.id].title[lang]}.</b> {x.text[lang]}</td>
                    <td>{HELP[x.id].who === 'you' ? tr('আপনি', 'You') : WHO[HELP[x.id].who][lang]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        {notes.length > 0 && (
          <div className="mt-3 break-inside-avoid">
            <p className="font-semibold">{tr('প্রকৌশলীর কাছ থেকে নেবেন (ততক্ষণ হিসাবে নিরাপদ দিকের মান ধরা আছে)', 'To get from the engineer (until then the estimate uses values on the safe side)')}</p>
            <ul className="mt-1 list-disc ps-5">
              {notes.map((x) => <li key={x.id}><b>{HELP[x.id].title[lang]}.</b> {x.text[lang]}</li>)}
            </ul>
          </div>
        )}
      </Section>

      <div className="grid grid-cols-2 items-start gap-5">
        <Section n={4 + o + pl} title={tr('আয়তন (অপচয় ছাড়া)', 'Volumes (before waste)')} together>
          <table className="table">
            <tbody>
              {elementIds.map((id) => <tr key={id}><td>{ELEMENTS[id][lang]}</td><td className="num">{formatNumber(r.volumes.concrete[id])} {m3}</td></tr>)}
              <tr className="font-semibold"><td>{tr('মোট কংক্রিট', 'Total concrete')}</td><td className="num">{formatNumber(r.volumes.concreteTotal)} {m3}</td></tr>
              <tr><td>{tr('দেয়াল', 'Walls')}</td><td className="num">{formatNumber(r.volumes.wall)} {m3}</td></tr>
              <tr><td>{tr('গাঁথনির মসলা (ভেজা)', 'Mortar (wet)')}</td><td className="num">{formatNumber(r.volumes.mortar)} {m3}</td></tr>
              <tr><td>{tr('প্লাস্টার', 'Plaster')}</td><td className="num">{formatNumber(r.volumes.plasterArea)} {unitName('m²', lang)}</td></tr>
            </tbody>
          </table>
        </Section>
        <Section n={5 + o + pl} title={tr('কাজের দিন', 'Working days')} together>
          <table className="table">
            <thead><tr><th>{tr('কাজ', 'Task')}</th><th className="num">{tr('দিন', 'Days')}</th><th className="num">{tr('জনবল', 'Crew')}</th><th className="num">{tr('জন-দিন', 'Person-days')}</th></tr></thead>
            <tbody>{r.labour.rows.map((x) => <tr key={x.task}><td>{TASKS[x.task][lang]}</td><td className="num">{x.days}</td><td className="num">{x.crew}</td><td className="num">{formatNumber(x.personDays)}</td></tr>)}</tbody>
            <tfoot><tr><td>{tr('মোট', 'Total')}</td><td className="num">{r.labour.totalDays}</td><td /><td className="num">{formatNumber(r.labour.totalPersonDays)}</td></tr></tfoot>
          </table>
          <p className="mt-1 text-xs text-muted">{tr(
            `${inputs.overlapPct ? `পরপর দুই কাজ ${inputs.overlapPct}% পর্যন্ত একসাথে চলবে ধরা হয়েছে।` : 'একটির পর একটি কাজ ধরা হয়েছে।'} সাপ্তাহিক ছুটিসহ প্রায় ${workingToCalendarDays(r.labour.elapsedDays)} দিন। কিউরিং, বৃষ্টি, ছুটি বা মাল আসতে দেরি ধরা হয়নি।`,
            `${inputs.overlapPct ? `Each task can overlap the next by up to ${inputs.overlapPct}%.` : 'Tasks are done one after another.'} About ${workingToCalendarDays(r.labour.elapsedDays)} days with weekly days off. Curing, rain, holidays and late deliveries are not included.`,
          )}</p>
          {tooLong && <p className="text-xs font-semibold text-warn">{tr('জনবল, দৈনিক কাজ ও সময় ঠিকাদারের সাথে মিলিয়ে নিন। সময়সূচিটি বাস্তবসম্মত নাও হতে পারে।', 'Check the crews, their output and the time with the contractor. This schedule may not be realistic.')}</p>}
        </Section>
      </div>

      {!p && (
      <Section n={6 + pl} title={tr('কোন খাতে কত খরচ', 'Where the money goes')} together>
        <ul className="report-money grid grid-flow-col gap-x-8 gap-y-1" style={{ gridTemplateRows: `repeat(${Math.ceil((materialIds.length + 1 + (cost.pilingWork > 0 ? 1 : 0)) / 2)}, auto)` }}>
          {[...materialIds.map((id) => [MATERIALS[id].name[lang], cost.byMaterial[id]] as const),
            [tr(`শ্রমিক ও অন্যান্য (${inputs.labourPct}%)`, `Labour and other (${inputs.labourPct}%)`), cost.labour] as const,
            ...(cost.pilingWork > 0 ? [[tr('পাইলিং কাজ', 'Piling work'), cost.pilingWork] as const] : [])]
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
        <p className="mt-1.5 text-xs text-muted">{tr(`মালামালে ${inputs.waste}% অপচয় ধরা আছে। পাইলের ${wholeMoney(cost.piles)} ওপরের খাতগুলোর ভেতরেই আছে।`, `Includes ${inputs.waste}% waste on materials. The ${wholeMoney(cost.piles)} for the piles is inside the items above.`)}</p>
      </Section>
      )}

      <Section n={7 + pl} title={tr('যাচাইয়ের হিসাব', 'How this was checked')}>
        <dl className="grid grid-cols-3 gap-x-5 gap-y-2">
          {checks.map(([name, value]) => <div key={name}><dt className="text-muted">{name}</dt><dd className="font-semibold">{value}</dd></div>)}
        </dl>
        <p className="mt-2 text-xs text-muted">{tr(
          `কংক্রিট প্রতি ঘনমিটারে 24 ও দেয়াল 18 কিলোনিউটন (অনুমান)। মানুষ ও আসবাব ${inputs.liveLoad} এবং ফিনিশিং ${inputs.finishLoad} কিলোনিউটন/বর্গমিটার (অনুমান)। পানির ট্যাংক, সিঁড়ি, লিফট, বাতাস ও ভূমিকম্পের লোড নেই, তাই আসল লোড আরও বেশি হবে। বিমের ${formatNumber(removed.beam)} ও কলামের ${formatNumber(removed.column)} ঘনমিটার স্ল্যাবের ভেতরে পড়ে, তাই শুধু স্ল্যাবে ধরা হয়েছে। স্ল্যাব, বিম ও ফাঁকা জায়গার জন্য দেয়াল থেকে ${formatNumber(removed.wall)} ঘনমিটার বাদ গেছে।`,
          `Concrete is taken as 24 kN/m³ and walls as 18 kN/m³ (assumed), with ${inputs.liveLoad} kN/m² for people and furniture and ${inputs.finishLoad} kN/m² for finishes (assumed). Water tanks, stairs, lifts, wind and earthquakes are not included, so the real load is higher. ${formatNumber(removed.beam)} m³ of the beams and ${formatNumber(removed.column)} m³ of the columns are inside the slab, so they are counted only as slab. ${formatNumber(removed.wall)} m³ was taken off the walls for slabs, beams and openings.`,
        )}</p>
      </Section>

      <Section n={8 + pl} title={tr('ব্যবহৃত মান', 'Values used')}>
        <p className="mb-2 break-after-avoid text-xs text-muted">{tr('* মানে তথ্যটি নেই, অথবা ডিফল্ট মান এখনো নিশ্চিত করা হয়নি।', '* means the value is missing, or is a default that nobody has confirmed yet.')}</p>
        <div className="report-values columns-3 gap-4">
          {SECTIONS.map((s) => (
            <div key={s.id} className="mb-2">
              <h3 className="bg-sunken px-1.5 py-0.5 font-semibold">{s.name[lang]}</h3>
              <dl>
                {s.fields.filter((f) => !f.hidden).map((f) => (
                  <div key={f.key} className="flex break-inside-avoid justify-between gap-3 border-b border-line px-1.5">
                    <dt>{f.label[lang]}{pending.has(f.key) && <b className="text-warn"> *</b>}</dt><dd className="shrink-0 text-right font-semibold">{f.key === 'openingArea' && inputs.openingArea === null
                      ? tr(`${formatNumber(openingsFromRooms(inputs))} বর্গমিটার (অটো)`, `${formatNumber(openingsFromRooms(inputs))} m² (auto)`)
                      : inputText(f, inputs[f.key], lang)}</dd>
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
