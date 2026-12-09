/** The construction records: costs, materials, stock, diary and suppliers. */
import { Pencil, Undo2 } from 'lucide-react';
import { useNames } from '../../components/build';
import { Badge, Card, Empty, FileButton, IconButton, TableScroll, UploadButton } from '../../components/ui';
import { useApp } from '../../context/App';
import { PAID_BY, type BuildReport, type Entries } from '../../lib/build';
import { formatDate, formatMoney, formatQuantity } from '../../lib/format';
import { Correct, type TabProps, useFiles } from './shared';

export function Costs({ entries, data, report: r, ...rest }: TabProps & { entries: Entries; report: BuildReport }) {
  const { tr } = useApp();
  const names = useNames(data);
  const receipts = useFiles('build_receipt');
  return (
    <Card title={tr('কেনাকাটা ও খরচ', 'Purchases and costs')} subtitle={tr(`${entries.costs.length}টি এন্ট্রি · মোট ${formatMoney(r.totals.spent)}`, `${entries.costs.length} entries · ${formatMoney(r.totals.spent)} in total`)}>
      {!entries.costs.length && <Empty>{tr('এই সময়ে কোনো খরচ নেই।', 'There are no costs in this period.')}</Empty>}
      {entries.costs.length > 0 && (
        <TableScroll>
          <table className="table min-w-[56rem]">
            <thead><tr>
              <th>{tr('তারিখ', 'Date')}</th><th>{tr('কী বাবদ', 'Item')}</th><th className="num">{tr('পরিমাণ', 'Quantity')}</th><th className="num">{tr('দর', 'Rate')}</th>
              <th className="num">{tr('টাকা', 'Amount')}</th><th>{tr('সাপ্লায়ার ও চালান', 'Supplier and invoice')}</th><th>{tr('রসিদ', 'Receipt')}</th><th><span className="sr-only">{tr('সংশোধন', 'Correct')}</span></th>
            </tr></thead>
            <tbody>
              {entries.costs.map((c) => (
                <tr key={c.id} className={c.reversed || c.reverses ? 'text-muted' : ''}>
                  <td className="whitespace-nowrap">{formatDate(c.day)}<span className="block text-xs text-muted">{c.ref_no}</span></td>
                  <td><b className="font-medium">{names.item(c.item_key)}</b><span className="block text-xs text-muted">{[names.stage(c.stage_id), c.note].filter(Boolean).join(' · ')}</span></td>
                  <td className="num whitespace-nowrap">{formatQuantity(c.quantity)} {names.unit(c.item_key)}</td><td className="num">{formatMoney(c.unit_price)}</td>
                  <td className="num font-semibold">{formatMoney(c.amount)}</td>
                  <td>{names.supplier(c.supplier_id) || tr('তখনই পরিশোধ', 'Paid at once')}<span className="block text-xs text-muted">{c.invoice_no}</span></td>
                  <td>
                    {receipts.filter((f) => f.ref_id === c.id).map((f) => <FileButton key={f.id} id={f.id} name={f.name} />)}
                    {rest.canEdit && !c.reverses && <UploadButton kind="build_receipt" refId={c.id} label={tr('যোগ করুন', 'Add')} />}
                  </td>
                  <td>{c.item_key === 'contract_work' && !c.reverses && !c.reversed ? null : <Correct entry={c} kind="cost" name={c.ref_no} {...rest} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
    </Card>
  );
}

/** Material bought, used and left. This is the same in the stock list and the reports. */
export function MaterialTable({ report: r, full = false }: { report: BuildReport; full?: boolean }) {
  const { tr, lang } = useApp();
  const rows = r.items.filter((x) => x.category === 'material');
  if (!rows.length) return <Empty>{tr('এখনো কোনো মালামাল কেনা হয়নি।', 'No materials have been bought yet.')}</Empty>;
  return (
    <TableScroll>
      <table className="table min-w-[52rem]">
        <thead><tr>
          <th>{tr('মালামাল', 'Material')}</th><th>{tr('একক', 'Unit')}</th><th className="num">{tr('শুরুর স্টক', 'Opening')}</th><th className="num">{tr('কেনা', 'Bought')}</th>
          <th className="num">{tr('ব্যবহার', 'Used')}</th><th className="num">{tr('শেষ স্টক', 'In stock')}</th>{r.money && <><th className="num">{tr('গড় দর', 'Average rate')}</th><th className="num">{tr('খরচ', 'Cost')}</th></>}
          {full && <><th className="num">{tr('পরিকল্পনা', 'Planned')}</th><th className="num">{tr('এ পর্যন্ত ব্যবহার', 'Used so far')}</th></>}
        </tr></thead>
        <tbody>
          {rows.map((x) => (
            <tr key={x.key}>
              <td className="font-medium">{lang === 'bn' ? x.label_bn : x.label_en}</td><td>{lang === 'bn' ? x.unit_bn : x.unit_en}</td>
              <td className="num">{formatQuantity(x.opening)}</td><td className="num">{formatQuantity(x.bought)}</td><td className="num">{formatQuantity(x.used)}</td>
              <td className="num font-semibold">{formatQuantity(x.closing)}</td>{r.money && <><td className="num">{x.bought > 0 ? formatMoney(x.cost / x.bought) : '—'}</td><td className="num">{formatMoney(x.cost)}</td></>}
              {full && <><td className="num">{x.planned === null ? '—' : formatQuantity(x.planned)}</td><td className={`num ${x.planned !== null && x.used_all > x.planned ? 'font-semibold text-bad' : ''}`}>{formatQuantity(x.used_all)}</td></>}
            </tr>
          ))}
        </tbody>
        {r.money && <tfoot><tr><td colSpan={7}>{tr('মোট', 'Total')}</td><td className="num">{formatMoney(rows.reduce((a, x) => a + x.cost, 0))}</td>{full && <td colSpan={2} />}</tr></tfoot>}
      </table>
    </TableScroll>
  );
}

export function Stock({ entries, data, report: r, ...rest }: TabProps & { entries: Entries; report: BuildReport }) {
  const { tr } = useApp();
  const names = useNames(data);
  return (
    <>
      <Card title={tr('মালের স্টক', 'Material stock')}><MaterialTable report={r} full /></Card>
      <Card title={tr('কোথায় ব্যবহার হয়েছে', 'Where it was used')}>
        {!entries.usage.length && <Empty>{tr('এই সময়ে কোনো মাল ব্যবহার হয়নি।', 'No materials were used in this period.')}</Empty>}
        <ul className="divide-y divide-line">
          {entries.usage.map((u) => (
            <li key={u.id} className={`flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-sm ${u.reversed || u.reverses ? 'text-muted' : ''}`}>
              <span className="w-24">{formatDate(u.day)}</span>
              <span className="min-w-0 flex-1 basis-48"><b className="font-medium">{names.item(u.item_key)}</b><span className="block text-xs text-muted">{[names.stage(u.stage_id), u.note].filter(Boolean).join(' · ')}</span></span>
              <b className="font-semibold">{formatQuantity(u.quantity)} {names.unit(u.item_key)}</b>
              <Correct entry={u} kind="usage" name={`${names.item(u.item_key)} ${formatDate(u.day)}`} {...rest} />
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}

/**
 * Everything that happened on each day, newest first: the work done and how many worked, the material taken from the
 * stock, what was bought and what was paid to suppliers, with the day's totals. Corrected entries and their corrections
 * cancel out, so they are left out.
 */
export function DiaryList({ report: r, entries: e, data, admin, canEdit, open }: TabProps & { report: BuildReport; entries: Entries }) {
  const { tr, lang } = useApp();
  const names = useNames(data);
  const photos = useFiles('build_photo');
  const closed = data.plan.closed_through;
  const live = <T extends { reverses: string | null; reversed: boolean }>(list: T[]) => list.filter((x) => !x.reverses && !x.reversed);
  const costs = live(e.costs);
  const usage = live(e.usage);
  const payments = live(e.payments);
  const days = [...new Set([...r.diary.map((d) => d.day), ...costs.map((c) => c.day), ...usage.map((u) => u.day), ...payments.map((x) => x.day)])].sort().reverse();
  return (
    <Card title={tr('দৈনিক হিসাব', 'Daily record')} subtitle={tr(`${days.length} দিনের হিসাব`, `${days.length} ${days.length === 1 ? 'day' : 'days'}`)}>
      {!days.length && <Empty>{tr('এই সময়ে কিছু লেখা হয়নি।', 'Nothing was recorded in this period.')}</Empty>}
      <ol className="space-y-4">
        {days.map((day) => {
          const work = r.diary.filter((d) => d.day === day);
          const used = usage.filter((u) => u.day === day);
          const bought = costs.filter((c) => c.day === day);
          const paid = payments.filter((x) => x.day === day);
          const workers = work.reduce((a, d) => a + (d.workers ?? 0), 0);
          const spent = bought.reduce((a, c) => a + c.amount, 0);
          const out = paid.reduce((a, x) => a + x.amount, 0);
          return (
            <li key={day} className="rounded-xl border border-line p-4 text-sm">
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <h3 className="font-semibold">{formatDate(day)}</h3>
                {workers > 0 && <span className="text-muted">{tr(`${workers} জন কাজ করেছেন`, `${workers} worked`)}</span>}
                {r.money && spent !== 0 && <span className="text-muted">{tr(`খরচ ${formatMoney(spent)}`, `Spent ${formatMoney(spent)}`)}</span>}
                {r.money && out !== 0 && <span className="text-muted">{tr(`সাপ্লায়ারকে ${formatMoney(out)}`, `Paid to suppliers ${formatMoney(out)}`)}</span>}
              </div>
              {work.map((d) => (
                <div key={d.id} className="mt-3 border-t border-line pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <b className="font-medium">{tr('কাজ', 'Work')}</b>
                    {d.stage_id && <Badge tone="accent">{names.stage(d.stage_id)}</Badge>}
                    {d.progress !== null && <Badge tone="good">{d.progress}%</Badge>}
                    {d.workers !== null && <span className="text-muted">{tr(`${d.workers} জন`, `${d.workers} workers`)}</span>}
                    {admin && canEdit && !(closed && d.day <= closed) && <span className="ml-auto"><IconButton icon={Undo2} label={tr(`${formatDate(d.day)}: বাতিল করুন`, `${formatDate(d.day)}: cancel`)} onClick={() => open({ kind: 'reverse', entry: 'diary', id: d.id, name: formatDate(d.day) })} /></span>}
                  </div>
                  <p className="mt-1 whitespace-pre-line">{lang === 'en' ? d.body_en || d.body : d.body}</p>
                  <div className="no-print mt-2 flex flex-wrap items-center gap-3">
                    {photos.filter((f) => f.ref_id === d.id).map((f, n) => <FileButton key={f.id} id={f.id} name={tr(`ছবি ${n + 1}`, `Photo ${n + 1}`)} />)}
                    {canEdit && <UploadButton kind="build_photo" refId={d.id} label={tr('ছবি যোগ করুন', 'Add photo')} imagesOnly />}
                  </div>
                </div>
              ))}
              {used.length > 0 && (
                <div className="mt-3 border-t border-line pt-3">
                  <b className="font-medium">{tr('মাল ব্যবহার', 'Material used')}</b>
                  <ul className="mt-1 space-y-0.5">
                    {used.map((u) => <li key={u.id}>{names.item(u.item_key)}: {formatQuantity(u.quantity)} {names.unit(u.item_key)}<span className="text-muted">{[names.stage(u.stage_id), u.note].filter(Boolean).map((x) => ` · ${x}`).join('')}</span></li>)}
                  </ul>
                </div>
              )}
              {r.money && bought.length > 0 && (
                <div className="mt-3 border-t border-line pt-3">
                  <b className="font-medium">{tr('কেনাকাটা ও খরচ', 'Purchases and costs')}</b>
                  <ul className="mt-1 space-y-0.5">
                    {bought.map((c) => (
                      <li key={c.id} className="flex flex-wrap justify-between gap-x-4">
                        <span>{names.item(c.item_key)}: {formatQuantity(c.quantity)} {names.unit(c.item_key)}<span className="text-muted"> · {names.supplier(c.supplier_id) || tr('তখনই পরিশোধ', 'Paid at once')}</span></span>
                        <span className="tabular-nums">{formatMoney(c.amount)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {r.money && paid.length > 0 && (
                <div className="mt-3 border-t border-line pt-3">
                  <b className="font-medium">{tr('সাপ্লায়ারকে টাকা', 'Paid to suppliers')}</b>
                  <ul className="mt-1 space-y-0.5">
                    {paid.map((x) => <li key={x.id} className="flex flex-wrap justify-between gap-x-4"><span>{names.supplier(x.supplier_id)}</span><span className="tabular-nums">{formatMoney(x.amount)}</span></li>)}
                  </ul>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

export function SupplierTable({ report: r }: { report: BuildReport }) {
  const { tr, lang } = useApp();
  if (!r.suppliers.length) return <Empty>{tr('কোনো সাপ্লায়ারের হিসাব নেই।', 'There are no supplier accounts.')}</Empty>;
  return (
    <TableScroll>
      <table className="table min-w-[38rem]">
        <thead><tr><th>{tr('সাপ্লায়ার', 'Supplier')}</th><th className="num">{tr('আগের পাওনা', 'Owed before')}</th><th className="num">{tr('নতুন বিল', 'New bills')}</th><th className="num">{tr('পরিশোধ', 'Paid')}</th><th className="num">{tr('এখন পাওনা', 'Owed now')}</th></tr></thead>
        <tbody>
          {r.suppliers.map((s) => (
            <tr key={s.id}>
              <td className="font-medium">{lang === 'en' ? s.name_en || s.name : s.name}</td><td className="num">{formatMoney(s.opening)}</td><td className="num">{formatMoney(s.bills)}</td><td className="num">{formatMoney(s.paid)}</td>
              <td className="num font-semibold">{s.balance < 0 ? tr(`অগ্রিম ${formatMoney(-s.balance)}`, `${formatMoney(-s.balance)} in advance`) : formatMoney(s.balance)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}

export function Suppliers({ entries, data, report: r, ...rest }: TabProps & { entries: Entries; report: BuildReport }) {
  const { tr, pair } = useApp();
  const names = useNames(data);
  return (
    <>
      <Card title={tr('কার কত পাওনা', 'Supplier accounts')} action={rest.canEdit && <button type="button" className="btn" onClick={() => rest.open({ kind: 'supplier', supplier: null })}>{tr('নতুন সাপ্লায়ার', 'New supplier')}</button>}>
        <SupplierTable report={r} />
      </Card>
      <Card title={tr('টাকা দেওয়ার রেকর্ড', 'Payments made')}>
        {!entries.payments.length && <Empty>{tr('এই সময়ে কোনো টাকা দেওয়া হয়নি।', 'No payments were made in this period.')}</Empty>}
        <ul className="divide-y divide-line">
          {entries.payments.map((p) => (
            <li key={p.id} className={`flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-sm ${p.reversed || p.reverses ? 'text-muted' : ''}`}>
              <span className="w-24">{formatDate(p.day)}</span>
              <span className="min-w-0 flex-1 basis-48"><b className="font-medium">{names.supplier(p.supplier_id)}</b><span className="block text-xs text-muted">{[pair(PAID_BY[p.paid_by]), p.reference, p.note].filter(Boolean).join(' · ')}</span></span>
              <b className="font-semibold">{formatMoney(p.amount)}</b>
              <Correct entry={p} kind="payment" name={`${names.supplier(p.supplier_id)} ${formatDate(p.day)}`} {...rest} />
            </li>
          ))}
        </ul>
      </Card>
      {rest.admin && rest.canEdit && data.suppliers.length > 0 && (
        <Card title={tr('সাপ্লায়ারের তালিকা', 'All suppliers')} subtitle={tr('সব প্রকল্পে এই একই তালিকা', 'Shared by every project')}>
          <ul className="divide-y divide-line">
            {data.suppliers.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 py-2 text-sm">{names.supplier(s.id)}
                <IconButton icon={Pencil} label={tr(`${names.supplier(s.id)}: নাম বদলান`, `${names.supplier(s.id)}: rename`)} onClick={() => rest.open({ kind: 'supplier', supplier: s })} />
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
