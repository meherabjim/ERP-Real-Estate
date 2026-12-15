/**
 * The band at the top of the user dashboard. It always has the same height, so the summary cards under it never move,
 * and a building goes up behind it. It shows the projects that are being built or have just opened, newest first,
 * one after another; with none, the site's welcome words.
 * Everything comes from the projects themselves: a new project appears here as soon as the admin publishes it,
 * with its newest photo, its work progress and its dates.
 * What it showed last time is kept in this browser, so after a refresh the words are there at once.
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Building, CalendarDays, HardHat, MapPin, PauseCircle } from 'lucide-react';
import { useApp } from '../context/App';
import { phaseOf } from '../lib/build';
import { formatDate, today } from '../lib/format';
import { useRemembered } from '../lib/remember';
import { useSite, useSiteImage } from '../lib/site';
import { ProgressBar } from './build';
import { BuildScene } from './BuildScene';
import { Photo, usePreloadPhotos } from './photo';
import { isStarted, ProjectActions, type ProjectInfo } from './projects';

/** How many projects take turns in the band, and how long each one stays. */
const MOST = 5;
const EACH_MS = 7000;
/** How long the old project stays on screen while it slides away. */
const LEAVE_MS = 1400; // longer than the new one takes to arrive, so its animation is not cut short

interface Slide {
  id: string; photo: string | null; name: string; name_en: string; location: string; location_en: string; about: string; about_en: string;
  /** upcoming: published, work not started yet; paused: work stopped for now. */
  stage: 'upcoming' | 'running' | 'paused'; started: boolean; progress: { value: number; starts_on: string; ends_on: string } | null;
}
type Shown = { kind: 'projects'; slides: Slide[] } | { kind: 'welcome'; title: string; body: string };

/** The projects for the band: every published one that is not finished, the one published last first. */
export function bannerProjects(list: ProjectInfo[]) {
  const when = (x: ProjectInfo) => `${x.project.published_at ?? ''}|${x.project.code}`;
  return list.filter((x) => x.progress?.status !== 'finished').sort((a, b) => when(b).localeCompare(when(a))).slice(0, MOST);
}

const slideOf = (x: ProjectInfo): Slide => ({
  id: x.project.id, photo: x.photo, name: x.project.name, name_en: x.project.name_en, location: x.project.location,
  location_en: x.project.location_en, about: x.project.description, about_en: x.project.description_en, started: isStarted(x),
  stage: phaseOf(x.progress, today()) === 'upcoming' ? 'upcoming' : x.progress?.status === 'paused' ? 'paused' : 'running',
  progress: x.progress ? { value: x.progress.progress, starts_on: x.progress.starts_on, ends_on: x.progress.ends_on } : null,
});

/** `projects` is undefined while they load. */
export function HomeBanner({ projects }: { projects: ProjectInfo[] | undefined }) {
  const { me, tr, typed, lang } = useApp();
  const name = typed(me!.full_name);
  const hero = useSite().text('hero');
  const photo = useSiteImage('home_photo');
  // The welcome words show only when the projects have really loaded and there is none to show, and only the admin's own words.
  // While loading, or if loading fails (for example while logging in or out), what was shown last stays.
  const fresh: Shown | undefined = projects === undefined ? undefined
    : projects.length ? { kind: 'projects', slides: projects.map(slideOf) }
      : hero.title ? { kind: 'welcome', title: hero.title, body: hero.body } : undefined;
  const shown = useRemembered(`banner4|${me!.id}|${lang}`, fresh);
  const slides = shown?.kind === 'projects' ? shown.slides : [];

  // Turn to the next project every few seconds. The old one slides out to the left while the new one slides in from the right.
  const [at, setAt] = useState(0);
  const [hold, setHold] = useState(false);
  const [leaving, setLeaving] = useState<Slide | null>(null);
  const still = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const slide = slides.length ? slides[at % slides.length] : null;
  const turn = (to: (n: number) => number) => {
    if (slide && !still) setLeaving(slide);
    setAt(to);
  };
  useEffect(() => {
    if (!leaving) return undefined;
    const timer = setTimeout(() => setLeaving(null), LEAVE_MS);
    return () => clearTimeout(timer);
  }, [leaving]);
  useEffect(() => {
    if (slides.length < 2 || hold || still) return undefined;
    // Counted again from each turn, so a project picked with a dot also stays its full time.
    const timer = setTimeout(() => turn((n) => n + 1), EACH_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, slides.length, hold, still]);
  // Every project's photo starts loading now, so each one is ready when its turn comes.
  usePreloadPhotos(slides.map((s) => s.photo));
  const infoOf = (s: Slide) => projects?.find((x) => x.project.id === s.id);
  const gone = leaving && leaving.id !== slide?.id ? leaving : null;

  const both = (bn: string, en: string) => (lang === 'en' ? en || bn : bn);
  const bar = 'rounded-lg bg-white/15';
  // The first project is there at once. Only a project that takes its turn later slides in.
  const enter = (late = false) => (gone ? `slide-in${late ? ' slide-late' : ''}` : '');
  const layer = '[grid-area:1/1] min-w-0';

  /** The words and buttons for one project. The one leaving is only a picture: it cannot be clicked or read out. */
  const words = (s: Slide, current: boolean) => {
    const info = infoOf(s);
    return (
      <div key={s.id} className={`${layer} ${current ? enter() : 'slide-out pointer-events-none'}`} aria-hidden={!current || undefined} inert={!current || undefined}>
        <span className="mt-3 inline-flex items-center gap-2 rounded-full bg-gold px-3 py-0.5 text-sm font-semibold text-on-gold">
          {s.stage === 'running' ? <HardHat size={15} aria-hidden /> : s.stage === 'paused' ? <PauseCircle size={15} aria-hidden /> : <CalendarDays size={15} aria-hidden />}
          {s.stage === 'running' ? tr('নির্মাণ চলছে', 'Under construction') : s.stage === 'paused' ? tr('কাজ সাময়িক বন্ধ', 'Work paused') : tr('সামনে আসছে', 'Upcoming')}
        </span>
        <h1 id={current ? 'home-banner' : undefined} className="mt-3 line-clamp-2 max-w-3xl text-3xl leading-snug font-bold sm:text-5xl sm:leading-tight">{both(s.name, s.name_en)}</h1>
        {both(s.location, s.location_en) && (
          <p className="mt-3 flex max-w-2xl gap-2 text-white/90"><MapPin size={18} className="mt-1 shrink-0" aria-hidden /><span className="line-clamp-1">{both(s.location, s.location_en)}</span></p>
        )}
        {/* What the admin wrote about the project. */}
        {both(s.about ?? '', s.about_en ?? '') && <p className="mt-2 line-clamp-2 max-w-2xl text-sm text-white/80">{both(s.about ?? '', s.about_en ?? '')}</p>}
        <div className="mt-6 flex flex-wrap gap-2.5">
          {info && <ProjectActions info={info} light />}
          <Link to="/projects" className="btn min-h-11!"><Building size={18} aria-hidden />{tr('সব প্রকল্প', 'All projects')}<ArrowRight size={16} aria-hidden /></Link>
        </div>
      </div>
    );
  };

  /** The photo card for one project. */
  const card = (s: Slide, current: boolean) => (
    <Link
      key={s.id} to={`/projects?project=${s.id}`} aria-label={tr(`${both(s.name, s.name_en)}: প্রকল্পের বিস্তারিত`, `${both(s.name, s.name_en)}: project details`)}
      aria-hidden={!current || undefined} inert={!current || undefined}
      className={`${layer} ${current ? enter(true) : 'slide-out pointer-events-none'} group self-start overflow-hidden rounded-2xl bg-surface text-ink shadow-lg transition-transform hover:-translate-y-1`}
    >
      <Photo id={s.photo} alt={both(s.name, s.name_en)} className="h-36 w-full" />
      <div className="p-4">
        {/* Before work starts there is no progress to show, only when it will start. */}
        {s.progress && s.stage !== 'upcoming' ? (
          <>
            <ProgressBar value={s.progress.value} label={tr('কাজের অগ্রগতি', 'Work progress')} />
            <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-line pt-3 text-sm">
              <div><dt className="text-muted">{tr('শুরু', 'Started')}</dt><dd className="font-semibold">{formatDate(s.progress.starts_on)}</dd></div>
              <div><dt className="text-muted">{tr('শেষ হওয়ার কথা', 'Planned end')}</dt><dd className="font-semibold">{formatDate(s.progress.ends_on)}</dd></div>
            </dl>
          </>
        ) : s.progress ? (
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div><dt className="text-muted">{tr('কাজ শুরু হবে', 'Work starts')}</dt><dd className="font-semibold">{formatDate(s.progress.starts_on)}</dd></div>
            <div><dt className="text-muted">{tr('শেষ হওয়ার কথা', 'Planned end')}</dt><dd className="font-semibold">{formatDate(s.progress.ends_on)}</dd></div>
          </dl>
        ) : <p className="text-sm text-muted">{tr('কাজ শিগগির শুরু হবে।', 'Work will start soon.')}</p>}
        <span className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-accent">
          {tr('বিস্তারিত দেখুন', 'See details')}<ArrowRight size={15} className="transition-transform group-hover:translate-x-1" aria-hidden />
        </span>
      </div>
    </Link>
  );

  return (
    <section
      aria-labelledby="home-banner" aria-roledescription={slides.length > 1 ? tr('পালাক্রমে প্রকল্প', 'carousel') : undefined}
      className="on-night relative isolate h-[33rem] overflow-hidden bg-night text-white sm:h-[29rem]"
      // It keeps turning under the mouse. It waits only while someone moves through it with the keyboard.
      onFocus={(e) => setHold(e.target.matches(':focus-visible'))} onBlur={() => setHold(false)}
    >
      {/* A photo the admin uploaded in Settings stays, faint, under the moving building. */}
      {photo.custom && photo.src && <img src={photo.src} alt="" className="absolute inset-0 -z-30 size-full object-cover opacity-30" />}
      {/* A building goes up from rods, cement and brick chips (drawn in code, no video file). */}
      <BuildScene className="absolute inset-0 -z-20 size-full" />
      <div className="absolute inset-0 -z-10 bg-linear-to-r from-night/95 via-night/60 to-night/10" />
      <div className="mx-auto flex h-full w-full max-w-7xl items-start gap-10 px-4 pt-10 sm:px-6 sm:pt-14">
        <div className="min-w-0 flex-1">
          <p className="min-h-7 font-semibold text-gold">{name ? tr(`স্বাগতম, ${name}`, `Welcome, ${name}`) : tr('স্বাগতম', 'Welcome')}</p>
          {slide && (
            <div className="grid overflow-hidden">
              {gone && words(gone, false)}
              {words(slide, true)}
            </div>
          )}
          {shown?.kind === 'welcome' && (
            <>
              <h1 id="home-banner" className="mt-4 line-clamp-2 max-w-2xl text-3xl leading-snug font-bold sm:text-5xl sm:leading-tight">{shown.title}</h1>
              <p className="mt-3 line-clamp-2 max-w-xl text-white/90">{shown.body}</p>
            </>
          )}
          {!shown && (
            <div aria-hidden>
              <h1 id="home-banner" className="sr-only">{tr('হোম', 'Home')}</h1>
              <div className={`${bar} mt-5 h-10 w-4/5 max-w-xl sm:h-12`} />
              <div className={`${bar} mt-3 h-10 w-3/5 max-w-md sm:h-12`} />
              <div className={`${bar} mt-4 h-5 w-2/5 max-w-xs`} />
            </div>
          )}
          {shown?.kind === 'welcome' && (
            <div className="mt-7 flex flex-wrap gap-2.5">
              <Link to="/projects" className="btn min-h-11!"><Building size={18} aria-hidden />{tr('সব প্রকল্প', 'All projects')}<ArrowRight size={16} aria-hidden /></Link>
            </div>
          )}
          {slides.length > 1 && (
            <div className="mt-6 flex items-center gap-2" role="group" aria-label={tr('কোন প্রকল্প দেখবেন', 'Choose a project')}>
              {slides.map((s, n) => {
                const current = n === at % slides.length;
                return (
                  <button
                    key={s.id} type="button" onClick={() => turn(() => n)} aria-current={current}
                    aria-label={tr(`${n + 1} নম্বর প্রকল্প: ${both(s.name, s.name_en)}`, `Project ${n + 1}: ${both(s.name, s.name_en)}`)}
                    className="grid h-6 place-items-center px-0.5"
                  >
                    <span className={`block h-2 rounded-full transition-all ${current ? 'w-7 bg-gold' : 'w-2 bg-white/45 hover:bg-white/80'}`} />
                  </button>
                );
              })}
            </div>
          )}
        </div>
        {slide && (
          <div className="hidden w-80 shrink-0 lg:grid xl:w-88">
            {gone && card(gone, false)}
            {card(slide, true)}
          </div>
        )}
      </div>
    </section>
  );
}
