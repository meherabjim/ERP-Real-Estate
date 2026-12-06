import { FileSpreadsheet, Printer } from 'lucide-react';
import { useApp, useData } from '../context/App';
import type { Application, Due, FormField, Payment, Profile, Stage, Summary } from '../lib/models';
import { METHODS, PAYMENT_STATUS } from '../lib/models';
import { downloadCsv, formatDate, formatMoney, today } from '../lib/format';
import { Card, Notice, PageHeader, Ready, TableScroll } from '../components/ui';

const ROWS = 1000;

export default function Reports() {
  const { tr, pair, label, typed } = useApp();
  const result = useData('reports', async (b) => {
    const [summary, dues, payments, apps, stages, fields, people] = await Promise.all([
      b.rpc<Summary>('admin_summary'), b.rpc<Due[]>('list_dues'),
      b.select<Payment>('payments', { order: 'created_at', desc: true, limit: ROWS }),
      b.select<Application>('land_applications', { order: 'ref_no', desc: true, limit: ROWS }),
      b.select<Stage>('workflow_stages'), b.select<FormField>('form_fields', { order: 'sort' }), b.select<Profile>('profiles'),
    ]);
    return { summary, dues, payments, apps, stages, fields, people };
  });

  return (
    <div className="space-y-5">
      <PageHeader title={tr('রিপোর্ট', 'Reports')} subtitle={formatDate(today())}>
        <button type="button" className="btn btn-primary" onClick={() => window.print()}><Printer size={16} aria-hidden />{tr('PDF / প্রিন্ট', 'PDF / Print')}</button>
      </PageHeader>
      <p className="no-print text-sm text-muted">{tr('PDF করতে প্রিন্টার হিসেবে "Save as PDF" বেছে নিন।', 'For a PDF, choose "Save as PDF" as the printer.')}</p>
      <Ready result={result}>
        {({ summary: s, dues, payments, apps, stages, fields, people }) => {
          const owner = (id: string) => people.find((p) => p.id === id)?.full_name ?? '';
          const open = dues.filter((d) => d.balance > 0);
          const button = (onClick: () => void) => <button type="button" className="btn" onClick={onClick}><FileSpreadsheet size={16} aria-hidden />CSV</button>;
          return (
            <>
              {(payments.length === ROWS || apps.length === ROWS) && (
                <Notice tone="warn">{tr(`CSV-তে শুধু সর্বশেষ ${ROWS}টি সারি আছে। মোট হিসাবে সব তথ্য ধরা হয়েছে।`, `The CSV files include only the latest ${ROWS} rows. The totals include everything.`)}</Notice>
              )}
              <Card
                title={tr('টাকার সারসংক্ষেপ', 'Money summary')} subtitle={tr('আদায়ে শুধু নিশ্চিত টাকা ধরা হয়', 'Only confirmed money counts as collected')}
                action={button(() => downloadCsv([
                  ['payment', 'type', 'payer', 'for', 'method', 'amount', 'status', 'date', 'receipt'],
                  ...payments.map((p) => {
                    const due = dues.find((d) => d.id === p.due_id);
                    return [p.ref_no, p.entry_type, due?.user_name, due?.label_en, METHODS[p.method][1],
                      p.entry_type === 'refund' ? -p.amount : p.amount, PAYMENT_STATUS[p.status][1], p.paid_on, p.receipt_no];
                  }),
                ], 'payments'))}
              >
                <table className="table">
                  <tbody>
                    <tr><td>{tr('মোট আদায় (ফেরত বাদে)', 'Total collected (after refunds)')}</td><td className="num font-semibold">{formatMoney(s.collected)}</td></tr>
                    <tr><td>{tr('ফেরত', 'Refunded')}</td><td className="num">{formatMoney(s.refunded)}</td></tr>
                    <tr><td>{tr('অপেক্ষায় (আদায়ে ধরা হয়নি)', 'Pending (not counted as collected)')}</td><td className="num">{formatMoney(s.pending)}</td></tr>
                    <tr><td>{tr('বাকি', 'Outstanding')}</td><td className="num">{formatMoney(s.outstanding)}</td></tr>
                  </tbody>
                </table>
              </Card>

              <Card
                title={tr('ধাপ অনুযায়ী আবেদন', 'Applications by stage')}
                action={button(() => downloadCsv([
                  ['reference', 'owner', 'stage', 'returned', 'submitted', ...fields.map((f) => f.label_en)],
                  ...apps.map((a) => [a.ref_no, owner(a.owner_id), stages.find((x) => x.code === a.stage)?.label_en, a.return_count,
                    a.submitted_at, ...fields.map((f) => a.form_data[f.key])]),
                ], 'applications'))}
              >
                <table className="table">
                  <tbody>
                    {s.by_stage.map((x) => <tr key={x.code}><td>{label(x)}</td><td className="num">{x.count}</td></tr>)}
                  </tbody>
                  <tfoot><tr><td>{tr('মোট', 'Total')}</td><td className="num">{s.applications}</td></tr></tfoot>
                </table>
              </Card>

              <Card
                className="print-break-ok" title={tr('কার কত বাকি', 'Outstanding dues')}
                action={button(() => downloadCsv([
                  ['person', 'for', 'application', 'amount', 'paid', 'balance', 'due date'],
                  ...open.map((d) => [d.user_name, d.label_en, d.ref_no, d.amount, d.paid, d.balance, d.due_date]),
                ], 'outstanding'))}
              >
                <TableScroll>
                  <table className="table min-w-[34rem]">
                    <thead>
                      <tr><th>{tr('নাম', 'Name')}</th><th>{tr('কী বাবদ', 'For')}</th><th>{tr('শেষ তারিখ', 'Due date')}</th><th className="num">{tr('বাকি', 'Balance')}</th></tr>
                    </thead>
                    <tbody>
                      {open.map((d) => (
                        <tr key={d.id}><td>{typed(d.user_name)}</td><td>{label(d)}{d.ref_no && ` (${d.ref_no})`}</td><td>{formatDate(d.due_date)}</td><td className="num">{formatMoney(d.balance)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </TableScroll>
              </Card>

              <Card className="print-break-ok print-only" title={tr('সর্বশেষ 50টি পেমেন্ট', 'Latest 50 payments')}>
                <table className="table">
                  <tbody>
                    {payments.slice(0, 50).map((p) => (
                      <tr key={p.id}>
                        <td>{p.ref_no}</td><td>{typed(dues.find((d) => d.id === p.due_id)?.user_name)}</td><td>{formatDate(p.paid_on)}</td>
                        <td>{pair(PAYMENT_STATUS[p.status])}</td><td className="num">{formatMoney(p.entry_type === 'refund' ? -p.amount : p.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            </>
          );
        }}
      </Ready>
    </div>
  );
}
