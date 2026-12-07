import { useState } from 'react';
import { useApp, useData } from '../context/App';
import { BackendError } from '../backend/types';
import type { Profile, RoleDefault } from '../lib/models';
import { MODULES, QUEUES } from '../lib/models';
import { formatMoney, parseNumber } from '../lib/format';
import { useMasked } from '../components/PersonalData';
import { ViewLink } from './UserDashboards';
import { Badge, Card, Dialog, FormDialog, Notice, PageHeader, Ready, type Field } from '../components/ui';

export default function UsersPage() {
  const { me, backend, tr, pair, label, typed } = useApp();
  const [helping, setHelping] = useState<Profile | null>(null);
  const [code, setCode] = useState<{ code: string; login: string } | null>(null);
  const [editing, setEditing] = useState<Profile | null>(null);
  const [access, setAccess] = useState<Profile | null>(null);
  const masked = useMasked();
  const [editingRole, setEditingRole] = useState<RoleDefault | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [removing, setRemoving] = useState<Profile[] | null>(null);
  const result = useData('users', async (b) => {
    const [users, roles] = await Promise.all([
      b.select<Profile>('profiles', { order: 'created_at' }), b.select<RoleDefault>('role_defaults'),
    ]);
    // Every customer is now simply a user. Deleted people are left out.
    return { users: users.filter((u) => !u.deleted_at), roles: roles.filter((r) => ['super_admin', 'landowner'].includes(r.role)) };
  });
  /** The admin can delete anyone except themselves and an admin. */
  const deletable = (u: Profile) => u.id !== me?.id && u.role !== 'super_admin';
  const yesNo = (v: boolean) => (v ? tr('হ্যাঁ', 'Yes') : tr('না', 'No'));
  const moduleOptions = Object.keys(MODULES).map((value) => ({ value, label: pair(MODULES[value]) }));
  const choice = [
    { value: 'default', label: tr('ভূমিকার ডিফল্ট', 'Role default') },
    { value: 'yes', label: tr('হ্যাঁ', 'Yes') }, { value: 'no', label: tr('না', 'No') },
  ];
  const toChoice = (v: boolean | null) => (v === null ? 'default' : v ? 'yes' : 'no');
  const fromChoice = (v: string) => (v === 'default' ? null : v === 'yes');
  const toAmount = (v: unknown) => {
    const n = parseNumber(v);
    if (n === null || n < 0) throw new BackendError('invalid_amount');
    return n;
  };
  const limit = (n: number | null) => (n === null ? tr('সীমা নেই', 'No limit') : formatMoney(n));

  /** What this person can do, after their own settings are added to their role. */
  function describe(u: Profile, roles: RoleDefault[]) {
    if (u.role === 'super_admin') return tr('সব অংশ ব্যবহার করতে পারেন', 'Can use every part');
    const r = roles.find((x) => x.role === u.role);
    if (!r) return '';
    const methods = [(u.can_pay_online ?? r.can_pay_online) && tr('অনলাইন', 'online'), (u.can_pay_cash ?? r.can_pay_cash) && tr('নগদ', 'cash')].filter(Boolean).join(', ');
    const parts = (u.modules ?? r.modules).map((m) => pair(MODULES[m])).join(', ');
    return [
      `${tr('অংশ', 'Parts')}: ${parts || tr('কোনোটি নয়', 'none')}`,
      u.role === 'staff'
        ? `${tr('তালিকা', 'Queues')}: ${u.queues.map((q) => pair(QUEUES[q])).join(', ') || tr('কোনোটি নয়', 'none')}`
        : `${tr('পেমেন্ট', 'Payments')}: ${methods ? `${methods}, ${tr('অনুমোদনের সীমা', 'approval limit')} ${limit(u.no_approval_limit ? null : u.approval_threshold ?? r.approval_threshold)}` : tr('বন্ধ', 'off')}`,
    ].join(' · ');
  }

  const userFields = (roles: RoleDefault[]): Field[] => [
    // There is one admin, and everyone else is a user.
    { name: 'role', label: tr('ভূমিকা', 'Role'), type: 'select', heading: tr('অ্যাকাউন্ট', 'Account'), full: true, options: roles.filter((r) => r.role === 'landowner').map((r) => ({ value: r.role, label: label(r) })), show: (v) => v.role !== 'super_admin' },
    { name: 'active', label: tr('অ্যাকাউন্ট চালু আছে', 'Account is active'), type: 'checkbox' },
    { name: 'online', label: tr('অনলাইনে পেমেন্ট করতে পারবেন?', 'Can pay online?'), type: 'select', options: choice, heading: tr('পেমেন্ট', 'Payments') },
    { name: 'cash', label: tr('নগদে পেমেন্ট করতে পারবেন?', 'Can pay cash?'), type: 'select', options: choice },
    {
      name: 'limitMode', label: tr('অনুমোদনের সীমা', 'Approval limit'), type: 'select',
      options: [choice[0], { value: 'custom', label: tr('নিজস্ব সীমা', 'Own limit') }, { value: 'none', label: tr('সীমা নেই', 'No limit') }],
    },
    { name: 'threshold', label: tr('নিজস্ব সীমা (৳)', 'Own limit (৳)'), type: 'number', show: (v) => v.limitMode === 'custom' },
    { name: 'moduleMode', label: tr('কোন অংশ ব্যবহার করতে পারবেন', 'Which parts they can use'), type: 'select', full: true, heading: tr('অ্যাপের অংশ', 'Parts of the app'), show: (v) => v.role !== 'super_admin', options: [choice[0], { value: 'custom', label: tr('নিজস্ব তালিকা', 'Own list') }] },
    { name: 'modules', label: tr('নিজস্ব মডিউলের তালিকা', 'Own list of modules'), type: 'checks', options: moduleOptions, show: (v) => v.role !== 'super_admin' && v.moduleMode === 'custom' },
    { name: 'verify', label: tr('নগদ টাকা যাচাই করতে পারবেন?', 'Can verify cash?'), type: 'select', options: choice, full: true, heading: tr('স্টাফের কাজ', 'Staff work'), show: (v) => v.role === 'staff', hint: tr('নিচে "পেমেন্ট যাচাই" তালিকাও দিতে হবে', 'They also need the payment verification queue below') },
    { name: 'queues', label: tr('কাজের তালিকা', 'Work queues'), type: 'checks', show: (v) => v.role === 'staff', options: Object.keys(QUEUES).map((value) => ({ value, label: pair(QUEUES[value]) })) },
  ];

  return (
    <div className="space-y-5">
      <PageHeader title={tr('ব্যবহারকারী ও অনুমতি', 'Users & permissions')} />
      <Notice>{tr('এখানে শুধু একজন অ্যাডমিন থাকেন, আর বাকি সবাই ব্যবহারকারী। নির্মাণ ও আবেদনের কাজ অ্যাডমিন নিজে করেন।', 'There is one admin, and everyone else is a user. The admin does the construction and application work.')}</Notice>
      <Ready result={result}>
        {({ users, roles }) => {
          const can = users.filter(deletable);
          const picked = can.filter((u) => chosen.includes(u.id));
          const all = can.length > 0 && picked.length === can.length;
          return (
          <>
            <Card
              title={tr('ব্যবহারকারী', 'Users')}
              action={can.length > 0 && (
                <span className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex min-h-10 items-center gap-2 text-sm">
                    <input type="checkbox" className="size-4" checked={all} onChange={() => setChosen(all ? [] : can.map((u) => u.id))} />
                    {tr('সবাইকে বাছুন', 'Choose everyone')}
                  </label>
                  <button type="button" className="btn btn-danger" disabled={picked.length === 0} onClick={() => setRemoving(picked)}>
                    {tr(`বাছাই করা ${picked.length} জনকে মুছুন`, `Delete the ${picked.length} chosen`)}
                  </button>
                </span>
              )}
            >
              <ul className="divide-y divide-line">
                {users.map((u) => (
                  <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                    {deletable(u) && (
                      <input type="checkbox" className="size-4 shrink-0" checked={chosen.includes(u.id)}
                        aria-label={tr(`${typed(u.full_name) || '—'}: বাছুন`, `${typed(u.full_name) || '—'}: choose`)}
                        onChange={(e) => setChosen((c) => (e.target.checked ? [...c, u.id] : c.filter((x) => x !== u.id)))} />
                    )}
                    <span className="min-w-0 flex-1 basis-56">
                      <b className="font-semibold">{typed(u.full_name) || '—'}</b>
                      <span className="block text-muted">{describe(u, roles)}</span>
                      {masked.filter((x) => x.id === u.id).map((x) => {
                        const parts = [x.phone && `${tr('ফোন', 'Phone')} ${x.phone}`, x.nid && `NID ${x.nid}`, x.email].filter(Boolean);
                        return parts.length > 0 && <span key={u.id} className="block text-muted" translate="no">{parts.join(' · ')}</span>;
                      })}
                    </span>
                    <span className="flex flex-wrap items-center gap-2">
                      <Badge tone="accent">{label(roles.find((r) => r.role === u.role))}</Badge>
                      {u.can_see_personal && <Badge tone="warn">{tr('পুরো ব্যক্তিগত তথ্য দেখতে পারেন', 'Can see full personal details')}</Badge>}
                      {u.role === 'super_admin' && u.active && <button type="button" className="btn" aria-label={tr(`${typed(u.full_name)}: ব্যক্তিগত তথ্যের অনুমতি`, `${typed(u.full_name)}: personal details permission`)} onClick={() => setAccess(u)}>{tr('ব্যক্তিগত তথ্যের অনুমতি', 'Personal details permission')}</button>}
                      {!u.active && <Badge tone="bad">{tr('বন্ধ', 'Inactive')}</Badge>}
                      <button type="button" className="btn" aria-label={tr(`${typed(u.full_name)}: অনুমতি বদলান`, `${typed(u.full_name)}: edit permissions`)} onClick={() => setEditing(u)}>{tr('অনুমতি', 'Permissions')}</button>
                      {backend.viewAs && u.active && u.role !== 'super_admin' && <ViewLink value={u.id} name={typed(u.full_name)} />}
                      {backend.createResetCode && u.active && u.id !== me?.id && (
                        <button type="button" className="btn" aria-label={tr(`${typed(u.full_name)}: পাসওয়ার্ডের কোড`, `${typed(u.full_name)}: password code`)} onClick={() => setHelping(u)}>{tr('পাসওয়ার্ডের কোড', 'Password code')}</button>
                      )}
                      {deletable(u) && (
                        <button type="button" className="btn btn-danger" aria-label={tr(`${typed(u.full_name) || '—'}: মুছুন`, `${typed(u.full_name) || '—'}: delete`)} onClick={() => setRemoving([u])}>{tr('মুছুন', 'Delete')}</button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
            <Card title={tr('ভূমিকার ডিফল্ট অনুমতি', 'Default permissions by role')}>
              <ul className="divide-y divide-line">
                {roles.filter((r) => r.role !== 'super_admin').map((r) => (
                  <li key={r.role} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                    <span>
                      <b className="font-medium">{label(r)}</b>
                      <span className="block text-muted">
                        {tr('অনলাইন', 'Online')}: {yesNo(r.can_pay_online)} · {tr('নগদ', 'Cash')}: {yesNo(r.can_pay_cash)} · {tr('সীমা', 'Limit')}: {limit(r.approval_threshold)} · {r.modules.map((m) => pair(MODULES[m])).join(', ') || '—'}
                      </span>
                    </span>
                    <button type="button" className="btn" aria-label={tr(`${r.label_bn}: পরিবর্তন`, `${r.label_en}: edit`)} onClick={() => setEditingRole(r)}>{tr('পরিবর্তন', 'Edit')}</button>
                  </li>
                ))}
              </ul>
            </Card>
            {removing && (
              <FormDialog
                danger title={removing.length === 1 ? (typed(removing[0].full_name) || '—') : tr(`${removing.length} জন ব্যবহারকারী`, `${removing.length} users`)}
                onClose={() => setRemoving(null)} fields={[]} saveLabel={tr('মুছে ফেলুন', 'Delete')} success={tr('মুছে ফেলা হয়েছে।', 'Deleted.')}
                onSave={async () => {
                  for (const u of removing) await backend.rpc('admin_delete_user', { p_user: u.id });
                  setChosen([]);
                }}
              >
                {removing.length > 1 && <p className="text-sm">{removing.map((u) => typed(u.full_name) || '—').join(', ')}</p>}
                <p className="text-sm text-muted">{tr('নাম, ফোন, NID, ব্যাংকের তথ্য আর লগইন মুছে যাবে। এরা আর কখনো লগইন করতে পারবেন না, আর কোনো তালিকায় দেখাবে না। টাকা, আবেদন বা অন্য কোনো রেকর্ড থাকলে সেগুলো থেকে যাবে, যাতে হিসাব ঠিক থাকে। এটা ফেরানো যায় না।',
                  'Their name, phone, NID, bank details and login are deleted. They can never log in again, and they are left out of every list. Any payments, applications or other records stay, so the accounts still add up. This cannot be undone.')}</p>
              </FormDialog>
            )}
            {editing && (
              <FormDialog
                title={typed(editing.full_name) || tr('ব্যবহারকারী', 'User')} fields={userFields(roles)} onClose={() => setEditing(null)}
                initial={{
                  role: editing.role, active: editing.active, online: toChoice(editing.can_pay_online), cash: toChoice(editing.can_pay_cash),
                  limitMode: editing.no_approval_limit ? 'none' : editing.approval_threshold === null ? 'default' : 'custom',
                  threshold: editing.approval_threshold ?? '', verify: toChoice(editing.can_verify_cash),
                  moduleMode: editing.modules === null ? 'default' : 'custom', modules: editing.modules ?? [], queues: editing.queues,
                }}
                onSave={async (v) => backend.rpc('admin_update_user', {
                  p_user: editing.id, p_role: v.role, p_active: v.active === true,
                  p_can_pay_online: fromChoice(v.online), p_can_pay_cash: fromChoice(v.cash),
                  p_threshold: v.limitMode === 'custom' ? toAmount(v.threshold) : null, p_no_limit: v.limitMode === 'none',
                  p_can_verify_cash: fromChoice(v.verify), p_modules: v.moduleMode === 'custom' ? v.modules : null, p_queues: v.queues,
                })}
              />
            )}
            {access && (
              <FormDialog
                title={typed(access.full_name) || '—'} danger={access.can_see_personal} onClose={() => setAccess(null)}
                saveLabel={access.can_see_personal ? tr('অনুমতি তুলে নিন', 'Remove permission') : tr('অনুমতি দিন', 'Give permission')}
                fields={[{ name: 'reason', label: tr('কারণ', 'Reason'), required: true, full: true }]}
                onSave={(v) => backend.rpc('set_personal_access', { p_user: access.id, p_allowed: !access.can_see_personal, p_reason: v.reason ?? '' })}
              >
                <p className="text-sm text-muted">{tr('এই অনুমতি থাকলে কারণ লিখে অন্যের পুরো ফোন, NID, ইমেইল ও ব্যাংকের তথ্য দেখা এবং NID যাচাই করা যায়। প্রতিবার দেখার রেকর্ড থাকে। নিজেকে এই অনুমতি দেওয়া যায় না, তবে একজনই অ্যাডমিন থাকলে যায়। পাসওয়ার্ড ছাড়া ঢোকা যায় এমন অ্যাকাউন্টকে দেওয়া যায় না।',
                  'With this permission, an admin can give a reason to see someone’s full phone, NID, email and bank details, and can check NIDs. Every view is logged. You cannot give it to yourself unless you are the only admin. An account that opens without a password cannot have it.')}</p>
              </FormDialog>
            )}
            {helping && (
              <FormDialog
                title={tr('পাসওয়ার্ড বদলানোর কোড', 'Password code')} onClose={() => setHelping(null)} initial={{}}
                fields={[{ name: 'reason', label: tr('কারণ, আর পরিচয় কীভাবে নিশ্চিত হয়েছেন', 'Reason, and how you checked who they are'), type: 'textarea', required: true, full: true }]}
                onSave={async (v) => setCode(await backend.createResetCode!(helping.id, v.reason ?? ''))}
              >
                <p className="text-sm text-muted">{tr('এই কোড দিয়ে অ্যাকাউন্টের পাসওয়ার্ড বদলানো যায়। আগে পরিচয় নিশ্চিত করুন। কে কোডটি তৈরি করলেন তার রেকর্ড থাকবে, আর অ্যাকাউন্টের মালিককেও জানানো হবে।', 'This code can change the password of the account. Check who the person is first. Who made the code is logged, and the account owner is told.')}</p>
              </FormDialog>
            )}
            {code && (
              <Dialog title={tr('কোড তৈরি হয়েছে', 'The code is ready')} onClose={() => setCode(null)}>
                <p className="text-sm">{tr('লগইনের নাম', 'Login')}: <b translate="no">{code.login}</b></p>
                <p className="my-4 rounded-xl bg-sunken p-4 text-center text-2xl font-bold tracking-widest select-all" translate="no">{code.code}</p>
                <p className="text-sm text-muted">{tr('কোডটি 30 মিনিট চলবে, আর এখানে একবারই দেখা যাবে। শুধু ওই ব্যক্তিকে দিন। তিনি লগইন পেজে "পাসওয়ার্ড ভুলে গেছেন?" চেপে কোডটি ব্যবহার করবেন।', 'The code works for 30 minutes and is shown only once. Give it only to that person. They use it on the login page under "Forgot your password?".')}</p>
              </Dialog>
            )}
            {editingRole && (
              <FormDialog
                title={label(editingRole)} onClose={() => setEditingRole(null)}
                initial={{ ...editingRole, noLimit: editingRole.approval_threshold === null, threshold: editingRole.approval_threshold ?? '' }}
                fields={[
                  { name: 'can_pay_online', label: tr('অনলাইনে পেমেন্ট করতে পারবেন', 'Can pay online'), type: 'checkbox' },
                  { name: 'can_pay_cash', label: tr('নগদে পেমেন্ট করতে পারবেন', 'Can pay cash'), type: 'checkbox' },
                  { name: 'can_verify_cash', label: tr('নগদ যাচাই করতে পারবেন (শুধু স্টাফ)', 'Can verify cash (staff only)'), type: 'checkbox' },
                  { name: 'noLimit', label: tr('অনুমোদনের সীমা নেই', 'No approval limit'), type: 'checkbox' },
                  { name: 'threshold', label: tr('অনুমোদনের সীমা (৳)', 'Approval limit (৳)'), type: 'number', full: true, show: (v) => !v.noLimit },
                  { name: 'modules', label: tr('মডিউল', 'Modules'), type: 'checks', options: moduleOptions },
                ]}
                onSave={async (v) => backend.update('role_defaults', { role: editingRole.role }, {
                  can_pay_online: v.can_pay_online, can_pay_cash: v.can_pay_cash, can_verify_cash: v.can_verify_cash,
                  approval_threshold: v.noLimit ? null : toAmount(v.threshold), modules: v.modules,
                })}
              >
                <p className="text-sm text-muted">{tr('যাদের আলাদা অনুমতি দেওয়া আছে, তাদের ক্ষেত্রে এটি বদলাবে না।', 'This does not change users who have their own settings.')}</p>
              </FormDialog>
            )}
          </>
          );
        }}
      </Ready>
    </div>
  );
}
