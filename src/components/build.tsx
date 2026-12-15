/** Shared parts for construction projects, including the progress that customers see. */
import { useNavigate } from 'react-router-dom';
import { useApp, useData, sharedRead } from '../context/App';
import type { BuildItem, BuildStage, ProjectProgress, Supplier } from '../lib/build';
import { formatDate, formatNumber, today } from '../lib/format';
import { Badge, FormDialog } from './ui';
import { BUILD_STATUS, PHASES, phaseOf } from '../lib/build';

export interface BuildLists { items: BuildItem[]; stages: BuildStage[]; suppliers: Supplier[] }
/** Names of items, stages and suppliers in the current language. */
export function useNames(data: BuildLists) {
  const { lang } = useApp();
  return {
    item: (key: string) => { const x = data.items.find((i) => i.key === key); return x ? (lang === 'bn' ? x.label_bn : x.label_en) : '—'; },
    unit: (key: string) => { const x = data.items.find((i) => i.key === key); return x ? (lang === 'bn' ? x.unit_bn : x.unit_en) : ''; },
    stage: (id: string | null) => { const x = data.stages.find((s) => s.id === id); return x ? (lang === 'bn' ? x.name_bn : x.name_en) : ''; },
    supplier: (id: string | null) => { const x = data.suppliers.find((s) => s.id === id); return x ? (lang === 'en' ? x.name_en || x.name : x.name) : ''; },
  };
}

export function ProgressBar({ value, label, planned }: { value: number; label: string; planned?: number }) {
  const { tr } = useApp();
  return (
    <span className="block">
      <span className="mb-1 flex items-center justify-between gap-2 text-sm"><span>{label}</span><b className="font-semibold">{formatNumber(value)}%</b></span>
      <span className="relative block h-2.5 rounded-full bg-sunken" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
        <span className="block h-full rounded-full bg-accent" style={{ width: `${Math.min(100, value)}%` }} />
        {planned !== undefined && planned > 0 && (
          <span className="absolute -top-1 h-4.5 w-0.5 bg-ink" style={{ left: `min(${Math.min(100, planned)}%, calc(100% - 2px))` }} title={tr(`পরিকল্পনা: ${planned}%`, `Plan: ${planned}%`)} />
        )}
      </span>
    </span>
  );
}

/** Progress for everyone who can see the project. It never shows any costs. */
export function usePublicProgress() {
  return useData('project-progress', (b) => sharedRead(b, 'project_progress', () => b.rpc<ProjectProgress[]>('project_progress'))).data ?? [];
}

export function PublicProgress({ progress }: { progress: ProjectProgress | undefined }) {
  const { tr, pair, lang } = useApp();
  if (!progress) return null;
  return (
    <details className="rounded-xl bg-sunken p-4">
      <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
        <ProgressBar value={progress.progress} label={tr('কাজের অগ্রগতি', 'Work progress')} />
        <span className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
          {/* Work planned to start later is upcoming, not running. */}
          {phaseOf(progress, today()) === 'upcoming'
            ? <Badge tone="warn">{pair(PHASES.upcoming)}</Badge>
            : <Badge tone={progress.status === 'finished' ? 'good' : 'accent'}>{pair(BUILD_STATUS[progress.status])}</Badge>}
          {tr('শেষ হওয়ার কথা', 'Planned end')}: {formatDate(progress.ends_on)}
        </span>
      </summary>
      <ul className="mt-4 space-y-3 border-t border-line pt-4">
        {progress.stages.map((s) => <li key={s.name_en}><ProgressBar value={s.progress} label={lang === 'bn' ? s.name_bn : s.name_en} /></li>)}
      </ul>
    </details>
  );
}

/** Starts construction records for a project and opens its plan. */
export function StartBuild({ project, name, onClose }: { project: string; name: string; onClose: () => void }) {
  const { backend, tr } = useApp();
  const navigate = useNavigate();
  return (
    <FormDialog
      title={tr(`নির্মাণ শুরু করুন: ${name}`, `Start construction: ${name}`)} initial={{ starts: today() }} onClose={onClose}
      fields={[
        {
          name: 'starts', label: tr('শুরুর তারিখ', 'Start date'), type: 'date', required: true,
          hint: tr('কাজ পরে শুরু হলে সেই দিনের তারিখ দিন। ততদিন প্রকল্পটি "সামনে আসছে" দেখাবে।', 'If work starts later, give that day. Until then the project shows as "Upcoming".'),
        },
        { name: 'ends', label: tr('শেষ হওয়ার কথা', 'Planned end date'), type: 'date', required: true },
      ]}
      onSave={async (v) => {
        await backend.rpc('save_build_plan', {
          p_project: project, p_revision: null, p_starts: v.starts || null, p_ends: v.ends || null, p_status: 'running', p_budget: {}, p_planned: {},
        });
        navigate(`/construction/${project}?tab=plan`);
      }}
    >
      <p className="text-sm text-muted">{tr('কাজের 8টি পর্যায় নিজে থেকে তৈরি হবে। পরে এগুলো আর বাজেট বদলাতে পারবেন।', 'Eight stages of work are created for you. You can change them and add a budget later.')}</p>
    </FormDialog>
  );
}
