import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { useApp, useData } from '../context/App';
import { BackendError } from '../backend/types';
import { MODULES } from '../lib/models';
import { formatMoney } from '../lib/format';
import ClaimLogin from '../components/ClaimLogin';
import { useMadeUp } from '../components/shell';
import { EditPersonalData, NidFiles, VerifyPhone, ViewPersonalData } from '../components/PersonalData';
import { Badge, Card, FormDialog, PageHeader } from '../components/ui';

export default function ProfilePage() {
  const { me, backend, tr, pair, typed } = useApp();
  const user = me!;
  const [editing, setEditing] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const yesNo = (v: boolean) => (v ? tr('হ্যাঁ', 'Yes') : tr('না', 'No'));
  const rows = [
    [tr('অনলাইন পেমেন্ট', 'Online payment'), yesNo(user.can_pay_online)],
    [tr('নগদ পেমেন্ট', 'Cash payment'), yesNo(user.can_pay_cash)],
    [tr('এর বেশি হলে অনুমোদন লাগবে', 'Approval needed above'), user.approval_threshold === null ? tr('সীমা নেই', 'No limit') : formatMoney(user.approval_threshold)],
    [tr('মডিউল', 'Modules'), user.modules.map((m) => pair(MODULES[m])).join(', ') || '—'],
  ];
  return (
    <div>
      <PageHeader title={tr('আমার প্রোফাইল', 'My profile')} subtitle={typed(user.full_name)} />
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Card
          title={tr('ব্যক্তিগত তথ্য', 'Personal details')} subtitle={tr('ফোন, NID ও ব্যাংকের তথ্য এনক্রিপ্ট করা থাকে', 'Phone, NID and bank details are encrypted')}
          action={<button type="button" className="btn" onClick={() => setEditing(true)}><Pencil size={16} aria-hidden />{tr('পরিবর্তন', 'Edit')}</button>}
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {tr('ফোন', 'Phone')}:
              <Badge tone={user.phone_verified_at ? 'good' : 'warn'}>{user.phone_verified_at ? tr('যাচাই হয়েছে', 'Verified') : tr('যাচাই হয়নি', 'Not verified')}</Badge>
              {!user.phone_verified_at && user.has_phone && <button type="button" className="btn" onClick={() => setVerifying(true)}>{tr('যাচাই করুন', 'Verify')}</button>}
              {!user.has_phone && <span className="text-muted">{tr('আগে নম্বর যোগ করুন', 'Add a number first')}</span>}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              NID:
              <Badge tone={user.nid_verified_at ? 'good' : 'warn'}>{user.nid_verified_at ? tr('যাচাই হয়েছে', 'Verified') : tr('যাচাই হয়নি', 'Not verified')}</Badge>
            </div>
            <NidFiles userId={user.id} canUpload />
            <ViewPersonalData userId={user.id} />
          </div>
        </Card>
        <Card title={tr('আমার অনুমতি', 'My permissions')} subtitle={tr('এগুলো অ্যাডমিন ঠিক করেন', 'These are set by the admin')}>
          <dl className="divide-y divide-line text-sm">
            {rows.map(([name, value]) => (
              <div key={name} className="flex justify-between gap-4 py-2"><dt className="text-muted">{name}</dt><dd className="text-end font-medium">{value}</dd></div>
            ))}
          </dl>
        </Card>
        {backend.changePassword && <LoginCard />}
      </div>
      {editing && <EditPersonalData person={user} onClose={() => setEditing(false)} />}
      {verifying && <VerifyPhone person={user} own onClose={() => setVerifying(false)} />}
    </div>
  );
}

/** Change your password. The account behind the admin button first gets its own email and password. */
function LoginCard() {
  const { backend, tr } = useApp();
  const [open, setOpen] = useState(false);
  const real = useMadeUp() === false;
  const status = useData('setup-status', async (b) => b.setup?.status() ?? null);
  if (status.data === undefined && !status.error) return null;
  // Nobody's real email or password belongs in the test version.
  if (status.data?.mine) return real ? <ClaimLogin status={status.data} /> : null;
  const password = { type: 'password', autoComplete: 'new-password', required: true, full: true } as const;
  return (
    <Card
      title={tr('লগইনের পাসওয়ার্ড', 'Login password')}
      action={<button type="button" className="btn" onClick={() => setOpen(true)}><Pencil size={16} aria-hidden />{tr('পাসওয়ার্ড বদলান', 'Change password')}</button>}
    >
      <p className="text-sm text-muted">{tr('পাসওয়ার্ড বদলালে আপনার অন্য সব ডিভাইস লগআউট হবে।', 'Changing it logs out all your other devices.')}</p>
      {open && (
        <FormDialog
          title={tr('পাসওয়ার্ড বদলান', 'Change password')} onClose={() => setOpen(false)}
          fields={[
            { ...password, name: 'current', label: tr('এখনকার পাসওয়ার্ড', 'Current password'), autoComplete: 'current-password' },
            { ...password, name: 'password', label: tr('নতুন পাসওয়ার্ড (কমপক্ষে 8 অক্ষর)', 'New password (at least 8 characters)') },
            { ...password, name: 'again', label: tr('নতুন পাসওয়ার্ড আবার লিখুন', 'New password again') },
          ]}
          onSave={async (v) => {
            if (v.password !== v.again) throw new BackendError('passwords_differ');
            await backend.changePassword!(v.current ?? '', v.password ?? '');
          }}
        />
      )}
    </Card>
  );
}
