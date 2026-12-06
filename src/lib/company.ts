import { useApp, useData } from '../context/App';

export interface CompanyProfile {
  name_bn: string; name_en: string; about_bn: string; about_en: string; address_bn: string; address_en: string;
  hours_bn: string; hours_en: string; phone: string; email: string; facebook_url: string;
}

/**
 * The company details in the current language. Anything the admin has not entered in this
 * language is left empty, so the site never mixes languages or shows made-up details.
 */
export function useCompany() {
  const { lang, tr } = useApp();
  const result = useData('company', async (b) => (await b.select<CompanyProfile>('company_profile'))[0]);
  const c = result.data;
  const pick = (name: 'name' | 'about' | 'address' | 'hours') => c?.[`${name}_${lang}`] ?? '';
  return {
    name: pick('name') || tr('রিয়েল এস্টেট', 'Real Estate'),
    about: pick('about'), address: pick('address'), hours: pick('hours'),
    phone: c?.phone ?? '', email: c?.email ?? '', facebook_url: c?.facebook_url ?? '',
    /** False until the admin has entered the name in both languages and a phone number or email. */
    ready: !c || Boolean(c.name_bn && c.name_en && (c.phone || c.email)),
  };
}
