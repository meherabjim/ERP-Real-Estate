/** Form helpers and list rows shared by the Settings pages. */
import { type ReactNode } from 'react';
import { Pencil } from 'lucide-react';
import { useApp } from '../../context/App';
import { BackendError } from '../../backend/types';
import { VALUE_STATUS, type Name } from '../../lib/names';
import { formatDate, parseNumber } from '../../lib/format';
import { Badge, type Field, type Option, type Values } from '../../components/ui';

export type Row = Record<string, any>;

export type Choice = [string, Name];

/** One box in an edit form. */
export interface Column {
  name: string;
  label: Name;
  type?: Field['type'];
  choices?: Choice[];
  hint?: Name;
  heading?: Name;
  required?: boolean;
  full?: boolean;
  /** Set when the row is created and never changed after. */
  fixed?: boolean;
  /** An empty box is saved as NULL. */
  nullable?: boolean;
  fallback?: unknown;
  show?: (v: Values) => boolean;
}

export const choices = (names: Record<string, Name>, keys = Object.keys(names)): Choice[] => keys.map((k) => [k, names[k]]);

export const LABELS: Column[] = [
  { name: 'label_bn', label: ['বাংলা নাম', 'Bangla name'], required: true, heading: ['নাম', 'Name'], hint: ['বাংলা মোডে দেখা যাবে', 'Shown in Bangla mode'] },
  { name: 'label_en', label: ['ইংরেজি নাম', 'English name'], required: true, hint: ['ইংরেজি মোডে দেখা যাবে', 'Shown in English mode'] },
];

export const SOURCES: Column[] = [
  { name: 'source_bn', label: ['কোথা থেকে পাওয়া (বাংলা)', 'Source (Bangla)'], required: true, heading: ['তথ্যের উৎস', 'Source'] },
  { name: 'source_en', label: ['কোথা থেকে পাওয়া (ইংরেজি)', 'Source (English)'], required: true },
];

export const REQUIRED: Column = { name: 'required', label: ['এটি আবশ্যক', 'This is required'], type: 'checkbox', fallback: false };

export const SORT: Column = {
  name: 'sort', label: ['তালিকায় ক্রম', 'Position in the list'], type: 'number', fallback: 100, heading: ['তালিকায় অবস্থান', 'Position'],
  hint: ['ছোট সংখ্যা আগে দেখা যাবে', 'Smaller numbers come first'],
};

/** Makes a code from the English name. It adds a number if the code is already used. */
export function makeKey(name: string, used: string[]): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^[^a-z]+|_+$/g, '').slice(0, 30);
  const base = slug.length > 1 ? slug : 'item';
  let key = base;
  for (let n = 2; used.includes(key); n += 1) key = `${base}_${n}`;
  return key;
}

/** Turns form values into a row. It throws if a value is missing or not valid. */
export function toRow(columns: Column[], values: Values): Row {
  const row: Row = {};
  for (const c of columns) {
    const raw = values[c.name];
    const empty = raw === undefined || raw === null || String(raw).trim() === '';
    if (c.type === 'checkbox') row[c.name] = raw === true;
    else if (c.type === 'checks') row[c.name] = raw ?? [];
    else if (c.type === 'options') {
      // Choices only matter for a list, and every choice needs both names.
      const list: Option[] = !c.show || c.show(values) ? raw ?? [] : [];
      if (list.some((o) => !o.bn.trim() || !o.en.trim())) throw new BackendError('option_names');
      if (c.show?.(values) && !list.length) throw new BackendError('option_names');
      row[c.name] = list.map((o) => ({ value: o.value, bn: o.bn.trim(), en: o.en.trim() }));
    } else if (empty && c.nullable) row[c.name] = null;
    else if (empty && c.required) throw new BackendError('fill_required');
    else if (c.type === 'number') {
      const n = parseNumber(raw);
      if (n === null) throw new BackendError('invalid_number');
      row[c.name] = n;
    } else row[c.name] = String(raw ?? '').trim();
  }
  return row;
}

export function useForm() {
  const { pair } = useApp();
  return {
    fields: (columns: Column[], isNew: boolean): Field[] => columns.filter((c) => isNew || !c.fixed).map((c) => ({
      name: c.name, type: c.type, required: c.required, show: c.show, full: c.full,
      label: pair(c.label), hint: c.hint && pair(c.hint), heading: c.heading && pair(c.heading),
      options: c.choices?.map(([value, name]) => ({ value, label: pair(name) })),
    })),
    initial: (columns: Column[], row: Row): Values =>
      Object.fromEntries(columns.map((c) => [c.name, row[c.name] === undefined ? c.fallback : row[c.name]])),
  };
}

export function StatusBadge({ status }: { status: string }) {
  const { pair } = useApp();
  return <Badge tone={status === 'confirmed' ? 'good' : status === 'default' ? 'neutral' : 'warn'}>{pair(VALUE_STATUS[status])}</Badge>;
}

export function ListRow({ title, badges, details, main, updated, onEdit, editLabel, toggle }: {
  title: string; badges?: ReactNode; details: string[]; main?: string; updated: string; onEdit: () => void; editLabel: string; toggle?: ReactNode;
}) {
  const { tr } = useApp();
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm">
      <div className="min-w-0 flex-1 basis-56">
        <p className="flex flex-wrap items-center gap-2"><b className="font-semibold">{title}</b>{badges}</p>
        {details.map((d) => <p key={d} className="text-muted">{d}</p>)}
        <p className="text-xs text-muted">{tr('সর্বশেষ হালনাগাদ', 'Last updated')}: {formatDate(updated)}</p>
      </div>
      {main && <b className="text-base font-semibold">{main}</b>}
      <div className="flex items-center gap-1">
        <button type="button" className="btn" aria-label={editLabel} onClick={onEdit}><Pencil size={16} aria-hidden />{tr('বদলান', 'Edit')}</button>
        {toggle}
      </div>
    </li>
  );
}
