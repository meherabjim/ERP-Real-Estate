/** Unsent messages, and the payment page that only the sample-data version uses. */
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { MessageSquare } from 'lucide-react';
import { useApp, useData } from '../context/App';
import { formatDateTime, formatMoney } from '../lib/format';
import { useCanSeeMessages } from '../components/shell';
import { ActionButton, Card, Dialog, Empty, Notice, PageHeader, Ready } from '../components/ui';

function Inbox() {
  const { tr, typed } = useApp();
  const result = useData('messages', (b) => b.inbox!());
  return (
    <>
      <Notice className="mb-4">{tr('SMS বা ইমেইল কোম্পানি যুক্ত না থাকলে বার্তা পাঠানো যায় না। এখানে কোড থাকতে পারে, তাই নিশ্চিত না হয়ে কাউকে জানাবেন না। শুধু সার্ভার চালানো কম্পিউটারে অ্যাডমিন এগুলো দেখতে পারেন, আর প্রতিবার দেখার রেকর্ড থাকে।', 'Messages cannot be sent until an SMS or email company is connected. They can contain codes, so be sure who a person is before passing one on. Only an admin using the server’s own computer can see them, and every view is logged.')}</Notice>
      <Ready result={result}>
        {(rows) => (rows.length === 0 ? <Empty>{tr('কোনো বার্তা নেই।', 'There are no messages.')}</Empty> : (
          <ul className="divide-y divide-line text-sm">
            {rows.map((m) => (
              <li key={m.id} className="py-2.5">
                <p>{m.body}</p>
                <p className="text-xs text-muted">{typed(m.user_name)} · {m.channel === 'sms' ? 'SMS' : tr('ইমেইল', 'Email')} · {formatDateTime(m.created_at)}</p>
              </li>
            ))}
          </ul>
        ))}
      </Ready>
    </>
  );
}

export function DemoMessages() {
  const { tr } = useApp();
  return (
    <div>
      <PageHeader title={tr('না পাঠানো SMS', 'Unsent SMS')} />
      <Card><Inbox /></Card>
    </div>
  );
}

/** Opens the unsent messages without leaving the current step. */
export function DemoInboxButton() {
  const { tr, refresh } = useApp();
  const allowed = useCanSeeMessages();
  const [open, setOpen] = useState(false);
  if (!allowed) return null;
  return (
    <>
      <button type="button" className="btn" onClick={() => { refresh(); setOpen(true); }}>
        <MessageSquare size={16} aria-hidden />{tr('না পাঠানো SMS', 'Unsent SMS')}
      </button>
      {open && <Dialog title={tr('না পাঠানো SMS', 'Unsent SMS')} onClose={() => setOpen(false)}><Inbox /></Dialog>}
    </>
  );
}

export function DemoGateway() {
  const { tranId = '' } = useParams();
  const { backend, run, tr } = useApp();
  const navigate = useNavigate();
  const result = useData(`gateway-${tranId}`, async () => ({ payment: await backend.demo!.payment(tranId) }));
  const finish = (success: boolean) => async () => {
    const ok = await run(
      () => backend.demo!.finishPayment(tranId, success),
      success ? tr('ডেমো পেমেন্ট সফল।', 'Demo payment successful.') : tr('ডেমো পেমেন্ট ব্যর্থ।', 'Demo payment failed.'),
    );
    if (ok) navigate('/payments');
  };
  return (
    <div className="mx-auto max-w-md">
      <PageHeader title={tr('ডেমো পেমেন্ট পেজ', 'Demo payment page')} />
      <Ready result={result}>
        {({ payment }) => (payment ? (
          <Card>
            <Notice tone="warn">{tr('এটি আসল গেটওয়ে নয়, কোনো টাকা কাটা হবে না। কার্ডের তথ্য দেবেন না।', 'This is not a real gateway and no money is taken. Do not enter card details.')}</Notice>
            <p className="my-5 text-center">
              <span className="block text-sm text-muted">{payment.ref_no}</span>
              <span className="text-2xl font-semibold">{formatMoney(payment.amount)}</span>
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <ActionButton className="btn btn-primary" onClick={finish(true)}>{tr('সফল দেখান', 'Simulate success')}</ActionButton>
              <ActionButton className="btn btn-danger" onClick={finish(false)}>{tr('ব্যর্থ দেখান', 'Simulate failure')}</ActionButton>
            </div>
          </Card>
        ) : (
          <Card>
            <p className="mb-3 text-sm">{tr('এই পেমেন্ট খোলা নেই।', 'This payment is not open.')}</p>
            <Link to="/payments" className="btn">{tr('পেমেন্টে ফিরে যান', 'Back to payments')}</Link>
          </Card>
        ))}
      </Ready>
    </div>
  );
}
