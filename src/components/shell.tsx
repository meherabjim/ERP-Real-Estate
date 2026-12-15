/** Parts shared by the customer website, the staff screens and the login page. */
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, Moon, Sun } from 'lucide-react';
import { useApp, useData } from '../context/App';
import { useCompany } from '../lib/company';
import { forgetStoredDrafts } from '../lib/memory';
import type { Note } from '../lib/models';
import { useSiteImage } from '../lib/site';
import { IconButton } from './ui';
import { forgetRemembered } from '../lib/remember';

export function Brand({ light = false }: { light?: boolean }) {
  const company = useCompany();
  const logo = useSiteImage('logo');
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      {logo.src
        ? <img src={logo.src} alt="" className="size-10 shrink-0 rounded-xl bg-white object-contain" />
        : <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${light ? 'bg-gold text-on-gold' : 'bg-night text-gold'}`}>{logo.src === '' && <Building2 size={22} aria-hidden />}</span>}
      <span className="min-w-0 leading-tight font-bold">{company.name}</span>
    </span>
  );
}

/** Every log out button uses this. It ignores a second press, and shows an error if logging out fails. */
export function useLogOut() {
  const { backend, notify, explain } = useApp();
  const navigate = useNavigate();
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const logOut = async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await backend.signOut();
      forgetStoredDrafts(); // unsaved estimates kept in this browser
      forgetRemembered(); // what the dashboard showed last time
      navigate('/', { replace: true }); // the next person should not start on this person's page
    } catch (e) {
      notify(explain(e), 'bad');
    }
    running.current = false;
    setBusy(false);
  };
  return { logOut, busy };
}

export function PrefButtons() {
  const { lang, theme, setLang, setTheme, tr } = useApp();
  return (
    <>
      <button type="button" className="btn shrink-0 whitespace-nowrap" lang={lang === 'bn' ? 'en' : 'bn'} onClick={() => setLang(lang === 'bn' ? 'en' : 'bn')}>
        {lang === 'bn' ? 'English' : 'বাংলা'}
      </button>
      <IconButton
        icon={theme === 'dark' ? Sun : Moon} label={theme === 'dark' ? tr('লাইট মোড', 'Light mode') : tr('ডার্ক মোড', 'Dark mode')}
        onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
      />
    </>
  );
}

/** Whether this website holds made-up data: only the developers' test version in the browser. */
/** Shown in a tab that still has the old version of the site. It reloads only when the button is pressed. */
export function NewVersion() {
  const { tr } = useApp();
  const [found, setFound] = useState(false);
  useEffect(() => {
    const script = document.querySelector<HTMLScriptElement>('script[type=module][src*="/assets/"]');
    const name = script?.src.split('/').pop();
    if (!name) return undefined; // the development server updates pages itself
    let stopped = false;
    const check = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const res = await fetch(location.pathname, { cache: 'no-store' });
        const page = res.ok ? await res.text() : '';
        if (!stopped && /src="[^"]*\/assets\//.test(page)) setFound(!page.includes(name));
      } catch { /* the site cannot be reached now, so check again later */ }
    };
    void check();
    const timer = window.setInterval(check, 5 * 60000);
    document.addEventListener('visibilitychange', check);
    return () => { stopped = true; window.clearInterval(timer); document.removeEventListener('visibilitychange', check); };
  }, []);
  if (!found) return null;
  return (
    <div className="no-print flex flex-wrap items-center justify-center gap-x-4 gap-y-2 bg-gold px-4 py-2 text-sm font-semibold text-on-gold" role="status">
      {tr('সাইট আপডেট হয়েছে। সেভ না করা কাজ থাকলে আগে সেভ করুন।', 'The site has been updated. Save any unsaved work first.')}
      <button type="button" className="min-h-9 rounded-lg bg-night px-4 text-white hover:bg-night/90" onClick={() => location.reload()}>{tr('নতুন সংস্করণ খুলুন', 'Open the new version')}</button>
    </div>
  );
}

export function useMadeUp() {
  const { backend } = useApp();
  // Only the developers' test version in the browser holds made-up data.
  return backend.mode === 'demo';
}

/** Never appears on the real website. It stops made-up people, prices and photos from being mistaken for real ones. */
export function LocalNotice() {
  const { tr } = useApp();
  if (!useMadeUp()) return null;
  return (
    <span className="rounded-md bg-warn-soft px-2 py-1 text-xs font-semibold text-warn">{tr('প্রদর্শনী: তথ্য কাল্পনিক', 'Showcase: made-up data')}<span className="hidden md:inline">{tr(', ছবি প্রতীকী', ', illustrative photos')}</span></span>
  );
}

/** Printed pages can be passed around without the website, so they say it too. */
export function PrintNotice() {
  const { tr } = useApp();
  if (!useMadeUp()) return null;
  return <p className="print-only mb-4 border border-ink p-2 text-center font-semibold">{tr('প্রদর্শনীর রিপোর্ট: এখানকার সব তথ্য কাল্পনিক', 'Showcase report: all the information here is made up')}</p>;
}

/** Unsent messages can hold codes, so only admins see them. The server checks this too. */
export function useCanSeeMessages() {
  const { backend, me } = useApp();
  return Boolean(backend.inbox) && (backend.mode === 'demo' || me?.role === 'super_admin');
}

/** The number of new notifications, checked every minute while the page is visible. */
export function useUnread() {
  const { version } = useApp();
  const [tick, setTick] = useState(0);
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) setTick((n) => n + 1); }, 60000);
    return () => clearInterval(timer);
  }, []);
  const notes = useData(`unread-${tick}`, (b) => b.select<Note>('notifications', { order: 'created_at', desc: true, limit: 50 }));
  useEffect(() => {
    if (notes.data) setUnread(notes.data.filter((n) => !n.read_at).length);
  }, [notes.data, version]);
  return unread;
}
