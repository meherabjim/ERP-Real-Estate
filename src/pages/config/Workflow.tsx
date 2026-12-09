/** Settings: the steps of a land application and the moves between them. */
import { useState } from 'react';
import { ArrowRight, Pencil, Plus } from 'lucide-react';
import { useApp, useData } from '../../context/App';
import { BackendError } from '../../backend/types';
import type { Stage, Transition } from '../../lib/models';
import { ACTORS, GUARDS, QUEUE_NAMES, STAGE_KINDS, TONES } from '../../lib/names';
import { StageBadge } from '../../components/land';
import { AddButton, FormDialog, Notice, Ready, Toggle } from '../../components/ui';
import { type Choice, type Column, LABELS, type Row, SORT, choices, makeKey, toRow, useForm } from './shared';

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

export function Workflow() {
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
