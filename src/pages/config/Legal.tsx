/** Settings: the legal texts and the land fees. */
import { useState } from 'react';
import { useApp, useData } from '../../context/App';
import { BackendError } from '../../backend/types';
import { LEGAL_KINDS } from '../../lib/names';
import { parseNumber } from '../../lib/format';
import { ActionButton, AddButton, Badge, Card, Empty, FormDialog, Notice, Ready, Toggle } from '../../components/ui';
import { type Column, ListRow, type Row, choices, toRow, useForm } from './shared';

export function LegalTexts() {
  const { backend, tr, pair, lang } = useApp();
  const form = useForm();
  const [editing, setEditing] = useState<Row | null>(null);
  // A fixed order, so rows do not move after a save and the wrong one is not edited by mistake.
  const result = useData('config-legal', async (b) => (await b.select<Row>('legal_documents'))
    .sort((x, y) => Object.keys(LEGAL_KINDS).indexOf(x.kind) - Object.keys(LEGAL_KINDS).indexOf(y.kind) || y.version - x.version));
  const columns: Column[] = [
    { name: 'kind', label: ['কোন লেখা', 'Which text'], type: 'select', fixed: true, fallback: 'terms', full: true, choices: choices(LEGAL_KINDS), hint: ['ভার্সন নম্বর নিজে থেকে বসবে', 'The version number is set automatically'] },
    { name: 'title_bn', label: ['শিরোনাম (বাংলা)', 'Title (Bangla)'], required: true, heading: ['বাংলা', 'Bangla'], full: true },
    { name: 'body_bn', label: ['লেখা (বাংলা)', 'Text (Bangla)'], type: 'textarea', required: true },
    { name: 'title_en', label: ['শিরোনাম (ইংরেজি)', 'Title (English)'], required: true, heading: ['ইংরেজি', 'English'], full: true },
    { name: 'body_en', label: ['লেখা (ইংরেজি)', 'Text (English)'], type: 'textarea', required: true },
    { name: 'is_placeholder', label: ['আইনজীবী এখনো যাচাই করেননি', 'Not yet reviewed by a lawyer'], type: 'checkbox', fallback: true, heading: ['প্রকাশ', 'Publishing'] },
    { name: 'published', label: ['এখনই প্রকাশ করুন', 'Publish now'], type: 'checkbox', fallback: false },
  ];
  return (
    <Ready result={result}>
      {(rows) => {
        // A published text cannot change, except for the mark that shows it still needs a lawyer.
        const editable = editing?.published ? columns.filter((c) => c.name === 'is_placeholder') : columns;
        return (
          <Card title={tr('শর্ত ও সম্মতি', 'Terms and consent')} action={<AddButton onClick={() => setEditing({})}>{tr('নতুন ভার্সন', 'New version')}</AddButton>}>
            <Notice tone="warn" className="mb-2">{tr('প্রকাশ করা লেখা আর বদলানো যায় না। নতুন ভার্সন প্রকাশ করলে সবাইকে আবার সম্মতি দিতে হবে।', 'Published text cannot be changed. Publishing a new version asks everyone to agree again.')}</Notice>
            {rows.length === 0 && <Empty>{tr('কোনো লেখা নেই।', 'There is no text yet.')}</Empty>}
            <ul className="divide-y divide-line">
              {rows.map((r) => (
                <ListRow
                  key={r.id} title={lang === 'bn' ? r.title_bn : r.title_en} updated={r.updated_at} onEdit={() => setEditing(r)}
                  editLabel={`${lang === 'bn' ? r.title_bn : r.title_en}: ${tr('বদলান', 'edit')}`}
                  details={[`${pair(LEGAL_KINDS[r.kind])} · ${tr('ভার্সন', 'Version')} ${r.version}`]}
                  badges={(
                    <>
                      <Badge tone={r.published ? 'good' : 'neutral'}>{r.published ? tr('প্রকাশিত', 'Published') : tr('খসড়া', 'Draft')}</Badge>
                      {r.is_placeholder && <Badge tone="warn">{tr('আইনজীবী দেখেননি', 'Not reviewed by a lawyer')}</Badge>}
                    </>
                  )}
                />
              ))}
            </ul>
            {editing && (
              <FormDialog
                title={editing.id ? (lang === 'bn' ? editing.title_bn : editing.title_en) : tr('নতুন ভার্সন', 'New version')}
                onClose={() => setEditing(null)} fields={form.fields(editable, !editing.id)} initial={form.initial(columns, editing)}
                onSave={async (v) => {
                  const row = toRow(editable.filter((c) => !editing.id || !c.fixed), v);
                  if (editing.id) return backend.update('legal_documents', { id: editing.id }, row);
                  const version = Math.max(0, ...rows.filter((r) => r.kind === row.kind).map((r) => r.version)) + 1;
                  return backend.insert('legal_documents', { ...row, version });
                }}
              >
                {editing.published && <Notice>{tr('এটি প্রকাশিত, তাই শুধু নিচের চিহ্নটি বদলানো যাবে।', 'This is published, so only the mark below can be changed.')}</Notice>}
              </FormDialog>
            )}
          </Card>
        );
      }}
    </Ready>
  );
}

interface LandFee { key: string; label_bn: string; label_en: string; amount: number; active: boolean }

/**
 * One switch for the land application's fees. On: the applicant pays the amounts the admin types here.
 * Off: no fee is charged. A fee already charged stays until it is paid or cancelled.
 */
export function LandFees() {
  const { backend, tr, label, notify, explain, refresh } = useApp();
  const result = useData('land-fees', async (b) => (await b.select<LandFee>('payment_items', { eq: { module: 'land' }, order: 'sort' })));
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  return (
    <Ready result={result}>
      {(fees) => {
        const on = fees.some((f) => f.active);
        const value = (f: LandFee) => amounts[f.key] ?? String(f.amount);
        const save = async (turnOn: boolean) => {
          setBusy(true);
          try {
            for (const f of fees) {
              const amount = parseNumber(value(f));
              if (turnOn && (amount === null || amount < 0)) throw new BackendError('invalid_amount');
              // A fee of 0 is switched off. Its last amount is kept, because a fee is always more than 0.
              const charged = (amount ?? 0) > 0;
              await backend.update('payment_items', { key: f.key }, { amount: charged ? amount : f.amount, active: turnOn && charged });
            }
            notify(turnOn ? tr('ফি চালু হয়েছে। নতুন আবেদনে এই ফি লাগবে।', 'Fees are on. New applications will pay them.') : tr('ফি বন্ধ হয়েছে। নতুন আবেদনে ফি লাগবে না।', 'Fees are off. New applications pay nothing.'));
            refresh();
          } catch (e) {
            notify(explain(e), 'bad');
          }
          setBusy(false);
        };
        return (
          <Card title={tr('জমির আবেদনের ফি', 'Land application fees')} subtitle={tr('বন্ধ থাকলে আবেদনে কোনো ফি লাগবে না', 'When off, applications pay no fee')}
            action={<Toggle checked={on} disabled={busy} label={tr('জমির আবেদনের ফি', 'Land application fees')} onChange={(v) => save(v)} />}
          >
            {on ? (
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  {fees.map((f) => (
                    <label key={f.key} className="text-sm font-medium">
                      {label(f)} {tr('(টাকা)', '(taka)')}
                      <input className="input mt-1" inputMode="numeric" value={value(f)} onChange={(e) => setAmounts((old) => ({ ...old, [f.key]: e.target.value }))} />
                    </label>
                  ))}
                </div>
                <p className="text-xs text-muted">{tr('যে ফি লাগবে না, সেখানে 0 লিখুন। নতুন পরিমাণ শুধু নতুন আবেদনে লাগবে।', 'Type 0 for a fee you do not want. A new amount applies only to new applications.')}</p>
                <ActionButton className="btn btn-primary" disabled={busy} onClick={() => save(true)}>{tr('ফি সেভ করুন', 'Save fees')}</ActionButton>
              </div>
            ) : (
              <p className="text-sm text-muted">{tr('এখন জমির আবেদনে কোনো ফি নেই। ফি নিতে চাইলে ওপরের সুইচ চালু করুন।', 'Land applications have no fee now. Turn the switch on to charge one.')}</p>
            )}
          </Card>
        );
      }}
    </Ready>
  );
}
