/** Settings: the simple lists, such as form fields, document types, rates and crews. */
import { useState } from 'react';
import { useApp, useData } from '../../context/App';
import type { Stage } from '../../lib/models';
import { FIELD_TYPES, MODULE_NAMES, VALUE_STATUS, type Name } from '../../lib/names';
import { formatDate, formatMoney, formatNumber } from '../../lib/format';
import { AddButton, Badge, Card, FormDialog, Notice, Ready, Toggle, type Option } from '../../components/ui';
import { CATEGORIES, type Category } from '../../lib/build';
import {
  type Choice, type Column, LABELS, ListRow, REQUIRED, type Row, SORT, SOURCES, StatusBadge, choices, makeKey, toRow, useForm,
} from './shared';

interface ListSpec {
  /**
   * The estimator uses these rows by name and in a set unit, so they cannot be added,
   * switched off or given another unit. A rate per tonne instead of per kg would be 1,000 times too high.
   */
  fixedRows?: boolean;
  columns: (stages: Stage[]) => Column[];
  /** The main value, shown large on the right. */
  main?: (r: Row, lang: 'bn' | 'en') => string;
  details: (r: Row, stages: Stage[]) => (Name | null)[];
}

const two = (bn: string, en = bn): Name => [bn, en];

const typeDetail = (r: Row): Name => FIELD_TYPES[r.type];

const source = (r: Row): Name => two(`উৎস: ${r.source_bn}`, `Source: ${r.source_en}`);

const LISTS: Record<string, ListSpec> = {
  form_fields: {
    columns: () => [
      ...LABELS,
      {
        name: 'type', label: ['কী ধরনের তথ্য', 'Type of answer'], type: 'select', fixed: true, fallback: 'text', full: true,
        heading: ['উত্তর', 'Answer'], hint: ['পরে বদলানো যায় না', 'Cannot be changed later'],
        choices: choices(FIELD_TYPES, ['text', 'textarea', 'number', 'date', 'select', 'checkbox']),
      },
      {
        name: 'options', label: ['তালিকার অপশন', 'List options'], type: 'options', fallback: [], show: (v) => v.type === 'select',
        hint: ['আগের আবেদনে ব্যবহার হয়েছে এমন অপশন মুছবেন না', 'Do not remove options that earlier applications use'],
      },
      REQUIRED, SORT,
    ],
    details: (r) => [typeDetail(r), r.type === 'select'
      ? two(r.options.map((o: Option) => o.bn).join(', '), r.options.map((o: Option) => o.en).join(', ')) : null],
  },
  document_types: { columns: () => [...LABELS, REQUIRED, SORT], details: () => [] },
  checklist_items: {
    columns: () => [
      ...LABELS,
      {
        name: 'type', label: ['উত্তর কেমন হবে', 'Type of answer'], type: 'select', fixed: true, fallback: 'yes_no', full: true,
        heading: ['উত্তর', 'Answer'], hint: ['পরে বদলানো যায় না', 'Cannot be changed later'], choices: choices(FIELD_TYPES, ['yes_no', 'text', 'number']),
      },
      REQUIRED, SORT,
    ],
    details: (r) => [typeDetail(r)],
  },
  payment_items: {
    columns: (stages) => [
      ...LABELS,
      { name: 'amount', label: ['ফি কত টাকা', 'Amount in taka'], type: 'number', required: true, heading: ['ফি', 'Fee'] },
      { name: 'due_days', label: ['কত দিনের মধ্যে দিতে হবে', 'Days to pay'], type: 'number', fallback: 7 },
      { name: 'module', label: ['কোন অংশের ফি', 'Part of the app'], type: 'select', fallback: 'land', choices: choices(MODULE_NAMES, ['land', 'investment', 'construction', 'property']) },
      {
        name: 'charge_on_stage', label: ['কখন ধার্য হবে', 'When it is charged'], type: 'select', nullable: true, show: (v) => v.module === 'land',
        choices: [['', ['নিজে থেকে ধার্য হবে না', 'Not charged automatically']],
          ...stages.filter((s) => s.active && s.kind !== 'draft').map((s): Choice => [s.code, [`"${s.label_bn}" ধাপে গেলে`, `At "${s.label_en}"`]])],
      },
      { ...REQUIRED, label: ['"দরকারি ফি পরিশোধ" নিয়মে এই ফি লাগবে', 'This fee is needed for "Required fees paid"'] },
      ...SOURCES, SORT,
    ],
    main: (r) => formatMoney(r.amount),
    details: (r, stages) => {
      const stage = stages.find((s) => s.code === r.charge_on_stage);
      return [
        stage ? two(`"${stage.label_bn}" ধাপে ধার্য হয়`, `Charged at "${stage.label_en}"`) : two('নিজে থেকে ধার্য হয় না', 'Not charged automatically'),
        two(`${r.due_days} দিনের মধ্যে দিতে হবে`, `${r.due_days} days to pay`), source(r),
      ];
    },
  },
  rates: {
    fixedRows: true,
    columns: () => [
      ...LABELS,
      { name: 'value', label: ['দর', 'Rate'], type: 'number', required: true, heading: ['দর', 'Rate'] },
      { name: 'status', label: ['দর কি নিশ্চিত?', 'Is it confirmed?'], type: 'select', fallback: 'example', choices: choices(VALUE_STATUS, ['example', 'confirmed']), hint: ['নিশ্চিত করতে দরের তারিখ ও উৎস লাগবে', 'A confirmed rate needs a price date and source'] },
      { name: 'price_date', label: ['এই দর কোন তারিখের', 'Date of this price'], type: 'date', nullable: true },
      ...SOURCES, SORT,
    ],
    main: (r, lang) => `${formatNumber(r.value)} ${lang === 'bn' ? r.unit_bn : r.unit_en}`,
    details: (r) => [source(r), r.price_date
      ? two(`দরের তারিখ: ${formatDate(r.price_date)}`, `Price date: ${formatDate(r.price_date)}`)
      : two('দরের তারিখ দেওয়া হয়নি', 'No price date')],
  },
  build_items: {
    columns: () => [
      ...LABELS,
      { name: 'category', label: ['খাত', 'Category'], type: 'select', required: true, fallback: 'material', full: true, heading: ['হিসাব', 'How it is counted'], choices: choices(CATEGORIES) },
      { name: 'unit_bn', label: ['একক (বাংলা)', 'Unit in Bangla'], required: true }, { name: 'unit_en', label: ['একক (ইংরেজি)', 'Unit in English'], required: true },
      SORT,
    ],
    main: (r, lang) => (lang === 'bn' ? r.unit_bn : r.unit_en),
    details: (r) => [CATEGORIES[r.category as Category]],
  },
  crew_templates: {
    fixedRows: true,
    columns: () => [
      ...LABELS,
      { name: 'mistri', label: ['মিস্ত্রি কয়জন', 'Mistri'], type: 'number', required: true, heading: ['দল ও কাজ', 'Crew and work'] },
      { name: 'helpers', label: ['হেলপার কয়জন', 'Helpers'], type: 'number', required: true },
      { name: 'daily_output', label: ['পুরো দল দিনে কতটুকু কাজ করে', 'Work the whole crew does in a day'], type: 'number', required: true },
      { name: 'status', label: ['মানটি কি নিশ্চিত?', 'Is it confirmed?'], type: 'select', fallback: 'assumed', choices: choices(VALUE_STATUS, ['assumed', 'confirmed']) },
      ...SOURCES, SORT,
    ],
    main: (r, lang) => `${formatNumber(r.daily_output)} ${lang === 'bn' ? r.unit_bn : r.unit_en}`,
    details: (r) => [two(`${r.mistri} জন মিস্ত্রি, ${r.helpers} জন হেলপার`, `${r.mistri} mistri, ${r.helpers} helpers`), source(r)],
  },
};

export function SimpleList({ table }: { table: string }) {
  const { backend, run, tr, pair, label, lang } = useApp();
  const form = useForm();
  const spec = LISTS[table];
  const [editing, setEditing] = useState<Row | null>(null);
  const result = useData(`config-${table}`, async (b) => {
    const [rows, stages] = await Promise.all([b.select<Row>(table, { order: 'sort' }), b.select<Stage>('workflow_stages', { order: 'sort' })]);
    return { rows, stages };
  });
  return (
    <Ready result={result}>
      {({ rows, stages }) => {
        const columns = spec.columns(stages);
        return (
          <Card
            title={tr(`মোট ${rows.length}টি`, `${rows.length} in total`)}
            action={!spec.fixedRows && <AddButton onClick={() => setEditing({})}>{tr('নতুন যোগ করুন', 'Add new')}</AddButton>}
          >
            <ul className="divide-y divide-line">
              {rows.map((r) => (
                <ListRow
                  key={r.key} title={label(r as Stage)} updated={r.updated_at} onEdit={() => setEditing(r)}
                  editLabel={tr(`${r.label_bn}: বদলান`, `${r.label_en}: edit`)} main={spec.main?.(r, lang)}
                  details={spec.details(r, stages).filter((d): d is Name => d !== null).map(pair)}
                  badges={(
                    <>
                      {r.required && <Badge tone="accent">{tr('আবশ্যক', 'Required')}</Badge>}
                      {r.status && <StatusBadge status={r.status} />}
                      {!r.active && !spec.fixedRows && <Badge>{tr('বন্ধ', 'Off')}</Badge>}
                    </>
                  )}
                  toggle={!spec.fixedRows && (
                    <Toggle
                      checked={r.active} label={tr(`${r.label_bn}: চালু`, `${r.label_en}: on`)}
                      onChange={(active) => run(() => backend.update(table, { key: r.key }, { active }), active ? tr('চালু হয়েছে।', 'Switched on.') : tr('বন্ধ হয়েছে।', 'Switched off.'))}
                    />
                  )}
                />
              ))}
            </ul>
            {editing && (
              <FormDialog
                title={editing.key ? label(editing as Stage) : tr('নতুন যোগ করুন', 'Add new')} onClose={() => setEditing(null)}
                fields={form.fields(columns, !editing.key)} initial={form.initial(columns, editing)}
                onSave={async (v) => {
                  const row = toRow(columns.filter((c) => !editing.key || !c.fixed), v);
                  if (row.module && row.module !== 'land') row.charge_on_stage = null;
                  return editing.key
                    ? backend.update(table, { key: editing.key }, row)
                    : backend.insert(table, { ...row, key: makeKey(row.label_en, rows.map((r) => r.key)) });
                }}
              >
                {spec.fixedRows && <Notice>{tr('মান এই এককে দিন', 'Enter the value in this unit')}: <b className="font-semibold">{lang === 'bn' ? editing.unit_bn : editing.unit_en}</b></Notice>}
              </FormDialog>
            )}
          </Card>
        );
      }}
    </Ready>
  );
}

/* Company details ------------------------------------------------------------------------------ */
