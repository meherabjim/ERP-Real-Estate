import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  BarChart3, Bell, Building, Calculator, Eye, FileText, FolderKanban, History, Settings2, LayoutDashboard, LogOut, Menu, MessageSquare, ShieldCheck, UserRound, Users, Wallet, X, type LucideIcon,
} from 'lucide-react';
import { useApp, useData } from '../context/App';
import { viewLink } from '../backend/view';
import type { RoleDefault } from '../lib/models';
import { Brand, LocalNotice, PrefButtons, useCanSeeMessages, useLogOut, useUnread } from './shell';
import { Disclaimer, IconButton } from './ui';

/** The admin screens, with a side menu. Everyone else uses SiteLayout.tsx. */
/** The estimate disclaimer footer: not on the land applications and customers pages (owner, 2026-12-21). */
export const showsDisclaimer = (pathname: string) => !/^\/(applications|customers)(\/|$)/.test(pathname);

export default function Layout({ children }: { children: ReactNode }) {
  const { me, backend, tr, label, typed } = useApp();
  const messages = useCanSeeMessages();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const { logOut, busy } = useLogOut();
  const user = me!;

  useEffect(() => {
    setOpen(false);
    window.scrollTo(0, 0);
  }, [pathname]);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [open]);

  const unread = useUnread();
  const roles = useData('roles', (b) => b.select<RoleDefault>('role_defaults'));

  const admin = user.role === 'super_admin';
  const land = user.modules.includes('land');
  const building = user.modules.includes('construction');
  const groups: [string, [string, LucideIcon, string, boolean][]][] = [
    ['', [
      ['/', LayoutDashboard, tr('ড্যাশবোর্ড', 'Dashboard'), true],
      // How a user's dashboard looks, with no one's data. Nobody's own dashboard can be opened.
      ['view:landowner', Eye, tr('ব্যবহারকারীর ড্যাশবোর্ড', 'User dashboard'), admin && Boolean(backend.viewAs)],
    ]],
    [tr('প্রকল্প', 'Projects'), [
      // Construction opens from each project, so the two share one page.
      ['/projects', FolderKanban, tr('প্রকল্প ও নির্মাণ', 'Projects and construction'), true],
      // Soil reports have no list of their own here: each one belongs to one project or site, and is opened from its estimate.
      ['/estimates', Calculator, tr('ভবনের এস্টিমেট', 'Building estimates'), building],
      ['/property', Building, tr('ফ্ল্যাট ও ভাড়া', 'Flats and rent'), admin],
    ]],
    [tr('জমি ও গ্রাহক', 'Land and customers'), [
      ['/applications', FileText, tr('জমির আবেদন', 'Land applications'), land],
      ['/customers', Users, tr('গ্রাহক', 'Customers'), admin],
    ]],
    [tr('টাকা', 'Money'), [
      ['/payments', Wallet, tr('পেমেন্ট', 'Payments'), true],
      ['/reports', BarChart3, tr('রিপোর্ট', 'Reports'), admin],
    ]],
    [tr('পরিচালনা', 'Administration'), [
      ['/users', ShieldCheck, tr('ব্যবহারকারী ও অনুমতি', 'Users & permissions'), admin],
      ['/config', Settings2, tr('সেটিংস', 'Settings'), admin],
      ['/audit', History, tr('অডিট লগ', 'Audit log'), admin],
    ]],
    [tr('আমার', 'Me'), [
      ['/profile', UserRound, tr('আমার প্রোফাইল', 'My profile'), true],
      ['/messages', MessageSquare, tr('না পাঠানো SMS', 'Unsent SMS'), messages],
    ]],
  ];

  return (
    <div className="min-h-dvh lg:pl-64 print:pl-0" data-app="office">
      {open && <div className="no-print fixed inset-0 z-30 bg-black/50 lg:hidden" onClick={() => setOpen(false)} />}
      <aside
        id="main-menu"
        className={`on-night no-print fixed inset-y-0 left-0 z-40 w-64 flex-col bg-night text-white lg:flex ${open ? 'flex' : 'hidden'}`}
      >
        <div className="flex min-h-14 items-center gap-2.5 border-b border-white/10 px-4 py-2">
          <Brand light />
          <span className="ml-auto lg:hidden"><IconButton icon={X} label={tr('মেনু বন্ধ করুন', 'Close menu')} onClick={() => setOpen(false)} /></span>
        </div>
        <nav aria-label={tr('প্রধান মেনু', 'Main menu')} className="slim-scroll flex-1 space-y-0.5 overflow-y-auto p-3">
          {groups.map(([title, items]) => {
            const shown = items.filter((i) => i[3]);
            return shown.length > 0 && (
              <div key={title} className="not-first:pt-3">
                {title && <p className="px-3 pb-1 text-xs font-semibold text-white/65">{title}</p>}
                {shown.map(([to, Icon, name]) => (to.startsWith('view:') ? (
                  <a
                    key={to} href={viewLink(to.slice(5))} target="_blank" rel="noopener"
                    className="flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium text-white/90 hover:bg-white/10 hover:text-white lg:min-h-9"
                  >
                    <Icon size={18} className="shrink-0" aria-hidden />{name}
                  </a>
                ) : (
                  <NavLink
                    key={to} to={to} end={to === '/'}
                    className={({ isActive }) => `flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium lg:min-h-9 ${
                      isActive ? 'bg-gold text-on-gold' : 'text-white/90 hover:bg-white/10 hover:text-white'}`}
                  >
                    <Icon size={18} className="shrink-0" aria-hidden />{name}
                  </NavLink>
                )))}
              </div>
            );
          })}
        </nav>
        <div className="flex items-center gap-2 border-t border-white/10 px-3 pt-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-white/15"><UserRound size={18} aria-hidden /></span>
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-medium">{typed(user.full_name) || '—'}</p>
            <p className="text-xs text-white/75">{label(roles.data?.find((r) => r.role === user.role))}</p>
          </div>
        </div>
        <div className="p-3">
          <button
            type="button" disabled={busy} onClick={logOut}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-white/30 px-3 text-sm font-semibold text-white hover:bg-white/10 disabled:opacity-60"
          >
            <LogOut size={18} aria-hidden />{tr('লগআউট', 'Log out')}
          </button>
        </div>
      </aside>

      <div className="no-print sticky top-0 z-20 flex min-h-14 items-center justify-end gap-1 border-b border-line bg-surface px-3 sm:gap-2 sm:px-6">
        <button
          type="button" className="btn-icon lg:hidden" aria-label={tr('মেনু খুলুন', 'Open menu')}
          aria-expanded={open} aria-controls="main-menu" onClick={() => setOpen(true)}
        >
          <Menu size={20} aria-hidden />
        </button>
        <span className="mr-auto"><LocalNotice /></span>
        <Link to="/notifications" className="btn-icon relative" aria-label={tr(`নোটিফিকেশন: ${unread}টি নতুন`, `Notifications: ${unread} new`)}>
          <Bell size={19} aria-hidden />
          {unread > 0 && (
            <span className="absolute top-0.5 right-0.5 min-w-4.5 rounded-full bg-bad px-1 text-center text-[11px] leading-4.5 font-semibold text-surface">
              {unread > 49 ? '50+' : unread}
            </span>
          )}
        </Link>
        <PrefButtons />
      </div>

      <main className="mx-auto max-w-[100rem] px-4 py-5 sm:px-6 print:max-w-none print:p-0">
        {children}
        {/* Not on the land applications and customers pages (owner, 2026-12-21); the estimate pages keep it. */}
        {showsDisclaimer(pathname) && <Disclaimer />}
      </main>
    </div>
  );
}
