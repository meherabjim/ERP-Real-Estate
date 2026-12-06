/** Small pieces shared by the land pages. */
import { useApp } from '../context/App';
import type { FileRow, FormData, FormField, Stage } from '../lib/models';
import { formatDate, formatNumber, parseNumber } from '../lib/format';
import { Badge, type Field, type Tone, type Values } from './ui';

const STAGE_TONES: Record<string, Tone> = {
  draft: 'neutral', review: 'accent', visit: 'accent', other: 'accent', returned: 'warn', approved: 'good', rejected: 'bad',
};
export function StageBadge({ stage }: { stage: Stage | undefined }) {
  const { label } = useApp();
  return stage ? <Badge tone={STAGE_TONES[stage.kind]}>{label(stage)}</Badge> : null;
}

/** The newest version of each document, by document type. */
export function latestFiles(files: FileRow[]): Record<string, FileRow> {
  const latest: Record<string, FileRow> = {};
  for (const f of files) {
    if (f.doc_type && (!latest[f.doc_type] || latest[f.doc_type].version < f.version)) latest[f.doc_type] = f;
  }
  return latest;
}

/** Builds form fields from the admin's configuration. */
export function toFields(config: FormField[], lang: 'bn' | 'en', label: (f: FormField) => string): Field[] {
  return config.filter((f) => f.active).map((f) => ({
    name: f.key, label: label(f), type: f.type, required: f.required, full: f.type === 'textarea',
    options: f.options.map((o) => ({ value: o.value, label: lang === 'bn' ? o.bn : o.en })),
    hint: f.type === 'number' && f.max_value
      ? (lang === 'bn' ? `সর্বোচ্চ ${formatNumber(Number(f.max_value))}${f.whole ? ', পূর্ণ সংখ্যা' : ''}` : `Up to ${formatNumber(Number(f.max_value))}${f.whole ? ', a whole number' : ''}`)
      : undefined,
  }));
}

/** Prepares form values for saving. A number that cannot be read stays as text, so the database rejects it. */
export function toFormData(config: FormField[], values: Values, previous: FormData = {}): FormData {
  const out: FormData = { ...previous };
  for (const f of config.filter((x) => x.active)) {
    const v = values[f.key];
    if (f.type === 'checkbox') out[f.key] = v === true;
    else if (f.type === 'number') out[f.key] = String(v ?? '').trim() === '' ? null : parseNumber(v) ?? String(v);
    else out[f.key] = String(v ?? '').trim();
  }
  return out;
}

export function FormValue({ field, value }: { field: FormField; value: FormData[string] | undefined }) {
  const { tr, lang } = useApp();
  if (value === undefined || value === null || value === '') return <>—</>;
  if (field.type === 'checkbox') return <>{value ? tr('হ্যাঁ', 'Yes') : tr('না', 'No')}</>;
  if (field.type === 'date') return <>{formatDate(String(value))}</>;
  if (field.type === 'number') return <>{formatNumber(Number(value))}</>;
  if (field.type === 'select') {
    const option = field.options.find((o) => o.value === value);
    return <>{option ? (lang === 'bn' ? option.bn : option.en) : String(value)}</>;
  }
  return <span className="whitespace-pre-line">{String(value)}</span>;
}

export function MapLink({ latitude, longitude }: { latitude: number | null; longitude: number | null }) {
  const { tr } = useApp();
  if (latitude === null || longitude === null) return <>—</>;
  return (
    <a
      className="text-accent hover:underline" target="_blank" rel="noreferrer noopener"
      href={`https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=17/${latitude}/${longitude}`}
    >
      {latitude}, {longitude} ({tr('ম্যাপে দেখুন', 'view on map')})
    </a>
  );
}
