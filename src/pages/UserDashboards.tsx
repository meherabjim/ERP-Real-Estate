/** The customers page, and the bar shown while an admin sees how a user's dashboard looks. */
import { useState } from 'react';
import { Eye, UserRound } from 'lucide-react';
import { NidFiles, RevealPersonalData, useMasked } from '../components/PersonalData';
import { Badge, Card, Empty, PageHeader, Ready } from '../components/ui';
import { useApp, useData } from '../context/App';
import { formatDate } from '../lib/format';
import type { Profile, RoleDefault } from '../lib/models';

/** The customers: everyone who opened an account as a member, newest first, with their details in short. */
export default function Customers() {
  const { tr, typed } = useApp();
  const masked = useMasked();
  const [open, setOpen] = useState<string | null>(null);
  const result = useData('customers', async (b) => (await b.select<Profile>('profiles', { order: 'created_at', desc: true }))
    .filter((u) => !u.deleted_at && u.role !== 'super_admin'));
  return (
    <div className="space-y-5">
      <PageHeader title={tr('গ্রাহক', 'Customers')} />
      <Card>
        <Ready result={result}>
          {(users) => (
            <>
              {users.length === 0 && <Empty>{tr('এখনো কেউ অ্যাকাউন্ট খোলেননি।', 'Nobody has opened an account yet.')}</Empty>}
              <ul className="divide-y divide-line">
                {users.map((u) => {
                  const m = masked.find((x) => x.id === u.id);
                  const details = [m?.phone, m?.nid && `NID ${m.nid}`, m?.email].filter(Boolean).join(' · ');
                  const shown = open === u.id;
                  return (
                    <li key={u.id} className="py-3 text-sm">
                      <button type="button" aria-expanded={shown} onClick={() => setOpen(shown ? null : u.id)}
                        className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-lg text-start hover:text-accent">
                        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-strong"><UserRound size={18} aria-hidden /></span>
                        <span className="min-w-0 flex-1 basis-48">
                          <b className="font-semibold">{typed(u.full_name) || '—'}</b>
                          <span className="block text-xs text-muted" translate="no">{[formatDate(u.created_at), details].filter(Boolean).join(' · ')}</span>
                        </span>
                        <span className="flex flex-wrap gap-1">
                          {!u.active && <Badge tone="bad">{tr('বন্ধ', 'Inactive')}</Badge>}
                        </span>
                      </button>
                      {shown && (
                        <div className="mt-3 space-y-3 rounded-xl bg-sunken p-3">
                          <div className="empty:hidden"><RevealPersonalData userId={u.id} /></div>
                          <NidFiles userId={u.id} canUpload={false} />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </Ready>
      </Card>
    </div>
  );
}

/** Stays on screen while an admin looks at someone's dashboard, so it is never mistaken for their own. */
export function ViewBar() {
  const { me, backend, tr, label, typed } = useApp();
  const roles = useData(backend.viewing ? 'roles' : null, (b) => b.select<RoleDefault>('role_defaults'));
  if (!backend.viewing || !me) return null;
  const role = label(roles.data?.find((r) => r.role === me.role));
  const name = typed(me.full_name);
  return (
    <>
    {/* Space, so the bar never covers the end of the page. */}
    <div className="no-print h-24 bg-night sm:h-16" aria-hidden />
    <div className="no-print fixed inset-x-0 bottom-0 z-50 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 border-t border-on-gold/20 bg-gold px-4 py-2 text-sm font-semibold text-on-gold shadow-lg" role="status">
      <span className="inline-flex items-center gap-2"><Eye size={17} aria-hidden />{[name, role !== name && role].filter(Boolean).join(' · ')} · {tr('শুধু দেখা যাবে', 'View only')}</span>
      <button type="button" className="min-h-9 rounded-lg bg-night px-4 text-white hover:bg-night/90" onClick={() => backend.signOut()}>{tr('অ্যাডমিনে ফিরুন', 'Back to admin')}</button>
    </div>
    </>
  );
}
