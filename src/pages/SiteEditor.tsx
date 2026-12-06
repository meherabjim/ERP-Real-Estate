/** Where admins change the website's words and pictures. Changes show on the site straight away. */
import { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ImageUp, Pencil, RotateCcw } from 'lucide-react';
import { BackendError } from '../backend/types';
import { ActionButton, AddButton, Badge, Card, Empty, FormDialog, Notice, Ready, Toggle, type Field } from '../components/ui';
import { useApp, useData } from '../context/App';
import { shrinkSiteImage } from '../lib/files';
import type { Name } from '../lib/names';
import { ICONS, iconOf, LINKS, useSiteImage, type SiteImageKey, type SiteItem, type SiteSection } from '../lib/site';

const BANGLA = /[ঀ-৲৴-৿]/;

const SECTIONS: Record<SiteSection, { name: Name; about: Name; icon?: boolean; link?: boolean; body?: boolean }> = {
  page_text: { name: ['শিরোনাম ও প্রধান লেখা', 'Headings and main text'], about: ['হোমপেজ ও লগইন পেজের প্রতিটি অংশের শিরোনাম', 'The heading of each part of the home and login pages'] },
  service: { name: ['সেবা', 'Services'], about: ['হোমপেজের বাক্সগুলো। চাপ দিলে আপনার বেছে দেওয়া পাতা খোলে।', 'The boxes on the home page. Each one opens the page you choose.'], icon: true, link: true },
  step: { name: ['কেনার ধাপ', 'Buying steps'], about: ['"যেভাবে কিনবেন" অংশের ধাপ। এখানে বদলালে কেনার আসল নিয়ম বদলায় না।', 'The steps under "How to buy". Changing them does not change the real buying rules.'], icon: true },
  rule: { name: ['নিয়ম', 'Rules'], about: ['ওয়েবসাইট যা সত্যিই মানে, শুধু তা-ই লিখুন।', 'Only write what the website really does.'], icon: true },
  faq: { name: ['সাধারণ প্রশ্ন', 'Common questions'], about: ['লাভের নিশ্চয়তা দেবেন না। আইনি উত্তর আইনজীবীকে দেখিয়ে নিন।', 'Do not promise a profit. Have a lawyer check any legal answers.'], body: true },
  login_point: { name: ['লগইন পেজের লেখা', 'Login page points'], about: ['কম্পিউটারে লগইন পেজের ছবির ওপর দেখা যায়', 'Shown over the login page photo on a computer'], icon: true },
};
const ORDER: SiteSection[] = ['page_text', 'service', 'step', 'rule', 'faq', 'login_point'];

/** Where each heading appears, so admins know what they are changing. */
const PLACES: Record<string, Name> = {
  hero: ['হোমপেজের একেবারে ওপরে', 'Top of the home page'], login: ['লগইন পেজের ছবির ওপর', 'Over the login page photo'],
  offers: ['হোমপেজ: জমি ও শেয়ার', 'Home page: land and shares'], no_offers: ['হোমপেজ: বিক্রির জন্য কিছু না থাকলে', 'Home page: when nothing is for sale'],
  services: ['হোমপেজ: সেবা', 'Home page: services'], steps: ['হোমপেজ: কেনার ধাপ', 'Home page: buying steps'],
  projects: ['হোমপেজ: প্রকল্প', 'Home page: projects'], rules: ['হোমপেজ: নিয়ম', 'Home page: rules'],
  faq: ['হোমপেজ: সাধারণ প্রশ্ন', 'Home page: common questions'], contact: ['হোমপেজ: যোগাযোগ', 'Home page: contact'],
};

export function SiteContent() {
  const { tr, pair } = useApp();
  const [section, setSection] = useState<SiteSection>('page_text');
  const result = useData('site-editor', (b) => b.select<SiteItem>('site_content', { order: 'sort' }));
  return (
    <div className="space-y-4">
      <label className="block text-sm">
        <span className="mb-1 block font-medium">{tr('কোন অংশ বদলাবেন?', 'Which part do you want to change?')}</span>
        <select className="input sm:max-w-sm" value={section} onChange={(e) => setSection(e.target.value as SiteSection)}>
          {ORDER.map((s) => <option key={s} value={s}>{pair(SECTIONS[s].name)}</option>)}
        </select>
      </label>
      <Ready result={result}>
        {(all) => <Section key={section} section={section} rows={all.filter((x) => x.section === section)} />}
      </Ready>
    </div>
  );
}

function Section({ section, rows }: { section: SiteSection; rows: SiteItem[] }) {
  const { backend, run, tr, pair, lang } = useApp();
  const [editing, setEditing] = useState<Partial<SiteItem> | null>(null);
  const spec = SECTIONS[section];
  const list = section !== 'page_text';
  const name = (x: Partial<SiteItem>) => (lang === 'bn' ? x.title_bn : x.title_en) ?? '';

  // The whole list gets new positions, so two rows can never share one.
  const move = (from: number, to: number) => run(async () => {
    const order = [...rows];
    order.splice(to, 0, ...order.splice(from, 1));
    for (const [n, x] of order.entries()) {
      if (x.sort !== (n + 1) * 10) await backend.update('site_content', { key: x.key }, { sort: (n + 1) * 10 });
    }
  });

  const fields: Field[] = [
    { name: 'title_bn', label: tr('শিরোনাম (বাংলা)', 'Title (Bangla)'), required: true, full: true, heading: tr('বাংলা', 'Bangla') },
    { name: 'body_bn', label: tr('লেখা (বাংলা)', 'Text (Bangla)'), type: 'textarea', required: spec.body, full: true },
    { name: 'title_en', label: tr('শিরোনাম (ইংরেজি)', 'Title (English)'), required: true, full: true, heading: tr('ইংরেজি', 'English') },
    { name: 'body_en', label: tr('লেখা (ইংরেজি)', 'Text (English)'), type: 'textarea', required: spec.body, full: true },
  ];
  if (spec.icon) {
    fields.push({
      name: 'icon', label: tr('আইকন', 'Icon'), type: 'select', heading: tr('দেখানো', 'Display'),
      options: Object.entries(ICONS).map(([value, [, label]]) => ({ value, label: pair(label) })),
    });
  }
  if (spec.link) {
    fields.push({ name: 'link', label: tr('চাপ দিলে যে পাতা খুলবে', 'Page it opens'), type: 'select', options: Object.entries(LINKS).map(([value, x]) => ({ value, label: pair(x.name) })) });
  }

  return (
    <Card
      title={pair(spec.name)} subtitle={pair(spec.about)}
      action={list && <AddButton onClick={() => setEditing({ icon: 'star', link: spec.link ? '/market' : '' })}>{tr('নতুন যোগ করুন', 'Add new')}</AddButton>}
    >
      {rows.length === 0 && <Empty>{tr('এখানে কিছু নেই।', 'There is nothing here.')}</Empty>}
      <ul className="divide-y divide-line">
        {rows.map((x, n) => {
          const Icon = iconOf(x.icon);
          return (
            <li key={x.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm">
              {spec.icon && <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-strong"><Icon size={19} aria-hidden /></span>}
              <div className="min-w-0 flex-1 basis-56">
                {!list && <p className="text-xs text-muted">{PLACES[x.key] && pair(PLACES[x.key])}</p>}
                <p className="flex flex-wrap items-center gap-2"><b className="font-semibold">{name(x)}</b>{!x.active && <Badge>{tr('লুকানো', 'Hidden')}</Badge>}</p>
                <p className="text-muted">{lang === 'bn' ? x.body_bn : x.body_en}</p>
              </div>
              <div className="flex items-center gap-1">
                {list && (
                  <>
                    <button type="button" className="btn-icon" disabled={n === 0} aria-label={tr(`${name(x)}: ওপরে নিন`, `${name(x)}: move up`)} onClick={() => move(n, n - 1)}><ArrowUp size={17} aria-hidden /></button>
                    <button type="button" className="btn-icon" disabled={n === rows.length - 1} aria-label={tr(`${name(x)}: নিচে নিন`, `${name(x)}: move down`)} onClick={() => move(n, n + 1)}><ArrowDown size={17} aria-hidden /></button>
                  </>
                )}
                <button type="button" className="btn" aria-label={tr(`${name(x)}: বদলান`, `${name(x)}: edit`)} onClick={() => setEditing(x)}><Pencil size={16} aria-hidden />{tr('বদলান', 'Edit')}</button>
                {list && (
                  <Toggle
                    checked={x.active} label={tr(`${name(x)}: দেখান`, `${name(x)}: show`)}
                    onChange={(active) => run(() => backend.update('site_content', { key: x.key }, { active }), active ? tr('এখন দেখা যাবে।', 'It is now shown.') : tr('লুকানো হয়েছে।', 'It is now hidden.'))}
                  />
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {editing && (
        <FormDialog
          title={editing.key ? name(editing) : tr('নতুন যোগ করুন', 'Add new')} onClose={() => setEditing(null)} fields={fields}
          initial={Object.fromEntries(fields.map((f) => [f.name, editing[f.name as keyof SiteItem] ?? '']))}
          onSave={async (v) => {
            const row = Object.fromEntries(fields.map((f) => [f.name, String(v[f.name] ?? '').trim()]));
            if (fields.some((f) => f.required && !row[f.name])) throw new BackendError('fill_required');
            if (!row.body_bn !== !row.body_en) throw new BackendError('both_languages');
            if (BANGLA.test(row.title_en + row.body_en)) throw new BackendError('english_text');
            if (Math.max(row.title_bn.length, row.title_en.length) > 160 || Math.max(row.body_bn.length, row.body_en.length) > 800) throw new BackendError('too_long');
            if (editing.key) return backend.update('site_content', { key: editing.key }, row);
            const last = Math.max(0, ...rows.map((x) => x.sort));
            return backend.insert('site_content', { ...row, section, key: `${section}_${crypto.randomUUID().slice(0, 8)}`, sort: last + 10 });
          }}
        />
      )}
    </Card>
  );
}

const IMAGES: { image: SiteImageKey; name: Name; about: Name }[] = [
  { image: 'logo', name: ['লোগো', 'Logo'], about: ['সব পেজের ওপরে কোম্পানির নামের পাশে থাকে। চারকোনা ছবি ভালো দেখায়।', 'Next to the company name on every page. A square picture works best.'] },
  { image: 'login_photo', name: ['লগইন পেজের ছবি', 'Login page photo'], about: ['না দিলে ঢাকা শহরের ছবি থাকবে', 'Without one, a photo of Dhaka is shown'] },
  { image: 'home_photo', name: ['হোমপেজের ছবি', 'Home page photo'], about: ['হোমপেজের একেবারে ওপরে থাকে', 'At the top of the home page'] },
  { image: 'office_photo', name: ['অ্যাডমিন ড্যাশবোর্ডের ছবি', 'Admin dashboard photo'], about: ['শুধু অ্যাডমিনরা দেখেন', 'Only admins see this'] },
];

export function SiteImages() {
  const { tr } = useApp();
  return (
    <div className="space-y-4">
      <Notice>{tr('যে ছবি ব্যবহারের অনুমতি আছে, শুধু সেটিই দিন। এই ছবি সবাই দেখতে পাবেন, তাই ব্যক্তিগত কাগজের ছবি দেবেন না। JPG, PNG বা WebP দিন।', 'Only use pictures you have permission to use. Everyone can see them, so never add a personal document. Use JPG, PNG or WebP.')}</Notice>
      <ul className="grid gap-4 sm:grid-cols-2">{IMAGES.map((x) => <li key={x.image}><SiteImageCard {...x} /></li>)}</ul>
    </div>
  );
}

function SiteImageCard({ image: key, name, about }: { image: SiteImageKey; name: Name; about: Name }) {
  const { backend, run, tr, pair } = useApp();
  const input = useRef<HTMLInputElement>(null);
  const { src, custom } = useSiteImage(key);
  return (
    <Card title={pair(name)} subtitle={pair(about)}>
      <div className="relative grid aspect-video place-items-center overflow-hidden rounded-xl border border-line bg-sunken">
        {src ? <img src={src} alt={pair(name)} className="absolute inset-0 size-full object-contain p-2" /> : <span className="text-sm text-muted">{tr('নিজের ছবি দেওয়া হয়নি', 'No picture of your own yet')}</span>}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <input
          ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) run(async () => backend.rpc('set_site_image', { p_key: key, p_image: await shrinkSiteImage(file, key === 'logo') }), tr('ছবি বদলানো হয়েছে।', 'The picture was changed.'));
          }}
        />
        <button type="button" className="btn" aria-label={tr(`${pair(name)}: নতুন দিন`, `${pair(name)}: choose`)} onClick={() => input.current?.click()}><ImageUp size={16} aria-hidden />{custom ? tr('বদলান', 'Change') : tr('ছবি দিন', 'Add picture')}</button>
        {custom && (
          <ActionButton onClick={() => run(() => backend.rpc('set_site_image', { p_key: key, p_image: null }), tr('আগের ছবি ফিরে এসেছে।', 'The original picture is back.'))}>
            <RotateCcw size={16} aria-hidden />{tr('আগের ছবি', 'Use original')}
          </ActionButton>
        )}
      </div>
    </Card>
  );
}
