/** Phone, NID and bank details, used on the profile page and for landowners helped by staff. */
import { useRef, useState, type ReactNode } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useApp, useData } from '../context/App';
import { BackendError } from '../backend/types';
import type { FileRow } from '../lib/models';
import { DemoInboxButton } from '../pages/Demo';
import { Card, FileButton, FormDialog, Notice, UploadButton } from './ui';

interface Person { id: string; full_name: string; full_name_en?: string; phone_verified_at: string | null; nid_verified_at: string | null }

export function EditPersonalData({ person, onClose }: { person: Person; onClose: () => void }) {
  const { backend, tr } = useApp();
  return (
    <FormDialog
      title={tr('ব্যক্তিগত তথ্য', 'Personal details')} onClose={onClose} initial={{ name: person.full_name, name_en: person.full_name_en ?? '' }}
      fields={[
        { name: 'name', label: tr('পুরো নাম (বাংলায়)', 'Full name in Bangla') },
        { name: 'name_en', label: tr('পুরো নাম (ইংরেজিতে)', 'Full name in English') },
        { name: 'phone', label: tr('মোবাইল নম্বর', 'Mobile number'), type: 'tel' },
        { name: 'nid', label: tr('NID নম্বর', 'NID number') },
        { name: 'bank', label: tr('ব্যাংকের তথ্য (ঐচ্ছিক)', 'Bank details (optional)'), type: 'textarea' },
      ]}
      onSave={(v) => backend.rpc('save_my_details', {
        p_user: person.id, p_full_name: v.name ?? '', p_full_name_en: v.name_en ?? '', p_phone: v.phone ?? '', p_nid: v.nid ?? '', p_bank: v.bank ?? '',
      })}
    >
      <Notice>{tr('ফাঁকা ঘরের আগের তথ্য একই থাকবে। নতুন ফোন নম্বর আবার যাচাই করতে হবে। নাম বা NID বদলালে NID আবার যাচাই করাতে হবে।', 'Empty boxes keep the saved value. A new phone number must be verified again. Changing a name or the NID means the NID must be checked again.')}</Notice>
    </FormDialog>
  );
}

/** Your own details, after one press. Every read is logged. */
export function ViewPersonalData({ userId }: { userId: string }) {
  const { backend, run, tr } = useApp();
  const [data, setData] = useState<{ phone: string | null; nid: string | null; bank: string | null } | null>(null);
  return (
    <div>
      <button
        type="button" className="btn"
        onClick={async () => {
          if (data) { setData(null); return; }
          await run(async () => {
            const rows = await backend.rpc<NonNullable<typeof data>[]>('read_personal_data', { p_user: userId, p_reason: '' });
            setData(rows[0] ?? { phone: null, nid: null, bank: null });
          });
        }}
      >
        {data ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}
        {data ? tr('লুকান', 'Hide') : tr('ফোন, NID ও ব্যাংকের তথ্য দেখুন', 'View phone, NID and bank details')}
      </button>
      {data && (
        <dl className="mt-3 divide-y divide-line text-sm">
          {[[tr('ফোন', 'Phone'), data.phone], ['NID', data.nid], [tr('ব্যাংক', 'Bank'), data.bank]].map(([name, value]) => (
            <div key={name} className="flex justify-between gap-4 py-2">
              <dt className="text-muted">{name}</dt><dd className="text-end font-medium whitespace-pre-line">{value || '—'}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

export interface Masked { id: string; phone: string | null; nid: string | null; email: string | null }
/** Masked details for admins. Nothing is shown if they cannot be read. */
export function useMasked() {
  const { me } = useApp();
  return useData(me?.role === 'super_admin' ? 'masked-people' : null, (b) => b.rpc<Masked[]>('masked_people').catch(() => [])).data ?? [];
}

/** Someone else's details, masked. An admin with the permission can show one in full by giving a reason, which is logged first. */
export function RevealPersonalData({ userId }: { userId: string }) {
  const { backend, me, tr } = useApp();
  const masked = useMasked().find((x) => x.id === userId);
  const allowed = useData(`reveal-${me!.id}`, async (b) => (await b.select<{ can_see_personal: boolean }>('profiles', { eq: { id: me!.id } }))[0]?.can_see_personal === true).data;
  const [asking, setAsking] = useState<string | null>(null);
  const [shown, setShown] = useState<Record<string, string | null>>({});
  const rows: [string, string, string | null | undefined][] = [
    ['phone', tr('ফোন', 'Phone'), masked?.phone], ['nid', 'NID', masked?.nid], ['email', tr('ইমেইল', 'Email'), masked?.email], ['bank', tr('ব্যাংক', 'Bank'), undefined],
  ];
  if (me!.role !== 'super_admin') return null;
  return (
    <div>
      <dl className="divide-y divide-line text-sm">
        {rows.map(([field, name, value]) => (
          <div key={field} className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-1.5">
            <dt className="text-muted">{name}</dt>
            <dd className="flex flex-wrap items-center justify-end gap-2 font-medium" translate="no">
              {field in shown ? shown[field] || '—' : value ?? (field === 'bank' ? '••••' : '—')}
              {allowed && !backend.viewing && (field in shown
                ? <button type="button" className="btn-icon" aria-label={tr(`${name}: লুকান`, `${name}: hide`)} onClick={() => setShown(({ [field]: _, ...rest }) => rest)}><EyeOff size={16} aria-hidden /></button>
                : <button type="button" className="btn-icon" aria-label={tr(`${name}: পুরোটা দেখুন`, `${name}: show in full`)} onClick={() => setAsking(field)}><Eye size={16} aria-hidden /></button>)}
            </dd>
          </div>
        ))}
      </dl>
      {allowed === false && <p className="mt-2 text-xs text-muted">{tr('পুরো তথ্য দেখতে ও NID যাচাই করতে আলাদা অনুমতি লাগে। "ব্যবহারকারী ও অনুমতি" থেকে এটি দেওয়া যায়।', 'You need a separate permission to see full details and check NIDs. It can be given under "Users & permissions".')}</p>}
      {asking && (
        <FormDialog
          title={rows.find((r) => r[0] === asking)![1]} saveLabel={tr('দেখুন', 'View')} success={tr('দেখার রেকর্ড রাখা হয়েছে।', 'This access has been logged.')}
          fields={[{ name: 'reason', label: tr('কেন দেখছেন?', 'Why do you need to see this?'), required: true, full: true }]} onClose={() => setAsking(null)}
          onSave={async (v) => {
            const value = await backend.rpc<string | null>('reveal_personal', { p_user: userId, p_field: asking, p_reason: v.reason ?? '' });
            setShown((old) => ({ ...old, [asking]: value }));
          }}
        >
          <p className="text-sm text-muted">{tr('কে, কখন, কোন তথ্য আর কেন দেখেছেন, তার রেকর্ড রাখা হয়।', 'We record who views which detail, when and why.')}</p>
        </FormDialog>
      )}
    </div>
  );
}

/** Sends a code and checks it. When staff enter the landowner's code, it also records their consent. */
export function VerifyPhone({ person, own, onClose }: { person: Person; own: boolean; onClose: () => void }) {
  const { backend, tr, typed } = useApp();
  const [sent, setSent] = useState(false);
  const justSent = useRef(false);
  if (!sent) {
    return (
      <FormDialog
        key="send" title={tr('ফোন যাচাই', 'Verify phone')} fields={[]}
        // After a code is sent, closing this dialog opens the next step.
        onClose={() => { if (justSent.current) setSent(true); else onClose(); }}
        saveLabel={tr('কোড পাঠান', 'Send code')} success={tr('কোড পাঠানো হয়েছে।', 'Code sent.')}
        onSave={async () => {
          await backend.rpc('request_phone_code', { p_user: person.id });
          justSent.current = true;
        }}
      >
        <p className="text-sm">{tr(`${typed(person.full_name) || 'আপনার'} ফোনে 6 সংখ্যার কোড যাবে। কোডের মেয়াদ 5 মিনিট।`, 'We will send a 6-digit code to the phone. It is valid for 5 minutes.')}</p>
      </FormDialog>
    );
  }
  return (
    <FormDialog
      key="code" title={tr('কোড লিখুন', 'Enter the code')} onClose={onClose} saveLabel={tr('যাচাই করুন', 'Verify')}
      success={tr('ফোন যাচাই হয়েছে।', 'Phone verified.')}
      fields={[
        { name: 'code', label: tr('6 সংখ্যার কোড', '6-digit code'), required: true, full: true, autoComplete: 'one-time-code' },
        ...(own ? [] : [{
          name: 'consent', type: 'checkbox' as const, required: true,
          label: tr('জমির মালিককে শর্ত, গোপনীয়তা নীতি ও সম্মতির লেখা পড়ে শুনিয়েছি। তিনি রাজি হয়ে কোডটি দিয়েছেন।', 'I read the terms, privacy policy and consent text to the landowner. They agreed and gave me this code.'),
        }]),
      ]}
      onSave={async (v) => {
        const ok = await backend.rpc<boolean>('verify_phone_code', {
          p_user: person.id, p_code: v.code ?? '', p_consent: own || v.consent === true,
        });
        if (!ok) throw new BackendError('wrong_code');
      }}
    >
      <DemoInboxButton />
    </FormDialog>
  );
}

export function NidFiles({ userId, canUpload }: { userId: string; canUpload: boolean }) {
  const { tr } = useApp();
  const result = useData(`nid-${userId}`, (b) => b.select<FileRow>('files', { eq: { kind: 'nid', ref_id: userId }, order: 'created_at', desc: true }));
  return (
    <div>
      <p className="mb-1 text-sm font-medium">{tr('NID-এর ছবি', 'NID images')}</p>
      {result.data?.length === 0 && <p className="mb-2 text-sm text-muted">{tr('এখনো দেওয়া হয়নি', 'None uploaded yet')}</p>}
      <ul className="mb-2">{result.data?.map((f) => <li key={f.id}><FileButton id={f.id} name={f.name} /></li>)}</ul>
      {canUpload && <UploadButton kind="nid" refId={userId} label={tr('NID-এর ছবি দিন', 'Upload NID image')} />}
    </div>
  );
}

/** One step in a short checklist. */
export function Step({ done, title, children }: { done: boolean; title: string; children?: ReactNode }) {
  const { tr } = useApp();
  return (
    <Card>
      <p className="flex items-center gap-2 font-medium">
        <input type="checkbox" className="size-5 accent-accent" checked={done} readOnly tabIndex={-1} aria-label={done ? tr('সম্পন্ন', 'Done') : tr('বাকি', 'Not done')} />
        {title}
      </p>
      {children && <div className="mt-3 space-y-3">{children}</div>}
    </Card>
  );
}
