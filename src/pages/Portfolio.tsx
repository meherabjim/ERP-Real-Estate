import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { BookingBadge, MarketNotice, useUnits } from '../components/market';
import { useApp, useData } from '../context/App';
import type { Booking, Due, Offer, OwnershipEntry } from '../lib/models';
import { findValue, systemText } from '../lib/names';
import { formatDate, formatDateTime, formatMoney } from '../lib/format';
import { Card, Empty, FormDialog, PageHeader, Ready, TableScroll } from '../components/ui';

/** The signed-in person's bookings and ownership records. */
export default function Portfolio() {
  const { backend, me, tr, lang, pair, typed } = useApp();
  const units = useUnits();
  const [cancelling, setCancelling] = useState<Booking | null>(null);
  const result = useData('portfolio', async (b) => {
    const eq = { user_id: me!.id };
    const [offers, bookings, ledger, dues] = await Promise.all([
      b.rpc<Offer[]>('list_offers'), b.select<Booking>('offer_bookings', { eq, order: 'created_at', desc: true }),
      b.select<OwnershipEntry>('ownership_ledger', { eq, order: 'id' }), b.rpc<Due[]>('list_dues'),
    ]);
    return { offers: Object.fromEntries(offers.map((o) => [o.id, o])) as Record<string, Offer>, bookings, ledger, dues };
  });
  return (
    <div className="space-y-5">
      <PageHeader title={tr('আমার জমি ও শেয়ার', 'My land and shares')} subtitle={typed(me!.full_name)}>
        <button type="button" className="btn" onClick={() => window.print()}><Printer size={16} aria-hidden />{tr('প্রিন্ট বা PDF', 'Print or PDF')}</button>
      </PageHeader>
      <MarketNotice />
      <Ready result={result}>
        {({ offers, bookings, ledger, dues }) => {
          const title = (id: string) => (offers[id] ? (lang === 'bn' ? offers[id].title_bn : offers[id].title_en) : '—');
          const kind = (id: string) => offers[id]?.kind ?? 'share';
          const owned = new Map<string, number>();
          for (const x of ledger) owned.set(x.offer_id, (owned.get(x.offer_id) ?? 0) + x.units);
          const holdings = [...owned].filter(([, n]) => n > 0);
          return (
            <>
              <Card title={tr('যা আমার নামে আছে', 'What I own')} subtitle={tr('পুরো টাকা যাচাই হলে এখানে নিজে থেকে যোগ হয়', 'Added automatically once your full payment is confirmed')}>
                {!holdings.length && <Empty>{tr('এখনো কিছু নেই।', 'Nothing yet.')}</Empty>}
                <ul className="grid gap-3 sm:grid-cols-2">
                  {holdings.map(([id, n]) => (
                    <li key={id} className="rounded-xl bg-sunken p-4">
                      <p className="text-2xl font-semibold">{units(kind(id), n)}</p>
                      <Link to={`/market/${id}`} className="text-sm text-accent hover:underline">{title(id)}</Link>
                      <p className="text-sm text-muted">{offers[id] && (lang === 'bn' ? offers[id].address_bn : offers[id].address_en)}</p>
                    </li>
                  ))}
                </ul>
              </Card>
              <Card title={tr('আমার বুকিং', 'My bookings')} action={<Link to="/market" className="btn btn-primary">{tr('জমি ও শেয়ার দেখুন', 'See land and shares')}</Link>}>
                {!bookings.length && <Empty>{tr('এখনো কোনো বুকিং নেই।', 'You have no bookings yet.')}</Empty>}
                <ul className="divide-y divide-line text-sm">
                  {bookings.map((b) => {
                    const due = dues.find((d) => d.id === b.due_id);
                    return (
                      <li key={b.id} className="flex flex-wrap items-center gap-3 py-3">
                        <span className="min-w-0 flex-1 basis-60">
                          <b className="font-semibold">{title(b.offer_id)}</b>
                          <span className="block text-muted">{b.ref_no} · {units(kind(b.offer_id), b.units)} · {formatMoney(b.amount)}</span>
                          {b.status === 'approved' && due && (
                            <span className="block text-warn">{tr(`বাকি ${formatMoney(due.balance)}, শেষ তারিখ ${formatDate(due.due_date)}`, `${formatMoney(due.balance)} left to pay by ${formatDate(due.due_date)}`)}</span>
                          )}
                          {b.reason && ['rejected', 'cancelled', 'expired'].includes(b.status) && <span className="block text-muted">{tr('কারণ', 'Reason')}: {pair(systemText(b.reason))}</span>}
                        </span>
                        <BookingBadge status={b.status} />
                        {b.status === 'approved' && <Link to="/payments?tab=dues" className="btn btn-primary no-print">{tr('টাকা জমা দিন', 'Pay')}</Link>}
                        {(b.status === 'requested' || (b.status === 'approved' && due && due.paid === 0 && due.pending === 0)) && (
                          <button type="button" className="btn no-print" onClick={() => setCancelling(b)}>{tr('বুকিং বাতিল', 'Cancel')}</button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </Card>
              {ledger.length > 0 && (
                <Card title={tr('মালিকানার রেকর্ড', 'Ownership records')} subtitle={tr('এই রেকর্ড কেউ বদলাতে বা মুছতে পারেন না', 'These records cannot be edited or deleted')}>
                  <TableScroll>
                    <table className="table">
                      <thead><tr><th>{tr('সময়', 'Time')}</th><th>{tr('অফার', 'Offer')}</th><th>{tr('ঘটনা', 'Event')}</th><th className="num">{tr('পরিমাণ', 'Units')}</th></tr></thead>
                      <tbody>
                        {ledger.map((x) => (
                          <tr key={x.id}><td>{formatDateTime(x.at)}</td><td>{title(x.offer_id)}</td><td>{pair(findValue('ownership_ledger', 'entry', x.entry))}</td><td className="num">{x.units > 0 ? '+' : '−'}{Math.abs(x.units)}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </TableScroll>
                </Card>
              )}
            </>
          );
        }}
      </Ready>
      {cancelling && (
        <FormDialog
          title={cancelling.ref_no} danger saveLabel={tr('বুকিং বাতিল করুন', 'Cancel booking')} success={tr('বুকিং বাতিল হয়েছে।', 'Booking cancelled.')}
          fields={[]} onClose={() => setCancelling(null)} onSave={() => backend.rpc('cancel_booking', { p_id: cancelling.id })}
        >
          <p className="text-sm">{tr('বাতিল করলে অন্য কেউ এটি বুক করতে পারবেন।', 'If you cancel, someone else can book it.')}</p>
        </FormDialog>
      )}
    </div>
  );
}
