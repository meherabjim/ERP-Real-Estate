/** The website that everyone except admins sees after logging in: a menu across the top and a footer. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Bell, ChevronDown, Clock, LogOut, Mail, MapPin, Menu, MessageSquare, Phone, UserRound, X } from 'lucide-react';
import { useCompany } from '../lib/company';
import { useApp, useData } from '../context/App';
import type { LegalDoc, RoleDefault } from '../lib/models';
import { Brand, LocalNotice, PrefButtons, useCanSeeMessages, useLogOut, useUnread } from './shell';
import { Dialog } from './ui';

export default function SiteLayout({ children }: { children: ReactNode }) {
  const { me, tr, label, typed } = useApp();
  const messages = useCanSeeMessages();
  const user = me!;
  const staff = user.role === 'staff';
  const company = useCompany();
  const unread = useUnread();
  const [menu, setMenu] = useState(false);
  const [account, setAccount] = useState(false);
  const accountBox = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  const { logOut, busy } = useLogOut();
  const roles = useData('roles', (b) => b.select<RoleDefault>('role_defaults'));

  useEffect(() => { setMenu(false); setAccount(false); window.scrollTo(0, 0); }, [pathname]);
  useEffect(() => {
    if (!menu && !account) return undefined;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setMenu(false); setAccount(false); } };
    const click = (e: PointerEvent) => { if (!accountBox.current?.contains(e.target as Node)) setAccount(false); };
    window.addEventListener('keydown', key);
    window.addEventListener('pointerdown', click);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('pointerdown', click); };
  }, [menu, account]);

  const links = ([
    ['/', tr('হোম', 'Home'), true],
    ['/projects', tr('প্রকল্প', 'Projects'), true],
    ['/flats', tr('ফ্ল্যাট', 'Flats'), true],
    ['/applications', staff ? tr('জমির আবেদন', 'Land applications') : tr('জমি বিক্রি', 'Sell land'), user.modules.includes('land')],
    ['/people', tr('জমির মালিক', 'Landowners'), staff && user.modules.includes('land')],
    ['/construction', tr('নির্মাণ', 'Construction'), staff && user.modules.includes('construction')],
    ['/estimates', tr('এস্টিমেট', 'Estimates'), user.modules.includes('construction')],
    ['/soil', tr('মাটির রিপোর্ট', 'Soil reports'), user.modules.includes('construction')],
  ] as [string, string, boolean][]).filter((l) => l[2]);
  const mine: [string, string][] = [
    // Staff cannot buy, so they have nothing of their own to list.
    ...(staff ? [] : [['/property', tr('আমার ফ্ল্যাট ও ভাড়া', 'My flat and rent')]] as [string, string][]),
    ['/payments', staff ? tr('পেমেন্টের কাজ', 'Payment work') : tr('আমার পেমেন্ট', 'My payments')],
    ['/notifications', tr('নোটিফিকেশন', 'Notifications')],
    ['/profile', tr('আমার প্রোফাইল', 'My profile')],
  ];

  return (
    <div className="flex min-h-dvh flex-col" data-app="site">
      <div className="on-night no-print bg-night text-sm text-white">
        <div className="mx-auto flex min-h-11 max-w-7xl flex-wrap items-center gap-x-5 gap-y-1 px-4 py-1 sm:px-6">
          {company.phone && <a href={`tel:${company.phone.replace(/[ -]/g, '')}`} className="inline-flex items-center gap-1.5 hover:text-gold"><Phone size={15} aria-hidden />{company.phone}</a>}
          {company.email && <a href={`mailto:${company.email}`} className="hidden items-center gap-1.5 hover:text-gold sm:inline-flex"><Mail size={15} aria-hidden />{company.email}</a>}
          <LocalNotice />
          <span className="ml-auto flex items-center gap-1"><PrefButtons /></span>
        </div>
      </div>

      <header className="no-print sticky top-0 z-30 border-b border-line bg-surface shadow-xs">
        <div className="mx-auto flex min-h-17 max-w-7xl items-center gap-3 px-4 sm:px-6">
          <Link to="/" className="mr-auto min-w-0 text-ink xl:mr-6"><Brand /></Link>
          <nav aria-label={tr('প্রধান মেনু', 'Main menu')} className="hidden flex-1 items-center gap-1 lg:flex">
            {links.map(([to, name]) => (
              <NavLink
                key={to} to={to} end={to === '/'}
                className={({ isActive }) => `relative flex min-h-17 items-center px-2.5 text-sm font-semibold whitespace-nowrap after:absolute after:inset-x-2.5 after:bottom-0 after:h-1 after:rounded-t ${
                  isActive ? 'text-accent after:bg-gold' : 'text-ink hover:text-accent'}`}
              >
                {name}
              </NavLink>
            ))}
          </nav>
          <Link to="/notifications" className="btn-icon relative" aria-label={tr(`নোটিফিকেশন: ${unread}টি নতুন`, `Notifications: ${unread} new`)}>
            <Bell size={20} aria-hidden />
            {unread > 0 && <span className="absolute top-0.5 right-0.5 min-w-4.5 rounded-full bg-bad px-1 text-center text-[11px] leading-4.5 font-semibold text-surface">{unread > 49 ? '50+' : unread}</span>}
          </Link>
          <div ref={accountBox} className="relative hidden sm:block">
            <button
              type="button" aria-expanded={account} aria-controls="account-menu" onClick={() => setAccount((v) => !v)}
              className="flex min-h-11 items-center gap-2 rounded-full border border-line py-1 pr-3 pl-1.5 text-sm font-semibold hover:border-accent"
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-strong"><UserRound size={17} aria-hidden /></span>
              <span className="max-w-36 truncate">{typed(user.full_name) || tr('আমার অ্যাকাউন্ট', 'My account')}</span>
              <ChevronDown size={16} aria-hidden />
            </button>
            {account && (
              <div id="account-menu" className="absolute right-0 mt-2 w-64 rounded-2xl border border-line bg-surface p-2 shadow-lg">
                <p className="px-3 py-2 text-xs text-muted">{label(roles.data?.find((r) => r.role === user.role))}</p>
                {mine.map(([to, name]) => <Link key={to} to={to} className="flex min-h-10 items-center rounded-lg px-3 text-sm font-medium hover:bg-sunken hover:text-accent">{name}</Link>)}
                {messages && <Link to="/messages" className="flex min-h-10 items-center rounded-lg px-3 text-sm font-medium hover:bg-sunken">{tr('না পাঠানো SMS', 'Unsent SMS')}</Link>}
                <button type="button" disabled={busy} onClick={logOut} className="mt-1 flex min-h-10 w-full items-center gap-2 rounded-lg border-t border-line px-3 text-sm font-medium text-bad hover:bg-bad-soft">
                  <LogOut size={16} aria-hidden />{tr('লগআউট', 'Log out')}
                </button>
              </div>
            )}
          </div>
          <button type="button" disabled={busy} onClick={logOut} className="btn hidden shrink-0 whitespace-nowrap text-bad! xl:inline-flex">
            <LogOut size={16} aria-hidden />{tr('লগআউট', 'Log out')}
          </button>
          <button type="button" className="btn-icon lg:hidden" aria-label={tr('মেনু খুলুন', 'Open menu')} aria-expanded={menu} aria-controls="site-menu" onClick={() => setMenu((v) => !v)}>
            {menu ? <X size={22} aria-hidden /> : <Menu size={22} aria-hidden />}
          </button>
        </div>
        {menu && (
          <nav id="site-menu" aria-label={tr('মোবাইল মেনু', 'Mobile menu')} className="max-h-[75dvh] overflow-y-auto border-t border-line bg-surface px-4 py-3 lg:hidden">
            {[...links.map(([to, name]) => [to, name]), ...mine].map(([to, name]) => (
              <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `flex min-h-11 items-center rounded-lg px-3 font-medium ${isActive ? 'bg-accent-soft text-accent-strong' : 'hover:bg-sunken'}`}>{name}</NavLink>
            ))}
            {messages && <Link to="/messages" className="flex min-h-11 items-center gap-2 rounded-lg px-3 font-medium hover:bg-sunken"><MessageSquare size={17} aria-hidden />{tr('না পাঠানো SMS', 'Unsent SMS')}</Link>}
            <button type="button" disabled={busy} onClick={logOut} className="mt-2 flex min-h-11 w-full items-center gap-2 rounded-lg px-3 font-medium text-bad hover:bg-bad-soft"><LogOut size={17} aria-hidden />{tr('লগআউট', 'Log out')}</button>
          </nav>
        )}
      </header>

      <main className={`mx-auto w-full flex-1 print:max-w-none print:p-0 ${pathname === '/' ? '' : 'max-w-7xl px-4 py-6 sm:px-6 sm:py-8'}`}>{children}</main>
      <Footer links={links.map(([to, name]) => [to, name])} mine={mine} />
    </div>
  );
}

function Footer({ links, mine }: { links: [string, string][] | string[][]; mine: [string, string][] }) {
  const { tr, lang } = useApp();
  const company = useCompany();
  const [reading, setReading] = useState<LegalDoc | null>(null);
  const legal = useData('footer-legal', async (b) => {
    const all = await b.select<LegalDoc>('legal_documents', { eq: { published: true }, order: 'version', desc: true });
    return (['terms', 'privacy', 'consent'] as const).map((k) => all.find((d) => d.kind === k)).filter((d): d is LegalDoc => Boolean(d));
  });
  const heading = 'mb-3 font-semibold text-gold';
  const item = 'inline-flex min-h-9 items-center text-start text-sm text-white/85 hover:text-white hover:underline';
  const contact = company.phone || company.email || company.address || company.hours;
  return (
    <footer className="on-night no-print mt-12 bg-night text-white">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-12 sm:grid-cols-2 sm:px-6 lg:grid-cols-[1.4fr_1fr_1fr_1.3fr]">
        <div>
          <Brand light />
          <p className="mt-4 max-w-sm text-sm text-white/85">{company.about || tr('জমি ও শেয়ার কেনা, জমির আবেদন, পেমেন্ট আর নিজের রেকর্ড, সব এক জায়গায়।', 'Buy land and shares, apply with your land, pay and see your records, all in one place.')}</p>
          {company.facebook_url && <a href={company.facebook_url} target="_blank" rel="noreferrer noopener" className={`${item} mt-3`}>{tr('আমাদের ফেসবুক পেজ', 'Our Facebook page')}</a>}
        </div>
        <nav aria-label={tr('পাতার লিংক', 'Page links')}>
          <h2 className={heading}>{tr('পাতা', 'Pages')}</h2>
          <ul>{links.map(([to, name]) => <li key={to}><Link to={to} className={item}>{name}</Link></li>)}</ul>
        </nav>
        <nav aria-label={tr('অ্যাকাউন্টের লিংক', 'Account links')}>
          <h2 className={heading}>{tr('আমার অ্যাকাউন্ট', 'My account')}</h2>
          <ul>{mine.map(([to, name]) => <li key={to}><Link to={to} className={item}>{name}</Link></li>)}</ul>
        </nav>
        <div>
          {contact && (
            <>
              <h2 className={heading}>{tr('যোগাযোগ', 'Contact')}</h2>
              <ul className="mb-5 space-y-2 text-sm text-white/85">
                {company.address && <li className="flex gap-2"><MapPin size={17} className="mt-0.5 shrink-0 text-gold" aria-hidden />{company.address}</li>}
                {company.phone && <li className="flex gap-2"><Phone size={17} className="mt-0.5 shrink-0 text-gold" aria-hidden /><a href={`tel:${company.phone.replace(/[ -]/g, '')}`} className="hover:underline">{company.phone}</a></li>}
                {company.email && <li className="flex gap-2"><Mail size={17} className="mt-0.5 shrink-0 text-gold" aria-hidden /><a href={`mailto:${company.email}`} className="hover:underline">{company.email}</a></li>}
                {company.hours && <li className="flex gap-2"><Clock size={17} className="mt-0.5 shrink-0 text-gold" aria-hidden />{company.hours}</li>}
              </ul>
            </>
          )}
          <h2 className={heading}>{tr('আইনি তথ্য', 'Legal')}</h2>
          <ul>{legal.data?.map((d) => <li key={d.id}><button type="button" className={item} onClick={() => setReading(d)}>{lang === 'bn' ? d.title_bn : d.title_en}</button></li>)}</ul>
        </div>
      </div>
      <div className="border-t border-white/15">
        <div className="mx-auto max-w-7xl space-y-2 px-4 py-5 text-xs text-white/75 sm:px-6">
          <p>{tr(
            'লাভের কোনো নিশ্চয়তা নেই। অ্যাপের মালিকানার রেকর্ড নিবন্ধিত দলিলের বিকল্প নয়। সব এস্টিমেট আনুমানিক; লাইসেন্সপ্রাপ্ত কাঠামো প্রকৌশলী দিয়ে যাচাই করতে হবে, আর নির্মাণের আগে রাজউকের অনুমোদন লাগবে। কেনার আগে নিজের আইনজীবীর পরামর্শ নিন।',
            'No profit is guaranteed. The ownership record in this app does not replace a registered deed. Estimates are approximate and must be verified by a licensed structural engineer, and RAJUK approval is required before construction. Ask your own lawyer before buying.',
          )}</p>
          <p>© {new Date().getFullYear()} {company.name}</p>
        </div>
      </div>
      {reading && (
        <Dialog title={lang === 'bn' ? reading.title_bn : reading.title_en} onClose={() => setReading(null)}>
          <p className="text-sm whitespace-pre-line text-ink">{lang === 'bn' ? reading.body_bn : reading.body_en}</p>
        </Dialog>
      )}
    </footer>
  );
}
