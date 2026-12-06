/** The newest project at the top of the user dashboard, and what people can do with each project. */
import { Link } from 'react-router-dom';
import { Building, CalendarDays, HandCoins, KeyRound, MapPin, type LucideIcon } from 'lucide-react';
import { useApp, useData, sharedRead } from '../context/App';
import type { ProjectProgress } from '../lib/build';
import { formatDate, today } from '../lib/format';
import type { FileRow, Offer, Project } from '../lib/models';
import type { Flat } from '../lib/property';
import { ProgressBar } from './build';
import { OfferPhoto } from './market';
// Photo of Dhaka by fsaleheen, CC0. See the README.
import city from '../assets/dhaka-city.webp';

export interface ProjectInfo { project: Project; photo: string | null; progress: ProjectProgress | undefined; offers: Offer[]; flats: Flat[] }

/** Published projects. The ones being built come first, starting with the newest. */
export function useProjects() {
  return useData('user-projects', async (b): Promise<ProjectInfo[]> => {
    const [projects, photos, progress, offers, flats] = await Promise.all([
      b.select<Project>('projects', { eq: { published: true }, order: 'code', desc: true }),
      b.select<FileRow>('files', { eq: { kind: 'project_photo' }, order: 'created_at' }),
      sharedRead(b, 'project_progress', () => b.rpc<ProjectProgress[]>('project_progress')), sharedRead(b, 'list_offers', () => b.rpc<Offer[]>('list_offers')), sharedRead(b, 'list_flats', () => b.rpc<Flat[]>('list_flats')),
    ]);
    const started = (x: ProjectInfo) => (x.progress?.status === 'running' && x.progress.starts_on <= today() ? x.progress.starts_on : '');
    return projects.map((project) => ({
      project, photo: photos.find((f) => f.ref_id === project.id)?.id ?? null, progress: progress.find((x) => x.project_id === project.id),
      offers: offers.filter((o) => o.project_id === project.id && ['open', 'upcoming'].includes(o.status)),
      flats: flats.filter((f) => f.project_id === project.id),
    })).sort((a, b2) => started(b2).localeCompare(started(a)));
  });
}
export const isStarted = (x: ProjectInfo | undefined) => x?.progress?.status === 'running' && x.progress.starts_on <= today();

/** Only what can really be done with this project now, or is coming soon. */
export function ProjectActions({ info, light = false }: { info: ProjectInfo; light?: boolean }) {
  const { tr } = useApp();
  const of = (kind: Offer['kind']) => info.offers.filter((o) => o.kind === kind);
  const link = (list: Offer[], show: string) => (list.length === 1 ? `/market/${list[0].id}` : `/market?show=${show}&project=${info.project.id}`);
  const soon = (list: Offer[]) => (list.some((o) => o.can_book) ? '' : tr(' (সামনে আসছে)', ' (coming soon)'));
  const actions: [LucideIcon, string, string][] = [];
  if (of('invest').length) actions.push([HandCoins, tr('বিনিয়োগের আবেদন', 'Apply to invest') + soon(of('invest')), link(of('invest'), 'invest')]);
  // Buying shares is not offered to users now.
  // Buying or renting a flat never depends on investing.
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

/** The first thing on the user dashboard: the project whose work started most recently. */
export function NewProject({ info }: { info: ProjectInfo }) {
  const { me, tr, typed, lang } = useApp();
  const { project: p, progress } = info;
  const name = typed(me!.full_name);
  const both = (bn: string, en: string) => (lang === 'en' ? en || bn : bn);
  return (
    <section aria-labelledby="new-project" className="on-night relative isolate overflow-hidden bg-night text-white">
      {/* The city photo is part of the site, so it shows at once. The project's photo covers it when it has loaded. */}
      <img src={city} alt="" className="absolute inset-0 -z-30 size-full object-cover" />
      <OfferPhoto id={info.photo} alt="" quiet className="absolute! inset-0 -z-20 size-full" />
      <div className="absolute inset-0 -z-10 bg-linear-to-r from-night via-night/85 to-night/35" />
      <div className="mx-auto grid w-full max-w-7xl items-end gap-8 px-4 pt-8 pb-20 sm:px-6 sm:pt-12 sm:pb-24 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="font-semibold text-gold">{name ? tr(`স্বাগতম, ${name}`, `Welcome, ${name}`) : tr('স্বাগতম', 'Welcome')}</span>
            <span className="inline-flex items-center gap-2 rounded-full bg-gold px-3 py-0.5 text-sm font-semibold text-on-gold"><CalendarDays size={15} aria-hidden />{tr('নতুন শুরু হওয়া প্রকল্প', 'Newly started project')}</span>
          </p>
          <h1 id="new-project" className="mt-4 max-w-3xl text-2xl leading-snug font-bold sm:text-4xl sm:leading-tight">{both(p.name, p.name_en)}</h1>
          <p className="mt-2 flex gap-2 text-white/90"><MapPin size={18} className="mt-1 shrink-0" aria-hidden />{both(p.location, p.location_en)}</p>
          <div className="mt-6 flex flex-wrap gap-2.5">
            <ProjectActions info={info} light />
            <Link to="/projects" className="btn min-h-11!">{tr('সব প্রকল্প', 'All projects')}</Link>
          </div>
        </div>
        {progress && (
          <div className="rounded-2xl bg-surface p-5 text-ink shadow-lg">
            <ProgressBar value={progress.progress} label={tr('কাজের অগ্রগতি', 'Work progress')} />
            <dl className="mt-4 grid grid-cols-2 gap-4 border-t border-line pt-4 text-sm">
              <div><dt className="text-muted">{tr('শুরু', 'Started')}</dt><dd className="font-semibold">{formatDate(progress.starts_on)}</dd></div>
              <div><dt className="text-muted">{tr('শেষ হওয়ার কথা', 'Planned end')}</dt><dd className="font-semibold">{formatDate(progress.ends_on)}</dd></div>
            </dl>
          </div>
        )}
      </div>
    </section>
  );
}
