/** Every application in one list: selling land, buying land or shares, investing, and flats. Each shows its next step. */
import { Link } from 'react-router-dom';
import { ArrowRight, Building, FileText, HandCoins, LandPlot, PieChart, type LucideIcon } from 'lucide-react';
import { useApp, useData, sharedRead } from '../context/App';
import { formatDate, formatMoney } from '../lib/format';
import type { Application, Booking, Offer, Stage } from '../lib/models';
import { findValue } from '../lib/names';
import type { FlatRequest } from '../lib/property';
import { StageBadge } from './land';
import { BookingBadge } from './market';
import { Badge, Card, Empty, Ready, type Tone } from './ui';
import type { ReactNode } from 'react';

export const FLAT_TONES: Record<FlatRequest['status'], Tone> = { requested: 'warn', approved: 'good', rejected: 'bad', cancelled: 'neutral' };

interface Row { key: string; at: string; icon: LucideIcon; kind: string; title: string; text: string; badge: ReactNode; next: string; to: string }

export default function MyRequests() {
  const { me, tr, pair, lang } = useApp();
  const result = useData('my-requests', async (b) => {
    const eq = { user_id: me!.id };
    const [apps, stages, bookings, offers, flats] = await Promise.all([
      me!.modules.includes('land') ? b.select<Application>('land_applications', { eq: { owner_id: me!.id } }) : [],
      b.select<Stage>('workflow_stages'), b.select<Booking>('offer_bookings', { eq }), sharedRead(b, 'list_offers', () => b.rpc<Offer[]>('list_offers')),
      b.select<FlatRequest>('flat_requests', { eq }),
    ]);
    return { apps, stages, bookings, offers, flats };
  });
  return (
    <Card title={tr('আমার সব আবেদন', 'All my applications')} subtitle={tr('কোনটি কোন ধাপে, আর এখন কী করতে হবে', 'Where each one is, and what to do next')}>
      <Ready result={result}>
        {({ apps, stages, bookings, offers, flats }) => {
          const rows: Row[] = [
            ...apps.map((a): Row => {
              const stage = stages.find((s) => s.code === a.stage);
              return {
                key: a.id, at: a.created_at, icon: LandPlot, kind: tr('জমি বিক্রি বা উন্নয়ন', 'Sell or develop land'),
                title: String(a.form_data.area_name ?? '') || a.ref_no, text: a.ref_no, badge: <StageBadge stage={stage} />, to: `/applications/${a.id}`,
                next: stage?.owner_can_edit ? (a.submitted_at ? tr('সংশোধন করে আবার জমা দিন', 'Correct it and submit it again') : tr('তথ্য ও কাগজ দিয়ে জমা দিন', 'Add the details and papers, then submit'))
                  : ['approved', 'rejected'].includes(stage?.kind ?? '') ? '' : tr('আমাদের টিম দেখছে', 'Our team is checking it'),
              };
            }),
            ...bookings.map((x): Row => {
              const o = offers.find((y) => y.id === x.offer_id);
              return {
                key: x.id, at: x.created_at, icon: o?.kind === 'invest' ? HandCoins : o?.kind === 'land' ? LandPlot : PieChart,
                kind: o ? pair(findValue('offers', 'kind', o.kind)) : '', title: o ? (lang === 'bn' ? o.title_bn : o.title_en) : x.ref_no,
                text: `${x.ref_no} · ${formatMoney(x.amount)}`, badge: <BookingBadge status={x.status} />, to: x.status === 'approved' ? '/payments?tab=dues' : '/portfolio',
                next: x.status === 'requested' ? tr('অনুমোদনের অপেক্ষায়, এখন টাকা দেবেন না', 'Waiting for approval. Do not pay yet')
                  : x.status === 'approved' ? tr('এখন টাকা জমা দিন', 'Pay now') : x.status === 'completed' ? tr('রেকর্ড দেখুন', 'See the record') : '',
              };
            }),
            ...flats.map((x): Row => ({
              key: x.id, at: x.created_at, icon: Building, kind: x.kind === 'sale' ? tr('ফ্ল্যাট বা দোকান কেনা', 'Buy a flat or shop') : tr('ফ্ল্যাট বা দোকান ভাড়া', 'Rent a flat or shop'),
              title: x.ref_no, text: formatMoney(x.price) + (x.kind === 'rent' ? tr(' প্রতি মাসে', ' a month') : ''),
              badge: <Badge tone={FLAT_TONES[x.status]}>{pair(findValue('flat_requests', 'status', x.status))}</Badge>, to: '/flats',
              next: x.status === 'requested' ? tr('অনুমোদনের অপেক্ষায়, এখন টাকা দেবেন না', 'Waiting for approval. Do not pay yet')
                : x.status === 'approved' ? tr('চুক্তি তৈরি হচ্ছে বা "আমার ফ্ল্যাট ও ভাড়া"-তে আছে', 'The agreement is being prepared, or is under "My flat and rent"') : '',
            })),
          ].sort((a, b) => b.at.localeCompare(a.at));
          if (!rows.length) return <Empty>{tr('এখনো কোনো আবেদন নেই। ওপরের বোতাম থেকে শুরু করুন।', 'You have no applications yet. Use the buttons above to start.')}</Empty>;
          return (
            <ul className="divide-y divide-line">
              {rows.map((r) => (
                <li key={r.key}>
                  <Link to={r.to} className="-mx-2 flex flex-wrap items-center gap-3 rounded-lg px-2 py-3 text-sm hover:bg-sunken">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-strong"><r.icon size={19} aria-hidden /></span>
                    <span className="min-w-0 flex-1 basis-52">
                      <b className="block font-semibold">{r.title}</b>
                      <span className="block text-muted">{[r.kind, r.text, formatDate(r.at)].filter(Boolean).join(' · ')}</span>
                      {r.next && <span className="block font-medium text-accent">{r.next}</span>}
                    </span>
                    {r.badge}<ArrowRight size={17} className="shrink-0 text-muted" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          );
        }}
      </Ready>
      <Link to="/applications" className="btn mt-3"><FileText size={16} aria-hidden />{tr('জমির আবেদন ও কাগজ', 'Land applications and papers')}</Link>
    </Card>
  );
}
