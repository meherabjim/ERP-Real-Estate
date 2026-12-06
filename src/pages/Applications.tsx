import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useApp, useData } from '../context/App';
import type { Application, FormField, Profile, Stage } from '../lib/models';
import { isCustomer, QUEUES } from '../lib/models';
import { formatDate } from '../lib/format';
import { StageBadge, toFields, toFormData } from '../components/land';
import { AddButton, Badge, Card, Empty, FormDialog, Notice, PageHeader, Ready } from '../components/ui';

export default function Applications() {
  const { backend, me, tr, pair, label, lang, typed } = useApp();
  const user = me!;
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const show = params.get('show') ?? '';

  const result = useData('applications', async (b) => {
    const [apps, stages, fields, people] = await Promise.all([
      b.select<Application>('land_applications', { order: 'created_at', desc: true }),
      b.select<Stage>('workflow_stages', { order: 'sort' }),
      b.select<FormField>('form_fields', { order: 'sort' }),
      b.select<Profile>('profiles'),
    ]);
    return { apps, stages, fields, people };
  });

  return (
    <div>
      <PageHeader title={tr('জমির আবেদন', 'Land applications')}>
        {user.role !== 'super_admin' && <AddButton onClick={() => setCreating(true)}>{tr('নতুন আবেদন', 'New application')}</AddButton>}
      </PageHeader>
      <Ready result={result}>
        {({ apps, stages, fields, people }) => {
          const stageOf = (a: Application) => stages.find((s) => s.code === a.stage);
          const shown = apps.filter((a) => !show || a.stage === show || stageOf(a)?.queue === show);
          const owners = people.filter((p) => isCustomer(p.role) && p.created_by === user.id);
          const isStaff = user.role === 'staff';
          return (
            <>
              <select
                className="input mb-4 sm:max-w-xs" value={show} aria-label={tr('তালিকা বেছে নিন', 'Choose a list')}
                onChange={(e) => setParams(e.target.value ? { show: e.target.value } : {}, { replace: true })}
              >
                <option value="">{tr('সব আবেদন', 'All applications')}</option>
                {!isCustomer(user.role) && (
                  <optgroup label={tr('কাজের তালিকা', 'Work queues')}>
                    {['new_applications', 'document_review', 'site_visit'].map((q) => <option key={q} value={q}>{pair(QUEUES[q])}</option>)}
                  </optgroup>
                )}
                <optgroup label={tr('ধাপ', 'Stages')}>
                  {/* A stage with the same code as a queue would give a duplicate value, and the queue already covers it. */}
                  {stages.filter((s) => isCustomer(user.role) || !Object.hasOwn(QUEUES, s.code)).map((s) => <option key={s.code} value={s.code}>{label(s)}</option>)}
                </optgroup>
              </select>
              <Card>
                {shown.length === 0 && <Empty>{tr('এখানে কোনো আবেদন নেই।', 'There are no applications here.')}</Empty>}
                <ul className="divide-y divide-line">
                  {shown.map((a) => {
                    const stage = stageOf(a);
                    const owner = people.find((p) => p.id === a.owner_id);
                    const days = Math.floor((Date.now() - new Date(a.stage_since).getTime()) / 86400000);
                    const late = Boolean(stage?.sla_days) && days > stage!.sla_days!;
                    return (
                      <li key={a.id}>
                        <Link to={`/applications/${a.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-1 py-3 text-sm hover:bg-sunken">
                          <span className="min-w-0">
                            <span className="font-semibold">{a.ref_no}</span> · {String(a.form_data.area_name ?? '—')}
                            <span className="block text-muted">
                              {[!isCustomer(user.role) && typed(owner?.full_name), formatDate(a.created_at), a.assigned_to === user.id && tr('আপনার কাজ', 'assigned to you')].filter(Boolean).join(' · ')}
                            </span>
                          </span>
                          <span className="flex flex-wrap items-center gap-2">
                            {a.return_count > 0 && <Badge>{tr(`${a.return_count} বার ফেরত`, `returned ${a.return_count}×`)}</Badge>}
                            {late && <Badge tone="bad">{tr(`${days} দিন ধরে আছে`, `${days} days here`)}</Badge>}
                            <StageBadge stage={stage} />
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </Card>

              {creating && isStaff && owners.length === 0 && (
                <Notice tone="warn" className="mt-4">
                  {tr('আগে "জমির মালিক" পাতায় মালিকের অ্যাকাউন্ট খুলে ফোন যাচাই করুন।', 'First create the owner’s account on the Landowners page and verify their phone.')}{' '}
                  <Link to="/people" className="text-accent underline">{tr('জমির মালিক', 'Landowners')}</Link>
                </Notice>
              )}
              {creating && (!isStaff || owners.length > 0) && (
                <FormDialog
                  title={tr('নতুন আবেদন', 'New application')} onClose={() => setCreating(false)}
                  saveLabel={tr('সেভ করে কাগজ দিন', 'Save and add papers')}
                  initial={{ owner: isStaff ? owners[0].id : user.id }}
                  fields={[
                    ...(isStaff ? [{
                      name: 'owner', label: tr('কার পক্ষে আবেদন', 'On behalf of'), type: 'select' as const, required: true, full: true,
                      options: owners.map((o) => ({ value: o.id, label: typed(o.full_name) })),
                    }] : []),
                    ...toFields(fields, lang, label),
                  ]}
                  onSave={async ({ owner, ...values }) => {
                    const id = await backend.rpc<string>('save_application', { p_id: null, p_owner: owner, p_form: toFormData(fields, values) });
                    navigate(`/applications/${id}`);
                  }}
                >
                  <p className="text-sm text-muted">{tr('সেভ করার পর পরের পাতায় জমির কাগজ দেবেন: দলিল, খতিয়ান, নামজারি, খাজনার রসিদ, জমির ছবি ও NID। ছবি বা PDF দিলেই হবে।', 'After saving, you add the land papers on the next page: deed, khatian, mutation, tax receipt, photos of the land and NID. Photos or PDFs are fine.')}</p>
                </FormDialog>
              )}
            </>
          );
        }}
      </Ready>
    </div>
  );
}
