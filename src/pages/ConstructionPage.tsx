/**
 * One construction project: what was bought, used, done and paid, and reports for any period.
 * The database checks every rule. This page only shows the right forms and numbers.
 */
import { lazy, Suspense, useState, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, Banknote, CheckCircle2, Circle, FileSpreadsheet, Lock, NotebookPen, PackageMinus, Pencil, Plus, Printer, ShoppingCart, Undo2, Users,
} from 'lucide-react';
import { BackendError } from '../backend/types';
import { Bills, Requests } from '../components/BuildApprovals';
import { ProgressBar, useNames } from '../components/build';
import { Dialog as UiDialog,
  Badge, Card, Empty, FileButton, FormDialog, IconButton, Loading, Notice, PageHeader, Ready, TableScroll, Tabs, UploadButton, type Field, type Values,
} from '../components/ui';
import { useApp, useData } from '../context/App';
import { calculateEstimate } from '../estimator/calc';
import { withRoomsFitted } from '../estimator/space';
import { steelBySize } from '../estimator/boq';
import {
  allPeriod, BUILD_STATUS, CATEGORIES, DUTIES, ESTIMATE_ITEMS, GATES, MONTHS, monthPeriod, PAID_BY, plannedProgress, WORK_GATES, yearPeriod,
  type BuildItem, type BuildPlan, type BuildReport, type BuildStage, type Category, type Duty, type Entries, type GateSign, type Period, type Supplier,
} from '../lib/build';
import { downloadCsv, formatDate, formatMoney, formatNumber, formatQuantity, parseNumber, today } from '../lib/format';
import type { Estimate, FileRow, Profile, Project } from '../lib/models';

const MonthChart = lazy(() => import('../components/MonthChart'));

interface Data {
  project: Project; plan: BuildPlan; stages: BuildStage[]; gates: GateSign[]; items: BuildItem[]; suppliers: Supplier[];
  team: { user_id: string; duty: Duty }[]; staff: Profile[]; estimates: Estimate[];
}
type Dialog =
  | { kind: 'cost' | 'usage' | 'diary' | 'payment'; key: string }
  | { kind: 'supplier'; supplier: Supplier | null }
  | { kind: 'reverse'; entry: 'cost' | 'usage' | 'payment' | 'diary'; id: string; name: string }
  | { kind: 'gate'; gate: string }
  | { kind: 'stage'; stage: BuildStage | null }
  | { kind: 'plan' | 'planned' | 'team' | 'limit' | 'close' };

/** A quantity with up to three decimal places. */
const amount = (value: unknown, code: string) => {
  const n = parseNumber(value);
  if (n === null) throw new BackendError(code);
  return n;
};
const lastDayOfLastMonth = () => new Date(Date.UTC(Number(today().slice(0, 4)), Number(today().slice(5, 7)) - 1, 0)).toISOString().slice(0, 10);

export default function ConstructionPage() {
  const { id = '' } = useParams();
  const { me, tr } = useApp();
  const admin = me!.role === 'super_admin';
  const result = useData(`build-${id}`, async (b): Promise<Data | null> => {
    const eq = { project_id: id };
    const [[project], plans, stages, gates, items, suppliers, team, staff, estimates] = await Promise.all([
      b.select<Project>('projects', { eq: { id } }), b.rpc<BuildPlan[]>('my_builds'), b.select<BuildStage>('build_stages', { eq, order: 'sort' }),
      b.select<GateSign>('build_gate_signs', { eq }), b.select<BuildItem>('build_items', { order: 'sort' }), b.select<Supplier>('suppliers', { order: 'name' }),
      b.select<{ user_id: string; duty: Duty }>('build_team', { eq }),
      admin ? b.select<Profile>('profiles', { eq: { role: 'staff' } }) : [], admin ? b.select<Estimate>('estimates', { eq: { archived: false }, order: 'ref_no', desc: true }) : [],
    ]);
    const plan = plans.find((p) => p.project_id === id);
    return project && plan ? { project, plan, stages, gates, items, suppliers, team, staff, estimates } : null;
  });
  return (
    <Ready result={result}>
      {(data) => (data ? <Manager key={id} data={data} /> : <Notice tone="warn">{tr('এই প্রকল্পের ব্যবস্থাপনা শুরু হয়নি, বা আপনার অনুমতি নেই।', 'This project is not being managed yet, or you do not have access to it.')}</Notice>)}
    </Ready>
  );
}

/** The choice that adds a new construction item from the cost form. */
const NEW_ITEM = '__new_item__';

function Manager({ data }: { data: Data }) {
  const { me, backend, tr, pair, lang } = useApp();
  const { project, plan } = data;
  const admin = me!.role === 'super_admin';
  const canEdit = !backend.viewing;
  const [params, setParams] = useSearchParams();
  const { money, work } = plan;
  // Seven tabs, the way a site office keeps its books: the daily record, money (purchases and supplier accounts together),
  // approvals (purchase requests and contractor bills together), stock, the plan and the reports.
  const tabs: [string, string][] = [
    ['overview', tr('সারসংক্ষেপ', 'Overview')], ['diary', tr('দৈনিক হিসাব', 'Daily record')],
    ...(money ? [['money', tr('খরচ ও সাপ্লায়ার', 'Costs and suppliers')] as [string, string]] : []),
    ['approvals', tr('অনুমোদন ও বিল', 'Approvals and bills')], ['stock', tr('মালের স্টক', 'Stock')],
    ['plan', tr('পরিকল্পনা ও ধাপ', 'Plan and steps')], ['report', tr('রিপোর্ট', 'Reports')],
  ];
  // Older links and notifications still name the tabs that were merged.
  const merged: Record<string, string> = { costs: 'money', suppliers: 'money', requests: 'approvals', bills: 'approvals' };
  const asked = merged[params.get('tab') ?? ''] ?? params.get('tab');
  const tab = tabs.some(([t]) => t === asked) ? asked! : 'overview';
  const withPeriod = !['plan', 'approvals'].includes(tab);
  const [period, setPeriod] = useState<Period>(() => (plan.status === 'finished' ? allPeriod(today()) : monthPeriod(today().slice(0, 7))));
  const [dialog, setDialog] = useState<Dialog | null>(null);
  // The same key is used until the form closes, so trying again cannot save the entry twice.
  const add = (kind: 'cost' | 'usage' | 'diary' | 'payment') => { setChoosing(false); setDialog({ kind, key: crypto.randomUUID() }); };
  const [choosing, setChoosing] = useState(false);
  const ready = period.from <= period.to;
  const key = ready && withPeriod ? `${project.id}-${period.from}-${period.to}` : null;
  const report = useData(key && `build-report-${key}`, (b) => b.rpc<BuildReport>('build_report', { p_project: project.id, p_from: period.from, p_to: period.to }));
  const entries = useData(key && ['money', 'stock', 'report', 'diary'].includes(tab) ? `build-entries-${key}` : null,
    (b) => b.rpc<Entries>('build_entries', { p_project: project.id, p_from: period.from, p_to: period.to }));
  const name = lang === 'en' ? project.name_en || project.name : project.name;
  // With no active staff on the project, the admin works alone and does every step. The server checks the same thing.
  const solo = admin && !data.team.some((t) => data.staff.some((u) => u.id === t.user_id && u.active && u.role === 'staff'));
  const approvals = { project: project.id, lists: data, admin, canEdit, money, certify: plan.certify, running: plan.status === 'running', solo };
  const props: TabProps = { data, admin, canEdit, period, open: setDialog };

  return (
    <div className="space-y-5">
      <Link to="/construction" className="no-print inline-flex min-h-9 items-center gap-1.5 text-sm text-accent hover:underline">
        <ArrowLeft size={16} aria-hidden />{tr('সব প্রকল্প', 'All projects')}
      </Link>
      <PageHeader
        title={name}
        subtitle={[project.code, lang === 'en' ? project.location_en || project.location : project.location, pair(BUILD_STATUS[plan.status])].filter(Boolean).join(' · ')}
      >
        {canEdit && (
          <>
            {(money || work) && <button type="button" className="btn btn-primary min-h-11!" onClick={() => setChoosing(true)}><Plus size={18} aria-hidden />{tr('এন্ট্রি যোগ করুন', 'Add an entry')}</button>}
          </>
        )}
      </PageHeader>
      {choosing && (
        <UiDialog title={tr('কী যোগ করবেন?', 'What do you want to add?')} onClose={() => setChoosing(false)}>
          <ul className="grid gap-3 sm:grid-cols-2">
            {([
              [money, 'cost', ShoppingCart, tr('কেনাকাটা বা খরচ', 'A purchase or cost'), tr('মাল, শ্রমিক, মেশিন, ফি বা অন্য যেকোনো খরচ। তালিকায় না থাকলে নতুন খাত যোগ করুন।', 'Materials, labour, machines, fees or anything else. Add a new item if it is not in the list.')],
              [work, 'usage', PackageMinus, tr('মাল ব্যবহার', 'Material used'), tr('স্টক থেকে কতটা মাল লাগল। স্টক ও দাম সাথে দেখা যায়।', 'How much was taken from stock, with the stock and its value.')],
              [work, 'diary', NotebookPen, tr('কাজ লিখুন', 'Work done'), tr('আজ কী কাজ হলো, কতজন কাজ করলেন আর কত দূর এগোল।', 'What was done today, how many worked and how far it got.')],
              [money, 'payment', Banknote, tr('সাপ্লায়ারকে টাকা', 'Pay a supplier'), tr('বাকি টাকার কতটা দেওয়া হলো।', 'How much of what is owed was paid.')],
            ] as [boolean, 'cost' | 'usage' | 'diary' | 'payment', typeof Plus, string, string][]).filter((x) => x[0]).map(([, kind, Icon, name, text]) => (
              <li key={kind}>
                <button type="button" className="card group flex h-full w-full gap-3 text-start hover:border-accent" onClick={() => add(kind)}>
                  <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-night text-gold"><Icon size={20} aria-hidden /></span>
                  <span><b className="block font-semibold group-hover:text-accent">{name}</b><span className="text-sm text-muted">{text}</span></span>
                </button>
              </li>
            ))}
          </ul>
        </UiDialog>
      )}
      <Tabs
        value={tab} onChange={(t) => setParams({ tab: t }, { replace: true })}
        tabs={tabs}
      />
      {withPeriod && <PeriodPicker period={period} plan={plan} onChange={setPeriod} />}
      {tab === 'plan' && <Plan {...props} />}
      {tab === 'approvals' && <><Requests {...approvals} /><Bills {...approvals} /></>}
      {withPeriod && !ready && <Notice tone="bad" role="alert">{tr('শুরুর তারিখ শেষের তারিখের আগে হতে হবে।', 'The start date must be before the end date.')}</Notice>}
      {withPeriod && ready && (
        <Ready result={report}>
          {(r) => (
            <>
              {tab === 'overview' && <Overview {...props} report={r} />}
              {['money', 'stock', 'report', 'diary'].includes(tab) && (
                <Ready result={entries}>
                  {(e) => (
                    <>
                      {tab === 'diary' && <DiaryList {...props} entries={e} report={r} />}
                      {tab === 'money' && <><Costs {...props} entries={e} report={r} /><Suppliers {...props} entries={e} report={r} /></>}
                      {tab === 'stock' && <Stock {...props} entries={e} report={r} />}
                      {tab === 'report' && <Report {...props} entries={e} report={r} name={name} />}
                    </>
                  )}
                </Ready>
              )}
            </>
          )}
        </Ready>
      )}
      {dialog && <Dialogs data={data} dialog={dialog} onClose={() => setDialog(null)} />}
    </div>
  );
}

interface TabProps { data: Data; admin: boolean; canEdit: boolean; period: Period; open: (d: Dialog) => void }

function PeriodPicker({ period, plan, onChange }: { period: Period; plan: BuildPlan; onChange: (p: Period) => void }) {
  const { tr, pair } = useApp();
  const thisYear = Number(today().slice(0, 4));
  // Materials can be bought before the project starts.
  const first = Math.min(Number(plan.starts_on.slice(0, 4)), thisYear) - 1;
  const years = Array.from({ length: thisYear - first + 1 }, (_, n) => String(thisYear - n));
  return (
    <div className="no-print flex flex-wrap items-end gap-3 rounded-xl border border-line bg-surface p-3 text-sm">
      <label>
        <span className="mb-1 block font-medium">{tr('কোন সময়ের হিসাব', 'Period')}</span>
        <select
          className="input min-w-44" value={period.kind}
          onChange={(e) => {
            const kind = e.target.value;
            if (kind === 'month') onChange(monthPeriod(today().slice(0, 7)));
            else if (kind === 'year') onChange(yearPeriod(years[0]));
            else if (kind === 'all') onChange(allPeriod(today()));
            else onChange({ kind: 'custom', from: period.kind === 'all' ? plan.starts_on : period.from, to: period.to });
          }}
        >
          <option value="month">{tr('এক মাস', 'One month')}</option>
          <option value="year">{tr('এক বছর', 'One year')}</option>
          <option value="all">{tr('পুরো প্রকল্প', 'Whole project')}</option>
          <option value="custom">{tr('নিজের পছন্দের তারিখ', 'Choose dates')}</option>
        </select>
      </label>
      {period.kind === 'month' && (
        // The browser's own month box always uses the computer's language, so it could mix languages.
        <>
          <label><span className="mb-1 block font-medium">{tr('মাস', 'Month')}</span>
            <select className="input" value={period.from.slice(5, 7)} onChange={(e) => onChange(monthPeriod(`${period.from.slice(0, 4)}-${e.target.value}`))}>
              {MONTHS.map((m, n) => <option key={m[1]} value={String(n + 1).padStart(2, '0')}>{pair(m)}</option>)}
            </select>
          </label>
          <label><span className="mb-1 block font-medium">{tr('বছর', 'Year')}</span>
            <select className="input" value={period.from.slice(0, 4)} onChange={(e) => onChange(monthPeriod(`${e.target.value}-${period.from.slice(5, 7)}`))}>{years.map((y) => <option key={y}>{y}</option>)}</select>
          </label>
        </>
      )}
      {period.kind === 'year' && (
        <label><span className="mb-1 block font-medium">{tr('বছর', 'Year')}</span>
          <select className="input" value={period.from.slice(0, 4)} onChange={(e) => onChange(yearPeriod(e.target.value))}>{years.map((y) => <option key={y}>{y}</option>)}</select>
        </label>
      )}
      {period.kind === 'custom' && (
        <>
          <label><span className="mb-1 block font-medium">{tr('শুরু', 'From')}</span><input type="date" className="input" value={period.from} onChange={(e) => { if (e.target.value) onChange({ ...period, from: e.target.value }); }} /></label>
          <label><span className="mb-1 block font-medium">{tr('শেষ', 'To')}</span><input type="date" className="input" value={period.to} onChange={(e) => { if (e.target.value) onChange({ ...period, to: e.target.value }); }} /></label>
        </>
      )}
      {plan.closed_through && <span className="flex min-h-10 items-center gap-1.5 text-muted"><Lock size={15} aria-hidden />{tr(`${formatDate(plan.closed_through)} পর্যন্ত হিসাব বন্ধ`, `Closed up to ${formatDate(plan.closed_through)}`)}</span>}
    </div>
  );
}

const Tile = ({ name, value, note, bad }: { name: string; value: string; note?: string; bad?: boolean }) => (
  <div className="min-w-0 rounded-xl border border-line bg-surface p-3 sm:p-4">
    <p className="text-sm text-muted">{name}</p>
    <p className="mt-1 text-base font-bold break-words sm:text-2xl">{value}</p>
    {note && <p className={`mt-0.5 text-xs ${bad ? 'font-semibold text-bad' : 'text-muted'}`}>{note}</p>}
  </div>
);

function Tiles({ report: r, data }: { report: BuildReport; data: Data }) {
  const { tr } = useApp();
  const day = r.to < today() ? r.to : today();
  const planned = plannedProgress(data.stages, day);
  const budget = r.categories.reduce((a, c) => a + c.budget, 0);
  const due = r.suppliers.reduce((a, s) => a + Math.max(0, s.balance), 0);
  const behind = r.totals.progress + 5 < planned;
  const progress = (
    <Tile
      name={tr('কাজের অগ্রগতি', 'Work progress')} value={`${formatNumber(r.totals.progress)}%`} bad={behind}
      note={behind ? tr(`পরিকল্পনার চেয়ে পিছিয়ে (${planned}%)`, `Behind the plan (${planned}%)`) : tr(`পরিকল্পনা ${planned}%`, `Plan ${planned}%`)}
    />
  );
  if (!r.money) {
    return (
      <div className="grid grid-cols-2 gap-3">
        {progress}
        <Tile name={tr('এই সময়ের শ্রমিক', 'Workers in this period')} value={formatNumber(r.totals.person_days)} note={tr('জন-দিন', 'person-days')} />
      </div>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Tile name={tr('এই সময়ের খরচ', 'Cost in this period')} value={formatMoney(r.totals.spent)} note={tr(`পরিশোধ ${formatMoney(r.totals.paid)}`, `Paid ${formatMoney(r.totals.paid)}`)} />
      <Tile
        name={tr('এ পর্যন্ত মোট খরচ', 'Total cost so far')} value={formatMoney(r.totals.spent_all)} bad={budget > 0 && r.totals.spent_all > budget}
        note={!budget ? tr('বাজেট দেওয়া হয়নি', 'No budget yet') : r.totals.spent_all > budget
          ? tr(`বাজেটের চেয়ে ${formatMoney(r.totals.spent_all - budget)} বেশি`, `${formatMoney(r.totals.spent_all - budget)} over budget`)
          : tr(`বাজেট ${formatMoney(budget)}`, `Budget ${formatMoney(budget)}`)}
      />
      <Tile name={tr('সাপ্লায়ারের পাওনা', 'Owed to suppliers')} value={formatMoney(due)} note={[tr(`${formatDate(day)} পর্যন্ত`, `Up to ${formatDate(day)}`), r.retention > 0 && tr(`এখন আটকে রাখা ${formatMoney(r.retention)}`, `${formatMoney(r.retention)} kept back now`)].filter(Boolean).join(' · ')} />
      {progress}
    </div>
  );
}

function Budget({ report: r }: { report: BuildReport }) {
  const { tr, pair } = useApp();
  return (
    <Card title={tr('বাজেট ও খরচ', 'Budget and cost')}>
      <TableScroll>
        <table className="table min-w-[34rem]">
          <thead><tr><th>{tr('খাত', 'Category')}</th><th className="num">{tr('এই সময়ে', 'This period')}</th><th className="num">{tr('মোট খরচ', 'Total cost')}</th><th className="num">{tr('বাজেট', 'Budget')}</th><th className="num">{tr('বাকি বাজেট', 'Budget left')}</th></tr></thead>
          <tbody>
            {r.categories.map((c) => (
              <tr key={c.category}>
                <td>{pair(CATEGORIES[c.category])}</td><td className="num">{formatMoney(c.spent)}</td><td className="num">{formatMoney(c.spent_all)}</td>
                <td className="num">{c.budget ? formatMoney(c.budget) : '—'}</td>
                <td className={`num ${c.budget && c.spent_all > c.budget ? 'font-semibold text-bad' : ''}`}>{c.budget ? formatMoney(c.budget - c.spent_all) : '—'}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr>
            <td>{tr('মোট', 'Total')}</td><td className="num">{formatMoney(r.totals.spent)}</td><td className="num">{formatMoney(r.totals.spent_all)}</td>
            <td className="num">{formatMoney(r.categories.reduce((a, c) => a + c.budget, 0))}</td><td />
          </tr></tfoot>
        </table>
      </TableScroll>
    </Card>
  );
}

function StageProgress({ report: r, title }: { report: BuildReport; title: string }) {
  const { lang } = useApp();
  const day = r.to < today() ? r.to : today();
  return (
    <Card title={title}>
      <ul className="grid gap-x-8 gap-y-4 lg:grid-cols-2">
        {r.stages.map((s) => (
          <li key={s.id} className="min-w-0">
            <ProgressBar value={s.now} label={lang === 'bn' ? s.name_bn : s.name_en} planned={plannedProgress([s], day)} />
            <p className="mt-1 text-xs text-muted">{formatDate(s.starts_on)} – {formatDate(s.ends_on)}{r.money && ` · ${formatMoney(s.spent_all)}`}</p>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** `brief` shows only the chart. The report has the full table. */
function Months({ report: r, brief = false }: { report: BuildReport; brief?: boolean }) {
  const { tr } = useApp();
  if (!r.months.length || (brief && r.months.length < 2)) return null;
  return (
    <Card className="print-break-ok" title={tr('মাস অনুযায়ী খরচ', 'Cost by month')}>
      {r.months.length > 1 && <Suspense fallback={<Loading />}><MonthChart data={r.months} label={tr('মাস অনুযায়ী খরচের চার্ট', 'Chart of cost by month')} /></Suspense>}
      {!brief && <TableScroll>
        <table className="table">
          <thead><tr><th>{tr('মাস', 'Month')}</th><th className="num">{tr('খরচ', 'Cost')}</th><th className="num">{tr('পরিশোধ', 'Paid')}</th></tr></thead>
          <tbody>{r.months.map((m) => <tr key={m.month}><td>{m.month.slice(5, 7)}/{m.month.slice(0, 4)}</td><td className="num">{formatMoney(m.spent)}</td><td className="num">{formatMoney(m.paid)}</td></tr>)}</tbody>
        </table>
      </TableScroll>}
    </Card>
  );
}

function Overview({ report: r, data, open, admin, canEdit }: TabProps & { report: BuildReport }) {
  const { tr, pair } = useApp();
  const next = Object.keys(GATES).find((g) => !data.gates.some((x) => x.gate === g));
  const over = r.items.filter((x) => x.planned !== null && x.bought_all > x.planned);
  const names = useNames(data);
  return (
    <>
      <Tiles report={r} data={data} />
      {next && (
        <Notice tone="warn">
          {tr('পরের যে ধাপে সই লাগবে', 'Next step to be signed')}: <b className="font-semibold">{pair(GATES[next])}</b>{' '}
          {admin && canEdit && <button type="button" className="ml-2 font-semibold text-accent underline" onClick={() => open({ kind: 'gate', gate: next })}>{tr('সইয়ের রেকর্ড দিন', 'Record it')}</button>}
        </Notice>
      )}
      {over.length > 0 && <Notice tone="warn">{tr('পরিকল্পনার চেয়ে বেশি কেনা হয়েছে', 'Bought more than planned')}: {over.map((x) => names.item(x.key)).join(', ')}</Notice>}
      {r.money && <Budget report={r} />}
      <Months report={r} brief />
      <StageProgress report={r} title={tr('কাজের পর্যায়', 'Stages of work')} />
    </>
  );
}

/** A button that corrects an entry, or a label if it has already been corrected. */
function Correct({ entry, kind, name, admin, canEdit, open }: {
  entry: { id: string; reverses: string | null; reversed: boolean }; kind: 'cost' | 'usage' | 'payment'; name: string;
} & Pick<TabProps, 'admin' | 'canEdit' | 'open'>) {
  const { tr } = useApp();
  if (entry.reverses) return <Badge tone="warn">{tr('সংশোধন', 'Correction')}</Badge>;
  if (entry.reversed) return <Badge>{tr('বাতিল', 'Reversed')}</Badge>;
  return admin && canEdit ? <IconButton icon={Undo2} label={tr(`${name}: ভুল সংশোধন করুন`, `${name}: correct this`)} onClick={() => open({ kind: 'reverse', entry: kind, id: entry.id, name })} /> : null;
}

/** The files attached to the entries on screen, such as receipts. */
function useFiles(kind: string) {
  return useData(`files-${kind}`, (b) => b.select<FileRow>('files', { eq: { kind }, order: 'created_at' })).data ?? [];
}

function Costs({ entries, data, report: r, ...rest }: TabProps & { entries: Entries; report: BuildReport }) {
  const { tr } = useApp();
  const names = useNames(data);
  const receipts = useFiles('build_receipt');
  return (
    <Card title={tr('কেনাকাটা ও খরচ', 'Purchases and costs')} subtitle={tr(`${entries.costs.length}টি এন্ট্রি · মোট ${formatMoney(r.totals.spent)}`, `${entries.costs.length} entries · ${formatMoney(r.totals.spent)} in total`)}>
      {!entries.costs.length && <Empty>{tr('এই সময়ে কোনো খরচ নেই।', 'There are no costs in this period.')}</Empty>}
      {entries.costs.length > 0 && (
        <TableScroll>
          <table className="table min-w-[56rem]">
            <thead><tr>
              <th>{tr('তারিখ', 'Date')}</th><th>{tr('কী বাবদ', 'Item')}</th><th className="num">{tr('পরিমাণ', 'Quantity')}</th><th className="num">{tr('দর', 'Rate')}</th>
              <th className="num">{tr('টাকা', 'Amount')}</th><th>{tr('সাপ্লায়ার ও চালান', 'Supplier and invoice')}</th><th>{tr('রসিদ', 'Receipt')}</th><th><span className="sr-only">{tr('সংশোধন', 'Correct')}</span></th>
            </tr></thead>
            <tbody>
              {entries.costs.map((c) => (
                <tr key={c.id} className={c.reversed || c.reverses ? 'text-muted' : ''}>
                  <td className="whitespace-nowrap">{formatDate(c.day)}<span className="block text-xs text-muted">{c.ref_no}</span></td>
                  <td><b className="font-medium">{names.item(c.item_key)}</b><span className="block text-xs text-muted">{[names.stage(c.stage_id), c.note].filter(Boolean).join(' · ')}</span></td>
                  <td className="num whitespace-nowrap">{formatQuantity(c.quantity)} {names.unit(c.item_key)}</td><td className="num">{formatMoney(c.unit_price)}</td>
                  <td className="num font-semibold">{formatMoney(c.amount)}</td>
                  <td>{names.supplier(c.supplier_id) || tr('তখনই পরিশোধ', 'Paid at once')}<span className="block text-xs text-muted">{c.invoice_no}</span></td>
                  <td>
                    {receipts.filter((f) => f.ref_id === c.id).map((f) => <FileButton key={f.id} id={f.id} name={f.name} />)}
                    {rest.canEdit && !c.reverses && <UploadButton kind="build_receipt" refId={c.id} label={tr('যোগ করুন', 'Add')} />}
                  </td>
                  <td>{c.item_key === 'contract_work' && !c.reverses && !c.reversed ? null : <Correct entry={c} kind="cost" name={c.ref_no} {...rest} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
    </Card>
  );
}

/** Material bought, used and left. This is the same in the stock list and the reports. */
function MaterialTable({ report: r, full = false }: { report: BuildReport; full?: boolean }) {
  const { tr, lang } = useApp();
  const rows = r.items.filter((x) => x.category === 'material');
  if (!rows.length) return <Empty>{tr('এখনো কোনো মালামাল কেনা হয়নি।', 'No materials have been bought yet.')}</Empty>;
  return (
    <TableScroll>
      <table className="table min-w-[52rem]">
        <thead><tr>
          <th>{tr('মালামাল', 'Material')}</th><th>{tr('একক', 'Unit')}</th><th className="num">{tr('শুরুর স্টক', 'Opening')}</th><th className="num">{tr('কেনা', 'Bought')}</th>
          <th className="num">{tr('ব্যবহার', 'Used')}</th><th className="num">{tr('শেষ স্টক', 'In stock')}</th>{r.money && <><th className="num">{tr('গড় দর', 'Average rate')}</th><th className="num">{tr('খরচ', 'Cost')}</th></>}
          {full && <><th className="num">{tr('পরিকল্পনা', 'Planned')}</th><th className="num">{tr('এ পর্যন্ত ব্যবহার', 'Used so far')}</th></>}
        </tr></thead>
        <tbody>
          {rows.map((x) => (
            <tr key={x.key}>
              <td className="font-medium">{lang === 'bn' ? x.label_bn : x.label_en}</td><td>{lang === 'bn' ? x.unit_bn : x.unit_en}</td>
              <td className="num">{formatQuantity(x.opening)}</td><td className="num">{formatQuantity(x.bought)}</td><td className="num">{formatQuantity(x.used)}</td>
              <td className="num font-semibold">{formatQuantity(x.closing)}</td>{r.money && <><td className="num">{x.bought > 0 ? formatMoney(x.cost / x.bought) : '—'}</td><td className="num">{formatMoney(x.cost)}</td></>}
              {full && <><td className="num">{x.planned === null ? '—' : formatQuantity(x.planned)}</td><td className={`num ${x.planned !== null && x.used_all > x.planned ? 'font-semibold text-bad' : ''}`}>{formatQuantity(x.used_all)}</td></>}
            </tr>
          ))}
        </tbody>
        {r.money && <tfoot><tr><td colSpan={7}>{tr('মোট', 'Total')}</td><td className="num">{formatMoney(rows.reduce((a, x) => a + x.cost, 0))}</td>{full && <td colSpan={2} />}</tr></tfoot>}
      </table>
    </TableScroll>
  );
}

function Stock({ entries, data, report: r, ...rest }: TabProps & { entries: Entries; report: BuildReport }) {
  const { tr } = useApp();
  const names = useNames(data);
  return (
    <>
      <Card title={tr('মালের স্টক', 'Material stock')}><MaterialTable report={r} full /></Card>
      <Card title={tr('কোথায় ব্যবহার হয়েছে', 'Where it was used')}>
        {!entries.usage.length && <Empty>{tr('এই সময়ে কোনো মাল ব্যবহার হয়নি।', 'No materials were used in this period.')}</Empty>}
        <ul className="divide-y divide-line">
          {entries.usage.map((u) => (
            <li key={u.id} className={`flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-sm ${u.reversed || u.reverses ? 'text-muted' : ''}`}>
              <span className="w-24">{formatDate(u.day)}</span>
              <span className="min-w-0 flex-1 basis-48"><b className="font-medium">{names.item(u.item_key)}</b><span className="block text-xs text-muted">{[names.stage(u.stage_id), u.note].filter(Boolean).join(' · ')}</span></span>
              <b className="font-semibold">{formatQuantity(u.quantity)} {names.unit(u.item_key)}</b>
              <Correct entry={u} kind="usage" name={`${names.item(u.item_key)} ${formatDate(u.day)}`} {...rest} />
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}

/**
 * Everything that happened on each day, newest first: the work done and how many worked, the material taken from the
 * stock, what was bought and what was paid to suppliers, with the day's totals. Corrected entries and their corrections
 * cancel out, so they are left out.
 */
function DiaryList({ report: r, entries: e, data, admin, canEdit, open }: TabProps & { report: BuildReport; entries: Entries }) {
  const { tr, lang } = useApp();
  const names = useNames(data);
  const photos = useFiles('build_photo');
  const closed = data.plan.closed_through;
  const live = <T extends { reverses: string | null; reversed: boolean }>(list: T[]) => list.filter((x) => !x.reverses && !x.reversed);
  const costs = live(e.costs);
  const usage = live(e.usage);
  const payments = live(e.payments);
  const days = [...new Set([...r.diary.map((d) => d.day), ...costs.map((c) => c.day), ...usage.map((u) => u.day), ...payments.map((x) => x.day)])].sort().reverse();
  return (
    <Card title={tr('দৈনিক হিসাব', 'Daily record')} subtitle={tr(`${days.length} দিনের হিসাব`, `${days.length} ${days.length === 1 ? 'day' : 'days'}`)}>
      {!days.length && <Empty>{tr('এই সময়ে কিছু লেখা হয়নি।', 'Nothing was recorded in this period.')}</Empty>}
      <ol className="space-y-4">
        {days.map((day) => {
          const work = r.diary.filter((d) => d.day === day);
          const used = usage.filter((u) => u.day === day);
          const bought = costs.filter((c) => c.day === day);
          const paid = payments.filter((x) => x.day === day);
          const workers = work.reduce((a, d) => a + (d.workers ?? 0), 0);
          const spent = bought.reduce((a, c) => a + c.amount, 0);
          const out = paid.reduce((a, x) => a + x.amount, 0);
          return (
            <li key={day} className="rounded-xl border border-line p-4 text-sm">
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <h3 className="font-semibold">{formatDate(day)}</h3>
                {workers > 0 && <span className="text-muted">{tr(`${workers} জন কাজ করেছেন`, `${workers} worked`)}</span>}
                {r.money && spent !== 0 && <span className="text-muted">{tr(`খরচ ${formatMoney(spent)}`, `Spent ${formatMoney(spent)}`)}</span>}
                {r.money && out !== 0 && <span className="text-muted">{tr(`সাপ্লায়ারকে ${formatMoney(out)}`, `Paid to suppliers ${formatMoney(out)}`)}</span>}
              </div>
              {work.map((d) => (
                <div key={d.id} className="mt-3 border-t border-line pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <b className="font-medium">{tr('কাজ', 'Work')}</b>
                    {d.stage_id && <Badge tone="accent">{names.stage(d.stage_id)}</Badge>}
                    {d.progress !== null && <Badge tone="good">{d.progress}%</Badge>}
                    {d.workers !== null && <span className="text-muted">{tr(`${d.workers} জন`, `${d.workers} workers`)}</span>}
                    {admin && canEdit && !(closed && d.day <= closed) && <span className="ml-auto"><IconButton icon={Undo2} label={tr(`${formatDate(d.day)}: বাতিল করুন`, `${formatDate(d.day)}: cancel`)} onClick={() => open({ kind: 'reverse', entry: 'diary', id: d.id, name: formatDate(d.day) })} /></span>}
                  </div>
                  <p className="mt-1 whitespace-pre-line">{lang === 'en' ? d.body_en || d.body : d.body}</p>
                  <div className="no-print mt-2 flex flex-wrap items-center gap-3">
                    {photos.filter((f) => f.ref_id === d.id).map((f, n) => <FileButton key={f.id} id={f.id} name={tr(`ছবি ${n + 1}`, `Photo ${n + 1}`)} />)}
                    {canEdit && <UploadButton kind="build_photo" refId={d.id} label={tr('ছবি যোগ করুন', 'Add photo')} imagesOnly />}
                  </div>
                </div>
              ))}
              {used.length > 0 && (
                <div className="mt-3 border-t border-line pt-3">
                  <b className="font-medium">{tr('মাল ব্যবহার', 'Material used')}</b>
                  <ul className="mt-1 space-y-0.5">
                    {used.map((u) => <li key={u.id}>{names.item(u.item_key)}: {formatQuantity(u.quantity)} {names.unit(u.item_key)}<span className="text-muted">{[names.stage(u.stage_id), u.note].filter(Boolean).map((x) => ` · ${x}`).join('')}</span></li>)}
                  </ul>
                </div>
              )}
              {r.money && bought.length > 0 && (
                <div className="mt-3 border-t border-line pt-3">
                  <b className="font-medium">{tr('কেনাকাটা ও খরচ', 'Purchases and costs')}</b>
                  <ul className="mt-1 space-y-0.5">
                    {bought.map((c) => (
                      <li key={c.id} className="flex flex-wrap justify-between gap-x-4">
                        <span>{names.item(c.item_key)}: {formatQuantity(c.quantity)} {names.unit(c.item_key)}<span className="text-muted"> · {names.supplier(c.supplier_id) || tr('তখনই পরিশোধ', 'Paid at once')}</span></span>
                        <span className="tabular-nums">{formatMoney(c.amount)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {r.money && paid.length > 0 && (
                <div className="mt-3 border-t border-line pt-3">
                  <b className="font-medium">{tr('সাপ্লায়ারকে টাকা', 'Paid to suppliers')}</b>
                  <ul className="mt-1 space-y-0.5">
                    {paid.map((x) => <li key={x.id} className="flex flex-wrap justify-between gap-x-4"><span>{names.supplier(x.supplier_id)}</span><span className="tabular-nums">{formatMoney(x.amount)}</span></li>)}
                  </ul>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

function SupplierTable({ report: r }: { report: BuildReport }) {
  const { tr, lang } = useApp();
  if (!r.suppliers.length) return <Empty>{tr('কোনো সাপ্লায়ারের হিসাব নেই।', 'There are no supplier accounts.')}</Empty>;
  return (
    <TableScroll>
      <table className="table min-w-[38rem]">
        <thead><tr><th>{tr('সাপ্লায়ার', 'Supplier')}</th><th className="num">{tr('আগের পাওনা', 'Owed before')}</th><th className="num">{tr('নতুন বিল', 'New bills')}</th><th className="num">{tr('পরিশোধ', 'Paid')}</th><th className="num">{tr('এখন পাওনা', 'Owed now')}</th></tr></thead>
        <tbody>
          {r.suppliers.map((s) => (
            <tr key={s.id}>
              <td className="font-medium">{lang === 'en' ? s.name_en || s.name : s.name}</td><td className="num">{formatMoney(s.opening)}</td><td className="num">{formatMoney(s.bills)}</td><td className="num">{formatMoney(s.paid)}</td>
              <td className="num font-semibold">{s.balance < 0 ? tr(`অগ্রিম ${formatMoney(-s.balance)}`, `${formatMoney(-s.balance)} in advance`) : formatMoney(s.balance)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}

function Suppliers({ entries, data, report: r, ...rest }: TabProps & { entries: Entries; report: BuildReport }) {
  const { tr, pair } = useApp();
  const names = useNames(data);
  return (
    <>
      <Card title={tr('কার কত পাওনা', 'Supplier accounts')} action={rest.canEdit && <button type="button" className="btn" onClick={() => rest.open({ kind: 'supplier', supplier: null })}>{tr('নতুন সাপ্লায়ার', 'New supplier')}</button>}>
        <SupplierTable report={r} />
      </Card>
      <Card title={tr('টাকা দেওয়ার রেকর্ড', 'Payments made')}>
        {!entries.payments.length && <Empty>{tr('এই সময়ে কোনো টাকা দেওয়া হয়নি।', 'No payments were made in this period.')}</Empty>}
        <ul className="divide-y divide-line">
          {entries.payments.map((p) => (
            <li key={p.id} className={`flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-sm ${p.reversed || p.reverses ? 'text-muted' : ''}`}>
              <span className="w-24">{formatDate(p.day)}</span>
              <span className="min-w-0 flex-1 basis-48"><b className="font-medium">{names.supplier(p.supplier_id)}</b><span className="block text-xs text-muted">{[pair(PAID_BY[p.paid_by]), p.reference, p.note].filter(Boolean).join(' · ')}</span></span>
              <b className="font-semibold">{formatMoney(p.amount)}</b>
              <Correct entry={p} kind="payment" name={`${names.supplier(p.supplier_id)} ${formatDate(p.day)}`} {...rest} />
            </li>
          ))}
        </ul>
      </Card>
      {rest.admin && rest.canEdit && data.suppliers.length > 0 && (
        <Card title={tr('সাপ্লায়ারের তালিকা', 'All suppliers')} subtitle={tr('সব প্রকল্পে এই একই তালিকা', 'Shared by every project')}>
          <ul className="divide-y divide-line">
            {data.suppliers.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 py-2 text-sm">{names.supplier(s.id)}
                <IconButton icon={Pencil} label={tr(`${names.supplier(s.id)}: নাম বদলান`, `${names.supplier(s.id)}: rename`)} onClick={() => rest.open({ kind: 'supplier', supplier: s })} />
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

function Plan({ data, admin, canEdit, open }: TabProps) {
  const { tr, pair, lang, typed } = useApp();
  const { plan, stages, gates, team, staff } = data;
  const names = useNames(data);
  const edit = admin && canEdit;
  const order = Object.keys(GATES);
  const next = order.find((g) => !gates.some((x) => x.gate === g));
  const planned = Object.entries(plan.planned);
  const button = (kind: 'plan' | 'planned' | 'team' | 'limit', label: string) => edit && <button type="button" className="btn" onClick={() => open({ kind })}><Pencil size={16} aria-hidden />{label}</button>;
  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <Card title={tr('নির্মাণের 10 ধাপ', 'The 10 steps')} subtitle={tr('কোনো ধাপ বাদ দেওয়া যায় না, সইয়ের রেকর্ডও বদলানো যায় না', 'No step can be skipped, and a signed step cannot be changed')}>
        <ol className="space-y-1">
          {order.map((g, n) => {
            const s = gates.find((x) => x.gate === g);
            return (
              <li key={g} className={`flex items-start gap-3 rounded-lg p-2.5 text-sm ${g === next ? 'bg-accent-soft' : ''}`}>
                {s ? <CheckCircle2 size={20} className="shrink-0 text-good" aria-label={tr('সই হয়েছে', 'Signed')} /> : <Circle size={20} className="shrink-0 text-muted" aria-label={tr('সই হয়নি', 'Not signed')} />}
                <span className="min-w-0 flex-1">
                  <b className="font-medium">{n + 1}. {pair(GATES[g])}</b>
                  {s && <span className="block text-xs text-muted">{[formatDate(s.signed_on), s.signed_by, s.signed_role, s.license_no, s.note].filter(Boolean).join(' · ')}</span>}
                  {s?.design && (
                    <span className="mt-1 block text-xs">
                      {tr(`নকশা: ${s.design.pile_count}টি ${s.design.pile_type === 'bored' ? 'বোরড' : 'প্রিকাস্ট'} পাইল, ব্যাস ${s.design.diameter_m} মিটার, দৈর্ঘ্য ${s.design.length_m} মিটার · লোড টেস্ট ${s.design.load_test === 'required' ? 'লাগবে' : 'লাগবে না'}`,
                        `Design: ${s.design.pile_count} ${s.design.pile_type} piles, ${s.design.diameter_m} m wide, ${s.design.length_m} m long · load test ${s.design.load_test === 'required' ? 'needed' : 'not needed'}`)}
                      {s.design.load_test_reason && ` (${s.design.load_test_reason})`}
                    </span>
                  )}
                </span>
                {g === next && edit && <button type="button" className="btn btn-primary" onClick={() => open({ kind: 'gate', gate: g })}>{tr('সইয়ের রেকর্ড', 'Record sign-off')}</button>}
              </li>
            );
          })}
        </ol>
      </Card>
      <div className="min-w-0 space-y-5">
        <Card title={plan.money ? tr('সময়, অবস্থা ও বাজেট', 'Dates, status and budget') : tr('সময় ও অবস্থা', 'Dates and status')} action={button('plan', tr('বদলান', 'Edit'))}>
          <dl className="divide-y divide-line text-sm">
            {[[tr('সময়', 'Dates'), `${formatDate(plan.starts_on)} – ${formatDate(plan.ends_on)}`], [tr('অবস্থা', 'Status'), pair(BUILD_STATUS[plan.status])],
              ...(plan.money ? Object.keys(CATEGORIES) as Category[] : []).map((c) => [pair(CATEGORIES[c]), plan.budget[c] ? formatMoney(plan.budget[c]) : '—'])].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 py-2"><dt className="text-muted">{k}</dt><dd className="text-end font-medium">{v}</dd></div>
            ))}
          </dl>
        </Card>
        <Card title={tr('কত মাল লাগার কথা', 'Planned materials')} action={button('planned', tr('বদলান', 'Edit'))}>
          {!planned.length && <Empty>{tr('এখনো দেওয়া হয়নি। এস্টিমেট থেকেও আনা যায়।', 'Nothing yet. You can also copy them from an estimate.')}</Empty>}
          <dl className="divide-y divide-line text-sm">
            {planned.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2"><dt className="text-muted">{names.item(k)}</dt><dd className="font-medium">{formatQuantity(v)} {names.unit(k)}</dd></div>)}
          </dl>
        </Card>
        {plan.money && (
          <Card title={tr('অনুমোদন ছাড়া কেনার সীমা', 'Limit for buying without approval')} action={button('limit', tr('বদলান', 'Edit'))}>
            <p className="text-sm">{plan.approval_limit === null ? tr('কোনো সীমা নেই, স্টাফ যেকোনো দামে কিনতে পারেন', 'No limit, so staff can buy at any price')
              : plan.approval_limit === 0 ? tr('স্টাফের সব কেনায় আগে অনুমোদন লাগবে', 'Every purchase by staff needs approval first')
                : tr(`একটি জিনিস 7 দিনে মোট ${formatMoney(plan.approval_limit)}-এর বেশি কিনতে আগে অনুমোদন লাগবে`, `Staff need approval to buy more than ${formatMoney(plan.approval_limit)} of one item within 7 days`)}</p>
            <p className="mt-1 text-xs text-muted">{tr('শ্রমিক, সরকারি ফি ও অ্যাডমিনের কেনায় এই সীমা নেই।', 'This does not cover labour, government fees or purchases by admins.')}</p>
          </Card>
        )}
        {admin && staff.some((u) => u.active && u.role === 'staff') && (
          <Card title={tr('এই প্রকল্পের স্টাফ', 'Staff on this project')} subtitle={tr('শুধু এঁরা এই প্রকল্প দেখতে পারেন, দায়িত্ব অনুযায়ী', 'Only they can see this project, as their duty allows')} action={button('team', tr('বদলান', 'Edit'))}>
            {team.length ? <ul className="space-y-2 text-sm">{team.map((t) => <li key={t.user_id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-sunken px-3 py-2"><Users size={15} aria-hidden /><b className="font-medium">{typed(staff.find((x) => x.id === t.user_id)?.full_name) || '—'}</b><span className="text-muted">{pair(DUTIES[t.duty])}</span></li>)}</ul>
              : <Empty>{tr('কাউকে দেওয়া হয়নি।', 'Nobody has been added.')}</Empty>}
          </Card>
        )}
      </div>
      <Card
        className="lg:col-span-2" title={tr('কাজের পর্যায়', 'Stages of work')} subtitle={tr('পুরো কাজের অগ্রগতিতে কোন পর্যায়ের ভাগ কত', 'How much each stage counts towards overall progress')}
        action={edit && !plan.closed_through && <button type="button" className="btn" onClick={() => open({ kind: 'stage', stage: null })}>{tr('নতুন পর্যায়', 'New stage')}</button>}
      >
        <TableScroll>
          <table className="table min-w-[42rem]">
            <thead><tr><th>{tr('পর্যায়', 'Stage')}</th><th>{tr('সময়', 'Dates')}</th><th>{tr('আগে যে ধাপে সই লাগবে', 'Step needed first')}</th><th className="num">{tr('ভাগ', 'Share')}</th>{edit && <th><span className="sr-only">{tr('বদলান', 'Edit')}</span></th>}</tr></thead>
            <tbody>
              {stages.map((s) => (
                <tr key={s.id}>
                  <td className="font-medium">{lang === 'bn' ? s.name_bn : s.name_en}</td><td>{formatDate(s.starts_on)} – {formatDate(s.ends_on)}</td><td>{pair(GATES[s.needs_gate])}</td><td className="num">{s.weight}</td>
                  {edit && <td><IconButton icon={Pencil} label={tr(`${s.name_bn}: বদলান`, `${s.name_en}: edit`)} onClick={() => open({ kind: 'stage', stage: s })} /></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </Card>
    </div>
  );
}

function Report({ report: r, entries, data, admin, canEdit, open, period, name }: TabProps & { report: BuildReport; entries: Entries; name: string }) {
  const { tr, pair, lang } = useApp();
  const names = useNames(data);
  const other = r.items.filter((x) => x.category !== 'material' && x.bought_all !== 0);
  const title = { month: tr('মাসিক রিপোর্ট', 'Monthly report'), year: tr('বার্ষিক রিপোর্ট', 'Yearly report'), custom: tr('নির্দিষ্ট সময়ের রিপোর্ট', 'Report for chosen dates'),
    all: data.plan.status === 'finished' ? tr('চূড়ান্ত রিপোর্ট', 'Final report') : tr('পুরো প্রকল্পের রিপোর্ট', 'Whole project report') }[period.kind];
  const to = r.to < today() ? r.to : today();
  const days = period.kind === 'all' ? tr(`${formatDate(to)} পর্যন্ত`, `Up to ${formatDate(to)}`) : `${formatDate(r.from)} – ${formatDate(r.to)}`;
  const closed = Boolean(data.plan.closed_through && r.to <= data.plan.closed_through);
  const canClose = admin && canEdit && period.kind === 'month' && !closed && r.to < today();
  const summaryCsv = () => downloadCsv([
    [title, name, days], [],
    [tr('খাত', 'Category'), tr('নাম', 'Item'), tr('একক', 'Unit'), tr('শুরুর স্টক', 'Opening'), tr('কেনা', 'Bought'), tr('ব্যবহার', 'Used'), tr('শেষ স্টক', 'In stock'), tr('পরিকল্পনা', 'Planned'), tr('এ পর্যন্ত কেনা', 'Bought so far'), tr('এ পর্যন্ত ব্যবহার', 'Used so far'),
      ...(r.money ? [tr('খরচ', 'Cost'), tr('এ পর্যন্ত খরচ', 'Cost so far')] : [])],
    ...r.items.map((x) => {
      const material = x.category === 'material';
      return [pair(CATEGORIES[x.category]), lang === 'bn' ? x.label_bn : x.label_en, lang === 'bn' ? x.unit_bn : x.unit_en, material ? x.opening : '', x.bought,
        material ? x.used : '', material ? x.closing : '', x.planned ?? '', x.bought_all, material ? x.used_all : '', ...(r.money ? [x.cost, x.cost_all] : [])];
    }),
    ...(r.money ? [[tr('মোট', 'Total'), '', '', '', '', '', '', '', '', '', r.totals.spent, r.totals.spent_all]] : []),
  ], 'construction-summary');
  const entriesCsv = () => downloadCsv([
    [tr('ধরন', 'Type'), tr('তারিখ', 'Date'), tr('নম্বর', 'Number'), tr('নাম', 'Name'), tr('পরিমাণ', 'Quantity'), tr('একক', 'Unit'), tr('দর', 'Rate'), tr('টাকা', 'Amount'), tr('পর্যায়', 'Stage'), tr('সাপ্লায়ার', 'Supplier'), tr('চালান বা লেনদেন নম্বর', 'Invoice or reference'), tr('নোট', 'Note')],
    ...entries.costs.map((c) => [tr('খরচ', 'Cost'), c.day, c.ref_no, names.item(c.item_key), c.quantity, names.unit(c.item_key), c.unit_price, c.amount, names.stage(c.stage_id), names.supplier(c.supplier_id), c.invoice_no, c.note]),
    ...entries.usage.map((u) => [tr('ব্যবহার', 'Use'), u.day, '', names.item(u.item_key), u.quantity, names.unit(u.item_key), '', '', names.stage(u.stage_id), '', '', u.note]),
    ...entries.payments.map((p) => [tr('পরিশোধ', 'Payment'), p.day, '', pair(PAID_BY[p.paid_by]), '', '', '', p.amount, '', names.supplier(p.supplier_id), p.reference, p.note]),
  ], 'construction-entries');
  const section = (heading: string, children: ReactNode, className = '') => <Card title={heading} className={`print-break-ok ${className}`}>{children}</Card>;
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">{title}</h2>
          <p className="text-sm text-muted">{days} {closed && <Badge tone="good">{tr('হিসাব বন্ধ, আর বদলাবে না', 'Closed, so it cannot change')}</Badge>}</p>
        </div>
        <div className="no-print flex flex-wrap gap-2">
          {canClose && <button type="button" className="btn" onClick={() => open({ kind: 'close' })}><Lock size={16} aria-hidden />{tr('মাসের হিসাব বন্ধ করুন', 'Close this month')}</button>}
          <button type="button" className="btn" onClick={summaryCsv}><FileSpreadsheet size={16} aria-hidden />{tr('সারসংক্ষেপ CSV', 'Summary CSV')}</button>
          <button type="button" className="btn" onClick={entriesCsv}><FileSpreadsheet size={16} aria-hidden />{tr('সব এন্ট্রি CSV', 'All entries CSV')}</button>
          <button type="button" className="btn btn-primary" onClick={() => window.print()}><Printer size={16} aria-hidden />{tr('PDF / প্রিন্ট', 'PDF / Print')}</button>
        </div>
      </header>
      <Tiles report={r} data={data} />
      {section(tr('কোন মাল কত লেগেছে', 'Materials'), <MaterialTable report={r} full />)}
      {other.length > 0 && section(tr('শ্রমিক ও অন্যান্য খরচ', 'Labour and other costs'), (
        <TableScroll>
          <table className="table min-w-[40rem]">
            <thead><tr><th>{tr('খাত', 'Category')}</th><th>{tr('নাম', 'Item')}</th><th className="num">{tr('পরিমাণ', 'Quantity')}</th><th className="num">{tr('এই সময়ে খরচ', 'Cost this period')}</th><th className="num">{tr('মোট খরচ', 'Total cost')}</th></tr></thead>
            <tbody>
              {other.map((x) => (
                <tr key={x.key}><td>{pair(CATEGORIES[x.category])}</td><td className="font-medium">{lang === 'bn' ? x.label_bn : x.label_en}</td>
                  <td className="num">{formatQuantity(x.bought)} {lang === 'bn' ? x.unit_bn : x.unit_en}</td><td className="num">{formatMoney(x.cost)}</td><td className="num">{formatMoney(x.cost_all)}</td></tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      ))}
      {r.money && <Budget report={r} />}
      {section(tr('কাজের অগ্রগতি', 'Work progress'), (
        <TableScroll>
          <table className="table min-w-[34rem]">
            <thead><tr><th>{tr('পর্যায়', 'Stage')}</th><th className="num">{tr('শুরুতে', 'At the start')}</th><th className="num">{tr('শেষে', 'At the end')}</th>{r.money && <><th className="num">{tr('এই সময়ে খরচ', 'Cost this period')}</th><th className="num">{tr('মোট খরচ', 'Total cost')}</th></>}</tr></thead>
            <tbody>
              {r.stages.map((s) => <tr key={s.id}><td className="font-medium">{lang === 'bn' ? s.name_bn : s.name_en}</td><td className="num">{s.before}%</td><td className="num font-semibold">{s.now}%</td>{r.money && <><td className="num">{formatMoney(s.spent)}</td><td className="num">{formatMoney(s.spent_all)}</td></>}</tr>)}
            </tbody>
            <tfoot><tr><td>{tr('পুরো প্রকল্প', 'Whole project')}</td><td className="num">{r.totals.progress_before}%</td><td className="num">{r.totals.progress}%</td>{r.money && <><td /><td /></>}</tr></tfoot>
          </table>
        </TableScroll>
      ))}
      {r.money && section(tr('সাপ্লায়ারের হিসাব', 'Supplier accounts'), <SupplierTable report={r} />)}
      <Months report={r} />
      {r.diary.length > 0 && section(tr('কী কী কাজ হয়েছে', 'Work done'), (
        <ul className="divide-y divide-line text-sm">
          {r.diary.map((d) => (
            <li key={d.id} className="grid gap-x-4 py-2 sm:grid-cols-[7rem_minmax(0,1fr)]">
              <span>{formatDate(d.day)}</span>
              <span><b className="font-medium">{[names.stage(d.stage_id), d.progress !== null && `${d.progress}%`].filter(Boolean).join(' · ')}</b> {lang === 'en' ? d.body_en || d.body : d.body}</span>
            </li>
          ))}
        </ul>
      ))}
      <div className="print-only"><div className="mt-16 grid grid-cols-2 gap-16 text-sm">
        <p className="border-t border-ink pt-1">{tr('প্রস্তুতকারী: নাম, সই ও তারিখ', 'Prepared by: name, signature and date')}</p>
        <p className="border-t border-ink pt-1">{tr('অনুমোদনকারী: নাম, সই ও তারিখ', 'Approved by: name, signature and date')}</p>
      </div></div>
    </div>
  );
}

/** What is in stock on the chosen day, and what the material being used is worth at its average price. */
function StockPreview({ project, start, day, item, quantity, unit }: { project: string; start: string; day: unknown; item: unknown; quantity: unknown; unit: string }) {
  const { tr } = useApp();
  const to = typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : '';
  const result = useData(to && to >= start ? `stock-${project}-${to}` : null, (b) => b.rpc<BuildReport>('build_report', { p_project: project, p_from: start, p_to: to }));
  if (!item || !result.data) return null;
  const row = result.data.items.find((x) => x.key === item);
  if (!row) return null;
  const qty = parseNumber(quantity) ?? 0;
  const average = row.bought_all > 0 ? row.cost_all / row.bought_all : null;
  return (
    <div className="grid gap-2 rounded-xl bg-sunken p-3 text-sm sm:grid-cols-3">
      <p><span className="block text-muted">{tr('এই তারিখে স্টকে আছে', 'In stock on this day')}</span><b className={qty > row.closing ? 'text-bad' : ''}>{formatNumber(row.closing)} {unit}</b></p>
      {result.data.money && average !== null && <p><span className="block text-muted">{tr('গড় কেনা দর', 'Average price paid')}</span><b>{formatMoney(average)}</b></p>}
      {result.data.money && average !== null && qty > 0 && <p><span className="block text-muted">{tr('এই মালের দাম', 'Value of this material')}</span><b>{formatMoney(Math.round(qty * average))}</b></p>}
      {qty > row.closing && <p className="text-bad sm:col-span-3">{tr('স্টকে এত মাল নেই। আগে কেনাকাটা যোগ করুন।', 'There is not this much in stock. Add the purchase first.')}</p>}
    </div>
  );
}

function Dialogs({ data, dialog, onClose }: { data: Data; dialog: Dialog; onClose: () => void }) {
  const { backend, tr, pair, lang, typed } = useApp();
  const { project, plan, stages, items, suppliers } = data;
  const names = useNames(data);
  const id = project.id;
  const codes = { ...Object.fromEntries(Object.keys(GATES).map((g) => [g, pair(GATES[g])])), ...Object.fromEntries(items.map((i) => [i.key, names.item(i.key)])) };
  const call = (name: string, args: Record<string, unknown>) => backend.rpc(name, args);
  const need = (v: Values, ...keys: string[]) => { if (keys.some((k) => v[k] === undefined || v[k] === null || String(v[k]).trim() === '')) throw new BackendError('fill_required'); };
  const itemOptions = (list: BuildItem[]) => list.map((i) => ({ value: i.key, label: `${names.item(i.key)} (${names.unit(i.key)})` }));
  const isWork = (v: Values) => ['labour', 'equipment'].includes(items.find((i) => i.key === v.item)?.category ?? '');
  const day: Field = { name: 'day', label: tr('তারিখ', 'Date'), type: 'date', required: true };
  const stageField: Field = { name: 'stage', label: tr('কাজের পর্যায়', 'Stage of work'), type: 'select', options: stages.map((s) => ({ value: s.id, label: names.stage(s.id) })) };
  const supplierField: Field = { name: 'supplier', label: tr('সাপ্লায়ার', 'Supplier'), type: 'select', options: suppliers.filter((s) => s.active).map((s) => ({ value: s.id, label: names.supplier(s.id) })) };
  const paidBy: Field = { name: 'paid_by', label: tr('কীভাবে দেওয়া হয়েছে', 'Paid by'), type: 'select', options: Object.keys(PAID_BY).map((value) => ({ value, label: pair(PAID_BY[value]) })) };
  const note: Field = { name: 'note', label: tr('নোট', 'Note'), full: true };

  switch (dialog.kind) {
    case 'cost':
      return (
        <FormDialog
          names={codes}
          title={tr('কেনাকাটা বা খরচ', 'Add a cost')} initial={{ day: today(), paid_by: 'cash' }} onClose={onClose}
          fields={[
            day,
            { name: 'category', label: tr('খাত', 'Category'), type: 'select', required: true, options: (Object.keys(CATEGORIES) as Category[]).map((value) => ({ value, label: pair(CATEGORIES[value]) })) },
            // Each category has its own list, so the item always matches the category that is shown.
            ...(Object.keys(CATEGORIES) as Category[]).map((c): Field => ({
              name: `item_${c}`, label: tr('কী কিনেছেন বা কী বাবদ খরচ', 'What it was for'), type: 'select', required: true, full: true,
              options: [...itemOptions(items.filter((i) => i.active && i.category === c)), { value: NEW_ITEM, label: tr('+ তালিকায় নেই, নতুন খাত যোগ করুন', '+ Not in the list: add a new item') }],
              show: (v) => v.category === c,
            })),
            { name: 'new_name', label: tr('নতুন খাতের নাম (বাংলায়)', 'New item name (Bangla)'), required: true, show: (v) => v[`item_${v.category}`] === NEW_ITEM },
            { name: 'new_name_en', label: tr('নতুন খাতের নাম (ইংরেজিতে)', 'New item name (English)'), show: (v) => v[`item_${v.category}`] === NEW_ITEM },
            { name: 'new_unit', label: tr('একক, যেমন ব্যাগ, কেজি, দিন', 'Unit, such as bag, kg or day'), required: true, show: (v) => v[`item_${v.category}`] === NEW_ITEM },
            { name: 'quantity', label: tr('পরিমাণ', 'Quantity'), type: 'number', required: true },
            { name: 'price', label: tr('প্রতি এককের দর (৳)', 'Price for each unit (৳)'), type: 'number', required: true },
            { ...stageField, hint: tr('শ্রমিক ও মেশিনের খরচে লাগবে', 'Needed for labour and equipment') },
            { ...supplierField, hint: tr('ফাঁকা রাখলে তখনই পুরো টাকা দেওয়া ধরা হবে', 'If empty, it counts as paid in full at once') },
            { name: 'paid_now', label: tr('এখন কত দিয়েছেন (৳)', 'Paid now (৳)'), type: 'number', show: (v) => Boolean(v.supplier), hint: tr('বাকি টাকা পাওনা থাকবে', 'The rest is still owed') },
            { ...paidBy, show: (v) => Boolean(v.supplier) && Boolean(v.paid_now) },
            { name: 'invoice', label: tr('চালান নম্বর', 'Invoice number') }, note,
          ]}
          onSave={async (v) => {
            let item = v[`item_${v.category}`];
            need({ ...v, item }, 'day', 'item', 'quantity', 'price');
            if (item === NEW_ITEM) {
              need(v, 'new_name', 'new_unit');
              const name = String(v.new_name).trim();
              const unit = String(v.new_unit).trim();
              item = `item_${Date.now().toString(36)}`;
              await backend.insert('build_items', {
                key: item, category: v.category, label_bn: name, label_en: String(v.new_name_en ?? '').trim() || name, unit_bn: unit, unit_en: unit, sort: 900, active: true,
              });
            }
            if (isWork({ item }) && !v.stage) throw new BackendError('stage_required');
            return call('add_build_cost', {
              p_project: id, p_day: v.day, p_item: item, p_quantity: amount(v.quantity, 'invalid_quantity'), p_unit_price: amount(v.price, 'invalid_amount'),
              p_stage: v.stage || null, p_supplier: v.supplier || null, p_invoice: v.invoice ?? '', p_note: v.note ?? '',
              p_paid_now: v.supplier && v.paid_now ? amount(v.paid_now, 'invalid_amount') : 0, p_paid_by: v.paid_by || 'cash', p_request_key: dialog.key,
            });
          }}
        />
      );
    case 'usage':
      return (
        <FormDialog
          names={codes}
          title={tr('মাল ব্যবহার', 'Use material')} initial={{ day: today() }} onClose={onClose}
          fields={[
            day, { name: 'item', label: tr('কোন মাল', 'Material'), type: 'select', required: true, options: itemOptions(items.filter((i) => i.category === 'material')) },
            { name: 'quantity', label: tr('পরিমাণ', 'Quantity'), type: 'number', required: true }, { ...stageField, required: true }, note,
          ]}
          preview={(v) => <StockPreview project={id} start={plan.starts_on} day={v.day} item={v.item} quantity={v.quantity} unit={v.item ? names.unit(v.item) : ''} />}
          onSave={(v) => {
            need(v, 'day', 'item', 'quantity', 'stage');
            return call('add_build_usage', { p_project: id, p_day: v.day, p_item: v.item, p_quantity: amount(v.quantity, 'invalid_quantity'), p_stage: v.stage, p_note: v.note ?? '', p_request_key: dialog.key });
          }}
        />
      );
    case 'diary':
      return (
        <FormDialog
          names={codes}
          title={tr('কাজ লিখুন', 'Record work')} initial={{ day: today() }} onClose={onClose}
          fields={[
            day, stageField,
            { name: 'progress', label: tr('এই পর্যায় এখন পর্যন্ত কতটা শেষ', 'How much of this stage is done'), type: 'number', suffix: '%', show: (v) => Boolean(v.stage) },
            { name: 'workers', label: tr('কতজন কাজ করেছেন', 'Number of workers'), type: 'number' },
            { name: 'body', label: tr('কী কাজ হয়েছে', 'What was done'), type: 'textarea', required: true, full: true },
            { name: 'body_en', label: tr('কী কাজ হয়েছে (ইংরেজিতে)', 'What was done, in English'), type: 'textarea', full: true },
          ]}
          onSave={(v) => {
            need(v, 'day', 'body');
            const workers = v.workers ? amount(v.workers, 'invalid_number') : null;
            if (workers !== null && !Number.isInteger(workers)) throw new BackendError('invalid_number');
            return call('add_build_diary', {
              p_project: id, p_day: v.day, p_stage: v.stage || null, p_body: v.body, p_body_en: v.body_en ?? '', p_workers: workers,
              p_progress: v.stage && v.progress !== undefined && v.progress !== '' ? amount(v.progress, 'invalid_number') : null, p_request_key: dialog.key,
            });
          }}
        />
      );
    case 'payment':
      return (
        <FormDialog
          names={codes}
          title={tr('সাপ্লায়ারকে টাকা', 'Pay a supplier')} initial={{ day: today(), paid_by: 'cash' }} onClose={onClose}
          fields={[
            day, { ...supplierField, required: true, hint: suppliers.length ? undefined : tr('আগে "সাপ্লায়ার" অংশে নাম যোগ করুন', 'Add a supplier under "Suppliers" first') },
            { name: 'amount', label: tr('কত টাকা (৳)', 'Amount (৳)'), type: 'number', required: true }, paidBy,
            { name: 'reference', label: tr('লেনদেন বা চেক নম্বর', 'Transaction or cheque number'), hint: tr('কার্ড বা ওয়ালেট নম্বর লিখবেন না', 'Never enter a card or wallet number') }, note,
          ]}
          onSave={(v) => {
            need(v, 'day', 'supplier', 'amount', 'paid_by');
            return call('add_supplier_payment', {
              p_project: id, p_supplier: v.supplier, p_day: v.day, p_amount: amount(v.amount, 'invalid_amount'), p_paid_by: v.paid_by,
              p_reference: v.reference ?? '', p_note: v.note ?? '', p_request_key: dialog.key,
            });
          }}
        />
      );
    case 'supplier':
      return (
        <FormDialog
          names={codes}
          title={dialog.supplier ? tr('সাপ্লায়ারের নাম বদলান', 'Rename supplier') : tr('নতুন সাপ্লায়ার', 'New supplier')} onClose={onClose}
          initial={{ name: dialog.supplier?.name ?? '', name_en: dialog.supplier?.name_en ?? '' }}
          fields={[
            { name: 'name', label: tr('নাম (বাংলায়)', 'Name in Bangla'), required: true, full: true },
            { name: 'name_en', label: tr('নাম (ইংরেজিতে)', 'Name in English'), full: true },
          ]}
          onSave={(v) => call('save_supplier', { p_id: dialog.supplier?.id ?? null, p_name: v.name ?? '', p_name_en: v.name_en ?? '' })}
        />
      );
    case 'reverse':
      return (
        <FormDialog
          names={codes}
          title={dialog.entry === 'diary' ? tr('ডায়েরির এন্ট্রি বাতিল', 'Cancel this diary entry') : tr('ভুল সংশোধন', 'Correct a mistake')} danger onClose={onClose}
          saveLabel={dialog.entry === 'diary' ? tr('বাতিল করুন', 'Cancel entry') : tr('সংশোধন করুন', 'Correct it')}
          fields={[{ name: 'reason', label: tr('কারণ', 'Reason'), type: 'textarea', required: true, full: true }]}
          onSave={(v) => call('reverse_build_entry', { p_kind: dialog.entry, p_id: dialog.id, p_reason: v.reason ?? '' })}
        >
          <p className="text-sm"><b className="font-semibold">{dialog.name}</b></p>
          <p className="text-sm text-muted">{dialog.entry === 'diary'
            ? tr('এন্ট্রিটি রিপোর্টে আর ধরা হবে না, তবে রেকর্ডে থাকবে।', 'It will no longer count in reports, but it stays on record.')
            : tr('আগের এন্ট্রি মুছবে না। এর বিপরীতে একটি উল্টো এন্ট্রি যোগ হবে। তারপর সঠিক এন্ট্রিটি নতুন করে দিন। এন্ট্রির মাস বন্ধ থাকলে উল্টো এন্ট্রিতে আজকের তারিখ থাকবে।', 'The entry is kept, and an opposite entry is added. Then add the correct entry again. If its month is closed, the opposite entry gets today’s date.')}</p>
        </FormDialog>
      );
    case 'gate':
      return (
        <FormDialog
          names={codes}
          title={pair(GATES[dialog.gate])} initial={{ day: today() }} onClose={onClose}
          fields={[
            { ...day, label: tr('সইয়ের তারিখ', 'Date signed') },
            { name: 'by', label: tr('কে সই করেছেন', 'Signed by'), required: true },
            { name: 'role', label: tr('স্বাক্ষরকারীর পদবি', 'Signer’s role'), required: true, hint: tr('যেমন কাঠামো প্রকৌশলী', 'For example, structural engineer') },
            { name: 'license', label: tr('লাইসেন্স, নথি বা অনুমোদন নম্বর', 'Licence, file or approval number'), required: true, full: true },
            { name: 'note', label: tr('কী যাচাই হয়েছে', 'What was checked'), type: 'textarea', full: true },
            // Step 6 records the pile design itself, so estimates and checks can use it.
            ...(dialog.gate === 'structure' ? [
              { name: 'pile_count', label: tr('পাইলের সংখ্যা', 'Number of piles'), type: 'number', required: true },
              { name: 'pile_type', label: tr('পাইলের ধরন', 'Pile type'), type: 'select', required: true, options: [{ value: 'bored', label: tr('বোরড', 'Bored') }, { value: 'precast', label: tr('প্রিকাস্ট', 'Precast') }] },
              { name: 'diameter_m', label: tr('ব্যাস বা প্রস্থ (মিটার)', 'Diameter or width (m)'), type: 'number', required: true, hint: tr('যেমন 0.508 (20 ইঞ্চি)', 'For example 0.508 (20 inches)') },
              { name: 'length_m', label: tr('দৈর্ঘ্য (মিটার)', 'Length (m)'), type: 'number', required: true, hint: tr('যেমন 19.812 (65 ফুট)', 'For example 19.812 (65 ft)') },
              { name: 'load_test', label: tr('পাইল লোড টেস্ট', 'Pile load test'), type: 'select', required: true, options: [{ value: 'required', label: tr('লাগবে', 'Needed') }, { value: 'not_required', label: tr('লাগবে না', 'Not needed') }] },
              { name: 'load_test_reason', label: tr('লোড টেস্ট না লাগার কারণ', 'Why no load test is needed'), type: 'textarea', full: true, show: (x: Values) => x.load_test === 'not_required' },
            ] as Field[] : []),
          ]}
          onSave={(v) => call('sign_build_gate', {
            p_project: id, p_gate: dialog.gate, p_day: v.day || null, p_signed_by: v.by ?? '', p_role: v.role ?? '', p_license: v.license ?? '', p_note: v.note ?? '',
            p_design: dialog.gate === 'structure' ? {
              pile_count: parseNumber(v.pile_count), pile_type: v.pile_type, diameter_m: parseNumber(v.diameter_m), length_m: parseNumber(v.length_m),
              load_test: v.load_test, load_test_reason: v.load_test_reason ?? '',
            } : null,
          })}
        >
          <Notice tone="warn">{tr('সই করা আসল কাগজ হাতে নিয়ে মিলিয়ে দেখার পরেই রেকর্ড দিন। এই রেকর্ড পরে বদলানো বা মোছা যাবে না। এটি আসল সই বা অনুমোদনের বিকল্প নয়।', 'Record this only after checking the signed original. It cannot be changed or deleted, and it does not replace the real signature or approval.')}</Notice>
        </FormDialog>
      );
    case 'stage': {
      const s = dialog.stage;
      return (
        <FormDialog
          names={codes}
          title={s ? (lang === 'bn' ? s.name_bn : s.name_en) : tr('নতুন পর্যায়', 'New stage')} onClose={onClose}
          initial={s ? { ...s } : { needs_gate: 'ground_floor', weight: 5, starts_on: plan.starts_on, ends_on: plan.ends_on, sort: (stages.at(-1)?.sort ?? 0) + 10 }}
          fields={[
            { name: 'name_bn', label: tr('নাম (বাংলায়)', 'Name in Bangla'), required: true }, { name: 'name_en', label: tr('নাম (ইংরেজিতে)', 'Name in English'), required: true },
            { name: 'starts_on', label: tr('শুরু', 'Start'), type: 'date', required: true }, { name: 'ends_on', label: tr('শেষ', 'End'), type: 'date', required: true },
            {
              name: 'needs_gate', label: tr('আগে যে ধাপে সই লাগবে', 'Step needed first'), type: 'select', required: true, full: true,
              options: WORK_GATES.map((value) => ({ value, label: pair(GATES[value]) })), hint: tr('এই ধাপে সই হওয়ার আগে পর্যায়টির কাজ লেখা যাবে না', 'No work can be recorded on this stage before that step is signed'),
            },
            { name: 'weight', label: tr('পুরো কাজে এর ভাগ', 'Share of all the work'), type: 'number', required: true }, { name: 'sort', label: tr('তালিকায় ক্রম', 'Position in the list'), type: 'number' },
          ]}
          onSave={(v) => {
            need(v, 'name_bn', 'name_en', 'starts_on', 'ends_on', 'needs_gate', 'weight');
            return call('save_build_stage', {
              p_id: s?.id ?? null, p_project: id, p_name_bn: v.name_bn, p_name_en: v.name_en, p_gate: v.needs_gate, p_weight: amount(v.weight, 'invalid_number'),
              p_starts: v.starts_on, p_ends: v.ends_on, p_sort: Math.round(parseNumber(v.sort) ?? 100),
            });
          }}
        />
      );
    }
    case 'plan':
      return (
        <FormDialog
          names={codes}
          title={tr('সময়, অবস্থা ও বাজেট', 'Dates, status and budget')} onClose={onClose}
          initial={{ starts: plan.starts_on, ends: plan.ends_on, status: plan.status, ...plan.budget }}
          fields={[
            { name: 'starts', label: tr('শুরু', 'Start'), type: 'date', required: true }, { name: 'ends', label: tr('শেষ হওয়ার কথা', 'Planned end'), type: 'date', required: true },
            { name: 'status', label: tr('অবস্থা', 'Status'), type: 'select', full: true, options: Object.keys(BUILD_STATUS).map((value) => ({ value, label: pair(BUILD_STATUS[value]) })), hint: tr('সব পর্যায় 100% হলে তবেই প্রকল্প শেষ করা যায়', 'A project can finish only when every stage is at 100%') },
            ...(Object.keys(CATEGORIES) as Category[]).map((c, n): Field => ({ name: c, label: `${pair(CATEGORIES[c])} (৳)`, type: 'number', heading: n === 0 ? tr('বাজেট', 'Budget') : undefined })),
          ]}
          onSave={(v) => call('save_build_plan', {
            p_project: id, p_revision: plan.revision, p_starts: v.starts || null, p_ends: v.ends || null, p_status: v.status, p_planned: plan.planned,
            p_budget: Object.fromEntries((Object.keys(CATEGORIES) as Category[]).filter((c) => v[c] !== undefined && v[c] !== '').map((c) => [c, amount(v[c], 'invalid_amount')])),
          })}
        />
      );
    case 'planned': {
      const materials = items.filter((i) => i.category === 'material');
      return (
        <FormDialog
          names={codes}
          title={tr('কত মাল লাগার কথা', 'Planned materials')} onClose={onClose} initial={{ ...plan.planned }}
          fields={[
            {
              name: 'estimate', label: tr('এস্টিমেট থেকে আনুন', 'Copy from an estimate'), type: 'select', full: true,
              options: data.estimates.map((e) => ({ value: e.id, label: `${e.ref_no} · ${e.name}` })),
              hint: tr('সিমেন্ট, বালি, পাথর, রড, ইট ও টাইলস অপচয়সহ আসবে। পাইল, ক্যাপ ও কলামের রড মাপ অনুযায়ী (8–25 মিমি) আলাদা আসবে; বিম ও ছাদের রডের মাপ এস্টিমেটে নেই, তাই সেটা মাপ উল্লেখ ছাড়া রডে আসবে। এস্টিমেট পরে বদলালে এখানে নিজে থেকে বদলাবে না।', 'Copies cement, sand, stone, steel, bricks and tiles, including waste. Pile, cap and column steel comes by bar size (8–25 mm); beam and slab steel has no size in the estimate, so it comes as steel with no size given. Later changes to the estimate are not copied.'),
            },
            ...materials.map((i): Field => ({
              name: i.key, label: names.item(i.key), type: 'number', suffix: names.unit(i.key),
              show: (v) => !v.estimate || !((ESTIMATE_ITEMS as readonly string[]).includes(i.key) || i.key.startsWith('steel_')),
            })),
          ]}
          onSave={(v) => {
            const planned: Record<string, number> = {};
            for (const i of materials) if (v[i.key] !== undefined && v[i.key] !== null && v[i.key] !== '') planned[i.key] = amount(v[i.key], 'invalid_quantity');
            const estimate = data.estimates.find((e) => e.id === v.estimate);
            if (estimate) {
              const inputs = withRoomsFitted(estimate.inputs); // the rooms that fit; the estimate keeps the rooms asked for
              const result = calculateEstimate(inputs);
              for (const k of ESTIMATE_ITEMS) planned[k] = Math.round(result.quantities.total[k] * 1000) / 1000;
              // Steel by bar size, as it is bought. Beam and slab steel has no size in the estimate, so it stays under "steel".
              for (const k of Object.keys(planned)) if (k.startsWith('steel')) delete planned[k];
              for (const [k, kg] of Object.entries(steelBySize(inputs, result))) {
                if (materials.some((m) => m.key === k)) planned[k] = Math.round(kg * 1000) / 1000;
                else planned.steel = Math.round(((planned.steel ?? 0) + kg) * 1000) / 1000;
              }
            }
            return call('save_build_plan', {
              p_project: id, p_revision: plan.revision, p_starts: plan.starts_on, p_ends: plan.ends_on, p_status: plan.status, p_budget: plan.budget, p_planned: planned,
            });
          }}
        />
      );
    }
    case 'team':
      return (
        <FormDialog
          names={codes}
          title={tr('এই প্রকল্পের স্টাফ', 'Staff on this project')} initial={Object.fromEntries(data.team.map((t) => [t.user_id, t.duty]))} onClose={onClose}
          fields={data.staff.filter((u) => u.active).map((u): Field => ({
            name: u.id, label: typed(u.full_name) || '—', type: 'select', full: true, options: [{ value: '', label: tr('এই প্রকল্পে নেই', 'Not on this project') }, ...Object.entries(DUTIES).map(([value, name]) => ({ value, label: pair(name) }))],
          }))}
          onSave={(v) => call('set_build_duties', { p_project: id, p_team: Object.fromEntries(data.staff.filter((u) => u.active && v[u.id]).map((u) => [u.id, v[u.id]])) })}
        >
          {data.staff.length === 0
            ? <Notice>{tr('এখনো কোনো স্টাফ নেই। "ব্যবহারকারী ও অনুমতি" থেকে স্টাফ ঠিক করুন।', 'There are no staff yet. Set a user as staff under "Users & permissions".')}</Notice>
            : <p className="text-sm text-muted">{tr('প্রত্যেকের দায়িত্ব বেছে নিন। যাঁদের দায়িত্ব দেওয়া হবে, শুধু তাঁরাই এই প্রকল্প দেখবেন। তাঁদের "নির্মাণ ও এস্টিমেট" অংশের অনুমতিও থাকতে হবে।', 'Choose each person’s duty. Only people with a duty can see this project. They also need access to "Construction and estimates".')}</p>}
        </FormDialog>
      );
    case 'limit':
      return (
        <FormDialog
          title={tr('অনুমোদন ছাড়া কেনার সীমা', 'Limit for buying without approval')} initial={{ limit: plan.approval_limit ?? '' }} onClose={onClose}
          fields={[{ name: 'limit', label: tr('এক জিনিসে 7 দিনে সর্বোচ্চ (৳)', 'Most for one item within 7 days (৳)'), type: 'number', full: true, hint: tr('0 দিলে সব কেনায় অনুমোদন লাগবে। ফাঁকা রাখলে কোনো সীমা থাকবে না।', 'Use 0 to require approval for everything. Leave it empty for no limit.') }]}
          onSave={(v) => call('set_build_limit', { p_project: id, p_limit: v.limit === undefined || v.limit === null || v.limit === '' ? null : amount(v.limit, 'invalid_amount') })}
        />
      );
    case 'close':
      return <CloseMonth project={id} plan={plan} onClose={onClose} />;
  }
}

/** Chooses the month here, so a report that changes behind the form can never close the wrong one. */
function CloseMonth({ project, plan, onClose }: { project: string; plan: BuildPlan; onClose: () => void }) {
  const { backend, tr } = useApp();
  return (
    <FormDialog
      title={tr('মাসের হিসাব বন্ধ করুন', 'Close a month')} danger saveLabel={tr('বন্ধ করুন', 'Close it')} onClose={onClose}
      fields={[
        { name: 'month', label: tr('কোন তারিখ পর্যন্ত বন্ধ হবে (মাসের শেষ দিন)', 'Close everything up to (last day of a month)'), type: 'date', required: true, full: true },
        { name: 'sure', label: tr('সব কেনা, ব্যবহার, কাজ ও পরিশোধ মিলিয়ে দেখেছি', 'I have checked every cost, use, diary entry and payment'), type: 'checkbox', required: true },
      ]}
      initial={{ month: lastDayOfLastMonth() }}
      onSave={(v) => {
        if (!v.month || v.sure !== true) throw new BackendError('fill_required');
        const { to } = monthPeriod(String(v.month).slice(0, 7));
        if (v.month !== to) throw new BackendError('month_end_needed');
        return backend.rpc('close_build_month', { p_project: project, p_month: v.month });
      }}
    >
      <Notice tone="warn">{tr('এই তারিখ ও এর আগের সব হিসাব চিরদিনের জন্য বন্ধ হবে। পরে আর খোলা যাবে না, নতুন পর্যায়ও যোগ করা যাবে না। ভুল পেলে সংশোধন যোগ হবে খোলা মাসে।', 'Everything up to this date is closed for good. It cannot be reopened, and no new stages can be added. Later corrections go into an open month.')}</Notice>
      {plan.closed_through && <p className="text-sm text-muted">{tr(`এখন ${formatDate(plan.closed_through)} পর্যন্ত বন্ধ আছে।`, `It is now closed up to ${formatDate(plan.closed_through)}.`)}</p>}
    </FormDialog>
  );
}
