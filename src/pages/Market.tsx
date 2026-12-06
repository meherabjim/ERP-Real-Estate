import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import { BackendError } from '../backend/types';
import { MarketNotice, OfferCard } from '../components/market';
import { useApp, useData } from '../context/App';
import { parseNumber } from '../lib/format';
import type { Offer, Project } from '../lib/models';
import { findValue } from '../lib/names';
import { AddButton, Empty, FormDialog, PageHeader, Ready, Tabs, type Field, type Values } from '../components/ui';

/** Land and shares for sale now, or coming soon. Everyone who is logged in can see it. */
export default function Market() {
  const { backend, me, tr, pair } = useApp();
  const navigate = useNavigate();
  const admin = me!.role === 'super_admin';
  // The filters are part of the page address, so a search can be shared or reopened.
  const [params, setParams] = useSearchParams();
  const set = (key: string, value: string) => setParams((old) => {
    const next = new URLSearchParams(old);
    if (value) next.set(key, value);
    else next.delete(key);
    return next;
  }, { replace: true });
  const tab = ['open', 'upcoming', 'land', 'share', 'invest'].includes(params.get('show') ?? '') ? params.get('show')! : 'all';
  const search = params.get('q') ?? '';
  const priceText = params.get('max') ?? '';
  const sort = params.get('sort') ?? '';
  const project = params.get('project') ?? '';
  const [adding, setAdding] = useState(false);
  const fields = useOfferFields();
  const result = useData('market', async (b) => {
    const [offers, projects] = await Promise.all([b.rpc<Offer[]>('list_offers'), b.select<Project>('projects', { order: 'code' })]);
    return { offers, projects };
  });
  return (
    <div className="space-y-5">
      <PageHeader title={tr('জমি ও শেয়ার', 'Land and shares')} subtitle={tr('এখন কী বিক্রি হচ্ছে, সামনে কী আসছে, আর কোথায়', 'What is for sale, what is coming and where')}>
        {admin && <AddButton onClick={() => setAdding(true)}>{tr('নতুন অফার', 'New offer')}</AddButton>}
      </PageHeader>
      <MarketNotice />
      {project && <button type="button" className="btn" onClick={() => set('project', '')}>{tr('সব প্রকল্পের অফার দেখুন', 'Show every project')}</button>}
      <div>
        <Tabs
          value={tab} onChange={(v) => set('show', v === 'all' ? '' : v)}
          tabs={[['all', tr('সব', 'All')], ['open', tr('এখন বিক্রি হচ্ছে', 'For sale now')], ['upcoming', tr('সামনে আসছে', 'Coming soon')],
            ['land', pair(findValue('offers', 'kind', 'land'))], ['share', pair(findValue('offers', 'kind', 'share'))], ['invest', pair(findValue('offers', 'kind', 'invest'))]]}
        />
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_14rem_14rem]">
        <label className="relative block">
          <Search size={18} className="absolute top-1/2 left-3 -translate-y-1/2 text-muted" aria-hidden />
          <span className="sr-only">{tr('এলাকা বা নাম দিয়ে খুঁজুন', 'Search by area or name')}</span>
          <input className="input pl-10!" value={search} placeholder={tr('এলাকা বা নাম দিয়ে খুঁজুন', 'Search by area or name')} onChange={(e) => set('q', e.target.value)} />
        </label>
        <label>
          <span className="sr-only">{tr('সর্বোচ্চ দাম', 'Highest price')}</span>
          <input className="input" inputMode="numeric" value={priceText} placeholder={tr('সর্বোচ্চ দাম (৳)', 'Highest price (৳)')} onChange={(e) => set('max', e.target.value)} />
        </label>
        <label>
          <span className="sr-only">{tr('কীভাবে সাজাবেন', 'Sort by')}</span>
          <select className="input" value={sort} onChange={(e) => set('sort', e.target.value)}>
            <option value="">{tr('যেগুলো এখন খোলা, সেগুলো আগে', 'Open for sale first')}</option>
            <option value="low">{tr('কম দাম আগে', 'Lowest price first')}</option>
            <option value="high">{tr('বেশি দাম আগে', 'Highest price first')}</option>
          </select>
        </label>
        </div>
      </div>
      <Ready result={result}>
        {({ offers, projects }) => {
          const text = search.trim().toLowerCase();
          const limit = parseNumber(priceText); // text that is not a number is ignored
          const shown = offers.filter((o) => (!project || o.project_id === project) && (limit === null || o.unit_price <= limit) && (tab === 'all' || o.status === tab || o.kind === tab)
            && [o.title_bn, o.title_en, o.address_bn, o.address_en, o.ref_no].some((x) => x.toLowerCase().includes(text)));
          if (sort === 'low' || sort === 'high') shown.sort((a, b) => (sort === 'low' ? a.unit_price - b.unit_price : b.unit_price - a.unit_price));
          return (
            <>
              {shown.length === 0 && <Empty>{offers.length ? tr('এমন কোনো অফার পাওয়া যায়নি।', 'No matching offers.') : tr('এখন কোনো জমি বা শেয়ার বিক্রির জন্য নেই।', 'There is no land or shares for sale right now.')}</Empty>}
              <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{shown.map((o) => <li key={o.id}><OfferCard offer={o} /></li>)}</ul>
              {adding && (
                <FormDialog
                  title={tr('নতুন অফার', 'New offer')} fields={fields(projects)} initial={{ kind: 'share', min_units: '1', pay_days: '7' }} onClose={() => setAdding(false)}
                  onSave={async (v) => navigate(`/market/${await backend.rpc<string>('save_offer', { p_id: null, p_revision: null, p_doc: readOffer(v) })}`)}
                />
              )}
            </>
          );
        }}
      </Ready>
    </div>
  );
}

export function useOfferFields() {
  const { tr, pair, typed } = useApp();
  const isShare = (v: Values) => v.kind === 'share' || v.kind === 'invest';
  return (projects: Project[]): Field[] => [
    { name: 'kind', label: tr('কী বিক্রি হবে', 'What is for sale'), type: 'select', required: true, options: ['share', 'land', 'invest'].map((k) => ({ value: k, label: pair(findValue('offers', 'kind', k)) })) },
    { name: 'project_id', label: tr('প্রকল্প (শেয়ার ও বিনিয়োগে আবশ্যক)', 'Project (required for shares and investment)'), type: 'select', options: [{ value: '', label: tr('কোনো প্রকল্প নয়', 'No project') }, ...projects.map((p) => ({ value: p.id, label: `${p.code} · ${typed(p.name)}` }))] },
    { name: 'title_bn', label: tr('বাংলা শিরোনাম', 'Bangla title'), required: true, heading: tr('বিবরণ', 'Description') },
    { name: 'title_en', label: tr('ইংরেজি শিরোনাম', 'English title'), required: true },
    { name: 'description_bn', label: tr('বাংলা বিবরণ', 'Bangla description'), type: 'textarea', required: true, hint: tr('লাভের প্রতিশ্রুতি লিখবেন না', 'Do not promise a profit') },
    { name: 'description_en', label: tr('ইংরেজি বিবরণ', 'English description'), type: 'textarea', required: true },
    { name: 'address_bn', label: tr('বাংলা ঠিকানা', 'Bangla address'), required: true, heading: tr('লোকেশন', 'Location') },
    { name: 'address_en', label: tr('ইংরেজি ঠিকানা', 'English address'), required: true },
    { name: 'latitude', label: tr('অক্ষাংশ', 'Latitude'), type: 'number', required: true, hint: tr('যেমন 23.8103', 'For example 23.8103') },
    { name: 'longitude', label: tr('দ্রাঘিমাংশ', 'Longitude'), type: 'number', required: true, hint: tr('যেমন 90.4125', 'For example 90.4125') },
    { name: 'land_katha', label: tr('জমির পরিমাণ', 'Land area'), type: 'number', suffix: tr('কাঠা', 'katha') },
    { name: 'unit_price', label: tr('প্রতি শেয়ার বা পুরো প্লটের দাম (৳)', 'Price per share, or for the whole plot (৳)'), type: 'number', required: true, heading: tr('দাম ও সময়', 'Price and dates') },
    { name: 'total_units', label: tr('মোট কতটি শেয়ার', 'Total shares'), type: 'number', required: true, show: isShare },
    { name: 'min_units', label: tr('একজন কমপক্ষে কতটি নেবেন', 'Minimum per booking'), type: 'number', required: true, show: isShare },
    { name: 'max_units', label: tr('একজন সর্বোচ্চ কতটি নিতে পারবেন', 'Maximum per person'), type: 'number', required: true, show: isShare },
    { name: 'pay_days', label: tr('অনুমোদনের কত দিনের মধ্যে টাকা দিতে হবে', 'Days to pay after approval'), type: 'number', required: true },
    { name: 'opens_on', label: tr('বিক্রি শুরুর তারিখ', 'Sale starts'), type: 'date' },
    { name: 'closes_on', label: tr('বিক্রির শেষ তারিখ', 'Sale ends'), type: 'date' },
  ];
}

const NUMBERS = ['latitude', 'longitude', 'land_katha', 'unit_price', 'total_units', 'min_units', 'max_units', 'pay_days'];
const OPTIONAL = ['project_id', 'land_katha', 'opens_on', 'closes_on'];
const WHOLE = ['total_units', 'min_units', 'max_units', 'pay_days'];
const KEYS = ['kind', 'project_id', 'title_bn', 'title_en', 'description_bn', 'description_en', 'address_bn', 'address_en', ...NUMBERS, 'opens_on', 'closes_on'];

/** Turns the form into the values save_offer() expects. A plot is always one unit. */
export function readOffer(v: Values): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of KEYS) {
    const plot = v.kind === 'land' && ['total_units', 'min_units', 'max_units'].includes(key);
    const text = plot ? '1' : String(v[key] ?? '').trim();
    if (!text) {
      if (!OPTIONAL.includes(key)) throw new BackendError('fill_required');
      out[key] = null;
    } else if (NUMBERS.includes(key)) {
      const n = parseNumber(text);
      if (n === null || (WHOLE.includes(key) && !Number.isInteger(n))) throw new BackendError('invalid_number');
      out[key] = n;
    } else out[key] = text;
  }
  return out;
}
