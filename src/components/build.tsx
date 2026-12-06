/** Shared parts for construction projects, including the progress that customers see. */
import { useApp, useData, sharedRead } from '../context/App';
import type { BuildItem, BuildStage, ProjectProgress, Supplier } from '../lib/build';
import { formatDate, formatNumber } from '../lib/format';
import { Badge } from './ui';
import { BUILD_STATUS } from '../lib/build';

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
          <Badge tone={progress.status === 'finished' ? 'good' : 'accent'}>{pair(BUILD_STATUS[progress.status])}</Badge>
          {tr('শেষ হওয়ার কথা', 'Planned end')}: {formatDate(progress.ends_on)}
        </span>
      </summary>
      <ul className="mt-4 space-y-3 border-t border-line pt-4">
        {progress.stages.map((s) => <li key={s.name_en}><ProgressBar value={s.progress} label={lang === 'bn' ? s.name_bn : s.name_en} /></li>)}
      </ul>
    </details>
  );
}
