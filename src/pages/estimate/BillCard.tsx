/**
 * The bill of quantities on the estimate page (full round, phase 5): numbered items by floor with subtotals and the
 * grand total, each item's measurement sheet, the waste in it and its materials and labour, the Excel file with
 * formulas, and a comparison between two saved versions of the estimate.
 */
import { Fragment, useMemo, useState } from 'react';
import { Download, GitCompare, ListOrdered } from 'lucide-react';
import { useApp, useData } from '../../context/App';
import { Card } from '../../components/ui';
import { billOfQuantities, compareBills, versionsFromAudit, type AuditEntry, type Bill, type BillItem } from '../../estimator/bill';
import { unitName } from '../../estimator/fields';
import { wholeMoney } from '../../estimator/tables';
import type { Inputs, Result } from '../../estimator/calc';
import { formatDateTime, formatNumber, saveBlob, today } from '../../lib/format';

const qty = (x: number) => formatNumber(Math.round(x * 100) / 100);
type Worked = { inputs: Inputs; result: Result };
const size = (x: number | null) => (x === null ? '' : formatNumber(Math.round(x * 1000) / 1000));

export function BillCard({ inputs, result, title, estimateId, compute }: {
  inputs: Inputs; result: Result; title: string;
  /** The saved estimate, for comparing its versions; null for one not saved yet. */
  estimateId: string | null;
  /** The result of a saved version's values, worked out the way the page opens a saved estimate. */
  compute: (saved: Inputs) => Worked | null;
}) {
  const { tr, lang } = useApp();
  const bill = useMemo(() => billOfQuantities(inputs, result), [inputs, result]);
  const [open, setOpen] = useState<string | null>(null);
  const [comparing, setComparing] = useState(false);
  async function excel() {
    const { billXlsx } = await import('../../estimator/billExcel');
    const data = await billXlsx(bill, { lang, title, date: today() });
    saveBlob(new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      `${title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'estimate'} ${tr('পরিমাণের তালিকা', 'bill of quantities')}.xlsx`);
  }
  return (
    <Card icon={ListOrdered} title={tr('পরিমাণের তালিকা (বিল অব কোয়ান্টিটি)', 'Bill of quantities')}
      subtitle={tr('এস্টিমেটের নিজের পরিমাণ ও দরে, তলা অনুযায়ী', 'From the estimate\'s own quantities and rates, floor by floor')}>
      <div className="mb-3 flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={() => { void excel(); }}><Download size={16} aria-hidden />{tr('এক্সেল ফাইল', 'Excel file')}</button>
        {estimateId && (
          <button type="button" className="btn" aria-pressed={comparing} onClick={() => setComparing((c) => !c)}><GitCompare size={16} aria-hidden />{tr('সেভ করা সংস্করণ মেলান', 'Compare saved versions')}</button>
        )}
      </div>
      {comparing && estimateId && <Versions id={estimateId} compute={compute} />}
      <div className="overflow-x-auto">
        <table className="table text-sm" data-testid="bill">
          <thead>
            <tr>
              <th>{tr('ক্রম', 'Item')}</th><th>{tr('বিবরণ', 'Description')}</th><th>{tr('একক', 'Unit')}</th>
              <th className="num">{tr('পরিমাণ', 'Quantity')}</th><th className="num">{tr('দর', 'Rate')}</th><th className="num">{tr('টাকা', 'Amount')}</th>
              <th className="num">{tr('অপচয় ধরা', 'Waste included')}</th><th className="num">{tr('উপকরণ', 'Materials')}</th><th className="num">{tr('মজুরি', 'Labour')}</th>
            </tr>
          </thead>
          <tbody>
            {bill.sections.map((s) => (
              <Fragment key={s.id}>
                <tr><th colSpan={9} className="text-left">{s.name[lang]}</th></tr>
                {s.items.map((x) => (
                  <Fragment key={x.key}>
                    <tr data-testid="bill-item">
                      <td>{x.no}</td>
                      <td>
                        <button type="button" className="text-left underline decoration-dotted" aria-expanded={open === x.key}
                          onClick={() => setOpen(open === x.key ? null : x.key)}>{x.description[lang]}</button>
                      </td>
                      <td>{unitName(x.unit, lang)}</td>
                      <td className="num">{qty(x.qty)}</td><td className="num">{qty(x.rate)}</td><td className="num">{wholeMoney(x.amount)}</td>
                      <td className="num">{x.wastage > 0 ? `${wholeMoney(x.wastage)} (${x.wastePct.toFixed(1)}%)` : ''}</td>
                      <td className="num">{x.material === null ? '' : wholeMoney(x.material)}</td>
                      <td className="num">{x.labour === null ? '' : wholeMoney(x.labour)}</td>
                    </tr>
                    {open === x.key && <tr><td /><td colSpan={8}><Measure item={x} /></td></tr>}
                  </Fragment>
                ))}
                <tr data-testid="bill-subtotal"><td /><th className="text-left" colSpan={4}>{tr(`উপমোট: ${s.name.bn}`, `Subtotal: ${s.name.en}`)}</th><th className="num">{wholeMoney(s.subtotal)}</th><td colSpan={3} /></tr>
              </Fragment>
            ))}
            <tr><td /><th className="text-left" colSpan={4}>{tr('সর্বমোট', 'Grand total')}</th><th className="num" data-testid="bill-total">{wholeMoney(bill.total)}</th><td colSpan={3} /></tr>
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-sm text-muted">{tr('উপকরণ ও মজুরি খালি থাকলে সেটি পুরো কাজের দরে ধরা। গণপূর্ত রেট শিডিউলের কোড এখনো বসানো হয়নি: মালিক বা প্রকৌশলী বর্তমান শিডিউল থেকে বসাবেন।',
        'Where materials and labour are blank, the item is priced as finished work. The PWD schedule of rates codes are not filled in yet: the owner or the engineer adds them from the current schedule.')}</p>
    </Card>
  );
}

function Measure({ item }: { item: BillItem }) {
  const { tr, lang } = useApp();
  const m = item.measure;
  return (
    <div className="rounded-lg bg-sunken p-2" data-testid="measure">
      {item.detail && <p className="mb-1 text-muted">{tr('পুরো ভবনে: ', 'Whole building: ')}{item.detail[lang]}</p>}
      <table className="table text-sm">
        <thead><tr><th>{tr('বিবরণ', 'Description')}</th><th className="num">{tr('সংখ্যা', 'Nos')}</th><th className="num">{tr('দৈর্ঘ্য', 'Length')}</th><th className="num">{tr('প্রস্থ', 'Breadth')}</th><th className="num">{tr('গভীরতা', 'Depth')}</th><th className="num">{tr('পরিমাণ', 'Quantity')}</th></tr></thead>
        <tbody>
          {m.lines.map((x, k) => (
            <tr key={k}><td>{x.text[lang]}</td><td className="num">{size(x.nos)}</td><td className="num">{size(x.l)}</td><td className="num">{size(x.b)}</td><td className="num">{size(x.d)}</td><td className="num">{qty(x.qty)}</td></tr>
          ))}
          <tr><th className="text-left" colSpan={5}>{tr('পুরো ভবনে', 'Whole building')}</th><th className="num">{qty(m.building)} {unitName(item.unit, lang)}</th></tr>
          {m.share !== 1 && <tr><th className="text-left" colSpan={5}>{m.shareText?.[lang]}</th><th className="num">{qty(item.qty)} {unitName(item.unit, lang)}</th></tr>}
        </tbody>
      </table>
    </div>
  );
}

function Versions({ id, compute }: { id: string; compute: (saved: Inputs) => Worked | null }) {
  const { tr, lang } = useApp();
  const log = useData(`estimate-versions-${id}`, (b) => b.select<AuditEntry>('audit_log', { eq: { table_name: 'estimates', row_id: id }, order: 'id' }));
  const versions = useMemo(() => versionsFromAudit(log.data ?? []), [log.data]);
  const [pick, setPick] = useState<[number, number] | null>(null);
  const [a, b] = pick ?? [Math.max(0, versions.length - 2), versions.length - 1];
  const diff = useMemo(() => {
    if (versions.length < 2 || a === b) return null;
    const bills = [versions[a], versions[b]].map((v) => { const w = compute(v.inputs); return w ? billOfQuantities(w.inputs, w.result) : null; });
    return bills[0] && bills[1] ? compareBills(bills[0] as Bill, bills[1] as Bill) : null;
  }, [versions, a, b, compute]);
  if (log.error) return <p className="mb-3 text-sm text-bad">{tr('আগের সংস্করণগুলো পড়া যায়নি।', 'The earlier versions could not be read.')}</p>;
  if (!log.data) return <p className="mb-3 text-sm text-muted">{tr('আগের সংস্করণ খোঁজা হচ্ছে…', 'Looking for the earlier versions…')}</p>;
  if (versions.length < 2) return <p className="mb-3 text-sm text-muted">{tr('এই এস্টিমেটের একটিই সেভ করা সংস্করণ আছে।', 'This estimate has only one saved version.')}</p>;
  const label = (k: number) => tr(`সংস্করণ ${versions[k].revision}, ${formatDateTime(versions[k].at)}`, `Version ${versions[k].revision}, ${formatDateTime(versions[k].at)}`);
  const select = (which: 0 | 1, value: number) => setPick(which === 0 ? [value, b] : [a, value]);
  return (
    <div className="mb-4 rounded-lg border border-line p-3" data-testid="versions">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
        <select className="input w-auto" aria-label={tr('আগের সংস্করণ', 'Earlier version')} value={a} onChange={(e) => select(0, Number(e.target.value))}>
          {versions.map((_, k) => <option key={k} value={k}>{label(k)}</option>)}
        </select>
        <span>{tr('থেকে', 'to')}</span>
        <select className="input w-auto" aria-label={tr('পরের সংস্করণ', 'Later version')} value={b} onChange={(e) => select(1, Number(e.target.value))}>
          {versions.map((_, k) => <option key={k} value={k}>{label(k)}</option>)}
        </select>
      </div>
      <p className="mb-2 text-sm text-muted">{tr('দুটিই আজকের নিয়মে আবার হিসাব করা, প্রতিটির নিজের সেভ করা মান ও দরে।', 'Both are worked out again with today\'s rules, each with its own saved values and rates.')}</p>
      {!diff ? <p className="text-sm">{tr('একই সংস্করণ বাছাই করা হয়েছে।', 'The same version is chosen twice.')}</p> : (
        <div className="overflow-x-auto">
          <table className="table text-sm">
            <thead><tr><th>{tr('অংশ', 'Section')}</th><th>{tr('বিবরণ', 'Description')}</th><th className="num">{tr('আগের পরিমাণ', 'Quantity before')}</th><th className="num">{tr('পরের পরিমাণ', 'Quantity after')}</th><th className="num">{tr('আগের টাকা', 'Amount before')}</th><th className="num">{tr('পরের টাকা', 'Amount after')}</th><th className="num">{tr('পার্থক্য', 'Difference')}</th></tr></thead>
            <tbody>
              {diff.changes.length === 0 && <tr><td colSpan={7}>{tr('কোনো আইটেম বদলায়নি।', 'No item changed.')}</td></tr>}
              {diff.changes.map((c) => (
                <tr key={c.key}><td>{c.section[lang]}</td><td>{c.description[lang]}</td><td className="num">{qty(c.qtyBefore)}</td><td className="num">{qty(c.qtyAfter)}</td>
                  <td className="num">{wholeMoney(c.amountBefore)}</td><td className="num">{wholeMoney(c.amountAfter)}</td><td className="num">{wholeMoney(c.amountAfter - c.amountBefore)}</td></tr>
              ))}
              <tr><th className="text-left" colSpan={4}>{tr('মোট', 'Total')}</th><th className="num">{wholeMoney(diff.totalBefore)}</th><th className="num">{wholeMoney(diff.totalAfter)}</th><th className="num">{wholeMoney(diff.totalAfter - diff.totalBefore)}</th></tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
