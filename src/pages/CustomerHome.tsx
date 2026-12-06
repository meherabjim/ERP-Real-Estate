/** The home page for customers. It shows only real records and what the site can really do. */
import { type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, Building, Calculator, Check, ChevronDown, FileText, HandCoins, KeyRound, Mail, MapPin, Phone, Wallet, type LucideIcon,
} from 'lucide-react';
// Photo of Dhaka by fsaleheen, CC0. See the README.
import city from '../assets/dhaka-city.webp';
import { PublicProgress } from '../components/build';
import MyRequests from '../components/MyRequests';
import { isStarted, NewProject, ProjectActions, useProjects, type ProjectInfo } from '../components/projects';
import { OfferPhoto } from '../components/market';
import { Badge, Card, Empty, Ready } from '../components/ui';
import { useApp, useData, sharedRead } from '../context/App';
import { useCompany } from '../lib/company';
import { canOpen, iconOf, useSite, useSiteImage } from '../lib/site';
import { formatDate, formatMoney, formatNumber, today } from '../lib/format';
import type { Application, Booking, Due, Offer, OwnershipEntry, Stage } from '../lib/models';
import type { Agreement, Flat, FlatRequest } from '../lib/property';

const wrap = 'mx-auto w-full max-w-7xl px-4 sm:px-6';

/** `work` is what this person has to do, and comes first. Staff cannot buy, so they do not see the buying parts. */
export default function CustomerHome({ work, buying = true }: { work: ReactNode; buying?: boolean }) {
  const { tr } = useApp();
  const list = useProjects();
  const projects = list.data;
  const newest = isStarted(projects?.[0]) ? projects![0] : null;
  return (
    <>
      {/* The newest project that has started comes first. Without one, the welcome section is shown.
          While the projects load, an empty band of the same size keeps the welcome section from flashing first. */}
      {projects === undefined && !list.error
        ? (
          <section className="relative isolate min-h-[22rem] overflow-hidden bg-night" aria-busy="true">
            <img src={city} alt="" className="absolute inset-0 -z-20 size-full object-cover" />
            <div className="absolute inset-0 -z-10 bg-linear-to-r from-night via-night/85 to-night/35" />
          </section>
        )
        : newest ? <NewProject info={newest} /> : <Hero />}
      {buying && <div className={`${wrap} relative z-10 -mt-10`}><MySummary /></div>}
      <div className={`${wrap} space-y-14 py-10 sm:py-14`}>
        {buying && <Choices />}
        {buying && (
          <section aria-labelledby="my-account">
            <Title id="my-account" title={tr('আমার কাজ ও হিসাব', 'My applications and payments')} />
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
              <MyRequests />
              <div className="space-y-5"><NextSteps /><MyDues /></div>
            </div>
          </section>
        )}
        <div className="space-y-5 empty:hidden">{work}</div>
        {buying && <FlatsForSale />}
        <PublishedProjects projects={(projects ?? []).filter((x) => x !== newest).slice(0, 3)} />
        {buying && <Services />}
      </div>
      {buying && <HowItWorks />}
      {buying && <div className={`${wrap} space-y-14 py-10 sm:py-14`}><Questions /><Contact /></div>}
    </>
  );
}

/** Each thing a user can start here. They are separate: nobody has to invest to buy or rent a flat. */
function Choices() {
  const { me, tr } = useApp();
  const counts = useData('home-counts', async (b) => {
    const [offers, flats] = await Promise.all([sharedRead(b, 'list_offers', () => b.rpc<Offer[]>('list_offers')), sharedRead(b, 'list_flats', () => b.rpc<Flat[]>('list_flats'))]);
    const live = (kinds: Offer['kind'][]) => offers.filter((o) => kinds.includes(o.kind) && ['open', 'upcoming'].includes(o.status)).length;
    return { sale: flats.filter((f) => f.can_buy).length, rent: flats.filter((f) => f.can_rent).length, buy: live(['land', 'share']), invest: live(['invest']) };
  }).data;
  const found = (n: number | undefined) => (n === undefined ? '' : n ? tr(`এখন ${n}টি আছে`, `${n} listed now`) : tr('এখন নেই', 'None right now'));
  const items = ([
    [Building, tr('ফ্ল্যাট কিনুন', 'Buy a flat'), tr('বিনিয়োগ করা লাগে না। পছন্দের ফ্ল্যাট কেনার আবেদন করুন।', 'No investment needed. Apply to buy the flat you like.'), '/flats?show=sale', found(counts?.sale)],
    [HandCoins, tr('প্রকল্পে বিনিয়োগ', 'Invest in a project'), tr('অনুমোদনের পর শেয়ার অনুযায়ী টাকা দেবেন। লাভের নিশ্চয়তা নেই।', 'After approval, you pay for your shares. Profit is not guaranteed.'), '/market?show=invest', found(counts?.invest)],
    [FileText, tr('জমি বিক্রির আবেদন', 'Apply to sell land'), tr('জমির তথ্য ও কাগজ দিন, আমাদের টিম যাচাই করবে।', 'Add your land’s details and papers for our team to check.'), '/applications', ''],
  ] as [LucideIcon, string, string, string, string][]).filter((x) => canOpen(x[3].split('?')[0], me!));
  const more = ([
    [KeyRound, tr('ফ্ল্যাট ভাড়া নিন', 'Rent a flat'), '/flats?show=rent'],
    [Calculator, tr('ভবনের এস্টিমেট', 'Building estimate'), '/estimates/new'],
    [Wallet, tr('পেমেন্ট করুন', 'Make a payment'), '/payments'],
  ] as [LucideIcon, string, string][]).filter((x) => canOpen(x[2].split('?')[0], me!));
  return (
    <section aria-labelledby="choices">
      <Title id="choices" title={tr('আপনি কী করতে চান?', 'What would you like to do?')} text={tr('প্রতিটি আলাদা আবেদন, যেটি দরকার সেটিই করুন।', 'Each one is a separate application, so choose only what you need.')} />
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {items.map(([Icon, name, text, to, count]) => (
          <li key={to}>
            <Link to={to} className="card group flex h-full flex-col gap-3 hover:border-accent hover:shadow-md">
              <span className="flex items-center justify-between gap-3">
                <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-night text-gold"><Icon size={23} aria-hidden /></span>
                {count && <span className="text-xs font-medium text-muted">{count}</span>}
              </span>
              <span className="min-w-0"><b className="block text-lg font-semibold group-hover:text-accent">{name}</b><span className="mt-1 block text-sm text-muted">{text}</span></span>
              <span className="mt-auto inline-flex items-center gap-1.5 text-sm font-semibold text-accent">{tr('শুরু করুন', 'Start')}<ArrowRight size={16} className="transition-transform group-hover:translate-x-1" aria-hidden /></span>
            </Link>
          </li>
        ))}
      </ul>
      <nav aria-label={tr('আরও কাজ', 'More actions')} className="mt-4 flex flex-wrap gap-2.5">
        {more.map(([Icon, name, to]) => <Link key={to} to={to} className="btn min-h-11!"><Icon size={18} aria-hidden />{name}</Link>)}
      </nav>
    </section>
  );
}

/** Flats that anyone can apply to buy, with or without investing. */
function FlatsForSale() {
  const { tr, lang } = useApp();
  const result = useData('home-flats', async (b) => (await sharedRead(b, 'list_flats', () => b.rpc<Flat[]>('list_flats'))).filter((f) => f.can_buy).slice(0, 3));
  if (!result.data?.length) return null;
  return (
    <section aria-labelledby="flats-for-sale">
      <Title id="flats-for-sale" title={tr('বিক্রির ফ্ল্যাট ও দোকান', 'Flats and shops for sale')} text={tr('বিনিয়োগ না করেও কিনতে পারেন', 'You can buy one without investing')} to="/flats?show=sale" />
      <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {result.data.map((f) => {
          const name = lang === 'bn' ? f.name_bn : f.name_en;
          return (
            <li key={f.id} className="card flex flex-col overflow-hidden p-0!">
              <OfferPhoto id={f.photo_id} alt={name} className="aspect-16/10 w-full" />
              <div className="flex flex-1 flex-col gap-2 p-5">
                <h3 className="font-semibold">{name}</h3>
                <p className="text-sm text-muted">{[lang === 'en' ? f.project_name_en || f.project_name : f.project_name, f.area_sqft && tr(`${formatNumber(f.area_sqft)} বর্গফুট`, `${formatNumber(f.area_sqft)} sq ft`)].filter(Boolean).join(' · ')}</p>
                <p className="mt-auto pt-2 text-xl font-bold">{formatMoney(f.sale_price)}</p>
                {f.requested ? <Badge tone="warn">{tr('আপনি আবেদন করেছেন', 'You have applied')}</Badge>
                  : <Link to={`/flats?show=sale&unit=${f.id}`} className="btn btn-primary" aria-label={tr(`${name}: কেনার আবেদন`, `${name}: apply to buy`)}>{tr('কেনার আবেদন', 'Apply to buy')}</Link>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Title({ id, title, text, to }: { id?: string; title: string; text?: string; to?: string }) {
  const { tr } = useApp();
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-2xl border-l-4 border-gold pl-3">
        <h2 id={id} className="text-xl font-bold sm:text-2xl">{title}</h2>
        {text && <p className="mt-0.5 text-sm text-muted">{text}</p>}
      </div>
      {to && <Link to={to} className="btn">{tr('সব দেখুন', 'View all')}<ArrowRight size={16} aria-hidden /></Link>}
    </div>
  );
}

function Hero() {
  const { me, tr, typed } = useApp();
  const name = typed(me!.full_name);
  const hero = useSite().text('hero');
  const photo = useSiteImage('home_photo', city);
  return (
    <section className="on-night relative isolate overflow-hidden bg-night text-white">
      {photo.src && <img src={photo.src} alt="" className="absolute inset-0 -z-20 size-full object-cover" />}
      <div className="absolute inset-0 -z-10 bg-linear-to-r from-night via-night/80 to-night/25" />
      <div className={`${wrap} pt-14 pb-24 sm:pt-20 sm:pb-28`}>
        <p className="font-semibold text-gold">{name ? tr(`স্বাগতম, ${name}`, `Welcome, ${name}`) : tr('স্বাগতম', 'Welcome')}</p>
        <h1 className="mt-3 max-w-2xl text-3xl leading-snug font-bold sm:text-5xl sm:leading-tight">{hero.title}</h1>
        <p className="mt-4 max-w-xl text-white/90">{hero.body}</p>
      </div>
    </section>
  );
}

/** What the user owns, has applied for and still has to pay. */
function MySummary() {
  const { me, tr } = useApp();
  const result = useData('my-summary', async (b) => {
    const eq = { user_id: me!.id };
    const [ledger, bookings, flats, apps, stages, homes, dues] = await Promise.all([
      b.select<OwnershipEntry>('ownership_ledger', { eq }), b.select<Booking>('offer_bookings', { eq }), b.select<FlatRequest>('flat_requests', { eq }),
      me!.modules.includes('land') ? b.select<Application>('land_applications', { eq: { owner_id: me!.id } }) : [], b.select<Stage>('workflow_stages'),
      b.select<Agreement>('property_agreements', { eq: { ...eq, status: 'active' } }), sharedRead(b, 'list_dues', () => b.rpc<Due[]>('list_dues')),
    ]);
    const owned = new Map<string, number>();
    for (const x of ledger) owned.set(x.offer_id, (owned.get(x.offer_id) ?? 0) + x.units);
    const open = dues.filter((d) => d.balance > 0).sort((a, d) => a.due_date.localeCompare(d.due_date));
    const ended = new Set(stages.filter((x) => ['approved', 'rejected'].includes(x.kind)).map((x) => x.code));
    return {
      owned: [...owned.values()].filter((n) => n > 0).length, homes: homes.length,
      active: bookings.filter((x) => ['requested', 'approved'].includes(x.status)).length
        + flats.filter((x) => x.status === 'requested').length + apps.filter((x) => !ended.has(x.stage)).length,
      balance: open.reduce((a, d) => a + d.balance, 0), next: open[0]?.due_date ?? null,
    };
  });
  const s = result.data;
  const late = Boolean(s?.next && s.next < today());
  const items: [LucideIcon, string, string, string, string][] = [
    [Building, tr('আমার ফ্ল্যাট', 'My flats'), s ? String(s.homes) : '—', tr('কেনা ও ভাড়ার চালু চুক্তি', 'Active purchase and rent agreements'), '/property'],
    [FileText, tr('চলমান আবেদন', 'Open applications'), s ? String(s.active) : '—', tr('নিচে প্রতিটির অবস্থা দেখুন', 'See each one below'), ''],
    [Wallet, tr('মোট বাকি', 'Total to pay'), s ? formatMoney(s.balance) : '—',
      s?.next ? (late ? tr(`তারিখ পার হয়েছে: ${formatDate(s.next)}`, `Overdue since ${formatDate(s.next)}`) : tr(`পরের তারিখ ${formatDate(s.next)}`, `Next due ${formatDate(s.next)}`)) : tr('কিছু বাকি নেই', 'Nothing is due'), '/payments?tab=dues'],
  ];
  const tile = 'flex h-full w-full items-center gap-3 p-4 text-start hover:bg-sunken sm:p-5';
  return (
    <ul className="grid grid-cols-1 gap-px overflow-hidden rounded-2xl border border-line bg-line shadow-md sm:grid-cols-3">
      {items.map(([Icon, name, value, text, to]) => {
        const inside = (
          <>
            <span className="hidden size-11 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-strong sm:grid"><Icon size={21} aria-hidden /></span>
            <span className="min-w-0">
              <span className="block text-sm text-muted">{name}</span>
              <b className="block text-xl font-bold sm:text-2xl">{value}</b>
              <span className={`block text-xs ${to.startsWith('/payments') && late ? 'font-semibold text-bad' : 'text-muted'}`}>{text}</span>
            </span>
          </>
        );
        return (
          <li key={name} className="bg-surface">
            {to ? <Link to={to} className={tile}>{inside}</Link>
              : <button type="button" className={tile} onClick={() => document.getElementById('my-account')?.scrollIntoView({ block: 'center' })}>{inside}</button>}
          </li>
        );
      })}
    </ul>
  );
}

/** What the user must do before they can book. Hidden once everything is done. */
function NextSteps() {
  const { me, tr } = useApp();
  const user = me!;
  const steps: [boolean, string, string][] = [
    [user.has_phone, tr('মোবাইল নম্বর যোগ করুন', 'Add your mobile number'), tr('বুকিংয়ের খবর এই নম্বরে পাঠানো হতে পারে', 'Booking updates may be sent to this number')],
    [Boolean(user.phone_verified_at), tr('কোড দিয়ে নম্বর যাচাই করুন', 'Verify the number with a code'), tr('কোডটি কাউকে বলবেন না', 'Do not share the code with anyone')],
    [user.has_nid, tr('NID নম্বর দিন', 'Add your NID number'), tr('NID-এর ছবিও আপলোড করুন', 'Upload a photo of your NID too')],
    [Boolean(user.nid_verified_at), tr('NID যাচাই হোক', 'Wait for your NID check'), tr('আমাদের টিম মিলিয়ে দেখবে', 'Our team will check it')],
  ];
  const done = steps.filter((s) => s[0]).length;
  if (done === steps.length) return null;
  return (
    <section aria-labelledby="next-steps" className="card">
      <h2 id="next-steps" className="font-semibold">{tr('কেনার আগে পরিচয় যাচাই শেষ করুন', 'Finish your identity check before buying')}</h2>
      <p className="text-sm text-muted">{tr(`${steps.length}টির মধ্যে ${done}টি ধাপ শেষ`, `${done} of ${steps.length} steps done`)}</p>
      <ol className="my-4 space-y-3">
        {steps.map(([ok, name, text], n) => (
          <li key={name} className="flex gap-3">
            <span className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold ${ok ? 'bg-good text-surface' : 'bg-sunken text-muted'}`}>
              {ok ? <Check size={15} aria-label={tr('শেষ', 'Done')} /> : n + 1}
            </span>
            <span><b className="block text-sm font-semibold">{name}</b>{!ok && <span className="text-xs text-muted">{text}</span>}</span>
          </li>
        ))}
      </ol>
      <Link to="/profile" className="btn btn-primary w-full">{tr('প্রোফাইলে যান', 'Go to my profile')}<ArrowRight size={16} aria-hidden /></Link>
    </section>
  );
}

function Services() {
  const { me } = useApp();
  const site = useSite();
  // Land and shares are not offered to users now, so the cards that lead there are left out. Their text stays in the website settings.
  const items = site.list('service').filter((x) => !(x.link ?? '').startsWith('/market') && canOpen(x.link, me!));
  if (!items.length) return null;
  return (
    <section>
      <Title title={site.text('services').title} text={site.text('services').body} />
      <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((x) => {
          const Icon = iconOf(x.icon);
          return (
            <li key={x.key}>
              <Link to={x.link || '/'} className="card group flex h-full gap-4 hover:border-accent hover:shadow-md">
                <span className="grid size-13 shrink-0 place-items-center rounded-2xl bg-night text-gold"><Icon size={24} aria-hidden /></span>
                <span><b className="block font-semibold group-hover:text-accent">{x.title}</b><span className="mt-1 block text-sm text-muted">{x.body}</span></span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function HowItWorks() {
  const site = useSite();
  const steps = site.list('step');
  if (!steps.length) return null;
  return (
    <section className="on-night bg-night py-14 text-white sm:py-16">
      <div className={wrap}>
        <Title title={site.text('steps').title} text={site.text('steps').body} />
        <ol className="grid gap-6 sm:grid-cols-2 lg:grid-cols-5">
          {steps.map((x, n) => {
            const Icon = iconOf(x.icon);
            return (
              <li key={x.key}>
                <span className="flex items-center gap-3">
                  <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-gold text-on-gold"><Icon size={22} aria-hidden /></span>
                  <span className="text-3xl font-bold text-white/40" aria-hidden>{n + 1}</span>
                </span>
                <b className="mt-3 block font-semibold">{x.title}</b>
                <span className="text-sm text-white/85">{x.body}</span>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

function PublishedProjects({ projects }: { projects: ProjectInfo[] }) {
  const { lang } = useApp();
  const title = useSite().text('projects');
  if (!projects.length) return null;
  return (
    <section>
      <Title title={title.title} text={title.body} to="/projects" />
      <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {projects.map((info) => {
          const p = info.project;
          return (
            <li key={p.id} className="card flex flex-col overflow-hidden p-0!">
              <OfferPhoto id={info.photo} alt={lang === 'bn' ? p.name : p.name_en} className="aspect-16/10 w-full" />
              <div className="flex flex-1 flex-col gap-4 p-5">
                <div>
                  <h3 className="font-semibold">{lang === 'bn' ? p.name : p.name_en}</h3>
                  <p className="mt-1 flex gap-1.5 text-sm text-muted"><MapPin size={16} className="mt-1 shrink-0" aria-hidden />{lang === 'bn' ? p.location : p.location_en}</p>
                </div>
                <PublicProgress progress={info.progress} />
                <div className="mt-auto empty:hidden"><ProjectActions info={info} /></div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Questions() {
  const site = useSite();
  const rules = site.list('rule');
  const faq = site.list('faq');
  return (
    <section className="grid items-start gap-8 lg:grid-cols-2">
      {rules.length > 0 && (
        <div>
          <Title title={site.text('rules').title} text={site.text('rules').body} />
          <ul className="space-y-5">
            {rules.map((x) => {
              const Icon = iconOf(x.icon);
              return (
                <li key={x.key} className="flex gap-4">
                  <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent-strong"><Icon size={22} aria-hidden /></span>
                  <span><b className="block font-semibold">{x.title}</b><span className="text-sm text-muted">{x.body}</span></span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {faq.length > 0 && (
        <div>
          <Title title={site.text('faq').title} text={site.text('faq').body} />
          <div className="space-y-3">
            {faq.map((x) => (
              <details key={x.key} className="group card p-0!">
                <summary className="flex min-h-14 list-none items-center gap-3 px-5 font-semibold [&::-webkit-details-marker]:hidden">
                  {x.title}<ChevronDown size={18} className="ml-auto shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden />
                </summary>
                <p className="px-5 pb-4 text-sm whitespace-pre-line text-muted">{x.body}</p>
              </details>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

/** Shown only once the admin has entered a real phone number or email. */
function Contact() {
  const contact = useSite().text('contact');
  const company = useCompany();
  if (!company.phone && !company.email) return null;
  return (
    <section className="on-night flex flex-wrap items-center justify-between gap-6 rounded-3xl bg-night p-6 text-white sm:p-10">
      <div>
        <h2 className="text-2xl font-bold">{contact.title}</h2>
        <p className="mt-1 text-white/85">{company.hours || contact.body}</p>
      </div>
      <div className="flex flex-wrap gap-3">
        {company.phone && <a href={`tel:${company.phone.replace(/[ -]/g, '')}`} className="btn btn-gold min-h-12!"><Phone size={18} aria-hidden />{company.phone}</a>}
        {company.email && <a href={`mailto:${company.email}`} className="inline-flex min-h-12 items-center gap-2 rounded-lg border border-white/40 px-4 font-medium hover:bg-white/10"><Mail size={18} aria-hidden />{company.email}</a>}
      </div>
    </section>
  );
}

/** Money the user still has to pay. */
function MyDues() {
  const { tr, label } = useApp();
  const result = useData('my-dues', (b) => sharedRead(b, 'list_dues', () => b.rpc<Due[]>('list_dues')));
  return (
    <Card title={tr('বাকি পেমেন্ট', 'Payments due')} action={<Link to="/payments" className="btn">{tr('পেমেন্ট ও রসিদ', 'Payments and receipts')}</Link>}>
      <Ready result={result}>
        {(dues) => {
          const open = dues.filter((d) => d.balance > 0);
          if (!open.length) return <Empty>{tr('কোনো পেমেন্ট বাকি নেই।', 'Nothing is due.')}</Empty>;
          return (
            <ul className="divide-y divide-line text-sm">
              {open.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <span>{label(d)}{d.ref_no && ` (${d.ref_no})`}</span>
                  <span className="flex items-center gap-2">
                    {d.due_date < today() && <b className="text-xs font-semibold text-bad">{tr('তারিখ পার হয়েছে', 'Overdue')}</b>}
                    <span className="text-muted">{formatDate(d.due_date)}</span>
                    <b className="font-semibold">{formatMoney(d.balance)}</b>
                  </span>
                </li>
              ))}
            </ul>
          );
        }}
      </Ready>
    </Card>
  );
}
