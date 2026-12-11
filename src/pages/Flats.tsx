/** Flats, shops and parking that are free to buy or rent, and the user's own requests. */
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { MapPin } from 'lucide-react';
import { BackendError } from '../backend/types';
import { Photo } from '../components/photo';
import { LoanCalculator } from '../components/LoanCalculator';
import { FLAT_TONES } from '../components/MyRequests';
import { ActionButton, Badge, Card, Empty, FormDialog, Notice, PageHeader, Ready, Tabs } from '../components/ui';
import { useApp, useData } from '../context/App';
import { formatDate, formatMoney, formatNumber } from '../lib/format';
import { isCustomer } from '../lib/models';
import { findValue } from '../lib/names';
import { UNIT_KINDS, type Flat, type FlatRequest } from '../lib/property';

export default function Flats() {
  const { me, backend, run, tr, pair, lang } = useApp();
  const buyer = isCustomer(me!.role) && !backend.viewing;
  const [params, setParams] = useSearchParams();
  const [asking, setAsking] = useState<{ flat: Flat; kind: 'sale' | 'rent'; key: string } | null>(null);
  const tab = ['sale', 'rent'].includes(params.get('show') ?? '') ? params.get('show')! : 'all';
  const project = params.get('project') ?? '';
  const result = useData('flats', async (b) => {
    const [flats, requests] = await Promise.all([
      b.rpc<Flat[]>('list_flats'), b.select<FlatRequest>('flat_requests', { eq: { user_id: me!.id }, order: 'created_at', desc: true }),
    ]);
    return { flats, requests };
  });
  // "Apply to buy" on the dashboard opens that flat's form here, once.
  const unit = params.get('unit');
  useEffect(() => {
    if (!unit || !result.data) return;
    const flat = result.data.flats.find((f) => f.id === unit);
    if (flat?.can_buy && !flat.requested && buyer) setAsking({ flat, kind: 'sale', key: crypto.randomUUID() });
    setParams((old) => { const next = new URLSearchParams(old); next.delete('unit'); return next; }, { replace: true });
  }, [unit, result.data, buyer, setParams]);
  const set = (key: string, value: string) => setParams((old) => {
    const next = new URLSearchParams(old);
    if (value) next.set(key, value); else next.delete(key);
    return next;
  }, { replace: true });
  return (
    <div className="space-y-5">
      <PageHeader title={tr('ফ্ল্যাট ও দোকান', 'Flats and shops')} subtitle={tr('কিনতে বা ভাড়া নিতে আবেদন করুন', 'Apply to buy or rent one')} />
      <Notice tone="warn">{tr('আবেদন করতে টাকা লাগে না, তবে আবেদন করলেই ফ্ল্যাটটি আপনার জন্য রাখা হয় না। আইনি লেখা চূড়ান্ত না হলে কেনার আবেদন অনুমোদন করা যাবে না। চুক্তি সই ও চালু হওয়ার আগে কাউকে টাকা দেবেন না। কেনার আগে নিজের আইনজীবীকে দিয়ে কাগজ যাচাই করান।', 'Applying costs nothing, but does not hold the flat. An application to buy cannot be approved until the legal text is final. Do not pay anyone before the agreement is signed and active. Have your own lawyer check the papers before you buy.')}</Notice>
      <Tabs value={tab} onChange={(v) => set('show', v === 'all' ? '' : v)} tabs={[['all', tr('সব', 'All')], ['sale', tr('কেনার জন্য', 'To buy')], ['rent', tr('ভাড়ার জন্য', 'To rent')]]} />
      {project && <button type="button" className="btn" onClick={() => set('project', '')}>{tr('সব প্রকল্পের ফ্ল্যাট দেখুন', 'Show every project')}</button>}
      <Ready result={result}>
        {({ flats, requests }) => {
          const shown = flats.filter((f) => (tab === 'all' || (tab === 'sale' ? f.sale_price : f.rent_price) !== null) && (!project || f.project_id === project));
          return (
            <>
              {!shown.length && <Empty>{tr('এখন খালি কোনো ফ্ল্যাট বা দোকান নেই।', 'No flats or shops are free right now.')}</Empty>}
              <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
                {shown.map((f) => {
                  const name = lang === 'bn' ? f.name_bn : f.name_en;
                  return (
                    <li key={f.id} className="card flex flex-col overflow-hidden p-0!">
                      <Photo id={f.photo_id} alt={name} className="aspect-16/10 w-full" />
                      <div className="flex flex-1 flex-col gap-2 p-4 text-sm">
                        <h2 className="text-base font-semibold">{name}</h2>
                        {f.project_name && <p className="flex gap-1.5 text-muted"><MapPin size={16} className="mt-0.5 shrink-0" aria-hidden />{[lang === 'en' ? f.project_name_en || f.project_name : f.project_name, lang === 'en' ? f.location_en || f.location : f.location].filter(Boolean).join(' · ')}</p>}
                        <p className="text-muted">{[pair(UNIT_KINDS[f.kind]), f.floor !== null && (f.floor === 0 ? tr('নিচতলা', 'Ground floor') : tr(`তলা ${f.floor}`, `Floor ${f.floor}`)), f.area_sqft && tr(`${formatNumber(f.area_sqft)} বর্গফুট`, `${formatNumber(f.area_sqft)} sq ft`)].filter(Boolean).join(' · ')}</p>
                        {f.details_bn && <p className="whitespace-pre-line">{lang === 'bn' ? f.details_bn : f.details_en}</p>}
                        <dl className="mt-auto flex flex-wrap gap-x-6 gap-y-1 pt-2">
                          {f.sale_price !== null && <div><dt className="text-muted">{tr('বিক্রির দাম', 'Sale price')}</dt><dd className="text-lg font-bold">{formatMoney(f.sale_price)}</dd></div>}
                          {f.rent_price !== null && <div><dt className="text-muted">{tr('মাসিক ভাড়া', 'Monthly rent')}</dt><dd className="text-lg font-bold">{formatMoney(f.rent_price)}</dd></div>}
                        </dl>
                        {f.requested ? <p><Badge tone="warn">{tr('আপনি আবেদন করেছেন', 'You have applied')}</Badge></p> : buyer && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {f.can_buy && <button type="button" className="btn btn-primary" aria-label={tr(`${name}: কেনার আবেদন`, `${name}: apply to buy`)} onClick={() => setAsking({ flat: f, kind: 'sale', key: crypto.randomUUID() })}>{tr('কেনার আবেদন', 'Apply to buy')}</button>}
                            {f.can_rent && <button type="button" className={f.can_buy ? 'btn' : 'btn btn-primary'} aria-label={tr(`${name}: ভাড়ার আবেদন`, `${name}: apply to rent`)} onClick={() => setAsking({ flat: f, kind: 'rent', key: crypto.randomUUID() })}>{tr('ভাড়ার আবেদন', 'Apply to rent')}</button>}
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
              {tab !== 'rent' && shown.some((f) => f.sale_price !== null) && <LoanCalculator prices={shown.flatMap((f) => (f.sale_price !== null ? [f.sale_price] : []))} />}
              {requests.length > 0 && (
                <Card title={tr('আমার আবেদন', 'My applications')}>
                  <ul className="divide-y divide-line text-sm">
                    {requests.map((r) => {
                      const flat = flats.find((f) => f.id === r.unit_id);
                      return (
                        <li key={r.id} className="flex flex-wrap items-center gap-3 py-3">
                          <span className="min-w-0 flex-1 basis-52">
                            <b className="font-semibold">{flat ? (lang === 'bn' ? flat.name_bn : flat.name_en) : r.ref_no}</b>
                            <span className="block text-muted">{[r.ref_no, r.kind === 'sale' ? tr('কেনা', 'Buy') : tr('ভাড়া', 'Rent'), formatMoney(r.price), formatDate(r.created_at)].join(' · ')}</span>
                            {r.reason && <span className="block">{tr('কারণ', 'Reason')}: {r.reason}</span>}
                          </span>
                          <Badge tone={FLAT_TONES[r.status]}>{pair(findValue('flat_requests', 'status', r.status))}</Badge>
                          {r.status === 'requested' && buyer && <ActionButton onClick={() => run(() => backend.rpc('cancel_flat_request', { p_id: r.id }), tr('আবেদন বাতিল হয়েছে।', 'Application cancelled.'))}>{tr('আবেদন বাতিল করুন', 'Cancel')}</ActionButton>}
                          {r.status === 'approved' && <Link to="/property" className="btn">{tr('আমার ফ্ল্যাট ও ভাড়া', 'My flat and rent')}</Link>}
                        </li>
                      );
                    })}
                  </ul>
                </Card>
              )}
            </>
          );
        }}
      </Ready>
      {asking && (
        <FormDialog
          title={asking.kind === 'sale' ? tr('কেনার আবেদন', 'Apply to buy') : tr('ভাড়ার আবেদন', 'Apply to rent')} onClose={() => setAsking(null)}
          saveLabel={tr('আবেদন পাঠান', 'Send application')} success={tr('আবেদন পাঠানো হয়েছে।', 'Application sent.')}
          fields={[
            { name: 'note', label: tr('কিছু জানাতে চাইলে লিখুন', 'Anything you want to say'), type: 'textarea', full: true, hint: tr('NID, কার্ড বা ব্যাংকের নম্বর লিখবেন না', 'Do not enter NID, card or bank numbers') },
            { name: 'agree', label: tr('শর্তগুলো পড়েছি। অনুমোদনের পরেও আলাদা চুক্তি সই না হওয়া পর্যন্ত কেনা বা ভাড়া চূড়ান্ত নয়, তা বুঝেছি।', 'I have read the terms. I understand that even after approval, nothing is final until a separate agreement is signed.'), type: 'checkbox', required: true },
          ]}
          onSave={(v) => {
            if (v.agree !== true) throw new BackendError('fill_required');
            const price = asking.kind === 'sale' ? asking.flat.sale_price : asking.flat.rent_price;
            return backend.rpc('request_flat', { p_unit: asking.flat.id, p_kind: asking.kind, p_price: price, p_note: v.note ?? '', p_agree: true, p_request_key: asking.key });
          }}
        >
          <p className="text-sm"><b className="font-semibold">{lang === 'bn' ? asking.flat.name_bn : asking.flat.name_en}</b> · {formatMoney(asking.kind === 'sale' ? asking.flat.sale_price : asking.flat.rent_price)}{asking.kind === 'rent' && tr(' প্রতি মাসে', ' a month')}</p>
          {!me!.identity_ready && <Notice>{tr('অনুমোদনের আগে প্রোফাইলে মোবাইল নম্বর দিন ও NID-এর ছবি আপলোড করুন।', 'Before it can be approved, add your mobile number and upload a photo of your NID in your profile.')}</Notice>}
        </FormDialog>
      )}
    </div>
  );
}
