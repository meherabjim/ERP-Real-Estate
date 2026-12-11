/** The projects a staff member works on. The admin sees every project, with its construction, under Projects. */
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { ProgressBar } from '../components/build';
import { Badge, Empty, PageHeader, Ready } from '../components/ui';
import { useApp, useData } from '../context/App';
import { BUILD_STATUS, type BuildPlan, type ProjectProgress } from '../lib/build';
import { formatDate } from '../lib/format';
import type { Project } from '../lib/models';

export default function Construction() {
  const { tr, pair, lang } = useApp();
  const result = useData('construction', async (b) => {
    const [projects, plans, progress] = await Promise.all([
      b.select<Project>('projects', { order: 'code' }), b.rpc<BuildPlan[]>('my_builds'), b.rpc<ProjectProgress[]>('project_progress'),
    ]);
    return { projects, plans, progress };
  });
  return (
    <div className="space-y-5">
      <PageHeader title={tr('নির্মাণ ব্যবস্থাপনা', 'Construction management')} />
      <Ready result={result}>
        {({ projects, plans, progress }) => {
          const name = (p: Project) => (lang === 'en' ? p.name_en || p.name : p.name);
          const place = (p: Project) => (lang === 'en' ? p.location_en || p.location : p.location);
          const started = projects.filter((p) => plans.some((x) => x.project_id === p.id));
          return (
            <>
              {!started.length && <Empty>{tr('আপনাকে এখনো কোনো প্রকল্পের কাজ দেওয়া হয়নি।', 'You have not been given a project yet.')}</Empty>}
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
            </>
          );
        }}
      </Ready>
    </div>
  );
}
