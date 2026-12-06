/**
 * The config editor. Admins work only with names, switches and lists here.
 * Internal codes are created automatically and never shown.
 */
import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight, Bell, Building2, Calculator, ClipboardCheck, FileText, GitBranch, HardHat, Package, Pencil, Plus, Receipt, Scale,
  ImageIcon, ScrollText, ShoppingCart, Type, type LucideIcon,
} from 'lucide-react';
import { useApp, useData } from '../context/App';
import { BackendError } from '../backend/types';
import { FIELD_BY_KEY, SECTIONS, unitName } from '../estimator/fields';
import type { DefaultRow } from '../estimator/inputs';
import type { Stage, Transition } from '../lib/models';
import {
  ACTORS, FIELD_TYPES, GUARDS, LEGAL_KINDS, MESSAGE_EVENTS, MODULE_NAMES, QUEUE_NAMES, STAGE_KINDS, TONES, VALUE_STATUS, type Name,
} from '../lib/names';
import { formatDate, formatMoney, formatNumber, parseNumber } from '../lib/format';
import { StageBadge } from '../components/land';
import {
  ActionButton, AddButton, Badge, Card, Empty, FormDialog, Notice, PageHeader, Ready, Toggle,
  type Field, type Option, type Values,
} from '../components/ui';
import { CATEGORIES, type Category } from '../lib/build';
import { SiteContent, SiteImages } from './SiteEditor';

type Row = Record<string, any>;
type Choice = [string, Name];
/** One box in an edit form. */
interface Column {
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

const choices = (names: Record<string, Name>, keys = Object.keys(names)): Choice[] => keys.map((k) => [k, names[k]]);
const LABELS: Column[] = [
  { name: 'label_bn', label: ['বাংলা নাম', 'Bangla name'], required: true, heading: ['নাম', 'Name'], hint: ['বাংলা মোডে দেখা যাবে', 'Shown in Bangla mode'] },
  { name: 'label_en', label: ['ইংরেজি নাম', 'English name'], required: true, hint: ['ইংরেজি মোডে দেখা যাবে', 'Shown in English mode'] },
];
const SOURCES: Column[] = [
  { name: 'source_bn', label: ['কোথা থেকে পাওয়া (বাংলা)', 'Source (Bangla)'], required: true, heading: ['তথ্যের উৎস', 'Source'] },
  { name: 'source_en', label: ['কোথা থেকে পাওয়া (ইংরেজি)', 'Source (English)'], required: true },
];
const REQUIRED: Column = { name: 'required', label: ['এটি আবশ্যক', 'This is required'], type: 'checkbox', fallback: false };
const SORT: Column = {
  name: 'sort', label: ['তালিকায় ক্রম', 'Position in the list'], type: 'number', fallback: 100, heading: ['তালিকায় অবস্থান', 'Position'],
  hint: ['ছোট সংখ্যা আগে দেখা যাবে', 'Smaller numbers come first'],
};

/** Makes a code from the English name. It adds a number if the code is already used. */
function makeKey(name: string, used: string[]): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^[^a-z]+|_+$/g, '').slice(0, 30);
  const base = slug.length > 1 ? slug : 'item';
  let key = base;
  for (let n = 2; used.includes(key); n += 1) key = `${base}_${n}`;
  return key;
}

/** Turns form values into a row. It throws if a value is missing or not valid. */
function toRow(columns: Column[], values: Values): Row {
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

function useForm() {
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

interface Page { id: string; icon: LucideIcon; name: Name; about: Name }
const GROUPS: { name: Name; pages: Page[] }[] = [
  {
    name: ['জমির আবেদন', 'Land applications'],
    pages: [
      { id: 'workflow', icon: GitBranch, name: ['ধাপ ও নিয়ম', 'Stages and rules'], about: ['আবেদন কোন ধাপ থেকে কোথায় যাবে, আর কে তা করতে পারবেন', 'How an application moves, and who can move it'] },
      { id: 'form_fields', icon: FileText, name: ['আবেদন ফরম', 'Application form'], about: ['আবেদনের সময় যেসব তথ্য নেওয়া হয়', 'What applicants fill in'] },
      { id: 'document_types', icon: ScrollText, name: ['প্রয়োজনীয় কাগজ', 'Required documents'], about: ['যেসব কাগজ জমা দিতে হয়', 'Documents applicants upload'] },
      { id: 'checklist_items', icon: ClipboardCheck, name: ['সাইট চেকলিস্ট', 'Site checklist'], about: ['সাইট পরিদর্শনে স্টাফ যা পূরণ করেন', 'What staff fill in during a site visit'] },
    ],
  },
  {
    name: ['টাকা ও এস্টিমেট', 'Money and estimates'],
    pages: [
      { id: 'payment_items', icon: Receipt, name: ['ফি', 'Fees'], about: ['নতুন পরিমাণ শুধু পরের ফিতে লাগবে, আগে ধার্য করা ফি একই থাকবে', 'A new amount applies only to future fees. Fees already charged stay the same.'] },
      { id: 'rates', icon: Package, name: ['মালামালের দর', 'Material rates'], about: ['নতুন এস্টিমেটে এই দর বসে। বাজারদর প্রায়ই বদলায়, তাই আগে হালনাগাদ করুন।', 'New estimates use these rates. Prices change often, so update them first.'] },
      { id: 'crew_templates', icon: HardHat, name: ['শ্রমিক দল', 'Crews'], about: ['এগুলো থেকে এস্টিমেটে কাজের দিন হিসাব হয়। ঠিকাদার নিশ্চিত না করা পর্যন্ত এগুলো অনুমান।', 'Used to work out the days in an estimate. They are assumptions until the contractor confirms them.'] },
      { id: 'build_items', icon: ShoppingCart, name: ['নির্মাণের খরচের তালিকা', 'Construction items'], about: ['নির্মাণে যেসব মাল, শ্রমিক ও সেবার হিসাব রাখা হয়। ব্যবহার শুরু হলে একক বা খাত আর বদলানো যায় না।', 'Materials, labour and services used in construction. Units and categories cannot change once an item is in use.'] },
      { id: 'estimator_inputs', icon: Calculator, name: ['এস্টিমেটের ডিফল্ট', 'Estimate defaults'], about: ['নতুন এস্টিমেট এই মান দিয়ে শুরু হয়। সেভ করা এস্টিমেট বদলায় না।', 'New estimates start with these values. Saved estimates do not change.'] },
    ],
  },
  {
    name: ['ওয়েবসাইট', 'Website'],
    pages: [
      { id: 'site_content', icon: Type, name: ['ওয়েবসাইটের লেখা', 'Website text'], about: ['হোমপেজ ও লগইন পেজের লেখা, সেবা, ধাপ, নিয়ম ও প্রশ্ন। সেভ করলে সাথে সাথে বদলায়।', 'The words, services, steps, rules and questions on the home and login pages. Changes show straight away.'] },
      { id: 'site_images', icon: ImageIcon, name: ['লোগো ও ছবি', 'Logo and pictures'], about: ['লোগো এবং বড় ছবিগুলো বদলান', 'Change the logo and the large photos'] },
    ],
  },
  {
    name: ['সাধারণ', 'General'],
    pages: [
      { id: 'company_profile', icon: Building2, name: ['কোম্পানির তথ্য', 'Company details'], about: ['ওয়েবসাইটের ওপরে ও নিচে এই তথ্য দেখা যায়। ফাঁকা ঘর দেখানো হয় না।', 'Shown at the top and bottom of the website. Empty boxes are not shown.'] },
      { id: 'app_settings', icon: Bell, name: ['নিয়ম ও বার্তা', 'Rules and messages'], about: ['সাধারণ নিয়ম, আর কখন SMS বা ইমেইল যাবে', 'General rules, and when to send an SMS or email'] },
      { id: 'legal_documents', icon: Scale, name: ['আইনি লেখা', 'Legal text'], about: ['আসল ব্যবহারের আগে আইনজীবীকে দিয়ে চূড়ান্ত করান', 'Have a lawyer finalise these before real use'] },
    ],
  },
];
const PAGES = GROUPS.flatMap((g) => g.pages);

export default function Config() {
  const { tr, pair } = useApp();
  const [params, setParams] = useSearchParams();
  const page = PAGES.find((p) => p.id === params.get('page')) ?? PAGES[0];
  const open = (id: string) => setParams({ page: id }, { replace: true });
  return (
    <div>
      <PageHeader title={tr('কনফিগারেশন', 'Configuration')} subtitle={tr('প্রতিটি পরিবর্তন অডিট লগে থাকে', 'Every change is saved in the audit log')} />
      <div className="grid items-start gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <select className="input lg:hidden" value={page.id} aria-label={tr('কী বদলাবেন, বেছে নিন', 'Choose what to change')} onChange={(e) => open(e.target.value)}>
          {GROUPS.map((g) => (
            <optgroup key={g.name[1]} label={pair(g.name)}>
              {g.pages.map((p) => <option key={p.id} value={p.id}>{pair(p.name)}</option>)}
            </optgroup>
          ))}
        </select>
        <nav className="card hidden p-3! lg:block" aria-label={tr('কনফিগারেশনের মেনু', 'Configuration menu')}>
          {GROUPS.map((g) => (
            <div key={g.name[1]} className="not-first:mt-3">
              <p className="px-2 pb-1 text-xs font-semibold text-muted">{pair(g.name)}</p>
              {g.pages.map((p) => (
                <button
                  key={p.id} type="button" onClick={() => open(p.id)} aria-current={p.id === page.id ? 'page' : undefined}
                  className={`flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2 text-start text-sm ${
                    p.id === page.id ? 'bg-accent-soft font-semibold text-accent-strong' : 'hover:bg-sunken'}`}
                >
                  <p.icon size={17} className="shrink-0" aria-hidden />{pair(p.name)}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="min-w-0 space-y-4">
          <div>
            <h2 className="text-lg font-semibold">{pair(page.name)}</h2>
            <p className="text-sm text-muted">{pair(page.about)}</p>
          </div>
          {page.id === 'workflow' && <Workflow />}
          {page.id === 'company_profile' && <Company />}
          {page.id === 'site_content' && <SiteContent />}
          {page.id === 'site_images' && <SiteImages />}
          {page.id === 'app_settings' && <GeneralSettings />}
          {page.id === 'estimator_inputs' && <EstimateDefaults />}
          {page.id === 'legal_documents' && <LegalTexts />}
          {['form_fields', 'document_types', 'checklist_items', 'payment_items', 'rates', 'crew_templates', 'build_items'].includes(page.id)
            && <SimpleList key={page.id} table={page.id} />}
        </div>
      </div>
    </div>
  );
}

/* Stages and rules ------------------------------------------------------------------ */

const STAGE_COLUMNS: Column[] = [
  ...LABELS,
  {
    name: 'kind', label: ['এই ধাপে কী হয়', 'What happens at this stage'], type: 'select', fixed: true, fallback: 'other', heading: ['কাজ', 'Work'],
    hint: ['পরে বদলানো যায় না', 'Cannot be changed later'], choices: choices(STAGE_KINDS, ['other', 'review', 'visit', 'returned']),
  },
  {
    name: 'queue', label: ['কোন স্টাফদের তালিকায় যাবে', 'Which staff queue it goes to'], type: 'select', nullable: true,
    choices: [['', ['কোনোটিতে নয়', 'None']], ...choices(QUEUE_NAMES, ['new_applications', 'document_review', 'site_visit'])],
    hint: ['তালিকা না দিলে অ্যাডমিন, বা অ্যাডমিন যাঁকে দায়িত্ব দেন, তিনি কাজ করবেন', 'Without a queue, an admin or someone they assign does the work'],
  },
  { name: 'sla_days', label: ['কত দিনে শেষ হওয়ার কথা', 'Target number of days'], type: 'number', nullable: true, hint: ['বেশি দিন লাগলে তালিকায় চিহ্ন দেখাবে', 'The list marks applications that take longer'] },
  SORT,
];

function Workflow() {
  const { backend, run, tr, pair, label } = useApp();
  const form = useForm();
  const [stage, setStage] = useState<Row | null>(null);
  const [rule, setRule] = useState<Row | null>(null);
  const result = useData('workflow', async (b) => {
    const [stages, rules] = await Promise.all([
      b.select<Stage>('workflow_stages', { order: 'sort' }), b.select<Transition>('workflow_transitions', { order: 'sort' }),
    ]);
    return { stages, rules };
  });

  return (
    <Ready result={result}>
      {({ stages, rules }) => {
        const stageChoices: Choice[] = stages.filter((s) => s.active).map((s) => [s.code, [s.label_bn, s.label_en]]);
        const ruleColumns: Column[] = [
          { ...LABELS[0], heading: ['বোতামের লেখা', 'Button text'] }, LABELS[1],
          { name: 'from_stage', label: ['কোন ধাপে দেখা যাবে', 'Shown at stage'], type: 'select', choices: stageChoices, required: true, heading: ['কোথা থেকে কোথায়', 'From and to'] },
          { name: 'to_stage', label: ['চাপলে কোন ধাপে যাবে', 'Moves to stage'], type: 'select', choices: stageChoices, required: true },
          { name: 'actors', label: ['কে চাপতে পারবেন', 'Who can use it'], type: 'checks', fallback: ['super_admin'], choices: choices(ACTORS), heading: ['নিয়ম', 'Rules'] },
          { name: 'guards', label: ['আগে যা পূরণ হতে হবে', 'What must be done first'], type: 'checks', fallback: [], choices: choices(GUARDS) },
          { name: 'requires_reason', label: ['কারণ লিখতে হবে', 'A reason is needed'], type: 'checkbox', fallback: false },
          { name: 'tone', label: ['বোতামের ধরন', 'Button style'], type: 'select', fallback: 'primary', choices: choices(TONES) },
          SORT,
        ];
        const setActive = (table: string, key: Record<string, string>, active: boolean) =>
          run(() => backend.update(table, key, { active }), active ? tr('চালু হয়েছে।', 'Switched on.') : tr('বন্ধ হয়েছে।', 'Switched off.'));
        return (
          <>
            <Notice>
              {tr(
                'কিছু নিয়ম সব সময় থাকবে: ফেরত বা প্রত্যাখ্যানে কারণ লাগবে, সরাসরি প্রত্যাখ্যান শুধু অ্যাডমিন করবেন, আর অনুমোদনের আগে সাইট পরিদর্শনে উপযুক্ত ফল লাগবে।',
                'Some rules always apply: a return or rejection needs a reason, only admins can hard reject, and approval needs a suitable site visit.',
              )}
            </Notice>
            <div><AddButton onClick={() => setStage({})}>{tr('নতুন ধাপ', 'New stage')}</AddButton></div>
            <ol className="space-y-4">
              {stages.map((s, n) => {
                const own = rules.filter((t) => t.from_stage === s.code);
                const final = ['approved', 'rejected'].includes(s.kind);
                return (
                  <li key={s.code} className={`card ${s.active ? '' : 'opacity-70'}`}>
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent-soft font-semibold text-accent-strong">{n + 1}</span>
                      <div className="min-w-0 flex-1 basis-44">
                        <h3 className="font-semibold">{label(s)}</h3>
                        <p className="text-sm text-muted">
                          {[pair(STAGE_KINDS[s.kind]),
                            s.queue && `${tr('তালিকা', 'Queue')}: ${pair(QUEUE_NAMES[s.queue])}`,
                            s.sla_days && tr(`${s.sla_days} দিনের মধ্যে`, `within ${s.sla_days} days`)].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                      <button type="button" className="btn" aria-label={tr(`${s.label_bn}: ধাপ বদলান`, `${s.label_en}: edit stage`)} onClick={() => setStage(s)}>
                        <Pencil size={16} aria-hidden />{tr('বদলান', 'Edit')}
                      </button>
                      {!final && s.kind !== 'draft' && (
                        <Toggle checked={s.active} label={tr(`${s.label_bn}: চালু`, `${s.label_en}: on`)} onChange={(v) => setActive('workflow_stages', { code: s.code }, v)} />
                      )}
                    </div>
                    {final ? (
                      <p className="mt-3 text-sm text-muted">{tr('এটি শেষ ধাপ, এখান থেকে আর কোথাও যায় না।', 'This is a final stage. Applications do not move on from here.')}</p>
                    ) : (
                      <div className="mt-4 space-y-2">
                        <p className="text-sm font-medium">{tr('এই ধাপের বোতাম', 'Buttons at this stage')}</p>
                        {own.length === 0 && <Notice tone="warn">{tr('এখানে কোনো বোতাম নেই, তাই আবেদন এই ধাপে আটকে যাবে।', 'There are no buttons here, so applications would get stuck.')}</Notice>}
                        {own.map((t) => (
                          <div key={t.id} className={`flex flex-wrap items-center gap-3 rounded-xl bg-sunken px-3 py-2 ${t.active ? '' : 'opacity-60'}`}>
                            <div className="min-w-0 flex-1 basis-60 space-y-1 text-sm">
                              <p className="flex flex-wrap items-center gap-2">
                                <b className="font-semibold">{label(t)}</b><ArrowRight size={15} className="text-muted" aria-hidden />
                                <StageBadge stage={stages.find((x) => x.code === t.to_stage)} />
                              </p>
                              <p className="text-muted">{tr('কে পারবেন', 'Who')}: {t.actors.map((a) => pair(ACTORS[a])).join(', ')}</p>
                              {(t.guards.length > 0 || t.requires_reason) && (
                                <p className="text-muted">
                                  {tr('যা লাগবে', 'Needs')}: {[...t.guards.map((g) => pair(GUARDS[g])), ...(t.requires_reason ? [tr('কারণ লেখা', 'a reason')] : [])].join(', ')}
                                </p>
                              )}
                            </div>
                            <button type="button" className="btn" aria-label={tr(`${t.label_bn}: বোতাম বদলান`, `${t.label_en}: edit button`)} onClick={() => setRule(t)}>
                              <Pencil size={16} aria-hidden />{tr('বদলান', 'Edit')}
                            </button>
                            <Toggle checked={t.active} label={tr(`${t.label_bn}: চালু`, `${t.label_en}: on`)} onChange={(v) => setActive('workflow_transitions', { id: t.id }, v)} />
                          </div>
                        ))}
                        {s.active && (
                          <button type="button" className="btn" onClick={() => setRule({ from_stage: s.code })}><Plus size={16} aria-hidden />{tr('বোতাম যোগ করুন', 'Add button')}</button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
            {stage && (
              <FormDialog
                title={stage.code ? tr('ধাপ বদলান', 'Edit stage') : tr('নতুন ধাপ', 'New stage')} onClose={() => setStage(null)}
                fields={form.fields(STAGE_COLUMNS, !stage.code)} initial={form.initial(STAGE_COLUMNS, stage)}
                onSave={async (v) => {
                  const row = toRow(STAGE_COLUMNS.filter((c) => !stage.code || !c.fixed), v);
                  if (stage.code) return backend.update('workflow_stages', { code: stage.code }, row);
                  // Applicants can make changes only while their application is returned to them.
                  return backend.insert('workflow_stages', {
                    ...row, owner_can_edit: row.kind === 'returned', code: makeKey(row.label_en, stages.map((s) => s.code)),
                  });
                }}
              >
                {!stage.code && <Notice>{tr('ধাপ তৈরির পরে অন্য ধাপ থেকে এখানে আসার এবং এখান থেকে যাওয়ার বোতাম যোগ করুন।', 'After creating the stage, add buttons that lead to it and away from it.')}</Notice>}
              </FormDialog>
            )}
            {rule && (
              <FormDialog
                title={rule.id ? tr('বোতাম বদলান', 'Edit button') : tr('নতুন বোতাম', 'New button')} onClose={() => setRule(null)}
                fields={form.fields(ruleColumns, !rule.id)} initial={form.initial(ruleColumns, rule)}
                onSave={async (v) => {
                  const row = toRow(ruleColumns, v);
                  if (!row.actors.length) throw new BackendError('choose_person');
                  if (rule.id) return backend.update('workflow_transitions', { id: rule.id }, row);
                  const used = rules.filter((t) => t.from_stage === row.from_stage).map((t) => t.action);
                  return backend.insert('workflow_transitions', { ...row, action: makeKey(row.label_en, used) });
                }}
              />
            )}
          </>
        );
      }}
    </Ready>
  );
}

/* Simple lists ------------------------------------------------------------------------- */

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

export function StatusBadge({ status }: { status: string }) {
  const { pair } = useApp();
  return <Badge tone={status === 'confirmed' ? 'good' : status === 'default' ? 'neutral' : 'warn'}>{pair(VALUE_STATUS[status])}</Badge>;
}

function ListRow({ title, badges, details, main, updated, onEdit, editLabel, toggle }: {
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

function SimpleList({ table }: { table: string }) {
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

function Company() {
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
  self_submit_needs_phone: ['চালু থাকলে ফোন যাচাই ছাড়া কেউ আবেদন জমা দিতে পারবেন না।', 'When on, nobody can submit an application without a verified phone.'],
  investor_online_payments: ['আইনি যাচাই শেষ না হওয়া পর্যন্ত বন্ধ রাখুন।', 'Keep this off until the legal review is finished.'],
};

function GeneralSettings() {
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

function EstimateDefaults() {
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

function LegalTexts() {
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
