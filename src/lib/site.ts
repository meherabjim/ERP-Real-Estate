/** The website's words and pictures, which admins can change under Configuration. */
import { useEffect, useState } from 'react';
import {
  Building2, Calculator, ClipboardCheck, FileCheck2, FileText, HandCoins, HardHat, Home, LandPlot, Layers, MapPin, Phone,
  PieChart, Scale, Search, ShieldCheck, Star, Store, UserCheck, Wallet, type LucideIcon,
} from 'lucide-react';
import type { Backend } from '../backend/types';
import { useApp, useData } from '../context/App';
import type { Me } from './models';
import type { Name } from './names';

export type SiteSection = 'page_text' | 'login_point' | 'service' | 'step' | 'rule' | 'faq';
export interface SiteItem {
  key: string; section: SiteSection; title_bn: string; title_en: string; body_bn: string; body_en: string;
  icon: string; link: string; sort: number; active: boolean; updated_at: string;
}

/** The icons an admin can choose. Any other saved name shows a star. */
export const ICONS: Record<string, [LucideIcon, Name]> = {
  land: [LandPlot, ['জমি', 'Land']], share: [PieChart, ['শেয়ার', 'Shares']], building: [Building2, ['ভবন', 'Building']],
  home: [Home, ['বাড়ি', 'House']], document: [FileText, ['কাগজ', 'Document']], check: [ClipboardCheck, ['চেকলিস্ট', 'Checklist']],
  record: [FileCheck2, ['রেকর্ড', 'Record']], estimate: [Calculator, ['হিসাব', 'Calculator']], soil: [Layers, ['মাটি', 'Soil']],
  payment: [Wallet, ['টাকা', 'Money']], receipt: [HandCoins, ['লেনদেন', 'Payment']], person: [UserCheck, ['মানুষ', 'Person']],
  search: [Search, ['খোঁজা', 'Search']], shop: [Store, ['বিক্রি', 'Sales']], law: [Scale, ['আইন', 'Law']],
  shield: [ShieldCheck, ['নিরাপত্তা', 'Safety']], worker: [HardHat, ['নির্মাণ', 'Construction']], place: [MapPin, ['লোকেশন', 'Location']],
  phone: [Phone, ['ফোন', 'Phone']], star: [Star, ['তারা', 'Star']],
};
export const iconOf = (name: string): LucideIcon => (Object.hasOwn(ICONS, name) ? ICONS[name][0] : Star);

/** The pages a service can open, and the part of the app a person needs to open it. */
export const LINKS: Record<string, { name: Name; module?: string }> = {
  '/market?show=land': { name: ['জমি বিক্রির পাতা', 'Land for sale'] },
  '/market?show=share': { name: ['শেয়ার বিক্রির পাতা', 'Shares for sale'] },
  '/market': { name: ['জমি ও শেয়ার', 'Land and shares'] },
  '/projects': { name: ['প্রকল্প', 'Projects'] },
  '/applications': { name: ['জমির আবেদন', 'Land applications'], module: 'land' },
  '/estimates/new': { name: ['নতুন এস্টিমেট', 'New estimate'], module: 'construction' },
  '/estimates': { name: ['সব এস্টিমেট', 'All estimates'], module: 'construction' },
  '/soil': { name: ['মাটির রিপোর্ট', 'Soil reports'], module: 'construction' },
  '/payments': { name: ['পেমেন্ট', 'Payments'] },
  '/portfolio': { name: ['আমার জমি ও শেয়ার', 'My land and shares'] },
  '/profile': { name: ['আমার প্রোফাইল', 'My profile'] },
};
export const canOpen = (link: string, user: Me) => {
  const needed = Object.hasOwn(LINKS, link) ? LINKS[link].module : undefined;
  return !needed || user.modules.includes(needed as Me['modules'][number]);
};

/** The words in the current language. They are empty until they have loaded. */
export function useSite() {
  const { lang } = useApp();
  const result = useData('site-content', (b) => b.select<SiteItem>('site_content', { eq: { active: true }, order: 'sort' }));
  const show = (x: SiteItem) => ({ ...x, title: lang === 'bn' ? x.title_bn : x.title_en, body: lang === 'bn' ? x.body_bn : x.body_en });
  return {
    text(key: string) {
      const found = result.data?.find((x) => x.section === 'page_text' && x.key === key);
      return found ? show(found) : { title: '', body: '' };
    },
    list: (section: SiteSection) => (result.data ?? []).filter((x) => x.section === section).map(show),
  };
}

export type SiteImageKey = 'logo' | 'login_photo' | 'home_photo' | 'office_photo';
export interface SiteImage { key: SiteImageKey; version: string; updated_at: string }

/** Pictures already loaded, by version, so each one is downloaded only once. They are public. */
const loaded = new Map<string, Promise<string>>();
async function load(backend: Backend, { key, version }: SiteImage): Promise<string> {
  const [row] = await backend.select<{ image: string }>('site_image_data', { eq: { key } });
  if (!row) loaded.delete(version);
  return row?.image ?? '';
}

/** The admin's picture, or the built-in one. `src` is undefined while it checks which one to show. */
export function useSiteImage(key: SiteImageKey, builtIn = '') {
  const { backend } = useApp();
  const images = useData('site-images', (b) => b.select<SiteImage>('site_images'));
  const row = images.data?.find((x) => x.key === key);
  const version = row?.version;
  const [custom, setCustom] = useState<{ version: string; src: string } | null>(null);
  useEffect(() => {
    if (!row || !version) return undefined;
    let active = true;
    if (!loaded.has(version)) loaded.set(version, load(backend, row));
    loaded.get(version)!.then(
      (src) => { if (active) setCustom({ version, src }); },
      () => { loaded.delete(version); if (active) setCustom({ version, src: '' }); },
    );
    return () => { active = false; };
    // The version says whether the picture changed. The row object is new after every reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backend, version]);
  const own = custom && custom.version === version ? custom.src : undefined;
  const checking = (!images.data && !images.error) || (version !== undefined && own === undefined);
  return { src: checking ? undefined : own || builtIn, custom: Boolean(own) };
}
