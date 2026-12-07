/** Flats, shops and parking. Admins manage units and agreements. Customers see only their own agreements and what they owe. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Building, Car, Megaphone, Pencil, Printer, Store, type LucideIcon } from 'lucide-react';
import { BackendError } from '../backend/types';
import { FlatRequests, ListingForm } from '../components/FlatRequests';
import { AddButton, Badge, Card, Empty, FileButton, FormDialog, IconButton, Notice, PageHeader, Ready, TableScroll, UploadButton, type Values } from '../components/ui';
import { useApp, useData } from '../context/App';
import { formatDate, formatMoney, formatNumber, parseNumber, requireNumber, today } from '../lib/format';
import { isCustomer, type Due, type FileRow, type Profile, type Project } from '../lib/models';
import {
  AGREEMENT_KINDS, AGREEMENT_STATUS, CHARGE_KINDS, splitPrice, UNIT_KINDS, type Agreement, type Charge, type Installment, type Unit,
} from '../lib/property';

interface Data {
  units: Unit[]; agreements: Agreement[]; charges: Charge[]; dues: Due[]; files: FileRow[]; people: Profile[]; projects: Project[];
}
type Dialog = { kind: 'unit'; unit: Unit | null } | { kind: 'agreement'; agreement: Agreement | null } | { kind: 'activate' | 'end'; agreement: Agreement } | { kind: 'listing'; unit: Unit };

const ICONS: Record<Unit['kind'], LucideIcon> = { flat: Building, shop: Store, parking: Car };
const TONE = { draft: 'warn', active: 'good', ended: 'neutral', cancelled: 'neutral' } as const;
const empty = (v: unknown) => v === undefined || v === null || String(v).trim() === '';


/** One instalment on each line: a date, then an amount. Dates can be 2027-01-31 or 31/01/2027. */
function readLines(text: string): Installment[] {
  return text.split('\n').map((x) => x.trim()).filter(Boolean).map((line) => {
    const [first, ...rest] = line.split(/\s+/);
    const date = first.replace(/[০-৯]/g, (c) => String(c.charCodeAt(0) - 0x09e6));
    const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(date);
    const day = dmy ? `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}` : date;
    const valid = /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day)) && new Date(day).toISOString().startsWith(day);
    const amount = parseNumber(rest.join(''));
    if (!valid || amount === null) throw new BackendError('installments_wrong');
    return { due_on: day, amount };
  });
}

export default function Property() {
  const { me, backend, tr } = useApp();
  const admin = me!.role === 'super_admin';
  const canEdit = admin && !backend.viewing;
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const result = useData('property', async (b): Promise<Data> => {
    const [units, agreements, charges, dues, files, people, projects] = await Promise.all([
      b.select<Unit>('property_units', { order: 'code' }), b.select<Agreement>('property_agreements', { order: 'ref_no', desc: true }),
      b.select<Charge>('property_charges', { order: 'period' }), b.rpc<Due[]>('list_dues'),
      b.select<FileRow>('files', { eq: { kind: 'agreement' }, order: 'created_at' }),
      admin ? b.select<Profile>('profiles', { order: 'full_name' }) : [], admin ? b.select<Project>('projects', { order: 'code' }) : [],
    ]);
    // Deleted people stay on their old agreements, but cannot be chosen for a new one.
    return { units, agreements, charges, dues, files, people: people.filter((p) => !p.deleted_at), projects };
  });
  return (
    <div className="space-y-5">
      <PageHeader title={admin ? tr('ফ্ল্যাট, দোকান ও ভাড়া', 'Flats, shops and rent') : tr('আমার ফ্ল্যাট ও ভাড়া', 'My flat and rent')}>
        <button type="button" className="btn" onClick={() => window.print()}><Printer size={16} aria-hidden />{tr('প্রিন্ট বা PDF', 'Print or PDF')}</button>
        {canEdit && <button type="button" className="btn" onClick={() => setDialog({ kind: 'unit', unit: null })}>{tr('নতুন ফ্ল্যাট বা দোকান', 'New flat or shop')}</button>}
        {canEdit && <AddButton onClick={() => setDialog({ kind: 'agreement', agreement: null })}>{tr('নতুন চুক্তি', 'New agreement')}</AddButton>}
      </PageHeader>
      <Ready result={result}>
        {(data) => (
          <>
            {admin && <FlatRequests units={data.units} people={data.people} canEdit={canEdit} />}
            {admin && <Units data={data} canEdit={canEdit} edit={(unit) => setDialog({ kind: 'unit', unit })} list={(unit) => setDialog({ kind: 'listing', unit })} />}
            <section className="space-y-4" aria-label={tr('চুক্তি', 'Agreements')}>
              {admin && <h2 className="text-lg font-semibold">{tr('চুক্তি', 'Agreements')}</h2>}
              {!data.agreements.length && <Empty>{admin ? tr('এখনো কোনো চুক্তি নেই।', 'There are no agreements yet.') : tr('আপনার নামে কোনো ফ্ল্যাট, দোকান বা ভাড়ার চুক্তি নেই।', 'You have no flat, shop or rent agreements.')}</Empty>}
              {data.agreements.map((a) => <AgreementCard key={a.id} agreement={a} data={data} admin={admin} canEdit={canEdit} open={setDialog} />)}
            </section>
            {dialog?.kind === 'listing' && <ListingForm unit={dialog.unit} onClose={() => setDialog(null)} />}
            {dialog && dialog.kind !== 'listing' && <Dialogs dialog={dialog} data={data} onClose={() => setDialog(null)} />}
          </>
        )}
      </Ready>
    </div>
  );
}

function Units({ data, canEdit, edit, list }: { data: Data; canEdit: boolean; edit: (u: Unit) => void; list: (u: Unit) => void }) {
  const { tr, pair, lang } = useApp();
  if (!data.units.length) return <Empty>{tr('আগে একটি ফ্ল্যাট, দোকান বা পার্কিং যোগ করুন।', 'First add a flat, shop or parking space.')}</Empty>;
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {data.units.map((u) => {
        const Icon = ICONS[u.kind];
        const used = data.agreements.filter((a) => a.unit_id === u.id && a.status !== 'draft').length > 0;
        const active = data.agreements.find((a) => a.unit_id === u.id && a.status === 'active');
        const project = data.projects.find((p) => p.id === u.project_id);
        const name = lang === 'bn' ? u.name_bn : u.name_en;
        return (
          <li key={u.id} className="card flex gap-3 p-4!">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-strong"><Icon size={20} aria-hidden /></span>
            <div className="min-w-0 flex-1 text-sm">
              <b className="block text-base font-semibold">{name}</b>
              <span className="block text-muted">{[u.code, project && (lang === 'en' ? project.name_en || project.name : project.name)].filter(Boolean).join(' · ')}</span>
              <span className="block text-muted">{[pair(UNIT_KINDS[u.kind]), u.floor !== null && (u.floor === 0 ? tr('নিচতলা', 'Ground floor') : tr(`তলা ${u.floor}`, `Floor ${u.floor}`)), u.area_sqft && tr(`${formatNumber(u.area_sqft)} বর্গফুট`, `${formatNumber(u.area_sqft)} sq ft`)].filter(Boolean).join(' · ')}</span>
              <span className="mt-2 block"><Badge tone={active ? 'accent' : 'good'}>{!active ? tr('খালি', 'Free') : active.kind === 'sale' ? tr('বিক্রির চুক্তি চালু', 'Sale agreement active') : tr('ভাড়া দেওয়া', 'Rented')}</Badge>{' '}{u.published && <Badge tone="accent">{tr('সবাইকে দেখানো হচ্ছে', 'Shown to users')}</Badge>}</span>
              {u.published && <span className="mt-1 block">{[u.sale_price !== null && tr(`বিক্রি ${formatMoney(u.sale_price)}`, `Sale ${formatMoney(u.sale_price)}`), u.rent_price !== null && tr(`ভাড়া ${formatMoney(u.rent_price)}`, `Rent ${formatMoney(u.rent_price)}`)].filter(Boolean).join(' · ')}</span>}
            </div>
            {canEdit && <IconButton icon={Megaphone} label={tr(`${name}: দাম, ছবি ও প্রকাশ`, `${name}: price, photos and publishing`)} onClick={() => list(u)} />}
            {canEdit && !used && <IconButton icon={Pencil} label={tr(`${name}: বদলান`, `${name}: edit`)} onClick={() => edit(u)} />}
          </li>
        );
      })}
    </ul>
  );
}

function AgreementCard({ agreement: a, data, admin, canEdit, open }: {
  agreement: Agreement; data: Data; admin: boolean; canEdit: boolean; open: (d: Dialog) => void;
}) {
  const { tr, pair, lang, typed } = useApp();
  const unit = data.units.find((u) => u.id === a.unit_id);
  const files = data.files.filter((f) => f.ref_id === a.id);
  const charges = data.charges.filter((c) => c.agreement_id === a.id)
    .map((c) => ({ ...c, due: data.dues.find((d) => d.id === c.due_id) }))
    .sort((x, y) => (x.due?.due_date ?? x.period).localeCompare(y.due?.due_date ?? y.period));
  const billed = charges.filter((c) => c.due && !c.due.waived_reason);
  const total = billed.reduce((s, c) => s + c.due!.amount, 0);
  const paid = charges.reduce((s, c) => s + (c.due?.paid ?? 0), 0);
  const late = billed.filter((c) => c.due!.due_date < today()).reduce((s, c) => s + Math.max(0, c.due!.balance), 0);
  const draft = a.status === 'draft';
  const facts: [string, string][] = [
    ...(admin ? [[tr('গ্রাহক', 'Customer'), typed(data.people.find((p) => p.id === a.user_id)?.full_name) || '—'] as [string, string]] : []),
    [tr('শুরু', 'Start'), formatDate(a.starts_on)],
    ...(a.ended_on ?? a.ends_on ? [[a.ended_on ? tr('শেষ হয়েছে', 'Ended') : tr('মেয়াদ', 'Until'), formatDate(a.ended_on ?? a.ends_on!)] as [string, string]] : []),
    [a.kind === 'sale' ? tr('মোট দাম', 'Price') : tr('মাসিক ভাড়া', 'Monthly rent'), formatMoney(a.amount)],
    ...(a.service_charge ? [[tr('মাসিক সার্ভিস চার্জ', 'Monthly service charge'), formatMoney(a.service_charge)] as [string, string]] : []),
    ...(a.deposit ? [[tr('জামানত', 'Deposit'), formatMoney(a.deposit)] as [string, string]] : []),
    ...(a.kind === 'rent' || a.service_charge ? [[tr('প্রতি মাসে জমার শেষ তারিখ', 'Monthly payment due'), tr(`${a.due_day} তারিখ`, `Day ${a.due_day}`)] as [string, string]] : []),
  ];
  return (
    <Card
      className="print-break-ok"
      title={<span className="flex flex-wrap items-center gap-2">{unit ? (lang === 'bn' ? unit.name_bn : unit.name_en) : '—'}<Badge tone={TONE[a.status]}>{pair(AGREEMENT_STATUS[a.status])}</Badge></span>}
      subtitle={[a.ref_no, pair(AGREEMENT_KINDS[a.kind]), unit?.code].filter(Boolean).join(' · ')}
      action={canEdit && (draft || a.status === 'active') && (
        <>
          {draft && !files.length && <button type="button" className="btn" onClick={() => open({ kind: 'agreement', agreement: a })}>{tr('বদলান', 'Edit')}</button>}
          {draft && files.length > 0 && <button type="button" className="btn btn-primary" onClick={() => open({ kind: 'activate', agreement: a })}>{tr('চুক্তি চালু করুন', 'Activate')}</button>}
          <button type="button" className="btn" onClick={() => open({ kind: 'end', agreement: a })}>{draft || a.kind === 'sale' ? tr('বাতিল করুন', 'Cancel') : tr('চুক্তি শেষ করুন', 'End agreement')}</button>
        </>
      )}
    >
      <dl className="grid grid-cols-2 gap-3 text-sm lg:grid-cols-4">
        {facts.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-muted">{k}</dt><dd className="font-semibold break-words">{v}</dd></div>)}
      </dl>
      {a.status === 'active' && a.ends_on && a.ends_on < today() && <Notice tone="warn" className="mt-3">{tr('চুক্তির মেয়াদ পার হয়ে গেছে।', 'This agreement is past its end date.')}</Notice>}
      {a.end_reason && admin && <p className="mt-3 text-sm text-muted">{tr('কারণ', 'Reason')}: {a.end_reason}</p>}
      <div className="no-print mt-3 flex flex-wrap items-center gap-3 empty:hidden">
        {files.map((f, n) => <FileButton key={f.id} id={f.id} name={tr(`সই করা চুক্তি ${n + 1}`, `Signed agreement ${n + 1}`)} />)}
        {canEdit && draft && <UploadButton kind="agreement" refId={a.id} label={tr('সই করা চুক্তি দিন', 'Upload signed agreement')} />}
      </div>
      {draft && a.installments.length > 0 && (
        <details className="mt-4" open={a.installments.length < 7}>
          <summary className="min-h-10 cursor-pointer py-2 text-sm font-semibold text-accent">{tr(`সব কিস্তি (${a.installments.length}টি)`, `All instalments (${a.installments.length})`)}</summary>
          <TableScroll>
          <table className="table">
            <thead><tr><th>{tr('কিস্তি', 'Instalment')}</th><th>{tr('তারিখ', 'Date')}</th><th className="num">{tr('টাকা', 'Amount')}</th></tr></thead>
            <tbody>{a.installments.map((x, n) => <tr key={x.due_on}><td>{n + 1}</td><td>{formatDate(x.due_on)}</td><td className="num">{formatMoney(x.amount)}</td></tr>)}</tbody>
            <tfoot><tr><td colSpan={2}>{tr('মোট', 'Total')}</td><td className="num">{formatMoney(a.amount)}</td></tr></tfoot>
          </table>
          </TableScroll>
        </details>
      )}
      {charges.length > 0 && (
        <>
          <dl className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-sunken p-4 text-sm sm:grid-cols-3">
            <div className="min-w-0"><dt className="text-muted">{tr('জমা হয়েছে', 'Paid')}</dt><dd className="text-base font-bold break-words sm:text-xl">{formatMoney(paid)}</dd></div>
            <div className="min-w-0"><dt className="text-muted">{tr('বাকি', 'Left to pay')}</dt><dd className="text-base font-bold break-words sm:text-xl">{formatMoney(billed.reduce((s, c) => s + Math.max(0, c.due!.balance), 0))}</dd></div>
            <div className="min-w-0"><dt className="text-muted">{tr('তারিখ পার হয়েছে', 'Overdue')}</dt><dd className={`text-base font-bold break-words sm:text-xl ${late ? 'text-bad' : ''}`}>{formatMoney(late)}</dd></div>
          </dl>
          <details className="mt-3" open={!admin || charges.length < 7}>
            <summary className="min-h-10 cursor-pointer py-2 text-sm font-semibold text-accent">{tr(`সব পাওনা ও জমা (${charges.length}টি)`, `All charges and payments (${charges.length})`)}</summary>
            <TableScroll>
              <table className="table min-w-[34rem]">
                <thead><tr><th>{tr('শেষ তারিখ', 'Due date')}</th><th>{tr('কী বাবদ', 'For')}</th><th className="num">{tr('টাকা', 'Amount')}</th><th className="num">{tr('জমা', 'Paid')}</th><th>{tr('অবস্থা', 'Status')}</th></tr></thead>
                <tbody>
                  {charges.map(({ due, kind, period }) => (
                    <tr key={`${kind}${period}`}>
                      <td className="whitespace-nowrap">{formatDate(due?.due_date ?? period)}</td>
                      <td>{pair(CHARGE_KINDS[kind])}{(kind === 'rent' || kind === 'service') && ` ${period.slice(5, 7)}/${period.slice(0, 4)}`}</td>
                      <td className="num">{due ? formatMoney(due.amount) : '—'}</td><td className="num">{due ? formatMoney(due.paid) : '—'}</td>
                      <td>{due && (due.waived_reason ? <Badge>{tr('মওকুফ', 'Waived')}</Badge>
                        : due.balance <= 0 ? <Badge tone="good">{tr('পরিশোধিত', 'Paid')}</Badge>
                          : due.pending > 0 ? <Badge tone="accent">{tr('যাচাই হচ্ছে', 'Being checked')}</Badge>
                            : due.due_date < today() ? <Badge tone="bad">{tr('তারিখ পার', 'Overdue')}</Badge> : <Badge tone="warn">{tr('বাকি', 'Not paid')}</Badge>)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr><td colSpan={2}>{tr('মোট (মওকুফ বাদে)', 'Total, without waived')}</td><td className="num">{formatMoney(total)}</td><td className="num">{formatMoney(paid)}</td><td /></tr></tfoot>
              </table>
            </TableScroll>
          </details>
          <Link to="/payments" className="btn no-print mt-3">{admin ? tr('পেমেন্ট দেখুন', 'Open payments') : tr('টাকা জমা দিন', 'Make a payment')}</Link>
        </>
      )}
    </Card>
  );
}

function Dialogs({ dialog, data, onClose }: { dialog: Exclude<Dialog, { kind: 'listing' }>; data: Data; onClose: () => void }) {
  const { backend, tr, pair, lang, typed } = useApp();
  const need = (v: Values, ...keys: string[]) => { if (keys.some((k) => empty(v[k]))) throw new BackendError('fill_required'); };
  const unitName = (u: Unit) => `${u.code} · ${lang === 'bn' ? u.name_bn : u.name_en}`;
  if (dialog.kind === 'unit') {
    const u = dialog.unit;
    return (
      <FormDialog
        title={u ? unitName(u) : tr('নতুন ফ্ল্যাট, দোকান বা পার্কিং', 'New flat, shop or parking space')} onClose={onClose}
        initial={u ? { ...u, project: u.project_id, floor: u.floor ?? '', area: u.area_sqft ?? '' } : { kind: 'flat' }}
        fields={[
          { name: 'code', label: tr('নম্বর', 'Number'), required: true, hint: tr('প্রতিটির আলাদা, যেমন 3A', 'Different for each one, such as 3A') },
          { name: 'kind', label: tr('ধরন', 'Type'), type: 'select', required: true, options: Object.entries(UNIT_KINDS).map(([value, n]) => ({ value, label: pair(n) })) },
          { name: 'name_bn', label: tr('নাম (বাংলায়)', 'Name in Bangla'), required: true }, { name: 'name_en', label: tr('নাম (ইংরেজিতে)', 'Name in English'), required: true },
          { name: 'project', label: tr('প্রকল্প', 'Project'), type: 'select', full: true, options: [{ value: '', label: tr('কোনোটি নয়', 'None') }, ...data.projects.map((p) => ({ value: p.id, label: lang === 'en' ? p.name_en || p.name : p.name }))] },
          { name: 'floor', label: tr('কত তলায়', 'Floor'), type: 'number', hint: tr('নিচতলা হলে 0', 'Use 0 for the ground floor') }, { name: 'area', label: tr('আয়তন', 'Area'), type: 'number', suffix: tr('বর্গফুট', 'sq ft') },
        ]}
        onSave={(v) => {
          need(v, 'code', 'kind', 'name_bn', 'name_en');
          const floor = empty(v.floor) ? null : requireNumber(v.floor, 'invalid_number');
          if (floor !== null && !Number.isInteger(floor)) throw new BackendError('invalid_number');
          return backend.rpc('save_property_unit', {
            p_id: u?.id ?? null, p_code: v.code, p_project: v.project || null, p_kind: v.kind, p_name_bn: v.name_bn, p_name_en: v.name_en,
            p_floor: floor, p_area: empty(v.area) ? null : requireNumber(v.area, 'invalid_number'),
          });
        }}
      />
    );
  }
  if (dialog.kind === 'agreement') {
    const a = dialog.agreement;
    const sale = (v: Values) => v.kind === 'sale';
    const rent = (v: Values) => v.kind === 'rent';
    return (
      <FormDialog
        title={a ? a.ref_no : tr('নতুন চুক্তি', 'New agreement')} onClose={onClose}
        initial={a ? {
          ...a, unit: a.unit_id, user: a.user_id, ends_on: a.ends_on ?? '', way: 'lines',
          lines: a.installments.map((x) => `${x.due_on} ${x.amount}`).join('\n'),
        } : { kind: 'rent', starts_on: today(), due_day: 10, way: 'equal', first_day: today() }}
        fields={[
          { name: 'kind', label: tr('কীসের চুক্তি', 'Agreement for'), type: 'select', required: true, options: Object.entries(AGREEMENT_KINDS).map(([value, n]) => ({ value, label: pair(n) })) },
          { name: 'unit', label: tr('ফ্ল্যাট, দোকান বা পার্কিং', 'Flat, shop or parking space'), type: 'select', required: true, options: data.units.map((x) => ({ value: x.id, label: unitName(x) })) },
          { name: 'user', label: tr('গ্রাহক', 'Customer'), type: 'select', required: true, full: true, options: data.people.filter((p) => p.active && isCustomer(p.role)).map((p) => ({ value: p.id, label: typed(p.full_name) || '—' })) },
          { name: 'starts_on', label: tr('শুরুর তারিখ', 'Start date'), type: 'date', required: true },
          { name: 'ends_on', label: tr('মেয়াদ শেষ', 'End date'), type: 'date', show: rent, hint: tr('ঠিক না থাকলে ফাঁকা রাখুন', 'Leave empty if it has no fixed end') },
          { name: 'amount', label: tr('মোট দাম (৳)', 'Full price (৳)'), type: 'number', required: true, show: sale },
          { name: 'rent', label: tr('মাসিক ভাড়া (৳)', 'Monthly rent (৳)'), type: 'number', required: true, show: rent },
          { name: 'service_charge', label: tr('মাসিক সার্ভিস চার্জ (৳)', 'Monthly service charge (৳)'), type: 'number' },
          { name: 'deposit', label: tr('জামানত (৳)', 'Deposit (৳)'), type: 'number', show: rent },
          { name: 'due_day', label: tr('মাসের কত তারিখের মধ্যে জমা', 'Pay by this day of the month'), type: 'number', hint: tr('1 থেকে 28। শুধু ভাড়া ও সার্ভিস চার্জে লাগে।', '1 to 28. Only for rent and the service charge.') },
          { name: 'way', label: tr('কিস্তি কীভাবে হবে', 'Instalments'), type: 'select', full: true, heading: tr('কিস্তি', 'Instalments'), show: sale, options: [
            { value: 'equal', label: tr('প্রতি মাসে সমান কিস্তি', 'Equal monthly instalments') }, { value: 'lines', label: tr('তারিখ ও টাকা নিজে লিখব', 'Enter each date and amount') }] },
          { name: 'down', label: tr('প্রথমে এককালীন (৳)', 'First payment (৳)'), type: 'number', show: (v) => sale(v) && v.way === 'equal' },
          { name: 'count', label: tr('এরপর কয়টি মাসিক কিস্তি', 'Monthly instalments after that'), type: 'number', required: true, show: (v) => sale(v) && v.way === 'equal' },
          { name: 'first_day', label: tr('প্রথম টাকা জমার তারিখ', 'Date of the first payment'), type: 'date', required: true, show: (v) => sale(v) && v.way === 'equal' },
          { name: 'lines', label: tr('প্রতি লাইনে একটি তারিখ, তারপর টাকা', 'On each line, a date and then an amount'), type: 'textarea', show: (v) => sale(v) && v.way === 'lines', hint: '31/01/2027 500000' },
        ]}
        onSave={(v) => {
          const price = sale(v) ? v.amount : v.rent;
          need({ ...v, price }, 'kind', 'unit', 'user', 'starts_on', 'price');
          const amount = requireNumber(price, 'invalid_amount');
          let installments: Installment[] = [];
          if (sale(v)) {
            if (v.way === 'lines') installments = readLines(String(v.lines ?? ''));
            else {
              need(v, 'count', 'first_day');
              installments = splitPrice(amount, empty(v.down) ? 0 : requireNumber(v.down, 'invalid_amount'), v.first_day, requireNumber(v.count, 'invalid_number'));
            }
            if (!installments.length || installments.length > 240) throw new BackendError('installments_wrong');
          }
          const dueDay = empty(v.due_day) ? 10 : requireNumber(v.due_day, 'invalid_number');
          if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 28) throw new BackendError('invalid_number');
          return backend.rpc('save_property_agreement', {
            p_id: a?.id ?? null, p_revision: a?.revision ?? null,
            p_doc: {
              unit_id: v.unit, user_id: v.user, kind: v.kind, starts_on: v.starts_on, ends_on: rent(v) && v.ends_on ? v.ends_on : null, amount,
              service_charge: empty(v.service_charge) ? 0 : requireNumber(v.service_charge, 'invalid_amount'),
              deposit: rent(v) && !empty(v.deposit) ? requireNumber(v.deposit, 'invalid_amount') : 0, due_day: dueDay, installments,
            },
          });
        }}
      >
        <p className="text-sm text-muted">{tr('প্রথমে খসড়া হবে। প্রিন্ট করা চুক্তির সাথে সব মিলিয়ে সই করা কপি দিলে তবেই চালু করা যাবে।', 'This starts as a draft. You can activate it after checking it against the printed agreement and uploading the signed copy.')}</p>
      </FormDialog>
    );
  }
  const a = dialog.agreement;
  if (dialog.kind === 'activate') {
    return (
      <FormDialog
        title={tr('চুক্তি চালু করুন', 'Activate agreement')} onClose={onClose} saveLabel={tr('চালু করুন', 'Activate')}
        fields={[
          { name: 'lawyer', label: tr('আইনজীবীর নাম', 'Lawyer’s name'), required: a.kind === 'sale' },
          { name: 'no', label: tr('আইনজীবীর তালিকাভুক্তির নম্বর', 'Lawyer’s enrolment number'), required: a.kind === 'sale' },
          { name: 'date', label: tr('আইনজীবীর যাচাইয়ের তারিখ', 'Date of the lawyer’s review'), type: 'date', required: a.kind === 'sale' },
          { name: 'sure', label: tr('সই করা কপির নাম, তারিখ ও টাকার সাথে এখানকার সব মিলিয়ে দেখেছি', 'I have checked the names, dates and amounts here against the signed copy'), type: 'checkbox', required: true },
        ]}
        onSave={(v) => {
          if (v.sure !== true) throw new BackendError('fill_required');
          return backend.rpc('activate_agreement', { p_id: a.id, p_revision: a.revision, p_lawyer: v.lawyer ?? '', p_lawyer_no: v.no ?? '', p_legal_date: v.date || null });
        }}
      >
        <Notice tone="warn">{a.kind === 'sale'
          ? tr('চালু করলে সব কিস্তি গ্রাহকের পাওনায় যোগ হবে, শর্ত আর বদলানো যাবে না। এই রেকর্ড নিবন্ধিত দলিলের বিকল্প নয়।', 'This adds every instalment to what the customer owes. The terms can no longer change. This record does not replace a registered deed.')
          : tr('চালু করলে জামানত, ভাড়া ও সার্ভিস চার্জ গ্রাহকের পাওনায় যোগ হবে। প্রথম ও শেষ মাস আংশিক হলে দিন হিসাবে ভাড়া হবে। যে মাসে চালু করছেন, তার আগের কোনো মাসের ভাড়া যোগ হবে না।', 'This adds the deposit, rent and service charge to what the customer owes. A part month at the start or end is charged by the day. Months before the one you activate it in are not charged.')}
        </Notice>
      </FormDialog>
    );
  }
  const draft = a.status === 'draft';
  return (
    <FormDialog
      title={draft || a.kind === 'sale' ? tr('চুক্তি বাতিল', 'Cancel agreement') : tr('চুক্তি শেষ করুন', 'End agreement')} danger onClose={onClose}
      initial={{ day: today() }} saveLabel={draft || a.kind === 'sale' ? tr('বাতিল করুন', 'Cancel it') : tr('শেষ করুন', 'End it')}
      fields={[
        ...(draft ? [] : [{ name: 'day', label: tr('শেষ দিন', 'Last day'), type: 'date' as const, required: true }]),
        { name: 'reason', label: tr('কারণ', 'Reason'), type: 'textarea', required: true, full: true },
      ]}
      onSave={(v) => backend.rpc('end_agreement', { p_id: a.id, p_day: draft ? null : v.day || null, p_reason: v.reason ?? '' })}
    >
      {!draft && <Notice tone="warn">{a.kind === 'sale'
        ? tr('আগে "পেমেন্ট" থেকে জমা সব টাকা ফেরত দিন এবং বাকি কিস্তি মওকুফ করুন।', 'First refund all payments and waive the remaining instalments under "Payments".')
        : tr('আগের বাকি ভাড়া পাওনা থাকবে। কোনো মাসের পুরো ভাড়া আগেই যোগ হয়ে থাকলে তা নিজে থেকে কমবে না, "পেমেন্ট" থেকে ঠিক করুন। জামানত ফেরত দিলে সেটিও "পেমেন্ট" থেকে রেকর্ড করুন।', 'Unpaid rent is still owed. A full month that was already charged is not reduced automatically, so correct it under "Payments". Record any deposit refund there too.')}
      </Notice>}
    </FormDialog>
  );
}
