import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp, useData } from '../context/App';
import type { CashRow, Due, FileRow, Payment } from '../lib/models';
import { METHODS, PAYMENT_STATUS } from '../lib/models';
import { systemText } from '../lib/names';
import { formatDate, formatDateTime, formatMoney, parseNumber, today } from '../lib/format';
import {
  ActionButton, Badge, Card, Empty, FileButton, FormDialog, Notice, PageHeader, Ready, TableScroll, Tabs, UploadButton,
} from '../components/ui';

export function PaymentBadge({ status }: { status: Payment['status'] }) {
  const { pair } = useApp();
  return <Badge tone={PAYMENT_STATUS[status][2]}>{pair(PAYMENT_STATUS[status])}</Badge>;
}

export default function Payments() {
  const { me, tr } = useApp();
  const user = me!;
  const admin = user.role === 'super_admin';
  const checker = admin || (user.role === 'staff' && user.can_verify_cash && user.queues.includes('payment_verification'));
  const [params, setParams] = useSearchParams();
  const tabs: [string, string][] = [
    ...(checker ? [['work', tr('কাজের তালিকা', 'Work queue')] as [string, string]] : []),
    ...(user.role === 'staff' ? [] : [
      ['dues', admin ? tr('সব পাওনা', 'All dues') : tr('বাকি ও পেমেন্ট', 'Dues')] as [string, string],
      ['ledger', admin ? tr('লেজার', 'Ledger') : tr('আমার পেমেন্ট ও রসিদ', 'My payments and receipts')] as [string, string],
    ]),
  ];
  const tab = tabs.some(([id]) => id === params.get('tab')) ? params.get('tab')! : tabs[0]?.[0];
  return (
    <div>
      <PageHeader title={tr('পেমেন্ট', 'Payments')} />
      {params.get('returned') && (
        <Notice className="mb-4">
          {tr('গেটওয়ে থেকে নিশ্চিত হলে পেমেন্টের অবস্থা বদলাবে। কয়েক মিনিট লাগতে পারে।', 'The status changes after the gateway confirms the payment. This can take a few minutes.')}
        </Notice>
      )}
      {!tab && <Notice>{tr('আপনার জন্য পেমেন্টের কোনো কাজ নেই।', 'You have no payment work.')}</Notice>}
      {tabs.length > 1 && <Tabs tabs={tabs} value={tab} onChange={(id) => setParams({ tab: id }, { replace: true })} />}
      {tab === 'work' && <Work admin={admin} />}
      {tab === 'dues' && <Dues admin={admin} />}
      {tab === 'ledger' && <Ledger admin={admin} />}
    </div>
  );
}

function Work({ admin }: { admin: boolean }) {
  const { backend, run, tr, label, pair, typed } = useApp();
  const [verifying, setVerifying] = useState<CashRow | null>(null);
  const [rejecting, setRejecting] = useState<{ id: string; ref_no: string } | null>(null);
  const [resolving, setResolving] = useState<string | null>(null);
  const result = useData('payment-work', async (b) => {
    const [cash, receipts, waiting, dues, reviews] = await Promise.all([
      b.rpc<CashRow[]>('cash_queue'),
      b.select<FileRow>('files', { eq: { kind: 'receipt' } }),
      admin ? b.select<Payment>('payments', { eq: { status: 'awaiting_approval' }, order: 'created_at' }) : [],
      admin ? b.rpc<Due[]>('list_dues') : [],
      admin ? b.rpc<{ tran_id: string; at: string; detail: string; ref_no: string; payer_name: string; amount: number }[]>('gateway_reviews') : [],
    ]);
    return { cash, receipts, waiting, dues, reviews };
  });

  return (
    <Ready result={result}>
      {({ cash, receipts, waiting, dues, reviews }) => (
        <div className="space-y-5">
          {reviews.length > 0 && (
            <Card
              title={tr('গেটওয়ের সাথে মিলিয়ে দেখুন', 'Check with the gateway')}
              subtitle={tr('গেটওয়ের প্যানেলে টাকা মিলিয়ে দেখুন, দরকার হলে সেখান থেকে ফেরত দিন, তারপর ফল লিখুন। এতে পেমেন্টের অবস্থা বদলায় না।', 'Check the money in the gateway panel, refund it there if needed, then record what you found. This does not change the payment status.')}
            >
              <ul className="divide-y divide-line text-sm">
                {reviews.map((r) => (
                  <li key={r.tran_id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <span className="min-w-0">
                      <b className="font-medium">{r.ref_no} · {typed(r.payer_name)} · {formatMoney(r.amount)}</b>
                      <span className="block text-muted">{pair(systemText(r.detail))}</span>
                      <span className="block text-xs text-muted">{r.tran_id} · {formatDateTime(r.at)}</span>
                    </span>
                    <button type="button" className="btn" onClick={() => setResolving(r.tran_id)}>{tr('ফল লিখুন', 'Record result')}</button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {admin && (
            <Card title={tr('অনুমোদনের অপেক্ষায়', 'Awaiting approval')} subtitle={tr('ব্যবহারকারীর সীমার বেশি টাকার পেমেন্ট', 'Payments above the user’s limit')}>
              {waiting.length === 0 && <Empty>{tr('অনুমোদনের অপেক্ষায় কিছু নেই।', 'Nothing is waiting for approval.')}</Empty>}
              <ul className="divide-y divide-line text-sm">
                {waiting.map((p) => {
                  const due = dues.find((d) => d.id === p.due_id);
                  return (
                    <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                      <span>
                        <b className="font-medium">{p.ref_no} · {typed(due?.user_name)}</b>
                        <span className="block text-muted">{label(due)} · {pair(METHODS[p.method])} · {formatDate(p.paid_on)}</span>
                      </span>
                      <span className="flex flex-wrap items-center gap-2">
                        <b className="font-semibold">{formatMoney(p.amount)}</b>
                        <ActionButton className="btn btn-primary" onClick={() => run(() => backend.rpc('approve_payment', { p_id: p.id }), tr('পেমেন্ট অনুমোদিত।', 'Payment approved.'))}>{tr('অনুমোদন', 'Approve')}</ActionButton>
                        <button type="button" className="btn btn-danger" onClick={() => setRejecting(p)}>{tr('বাতিল', 'Reject')}</button>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
          <Card title={tr('নগদ পেমেন্ট যাচাই', 'Cash to verify')} subtitle={tr('টাকা হাতে পেয়ে রসিদ দেওয়ার পরেই যাচাই করুন', 'Verify only after you have the money and have given a receipt')}>
            {cash.length === 0 && <Empty>{tr('যাচাই করার মতো নগদ পেমেন্ট নেই।', 'There is no cash to verify.')}</Empty>}
            <ul className="divide-y divide-line text-sm">
              {cash.map((c) => (
                <li key={c.id} className="space-y-2 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <b className="font-medium">{c.ref_no} · {typed(c.payer_name)}</b>
                      <span className="block text-muted">{label(c)} · {formatDate(c.paid_on)}</span>
                      {c.note && <span className="block">{c.note}</span>}
                    </span>
                    <b className="font-semibold">{formatMoney(c.amount)}</b>
                  </div>
                  <ul>{receipts.filter((f) => f.ref_id === c.id).map((f) => <li key={f.id}><FileButton id={f.id} name={f.name} /></li>)}</ul>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn btn-primary" onClick={() => setVerifying(c)}>{tr('যাচাই করুন', 'Verify')}</button>
                    <UploadButton kind="receipt" refId={c.id} label={tr('রসিদের ছবি', 'Receipt image')} />
                    <button type="button" className="btn btn-danger" onClick={() => setRejecting(c)}>{tr('বাতিল', 'Reject')}</button>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
          {verifying && (
            <FormDialog
              title={`${verifying.ref_no} · ${formatMoney(verifying.amount)}`} saveLabel={tr('যাচাই করুন', 'Verify')} success={tr('নগদ পেমেন্ট যাচাই হয়েছে।', 'Cash payment verified.')}
              onClose={() => setVerifying(null)} fields={[{ name: 'receipt', label: tr('রসিদ নম্বর', 'Receipt number'), required: true, full: true }]}
              onSave={(v) => backend.rpc('verify_cash_payment', { p_id: verifying.id, p_receipt_no: v.receipt ?? '' })}
            />
          )}
          {rejecting && <RejectDialog payment={rejecting} onClose={() => setRejecting(null)} />}
          {resolving && (
            <FormDialog
              title={tr('যাচাইয়ের ফল', 'Result of the check')} onClose={() => setResolving(null)}
              fields={[{ name: 'note', label: tr('কী পেয়েছেন ও কী করেছেন', 'What you found and did'), type: 'textarea', required: true }]}
              onSave={(v) => backend.rpc('resolve_gateway_review', { p_tran_id: resolving, p_note: v.note ?? '' })}
            />
          )}
        </div>
      )}
    </Ready>
  );
}

function RejectDialog({ payment, onClose }: { payment: { id: string; ref_no: string }; onClose: () => void }) {
  const { backend, tr } = useApp();
  return (
    <FormDialog
      title={`${payment.ref_no}: ${tr('পেমেন্ট বাতিল', 'cancel payment')}`} danger saveLabel={tr('বাতিল করুন', 'Cancel payment')}
      success={tr('পেমেন্ট বাতিল হয়েছে।', 'Payment cancelled.')} onClose={onClose}
      fields={[{ name: 'reason', label: tr('কারণ', 'Reason'), type: 'textarea', required: true }]}
      onSave={(v) => backend.rpc('reject_payment', { p_id: payment.id, p_reason: v.reason ?? '' })}
    />
  );
}

/** Sends the user to the gateway. The result comes back only through the signed server message. */
function useGateway() {
  const { backend } = useApp();
  const navigate = useNavigate();
  return async (paymentId: string) => {
    const { url } = await backend.invoke<{ url: string }>('payment-init', { payment_id: paymentId });
    if (url.startsWith('#/')) navigate(url.slice(1)); // the demo gateway
    else if (url.startsWith('https://')) window.location.assign(url);
  };
}

function Dues({ admin }: { admin: boolean }) {
  const { backend, tr, label, typed } = useApp();
  const [paying, setPaying] = useState<Due | null>(null);
  const [waiving, setWaiving] = useState<Due | null>(null);
  const result = useData('dues', (b) => b.rpc<Due[]>('list_dues'));
  return (
    <Card>
      <Ready result={result}>
        {(dues) => (
          <>
            {dues.length === 0 && <Empty>{tr('কোনো পাওনা নেই।', 'There are no dues.')}</Empty>}
            <ul className="divide-y divide-line text-sm">
              {dues.map((d) => {
                const left = Math.round((d.balance - d.pending) * 100) / 100;
                return (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <span className="min-w-0">
                      <b className="font-medium">{label(d)}{d.ref_no && ` (${d.ref_no})`}</b>
                      <span className="block text-muted">
                        {admin && `${typed(d.user_name)} · `}{tr('শেষ তারিখ', 'Due')} {formatDate(d.due_date)} · {tr('মোট', 'Total')} {formatMoney(d.amount)} · {tr('পরিশোধ', 'Paid')} {formatMoney(d.paid)}
                        {d.pending > 0 && ` · ${tr('অপেক্ষায়', 'Pending')} ${formatMoney(d.pending)}`}
                      </span>
                      {d.waived_reason && <span className="block text-muted">{tr('মওকুফ', 'Waived')}: {d.waived_reason}</span>}
                    </span>
                    <span className="flex flex-wrap items-center gap-2">
                      {d.waived_reason ? <Badge>{tr('মওকুফ', 'Waived')}</Badge>
                        : d.balance <= 0 ? <Badge tone="good">{tr('পরিশোধিত', 'Paid')}</Badge>
                          : d.due_date < today() ? <Badge tone="bad">{tr('তারিখ পার হয়েছে', 'Overdue')}</Badge> : null}
                      {d.balance > 0 && <b className="font-semibold">{formatMoney(d.balance)}</b>}
                      {!admin && left > 0 && <button type="button" className="btn btn-primary" onClick={() => setPaying(d)}>{tr('পেমেন্ট করুন', 'Pay')}</button>}
                      {admin && d.balance > 0 && <button type="button" className="btn" onClick={() => setWaiving(d)}>{tr('মওকুফ', 'Waive')}</button>}
                    </span>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Ready>
      {paying && <PayDialog due={paying} onClose={() => setPaying(null)} />}
      {waiving && (
        <FormDialog
          title={`${label(waiving)}: ${tr('মওকুফ', 'waive')}`} onClose={() => setWaiving(null)} danger saveLabel={tr('মওকুফ করুন', 'Waive')}
          fields={[{ name: 'reason', label: tr('কারণ', 'Reason'), type: 'textarea', required: true }]}
          onSave={(v) => backend.rpc('waive_due', { p_due: waiving.id, p_reason: v.reason ?? '' })}
        >
          <p className="text-sm">{tr('যা বাকি আছে তা আর দিতে হবে না। এটি পরে ফেরানো যাবে না।', 'The rest no longer has to be paid. This cannot be undone.')}</p>
        </FormDialog>
      )}
    </Card>
  );
}

function PayDialog({ due, onClose }: { due: Due; onClose: () => void }) {
  const { backend, me, tr, pair, notify, explain, label } = useApp();
  const user = me!;
  const openGateway = useGateway();
  // Trying again with the same key can never create a second payment.
  const [key] = useState(() => crypto.randomUUID());
  // Hiding a method is only a convenience. The server blocks it too.
  const methods = [
    ...(user.can_pay_online && due.module !== 'investment' ? ['online'] : []),
    ...(user.can_pay_cash ? ['cash'] : []),
  ];
  if (!methods.length) {
    return (
      <FormDialog title={label(due)} fields={[]} onClose={onClose} saveLabel={tr('ঠিক আছে', 'OK')} success={tr('অ্যাডমিনের সাথে যোগাযোগ করুন।', 'Please contact the admin.')} onSave={async () => {}}>
        <Notice tone="warn">{tr('আপনার জন্য কোনো পেমেন্টের উপায় চালু নেই। অ্যাডমিনের সাথে যোগাযোগ করুন।', 'No payment method is switched on for you. Please contact the admin.')}</Notice>
      </FormDialog>
    );
  }
  return (
    <FormDialog
      title={label(due)} onClose={onClose} saveLabel={tr('এগিয়ে যান', 'Continue')} success={tr('পেমেন্টের অনুরোধ জমা হয়েছে।', 'Payment request submitted.')}
      initial={{ method: methods[0], amount: String(Math.round((due.balance - due.pending) * 100) / 100), date: today(), note: '' }}
      fields={[
        { name: 'method', label: tr('কীভাবে দেবেন', 'Method'), type: 'select', options: methods.map((m) => ({ value: m, label: pair(METHODS[m]) })) },
        { name: 'amount', label: tr('টাকার পরিমাণ', 'Amount'), type: 'number', required: true },
        { name: 'date', label: tr('নগদ দেওয়ার তারিখ (শুধু নগদে)', 'Date cash was paid (cash only)'), type: 'date' },
        { name: 'note', label: tr('নোট', 'Note') },
      ]}
      onSave={async (v) => {
        const id = await backend.rpc<string>('create_payment', {
          p_due: due.id, p_method: v.method, p_amount: parseNumber(v.amount), p_paid_on: v.date || null, p_note: v.note ?? '', p_request_key: key,
        });
        if (v.method !== 'online') return;
        const [payment] = await backend.select<Payment>('payments', { eq: { id } });
        if (payment?.status !== 'pending_verification') return; // it needs approval first
        // The payment is saved, so if the gateway fails the user can continue it from the payments list.
        try { await openGateway(id); } catch (e) { setTimeout(() => notify(explain(e), 'bad'), 0); }
      }}
    >
      {user.approval_threshold !== null && (
        <Notice>
          {tr(
            `এই পাওনায় মোট ${formatMoney(user.approval_threshold)}-এর বেশি দিলে আগে অ্যাডমিনের অনুমোদন লাগবে।`,
            `Paying more than ${formatMoney(user.approval_threshold)} in total towards this due needs admin approval first.`,
          )}
        </Notice>
      )}
    </FormDialog>
  );
}

function Ledger({ admin }: { admin: boolean }) {
  const { backend, me, run, tr, pair, label, typed } = useApp();
  const openGateway = useGateway();
  const [refunding, setRefunding] = useState<{ payment: Payment; left: number; key: string } | null>(null);
  const [cancelling, setCancelling] = useState<Payment | null>(null);
  const result = useData('ledger', async (b) => {
    const [payments, dues, receipts] = await Promise.all([
      b.select<Payment>('payments', { order: 'created_at', desc: true, limit: 500 }),
      b.rpc<Due[]>('list_dues'),
      b.select<FileRow>('files', { eq: { kind: 'receipt' } }),
    ]);
    return { payments, dues, receipts };
  });
  return (
    <Card subtitle={tr('প্রতিটি পেমেন্ট ও ফেরত আলাদা সারিতে থাকে', 'Each payment and refund has its own row')} title={admin ? tr('লেজার', 'Ledger') : tr('আমার পেমেন্ট', 'My payments')}>
      <Ready result={result}>
        {({ payments, dues, receipts }) => (payments.length === 0 ? <Empty>{tr('কোনো পেমেন্ট নেই।', 'There are no payments.')}</Empty> : (
          <TableScroll>
            <table className="table min-w-[44rem]">
              <thead>
                <tr>
                  <th>{tr('পেমেন্ট', 'Payment')}</th><th>{tr('তারিখ', 'Date')}</th><th className="num">{tr('টাকা', 'Amount')}</th>
                  <th>{tr('অবস্থা', 'Status')}</th><th><span className="sr-only">{tr('কাজ', 'Actions')}</span></th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => {
                  const due = dues.find((d) => d.id === p.due_id);
                  const own = p.payer_id === me!.id;
                  const refunded = payments.filter((x) => x.refund_of === p.id).reduce((a, x) => a + x.amount, 0);
                  const left = Math.round((p.amount - refunded) * 100) / 100;
                  const open = ['awaiting_approval', 'pending_verification'].includes(p.status);
                  return (
                    <tr key={p.id}>
                      <td>
                        <b className="font-medium">{p.ref_no}</b>{admin && ` · ${typed(due?.user_name)}`}
                        <span className="block text-muted">{label(due)} · {pair(METHODS[p.method])}</span>
                        {p.receipt_no && <span className="block text-muted">{tr('রসিদ', 'Receipt')}: {p.receipt_no}</span>}
                        {p.refund_of && <span className="block text-muted">{tr('যে পেমেন্টের ফেরত', 'Refund of')}: {payments.find((x) => x.id === p.refund_of)?.ref_no}</span>}
                        {(p.reject_reason || p.note) && <span className="block text-muted">{pair(systemText(p.reject_reason || p.note))}</span>}
                        {receipts.filter((f) => f.ref_id === p.id).map((f) => <div key={f.id}><FileButton id={f.id} name={f.name} /></div>)}
                      </td>
                      <td className="whitespace-nowrap">{formatDate(p.paid_on)}</td>
                      <td className="num font-medium">{formatMoney(p.entry_type === 'refund' ? -p.amount : p.amount)}</td>
                      <td><PaymentBadge status={p.status} /></td>
                      <td>
                        <div className="flex flex-wrap justify-end gap-2">
                          {own && p.method === 'online' && p.status === 'pending_verification' && (
                            <ActionButton className="btn btn-primary" onClick={() => run(() => openGateway(p.id))}>{tr('এখন পরিশোধ করুন', 'Pay now')}</ActionButton>
                          )}
                          {own && p.method === 'cash' && open && <UploadButton kind="receipt" refId={p.id} label={tr('রসিদ দিন', 'Add receipt')} />}
                          {(own || admin) && open && <button type="button" className="btn" onClick={() => setCancelling(p)}>{tr('বাতিল', 'Cancel')}</button>}
                          {admin && !own && ['paid', 'verified'].includes(p.status) && left > 0 && (
                            <button type="button" className="btn" onClick={() => setRefunding({ payment: p, left, key: crypto.randomUUID() })}>{tr('ফেরত', 'Refund')}</button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {payments.length === 500 && <p className="mt-2 text-sm text-muted">{tr('সর্বশেষ 500টি দেখানো হচ্ছে।', 'Showing the latest 500.')}</p>}
          </TableScroll>
        ))}
      </Ready>
      {cancelling && <RejectDialog payment={cancelling} onClose={() => setCancelling(null)} />}
      {refunding && (
        <FormDialog
          title={`${refunding.payment.ref_no}: ${tr('ফেরত রেকর্ড', 'record refund')}`} onClose={() => setRefunding(null)} saveLabel={tr('ফেরত রেকর্ড করুন', 'Record refund')}
          initial={{ amount: String(refunding.left) }}
          fields={[
            { name: 'amount', label: tr('ফেরতের পরিমাণ', 'Refund amount'), type: 'number', required: true },
            { name: 'reason', label: tr('কারণ', 'Reason'), type: 'textarea', required: true },
          ]}
          onSave={(v) => backend.rpc('refund_payment', {
            p_id: refunding.payment.id, p_amount: parseNumber(v.amount), p_reason: v.reason ?? '', p_request_key: refunding.key,
          })}
        >
          <Notice tone="warn">
            {tr('এটি শুধু রেকর্ড রাখে, টাকা পাঠায় না। আগে গেটওয়ে থেকে বা নগদে টাকা ফেরত দিন।', 'This only records the refund and does not send money. First return the money through the gateway or in cash.')}
          </Notice>
        </FormDialog>
      )}
    </Card>
  );
}
