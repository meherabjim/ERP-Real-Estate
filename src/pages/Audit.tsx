import { useState } from 'react';
import { ArrowRight, FileSpreadsheet, Pencil, Plus, Trash2 } from 'lucide-react';
import { useApp, useData } from '../context/App';
import { FIELD_BY_KEY } from '../estimator/fields';
import { inputText } from '../estimator/tables';
import { LAB_FIELDS, type Layer } from '../soil/model';
import type { Application, Due, FormField, Labelled, Payment, Profile, Project, Stage, Transition } from '../lib/models';
import { BACKGROUND_TABLES, COLUMNS, findValue, systemText, TABLES, type Name } from '../lib/names';
import { deviceWords } from '../lib/device';
import { downloadCsv, formatDate, formatDateTime } from '../lib/format';
import { Badge, Card, Empty, PageHeader, Ready, TableScroll, Tabs } from '../components/ui';

type Values = Record<string, unknown> | null;
interface AuditRow {
  id: number; at: string; actor_name: string; table_name: string; row_id: string | null;
  action: 'INSERT' | 'UPDATE' | 'DELETE'; old_value: Values; new_value: Values;
}
interface LoginRow { id: number; at: string; user_id: string; device: string }
interface AccessRow { id: number; at: string; viewer: string | null; subject: string; what: string; reason: string }

const ACTIONS = {
  INSERT: { name: ['যোগ করেছেন', 'added'] as Name, icon: Plus, tone: 'good' as const },
  UPDATE: { name: ['বদলেছেন', 'changed'] as Name, icon: Pencil, tone: 'accent' as const },
  DELETE: { name: ['মুছেছেন', 'deleted'] as Name, icon: Trash2, tone: 'bad' as const },
};
/** Technical values that do not help a reader. */
const HIDDEN = ['id', 'key', 'code', 'mime', 'tran_id', 'val_id', 'gateway_url', 'created_at', 'updated_at', 'request_key', 'stage_since', 'visit_stage_since', 'revision', 'path', 'ref_id', 'link'];
/** Changes to these tables by the system come from installing or updating the app. */
const SETUP_TABLES = [
  'company_profile',
  'app_settings', 'checklist_items', 'crew_templates', 'document_types', 'estimator_inputs', 'form_fields',
  'legal_documents', 'payment_items', 'rates', 'role_defaults', 'workflow_stages', 'workflow_transitions',
];
const STEP = 300;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export default function Audit() {
  const { tr } = useApp();
  const [tab, setTab] = useState('logins');
  return (
    <div>
      <PageHeader title={tr('অডিট লগ', 'Audit log')} subtitle={tr('কে কখন কোন ডিভাইস থেকে লগইন করেছেন, আর কে কী বদলেছেন। অ্যাপ থেকে এই রেকর্ড বদলানো বা মোছা যায় না।', 'Who logged in, when and from which device, and who changed what. These records cannot be changed or deleted in the app.')} />
      <Tabs value={tab} onChange={setTab} tabs={[['logins', tr('লগইন', 'Logins')], ['changes', tr('তথ্য পরিবর্তন', 'Data changes')], ['access', tr('ব্যক্তিগত তথ্য দেখা', 'Personal data access')]]} />
      {tab === 'logins' ? <Logins /> : tab === 'changes' ? <Changes /> : <Access />}
    </div>
  );
}

/** Turns stored values into words, using the names of people, projects, stages and so on. */
function useWords() {
  const { tr, pair, label, lang } = useApp();
  const lookups = useData(`audit-names-${lang}`, async (b) => {
    const [offers, bookings, soil, holes, people, projects, apps, payments, dues, stages, rules, fields, ...lists] = await Promise.all([
      b.select<{ id: string; ref_no: string }>('offers'), b.select<{ id: string; ref_no: string }>('offer_bookings'),
      b.select<{ id: string; ref_no: string }>('soil_reports'), b.select<{ id: string; code: string }>('boreholes'),
      b.select<Profile>('profiles'), b.select<Project>('projects'), b.select<Application>('land_applications'),
      b.select<Payment>('payments'), b.rpc<Due[]>('list_dues'), b.select<Stage>('workflow_stages'),
      b.select<Transition>('workflow_transitions'), b.select<FormField>('form_fields'),
      ...['document_types', 'checklist_items', 'payment_items', 'rates', 'crew_templates', 'app_settings']
        .map((t) => b.select<Labelled & { key: string }>(t)),
    ]);
    const records: Record<string, string> = {};
    for (const x of [...offers, ...bookings]) records[x.id] = x.ref_no;
    for (const s of soil) records[s.id] = s.ref_no;
    for (const h of holes) records[h.id] = h.code;
    for (const p of people) records[p.id] = (lang === 'en' && p.full_name_en) || p.full_name;
    for (const p of projects) records[p.id] = (lang === 'en' && p.name_en) || p.name;
    for (const a of apps) records[a.id] = a.ref_no;
    for (const p of payments) records[p.id] = p.ref_no;
    const dueNames = Object.fromEntries(dues.map((d) => [d.id, d as Labelled]));
    const keys: Record<string, Labelled> = Object.fromEntries([...fields, ...lists.flat()].map((x) => [x.key, x]));
    return {
      records, dueNames, keys,
      stages: Object.fromEntries(stages.map((s) => [s.code, s as Labelled])),
      rules: Object.fromEntries(rules.flatMap((t) => [[t.action, t as Labelled], [t.id, t as Labelled]])),
      options: Object.fromEntries(fields.map((f) => [f.key, Object.fromEntries(f.options.map((o) => [o.value, o[lang]]))])),
    };
  });
  const names = lookups.data;

  const keyName = (key: string) => label(names?.keys[key]) || FIELD_BY_KEY[key]?.label[lang] || '';
  const recordName = (id: string) => names?.records[id] || label(names?.dueNames[id]) || label(names?.rules[id]) || '';

  function word(table: string, column: string, value: unknown): string {
    if (value === null || value === undefined || value === '') return '—';
    if (typeof value === 'boolean') return value ? tr('হ্যাঁ', 'Yes') : tr('না', 'No');
    if (table === 'estimator_inputs' || typeof value === 'number') return String(value);
    if (column === 'layers' && Array.isArray(value)) {
      return (value as Layer[]).map((l) => `${(lang === 'en' && l.soil_en) || l.soil}: ${l.thickness_m} ${tr('মিটার', 'm')}`).join(', ') || '—';
    }
    if (column === 'results' && typeof value === 'object') {
      return Object.entries(value).map(([k, v]) => `${pair(LAB_FIELDS[k]?.name)}: ${v} ${pair(LAB_FIELDS[k]?.unit)}`.trim()).join(', ');
    }
    if (Array.isArray(value)) {
      if (!value.length) return tr('কিছু নেই', 'None');
      return value.map((v) => (v && typeof v === 'object' && 'bn' in v ? String((v as any)[lang]) : word(table, column, v))).join(', ');
    }
    if (typeof value === 'object') {
      return tr(`${Object.keys(value).length}টি তথ্য`, `${Object.keys(value).length} values`);
    }
    const text = String(value);
    const fixed = findValue(table, column, text);
    if (fixed) return pair(fixed);
    if (column === 'action') return label(names?.rules[text]) || text;
    if (names?.options[column]?.[text]) return names.options[column][text];
    if (['stage', 'from_stage', 'to_stage', 'charge_on_stage'].includes(column)) return label(names?.stages[text]) || text;
    if (['doc_type', 'item_key', 'rate_key', 'crew_key', 'key'].includes(column)) return keyName(text) || text;
    if (UUID.test(text)) return recordName(text) || tr('অন্য একটি রেকর্ড', 'Another record');
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return formatDate(text);
    if (/^\d{4}-\d{2}-\d{2}T/.test(text)) return formatDateTime(text);
    return pair(systemText(text));
  }

  /** The record that changed, such as "LA-00003" or "Cement". */
  function subject(r: AuditRow): string {
    const v = { ...r.old_value, ...r.new_value } as Record<string, any>;
    if (r.row_id) {
      const known = (UUID.test(r.row_id) ? recordName(r.row_id) : '') || label(names?.stages[r.row_id]) || keyName(r.row_id) || (r.table_name === 'role_defaults' ? word('role_defaults', 'role', r.row_id) : '');
      if (known) return known;
    }
    const own = v.ref_no || v.full_name || (lang === 'bn' ? v.label_bn || v.title_bn : v.label_en || v.title_en) || (typeof v.name === 'string' && v.name);
    if (own) return String(own);
    const linked = ['booking_id', 'offer_id', 'due_id', 'borehole_id', 'report_id', 'application_id', 'payment_id', 'project_id', 'user_id', 'payer_id', 'owner_id', 'ref_id'].map((k) => v[k]).find((x) => typeof x === 'string' && recordName(x));
    return linked ? recordName(linked) : '';
  }

  /** Changes inside a group of values, such as the land details or estimate inputs, are listed one by one. */
  function changes(r: AuditRow): { name: string; from: string; to: string }[] {
    const out: { name: string; from: string; to: string }[] = [];
    for (const column of Object.keys(r.new_value ?? r.old_value ?? {})) {
      if (HIDDEN.includes(column)) continue;
      // Text is shown only in the language being used, so the page never mixes the two.
      if (column.endsWith(lang === 'bn' ? '_en' : '_bn')) continue;
      const before = r.old_value?.[column];
      const after = r.new_value?.[column];
      const isGroup = (x: unknown) => x !== null && typeof x === 'object' && !Array.isArray(x);
      if (['form_data', 'checklist', 'inputs', 'confirmed'].includes(column) && (isGroup(before) || isGroup(after))) {
        const a = (before ?? {}) as Record<string, unknown>;
        const b = (after ?? {}) as Record<string, unknown>;
        const estimate = column === 'inputs' || column === 'confirmed';
        // A new estimate has many values, so only the number of them is shown.
        if (estimate && r.action !== 'UPDATE') {
          out.push({ name: pair(COLUMNS[column]), from: word(r.table_name, column, before), to: word(r.table_name, column, after) });
          continue;
        }
        for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
          if (JSON.stringify(a[key]) === JSON.stringify(b[key])) continue;
          const show = (v: unknown) => (estimate && FIELD_BY_KEY[key] ? inputText(FIELD_BY_KEY[key], v, lang) : word('', key, v));
          out.push({
            name: `${column === 'confirmed' ? `${pair(COLUMNS.confirmed)}: ` : ''}${keyName(key) || pair(COLUMNS[column])}`,
            from: show(a[key]), to: show(b[key]),
          });
        }
        continue;
      }
      let from = word(r.table_name, column, before);
      let to = word(r.table_name, column, after);
      if (r.table_name === 'estimator_inputs' && column === 'default_value' && r.row_id && FIELD_BY_KEY[r.row_id]) {
        from = inputText(FIELD_BY_KEY[r.row_id], before, lang);
        to = inputText(FIELD_BY_KEY[r.row_id], after, lang);
      }
      out.push({ name: pair(COLUMNS[column]) || tr('অন্যান্য', 'Other'), from, to });
    }
    return out;
  }
  return { ready: Boolean(names), subject, changes };
}

function Changes() {
  const { tr, pair, typed } = useApp();
  const words = useWords();
  const [filter, setFilter] = useState('important');
  const [limit, setLimit] = useState(STEP);
  const result = useData(`audit-${limit}`, (b) => b.select<AuditRow>('audit_log', { order: 'id', desc: true, limit }));
  const keep = (r: AuditRow) => (filter === 'important'
    ? !BACKGROUND_TABLES.includes(r.table_name) && !(r.actor_name === 'system' && SETUP_TABLES.includes(r.table_name)) : filter === 'all' || r.table_name === filter);

  return (
    <Ready result={words.ready ? result : { error: result.error }}>
      {(all) => {
        const rows = all.filter(keep);
        return (
          <Card
            title={tr(`${rows.length}টি পরিবর্তন`, `${rows.length} changes`)}
            subtitle={tr(`সর্বশেষ ${all.length}টি রেকর্ড থেকে`, `From the latest ${all.length} records`)}
            action={(
              <button
                type="button" className="btn" disabled={!rows.length}
                onClick={() => downloadCsv([
                  [tr('সময়', 'Time'), tr('কে', 'Who'), tr('কী করেছেন', 'Action'), tr('কোথায়', 'Where'), tr('কোনটি', 'Record'), tr('কী বদলেছে', 'What changed'), tr('আগের মান', 'Old value'), tr('নতুন মান', 'New value')],
                  ...rows.flatMap((r) => words.changes(r).map((c) => [
                    formatDateTime(r.at), pair(systemText(typed(r.actor_name))), pair(ACTIONS[r.action].name), pair(TABLES[r.table_name]), words.subject(r), c.name, c.from, c.to,
                  ])),
                ], 'audit')}
              >
                <FileSpreadsheet size={16} aria-hidden />CSV
              </button>
            )}
          >
            <select className="input mb-3 sm:max-w-xs" value={filter} aria-label={tr('কোন পরিবর্তন দেখবেন', 'Which changes to show')} onChange={(e) => setFilter(e.target.value)}>
              <option value="important">{tr('গুরুত্বপূর্ণ পরিবর্তন', 'Important changes')}</option>
              <option value="all">{tr('সব রেকর্ড', 'All records')}</option>
              <optgroup label={tr('শুধু একটি অংশ', 'Only one part')}>
                {Object.entries(TABLES).map(([id, name]) => <option key={id} value={id}>{pair(name)}</option>)}
              </optgroup>
            </select>
            {rows.length === 0 && <Empty>{tr('এখানে কোনো পরিবর্তন নেই।', 'There are no changes here.')}</Empty>}
            <ul className="divide-y divide-line">
              {rows.map((r) => {
                const { icon: Icon, name, tone } = ACTIONS[r.action];
                const subject = words.subject(r);
                const list = words.changes(r);
                return (
                  <li key={r.id} className="flex gap-3 py-3 text-sm">
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-sunken text-muted"><Icon size={15} aria-hidden /></span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <b className="font-semibold">{pair(TABLES[r.table_name])}{subject && `: ${subject}`}</b>
                        <Badge tone={tone}>{pair(name)}</Badge>
                      </p>
                      <p className="text-xs text-muted">{pair(systemText(typed(r.actor_name)))} · {formatDateTime(r.at)}</p>
                      {r.action === 'UPDATE' ? (
                        <ul>
                          {list.map((c) => (
                            <li key={c.name} className="flex flex-wrap items-center gap-x-1.5">
                              <span className="text-muted">{c.name}:</span> <span>{c.from}</span>
                              <ArrowRight size={13} className="text-muted" aria-hidden /><b className="font-medium">{c.to}</b>
                            </li>
                          ))}
                        </ul>
                      ) : list.length > 0 && (
                        <details>
                          <summary className="inline-flex min-h-8 items-center text-accent">{tr('বিস্তারিত দেখুন', 'Show details')}</summary>
                          <dl className="mt-1 space-y-0.5">
                            {list.map((c) => {
                              const value = r.action === 'DELETE' ? c.from : c.to;
                              return value !== '—' && <div key={c.name}><dt className="inline text-muted">{c.name}: </dt><dd className="inline">{value}</dd></div>;
                            })}
                          </dl>
                        </details>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            {all.length === limit && limit < 900 && (
              <button type="button" className="btn mt-3 w-full" onClick={() => setLimit((n) => n + STEP)}>{tr('আরও পুরোনো রেকর্ড দেখুন', 'Show older records')}</button>
            )}
          </Card>
        );
      }}
    </Ready>
  );
}

function Logins() {
  const { tr, pair, typed } = useApp();
  const result = useData('logins', async (b) => {
    const [rows, people] = await Promise.all([
      b.select<LoginRow>('login_log', { order: 'id', desc: true, limit: 500 }), b.select<Profile>('profiles'),
    ]);
    return rows.map((r) => ({ ...r, name: typed(people.find((p) => p.id === r.user_id)?.full_name) }));
  });
  return (
    <Card>
      <Ready result={result}>
        {(rows) => (rows.length === 0 ? <Empty>{tr('এখনো কেউ লগইন করেননি।', 'Nobody has logged in yet.')}</Empty> : (
          <TableScroll>
            <table className="table min-w-[32rem]">
              <thead>
                <tr><th>{tr('সময়', 'Time')}</th><th>{tr('কে', 'Who')}</th><th>{tr('ডিভাইস', 'Device')}</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} data-login>
                    <td className="whitespace-nowrap">{formatDateTime(r.at)}</td>
                    <td>{r.name || <span className="text-muted">{tr('মুছে ফেলা ব্যবহারকারী', 'Deleted user')}</span>}</td>
                    <td>{deviceWords(r.device).map((w) => pair(w)).join(' · ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        ))}
      </Ready>
    </Card>
  );
}

function Access() {
  const { tr, pair, typed } = useApp();
  const result = useData('pii-access', async (b) => {
    const [rows, people] = await Promise.all([
      b.select<AccessRow>('pii_access_log', { order: 'id', desc: true, limit: 500 }), b.select<Profile>('profiles'),
    ]);
    const nameOf = (id: string | null) => typed(people.find((p) => p.id === id)?.full_name) || '—';
    return rows.map((r) => ({ ...r, viewerName: nameOf(r.viewer), subjectName: nameOf(r.subject) }));
  });
  return (
    <Card>
      <Ready result={result}>
        {(rows) => (rows.length === 0 ? <Empty>{tr('এখনো কেউ ব্যক্তিগত তথ্য দেখেননি।', 'Nobody has viewed personal data yet.')}</Empty> : (
          <TableScroll>
            <table className="table min-w-[38rem]">
              <thead>
                <tr><th>{tr('সময়', 'Time')}</th><th>{tr('কে দেখেছেন', 'Viewed by')}</th><th>{tr('কার তথ্য', 'Whose data')}</th><th>{tr('কী', 'What')}</th><th>{tr('কারণ', 'Reason')}</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap">{formatDateTime(r.at)}</td><td>{r.viewerName}</td>
                    <td>{r.subjectName}</td><td>{pair(systemText(r.what))}</td><td>{pair(systemText(r.reason))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        ))}
      </Ready>
    </Card>
  );
}
