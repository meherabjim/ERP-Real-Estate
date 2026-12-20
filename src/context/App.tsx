import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { BackendError, type Backend } from '../backend/types';
import { ERRORS, ERRORS_WITH_ITEM } from '../lib/errors';
import { clearMemory } from '../lib/memory';
import type { Labelled, Me, Profile, Project } from '../lib/models';

export type Lang = 'bn' | 'en';
type Theme = 'light' | 'dark';
export type Pair = readonly [string, string, ...unknown[]];

interface AppState {
  backend: Backend;
  /** undefined while loading, null when logged out. */
  me: Me | null | undefined;
  meError: string | null;
  lang: Lang;
  theme: Theme;
  setLang: (lang: Lang) => void;
  setTheme: (theme: Theme) => void;
  /** Picks the Bangla or English text. */
  tr: (bn: string, en: string) => string;
  pair: (p: Pair | undefined) => string;
  /**
   * Shows the name of a person or project in the current language. It knows only the names
   * this user is allowed to see. A name without an English version stays as it was entered.
   */
  typed: (text: string | null | undefined) => string;
  label: (row: Labelled | undefined | null) => string;
  /** Turns any error into a message. `names` gives the labels of fields and documents. */
  explain: (e: unknown, names?: Record<string, string>) => string;
  /** Runs an action, shows the result and reloads the data. Resolves to true if it worked. */
  run: (work: () => Promise<unknown>, success?: string, names?: Record<string, string>) => Promise<boolean>;
  notify: (text: string, kind?: 'good' | 'bad') => void;
  toast: { text: string; kind: 'good' | 'bad'; id: number } | null;
  /** This number goes up after each change, so open pages load fresh data. */
  version: number;
  refresh: () => void;
}

const Context = createContext<AppState | null>(null);
export function useApp() {
  const value = useContext(Context);
  if (!value) throw new Error('AppProvider is missing');
  return value;
}

function readPref<T extends string>(key: string, allowed: readonly T[]): T {
  try {
    const saved = localStorage.getItem(`erp:${key}`) as T;
    return allowed.includes(saved) ? saved : allowed[0];
  } catch {
    return allowed[0];
  }
}
function savePref(key: string, value: string) {
  try { localStorage.setItem(`erp:${key}`, value); } catch { /* it still applies until the page is closed */ }
}

export function AppProvider({ backend, children }: { backend: Backend; children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => readPref('lang', ['bn', 'en'] as const));
  const [theme, setThemeState] = useState<Theme>(() => readPref('theme', ['light', 'dark'] as const));
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [meError, setMeError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [toast, setToast] = useState<AppState['toast']>(null);
  const latest = useRef(0);
  /** The user's own saved name and English name, loaded with the account. */
  const ownEnglish = useRef<[string, string] | null>(null);
  const [english, setEnglish] = useState<Map<string, string>>(new Map());

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dataset.theme = theme;
    document.title = lang === 'bn' ? 'রিয়েল এস্টেট ERP' : 'Real Estate ERP';
  }, [lang, theme]);

  // Shared answers are dropped first, so a refresh always reads the newest data.
  const refresh = useCallback(() => { sharedReads.delete(backend); setVersion((v) => v + 1); }, [backend]);
  useEffect(() => backend.onAuthChange(refresh), [backend, refresh]);
  // Other people change the same data, so coming back to this tab loads it again (at most every 20 seconds).
  useEffect(() => {
    let last = Date.now();
    const onShow = () => {
      if (document.hidden || Date.now() - last < 20000) return;
      last = Date.now();
      refresh();
    };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [refresh]);

  // Reload the profile after every change, so new permissions apply straight away.
  useEffect(() => {
    latest.current += 1;
    const id = latest.current;
    (async () => {
      try {
        const userId = await backend.userId();
        // The English name comes in the same moment, so a refresh never shows the Bangla name first.
        const [profile, own] = userId
          ? await Promise.all([backend.rpc<Me | null>('my_profile'), backend.select<Profile>('profiles', { eq: { id: userId } }).catch(() => [])])
          : [null, []];
        if (profile) ownEnglish.current = own[0]?.full_name_en ? [own[0].full_name, own[0].full_name_en] : null;
        if (id !== latest.current) return;
        if (userId && !profile) await backend.signOut(); // this account was deactivated
        setMe(profile);
        setMeError(null);
      } catch (e) {
        if (id !== latest.current) return;
        const code = e instanceof BackendError ? e.code : 'unknown';
        if (code === 'not_signed_in') {
          await backend.signOut().catch(() => {}); // the login has already ended
          setMe(null);
        } else {
          setMeError(code);
        }
      }
    })();
  }, [backend, version]);

  // English names of the people and projects this user can see, by their saved name.
  // They load again on every page, because other people may have added new ones.
  const { pathname } = useLocation();
  const userId = me?.id;
  // When someone logs out or another person logs in, nothing private stays in memory.
  useEffect(() => clearMemory, [userId]);
  useEffect(() => {
    if (!userId) { setEnglish(new Map()); return undefined; }
    let active = true;
    Promise.all([backend.select<Profile>('profiles'), backend.select<Project>('projects')]).then(([people, projects]) => {
      if (!active) return;
      const names = new Map<string, string>();
      for (const [name, en] of [...people.map((p) => [p.full_name, p.full_name_en]), ...projects.map((p) => [p.name, p.name_en])]) {
        if (!name || !en) continue;
        // Two people can share a name but have different English names. Neither is used, so nobody is shown as someone else.
        names.set(name, names.has(name) && names.get(name) !== en ? name : en);
      }
      setEnglish(names);
    }, () => { /* the saved names are shown instead */ });
    return () => { active = false; };
  }, [backend, userId, version, pathname]);

  const tr = useCallback((bn: string, en: string) => (lang === 'bn' ? bn : en), [lang]);
  const pair = useCallback((p: Pair | undefined) => (p ? p[lang === 'bn' ? 0 : 1] : ''), [lang]);
  const typed = useCallback((text: string | null | undefined) => {
    if (!text) return '';
    if (lang !== 'en') return text;
    const own = ownEnglish.current;
    return english.get(text) ?? (own && own[0] === text ? own[1] : text);
  }, [lang, english, me]);
  const label = useCallback((row: Labelled | undefined | null) => (row ? (lang === 'bn' ? row.label_bn : row.label_en) : ''), [lang]);
  const notify = useCallback((text: string, kind: 'good' | 'bad' = 'good') => setToast({ text, kind, id: Date.now() + Math.random() }), []);

  const explain = useCallback((e: unknown, names: Record<string, string> = {}) => {
    if (!(e instanceof BackendError)) console.error(e);
    const code = e instanceof BackendError && Object.hasOwn(ERRORS, e.code) ? e.code : 'unknown';
    const message = ERRORS[code][lang === 'bn' ? 0 : 1];
    if (!ERRORS_WITH_ITEM.includes(code)) return message;
    const detail = (e as BackendError).detail;
    if (!detail) return message;
    if (Object.hasOwn(names, detail)) return `${message}: ${names[detail]}`;
    // With names given, a value without a name is never shown as a code: it is logged for the developers instead.
    if (Object.keys(names).length) {
      console.warn(`Refused value without a name: ${detail}`);
      return message;
    }
    return `${message}: ${detail}`;
  }, [lang]);

  const run = useCallback(async (work: () => Promise<unknown>, success?: string, names?: Record<string, string>) => {
    try {
      await work();
      if (success) notify(success);
      refresh();
      return true;
    } catch (e) {
      notify(explain(e, names), 'bad');
      if (e instanceof BackendError && ['not_signed_in', 'access_denied', 'action_not_allowed'].includes(e.code)) refresh();
      return false;
    }
  }, [notify, explain, refresh]);

  const value = useMemo<AppState>(() => ({
    backend, me, meError, lang, theme, version, toast, tr, pair, typed, label, explain, run, notify, refresh,
    setLang: (v) => { savePref('lang', v); setLangState(v); },
    setTheme: (v) => { savePref('theme', v); setThemeState(v); },
  }), [backend, me, meError, lang, theme, version, toast, tr, pair, typed, label, explain, run, notify, refresh]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

/**
 * Loads data, and loads it again after every change. The old data stays on screen while
 * it reloads, unless `key` changes. Pass null as the key to skip loading.
 */
/**
 * Several parts of one page often ask for the same list at the same moment. They share one request,
 * and its answer is reused for 3 seconds. Only for reading: never wrap a call that changes anything.
 */
const sharedReads = new WeakMap<Backend, Map<string, { at: number; promise: Promise<unknown> }>>();
export function sharedRead<T>(backend: Backend, key: string, load: () => Promise<T>): Promise<T> {
  let cache = sharedReads.get(backend);
  if (!cache) sharedReads.set(backend, (cache = new Map()));
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 3000) return hit.promise as Promise<T>;
  const promise = load();
  cache.set(key, { at: Date.now(), promise });
  promise.catch(() => cache!.delete(key)); // a failed request is tried again next time
  return promise;
}

export function useData<T>(key: string | null, load: (backend: Backend) => Promise<T>) {
  const { backend, version, me } = useApp();
  const [state, setState] = useState<{ key: string | null; data?: T; error?: unknown }>({ key: null });
  const loader = useRef(load);
  loader.current = load;
  const fullKey = key === null ? null : `${me?.id ?? ''}|${key}`;

  useEffect(() => {
    if (fullKey === null) return undefined;
    let active = true;
    loader.current(backend).then(
      (data) => { if (active) setState({ key: fullKey, data }); },
      (error) => { if (active) setState({ key: fullKey, error }); },
    );
    return () => { active = false; };
  }, [backend, fullKey, version]);

  return state.key === fullKey ? { data: state.data, error: state.error } : {};
}
