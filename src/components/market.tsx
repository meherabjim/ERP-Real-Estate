/** Pieces shared by the market, portfolio and dashboard pages. */
import { onUserChange } from '../lib/memory';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, HandCoins, LandPlot, MapPin, PieChart } from 'lucide-react';
import { useApp } from '../context/App';
import { loadFile } from '../lib/files';
import type { Booking, Offer } from '../lib/models';
import { formatDate, formatMoney, formatNumber } from '../lib/format';
import { findValue } from '../lib/names';
import { Badge, Notice, type Tone } from './ui';

const OFFER_TONES: Record<Offer['status'], Tone> = { draft: 'neutral', upcoming: 'accent', open: 'good', closed: 'neutral' };
const BOOKING_TONES: Record<Booking['status'], Tone> = {
  requested: 'warn', approved: 'accent', completed: 'good', rejected: 'bad', cancelled: 'neutral', expired: 'neutral',
};

export function OfferBadge({ status }: { status: Offer['status'] }) {
  const { pair } = useApp();
  return <Badge tone={OFFER_TONES[status]}>{pair(findValue('offers', 'status', status))}</Badge>;
}
export function BookingBadge({ status }: { status: Booking['status'] }) {
  const { pair } = useApp();
  return <Badge tone={BOOKING_TONES[status]}>{pair(findValue('offer_bookings', 'status', status))}</Badge>;
}

/** Photos already opened, so moving between pages does not download them again. */
const opened = new Map<string, Promise<string>>();
onUserChange(() => {
  opened.forEach((photo) => photo.then((url) => URL.revokeObjectURL(url), () => {}));
  opened.clear();
});

/** `quiet` shows nothing until the photo is ready, so a picture behind it stays visible. */
export function OfferPhoto({ id, alt, className = '', quiet = false }: { id: string | null; alt: string; className?: string; quiet?: boolean }) {
  const { backend } = useApp();
  const [url, setUrl] = useState<string | null>(null);
  const [tooSmall, setTooSmall] = useState(false);
  useEffect(() => {
    setUrl(null);
    setTooSmall(false);
    if (!id) return undefined;
    let active = true;
    if (!opened.has(id)) opened.set(id, loadFile(backend, id).then((blob) => URL.createObjectURL(blob)));
    opened.get(id)!.then((u) => { if (active) setUrl(u); }, () => opened.delete(id)); // a failed photo is tried again next time
    return () => { active = false; };
  }, [backend, id]);
  // A tiny image, such as a one-pixel sample, would stretch into a block of colour.
  return url && !tooSmall
    ? <img src={url} alt={alt} className={`object-cover ${className}`} onLoad={(e) => setTooSmall(e.currentTarget.naturalWidth < 40)} />
    : quiet ? null : <div className={`grid place-items-center bg-linear-to-br from-accent-soft to-sunken text-accent ${className}`}><Building2 size={44} aria-hidden /></div>;
}

/** Units in words: shares, or a whole plot. */
export function useUnits() {
  const { tr } = useApp();
  return (kind: Offer['kind'], n: number) => (kind === 'land'
    ? tr(`${formatNumber(n)}টি প্লট`, `${formatNumber(n)} ${n === 1 ? 'plot' : 'plots'}`)
    : tr(`${formatNumber(n)}টি শেয়ার`, `${formatNumber(n)} ${n === 1 ? 'share' : 'shares'}`));
}

export function Availability({ offer: o }: { offer: Offer }) {
  const { tr } = useApp();
  const units = useUnits();
  const taken = o.total_units - o.available;
  return (
    <div className="text-sm">
      <p className="mb-1 flex justify-between gap-3">
        <span className="text-muted">{tr('খালি আছে', 'Available')}</span>
        <b className="font-semibold">{units(o.kind, o.available)}{o.kind !== 'land' && ` / ${formatNumber(o.total_units)}`}</b>
      </p>
      {o.kind !== 'land' && (
        <span className="block h-2 rounded-full bg-sunken" aria-hidden>
          <span className="block h-full rounded-full bg-accent" style={{ width: `${(taken / o.total_units) * 100}%` }} />
        </span>
      )}
    </div>
  );
}

export function OfferCard({ offer: o }: { offer: Offer }) {
  const { tr, lang, pair } = useApp();
  const title = lang === 'bn' ? o.title_bn : o.title_en;
  const Icon = o.kind === 'land' ? LandPlot : o.kind === 'invest' ? HandCoins : PieChart;
  return (
    <Link to={`/market/${o.id}`} className="card group flex h-full flex-col overflow-hidden p-0! transition-shadow hover:border-accent hover:shadow-md">
      <div className="relative">
        <OfferPhoto id={o.photo_id} alt={title} className="aspect-16/10 w-full" />
        <span className="absolute top-3 left-3 rounded-md bg-surface p-0.5"><OfferBadge status={o.status} /></span>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <p className="flex items-center gap-1.5 text-xs font-medium text-accent"><Icon size={15} aria-hidden />{pair(findValue('offers', 'kind', o.kind))}</p>
        <h3 className="font-semibold group-hover:text-accent">{title}</h3>
        <p className="flex gap-1.5 text-sm text-muted"><MapPin size={16} className="mt-1 shrink-0" aria-hidden />{lang === 'bn' ? o.address_bn : o.address_en}</p>
        <div className="mt-auto space-y-3 pt-2">
          <p>
            <b className="text-xl font-semibold">{formatMoney(o.unit_price)}</b>{' '}
            <span className="text-sm text-muted">{o.kind === 'land' ? tr('পুরো প্লট', 'for the whole plot') : tr('প্রতি শেয়ার', 'per share')}</span>
          </p>
          <Availability offer={o} />
          {o.status === 'upcoming' && o.opens_on && <p className="text-sm text-muted">{tr('শুরু হতে পারে', 'Planned start')}: {formatDate(o.opens_on)}</p>}
        </div>
      </div>
    </Link>
  );
}

export function MarketNotice() {
  const { tr } = useApp();
  return (
    <Notice tone="warn">
      {tr(
        'এখানে লাভের কোনো নিশ্চয়তা নেই। সিদ্ধান্ত নেওয়ার আগে কাগজপত্র নিজের আইনজীবীকে দেখান। অ্যাপের মালিকানার রেকর্ড নিবন্ধিত দলিলের বিকল্প নয়।',
        'No profit is guaranteed. Have your own lawyer check the documents before you decide. The ownership record in this app does not replace a registered deed.',
      )}
    </Notice>
  );
}

/** The map comes from OpenStreetMap, so it loads only when someone asks for it. */
export function LocationMap({ latitude, longitude, title }: { latitude: number; longitude: number; title: string }) {
  const { tr } = useApp();
  const [shown, setShown] = useState(false);
  const d = 0.006;
  const box = [longitude - d, latitude - d, longitude + d, latitude + d].join(',');
  return (
    <div className="space-y-2">
      {shown ? (
        <iframe
          title={title} loading="lazy" className="h-80 w-full rounded-xl border border-line" referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin"
          src={`https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(box)}&layer=mapnik&marker=${latitude}%2C${longitude}`}
        />
      ) : (
        <button type="button" className="grid h-44 w-full place-items-center rounded-xl border border-dashed border-line bg-sunken text-accent hover:border-accent" onClick={() => setShown(true)}>
          <span className="flex flex-col items-center gap-2 text-sm font-medium"><MapPin size={28} aria-hidden />{tr('ম্যাপে জায়গাটি দেখুন', 'Show the location on a map')}</span>
        </button>
      )}
      <a
        className="text-sm text-accent hover:underline" target="_blank" rel="noreferrer noopener"
        href={`https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=17/${latitude}/${longitude}`}
      >
        {tr('বড় ম্যাপ খুলুন', 'Open a larger map')} ({latitude}, {longitude})
      </a>
    </div>
  );
}
