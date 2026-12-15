import { useSyncExternalStore, type ReactNode } from 'react';
import { iconOf, useSite, useSiteImage } from '../lib/site';
import { BuildScene } from './BuildScene';
import { Brand, LocalNotice, PrefButtons } from './shell';
import { Disclaimer } from './ui';

const WIDE = '(min-width: 1024px)';
const onResize = (done: () => void) => {
  const list = window.matchMedia(WIDE);
  list.addEventListener('change', done);
  return () => list.removeEventListener('change', done);
};
/** True on a computer-sized screen, where the words sit on the left and the form on the right. */
const useWide = () => useSyncExternalStore(onResize, () => window.matchMedia(WIDE).matches, () => true);

/**
 * Login and consent. The whole page plays the building going up from rods, cement and brick chips,
 * and the form sits on a see-through panel over it.
 */
export default function AuthFrame({ children }: { children: ReactNode }) {
  const site = useSite();
  const photo = useSiteImage('login_photo');
  const wide = useWide();
  return (
    <div className="relative isolate min-h-dvh bg-night lg:grid lg:grid-cols-[minmax(0,1.2fr)_minmax(28rem,1fr)]">
      <div className="fixed inset-0 -z-10" aria-hidden>
        {/* A photo the admin uploaded in Settings stays, faint, behind the moving picture. */}
        {photo.custom && photo.src && <img src={photo.src} alt="" className="absolute inset-0 size-full object-cover opacity-30" />}
        {/* On a computer the building stands under the words on the left; on a phone it stands in the middle. */}
        <BuildScene
          className="absolute inset-0 size-full"
          view={wide ? '420 -280 1110 692' : '575 -60 400 470'}
          align={wide ? 'xMinYMax slice' : 'xMidYMax slice'}
        />
        {/* Dark at the top, where the words are, and clear lower down, where the building rises. */}
        <div className="absolute inset-0 bg-linear-to-b from-night/90 via-night/45 via-40% to-night/10" />
      </div>
      <section className="on-night flex flex-col gap-6 p-5 text-white sm:p-8 lg:sticky lg:top-0 lg:h-dvh lg:gap-14 lg:p-12">
        <p className="text-lg"><Brand light /></p>
        <div className="max-w-xl">
          <h1 className="text-2xl font-bold sm:text-3xl lg:text-4xl">{site.text('login').title}</h1>
          {site.text('login').body && <p className="mt-2 text-white/90">{site.text('login').body}</p>}
          <ul className="mt-8 hidden space-y-4 lg:block">
            {site.list('login_point').map((x) => {
              const Icon = iconOf(x.icon);
              return (
                <li key={x.key} className="flex items-start gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-white/25 bg-night/60"><Icon size={20} aria-hidden /></span>
                  <span><b className="block font-semibold">{x.title}</b><span className="text-sm text-white/90">{x.body}</span></span>
                </li>
              );
            })}
          </ul>
        </div>
      </section>
      <div className="flex flex-col px-4 pb-8 sm:px-8 lg:px-12">
        <div className="on-night flex items-center justify-end gap-2 py-3"><span className="mr-auto"><LocalNotice /></span><PrefButtons /></div>
        {/* A glass-like panel: the building shows through, blurred, and the form stays easy to read. */}
        <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center">
          <div className="rounded-3xl border border-white/25 bg-surface/80 p-5 text-ink shadow-2xl shadow-night/40 backdrop-blur-md sm:p-8">
            {children}
            <Disclaimer />
          </div>
        </main>
      </div>
    </div>
  );
}
