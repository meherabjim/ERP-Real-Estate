/** Settings: the company details and the general settings. */
import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { useApp, useData } from '../../context/App';
import type { Stage } from '../../lib/models';
import { MESSAGE_EVENTS, type Name } from '../../lib/names';
import { ActionButton, Card, FormDialog, Ready, Toggle } from '../../components/ui';
import { type Column, type Row, toRow, useForm } from './shared';

const COMPANY: Column[] = [
  { name: 'name_bn', label: ['কোম্পানির নাম (বাংলায়)', 'Company name in Bangla'], required: true, heading: ['নাম ও পরিচিতি', 'Name and introduction'] },
  { name: 'name_en', label: ['কোম্পানির নাম (ইংরেজিতে)', 'Company name in English'], required: true },
  { name: 'about_bn', label: ['ছোট পরিচিতি (বাংলায়)', 'Short introduction in Bangla'], type: 'textarea' },
  { name: 'about_en', label: ['ছোট পরিচিতি (ইংরেজিতে)', 'Short introduction in English'], type: 'textarea' },
  { name: 'phone', label: ['ফোন', 'Phone'], heading: ['যোগাযোগ', 'Contact'], hint: ['যেমন +880 1XXX-XXXXXX', 'For example +880 1XXX-XXXXXX'] },
  { name: 'email', label: ['ইমেইল', 'Email'], type: 'email' },
  { name: 'address_bn', label: ['ঠিকানা (বাংলায়)', 'Address in Bangla'] },
  { name: 'address_en', label: ['ঠিকানা (ইংরেজিতে)', 'Address in English'] },
  { name: 'hours_bn', label: ['অফিসের সময় (বাংলায়)', 'Office hours in Bangla'] },
  { name: 'hours_en', label: ['অফিসের সময় (ইংরেজিতে)', 'Office hours in English'] },
  { name: 'facebook_url', label: ['ফেসবুক পেজের লিংক', 'Facebook page link'], full: true, hint: ['https:// দিয়ে শুরু হতে হবে', 'Must start with https://'] },
];

export function Company() {
  const { backend, tr, pair } = useApp();
  const form = useForm();
  const [editing, setEditing] = useState(false);
  const result = useData('config-company', async (b) => (await b.select<Row>('company_profile'))[0]);
  return (
    <Ready result={result}>
      {(row) => (
        <Card title={tr('ওয়েবসাইটে যা দেখা যাবে', 'What the website shows')} action={<button type="button" className="btn btn-primary" onClick={() => setEditing(true)}><Pencil size={16} aria-hidden />{tr('বদলান', 'Edit')}</button>}>
          <dl className="divide-y divide-line text-sm">
            {COMPANY.map((c) => (
              <div key={c.name} className="grid gap-1 py-2.5 sm:grid-cols-[14rem_minmax(0,1fr)]">
                <dt className="text-muted">{pair(c.label)}</dt>
                <dd className="font-medium whitespace-pre-line">{row[c.name] || <span className="text-warn">{tr('দেওয়া হয়নি', 'Not added')}</span>}</dd>
              </div>
            ))}
          </dl>
          {editing && (
            <FormDialog
              title={tr('কোম্পানির তথ্য', 'Company details')} onClose={() => setEditing(false)} fields={form.fields(COMPANY, true)} initial={form.initial(COMPANY, row)}
              onSave={(v) => backend.update('company_profile', { key: 'main' }, toRow(COMPANY, v))}
            />
          )}
        </Card>
      )}
    </Ready>
  );
}

/* Rules and messages ----------------------------------------------------------------------- */

const SETTING_HELP: Record<string, Name> = {
  investor_online_payments: ['আইনি যাচাই শেষ না হওয়া পর্যন্ত বন্ধ রাখুন।', 'Keep this off until the legal review is finished.'],
};

export function GeneralSettings() {
  const { backend, run, tr, pair, label } = useApp();
  const result = useData('config-settings', (b) => b.select<Row>('app_settings', { order: 'key', desc: true }));
  const [draft, setDraft] = useState<Record<string, string[]> | null>(null);
  const save = (key: string, value: unknown) => run(() => backend.update('app_settings', { key }, { value }), tr('সেভ হয়েছে।', 'Saved.'));
  return (
    <Ready result={result}>
      {(rows) => {
        const saved: Record<string, string[]> = rows.find((r) => r.key === 'external_channels')?.value ?? {};
        const channels = draft ?? saved;
        return (
          <>
            <Card title={tr('নিয়ম', 'Rules')}>
              <ul className="divide-y divide-line">
                {rows.filter((r) => SETTING_HELP[r.key]).map((r) => (
                  <li key={r.key} className="flex items-center justify-between gap-4 py-3 text-sm">
                    <span><b className="font-semibold">{label(r as Stage)}</b><span className="block text-muted">{pair(SETTING_HELP[r.key])}</span></span>
                    <Toggle checked={r.value === true} label={label(r as Stage)} onChange={(v) => save(r.key, v)} />
                  </li>
                ))}
              </ul>
            </Card>
            <Card
              title={tr('কখন SMS বা ইমেইল যাবে', 'When to send an SMS or email')}
              subtitle={tr('অ্যাপের ভেতরের নোটিফিকেশন সব সময় যাবে। SMS ও ইমেইল সেবা আলাদা করে সেটআপ করতে হবে।', 'In-app notifications are always sent. SMS and email services must be set up separately.')}
            >
              <table className="table">
                <thead><tr><th>{tr('কখন', 'When')}</th><th className="w-20 text-center!">SMS</th><th className="w-20 text-center!">{tr('ইমেইল', 'Email')}</th></tr></thead>
                <tbody>
                  {Object.entries(MESSAGE_EVENTS).map(([event, name]) => (
                    <tr key={event}>
                      <td>{pair(name)}</td>
                      {['sms', 'email'].map((channel) => {
                        const list = channels[event] ?? [];
                        return (
                          <td key={channel} className="text-center">
                            <input
                              type="checkbox" className="size-5 accent-accent" checked={list.includes(channel)}
                              aria-label={`${pair(name)}: ${channel === 'sms' ? 'SMS' : tr('ইমেইল', 'Email')}`}
                              onChange={(e) => setDraft({ ...channels, [event]: e.target.checked ? [...list, channel] : list.filter((c) => c !== channel) })}
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-4 flex flex-wrap gap-2">
                <ActionButton className="btn btn-primary" disabled={!draft} onClick={async () => { if (await save('external_channels', channels)) setDraft(null); }}>
                  {tr('সেভ করুন', 'Save')}
                </ActionButton>
                {draft && <button type="button" className="btn" onClick={() => setDraft(null)}>{tr('পরিবর্তন বাদ দিন', 'Discard changes')}</button>}
              </div>
            </Card>
          </>
        );
      }}
    </Ready>
  );
}

/* Estimate defaults --------------------------------------------------------------------------- */
