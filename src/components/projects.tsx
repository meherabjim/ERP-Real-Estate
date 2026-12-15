/** Published projects for the user dashboard, and what people can do with each one. */
import { Link } from 'react-router-dom';
import { Building, KeyRound, type LucideIcon } from 'lucide-react';
import { useApp, useData, sharedRead } from '../context/App';
import type { ProjectProgress } from '../lib/build';
import { today } from '../lib/format';
import type { FileRow, Project } from '../lib/models';
import type { Flat } from '../lib/property';

export interface ProjectInfo { project: Project; photo: string | null; progress: ProjectProgress | undefined; flats: Flat[] }

/** Published projects. The ones being built come first, starting with the newest. */
export function useProjects() {
  return useData('user-projects', async (b): Promise<ProjectInfo[]> => {
    const [projects, photos, progress, flats] = await Promise.all([
      b.select<Project>('projects', { eq: { published: true }, order: 'code', desc: true }),
      b.select<FileRow>('files', { eq: { kind: 'project_photo' }, order: 'created_at', desc: true }), // the newest photo first
      sharedRead(b, 'project_progress', () => b.rpc<ProjectProgress[]>('project_progress')), sharedRead(b, 'list_flats', () => b.rpc<Flat[]>('list_flats')),
    ]);
    const started = (x: ProjectInfo) => (x.progress?.status === 'running' && x.progress.starts_on <= today() ? x.progress.starts_on : '');
    return projects.map((project) => ({
      project, photo: photos.find((f) => f.ref_id === project.id)?.id ?? null, progress: progress.find((x) => x.project_id === project.id),
      flats: flats.filter((f) => f.project_id === project.id),
    })).sort((a, b2) => started(b2).localeCompare(started(a)));
  });
}
export const isStarted = (x: ProjectInfo | undefined) => x?.progress?.status === 'running' && x.progress.starts_on <= today();

/** Only what can really be done with this project now, or is coming soon. */
export function ProjectActions({ info, light = false }: { info: ProjectInfo; light?: boolean }) {
  const { tr } = useApp();
  const actions: [LucideIcon, string, string][] = [];
  const sale = info.flats.filter((f) => f.can_buy).length;
  const rent = info.flats.filter((f) => f.can_rent).length;
  if (sale) actions.push([Building, tr(`ফ্ল্যাট বা দোকান কিনুন (${sale}টি)`, `Buy a flat or shop (${sale})`), `/flats?show=sale&project=${info.project.id}`]);
  if (rent) actions.push([KeyRound, tr(`ফ্ল্যাট বা দোকান ভাড়া নিন (${rent}টি)`, `Rent a flat or shop (${rent})`), `/flats?show=rent&project=${info.project.id}`]);
  if (!actions.length) return null;
  return (
    <div className="flex flex-wrap gap-2.5">
      {actions.map(([Icon, name, to], n) => (
        <Link key={to} to={to} className={`btn min-h-11! ${n === 0 ? (light ? 'btn-gold' : 'btn-primary') : ''}`}><Icon size={18} aria-hidden />{name}</Link>
      ))}
    </div>
  );
}

