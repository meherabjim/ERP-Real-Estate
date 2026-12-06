/** Lets an admin open the user dashboard, or one person's, the way that person sees it. Nothing can be changed there. */
import { Eye, LayoutDashboard, UserRound } from 'lucide-react';
import { viewLink } from '../backend/view';
import { Badge, Card, Empty, PageHeader, Ready } from '../components/ui';
import { useApp, useData } from '../context/App';
import { isCustomer, type Profile, type RoleDefault } from '../lib/models';

/** Every user has the same dashboard, so this shows it as a new user would see it. */
export const USER_DASHBOARD = viewLink('landowner');

export function ViewLink({ value, name }: { value: string; name: string }) {
  const { tr } = useApp();
  return (
    <a href={viewLink(value)} target="_blank" rel="noopener" className="btn" aria-label={tr(`${name}: ড্যাশবোর্ড দেখুন`, `${name}: view dashboard`)}>
      <Eye size={16} aria-hidden />{tr('ড্যাশবোর্ড দেখুন', 'View dashboard')}
    </a>
  );
}

export default function UserDashboards() {
  const { tr, typed } = useApp();
  const result = useData('user-dashboards', async (b) => (await b.select<Profile>('profiles', { order: 'created_at', desc: true }))
    .filter((u) => u.active && u.role !== 'super_admin'));
  const big = 'card group flex min-h-24 items-center gap-4 hover:border-accent hover:shadow-md';
  return (
    <div className="space-y-5">
      <PageHeader title={tr('ইউজার ড্যাশবোর্ড', 'User dashboard')} subtitle={tr('জমির মালিক, বিনিয়োগকারী, সবার জন্য একই ড্যাশবোর্ড', 'One dashboard for everyone: landowners, investors and all other users')} />
      <div className="grid gap-4">
        <a href={USER_DASHBOARD} target="_blank" rel="noopener" className={big}>
          <span className="grid size-13 shrink-0 place-items-center rounded-2xl bg-gold text-on-gold"><LayoutDashboard size={26} aria-hidden /></span>
          <b className="text-lg font-semibold group-hover:text-accent">{tr('ইউজার ড্যাশবোর্ড খুলুন', 'Open the user dashboard')}</b>
        </a>
      </div>
      <Card title={tr('একজনের ড্যাশবোর্ড', 'One person’s dashboard')} subtitle={tr('নামে চাপলেই খুলবে। কে খুলেছেন, তার রেকর্ড থাকে', 'Press a name to open it. We record who opens it')}>
        <Ready result={result}>
          {(users) => (
            <>
              {users.length === 0 && <Empty>{tr('এখনো কোনো ব্যবহারকারী নেই।', 'There are no users yet.')}</Empty>}
              <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {users.map((u) => {
                  const name = typed(u.full_name) || '—';
                  return (
                    <li key={u.id}>
                      <a href={viewLink(u.id)} target="_blank" rel="noopener" aria-label={tr(`${name}: ড্যাশবোর্ড দেখুন`, `${name}: view dashboard`)}
                        className="group flex min-h-14 items-center gap-3 rounded-xl border border-line px-3 py-2 text-sm hover:border-accent hover:bg-sunken">
                        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-strong"><UserRound size={18} aria-hidden /></span>
                        <b className="min-w-0 flex-1 font-semibold group-hover:text-accent">{name}</b>
                        {!isCustomer(u.role) && <Badge tone="accent">{tr('স্টাফ', 'Staff')}</Badge>}
                        <Eye size={17} className="shrink-0 text-muted" aria-hidden />
                      </a>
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
