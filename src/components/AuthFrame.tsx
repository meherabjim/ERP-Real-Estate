import type { ReactNode } from 'react';
import { useApp } from '../context/App';
import { iconOf, useSite, useSiteImage } from '../lib/site';
// Photo of Dhaka by fsaleheen, CC0 (wordpress.org/photos/photo/71763e791f). See the README.
import city from '../assets/dhaka-city.webp';
import { Brand, LocalNotice, PrefButtons } from './shell';
import { Disclaimer } from './ui';

/** Login and consent: a photo beside the form on a computer, or above it on a phone. */
export default function AuthFrame({ children }: { children: ReactNode }) {
  const { tr } = useApp();
  const site = useSite();
  const photo = useSiteImage('login_photo', city);
  return (
    <div className="min-h-dvh bg-surface lg:grid lg:grid-cols-[minmax(0,1.2fr)_minmax(28rem,1fr)]">
      <section className="on-night relative isolate flex h-64 flex-col justify-between overflow-hidden bg-night p-5 text-white sm:h-72 sm:p-8 lg:sticky lg:top-0 lg:h-dvh lg:p-12">
        {photo.src && <img src={photo.src} alt={photo.custom ? '' : tr('ঢাকা শহরের বহুতল ভবন', 'High-rise buildings in Dhaka')} className="absolute inset-0 -z-20 size-full object-cover" />}
        <div className="absolute inset-0 -z-10 bg-linear-to-b from-night/60 via-night/20 via-30% to-night/90 to-70%" />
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
      <div className="flex flex-col bg-sunken/60 px-4 pb-8 sm:px-8 lg:px-12">
        <div className="flex items-center justify-end gap-2 py-3"><span className="mr-auto"><LocalNotice /></span><PrefButtons /></div>
        <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center">
          {children}
          <Disclaimer />
        </main>
      </div>
    </div>
  );
}
