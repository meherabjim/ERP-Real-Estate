/** Purchase requests, and contractors' agreements and bills, for one construction project. */
import { useState, type ReactNode } from 'react';
import { BackendError } from '../backend/types';
import { useApp, useData } from '../context/App';
import { BILL_STATUS, CATEGORIES, PAID_BY, REQUEST_STATUS, type BuildBill, type BuildContract, type BuildRequest, type Category } from '../lib/build';
import { formatDate, formatMoney, parseNumber, today } from '../lib/format';
import type { FileRow } from '../lib/models';
import { useNames, type BuildLists } from './build';
import { AddButton, Badge, Card, Empty, FileButton, FormDialog, Ready, TableScroll, UploadButton, type Field, type Values } from './ui';

interface Props {
  project: string; lists: BuildLists; admin: boolean; canEdit: boolean;
  /** The admin works alone on this project, so they may do every step. The server checks this too. */
  solo?: boolean;
  money: boolean; certify: boolean; running: boolean;
}
type Tone = 'neutral' | 'accent' | 'good' | 'warn' | 'bad';
const TONE: Record<string, Tone> = { requested: 'warn', submitted: 'warn', certified: 'accent', approved: 'good', rejected: 'bad' };
const quantity = (n: number) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 }).format(n);

function number(value: unknown, code: string) {
  const n = parseNumber(value);
  if (n === null) throw new BackendError(code);
  return n;
}
function need(v: Values, ...keys: string[]) {
  if (keys.some((k) => v[k] === undefined || v[k] === null || String(v[k]).trim() === '')) throw new BackendError('fill_required');
}
/** A person's name in the current language. */
function usePerson() {
  const { lang } = useApp();
  return (p: { name: string; name_en: string } | null) => (p ? (lang === 'en' ? p.name_en : p.name) || '—' : '—');
}
const Facts = ({ children }: { children: ReactNode }) => <p className="mt-1 text-sm text-muted">{children}</p>;

type RequestDialog = { kind: 'new'; key: string } | { kind: 'buy'; request: BuildRequest; key: string } | { kind: 'quote' | 'approve' | 'reject' | 'cancel'; request: BuildRequest };

export function Requests({ project, lists, admin, canEdit, money, running, solo = false }: Props) {
  const { me, backend, tr, pair } = useApp();
  const names = useNames(lists);
  const person = usePerson();
  const [dialog, setDialog] = useState<RequestDialog | null>(null);
  const result = useData(`build-requests-${project}`, (b) => b.rpc<BuildRequest[]>('list_build_requests', { p_project: project }));
  const close = () => setDialog(null);
  const note: Field = { name: 'note', label: tr('নোট', 'Note'), full: true };
  const reason: Field = { name: 'note', label: tr('কারণ', 'Reason'), type: 'textarea', required: true, full: true };
  const button = (label: string, onClick: () => void, main = false) => <button type="button" className={main ? 'btn btn-primary' : 'btn'} onClick={onClick}>{label}</button>;
  return (
    <Card
      title={tr('কেনার অনুমোদন', 'Purchase requests')} subtitle={tr('অনুরোধ, দর তুলনা, অনুমোদন, তারপর কেনা', 'Request, compare prices, approve, then buy')}
      action={canEdit && running && <AddButton onClick={() => setDialog({ kind: 'new', key: crypto.randomUUID() })}>{tr('কেনার অনুরোধ', 'New request')}</AddButton>}
    >
      <Ready result={result}>
        {(rows) => (
          <>
            {!rows.length && <Empty>{tr('এখনো কোনো অনুরোধ নেই।', 'There are no requests yet.')}</Empty>}
            <ul className="space-y-4">
              {rows.map((r) => {
                const left = r.quantity - r.bought;
                const low = Math.min(...r.quotes.map((q) => q.unit_price));
                const mine = r.requested_by === me!.id;
                const unit = names.unit(r.item_key);
                return (
                  <li key={r.id} className="rounded-xl border border-line p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <b className="font-semibold">{names.item(r.item_key)} · {quantity(r.quantity)} {unit}</b>
                      <Badge tone={TONE[r.status]}>{pair(REQUEST_STATUS[r.status])}</Badge>
                      {r.status === 'approved' && <Badge tone={left > 0 ? 'neutral' : 'good'}>{left > 0 ? tr(`কেনা বাকি ${quantity(left)} ${unit}`, `${quantity(left)} ${unit} left to buy`) : tr('পুরোটা কেনা হয়েছে', 'All bought')}</Badge>}
                    </div>
                    <Facts>{[r.ref_no, person(r.requester), tr(`${formatDate(r.needed_by)}-এর মধ্যে লাগবে`, `Needed by ${formatDate(r.needed_by)}`), names.stage(r.stage_id), r.note].filter(Boolean).join(' · ')}</Facts>
                    {r.decider && <Facts>{tr('সিদ্ধান্ত দিয়েছেন', 'Decided by')}: {[person(r.decider), r.decision_note].filter(Boolean).join(' · ')}</Facts>}
                    {r.quotes.length > 0 && (
                      <div className="mt-3"><TableScroll>
                        <table className="table min-w-[30rem]">
                          <thead><tr><th>{tr('সাপ্লায়ার', 'Supplier')}</th><th className="num">{tr('প্রতি এককের দর', 'Unit price')}</th><th className="num">{tr('মোট', 'Total')}</th><th><span className="sr-only">{tr('তুলনা', 'Comparison')}</span></th></tr></thead>
                          <tbody>
                            {r.quotes.map((q) => (
                              <tr key={q.id}>
                                <td className="font-medium">{names.supplier(q.supplier_id)}{q.note && <span className="block text-xs text-muted">{q.note}</span>}</td>
                                <td className="num">{formatMoney(q.unit_price)}</td><td className="num">{formatMoney(q.unit_price * r.quantity)}</td>
                                <td><span className="flex flex-wrap gap-1">
                                  {q.unit_price === low && <Badge tone="good">{tr('সবচেয়ে কম', 'Lowest')}</Badge>}
                                  {q.id === r.quote_id && <Badge tone="accent">{tr('অনুমোদিত', 'Approved')}</Badge>}
                                </span></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </TableScroll></div>
                    )}
                    {money && r.status === 'requested' && !r.quotes.length && <Facts>{tr('এখনো কোনো দর যোগ হয়নি।', 'No quotes have been added yet.')}</Facts>}
                    {canEdit && (
                      <div className="mt-3 flex flex-wrap gap-2 empty:hidden">
                        {money && r.status === 'requested' && button(tr('দর যোগ করুন', 'Add a quote'), () => setDialog({ kind: 'quote', request: r }))}
                        {admin && (!mine || solo) && r.status === 'requested' && r.quotes.length > 0 && button(tr('অনুমোদন দিন', 'Approve'), () => setDialog({ kind: 'approve', request: r }), true)}
                        {admin && (!mine || solo) && r.status === 'requested' && button(tr('অনুমোদন দেব না', 'Do not approve'), () => setDialog({ kind: 'reject', request: r }))}
                        {money && r.status === 'approved' && left > 0 && button(tr('এখন কিনুন', 'Record the purchase'), () => setDialog({ kind: 'buy', request: r, key: crypto.randomUUID() }), true)}
                        {(mine || admin) && (r.status === 'requested' || (r.status === 'approved' && r.bought === 0)) && button(tr('অনুরোধ বাতিল', 'Cancel request'), () => setDialog({ kind: 'cancel', request: r }))}
                      </div>
                    )}
                    {admin && mine && canEdit && r.status === 'requested' && <Facts>{tr('এটি আপনার অনুরোধ, তাই অন্য অ্যাডমিনকে অনুমোদন দিতে হবে।', 'This is your own request, so another admin must approve it.')}</Facts>}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Ready>
      {dialog?.kind === 'new' && (
        <FormDialog
          title={tr('কেনার অনুরোধ', 'New request')} initial={{ needed: today() }} onClose={close} saveLabel={tr('অনুরোধ পাঠান', 'Send request')}
          fields={[
            { name: 'category', label: tr('খাত', 'Category'), type: 'select', required: true, full: true, options: (Object.keys(CATEGORIES) as Category[]).filter((c) => c !== 'labour' && c !== 'fee').map((value) => ({ value, label: pair(CATEGORIES[value]) })) },
            ...(Object.keys(CATEGORIES) as Category[]).map((c): Field => ({
              name: `item_${c}`, label: tr('কী লাগবে', 'What is needed'), type: 'select', required: true, full: true, show: (v) => v.category === c,
              options: lists.items.filter((i) => i.active && i.category === c).map((i) => ({ value: i.key, label: `${names.item(i.key)} (${names.unit(i.key)})` })),
            })),
            { name: 'quantity', label: tr('পরিমাণ', 'Quantity'), type: 'number', required: true },
            { name: 'needed', label: tr('কবে লাগবে', 'Needed by'), type: 'date', required: true },
            { name: 'stage', label: tr('কাজের পর্যায়', 'Stage of work'), type: 'select', full: true, options: lists.stages.map((s) => ({ value: s.id, label: names.stage(s.id) })) },
            note,
          ]}
          onSave={(v) => {
            const item = v[`item_${v.category}`];
            need({ ...v, item }, 'item', 'quantity', 'needed');
            return backend.rpc('add_build_request', {
              p_project: project, p_item: item, p_quantity: number(v.quantity, 'invalid_quantity'), p_stage: v.stage || null,
              p_needed_by: v.needed, p_note: v.note ?? '', p_request_key: dialog.key,
            });
          }}
        />
      )}
      {dialog?.kind === 'quote' && (
        <FormDialog
          title={tr('সাপ্লায়ারের দর', 'Supplier quote')} onClose={close}
          fields={[
            { name: 'supplier', label: tr('সাপ্লায়ার', 'Supplier'), type: 'select', required: true, options: lists.suppliers.filter((s) => s.active).map((s) => ({ value: s.id, label: names.supplier(s.id) })), hint: lists.suppliers.length ? undefined : tr('আগে "সাপ্লায়ার" অংশে নাম যোগ করুন', 'Add a supplier under "Suppliers" first') },
            { name: 'price', label: tr('প্রতি এককের দর (৳)', 'Price for each unit (৳)'), type: 'number', required: true, suffix: names.unit(dialog.request.item_key) }, note,
          ]}
          onSave={(v) => {
            need(v, 'supplier', 'price');
            return backend.rpc('add_build_quote', { p_request: dialog.request.id, p_supplier: v.supplier, p_unit_price: number(v.price, 'invalid_amount'), p_note: v.note ?? '' });
          }}
        >
          <p className="text-sm text-muted">{tr('একই সাপ্লায়ারের নতুন দর দিলে আগের দরটি বদলে যাবে।', 'A new price from the same supplier replaces the old one.')}</p>
        </FormDialog>
      )}
      {dialog?.kind === 'approve' && (
        <FormDialog
          title={tr('কেনার অনুমোদন', 'Approve purchase')} initial={{ quote: dialog.request.quotes[0].id }} onClose={close} saveLabel={tr('অনুমোদন দিন', 'Approve')}
          fields={[
            {
              name: 'quote', label: tr('কার কাছ থেকে কেনা হবে', 'Buy from'), type: 'select', required: true, full: true,
              options: dialog.request.quotes.map((q) => ({ value: q.id, label: `${names.supplier(q.supplier_id)} · ${formatMoney(q.unit_price)}` })),
            },
            { name: 'note', label: tr('কারণ', 'Reason'), type: 'textarea', full: true, hint: tr('সবচেয়ে কম দরটি না নিলে কারণ লিখতেই হবে', 'Required if this is not the lowest price') },
          ]}
          onSave={(v) => backend.rpc('decide_build_request', { p_id: dialog.request.id, p_approve: true, p_quote: v.quote || null, p_note: v.note ?? '' })}
        />
      )}
      {dialog?.kind === 'reject' && (
        <FormDialog
          title={tr('অনুমোদন দেব না', 'Do not approve')} danger onClose={close} fields={[reason]}
          onSave={(v) => backend.rpc('decide_build_request', { p_id: dialog.request.id, p_approve: false, p_quote: null, p_note: v.note ?? '' })}
        />
      )}
      {dialog?.kind === 'cancel' && (
        <FormDialog
          title={tr('অনুরোধ বাতিল', 'Cancel request')} danger onClose={close} fields={[]} saveLabel={tr('বাতিল করুন', 'Cancel it')}
          onSave={() => backend.rpc('cancel_build_request', { p_id: dialog.request.id })}
        >
          <p className="text-sm">{dialog.request.ref_no} · {names.item(dialog.request.item_key)}</p>
        </FormDialog>
      )}
      {dialog?.kind === 'buy' && (
        <FormDialog
          title={tr('কেনার রেকর্ড', 'Record the purchase')} onClose={close}
          initial={{ day: today(), quantity: dialog.request.quantity - dialog.request.bought, paid_by: 'cash' }}
          fields={[
            { name: 'day', label: tr('তারিখ', 'Date'), type: 'date', required: true },
            { name: 'quantity', label: tr('পরিমাণ', 'Quantity'), type: 'number', required: true, suffix: names.unit(dialog.request.item_key) },
            { name: 'paid_now', label: tr('এখন কত দিয়েছেন (৳)', 'Paid now (৳)'), type: 'number', hint: tr('বাকি টাকা পাওনা থাকবে', 'The rest is still owed') },
            { name: 'paid_by', label: tr('কীভাবে দেওয়া হয়েছে', 'Paid by'), type: 'select', options: Object.keys(PAID_BY).map((value) => ({ value, label: pair(PAID_BY[value]) })), show: (v) => Boolean(v.paid_now) },
            { name: 'invoice', label: tr('চালান নম্বর', 'Invoice number') }, note,
          ]}
          onSave={(v) => {
            need(v, 'day', 'quantity');
            return backend.rpc('buy_build_request', {
              p_id: dialog.request.id, p_day: v.day, p_quantity: number(v.quantity, 'invalid_quantity'), p_invoice: v.invoice ?? '', p_note: v.note ?? '',
              p_paid_now: v.paid_now ? number(v.paid_now, 'invalid_amount') : 0, p_paid_by: v.paid_by || 'cash', p_request_key: dialog.key,
            });
          }}
        >
          {dialog.request.quotes.filter((q) => q.id === dialog.request.quote_id).map((q) => (
            <p key={q.id} className="text-sm">{names.item(dialog.request.item_key)} · {names.supplier(q.supplier_id)} · <b className="font-semibold">{formatMoney(q.unit_price)}</b></p>
          ))}
        </FormDialog>
      )}
    </Card>
  );
}

type BillDialog =
  | { kind: 'contract' } | { kind: 'bill'; contract: BuildContract; key: string } | { kind: 'release'; contract: BuildContract }
  | { kind: 'certify' | 'approve' | 'reject' | 'reverse'; bill: BuildBill };

export function Bills({ project, lists, admin, canEdit, money, certify, running, solo = false }: Props) {
  const { me, backend, tr, pair, lang } = useApp();
  const names = useNames(lists);
  const person = usePerson();
  const [dialog, setDialog] = useState<BillDialog | null>(null);
  const result = useData(`build-contracts-${project}`, (b) => b.rpc<BuildContract[]>('list_build_contracts', { p_project: project }));
  const files = useData('files-bill_doc', (b) => b.select<FileRow>('files', { eq: { kind: 'bill_doc' }, order: 'created_at' })).data ?? [];
  const close = () => setDialog(null);
  const reason: Field = { name: 'note', label: tr('কারণ', 'Reason'), type: 'textarea', required: true, full: true };
  const button = (label: string, onClick: () => void, main = false) => <button type="button" className={main ? 'btn btn-primary' : 'btn'} onClick={onClick}>{label}</button>;
  return (
    <Card
      title={tr('ঠিকাদারের বিল', 'Contractor bills')} subtitle={tr('বিল জমা, প্রকৌশলীর যাচাই, তারপর অ্যাডমিনের অনুমোদন', 'Submit, engineer check, then admin approval')}
      action={admin && canEdit && <AddButton onClick={() => setDialog({ kind: 'contract' })}>{tr('নতুন ঠিকাদারি চুক্তি', 'New contract')}</AddButton>}
    >
      <Ready result={result}>
        {(rows) => (
          <>
            {!rows.length && <Empty>{tr('এখনো কোনো ঠিকাদারি চুক্তি নেই।', 'There are no contracts yet.')}</Empty>}
            <ul className="space-y-5">
              {rows.map((c) => {
                const open = c.bills.some((b) => b.status === 'submitted' || b.status === 'certified');
                const last = c.bills.filter((b) => b.status === 'approved').sort((a, b) => b.certified_pct! - a.certified_pct!)[0];
                const kept = c.bills.filter((b) => b.status === 'approved').reduce((a, b) => a + (b.retention ?? 0), 0);
                return (
                  <li key={c.id} className="rounded-xl border border-line p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <b className="font-semibold">{lang === 'bn' ? c.title_bn : c.title_en}</b>
                        <Facts>{[c.ref_no, names.supplier(c.supplier_id), names.stage(c.stage_id)].filter(Boolean).join(' · ')}</Facts>
                      </div>
                      <Badge tone={c.done >= 100 ? 'good' : 'accent'}>{tr(`অনুমোদিত কাজ ${c.done}%`, `${c.done}% approved`)}</Badge>
                    </div>
                    {money && (
                      <Facts>
                        {tr('চুক্তির টাকা', 'Contract amount')}: <b className="font-semibold text-ink">{formatMoney(c.amount)}</b> · {c.released_at
                          ? tr(`আটকে রাখা ${formatMoney(kept)} ছাড়া হয়েছে`, `${formatMoney(kept)} retention released`)
                          : tr(`আটকে রাখা ${formatMoney(kept)} (${c.retention_pct}%)`, `${formatMoney(kept)} kept back (${c.retention_pct}%)`)}
                      </Facts>
                    )}
                    <ul className="mt-3 divide-y divide-line border-t border-line empty:hidden">
                      {c.bills.map((b) => (
                        <li key={b.id} className="py-3 text-sm">
                          <div className="flex flex-wrap items-center gap-2">
                            <b className="font-medium">{b.ref_no}</b><Badge tone={TONE[b.status]}>{pair(BILL_STATUS[b.status])}</Badge>
                            {money && b.gross != null && <b className="ml-auto font-semibold">{formatMoney(b.gross)}</b>}
                          </div>
                          <Facts>{[
                            formatDate(b.day), tr(`দাবি ${b.claimed_pct}%`, `Claimed ${b.claimed_pct}%`), b.certified_pct !== null && tr(`যাচাই ${b.certified_pct}%`, `Certified ${b.certified_pct}%`),
                            money && b.retention != null && tr(`আটকে রাখা ${formatMoney(b.retention)}`, `${formatMoney(b.retention)} kept back`),
                          ].filter(Boolean).join(' · ')}</Facts>
                          <Facts>{[
                            tr(`জমা: ${person(b.submitter)}`, `Submitted: ${person(b.submitter)}`), b.certifier && tr(`যাচাই: ${person(b.certifier)}`, `Certified: ${person(b.certifier)}`),
                            b.decider && tr(`সিদ্ধান্ত: ${person(b.decider)}`, `Decided: ${person(b.decider)}`), b.note, b.certify_note, b.decision_note,
                          ].filter(Boolean).join(' · ')}</Facts>
                          <div className="no-print mt-2 flex flex-wrap items-center gap-2 empty:hidden">
                            {files.filter((f) => f.ref_id === b.id).map((f, n) => <FileButton key={f.id} id={f.id} name={tr(`কাগজ ${n + 1}`, `Document ${n + 1}`)} />)}
                            {canEdit && b.status === 'submitted' && <UploadButton kind="bill_doc" refId={b.id} label={tr('মাপ বা বিলের কাগজ', 'Add bill or measurements')} />}
                            {canEdit && certify && b.status === 'submitted' && (solo || b.submitted_by !== me!.id) && button(tr('কাজ যাচাই করুন', 'Certify the work'), () => setDialog({ kind: 'certify', bill: b }), true)}
                            {canEdit && admin && b.status === 'certified' && (solo || ![b.submitted_by, b.certified_by].includes(me!.id)) && button(tr('অনুমোদন দিন', 'Approve'), () => setDialog({ kind: 'approve', bill: b }), true)}
                            {canEdit && admin && ['submitted', 'certified'].includes(b.status) && button(tr('ফিরিয়ে দিন', 'Reject'), () => setDialog({ kind: 'reject', bill: b }))}
                            {canEdit && admin && b === last && !open && !c.released_at && button(tr('বিল বাতিল করুন', 'Reverse this bill'), () => setDialog({ kind: 'reverse', bill: b }))}
                          </div>
                          {canEdit && admin && !solo && b.status === 'certified' && [b.submitted_by, b.certified_by].includes(me!.id) && <Facts>{tr('আপনি বিলটি জমা দিয়েছেন বা যাচাই করেছেন, তাই অন্য অ্যাডমিনকে অনুমোদন দিতে হবে।', 'You submitted or certified this bill, so another admin must approve it.')}</Facts>}
                        </li>
                      ))}
                    </ul>
                    {canEdit && (
                      <div className="mt-3 flex flex-wrap gap-2 empty:hidden">
                        {running && !open && c.done < 100 && button(tr('বিল জমা দিন', 'Submit a bill'), () => setDialog({ kind: 'bill', contract: c, key: crypto.randomUUID() }))}
                        {admin && !open && c.done >= 100 && !c.released_at && kept > 0 && button(tr('আটকে রাখা টাকা ছাড়ুন', 'Release the retention'), () => setDialog({ kind: 'release', contract: c }), true)}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Ready>
      {dialog?.kind === 'contract' && (
        <FormDialog
          title={tr('নতুন ঠিকাদারি চুক্তি', 'New contract')} initial={{ retention: 5 }} onClose={close}
          fields={[
            { name: 'title_bn', label: tr('কাজের নাম (বাংলায়)', 'Work, in Bangla'), required: true }, { name: 'title_en', label: tr('কাজের নাম (ইংরেজিতে)', 'Work, in English'), required: true },
            { name: 'supplier', label: tr('ঠিকাদার', 'Contractor'), type: 'select', required: true, options: lists.suppliers.filter((s) => s.active).map((s) => ({ value: s.id, label: names.supplier(s.id) })), hint: tr('আগে "সাপ্লায়ার" অংশে ঠিকাদারের নাম যোগ করুন', 'First add the contractor under "Suppliers"') },
            { name: 'stage', label: tr('কাজের পর্যায়', 'Stage of work'), type: 'select', required: true, options: lists.stages.map((s) => ({ value: s.id, label: names.stage(s.id) })) },
            { name: 'amount', label: tr('চুক্তির মোট টাকা (৳)', 'Total amount (৳)'), type: 'number', required: true },
            { name: 'retention', label: tr('প্রতি বিলে কত আটকে রাখা হবে', 'Kept back from each bill'), type: 'number', required: true, suffix: '%', hint: tr('সই করা চুক্তি দেখে দিন', 'Use the rate in the signed contract') },
          ]}
          onSave={(v) => {
            need(v, 'title_bn', 'title_en', 'supplier', 'stage', 'amount', 'retention');
            return backend.rpc('add_build_contract', {
              p_project: project, p_supplier: v.supplier, p_stage: v.stage, p_title_bn: v.title_bn, p_title_en: v.title_en,
              p_amount: number(v.amount, 'invalid_amount'), p_retention: number(v.retention, 'invalid_percent'),
            });
          }}
        >
          <p className="text-sm text-muted">{tr('সেভ করার পরে চুক্তির টাকা ও হার বদলানো যাবে না।', 'The amount and rate cannot be changed after saving.')}</p>
        </FormDialog>
      )}
      {dialog?.kind === 'bill' && (
        <FormDialog
          title={tr('বিল জমা দিন', 'Submit a bill')} initial={{ day: today() }} onClose={close}
          fields={[
            { name: 'day', label: tr('বিলের তারিখ', 'Bill date'), type: 'date', required: true },
            { name: 'claimed', label: tr('শুরু থেকে এ পর্যন্ত মোট কাজ', 'All work done so far'), type: 'number', required: true, suffix: '%', hint: tr(`আগের অনুমোদিত কাজ ${dialog.contract.done}%`, `${dialog.contract.done}% is already approved`) },
            { name: 'note', label: tr('নোট', 'Note'), full: true },
          ]}
          onSave={(v) => {
            need(v, 'day', 'claimed');
            return backend.rpc('submit_build_bill', { p_contract: dialog.contract.id, p_day: v.day, p_claimed: number(v.claimed, 'bill_percent'), p_note: v.note ?? '', p_request_key: dialog.key });
          }}
        />
      )}
      {dialog?.kind === 'certify' && (
        <FormDialog
          title={tr('কাজ যাচাই করুন', 'Certify the work')} initial={{ percent: dialog.bill.claimed_pct }} onClose={close} saveLabel={tr('যাচাই করা হলো', 'Certify')}
          fields={[
            { name: 'percent', label: tr('মেপে পাওয়া মোট কাজ', 'Measured work so far'), type: 'number', required: true, suffix: '%', hint: tr(`দাবি ${dialog.bill.claimed_pct}%, এর চেয়ে বেশি দেওয়া যাবে না`, `Claimed: ${dialog.bill.claimed_pct}%. You cannot certify more.`) },
            { name: 'note', label: tr('মাপের নোট', 'Measurement note'), type: 'textarea', full: true, hint: tr('দাবির চেয়ে কম দিলে কারণ লিখতেই হবে', 'Required if it is less than the claim') },
          ]}
          onSave={(v) => backend.rpc('certify_build_bill', { p_id: dialog.bill.id, p_percent: number(v.percent, 'bill_percent'), p_note: v.note ?? '' })}
        >
          <p className="text-sm text-muted">{tr('নিজে সাইটে গিয়ে মাপার পরেই যাচাই করুন।', 'Certify only after measuring the work at the site yourself.')}</p>
        </FormDialog>
      )}
      {dialog?.kind === 'approve' && (
        <FormDialog
          title={tr('বিল অনুমোদন', 'Approve bill')} onClose={close} saveLabel={tr('অনুমোদন দিন', 'Approve')} fields={[{ name: 'note', label: tr('নোট', 'Note'), full: true }]}
          onSave={(v) => backend.rpc('decide_build_bill', { p_id: dialog.bill.id, p_approve: true, p_note: v.note ?? '' })}
        >
          <p className="text-sm">{dialog.bill.ref_no} · {tr(`যাচাই করা কাজ ${dialog.bill.certified_pct}%`, `${dialog.bill.certified_pct}% certified`)}</p>
          <p className="text-sm text-muted">{tr('অনুমোদন দিলে প্রকল্পের খরচে ও ঠিকাদারের পাওনায় নিজে থেকে যোগ হবে।', 'This adds it to the project’s costs and to what the contractor is owed.')}</p>
        </FormDialog>
      )}
      {dialog?.kind === 'reject' && (
        <FormDialog
          title={tr('বিল ফিরিয়ে দিন', 'Reject bill')} danger onClose={close} fields={[reason]}
          onSave={(v) => backend.rpc('decide_build_bill', { p_id: dialog.bill.id, p_approve: false, p_note: v.note ?? '' })}
        />
      )}
      {dialog?.kind === 'reverse' && (
        <FormDialog
          title={tr('বিল বাতিল করুন', 'Reverse bill')} danger onClose={close} fields={[reason]}
          onSave={(v) => backend.rpc('reverse_build_bill', { p_id: dialog.bill.id, p_reason: v.note ?? '' })}
        >
          <p className="text-sm text-muted">{tr('বিলটি রেকর্ডে থাকবে। আজকের তারিখে এর খরচের উল্টো এন্ট্রি যোগ হবে।', 'The bill stays on record. An opposite entry for its cost is added today.')}</p>
        </FormDialog>
      )}
      {dialog?.kind === 'release' && (
        <FormDialog
          title={tr('আটকে রাখা টাকা ছাড়ুন', 'Release the retention')} danger onClose={close} saveLabel={tr('ছাড়ুন', 'Release')}
          fields={[{ name: 'sure', label: tr('সব কাজ শেষ, আর ত্রুটি নেই দেখেছি', 'I have checked that all the work is finished and has no defects'), type: 'checkbox', required: true, full: true }]}
          onSave={(v) => {
            if (v.sure !== true) throw new BackendError('fill_required');
            return backend.rpc('release_retention', { p_contract: dialog.contract.id });
          }}
        >
          <p className="text-sm text-muted">{tr('এটি আর ফেরানো যাবে না। এরপর "সাপ্লায়ারকে টাকা" থেকে টাকা দেওয়া যাবে।', 'This cannot be undone. You can then pay it using "Pay a supplier".')}</p>
        </FormDialog>
      )}
    </Card>
  );
}
