/**
 * One construction project: what was bought, used, done and paid, and reports for any period.
 * The database checks every rule. This page only shows the right forms and numbers.
 */
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Banknote, NotebookPen, PackageMinus, Plus, ShoppingCart } from 'lucide-react';
import { Bills, Requests } from '../components/BuildApprovals';
import { Dialog as UiDialog, Notice, PageHeader, Ready, Tabs } from '../components/ui';
import { useApp, useData } from '../context/App';
import {
  allPeriod, BUILD_STATUS, monthPeriod, type BuildItem, type BuildPlan, type BuildReport, type BuildStage, type Duty, type Entries, type GateSign,
  type Period, type Supplier,
} from '../lib/build';
import { today } from '../lib/format';
import type { Estimate, Profile, Project } from '../lib/models';
import { Dialogs } from './construction/Dialogs';
import { Costs, DiaryList, Stock, Suppliers } from './construction/Ledgers';
import { Overview, PeriodPicker } from './construction/Overview';
import { Plan } from './construction/Plan';
import { Report } from './construction/Report';
import { Tests } from './construction/Tests';
import type { Data, Dialog, TabProps } from './construction/shared';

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

function Manager({ data }: { data: Data }) {
  const { me, backend, tr, pair, lang } = useApp();
  const { project, plan } = data;
  const admin = me!.role === 'super_admin';
  const canEdit = !backend.viewing;
  const [params, setParams] = useSearchParams();
  const { money, work } = plan;
  // Eight tabs, the way a site office keeps its books: the daily record, money (purchases and supplier accounts together),
  // approvals (purchase requests and contractor bills together), stock, quality tests, the plan and the reports.
  const tabs: [string, string][] = [
    ['overview', tr('সারসংক্ষেপ', 'Overview')], ['diary', tr('দৈনিক হিসাব', 'Daily record')],
    ...(money ? [['money', tr('খরচ ও সাপ্লায়ার', 'Costs and suppliers')] as [string, string]] : []),
    ['approvals', tr('অনুমোদন ও বিল', 'Approvals and bills')], ['stock', tr('মালের স্টক', 'Stock')],
    ['tests', tr('মান পরীক্ষা', 'Quality tests')], ['plan', tr('পরিকল্পনা ও ধাপ', 'Plan and steps')], ['report', tr('রিপোর্ট', 'Reports')],
  ];
  // Older links and notifications still name the tabs that were merged.
  const merged: Record<string, string> = { costs: 'money', suppliers: 'money', requests: 'approvals', bills: 'approvals' };
  const asked = merged[params.get('tab') ?? ''] ?? params.get('tab');
  const tab = tabs.some(([t]) => t === asked) ? asked! : 'overview';
  const withPeriod = !['plan', 'approvals', 'tests'].includes(tab);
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
      {tab === 'tests' && <Tests {...props} />}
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
