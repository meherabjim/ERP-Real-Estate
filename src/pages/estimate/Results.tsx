/** The estimate's result on the screen: total, part costs and the tables. */
import { Box, Building, Calculator, CalendarClock, ChartPie, House, Layers, Package, Paintbrush, Ruler, ShieldCheck, Wallet, type LucideIcon } from 'lucide-react';
import { useApp } from '../../context/App';
import { DRY_MORTAR, scheduleWarnings, workingToCalendarDays, type CostPart, type Inputs, type PartOptions, type Result, type ScheduleWarning } from '../../estimator/calc';
import { noFoundationNote, sourceOf } from '../../estimator/design';
import { PartCost, PartPicker } from '../../components/CostPart';
import { unitName, type Text } from '../../estimator/fields';
import { roomsText } from '../../estimator/room';
import { boughtAmount, buildingOnlyPerSqft, costName, elementIds, flatShare, flatShareText, ELEMENTS, interiorText, localAmount, localRate, materialIds, MATERIALS, notIncluded, scheduleText, scopeText, TASKS, wholeCost, wholeMoney } from '../../estimator/tables';
import { BarDesignTables } from '../../components/BarDesign';
import { OtherWorksTable } from '../../components/OtherWorks';
import { formatNumber } from '../../lib/format';
import { farTotalText } from '../../estimator/inputs';
import CostChart from '../../components/CostChart';
import { Card, Notice, TableScroll } from '../../components/ui';
import { PileShare } from './Inputs';
import { SelfCheckTable } from '../../components/SelfCheck';

export function Results({ result: r, inputs, pilesConfirmed, onPercents, part, built, options, onPart, onBuilt, onNewFloors, onOptions, onFoundationFloors, review = null }: {
  result: Result; inputs: Inputs; pilesConfirmed: boolean; onPercents: () => void;
  /** Why the total is not final (design.ts reviewText): no foundation fits, or piling is off on weak soil. */
  review?: Text | null;
  part: CostPart; built: number; options: PartOptions; onPart: (p: CostPart) => void; onBuilt: (n: number) => void; onNewFloors: (n: number) => void;
  onOptions: (o: PartOptions) => void; onFoundationFloors: (n: number | null) => void;
}) {
  const source = sourceOf(inputs, r);
  const { tr, lang } = useApp();
  const cost = wholeCost(r);
  const m3 = unitName('m³', lang);
  const chart = [
    ...materialIds.map((id) => ({ name: MATERIALS[id].name[lang], value: cost.byMaterial[id] })),
    { name: tr('শ্রমিক ও অন্যান্য', 'Labour & other'), value: cost.labour },
    { name: tr('পাইলিং কাজ', 'Piling work'), value: cost.pilingWork },
    ...cost.works.rows.map((w) => ({ name: w.name[lang], value: w.cost })),
  ].filter((x) => x.value > 0).sort((a, b) => b.value - a.value);
  // The figures a client looks for first.
  const share = flatShare(inputs);
  const months = Math.max(1, Math.round(workingToCalendarDays(r.labour.elapsedDays) / 30));
  const weeks = Math.max(1, Math.round(workingToCalendarDays(r.labour.elapsedDays) / 7));
  const tiles: { icon: LucideIcon; name: string; value: string }[] = [
    { icon: Ruler, name: tr('প্রতি বর্গফুটে', 'Per sq ft'), value: wholeMoney(cost.perSqft) },
    { icon: Layers, name: tr('মোট আয়তন', 'Built-up area'), value: tr(`${formatNumber(r.volumes.area.sqft)} বর্গফুট`, `${formatNumber(r.volumes.area.sqft)} sq ft`) },
    roomsText(inputs)
      ? { icon: House, name: tr('ঘর', 'Rooms'), value: roomsText(inputs)![lang] }
      : share
      ? { icon: House, name: tr(`প্রতি ফ্ল্যাট (${formatNumber(share.flats)}টি)`, share.flats === 1 ? 'Per flat (1 flat)' : `Per flat (${formatNumber(share.flats)} flats)`), value: wholeMoney(share.perFlat) }
      : { icon: House, name: tr('তলা', 'Floors'), value: formatNumber(inputs.floors) },
    // Under two months the time is in weeks (a small room takes about 4 to 6 weeks, combined round).
    { icon: CalendarClock, name: tr('নির্মাণের সময়', 'Time to build'), value: weeks < 9
      ? tr(`প্রায় ${formatNumber(weeks)} সপ্তাহ`, `about ${formatNumber(weeks)} ${weeks === 1 ? 'week' : 'weeks'}`)
      : tr(`প্রায় ${formatNumber(months)} মাস`, `about ${formatNumber(months)} months`) },
  ];
  const warning = (w: ScheduleWarning) => {
    if (w.code === 'outputTooHigh') {
      return tr(
        `${TASKS[w.task].bn}: প্রতি শ্রমিকের দৈনিক কাজ ${formatNumber(w.perWorker)}, যা বেশি মনে হচ্ছে (অনুমিত সীমা ${w.limit})। জনবল বা দৈনিক কাজ আবার দেখুন।`,
        `${TASKS[w.task].en}: ${formatNumber(w.perWorker)} per worker per day looks too high (assumed limit ${w.limit}). Check the crew or its output.`,
      );
    }
    return w.code === 'tooShort'
      ? tr(`মোট ${w.days} কর্মদিবস খুব কম, সময়সূচি অবাস্তব মনে হচ্ছে।`, `${w.days} working days in total looks too short to be realistic.`)
      : tr(`শুরু থেকে শেষ ${w.days} কর্মদিবস খুব বেশি। জনবল ও দৈনিক কাজ আবার দেখুন।`, `${w.days} working days from start to finish is very long. Check the crews and their output.`);
  };
  return (
    <div className="space-y-4">
      <PartPicker part={part} onPart={onPart} />
      {part !== 'building' && <PartCost inputs={inputs} part={part} built={built} options={options} onBuilt={onBuilt} onNewFloors={onNewFloors} onOptions={onOptions} onFoundationFloors={onFoundationFloors} />}
      <div className="relative overflow-hidden rounded-2xl bg-linear-to-br from-accent to-accent-strong p-5 text-on-accent shadow-md sm:p-6" aria-live="polite" data-testid="total">
        <Building className="pointer-events-none absolute -end-8 -bottom-10 size-48 opacity-10" aria-hidden />
        <p className="flex items-center gap-2 text-sm font-semibold opacity-90"><Calculator size={16} aria-hidden />{costName(r, lang, source)}</p>
        <p className="mt-1 text-4xl font-bold tracking-tight">{wholeMoney(cost.total)}</p>
        {scopeText(inputs, lang) && <p className="mt-1 text-sm font-semibold opacity-90" data-testid="scope">{scopeText(inputs, lang)}</p>}
        {farTotalText(inputs) && <p className="relative mt-2 rounded-lg bg-bad px-3 py-2 text-sm font-semibold text-white" role="alert" data-testid="far">{tr(...farTotalText(inputs)!)}</p>}
        {review && <p className="relative mt-2 rounded-lg bg-bad px-3 py-2 text-sm font-semibold text-white" role="alert" data-testid="review">{review[lang]}</p>}
        <dl className="relative mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {tiles.map(({ icon: Icon, name, value }) => (
            <div key={name} className="rounded-xl bg-white/12 px-3 py-2.5 ring-1 ring-white/15">
              <dt className="flex items-center gap-1.5 text-xs opacity-85"><Icon size={14} aria-hidden />{name}</dt>
              <dd className="mt-0.5 font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="relative mt-4 space-y-0.5 border-t border-white/20 pt-3 text-sm">
          <p>{tr('নির্মিত এলাকার প্রতি বর্গফুটে:', 'For each sq ft of built-up area:')} {wholeMoney(cost.perSqft)} · {formatNumber(r.volumes.area.sqft)} {tr('বর্গফুট (এক তলা × তলার সংখ্যা)', 'sq ft (one floor × number of floors)')}</p>
          {buildingOnlyPerSqft(r) !== null && <p data-building-only>{tr('শুধু ভবনের প্রতি বর্গফুটে (সীমানা দেয়াল ও সেপটিক ট্যাংক ছাড়া):', 'Building only, per sq ft (without the boundary wall and septic tank):')} {wholeMoney(buildingOnlyPerSqft(r)!)}</p>}
          <p>{tr('কার্পেট এরিয়ার প্রতি বর্গফুটে:', 'For each sq ft of carpet area:')} {cost.perCarpetSqft === null ? tr('দেওয়া হয়নি', 'not entered') : wholeMoney(cost.perCarpetSqft)}</p>
          {flatShareText(inputs) && <p className="font-semibold" data-testid="flats">{tr(...flatShareText(inputs)!)}</p>}
        </div>
      </div>
      {source === 'none' && (
        <Notice tone="bad">{noFoundationNote(inputs)[lang]}</Notice>
      )}
      {!pilesConfirmed && <Notice tone="warn">{tr(`${inputs.pileCount}টি পাইল নিশ্চিত নয়, কাঠামোর নকশা থেকে নিতে হবে।`, `${inputs.pileCount} piles are not confirmed. The number must come from the structural design.`)}</Notice>}
      {cost.pileRateMissing && (
        <Notice tone="bad">{tr('পাইলিং কাজের দর নেই, তাই মোট খরচ আসলের চেয়ে কম দেখাচ্ছে। ঠিকাদারের কাছ থেকে দর নিয়ে "দর" অংশে বসান।', 'The piling work rate is missing, so this total is too low. Get a rate from the contractor and enter it under "Rates".')}</Notice>
      )}
      {part === 'building' && (
        <Card icon={ShieldCheck} title={tr('নিজে নিজে যাচাই', 'The estimate checks itself')} subtitle={tr('প্রকৌশলীর মতো প্রতিটি হিসাব সাধারণ সীমার সাথে মেলানো', 'Each figure against its usual range, as an engineer would look')}>
          <TableScroll><SelfCheckTable inputs={inputs} result={r} /></TableScroll>
        </Card>
      )}
      <Card icon={Package} title={tr('মালামাল', 'Materials')} subtitle={tr(`রডে ${inputs.wasteSteel}%, বাকিতে ${inputs.waste}% অপচয়সহ; সিমেন্ট ও ইট পূর্ণ সংখ্যায় ধরা হয়েছে`, `Includes ${inputs.wasteSteel}% waste on steel and ${inputs.waste}% on the rest; cement and bricks are rounded up`)}>
        <TableScroll>
          <table className="table">
            <thead><tr><th>{tr('মালামাল', 'Material')}</th><th className="num">{tr('পরিমাণ', 'Quantity')}</th><th className="num">{tr('বাজারের এককে', 'In market units')}</th><th className="num">{tr('দর', 'Rate')}</th><th className="num">{tr('খরচ', 'Cost')}</th></tr></thead>
            <tbody>
              {materialIds.filter((id) => r.quantities.total[id] > 0).map((id) => (
                <tr key={id}>
                  <td>{MATERIALS[id].name[lang]}</td>
                  <td className="num">{formatNumber(boughtAmount(id, r.quantities.total[id]))} {unitName(MATERIALS[id].unit, lang)}</td>
                  <td className="num">{localAmount(id, r.quantities.total[id], lang) || '—'}</td>
                  <td className="num">{formatNumber(cost.rates[id])}{localRate(id, cost.rates[id], lang) && <span className="block text-xs text-muted">{localRate(id, cost.rates[id], lang)}</span>}</td>
                  <td className="num">{wholeMoney(cost.byMaterial[id])}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={4}>{tr('মোট মালামাল', 'Total materials')}</td><td className="num">{wholeMoney(cost.materials)}</td></tr></tfoot>
          </table>
        </TableScroll>
      </Card>
      <Card icon={Paintbrush} title={tr('অন্যান্য কাজ ও ফিনিশিং', 'Other work and finishes')} subtitle={tr('এই দরে শ্রমিকসহ পুরো কাজ ধরা', 'These rates include the labour')}>
        <TableScroll><OtherWorksTable result={r} /></TableScroll>
      </Card>
      <Card icon={Wallet} title={tr('খরচ', 'Cost')}>
        <table className="table">
          <tbody>
            <tr><td>{tr('মোট মালামাল', 'Total materials')}</td><td className="num">{wholeMoney(cost.materials)}</td></tr>
            <tr><td>{tr('শ্রমিক ও অন্যান্য', 'Labour and other')} ({inputs.labourPct}%)</td><td className="num">{wholeMoney(cost.labour)}</td></tr>
            {cost.labourNotRepeated > 0 && <tr><td colSpan={2} className="whitespace-normal! text-muted">{tr(`পাইলিংয়ের দরে মজুরি আছে, তাই পাইলের মালামালের ওপর ${wholeMoney(cost.labourNotRepeated)} শ্রমিক খরচ আবার যোগ হয়নি।`, `The piling rate includes labour, so ${wholeMoney(cost.labourNotRepeated)} of labour on pile materials is not added again.`)}</td></tr>}
            {(cost.pilingWork > 0 || cost.pileRateMissing) && <tr><td>{tr('পাইলিং কাজ', 'Piling work')}</td><td className="num">{cost.pileRateMissing ? <span className="text-warn">{tr('দর নেই', 'No rate')}</span> : wholeMoney(cost.pilingWork)}</td></tr>}
            <tr><td>{tr('অন্যান্য কাজ ও ফিনিশিং', 'Other work and finishes')}</td><td className="num">{wholeMoney(cost.works.total)}</td></tr>
          </tbody>
          <tfoot><tr><td>{costName(r, lang, source)}</td><td className="num">{wholeMoney(cost.total)}</td></tr></tfoot>
        </table>
        <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span>{tr(`মালামালে অপচয় ${inputs.waste}% (রডে ${inputs.wasteSteel}%) · শ্রমিক ও অন্যান্য ${inputs.labourPct}%`, `Waste on materials ${inputs.waste}% (steel ${inputs.wasteSteel}%) · Labour and other ${inputs.labourPct}%`)}</span>
          <button type="button" className="font-medium text-accent hover:underline" onClick={onPercents}>{tr('বদলান', 'Change')}</button>
        </p>
        {cost.piles > 0 && <PileShare cost={cost} count={inputs.pileCount} />}
        <details className="mt-3 text-sm">
          <summary className="min-h-10 cursor-pointer py-2 font-semibold text-accent">{tr('শ্রমিক খরচ কীভাবে ধরা হয়েছে', 'How labour is worked out')}</summary>
          <TableScroll>
            <table className="table">
              <thead><tr><th>{tr('কাজ', 'Work')}</th><th className="num">{tr('মালামাল', 'Materials')}</th><th className="num">{tr('হার', 'Rate')}</th><th className="num">{tr('শ্রমিক', 'Labour')}</th></tr></thead>
              <tbody>{cost.labourByTask.map((t) => <tr key={t.task}><td>{TASKS[t.task][lang]}</td><td className="num">{wholeMoney(t.materials)}</td><td className="num">{t.pct}%{t.own && ' *'}</td><td className="num">{wholeMoney(t.cost)}</td></tr>)}</tbody>
            </table>
          </TableScroll>
          <p className="mt-1 text-xs text-muted">{tr('হার মালামালের খরচের ওপর। * মানে এই কাজের আলাদা হার দেওয়া আছে। পাইলের শ্রমিক এই তালিকায় নেই। পুরো ব্যাগ ও ইট ধরায় মোটের সাথে সামান্য পার্থক্য হতে পারে।', 'Rates apply to the cost of materials. * means this work has its own rate. Pile labour is not in this list. Whole bags and bricks can make a small difference from the total.')}</p>
        </details>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {[[tr('ভবনের মূল কাঠামো', 'Building shell'), cost.shell, tr('আগে হবে', 'Built first')],
            [tr('ভেতরের কাজ', 'Interior fit-out'), cost.interior, interiorText(r, lang)]].map(([name, value, hint]) => (
              <div key={String(name)} className="rounded-xl bg-sunken p-3 text-sm">
                <p className="text-muted">{name}</p><p className="text-lg font-semibold">{wholeMoney(Number(value))}</p><p className="text-xs text-muted">{hint}</p>
              </div>
          ))}
        </div>
      </Card>
      <Card icon={ChartPie} title={tr('কোন খাতে কত খরচ', 'Cost by item')}><CostChart data={chart} label={tr('কোন খাতে কত খরচ', 'Cost by item')} /></Card>
      <Card icon={Box} title={tr('আয়তন', 'Volumes')} subtitle={tr('অপচয় ছাড়া', 'Before waste')}>
        <table className="table">
          <tbody>
            {elementIds.map((id) => <tr key={id}><td>{ELEMENTS[id][lang]}</td><td className="num">{formatNumber(r.volumes.concrete[id])} {m3}</td></tr>)}
            <tr className="font-semibold"><td>{tr('মোট কংক্রিট', 'Total concrete')}</td><td className="num">{formatNumber(r.volumes.concreteTotal)} {m3}</td></tr>
            <tr><td>{tr('লিন কংক্রিট', 'Lean concrete')}</td><td className="num">{formatNumber(r.quantities.lean)} {m3}</td></tr>
            <tr><td>{tr('দেয়াল', 'Walls')}</td><td className="num">{formatNumber(r.volumes.wall + r.volumes.parapet)} {m3}</td></tr>
            <tr><td>{tr('গাঁথনির মসলা (ভেজা)', 'Mortar (wet)')}</td><td className="num">{formatNumber(r.volumes.mortar)} {m3}</td></tr>
            <tr><td>{tr('গাঁথনির মসলা (শুকনো, মেশানোর আগে)', 'Mortar (dry, before mixing)')}</td><td className="num">{formatNumber(r.volumes.mortar * DRY_MORTAR)} {m3}</td></tr>
            <tr><td>{tr('প্লাস্টার (দেয়াল ও সিলিং)', 'Plaster (walls and ceilings)')}</td><td className="num">{formatNumber(r.volumes.plasterArea + r.volumes.ceilingArea)} {unitName('m²', lang)}</td></tr>
          </tbody>
        </table>
      </Card>
      <BarDesignTables inputs={inputs} result={r} />
      <Card icon={CalendarClock} title={tr('কাজের দিন', 'Working days')} subtitle={tr('ঠিকাদারের সাথে জনবল ও দৈনিক কাজ মিলিয়ে নিন', 'Check the crews and output with the contractor')}>
        <TableScroll>
          <table className="table">
            <thead><tr><th>{tr('কাজ', 'Task')}</th><th className="num">{tr('দিন', 'Days')}</th><th className="num">{tr('জনবল', 'Crew')}</th><th className="num">{tr('জন-দিন', 'Person-days')}</th></tr></thead>
            <tbody>
              {r.labour.rows.filter((x) => x.days > 0).map((x) => <tr key={x.task}><td>{TASKS[x.task][lang]}</td><td className="num">{x.days}</td><td className="num">{x.crew || '—'}</td><td className="num">{formatNumber(x.personDays)}</td></tr>)}
            </tbody>
            <tfoot><tr><td>{tr('মোট কাজের দিন', 'Total days of work')}</td><td className="num">{r.labour.totalDays}</td><td /><td className="num">{formatNumber(r.labour.totalPersonDays)}</td></tr>{r.labour.elapsedDays !== r.labour.totalDays && <tr><td>{tr('শুরু থেকে শেষ (কাজ একসাথে চলায়)', 'Start to finish (tasks overlap)')}</td><td className="num">{r.labour.elapsedDays}</td><td /><td /></tr>}</tfoot>
          </table>
        </TableScroll>
        <p className="mt-2 text-xs text-muted">
          {tr(...scheduleText(inputs, r))}
        </p>
        {scheduleWarnings(r.labour, inputs.floors).map((w) => <Notice key={w.code === 'outputTooHigh' ? w.task : w.code} tone="warn" className="mt-2">{warning(w)}</Notice>)}
      </Card>
      <Notice tone="warn">
        <b className="font-semibold">{tr('এই খরচে যা নেই', 'Not included in this cost')}</b>
        <p>{notIncluded(r, lang, source)}</p>
      </Notice>
    </div>
  );
}
