/** The monthly and final construction report. */
import { type ReactNode } from 'react';
import { FileSpreadsheet, Lock, Printer } from 'lucide-react';
import { useNames } from '../../components/build';
import { Badge, Card, TableScroll } from '../../components/ui';
import { useApp } from '../../context/App';
import { CATEGORIES, PAID_BY, type BuildReport, type Entries } from '../../lib/build';
import { downloadCsv, formatDate, formatMoney, formatQuantity, today } from '../../lib/format';
import { MaterialTable, SupplierTable } from './Ledgers';
import { Budget, Months, Tiles } from './Overview';
import type { TabProps } from './shared';

export function Report({ report: r, entries, data, admin, canEdit, open, period, name }: TabProps & { report: BuildReport; entries: Entries; name: string }) {
  const { tr, pair, lang } = useApp();
  const names = useNames(data);
  const other = r.items.filter((x) => x.category !== 'material' && x.bought_all !== 0);
  const title = { month: tr('মাসিক রিপোর্ট', 'Monthly report'), year: tr('বার্ষিক রিপোর্ট', 'Yearly report'), custom: tr('নির্দিষ্ট সময়ের রিপোর্ট', 'Report for chosen dates'),
    all: data.plan.status === 'finished' ? tr('চূড়ান্ত রিপোর্ট', 'Final report') : tr('পুরো প্রকল্পের রিপোর্ট', 'Whole project report') }[period.kind];
  const to = r.to < today() ? r.to : today();
  const days = period.kind === 'all' ? tr(`${formatDate(to)} পর্যন্ত`, `Up to ${formatDate(to)}`) : `${formatDate(r.from)} – ${formatDate(r.to)}`;
  const closed = Boolean(data.plan.closed_through && r.to <= data.plan.closed_through);
  const canClose = admin && canEdit && period.kind === 'month' && !closed && r.to < today();
  const summaryCsv = () => downloadCsv([
    [title, name, days], [],
    [tr('খাত', 'Category'), tr('নাম', 'Item'), tr('একক', 'Unit'), tr('শুরুর স্টক', 'Opening'), tr('কেনা', 'Bought'), tr('ব্যবহার', 'Used'), tr('শেষ স্টক', 'In stock'), tr('পরিকল্পনা', 'Planned'), tr('এ পর্যন্ত কেনা', 'Bought so far'), tr('এ পর্যন্ত ব্যবহার', 'Used so far'),
      ...(r.money ? [tr('খরচ', 'Cost'), tr('এ পর্যন্ত খরচ', 'Cost so far')] : [])],
    ...r.items.map((x) => {
      const material = x.category === 'material';
      return [pair(CATEGORIES[x.category]), lang === 'bn' ? x.label_bn : x.label_en, lang === 'bn' ? x.unit_bn : x.unit_en, material ? x.opening : '', x.bought,
        material ? x.used : '', material ? x.closing : '', x.planned ?? '', x.bought_all, material ? x.used_all : '', ...(r.money ? [x.cost, x.cost_all] : [])];
    }),
    ...(r.money ? [[tr('মোট', 'Total'), '', '', '', '', '', '', '', '', '', r.totals.spent, r.totals.spent_all]] : []),
  ], 'construction-summary');
  const entriesCsv = () => downloadCsv([
    [tr('ধরন', 'Type'), tr('তারিখ', 'Date'), tr('নম্বর', 'Number'), tr('নাম', 'Name'), tr('পরিমাণ', 'Quantity'), tr('একক', 'Unit'), tr('দর', 'Rate'), tr('টাকা', 'Amount'), tr('পর্যায়', 'Stage'), tr('সাপ্লায়ার', 'Supplier'), tr('চালান বা লেনদেন নম্বর', 'Invoice or reference'), tr('নোট', 'Note')],
    ...entries.costs.map((c) => [tr('খরচ', 'Cost'), c.day, c.ref_no, names.item(c.item_key), c.quantity, names.unit(c.item_key), c.unit_price, c.amount, names.stage(c.stage_id), names.supplier(c.supplier_id), c.invoice_no, c.note]),
    ...entries.usage.map((u) => [tr('ব্যবহার', 'Use'), u.day, '', names.item(u.item_key), u.quantity, names.unit(u.item_key), '', '', names.stage(u.stage_id), '', '', u.note]),
    ...entries.payments.map((p) => [tr('পরিশোধ', 'Payment'), p.day, '', pair(PAID_BY[p.paid_by]), '', '', '', p.amount, '', names.supplier(p.supplier_id), p.reference, p.note]),
  ], 'construction-entries');
  const section = (heading: string, children: ReactNode, className = '') => <Card title={heading} className={`print-break-ok ${className}`}>{children}</Card>;
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">{title}</h2>
          <p className="text-sm text-muted">{days} {closed && <Badge tone="good">{tr('হিসাব বন্ধ, আর বদলাবে না', 'Closed, so it cannot change')}</Badge>}</p>
        </div>
        <div className="no-print flex flex-wrap gap-2">
          {canClose && <button type="button" className="btn" onClick={() => open({ kind: 'close' })}><Lock size={16} aria-hidden />{tr('মাসের হিসাব বন্ধ করুন', 'Close this month')}</button>}
          <button type="button" className="btn" onClick={summaryCsv}><FileSpreadsheet size={16} aria-hidden />{tr('সারসংক্ষেপ CSV', 'Summary CSV')}</button>
          <button type="button" className="btn" onClick={entriesCsv}><FileSpreadsheet size={16} aria-hidden />{tr('সব এন্ট্রি CSV', 'All entries CSV')}</button>
          <button type="button" className="btn btn-primary" onClick={() => window.print()}><Printer size={16} aria-hidden />{tr('PDF / প্রিন্ট', 'PDF / Print')}</button>
        </div>
      </header>
      <Tiles report={r} data={data} />
      {section(tr('কোন মাল কত লেগেছে', 'Materials'), <MaterialTable report={r} full />)}
      {other.length > 0 && section(tr('শ্রমিক ও অন্যান্য খরচ', 'Labour and other costs'), (
        <TableScroll>
          <table className="table min-w-[40rem]">
            <thead><tr><th>{tr('খাত', 'Category')}</th><th>{tr('নাম', 'Item')}</th><th className="num">{tr('পরিমাণ', 'Quantity')}</th><th className="num">{tr('এই সময়ে খরচ', 'Cost this period')}</th><th className="num">{tr('মোট খরচ', 'Total cost')}</th></tr></thead>
            <tbody>
              {other.map((x) => (
                <tr key={x.key}><td>{pair(CATEGORIES[x.category])}</td><td className="font-medium">{lang === 'bn' ? x.label_bn : x.label_en}</td>
                  <td className="num">{formatQuantity(x.bought)} {lang === 'bn' ? x.unit_bn : x.unit_en}</td><td className="num">{formatMoney(x.cost)}</td><td className="num">{formatMoney(x.cost_all)}</td></tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      ))}
      {r.money && <Budget report={r} />}
      {section(tr('কাজের অগ্রগতি', 'Work progress'), (
        <TableScroll>
          <table className="table min-w-[34rem]">
            <thead><tr><th>{tr('পর্যায়', 'Stage')}</th><th className="num">{tr('শুরুতে', 'At the start')}</th><th className="num">{tr('শেষে', 'At the end')}</th>{r.money && <><th className="num">{tr('এই সময়ে খরচ', 'Cost this period')}</th><th className="num">{tr('মোট খরচ', 'Total cost')}</th></>}</tr></thead>
            <tbody>
              {r.stages.map((s) => <tr key={s.id}><td className="font-medium">{lang === 'bn' ? s.name_bn : s.name_en}</td><td className="num">{s.before}%</td><td className="num font-semibold">{s.now}%</td>{r.money && <><td className="num">{formatMoney(s.spent)}</td><td className="num">{formatMoney(s.spent_all)}</td></>}</tr>)}
            </tbody>
            <tfoot><tr><td>{tr('পুরো প্রকল্প', 'Whole project')}</td><td className="num">{r.totals.progress_before}%</td><td className="num">{r.totals.progress}%</td>{r.money && <><td /><td /></>}</tr></tfoot>
          </table>
        </TableScroll>
      ))}
      {r.money && section(tr('সাপ্লায়ারের হিসাব', 'Supplier accounts'), <SupplierTable report={r} />)}
      <Months report={r} />
      {r.diary.length > 0 && section(tr('কী কী কাজ হয়েছে', 'Work done'), (
        <ul className="divide-y divide-line text-sm">
          {r.diary.map((d) => (
            <li key={d.id} className="grid gap-x-4 py-2 sm:grid-cols-[7rem_minmax(0,1fr)]">
              <span>{formatDate(d.day)}</span>
              <span><b className="font-medium">{[names.stage(d.stage_id), d.progress !== null && `${d.progress}%`].filter(Boolean).join(' · ')}</b> {lang === 'en' ? d.body_en || d.body : d.body}</span>
            </li>
          ))}
        </ul>
      ))}
      <div className="print-only"><div className="mt-16 grid grid-cols-2 gap-16 text-sm">
        <p className="border-t border-ink pt-1">{tr('প্রস্তুতকারী: নাম, সই ও তারিখ', 'Prepared by: name, signature and date')}</p>
        <p className="border-t border-ink pt-1">{tr('অনুমোদনকারী: নাম, সই ও তারিখ', 'Approved by: name, signature and date')}</p>
      </div></div>
    </div>
  );
}
