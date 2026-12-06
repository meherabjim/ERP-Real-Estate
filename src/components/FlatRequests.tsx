/** For admins: requests to buy or rent, and what everyone sees about each flat. */
import { useState } from 'react';
import { useApp, useData } from '../context/App';
import { formatDate, formatMoney, parseNumber } from '../lib/format';
import type { FileRow, Profile } from '../lib/models';
import { findValue } from '../lib/names';
import { AGREEMENT_KINDS, type FlatRequest, type Unit } from '../lib/property';
import { BackendError } from '../backend/types';
import { FLAT_TONES } from './MyRequests';
import { ActionButton, Badge, Card, Empty, FileButton, FormDialog, UploadButton } from './ui';

export function FlatRequests({ units, people, canEdit }: { units: Unit[]; people: Profile[]; canEdit: boolean }) {
  const { backend, run, tr, pair, lang, typed } = useApp();
  const [rejecting, setRejecting] = useState<FlatRequest | null>(null);
  const rows = useData('flat-requests', (b) => b.select<FlatRequest>('flat_requests', { order: 'created_at', desc: true })).data;
  if (!rows) return null;
  const waiting = rows.filter((r) => r.status === 'requested');
  return (
    <Card title={tr('কেনা ও ভাড়ার আবেদন', 'Applications to buy or rent')} subtitle={tr(`${waiting.length}টি অনুমোদনের অপেক্ষায়`, `${waiting.length} waiting for approval`)}>
      {!rows.length && <Empty>{tr('এখনো কোনো আবেদন নেই।', 'There are no applications yet.')}</Empty>}
      <ul className="divide-y divide-line text-sm">
        {[...waiting, ...rows.filter((r) => r.status !== 'requested').slice(0, 10)].map((r) => {
          const unit = units.find((u) => u.id === r.unit_id);
          return (
            <li key={r.id} className="flex flex-wrap items-center gap-3 py-3">
              <span className="min-w-0 flex-1 basis-60">
                <b className="font-semibold">{typed(people.find((p) => p.id === r.user_id)?.full_name) || '—'}</b>
                <span className="block text-muted">{[unit && `${unit.code} · ${lang === 'bn' ? unit.name_bn : unit.name_en}`, pair(AGREEMENT_KINDS[r.kind]), formatMoney(r.price), r.ref_no, formatDate(r.created_at)].filter(Boolean).join(' · ')}</span>
                {r.note && <span className="block">{r.note}</span>}
              </span>
              <Badge tone={FLAT_TONES[r.status]}>{pair(findValue('flat_requests', 'status', r.status))}</Badge>
              {canEdit && r.status === 'requested' && (
                <>
                  <ActionButton className="btn btn-primary" onClick={() => run(() => backend.rpc('decide_flat_request', { p_id: r.id, p_approve: true, p_reason: '' }), tr('অনুমোদিত হয়েছে। নিচে চুক্তির খসড়া ঠিক করুন।', 'Approved. Complete the draft agreement below.'))}>{tr('অনুমোদন দিন', 'Approve')}</ActionButton>
                  <button type="button" className="btn btn-danger" onClick={() => setRejecting(r)}>{tr('অনুমোদন দেব না', 'Do not approve')}</button>
                </>
              )}
            </li>
          );
        })}
      </ul>
      {rejecting && (
        <FormDialog
          title={rejecting.ref_no} danger onClose={() => setRejecting(null)} saveLabel={tr('অনুমোদন দেব না', 'Do not approve')}
          fields={[{ name: 'reason', label: tr('কারণ', 'Reason'), type: 'textarea', required: true, full: true, hint: tr('আবেদনকারী এটি দেখতে পাবেন', 'The applicant can see this') }]}
          onSave={(v) => backend.rpc('decide_flat_request', { p_id: rejecting.id, p_approve: false, p_reason: v.reason ?? '' })}
        />
      )}
    </Card>
  );
}

/** The price, details and photos that users see. */
export function ListingForm({ unit, onClose }: { unit: Unit; onClose: () => void }) {
  const { backend, tr, lang } = useApp();
  const photos = useData(`unit-photos-${unit.id}`, (b) => b.select<FileRow>('files', { eq: { kind: 'unit_photo', ref_id: unit.id }, order: 'created_at' })).data ?? [];
  const price = (v: unknown) => {
    if (v === undefined || v === null || String(v).trim() === '') return null;
    const n = parseNumber(v);
    if (n === null) throw new BackendError('invalid_amount');
    return n;
  };
  return (
    <FormDialog
      title={`${unit.code} · ${lang === 'bn' ? unit.name_bn : unit.name_en}`} onClose={onClose}
      initial={{ published: unit.published, sale: unit.sale_price ?? '', rent: unit.rent_price ?? '', bn: unit.details_bn, en: unit.details_en }}
      fields={[
        { name: 'published', label: tr('ব্যবহারকারীদের দেখান', 'Show to users'), type: 'checkbox' },
        { name: 'sale', label: tr('বিক্রির দাম (৳)', 'Sale price (৳)'), type: 'number', hint: tr('বিক্রি না করলে ফাঁকা রাখুন', 'Leave empty if it is not for sale') },
        { name: 'rent', label: tr('মাসিক ভাড়া (৳)', 'Monthly rent (৳)'), type: 'number', hint: tr('ভাড়া না দিলে ফাঁকা রাখুন', 'Leave empty if it is not for rent') },
        { name: 'bn', label: tr('বিবরণ (বাংলায়)', 'Details, in Bangla'), type: 'textarea', full: true },
        { name: 'en', label: tr('বিবরণ (ইংরেজিতে)', 'Details, in English'), type: 'textarea', full: true },
      ]}
      onSave={(v) => backend.rpc('set_unit_listing', { p_unit: unit.id, p_published: v.published === true, p_sale: price(v.sale), p_rent: price(v.rent), p_bn: v.bn ?? '', p_en: v.en ?? '' })}
    >
      <div className="flex flex-wrap items-center gap-3">
        {photos.map((f, n) => <FileButton key={f.id} id={f.id} name={tr(`ছবি ${n + 1}`, `Photo ${n + 1}`)} />)}
        <UploadButton kind="unit_photo" refId={unit.id} label={tr('ছবি যোগ করুন', 'Add photo')} imagesOnly />
      </div>
      <p className="text-sm text-muted">{tr('আইনজীবী আইনি লেখা চূড়ান্ত না করা পর্যন্ত কেউ কেনার আবেদন করতে পারবেন না। ভাড়ার আবেদন করা যাবে।', 'Nobody can apply to buy until a lawyer finalises the legal text. People can still apply to rent.')}</p>
    </FormDialog>
  );
}
