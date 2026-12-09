/** Settings: the starting values of a new estimate. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil } from 'lucide-react';
import { useApp, useData } from '../../context/App';
import { BackendError } from '../../backend/types';
import { FIELD_BY_KEY, SECTIONS, unitName } from '../../estimator/fields';
import type { DefaultRow } from '../../estimator/inputs';
import { parseNumber } from '../../lib/format';
import { Card, FormDialog, Notice, Ready, type Field } from '../../components/ui';

export function EstimateDefaults() {
  const { backend, tr, pair, lang } = useApp();
  const [editing, setEditing] = useState<DefaultRow | null>(null);
  const result = useData('config-estimate', (b) => b.rpc<DefaultRow[]>('estimate_defaults'));

  function show(row: DefaultRow) {
    const f = FIELD_BY_KEY[row.key];
    if (row.value === null || row.value === '') return tr('ফাঁকা', 'Empty');
    if (f.type === 'checkbox') return row.value ? tr('হ্যাঁ', 'Yes') : tr('না', 'No');
    if (f.type === 'select') return f.options![row.value][lang];
    const text = Array.isArray(row.value) ? row.value.join(', ') : String(row.value);
    return `${text} ${unitName(f.unit, lang)}`.trim();
  }

  function editField(row: DefaultRow): Field {
    const f = FIELD_BY_KEY[row.key];
    const limits = row.min_value === null ? undefined : tr(`${row.min_value} থেকে ${row.max_value}-এর মধ্যে`, `Between ${row.min_value} and ${row.max_value}`);
    if (f.type === 'checkbox') return { name: 'value', label: f.label[lang], type: 'checkbox' };
    if (f.type === 'select') {
      return {
        name: 'value', label: f.label[lang], type: 'select', full: true,
        options: [...(f.optional ? [{ value: '', label: tr('এখনো জানা নেই', 'Not known yet') }] : []),
          ...Object.entries(f.options!).map(([value, name]) => ({ value, label: name[lang] }))],
      };
    }
    if (f.type === 'text') return { name: 'value', label: f.label[lang], type: 'textarea' };
    return {
      name: 'value', label: f.label[lang], type: f.type === 'number' ? 'number' : 'text', full: true, suffix: unitName(f.unit, lang),
      hint: f.type === 'depths' ? tr('কমা দিয়ে আলাদা করুন, যেমন 20, 20', 'Separate with commas, such as 20, 20') : limits,
    };
  }

  return (
    <Ready result={result}>
      {(rows) => (
        <>
          {SECTIONS.filter((s) => !['rates', 'labour'].includes(s.id)).map((s) => (
            <Card key={s.id} title={s.name[lang]}>
              <ul className="divide-y divide-line">
                {s.fields.map((f) => {
                  const row = rows.find((r) => r.key === f.key);
                  if (!row) return null;
                  return (
                    <li key={f.key} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                      <span className="min-w-0 flex-1 basis-48">{f.label[lang]}</span>
                      <b className="font-semibold">{show(row)}</b>
                      <button type="button" className="btn" aria-label={`${f.label[lang]}: ${tr('বদলান', 'edit')}`} onClick={() => setEditing(row)}>
                        <Pencil size={16} aria-hidden />{tr('বদলান', 'Edit')}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Card>
          ))}
          <Notice>
            {tr('মূল দর ও শ্রমিক দলের ডিফল্ট', 'Main rate and crew defaults are under')}{' '}
            <Link className="text-accent underline" to="/config?page=rates">{pair(['মালামালের দর', 'Material rates'])}</Link>{', '}
            <Link className="text-accent underline" to="/config?page=crew_templates">{pair(['শ্রমিক দল', 'Crews'])}</Link>{' '}
            {tr('অংশে আছে। পাইলিং কাজের দর প্রতিটি এস্টিমেটে আলাদা করে দিতে হয়।', '. Piling work rates are entered in each estimate.')}
          </Notice>
          {editing && (
            <FormDialog
              title={tr('ডিফল্ট মান বদলান', 'Change default value')} fields={[editField(editing)]} onClose={() => setEditing(null)}
              initial={{ value: Array.isArray(editing.value) ? editing.value.join(', ') : editing.value ?? '' }}
              onSave={async ({ value }) => {
                const { type } = FIELD_BY_KEY[editing.key];
                let next = value;
                if (type === 'number') {
                  next = String(value ?? '').trim() === '' ? null : parseNumber(value);
                  if (next === null && String(value ?? '').trim() !== '') throw new BackendError('invalid_number');
                } else if (type === 'depths') {
                  next = String(value).split(',').map(parseNumber);
                  if (next.includes(null)) throw new BackendError('invalid_number');
                } else if (type === 'checkbox') next = value === true;
                return backend.rpc('set_estimate_default', { p_key: editing.key, p_change: { value: next } });
              }}
            />
          )}
        </>
      )}
    </Ready>
  );
}

/* Legal text ------------------------------------------------------------------------------------ */
