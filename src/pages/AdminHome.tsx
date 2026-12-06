/** The admin's dashboard: the main figures, work that is waiting, trends, projects and recent news. */
import { lazy, Suspense, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, Banknote, Bell, Building, CheckCircle2, Circle, ClipboardCheck, FilePlus2, FileText, FolderPlus, Gavel, HardHat,
  MapPin, Receipt, ReceiptText, ShieldAlert, ShoppingCart, Store, TriangleAlert, Users, Wallet, type LucideIcon,
} from 'lucide-react';
import { ProgressBar } from '../components/build';
import { Badge, Card, Empty, Loading, Notice, Ready } from '../components/ui';
import { useApp, useData } from '../context/App';
import type { Capacity } from '../estimator/strict';
import { BUILD_STATUS, GATES, type BuildPlan, type ProjectProgress } from '../lib/build';
import { useCompany } from '../lib/company';
import { formatDateTime, formatMoney, formatNumber } from '../lib/format';
import { QUEUES, type Booking, type Note, type Overview, type Project, type Summary, type Trends } from '../lib/models';
import type { PileValue, Question, SoilReport } from '../soil/model';

const MonthChart = lazy(() => import('../components/MonthChart'));

/** `showSteps` is false on the showcase, where nobody should enter real information. */
export default function AdminHome({ showSteps }: { showSteps: boolean }) {
  const { tr, pair } = useApp();
  const result = useData('summary', async (b) => {
    const [summary, overview, trends, bookings, flats] = await Promise.all([
      b.rpc<Summary>('admin_summary'), b.rpc<Overview>('admin_overview'), b.rpc<Trends>('admin_trends'),
      b.select<Booking>('offer_bookings', { eq: { status: 'requested' }, order: 'created_at' }),
      b.select('flat_requests', { eq: { status: 'requested' } }),
    ]);
    return { summary, overview, trends, bookings, flats: flats.length };
  });
  return (
    <Ready result={result}>
      {({ summary: s, overview: o, trends: t, bookings, flats }) => {
        const work: [LucideIcon, string, number, string][] = [
          [FilePlus2, pair(QUEUES.new_applications), s.queues.new_applications, '/applications?show=new_applications'],
          [FileText, pair(QUEUES.document_review), s.queues.document_review, '/applications?show=document_review'],
          [MapPin, pair(QUEUES.site_visit), s.queues.site_visit, '/applications?show=site_visit'],
          [Gavel, tr('চূড়ান্ত সিদ্ধান্ত', 'Final decision'), s.queues.approval, '/applications?show=site_visit'],
          // Bookings, requests and bills open the place with the oldest one.
          [Building, tr('ফ্ল্যাটের আবেদন', 'Flat applications'), flats, '/property'],
          [Store, tr('বুকিং ও বিনিয়োগের অনুমোদন', 'Booking and investment approval'), bookings.length, bookings.length ? `/market/${bookings[0].offer_id}` : '/market'],
          [ClipboardCheck, tr('পেমেন্ট অনুমোদন', 'Payment approval'), s.queues.payment_approval, '/payments?tab=work'],
          [Banknote, pair(QUEUES.payment_verification), s.queues.payment_verification, '/payments?tab=work'],
          [ShoppingCart, tr('কেনার অনুমোদন', 'Purchase requests'), o.requests, o.request_project ? `/construction/${o.request_project}?tab=requests` : '/construction'],
          [Receipt, tr('ঠিকাদারের বিল', 'Contractor bills'), o.bills, o.bill_project ? `/construction/${o.bill_project}?tab=bills` : '/construction'],
        ];
        const waiting = work.reduce((a, w) => a + w[2], 0);
        const building = o.running + o.finished > 0;
        const hasCollected = t.months.some((m) => m.collected !== 0);
        const hasSpent = t.months.some((m) => m.spent !== 0);
        const now = t.months[t.months.length - 1];
        return (
          <>
            {showSteps && <FirstSteps projects={s.projects} building={building} units={o.units} />}
            {s.queues.gateway_review > 0 && (
              <Notice tone="bad">
                {tr(
                  `${s.queues.gateway_review}টি অনলাইন পেমেন্ট গেটওয়ের সাথে মিলিয়ে দেখা দরকার।`,
                  `${s.queues.gateway_review} online payment(s) must be checked with the gateway.`,
                )}{' '}
                <Link to="/payments?tab=work" className="text-accent underline">{tr('তালিকা দেখুন', 'See the list')}</Link>
              </Notice>
            )}

            <section aria-label={tr('মূল হিসাব', 'Main figures')} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Figure icon={Wallet} name={tr('মোট আদায়', 'Total collected')} value={formatMoney(s.collected)} to="/payments?tab=ledger"
                note={tr(`এই মাসে ${formatMoney(now.collected)}`, `${formatMoney(now.collected)} this month`)} />
              <Figure icon={TriangleAlert} name={tr('মেয়াদ পেরোনো পাওনা', 'Overdue payments')} value={formatMoney(t.overdue.amount)} to="/payments"
                bad={t.overdue.amount > 0}
                note={t.soon.amount > 0
                  ? tr(`আজ থেকে 30 দিনের মধ্যে জমার কথা ${formatMoney(t.soon.amount)}`, `${formatMoney(t.soon.amount)} due within 30 days`)
                  : tr(`মোট বাকি ${formatMoney(s.outstanding)}`, `${formatMoney(s.outstanding)} outstanding in total`)} />
              <Figure icon={HardHat} name={tr('এই মাসে নির্মাণের খরচ', 'Construction cost this month')} value={formatMoney(o.spent_month)} to="/construction"
                note={tr(`সাপ্লায়ারের পাওনা ${formatMoney(o.owed)}`, `${formatMoney(o.owed)} owed to suppliers`)} />
              <Figure icon={Users} name={tr('গ্রাহক', 'Customers')} value={formatNumber(t.customers)} to="/people"
                note={tr(`এই মাসে নতুন ${formatNumber(t.new_customers)} জন`, `${formatNumber(t.new_customers)} new this month`)} />
            </section>

            {/* On a phone, the work that is waiting comes before the charts. */}
            <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(20rem,1fr)] xl:grid-rows-[auto_1fr]">
              <div className="min-w-0 xl:col-start-2">
                <Card
                  title={tr('কাজের তালিকা', 'Work queues')}
                  subtitle={waiting ? tr(`${waiting}টি কাজ অপেক্ষায়`, `${waiting} waiting`) : tr('এখন কোনো কাজ অপেক্ষায় নেই', 'Nothing is waiting')}
                >
                  <ul className="-mx-2">
                    {/* Work that is waiting comes first. */}
                    {[...work].sort((a, b) => Number(b[2] > 0) - Number(a[2] > 0)).map(([Icon, name, count, to]) => (
                      <li key={name}>
                        <Link to={to} className="flex min-h-11 items-center gap-3 rounded-lg px-2 text-sm hover:bg-sunken">
                          <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${count ? 'bg-warn-soft text-warn' : 'bg-sunken text-muted'}`}><Icon size={16} aria-hidden /></span>
                          <span className={`min-w-0 flex-1 ${count ? 'font-semibold' : 'text-muted'}`}>{name}</span>
                          {count ? <Badge tone="warn">{count}</Badge> : <span className="px-2 text-muted">0</span>}
                          <ArrowRight size={15} className="shrink-0 text-muted" aria-hidden />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </Card>
              </div>
              <div className="min-w-0 space-y-5 xl:col-start-1 xl:row-span-2 xl:row-start-1">
                {(hasCollected || hasSpent) && (
                  // The two amounts can be very different in size, so each has its own chart.
                  <div className={`grid gap-5 ${hasCollected && hasSpent ? 'lg:grid-cols-2' : ''}`}>
                    {hasCollected && <Trend title={tr('মাসে মাসে আদায়', 'Money collected by month')} rows={t.months.map((m) => ({ month: m.month, spent: m.collected }))} />}
                    {hasSpent && <Trend title={tr('মাসে মাসে নির্মাণের খরচ', 'Construction cost by month')} rows={t.months} />}
                  </div>
                )}
                {building && <ConstructionWork overview={o} trends={t} />}
                {s.applications > 0 && <Applications summary={s} />}
                {!building && s.applications === 0 && !hasCollected && <Start />}
              </div>

              <div className="min-w-0 space-y-5 xl:col-start-2">
                {o.units > 0 && <Property overview={o} />}
                <SoilSafety />
                <News />
              </div>
            </div>
          </>
        );
      }}
    </Ready>
  );
}

function Figure({ icon: Icon, name, value, note, to, bad = false }: {
  icon: LucideIcon; name: string; value: string; note: string; to: string; bad?: boolean;
}) {
  return (
    <Link to={to} className="card group flex min-w-0 items-start gap-3.5 transition-colors hover:border-accent">
      <span className={`grid size-11 shrink-0 place-items-center rounded-xl ${bad ? 'bg-bad-soft text-bad' : 'bg-accent-soft text-accent-strong'}`}><Icon size={21} aria-hidden /></span>
      <span className="min-w-0">
        <span className="block text-sm text-muted">{name}</span>
        <b className={`mt-0.5 block text-xl leading-tight font-bold break-words 2xl:text-2xl ${bad ? 'text-bad' : ''}`}>{value}</b>
        <span className="mt-1 block text-xs text-muted">{note}</span>
      </span>
    </Link>
  );
}

function Trend({ title, rows }: { title: string; rows: { month: string; spent: number }[] }) {
  const { tr } = useApp();
  const total = formatMoney(rows.reduce((a, r) => a + r.spent, 0));
  return (
    <Card title={title} subtitle={tr(`গত 12 মাসে ${total}`, `${total} in 12 months`)}>
      <Suspense fallback={<Loading />}><MonthChart data={rows} label={title} /></Suspense>
      {/* The chart is one picture to a screen reader, so every amount is also in this table. */}
      <details className="mt-2 text-sm">
        <summary className="py-1 font-medium text-accent">{tr('টেবিলে দেখুন', 'View as a table')}</summary>
        <table className="table">
          <thead><tr><th>{tr('মাস', 'Month')}</th><th className="num">{tr('টাকা', 'Amount')}</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.month}><td>{r.month.slice(5, 7)}/{r.month.slice(0, 4)}</td><td className="num">{formatMoney(r.spent)}</td></tr>)}</tbody>
        </table>
      </details>
    </Card>
  );
}

/** Short first steps, with a link to the showcase. They disappear once they are all done. */
function FirstSteps({ projects, building, units }: { projects: number; building: boolean; units: number }) {
  const { backend, tr } = useApp();
  const company = useCompany();
  const estimates = useData('first-steps', (b) => b.select('estimates', { limit: 1 })).data;
  const showcase = useData(backend.showcasePort ? 'showcase-port' : null, (b) => b.showcasePort!()).data;
  if (!estimates) return null;
  const steps: [string, string, boolean][] = [
    [tr('কোম্পানির তথ্য দিন', 'Add the company details'), '/config?page=company_profile', company.ready],
    [tr('প্রথম প্রকল্প যোগ করুন', 'Add your first project'), '/projects', projects > 0],
    [tr('ভবনের এস্টিমেট করুন', 'Make a building estimate'), '/estimates/new', estimates.length > 0],
    [tr('নির্মাণের হিসাব শুরু করুন', 'Start construction records'), '/construction', building],
    [tr('ফ্ল্যাট বা দোকান যোগ করুন', 'Add a flat or shop'), '/property', units > 0],
  ];
  const done = steps.filter((s) => s[2]).length;
  if (done === steps.length) return null;
  return (
    <Card
      title={tr('শুরু করুন', 'Get started')} subtitle={tr(`${steps.length}টির মধ্যে ${done}টি হয়েছে`, `${done} of ${steps.length} done`)}
      action={showcase && (
        <a className="btn" href={`http://${window.location.hostname}:${showcase}/`} target="_blank" rel="noreferrer">{tr('ভরা অবস্থায় কেমন দেখায়: প্রদর্শনী খুলুন', 'See it filled in: open the showcase')}</a>
      )}
    >
      <div className="mb-4 h-2 rounded-full bg-sunken" role="progressbar" aria-label={tr('শুরুর কাজের অগ্রগতি', 'First steps done')} aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done}>
        <div className="h-full rounded-full bg-good" style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      <ol className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {steps.map(([name, to, ok]) => (
          <li key={to}>
            <Link to={to} className={`flex min-h-12 items-center gap-3 rounded-xl border border-line px-3 text-sm font-medium hover:border-accent ${ok ? 'text-muted' : ''}`}>
              {ok ? <CheckCircle2 size={20} className="shrink-0 text-good" aria-label={tr('হয়েছে', 'Done')} /> : <Circle size={20} className="shrink-0 text-muted" aria-label={tr('বাকি', 'To do')} />}
              <span className="flex-1">{name}</span>{!ok && <ArrowRight size={16} aria-hidden />}
            </Link>
          </li>
        ))}
      </ol>
    </Card>
  );
}

/** Shown instead of empty charts. */
function Start() {
  const { tr } = useApp();
  return (
    <Card>
      <div className="flex flex-col items-center gap-3 py-8 text-center">
        <span className="grid size-14 place-items-center rounded-2xl bg-accent-soft text-accent-strong"><FolderPlus size={28} aria-hidden /></span>
        <h2 className="text-lg font-semibold">{tr('এখনো কোনো রেকর্ড নেই', 'There are no records yet')}</h2>
        <p className="max-w-md text-sm text-muted">{tr('প্রকল্প, আবেদন বা পেমেন্ট যোগ হলে এখানে চার্ট, খরচ ও অগ্রগতি দেখাবে।', 'Charts, costs and progress appear here once there are projects, applications or payments.')}</p>
        <Link to="/projects" className="btn btn-primary">{tr('নতুন প্রকল্প যোগ করুন', 'Add a project')}</Link>
      </div>
    </Card>
  );
}

/** Projects that are not finished: progress, spending against the budget, and the next step to sign. */
function ConstructionWork({ overview: o, trends }: { overview: Overview; trends: Trends }) {
  const { tr, pair, lang } = useApp();
  const result = useData('home-building', async (b) => {
    const [plans, projects, progress, signs] = await Promise.all([
      b.rpc<BuildPlan[]>('my_builds'), b.select<Project>('projects'), b.rpc<ProjectProgress[]>('project_progress'),
      b.select<{ project_id: string; gate: string }>('build_gate_signs'),
    ]);
    return plans.filter((p) => p.status !== 'finished').map((p) => ({
      ...p, project: projects.find((x) => x.id === p.project_id), done: progress.find((x) => x.project_id === p.project_id)?.progress ?? 0,
      next: Object.keys(GATES).find((g) => !signs.some((s) => s.project_id === p.project_id && s.gate === g)),
    }));
  });
  return (
    <Card
      title={tr('নির্মাণের কাজ', 'Construction')}
      subtitle={[tr(`${o.running}টি চলছে, ${o.finished}টি শেষ`, `${o.running} running, ${o.finished} finished`), tr(`সব প্রকল্পের মোট খরচ ${formatMoney(o.spent)}`, `Total cost, all projects: ${formatMoney(o.spent)}`)].join(' · ')}
      action={<Link to="/construction" className="btn"><HardHat size={16} aria-hidden />{tr('সব দেখুন', 'View all')}</Link>}
    >
      <Ready result={result}>
        {(rows) => (rows.length === 0 ? <Empty>{tr('এখন কোনো প্রকল্পের কাজ চলছে না।', 'No projects are being built now.')}</Empty> : (
          <ul className="grid gap-4 lg:grid-cols-2">
            {rows.map((p) => {
              const money = trends.projects.find((x) => x.project_id === p.project_id) ?? { budget: 0, spent: 0 };
              const over = money.budget > 0 && money.spent > money.budget;
              return (
                <li key={p.project_id} className="min-w-0">
                  <Link to={`/construction/${p.project_id}`} className="block h-full rounded-xl border border-line p-4 hover:border-accent">
                    <span className="mb-3 flex items-start justify-between gap-2">
                      <b className="min-w-0 font-semibold">{p.project ? (lang === 'en' ? p.project.name_en || p.project.name : p.project.name) : '—'}</b>
                      <Badge tone={p.status === 'running' ? 'accent' : 'warn'}>{pair(BUILD_STATUS[p.status])}</Badge>
                    </span>
                    <ProgressBar value={p.done} label={tr('কাজের অগ্রগতি', 'Work progress')} />
                    <span className="mt-3 block text-sm">
                      <span className="text-muted">{tr('খরচ', 'Spent')}: </span><b className={`font-semibold ${over ? 'text-bad' : ''}`}>{formatMoney(money.spent)}</b>
                      <span className="text-muted">{money.budget > 0
                        ? tr(` / বাজেট ${formatMoney(money.budget)}`, ` of ${formatMoney(money.budget)} budget`)
                        : tr(' · বাজেট দেওয়া হয়নি', ' · no budget set')}</span>
                    </span>
                    {over && <span className="mt-1 block text-xs font-semibold text-bad">{tr(`বাজেটের চেয়ে ${formatMoney(money.spent - money.budget)} বেশি`, `${formatMoney(money.spent - money.budget)} over budget`)}</span>}
                    {p.next && <span className="mt-1 block text-xs text-muted">{tr('পরের সই', 'Next sign-off')}: {pair(GATES[p.next])}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        ))}
      </Ready>
    </Card>
  );
}

function Applications({ summary: s }: { summary: Summary }) {
  const { tr, label } = useApp();
  const largest = Math.max(1, ...s.by_stage.map((x) => x.count));
  return (
    <Card
      title={tr('ধাপ অনুযায়ী আবেদন', 'Applications by stage')} subtitle={tr(`মোট ${s.applications}টি আবেদন`, `${s.applications} applications in total`)}
      action={<Link to="/applications" className="btn"><ReceiptText size={16} aria-hidden />{tr('সব দেখুন', 'View all')}</Link>}
    >
      <ul>
        {s.by_stage.map((x) => (
          <li key={x.code}>
            <Link to={`/applications?show=${x.code}`} className="grid min-h-9 grid-cols-[8.5rem_minmax(0,1fr)_2rem] items-center gap-3 rounded-lg px-2 text-sm hover:bg-sunken sm:grid-cols-[11rem_minmax(0,1fr)_2rem]">
              <span>{label(x)}</span>
              {/* The number is beside the bar, so the bar is hidden from screen readers. */}
              <span className="block h-2.5 rounded-r bg-sunken" aria-hidden><span className="block h-full rounded-r bg-accent" style={{ width: `${(x.count / largest) * 100}%` }} /></span>
              <b className={`text-end font-semibold ${x.count ? '' : 'text-muted'}`}>{x.count}</b>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Property({ overview: o }: { overview: Overview }) {
  const { tr } = useApp();
  const rows: [string, ReactNode][] = [
    [tr('ভাড়া দেওয়া', 'Rented'), o.rented], [tr('বিক্রির চুক্তি চালু', 'Active sales'), o.sold],
    [tr('খালি', 'Free'), o.units_free], [tr('আদায় বাকি', 'Payments due'), formatMoney(o.property_owed)],
  ];
  return (
    <Card title={tr('ফ্ল্যাট ও ভাড়া', 'Flats and rent')} action={<Link to="/property" className="btn"><Building size={16} aria-hidden />{tr('সব দেখুন', 'View all')}</Link>}>
      <dl className="grid grid-cols-2 gap-3 text-sm">
        {rows.map(([k, v]) => <div key={k} className="min-w-0 rounded-xl bg-sunken p-3"><dt className="text-muted">{k}</dt><dd className="text-lg font-semibold break-words">{v}</dd></div>)}
      </dl>
    </Card>
  );
}

/** The newest notifications, so recent events can be seen without opening another page. */
function News() {
  const { tr, lang } = useApp();
  const result = useData('home-news', (b) => b.select<Note>('notifications', { order: 'created_at', desc: true, limit: 5 }));
  if (!result.data?.length) return null;
  return (
    <Card title={tr('নতুন খবর', 'Latest news')} action={<Link to="/notifications" className="btn"><Bell size={16} aria-hidden />{tr('সব দেখুন', 'View all')}</Link>}>
      <ul className="-mx-2">
        {result.data.map((n) => (
          <li key={n.id}>
            <Link to={n.link || '/notifications'} className="flex gap-3 rounded-lg px-2 py-2 text-sm hover:bg-sunken">
              <span className={`mt-2 size-2 shrink-0 rounded-full ${n.read_at ? 'bg-line' : 'bg-accent'}`} aria-hidden />
              <span className="min-w-0">
                <span className={`block ${n.read_at ? '' : 'font-semibold'}`}>{lang === 'bn' ? n.title_bn : n.title_en}{!n.read_at && <span className="sr-only"> ({tr('নতুন', 'new')})</span>}</span>
                <span className="text-xs text-muted">{formatDateTime(n.created_at)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

const MAX_REPORTS = 5;

/** Soil reports that cannot be relied on yet. Hidden if there are none. */
function SoilSafety() {
  const { tr, lang } = useApp();
  const result = useData('home-soil', async (b) => {
    const [all, conclusions, questions] = await Promise.all([
      b.select<SoilReport>('soil_reports', { eq: { archived: false }, order: 'ref_no', desc: true }),
      b.select<PileValue & { report_id: string }>('pile_conclusions'),
      b.select<Question & { report_id: string }>('soil_questions'),
    ]);
    const reports = await Promise.all(all.slice(0, MAX_REPORTS).map(async (r) => {
      const sizes = await Promise.all(conclusions.filter((c) => c.report_id === r.id).map((c) => b.rpc<Capacity>('pile_capacity', {
        p_report: r.id, p_pile_type: c.pile_type, p_diameter: c.diameter_m, p_length: c.depth_m,
      })));
      return {
        ...r,
        above: sizes.filter((x) => x.conclusion_above).length,
        open: questions.filter((q) => q.report_id === r.id && !q.answer).length,
      };
    }));
    return { reports, total: all.length };
  });
  if (result.data?.total === 0) return null;
  return (
    <Card title={tr('মাটির রিপোর্টের অবস্থা', 'Soil report status')} action={<Link to="/soil" className="btn">{tr('সব দেখুন', 'View all')}</Link>}>
      <Ready result={result}>
        {({ reports, total }) => (
          <>
            <ul className="divide-y divide-line">
              {reports.map((r) => (
                <li key={r.id}>
                  <Link to={`/soil/${r.id}`} className="-mx-2 flex gap-3 rounded-lg px-2 py-3 text-sm hover:bg-sunken">
                    {r.above || r.signature_status === 'unsigned'
                      ? <ShieldAlert size={20} className={`mt-0.5 shrink-0 ${r.above ? 'text-bad' : 'text-warn'}`} aria-hidden />
                      : <CheckCircle2 size={20} className="mt-0.5 shrink-0 text-good" aria-hidden />}
                    <span className="min-w-0">
                      <b className="block font-medium">{lang === 'en' ? r.title_en || r.title : r.title}</b>
                      <span className="mt-1.5 flex flex-wrap gap-1.5">
                        {r.above > 0 && <Badge tone="bad">{tr('সিদ্ধান্ত সবচেয়ে দুর্বল বোরহোলের চেয়ে বেশি', 'Conclusion above the weakest borehole')}</Badge>}
                        {r.signature_status === 'unsigned' && <Badge tone="warn">{tr('সই যাচাই হয়নি', 'Signature not checked')}</Badge>}
                        {r.open > 0 && <Badge>{tr(`${formatNumber(r.open)}টি প্রশ্নের উত্তর বাকি`, `${formatNumber(r.open)} questions open`)}</Badge>}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            {total > MAX_REPORTS && <p className="pt-2 text-xs text-muted">{tr(`সর্বশেষ ${MAX_REPORTS}টি দেখানো হচ্ছে`, `Showing the latest ${MAX_REPORTS}`)}</p>}
          </>
        )}
      </Ready>
    </Card>
  );
}
