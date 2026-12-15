/** The project's construction plan: dates, budget, planned materials, team and steps. */
import { CheckCircle2, Circle, Pencil, Users } from 'lucide-react';
import { useNames } from '../../components/build';
import { Card, Empty, IconButton, TableScroll } from '../../components/ui';
import { useApp } from '../../context/App';
import { BUILD_STATUS, CATEGORIES, DUTIES, GATES, type Category } from '../../lib/build';
import { formatDate, formatMoney, formatQuantity } from '../../lib/format';
import type { TabProps } from './shared';

export function Plan({ data, admin, canEdit, open }: TabProps) {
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
                      {s.design.floors ? tr(`${s.design.floors} তলার জন্য · `, `For ${s.design.floors} floors · `) : ''}{tr(`নকশা: ${s.design.pile_count}টি ${s.design.pile_type === 'bored' ? 'বোরড' : 'প্রিকাস্ট'} পাইল, ব্যাস ${s.design.diameter_m} মিটার, দৈর্ঘ্য ${s.design.length_m} মিটার · লোড টেস্ট ${s.design.load_test === 'required' ? 'লাগবে' : 'লাগবে না'}`,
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
