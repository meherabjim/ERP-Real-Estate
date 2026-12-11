/** The estimate's result on the screen: total, part costs and the tables. */
import { useApp } from '../../context/App';
import { scheduleWarnings, workingToCalendarDays, type CostPart, type Inputs, type Result, type ScheduleWarning } from '../../estimator/calc';
import { PartCost, PartPicker } from '../../components/CostPart';
import { unitName } from '../../estimator/fields';
import { boughtAmount, costName, elementIds, ELEMENTS, localAmount, localRate, materialIds, MATERIALS, notIncluded, TASKS, wholeCost, wholeMoney } from '../../estimator/tables';
import { BarDesignTables } from '../../components/BarDesign';
import { OtherWorksTable } from '../../components/OtherWorks';
import { formatNumber } from '../../lib/format';
import CostChart from '../../components/CostChart';
import { Card, Notice, TableScroll } from '../../components/ui';
import { PileShare } from './Inputs';

export function Results({ result: r, inputs, pilesConfirmed, onPercents, part, built, onPart, onBuilt, onNewFloors }: {
  result: Result; inputs: Inputs; pilesConfirmed: boolean; onPercents: () => void;
  part: CostPart; built: number; onPart: (p: CostPart) => void; onBuilt: (n: number) => void; onNewFloors: (n: number) => void;
}) {
  const { tr, lang } = useApp();
  const cost = wholeCost(r);
  const m3 = unitName('m³', lang);
  const chart = [
    ...materialIds.map((id) => ({ name: MATERIALS[id].name[lang], value: cost.byMaterial[id] })),
    { name: tr('শ্রমিক ও অন্যান্য', 'Labour & other'), value: cost.labour },
    { name: tr('পাইলিং কাজ', 'Piling work'), value: cost.pilingWork },
    ...cost.works.rows.map((w) => ({ name: w.name[lang], value: w.cost })),
  ].filter((x) => x.value > 0).sort((a, b) => b.value - a.value);
  const warning = (w: ScheduleWarning) => {
    if (w.code === 'outputTooHigh') {
      return tr(
        `${TASKS[w.task].bn}: প্রতি শ্রমিকের দৈনিক কাজ ${formatNumber(w.perWorker)}, যা বেশি মনে হচ্ছে (অনুমিত সীমা ${w.limit})। জনবল বা দৈনিক কাজ আবার দেখুন।`,
        `${TASKS[w.task].en}: ${formatNumber(w.perWorker)} per worker per day looks too high (assumed limit ${w.limit}). Check the crew or its output.`,
      );
    }
    return w.code === 'tooShort'
      ? tr(`মোট ${w.days} কর্মদিবস খুব কম, সময়সূচি অবাস্তব মনে হচ্ছে।`, `${w.days} working days in total looks too short to be realistic.`)
      : tr(`মোট ${w.days} কর্মদিবস খুব বেশি। জনবল ও দৈনিক কাজ আবার দেখুন।`, `${w.days} working days in total is very long. Check the crews and their output.`);
  };
  return (
    <div className="space-y-4">
      <PartPicker part={part} onPart={onPart} />
      {part !== 'building' && <PartCost inputs={inputs} part={part} built={built} onBuilt={onBuilt} onNewFloors={onNewFloors} />}
      <div className="rounded-2xl bg-accent p-5 text-on-accent" aria-live="polite" data-testid="total">
        <p className="text-sm font-semibold">{costName(r, lang)}</p>
        <p className="text-3xl font-semibold">{wholeMoney(cost.total)}</p>
        <p className="mt-1 text-sm">{tr('নির্মিত এলাকার প্রতি বর্গফুটে:', 'For each sq ft of built-up area:')} {wholeMoney(cost.perSqft)} · {formatNumber(r.volumes.area.sqft)} {tr('বর্গফুট (এক তলা × তলার সংখ্যা)', 'sq ft (one floor × number of floors)')}</p>
        <p className="text-sm">{tr('কার্পেট এরিয়ার প্রতি বর্গফুটে:', 'For each sq ft of carpet area:')} {cost.perCarpetSqft === null ? tr('দেওয়া হয়নি', 'not entered') : wholeMoney(cost.perCarpetSqft)}</p>
      </div>
      {!pilesConfirmed && <Notice tone="warn">{tr(`${inputs.pileCount}টি পাইল নিশ্চিত নয়, কাঠামোর নকশা থেকে নিতে হবে।`, `${inputs.pileCount} piles are not confirmed. The number must come from the structural design.`)}</Notice>}
      {cost.pileRateMissing && (
        <Notice tone="bad">{tr('পাইলিং কাজের দর নেই, তাই মোট খরচ আসলের চেয়ে কম দেখাচ্ছে। ঠিকাদারের কাছ থেকে দর নিয়ে "দর" অংশে বসান।', 'The piling work rate is missing, so this total is too low. Get a rate from the contractor and enter it under "Rates".')}</Notice>
      )}
      <Card title={tr('মালামাল', 'Materials')} subtitle={tr(`রডে ${inputs.wasteSteel}%, বাকিতে ${inputs.waste}% অপচয়সহ; সিমেন্ট ও ইট পূর্ণ সংখ্যায় ধরা হয়েছে`, `Includes ${inputs.wasteSteel}% waste on steel and ${inputs.waste}% on the rest; cement and bricks are rounded up`)}>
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
      <Card title={tr('অন্যান্য কাজ ও ফিনিশিং', 'Other work and finishes')} subtitle={tr('এই দরে শ্রমিকসহ পুরো কাজ ধরা', 'These rates include the labour')}>
        <TableScroll><OtherWorksTable result={r} /></TableScroll>
      </Card>
      <Card title={tr('খরচ', 'Cost')}>
        <table className="table">
          <tbody>
            <tr><td>{tr('মোট মালামাল', 'Total materials')}</td><td className="num">{wholeMoney(cost.materials)}</td></tr>
            <tr><td>{tr('শ্রমিক ও অন্যান্য', 'Labour and other')} ({inputs.labourPct}%)</td><td className="num">{wholeMoney(cost.labour)}</td></tr>
            {cost.labourNotRepeated > 0 && <tr><td colSpan={2} className="whitespace-normal! text-muted">{tr(`পাইলিংয়ের দরে মজুরি আছে, তাই পাইলের মালামালের ওপর ${wholeMoney(cost.labourNotRepeated)} শ্রমিক খরচ আবার যোগ হয়নি।`, `The piling rate includes labour, so ${wholeMoney(cost.labourNotRepeated)} of labour on pile materials is not added again.`)}</td></tr>}
            <tr><td>{tr('পাইলিং কাজ', 'Piling work')}</td><td className="num">{cost.pileRateMissing ? <span className="text-warn">{tr('দর নেই', 'No rate')}</span> : wholeMoney(cost.pilingWork)}</td></tr>
            <tr><td>{tr('অন্যান্য কাজ ও ফিনিশিং', 'Other work and finishes')}</td><td className="num">{wholeMoney(cost.works.total)}</td></tr>
          </tbody>
          <tfoot><tr><td>{costName(r, lang)}</td><td className="num">{wholeMoney(cost.total)}</td></tr></tfoot>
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
            [tr('ভেতরের কাজ', 'Interior fit-out'), cost.interior, tr('টাইলস, রং, দরজা-জানালা, স্যানিটারি ও বিদ্যুৎ', 'Tiles, paint, doors and windows, sanitary and electrical')]].map(([name, value, hint]) => (
              <div key={String(name)} className="rounded-xl bg-sunken p-3 text-sm">
                <p className="text-muted">{name}</p><p className="text-lg font-semibold">{wholeMoney(Number(value))}</p><p className="text-xs text-muted">{hint}</p>
              </div>
          ))}
        </div>
      </Card>
      <Card title={tr('কোন খাতে কত খরচ', 'Cost by item')}><CostChart data={chart} label={tr('কোন খাতে কত খরচ', 'Cost by item')} /></Card>
      <Card title={tr('আয়তন', 'Volumes')} subtitle={tr('অপচয় ছাড়া', 'Before waste')}>
        <table className="table">
          <tbody>
            {elementIds.map((id) => <tr key={id}><td>{ELEMENTS[id][lang]}</td><td className="num">{formatNumber(r.volumes.concrete[id])} {m3}</td></tr>)}
            <tr className="font-semibold"><td>{tr('মোট কংক্রিট', 'Total concrete')}</td><td className="num">{formatNumber(r.volumes.concreteTotal)} {m3}</td></tr>
            <tr><td>{tr('লিন কংক্রিট', 'Lean concrete')}</td><td className="num">{formatNumber(r.quantities.lean)} {m3}</td></tr>
            <tr><td>{tr('দেয়াল', 'Walls')}</td><td className="num">{formatNumber(r.volumes.wall + r.volumes.parapet)} {m3}</td></tr>
            <tr><td>{tr('গাঁথনির মসলা (ভেজা)', 'Mortar (wet)')}</td><td className="num">{formatNumber(r.volumes.mortar)} {m3}</td></tr>
            <tr><td>{tr('প্লাস্টার (দেয়াল ও সিলিং)', 'Plaster (walls and ceilings)')}</td><td className="num">{formatNumber(r.volumes.plasterArea + r.volumes.ceilingArea)} {unitName('m²', lang)}</td></tr>
          </tbody>
        </table>
      </Card>
      <BarDesignTables inputs={inputs} result={r} />
      <Card title={tr('কাজের দিন', 'Working days')} subtitle={tr('ঠিকাদারের সাথে জনবল ও দৈনিক কাজ মিলিয়ে নিন', 'Check the crews and output with the contractor')}>
        <TableScroll>
          <table className="table">
            <thead><tr><th>{tr('কাজ', 'Task')}</th><th className="num">{tr('দিন', 'Days')}</th><th className="num">{tr('জনবল', 'Crew')}</th><th className="num">{tr('জন-দিন', 'Person-days')}</th></tr></thead>
            <tbody>
              {r.labour.rows.map((x) => <tr key={x.task}><td>{TASKS[x.task][lang]}</td><td className="num">{x.days}</td><td className="num">{x.crew}</td><td className="num">{formatNumber(x.personDays)}</td></tr>)}
            </tbody>
            <tfoot><tr><td>{tr('মোট কাজের দিন', 'Total days of work')}</td><td className="num">{r.labour.totalDays}</td><td /><td className="num">{formatNumber(r.labour.totalPersonDays)}</td></tr></tfoot>
          </table>
        </TableScroll>
        <p className="mt-2 text-xs text-muted">
          {tr(
            `${inputs.overlapPct ? `পরপর দুই কাজ ${inputs.overlapPct}% পর্যন্ত একসাথে চলবে ধরা হয়েছে।` : 'একটির পর একটি কাজ ধরা হয়েছে।'} শুরু থেকে শেষ ${r.labour.elapsedDays} কর্মদিবস, সাপ্তাহিক ছুটিসহ প্রায় ${workingToCalendarDays(r.labour.elapsedDays)} দিন। কিউরিং, বৃষ্টি, ছুটি বা মাল আসতে দেরির সময় ধরা হয়নি।`,
            `${inputs.overlapPct ? `Each task can overlap the next by up to ${inputs.overlapPct}%.` : 'Tasks are done one after another.'} From start to finish it takes ${r.labour.elapsedDays} working days, about ${workingToCalendarDays(r.labour.elapsedDays)} days with weekly days off. Curing, rain, holidays and late deliveries are not included.`,
          )}
        </p>
        {scheduleWarnings(r.labour).map((w) => <Notice key={w.code === 'outputTooHigh' ? w.task : w.code} tone="warn" className="mt-2">{warning(w)}</Notice>)}
      </Card>
      <Notice tone="warn">
        <b className="font-semibold">{tr('এই খরচে যা নেই', 'Not included in this cost')}</b>
        <p>{notIncluded(r, lang)}</p>
      </Notice>
    </div>
  );
}
