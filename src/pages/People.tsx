import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp, useData } from '../context/App';
import { isCustomer, type Profile } from '../lib/models';
import { formatDate } from '../lib/format';
import { EditPersonalData, NidFiles, RevealPersonalData, Step, VerifyPhone } from '../components/PersonalData';
import { ActionButton, AddButton, Badge, Card, Empty, FormDialog, Notice, PageHeader, Ready } from '../components/ui';

export default function People() {
  const { backend, me, tr, typed } = useApp();
  const user = me!;
  const admin = user.role === 'super_admin';
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const result = useData('people', async (b) => (await b.select<Profile>('profiles', { order: 'created_at', desc: true }))
    // Admins check the identity of every customer, including share buyers. Staff see only the accounts they created.
    .filter((p) => isCustomer(p.role) && !p.deleted_at));

  return (
    <div className="space-y-5">
      <PageHeader
        title={admin ? tr('গ্রাহক ও পরিচয়', 'Customers and identity') : tr('জমির মালিক', 'Landowners')}
        subtitle={admin ? tr('সবার ফোন ও NID যাচাই করুন', 'Check everyone’s phone and NID') : tr('আপনার তৈরি করা অ্যাকাউন্ট', 'Accounts you created')}
      >
        <AddButton onClick={() => setAdding(true)}>{tr('মালিকের অ্যাকাউন্ট খুলুন', 'Create landowner account')}</AddButton>
      </PageHeader>
      <Ready result={result}>
        {(all) => {
          // Staff can also see the names of owners whose applications they work on. Those belong on the application page.
          const rows = admin ? all : all.filter((p) => p.created_by === user.id);
          const person = rows.find((p) => p.id === selected);
          return (
            <div className="grid items-start gap-5 lg:grid-cols-2">
              <Card>
                {rows.length === 0 && <Empty>{tr('এখনো কেউ নেই।', 'There is nobody here yet.')}</Empty>}
                <ul className="space-y-1">
                  {rows.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button" aria-pressed={p.id === selected} onClick={() => setSelected(p.id)}
                        className={`flex w-full flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-start text-sm ${p.id === selected ? 'bg-accent-soft' : 'hover:bg-sunken'}`}
                      >
                        <span><b className="font-medium">{typed(p.full_name) || '—'}</b><span className="block text-xs text-muted">{formatDate(p.created_at)}</span></span>
                        <span className="flex flex-wrap gap-1">
                          <Badge tone={p.phone_verified_at ? 'good' : 'warn'}>{tr('ফোন', 'Phone')} {p.phone_verified_at ? '✓' : '✗'}</Badge>
                          <Badge tone={p.nid_verified_at ? 'good' : 'warn'}>NID {p.nid_verified_at ? '✓' : '✗'}</Badge>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </Card>
              {person && <PersonPanel key={person.id} person={person} />}
            </div>
          );
        }}
      </Ready>
      {adding && (
        <FormDialog
          title={tr('মালিকের অ্যাকাউন্ট খুলুন', 'Create landowner account')} onClose={() => setAdding(false)}
          saveLabel={tr('অ্যাকাউন্ট খুলুন', 'Create account')} success={tr('অ্যাকাউন্ট তৈরি হয়েছে।', 'Account created.')}
          fields={[
            { name: 'name', label: tr('পুরো নাম (NID অনুযায়ী)', 'Full name (as on the NID)'), required: true, full: true },
            { name: 'phone', label: tr('মালিকের নিজের মোবাইল নম্বর', 'The landowner’s own mobile number'), type: 'tel', required: true, full: true },
          ]}
          onSave={async (v) => {
            const { id } = await backend.invoke<{ id: string }>('create-landowner', { full_name: v.name ?? '', phone: v.phone ?? '' });
            setSelected(id);
          }}
        >
          <Notice tone="warn">
            {tr(
              'নাম ও নম্বর রাখার আগে মালিকের অনুমতি নিন। এই নম্বরের কোড দিয়েই পরে অ্যাকাউন্ট চালু হবে, তাই কখনো অন্য কারও নম্বর দেবেন না।',
              'Get the landowner’s permission before saving their name and number. A code sent to this number will activate the account later, so never use anyone else’s number.',
            )}
          </Notice>
        </FormDialog>
      )}
    </div>
  );
}

function PersonPanel({ person }: { person: Profile }) {
  const { backend, me, run, tr, typed } = useApp();
  const admin = me!.role === 'super_admin';
  const mine = person.created_by === me!.id;
  const [editing, setEditing] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const claimed = Boolean(person.activated_at);
  // Staff may edit only until the owner activates the account. The database checks this too.
  const canEdit = admin || (mine && !claimed);
  const ready = person.phone_verified_at && person.nid_verified_at;

  return (
    <div className="space-y-4">
      <Card title={typed(person.full_name)} subtitle={claimed ? tr('মালিক নিজে অ্যাকাউন্ট ব্যবহার করছেন', 'The owner uses this account') : tr('মালিক এখনো অ্যাকাউন্ট চালু করেননি', 'Not activated by the owner yet')}>
        <div className="flex flex-wrap gap-2">
          {canEdit && <button type="button" className="btn" onClick={() => setEditing(true)}>{tr('তথ্য যোগ বা পরিবর্তন', 'Add or edit details')}</button>}
        </div>
        <div className="mt-3 empty:hidden"><RevealPersonalData userId={person.id} /></div>
      </Card>
      <Step done={Boolean(person.phone_verified_at)} title={tr('1. ফোন ও সম্মতি', '1. Phone and consent')}>
        {!person.phone_verified_at && <button type="button" className="btn btn-primary" onClick={() => setVerifying(true)}>{tr('কোড দিয়ে যাচাই করুন', 'Verify with a code')}</button>}
      </Step>
      <Step done={Boolean(person.nid_verified_at)} title={tr('2. NID যাচাই', '2. NID check')}>
        <NidFiles userId={person.id} canUpload={!claimed} />
        {!person.nid_verified_at && (
          <>
            <p className="text-sm text-muted">{tr('NID নম্বর যোগ করুন, তারপর আসল NID-এর সাথে নাম, নম্বর ও ছবি মিলিয়ে দেখুন।', 'Add the NID number, then compare the name, number and photo with the original NID.')}</p>
            <ActionButton className="btn btn-primary" onClick={() => run(() => backend.rpc('verify_nid', { p_user: person.id }), tr('NID যাচাই হয়েছে।', 'NID verified.'))}>
              {tr('মিলিয়ে দেখেছি, NID ঠিক আছে', 'I checked it, the NID is correct')}
            </ActionButton>
          </>
        )}
      </Step>
      {mine && me!.role === 'staff' && (
        <Step done={false} title={tr('3. মালিকের পক্ষে আবেদন', '3. Apply for the owner')}>
          {ready
            ? <Link to="/applications" className="btn btn-primary">{tr('আবেদন করুন', 'Go to applications')}</Link>
            : <p className="text-sm text-muted">{tr('জমা দেওয়ার আগে ধাপ 1 ও 2 শেষ করুন।', 'Finish steps 1 and 2 before submitting.')}</p>}
        </Step>
      )}
      {editing && <EditPersonalData person={person} onClose={() => setEditing(false)} />}
      {verifying && <VerifyPhone person={person} own={false} onClose={() => setVerifying(false)} />}
    </div>
  );
}
