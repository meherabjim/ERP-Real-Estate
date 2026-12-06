/** Every project being built. Admins can start managing a project here. Staff see only the projects they work on. */
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Play } from 'lucide-react';
import { ProgressBar } from '../components/build';
import { Badge, Card, Empty, FormDialog, PageHeader, Ready } from '../components/ui';
import { useApp, useData } from '../context/App';
import { BUILD_STATUS, type BuildPlan, type ProjectProgress } from '../lib/build';
import { formatDate, today } from '../lib/format';
import type { Project } from '../lib/models';

export default function Construction() {
  const { me, backend, tr, pair, lang } = useApp();
  const navigate = useNavigate();
  const admin = me!.role === 'super_admin';
  const [starting, setStarting] = useState<Project | null>(null);
  const result = useData('construction', async (b) => {
    const [projects, plans, progress] = await Promise.all([
      b.select<Project>('projects', { order: 'code' }), b.rpc<BuildPlan[]>('my_builds'), b.rpc<ProjectProgress[]>('project_progress'),
    ]);
    return { projects, plans, progress };
  });
  return (
    <div className="space-y-5">
      <PageHeader title={tr('নির্মাণ ব্যবস্থাপনা', 'Construction management')}>
        {admin && <Link to="/projects" className="btn">{tr('নতুন প্রকল্প যোগ করুন', 'Add a project')}</Link>}
      </PageHeader>
      <Ready result={result}>
        {({ projects, plans, progress }) => {
          const name = (p: Project) => (lang === 'en' ? p.name_en || p.name : p.name);
          const place = (p: Project) => (lang === 'en' ? p.location_en || p.location : p.location);
          const started = projects.filter((p) => plans.some((x) => x.project_id === p.id));
          const waiting = admin ? projects.filter((p) => !started.includes(p)) : [];
          return (
            <>
              {!started.length && !waiting.length && (
                <Empty>{admin ? tr('আগে একটি প্রকল্প যোগ করুন।', 'Add a project first.') : tr('আপনাকে এখনো কোনো প্রকল্পের কাজ দেওয়া হয়নি।', 'You have not been given a project yet.')}</Empty>
              )}
              <div className="grid gap-5 lg:grid-cols-2">
                {started.map((p) => {
                  const plan = plans.find((x) => x.project_id === p.id)!;
                  const done = progress.find((x) => x.project_id === p.id)?.progress ?? 0;
                  return (
                    <Link key={p.id} to={`/construction/${p.id}`} className="card group block hover:border-accent">
                      <span className="flex flex-wrap items-start justify-between gap-2">
                        <span className="min-w-0">
                          <b className="block text-lg font-semibold group-hover:text-accent">{name(p)}</b>
                          <span className="text-sm text-muted">{[p.code, place(p)].filter(Boolean).join(' · ')}</span>
                        </span>
                        <Badge tone={plan.status === 'running' ? 'accent' : plan.status === 'finished' ? 'good' : 'warn'}>{pair(BUILD_STATUS[plan.status])}</Badge>
                      </span>
                      <span className="mt-4 block"><ProgressBar value={done} label={tr('কাজের অগ্রগতি', 'Work progress')} /></span>
                      <span className="mt-3 flex items-center justify-between gap-2 text-sm text-muted">
                        {formatDate(plan.starts_on)} – {formatDate(plan.ends_on)}<ArrowRight size={17} aria-hidden />
                      </span>
                    </Link>
                  );
                })}
              </div>
              {waiting.length > 0 && (
                <Card title={tr('ব্যবস্থাপনা শুরু হয়নি', 'Not being managed yet')}>
                  <ul className="divide-y divide-line">
                    {waiting.map((p) => (
                      <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                        <span><b className="font-semibold">{name(p)}</b><span className="block text-muted">{[p.code, place(p)].filter(Boolean).join(' · ')}</span></span>
                        <button type="button" className="btn btn-primary" aria-label={tr(`${name(p)}: শুরু করুন`, `${name(p)}: start`)} onClick={() => setStarting(p)}><Play size={16} aria-hidden />{tr('শুরু করুন', 'Start')}</button>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
            </>
          );
        }}
      </Ready>
      {starting && (
        <FormDialog
          title={tr('ব্যবস্থাপনা শুরু করুন', 'Start managing this project')} initial={{ starts: today() }} onClose={() => setStarting(null)}
          fields={[
            { name: 'starts', label: tr('শুরুর তারিখ', 'Start date'), type: 'date', required: true },
            { name: 'ends', label: tr('শেষ হওয়ার কথা', 'Planned end date'), type: 'date', required: true },
          ]}
          onSave={async (v) => {
            await backend.rpc('save_build_plan', {
              p_project: starting.id, p_revision: null, p_starts: v.starts || null, p_ends: v.ends || null, p_status: 'running', p_budget: {}, p_planned: {},
            });
            navigate(`/construction/${starting.id}?tab=plan`);
          }}
        >
          <p className="text-sm text-muted">{tr('কাজের 8টি পর্যায় নিজে থেকে তৈরি হবে। পরে এগুলো আর বাজেট বদলাতে পারবেন।', 'Eight stages of work are created for you. You can change them and add a budget later.')}</p>
        </FormDialog>
      )}
    </div>
  );
}
