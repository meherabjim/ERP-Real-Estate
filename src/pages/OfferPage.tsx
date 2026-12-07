import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, MapPin, Pencil, ShieldCheck } from 'lucide-react';
import { Availability, BookingBadge, LocationMap, MarketNotice, OfferBadge, OfferPhoto, useUnits } from '../components/market';
import { useApp, useData } from '../context/App';
import type { Booking, FileRow, Offer, OfferRecord, Profile, Project } from '../lib/models';
import { findValue } from '../lib/names';
import { formatDate, formatMoney, formatNumber, parseNumber } from '../lib/format';
import { ActionButton, Badge, Card, Empty, FileButton, FormDialog, Notice, PageHeader, Ready, UploadButton } from '../components/ui';
import { readOffer, useOfferFields } from './Market';

export default function OfferPage() {
  const { id = '' } = useParams();
  const { me, tr, lang, pair, typed } = useApp();
  const admin = me!.role === 'super_admin';
  const buyer = !admin && me!.role !== 'staff';
  const [photo, setPhoto] = useState<string | null>(null);
  const result = useData(`offer-${id}`, async (b) => {
    const [offers, photos] = await Promise.all([
      b.rpc<Offer[]>('list_offers'), b.select<FileRow>('files', { eq: { kind: 'offer_photo', ref_id: id }, order: 'created_at' }),
    ]);
    return { offer: offers.find((o) => o.id === id), photos };
  });
  return (
    <Ready result={result}>
      {({ offer: o, photos }) => {
        if (!o) return <Notice tone="warn">{tr('অফারটি নেই, বা আপনার দেখার অনুমতি নেই।', 'This offer does not exist, or you do not have access to it.')}</Notice>;
        const title = lang === 'bn' ? o.title_bn : o.title_en;
        const facts: [string, string][] = [
          [tr('ধরন', 'Type'), pair(findValue('offers', 'kind', o.kind))],
          [o.kind === 'land' ? tr('পুরো প্লটের দাম', 'Price of the whole plot') : tr('প্রতি শেয়ারের দাম', 'Price per share'), formatMoney(o.unit_price)],
          ...(o.land_katha ? [[tr('জমির পরিমাণ', 'Land area'), `${formatNumber(o.land_katha)} ${tr('কাঠা', 'katha')}`] as [string, string]] : []),
          ...(o.project_name ? [[tr('প্রকল্প', 'Project'), typed(o.project_name)] as [string, string]] : []),
          ...(o.kind !== 'land' ? [[tr('একজন নিতে পারবেন', 'Allowed per person'), tr(`${o.min_units} থেকে ${o.max_units}টি`, `${o.min_units} to ${o.max_units}`)] as [string, string]] : []),
          [tr('অনুমোদনের পরে টাকা জমা', 'Payment after approval'), tr(`${o.pay_days} দিনের মধ্যে`, `within ${o.pay_days} days`)],
          [tr('বিক্রি শুরু', 'Sale starts'), formatDate(o.opens_on)],
          [tr('বিক্রি শেষ', 'Sale ends'), formatDate(o.closes_on)],
        ];
        return (
          <div className="space-y-5">
            <Link to="/market" className="inline-flex min-h-9 items-center gap-1.5 text-sm text-accent hover:underline"><ArrowLeft size={16} aria-hidden />{tr('সব জমি ও শেয়ার', 'All land and shares')}</Link>
            <PageHeader title={title} subtitle={o.ref_no}><OfferBadge status={o.status} /></PageHeader>
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <div className="min-w-0 space-y-5">
                <div>
                  <OfferPhoto id={photo ?? o.photo_id} alt={title} className="aspect-16/10 w-full rounded-2xl" />
                  {photos.length > 1 && (
                    <ul className="mt-3 flex gap-2 overflow-x-auto p-1">
                      {photos.map((f, n) => (
                        <li key={f.id}>
                          <button type="button" aria-label={tr(`ছবি ${n + 1}`, `Photo ${n + 1}`)} aria-pressed={f.id === (photo ?? o.photo_id)} className="block overflow-hidden rounded-lg aria-pressed:outline-2 aria-pressed:outline-accent" onClick={() => setPhoto(f.id)}>
                            <OfferPhoto id={f.id} alt="" className="h-16 w-24" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <Card title={tr('বিস্তারিত', 'Details')}>
                  <p className="text-sm whitespace-pre-line">{lang === 'bn' ? o.description_bn : o.description_en}</p>
                  <dl className="mt-4 grid gap-x-6 gap-y-3 border-t border-line pt-4 text-sm sm:grid-cols-2">
                    {facts.map(([name, value]) => <div key={name}><dt className="text-muted">{name}</dt><dd className="font-medium">{value}</dd></div>)}
                  </dl>
                </Card>
                <Card title={tr('লোকেশন', 'Location')}>
                  <p className="mb-3 flex gap-1.5 text-sm"><MapPin size={17} className="mt-0.5 shrink-0 text-accent" aria-hidden />{lang === 'bn' ? o.address_bn : o.address_en}</p>
                  <LocationMap latitude={o.latitude} longitude={o.longitude} title={title} />
                </Card>
              </div>
              <div className="min-w-0 space-y-5">
                <Card title={o.kind === 'invest' ? tr('বিনিয়োগের আবেদন', 'Apply to invest') : tr('বুকিং', 'Booking')}>
                  <div className="space-y-4">
                    <Availability offer={o} />
                    {buyer ? <BookingForm key={o.revision} offer={o} /> : <p className="text-sm text-muted">{tr('অ্যাডমিন ও স্টাফ বুকিং দিতে পারেন না।', 'Admins and staff cannot book.')}</p>}
                  </div>
                </Card>
                {o.reviewed && (
                  <p className="flex gap-2 text-sm text-muted">
                    <ShieldCheck size={18} className="mt-0.5 shrink-0 text-good" aria-hidden />
                    {tr('এই অফারে একজন আইনজীবীর যাচাইয়ের রেকর্ড আছে। এটি আপনার নিজের আইনজীবীর পরামর্শের বিকল্প নয়।', 'This offer has a record of a lawyer’s review. It does not replace advice from your own lawyer.')}
                  </p>
                )}
                <MarketNotice />
              </div>
            </div>
            {admin && <AdminPanel offer={o} />}
          </div>
        );
      }}
    </Ready>
  );
}

function BookingForm({ offer: o }: { offer: Offer }) {
  const { backend, me, run, tr } = useApp();
  const navigate = useNavigate();
  const units = useUnits();
  const [text, setText] = useState(String(o.min_units));
  const [agreed, setAgreed] = useState(false);
  const [note, setNote] = useState('');
  const invest = o.kind === 'invest';
  // Pressing the button again after a network error repeats the same request, not a second booking.
  const key = useRef(crypto.randomUUID());
  const count = o.kind === 'land' ? 1 : parseNumber(text);
  const valid = count !== null && Number.isInteger(count) && count >= o.min_units && count <= Math.min(o.max_units, o.available);
  const user = me!;

  if (!o.can_book) {
    return (
      <Notice>
        {o.status === 'upcoming' ? tr('বিক্রি এখনো শুরু হয়নি।', 'Sales have not started yet.')
          : o.status === 'open' && o.available < o.min_units ? tr('সব বুক হয়ে গেছে। কোনো বুকিং বাতিল হলে আবার খালি হতে পারে।', 'Everything is booked. Units may become available if a booking ends.')
            : tr('এখন বুকিং বন্ধ।', 'Booking is closed at the moment.')}
      </Notice>
    );
  }
  if (!user.identity_ready) {
    return (
      <Notice tone="warn">
        <p>{tr('বুকিংয়ের আগে প্রোফাইলে মোবাইল নম্বর দিন ও NID-এর ছবি আপলোড করুন।', 'Before booking, add your mobile number and upload a photo of your NID in your profile.')}</p>
        <Link to="/profile" className="btn btn-primary mt-3">{tr('প্রোফাইলে যান', 'Go to my profile')}</Link>
      </Notice>
    );
  }
  return (
    <form
      noValidate className="space-y-4" onSubmit={(e) => e.preventDefault()}
    >
      {o.kind !== 'land' && (
        <div>
          <label htmlFor="book-units" className="mb-1 block text-sm font-medium">{tr('কতটি শেয়ার নেবেন', 'How many shares')}</label>
          <input id="book-units" className="input" inputMode="numeric" autoComplete="off" value={text} aria-invalid={!valid} onChange={(e) => { setText(e.target.value); key.current = crypto.randomUUID(); }} />
          {!valid && <p className="mt-1 text-sm text-bad">{tr(`${o.min_units} থেকে ${Math.min(o.max_units, o.available)}-এর মধ্যে পূর্ণ সংখ্যা দিন।`, `Enter a whole number from ${o.min_units} to ${Math.min(o.max_units, o.available)}.`)}</p>}
        </div>
      )}
      <div className="rounded-xl bg-sunken p-4">
        <p className="text-sm text-muted">{valid ? units(o.kind, count!) : tr('মোট দাম', 'Total price')}</p>
        <p className="text-2xl font-semibold">{valid ? formatMoney(count! * o.unit_price) : '—'}</p>
      </div>
      {invest && (
        <>
          <div>
            <label htmlFor="book-note" className="mb-1 block text-sm font-medium">{tr('কিছু জানাতে চাইলে লিখুন', 'Anything you want to say')}</label>
            <textarea id="book-note" className="input" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            <p className="mt-1 text-xs text-muted">{tr('NID, কার্ড বা ব্যাংকের নম্বর লিখবেন না', 'Do not enter NID, card or bank numbers')}</p>
          </div>
          <p className="text-sm">{tr(`অনুমোদন হলে শেয়ার অনুযায়ী টাকা দিতে হবে: শেয়ারের সংখ্যা × ${formatMoney(o.unit_price)}। বিনিয়োগে টাকা হারানোর ঝুঁকি আছে।`, `If approved, you pay for your shares: the number of shares × ${formatMoney(o.unit_price)}. You could lose money by investing.`)}</p>
        </>
      )}
      <label className="flex gap-2.5 text-sm">
        <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-accent" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        <span>{tr('আমি অফারের তথ্য ও শর্ত পড়েছি। লাভের কোনো নিশ্চয়তা নেই, তা বুঝেছি।', 'I have read the offer details and terms. I understand that no profit is guaranteed.')}</span>
      </label>
      <ActionButton
        className="btn btn-primary min-h-12! w-full" disabled={!valid || !agreed}
        onClick={async () => {
          if (await run(() => backend.rpc('apply_offer', { p_offer: o.id, p_revision: o.revision, p_units: count, p_agree: agreed, p_note: note, p_request_key: key.current }),
            tr('বুকিং পাঠানো হয়েছে। অ্যাডমিনের অনুমোদনের পরে টাকা জমা দেবেন।', 'Booking sent. Pay after an admin approves it.'))) navigate('/portfolio');
        }}
      >
        {invest ? tr('বিনিয়োগের আবেদন পাঠান', 'Send investment application') : tr('বুকিং দিন', 'Book now')}
      </ActionButton>
      <p className="text-xs text-muted">{tr('এখন টাকা লাগবে না। অনুমোদনের আগে কাউকে টাকা দেবেন না।', 'You do not pay anything now. Do not pay anyone before your booking is approved.')}</p>
    </form>
  );
}

function AdminPanel({ offer: o }: { offer: Offer }) {
  const { backend, run, tr, typed } = useApp();
  const units = useUnits();
  const fields = useOfferFields();
  const [open, setOpen] = useState<'edit' | 'review' | Booking | null>(null);
  const result = useData(`offer-admin-${o.id}`, async (b) => {
    const [records, files, bookings, people, projects] = await Promise.all([
      b.select<OfferRecord>('offers', { eq: { id: o.id } }), b.select<FileRow>('files', { eq: { kind: 'offer_legal', ref_id: o.id }, order: 'created_at' }),
      b.select<Booking>('offer_bookings', { eq: { offer_id: o.id }, order: 'created_at', desc: true }),
      b.select<Profile>('profiles'), b.select<Project>('projects', { order: 'code' }),
    ]);
    return { record: records[0], files, bookings, people, projects };
  });
  const status = (p_status: string, message: string) => run(() => backend.rpc('set_offer_status', { p_id: o.id, p_revision: o.revision, p_status }), message);
  const draft = o.status === 'draft';
  return (
    <section className="space-y-5 border-t border-line pt-5" aria-labelledby="offer-admin">
      <h2 id="offer-admin" className="text-lg font-semibold">{tr('অ্যাডমিনের কাজ', 'Admin')}</h2>
      <Ready result={result}>
        {({ record: r, files, bookings, people, projects }) => (
          <>
            <Card title={tr('প্রকাশের ধাপ', 'Steps to publish')} subtitle={tr('তথ্য বা ছবি বদলালে আইনজীবীর যাচাই বাতিল হয়ে যায়', 'Changing the details or photos cancels the lawyer’s review')}>
              <ol className="divide-y divide-line text-sm">
                <PublishStep done={Boolean(o.photo_id)} title={tr('1. ছবি দিন', '1. Add photos')}>
                  {draft && <UploadButton kind="offer_photo" refId={o.id} label={tr('ছবি যোগ করুন', 'Add photo')} imagesOnly />}
                </PublishStep>
                <PublishStep done={files.length > 0} title={tr('2. আইনজীবীর সই করা যাচাইপত্র দিন', '2. Upload the lawyer’s signed review')}>
                  {files.map((f) => <FileButton key={f.id} id={f.id} name={f.name} />)}
                  {draft && <UploadButton kind="offer_legal" refId={o.id} label={tr('যাচাইপত্র দিন', 'Upload review')} />}
                </PublishStep>
                <PublishStep done={Boolean(r.legal_at)} title={tr('3. আইনজীবীর যাচাই রেকর্ড করুন', '3. Record the lawyer’s review')}>
                  {r.legal_at
                    ? <span className="text-muted">{r.lawyer_name} ({r.lawyer_no}), {formatDate(r.legal_date)}</span>
                    : draft && <button type="button" className="btn" onClick={() => setOpen('review')}>{tr('রেকর্ড করুন', 'Record')}</button>}
                </PublishStep>
                <PublishStep done={['upcoming', 'open'].includes(o.status)} title={tr('4. সবাইকে দেখান বা বিক্রি শুরু করুন', '4. Show it to everyone, or start selling')}>
                  {draft && <ActionButton onClick={() => status('upcoming', tr('এখন সবাই দেখতে পাবেন।', 'Everyone can see it now.'))}>{tr('"সামনে আসছে" হিসেবে দেখান', 'Show as coming soon')}</ActionButton>}
                  {['draft', 'upcoming', 'closed'].includes(o.status) && <ActionButton className="btn btn-primary" onClick={() => status('open', tr('বিক্রি শুরু হয়েছে।', 'Sales are open.'))}>{tr('বিক্রি শুরু করুন', 'Open sales')}</ActionButton>}
                  {o.status === 'upcoming' && <ActionButton onClick={() => status('draft', tr('খসড়ায় ফেরত নেওয়া হয়েছে।', 'Moved back to draft.'))}>{tr('খসড়ায় ফেরত নিন', 'Back to draft')}</ActionButton>}
                  {o.status === 'open' && <ActionButton className="btn btn-danger" onClick={() => status('closed', tr('বিক্রি বন্ধ হয়েছে।', 'Sales are closed.'))}>{tr('বিক্রি বন্ধ করুন', 'Close sales')}</ActionButton>}
                </PublishStep>
              </ol>
              {['draft', 'upcoming'].includes(o.status) && bookings.length === 0 && (
                <button type="button" className="btn mt-4" onClick={() => setOpen('edit')}><Pencil size={16} aria-hidden />{tr('অফারের তথ্য বদলান', 'Edit offer')}</button>
              )}
            </Card>
            <Card title={tr('বুকিং', 'Bookings')} subtitle={tr(`${bookings.filter((b) => b.status === 'requested').length}টি অনুমোদনের অপেক্ষায়`, `${bookings.filter((b) => b.status === 'requested').length} waiting for approval`)}>
              {!bookings.length && <Empty>{tr('এখনো কোনো বুকিং নেই।', 'There are no bookings yet.')}</Empty>}
              <ul className="divide-y divide-line text-sm">
                {bookings.map((b) => (
                  <li key={b.id} className="flex flex-wrap items-center gap-3 py-3">
                    <span className="min-w-0 flex-1 basis-56">
                      <b className="font-semibold">{typed(people.find((p) => p.id === b.user_id)?.full_name) || '—'}</b>
                      <span className="block text-muted">{b.ref_no} · {units(o.kind, b.units)} · {formatMoney(b.amount)} · {formatDate(b.created_at)}</span>
                    </span>
                    {b.note && <span className="basis-full">{b.note}</span>}
                    <BookingBadge status={b.status} />
                    {b.status === 'requested' && (
                      <>
                        <ActionButton className="btn btn-primary" onClick={() => run(() => backend.rpc('decide_booking', { p_id: b.id, p_approve: true, p_reason: '' }), tr('বুকিং অনুমোদিত হয়েছে।', 'Booking approved.'))}>{tr('অনুমোদন', 'Approve')}</ActionButton>
                        <button type="button" className="btn btn-danger" onClick={() => setOpen(b)}>{tr('বাতিল', 'Reject')}</button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
            {open === 'edit' && (
              <FormDialog
                title={tr('অফারের তথ্য বদলান', 'Edit offer')} fields={fields(projects)} initial={{ ...r, project_id: r.project_id ?? '' }} onClose={() => setOpen(null)}
                onSave={(v) => backend.rpc('save_offer', { p_id: o.id, p_revision: o.revision, p_doc: readOffer(v) })}
              >
                <Notice tone="warn">{tr('সেভ করলে অফারটি খসড়ায় ফিরে যাবে এবং আইনজীবীকে দিয়ে আবার যাচাই করাতে হবে।', 'Saving moves the offer back to draft, and the lawyer must review it again.')}</Notice>
              </FormDialog>
            )}
            {open === 'review' && (
              <FormDialog
                title={tr('আইনজীবীর যাচাই', 'Lawyer’s review')} onClose={() => setOpen(null)}
                fields={[
                  { name: 'lawyer', label: tr('আইনজীবীর নাম', 'Lawyer’s name'), required: true },
                  { name: 'number', label: tr('তালিকাভুক্তির নম্বর', 'Enrolment number'), required: true },
                  { name: 'date', label: tr('যাচাইয়ের তারিখ', 'Review date'), type: 'date', required: true },
                  { name: 'note', label: tr('কী যাচাই হয়েছে', 'What was checked'), type: 'textarea', required: true, hint: tr('যেমন জমির কাগজ, বিক্রির শর্ত ও দরকারি অনুমোদন', 'Such as land papers, sale terms and required approvals') },
                ]}
                onSave={(v) => backend.rpc('record_offer_review', {
                  p_id: o.id, p_revision: o.revision, p_lawyer: v.lawyer ?? '', p_lawyer_no: v.number ?? '', p_date: v.date || null, p_note: v.note ?? '',
                })}
              >
                <Notice tone="warn">{tr('সই করা কাগজটি নিজে মিলিয়ে দেখুন। এই বিক্রিতে কোন কোন সরকারি অনুমোদন লাগবে, তা আইনজীবীর কাছে নিশ্চিত করুন। অ্যাপ এগুলো যাচাই করতে পারে না।', 'Check the signed document yourself. Ask the lawyer which government approvals this sale needs. The app cannot check these.')}</Notice>
              </FormDialog>
            )}
            {open && typeof open === 'object' && (
              <FormDialog
                title={open.ref_no} danger saveLabel={tr('বুকিং বাতিল করুন', 'Reject booking')} success={tr('বুকিং বাতিল হয়েছে।', 'Booking rejected.')} onClose={() => setOpen(null)}
                fields={[{ name: 'reason', label: tr('কারণ', 'Reason'), type: 'textarea', required: true, hint: tr('ক্রেতা এটি দেখতে পাবেন', 'The buyer can see this') }]}
                onSave={(v) => backend.rpc('decide_booking', { p_id: open.id, p_approve: false, p_reason: v.reason ?? '' })}
              />
            )}
          </>
        )}
      </Ready>
    </section>
  );
}

function PublishStep({ done, title, children }: { done: boolean; title: string; children?: React.ReactNode }) {
  const { tr } = useApp();
  return (
    <li className="flex flex-wrap items-center gap-3 py-3">
      <span className="flex min-w-0 flex-1 basis-60 items-center gap-2 font-medium">
        <CheckCircle2 size={19} className={`shrink-0 ${done ? 'text-good' : 'text-line'}`} aria-hidden />{title}
      </span>
      {done ? <Badge tone="good">{tr('হয়েছে', 'Done')}</Badge> : <Badge>{tr('বাকি', 'To do')}</Badge>}
      {children}
    </li>
  );
}
