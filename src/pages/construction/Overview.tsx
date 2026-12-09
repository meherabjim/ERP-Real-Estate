/** The construction overview: period, figures, budget, stage progress and months. */
import { Suspense } from 'react';
import { Lock } from 'lucide-react';
import { ProgressBar, useNames } from '../../components/build';
import { Card, Loading, Notice, TableScroll } from '../../components/ui';
import { useApp } from '../../context/App';
import {
  allPeriod, CATEGORIES, GATES, MONTHS, monthPeriod, plannedProgress, yearPeriod, type BuildPlan, type BuildReport, type Period,
} from '../../lib/build';
import { formatDate, formatMoney, formatNumber, today } from '../../lib/format';
import { type Data, MonthChart, type TabProps } from './shared';

export function PeriodPicker({ period, plan, onChange }: { period: Period; plan: BuildPlan; onChange: (p: Period) => void }) {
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

export function Tiles({ report: r, data }: { report: BuildReport; data: Data }) {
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

export function Budget({ report: r }: { report: BuildReport }) {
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
export function Months({ report: r, brief = false }: { report: BuildReport; brief?: boolean }) {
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

export function Overview({ report: r, data, open, admin, canEdit }: TabProps & { report: BuildReport }) {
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
