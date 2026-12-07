import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarClock, Check, FileDown, LocateFixed, Pencil, Send, TriangleAlert } from 'lucide-react';
import type { Backend } from '../backend/types';
import { useApp, useData } from '../context/App';
import type {
  Action, AppEvent, Application, ApplicationMessage, ChecklistItem, DocumentType, FileRow, FormField, Profile, Project, Stage, Visit,
} from '../lib/models';
import { isCustomer } from '../lib/models';
import { formatDate, formatDateTime, formatNumber, parseNumber, today } from '../lib/format';
import { useCompany } from '../lib/company';
import { HISTORY_STEPS, systemText } from '../lib/names';
import { FormValue, latestFiles, MapLink, StageBadge, toFields, toFormData } from '../components/land';
import {
  ActionButton, Badge, Card, Empty, FileButton, FormDialog, Notice, PageHeader, Ready, UploadButton, type Values,
} from '../components/ui';

async function loadAll(b: Backend, id: string) {
  const [apps, stages, fields, docTypes, checklist, events, files, visits, actions, people, projects, messages] = await Promise.all([
    b.select<Application>('land_applications', { eq: { id } }),
    b.select<Stage>('workflow_stages'),
    b.select<FormField>('form_fields', { order: 'sort' }),
    b.select<DocumentType>('document_types', { order: 'sort' }),
    b.select<ChecklistItem>('checklist_items', { order: 'sort' }),
    b.select<AppEvent>('application_events', { eq: { application_id: id }, order: 'id' }),
    b.select<FileRow>('files', { eq: { ref_id: id }, order: 'created_at' }),
    b.select<Visit>('site_visits', { eq: { application_id: id }, order: 'created_at', desc: true }),
    b.rpc<Action[]>('available_actions', { p_id: id }),
    b.select<Profile>('profiles'),
    b.select<Project>('projects', { order: 'code' }),
    b.select<ApplicationMessage>('application_messages', { eq: { application_id: id }, order: 'created_at' }),
  ]);
  return { app: apps[0] as Application | undefined, stages, fields, docTypes, checklist, events, files, visits, actions, people, projects, messages };
}
type Data = Awaited<ReturnType<typeof loadAll>>;
type Loaded = Data & { app: Application; stage: Stage; actsAsOwner: boolean; worksOn: boolean };

export default function ApplicationPage() {
  const { id = '' } = useParams();
  const { me, tr, label, typed } = useApp();
  const user = me!;
  const result = useData(`application-${id}`, (b) => loadAll(b, id));

  return (
    <div className="space-y-5">
      <Link to="/applications" className="no-print inline-flex min-h-9 items-center gap-1.5 text-sm text-accent hover:underline">
        <ArrowLeft size={16} aria-hidden />{tr('সব আবেদন', 'All applications')}
      </Link>
      <Ready result={result}>
        {(loaded) => {
          const { app } = loaded;
          const stage = loaded.stages.find((s) => s.code === app?.stage);
          if (!app || !stage) return <Notice tone="warn">{tr('আবেদনটি নেই, বা আপনার দেখার অনুমতি নেই।', 'This application does not exist, or you do not have access to it.')}</Notice>;
          const owner = loaded.people.find((p) => p.id === app.owner_id);
          // These only decide what to show. The database checks every action again.
          const actsAsOwner = app.owner_id === user.id || (user.role === 'staff' && owner?.created_by === user.id);
          const worksOn = user.role === 'super_admin' || (user.role === 'staff' && !actsAsOwner);
          const data: Loaded = { ...loaded, app, stage, actsAsOwner, worksOn };
          return (
            <>
              <PageHeader title={app.ref_no} subtitle={[!isCustomer(user.role) && typed(owner?.full_name), String(app.form_data.area_name ?? '')].filter(Boolean).join(' · ')}>
                {worksOn && <PdfButton data={data} />}
                <StageBadge stage={stage} />
              </PageHeader>
              {app.status_reason && (
                <Notice tone={stage.kind === 'rejected' ? 'bad' : 'warn'}>
                  <b className="font-semibold">{label(stage)}:</b> {app.status_reason}
                </Notice>
              )}
              {app.visit_at && stage.kind === 'visit' && (
                <Notice><CalendarClock size={16} className="mr-1 inline" aria-hidden />{tr('সাইট পরিদর্শন', 'Site visit')}: {formatDateTime(app.visit_at)}</Notice>
              )}
              <Actions data={data} />
              <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                <div className="space-y-5">
                  <Details data={data} />
                  <Documents data={data} />
                  <Messages data={data} />
                  {worksOn && <SiteVisit data={data} />}
                </div>
                <div className="space-y-5">
                  {worksOn && <Assignment data={data} />}
                  {user.role === 'super_admin' && stage.kind === 'approved' && <ProjectLink data={data} />}
                  <HistoryCard data={data} />
                </div>
              </div>
            </>
          );
        }}
      </Ready>
    </div>
  );
}

function Actions({ data: { app, actions, fields, docTypes } }: { data: Loaded }) {
  const { backend, run, tr, label } = useApp();
  const [asking, setAsking] = useState<Action | null>(null);
  if (!actions.length) return null;
  const names = Object.fromEntries([...fields, ...docTypes].map((x) => [x.key, label(x)]));
  const send = (a: Action, reason: string) =>
    backend.rpc('transition_application', { p_id: app.id, p_action: a.action, p_reason: reason });
  return (
    <div className="no-print flex flex-wrap gap-2">
      {actions.map((a) => {
        const style = { primary: 'btn btn-primary', neutral: 'btn', danger: 'btn btn-danger' }[a.tone];
        // Ask before anything that needs a reason or could be serious.
        return a.requires_reason || a.tone === 'danger'
          ? <button key={a.action} type="button" className={style} onClick={() => setAsking(a)}>{label(a)}</button>
          : <ActionButton key={a.action} className={style} onClick={() => run(() => send(a, ''), tr('আবেদনের ধাপ বদলেছে।', 'The application has moved to the next stage.'), names)}>{label(a)}</ActionButton>;
      })}
      {asking && (
        <FormDialog
          title={label(asking)} saveLabel={label(asking)} danger={asking.tone === 'danger'} onClose={() => setAsking(null)}
          fields={[{ name: 'reason', label: tr('কারণ (আবেদনকারী এটি দেখতে পাবেন)', 'Reason (the applicant will see this)'), type: 'textarea', required: asking.requires_reason }]}
          onSave={(v) => send(asking, v.reason ?? '')}
        />
      )}
    </div>
  );
}

function Details({ data: { app, stage, fields, actsAsOwner } }: { data: Loaded }) {
  const { backend, tr, label, lang } = useApp();
  const [editing, setEditing] = useState(false);
  const shown = fields.filter((f) => f.active || Object.hasOwn(app.form_data, f.key));
  return (
    <Card
      title={tr('জমির তথ্য', 'Land details')}
      action={actsAsOwner && stage.owner_can_edit && (
        <button type="button" className="btn" onClick={() => setEditing(true)}><Pencil size={16} aria-hidden />{tr('পরিবর্তন করুন', 'Edit')}</button>
      )}
    >
      <dl className="divide-y divide-line text-sm">
        {shown.map((f) => (
          <div key={f.key} className="flex justify-between gap-4 py-2">
            <dt className="text-muted">{label(f)}</dt>
            <dd className="text-end font-medium"><FormValue field={f} value={app.form_data[f.key]} /></dd>
          </div>
        ))}
      </dl>
      {editing && (
        <FormDialog
          title={tr('জমির তথ্য', 'Land details')} fields={toFields(fields, lang, label)} initial={app.form_data} onClose={() => setEditing(false)}
          onSave={(v) => backend.rpc('save_application', { p_id: app.id, p_owner: app.owner_id, p_form: toFormData(fields, v, app.form_data) })}
        />
      )}
    </Card>
  );
}

/** The whole application as one PDF for the admin: the details, site visit, history and every paper. */
function PdfButton({ data: { app, stage, stages, fields, docTypes, files, people, visits, checklist, events, projects } }: { data: Loaded }) {
  const { backend, tr, label, lang, typed, pair, notify, explain } = useApp();
  const company = useCompany();
  const [making, setMaking] = useState(false);
  async function make() {
    setMaking(true);
    try {
      const yes = (v: unknown) => (v ? tr('হ্যাঁ', 'Yes') : tr('না', 'No'));
      const value = (f: FormField) => {
        const v = app.form_data[f.key];
        if (v === undefined || v === null || v === '') return '';
        if (f.type === 'checkbox') return yes(v);
        if (f.type === 'select') { const o = f.options.find((x) => x.value === v); return o ? (lang === 'bn' ? o.bn : o.en) : String(v); }
        if (f.type === 'number') return formatNumber(Number(v));
        return String(v);
      };
      const docs = files.filter((f) => f.kind === 'application_doc');
      const latest = latestFiles(docs);
      const status = (f: FileRow) => (f.review_status === 'accepted' ? tr('অনুমোদিত', 'Approved') : f.review_status === 'problem' ? tr('সমস্যা আছে', 'Problem') : tr('যাচাই হয়নি', 'Not reviewed'));
      const tone = (f: FileRow) => (f.review_status === 'accepted' ? 'good' as const : f.review_status === 'problem' ? 'bad' as const : 'warn' as const);
      const visit = visits.find((v) => v.completed_at);
      const project = projects.find((x) => x.id === app.project_id);
      const owner = people.find((x) => x.id === app.owner_id);
      const sitePhotos = files.filter((f) => f.kind === 'site_photo');
      const { papersPdf } = await import('../lib/papersPdf');
      const blob = await papersPdf(backend, {
        company: company.name,
        title: tr('জমির আবেদন', 'Land application'),
        reference: app.ref_no,
        status: label(stage),
        applicant: typed(owner?.full_name),
        date: formatDate(today()),
        details: fields.filter((f) => f.active && f.key !== 'declaration').map((f) => [label(f), value(f)] as [string, string]),
        sections: [
          {
            title: tr('সাইট পরিদর্শন', 'Site visit'),
            rows: visit ? [
              [tr('তারিখ', 'Date'), formatDateTime(visit.completed_at)],
              [tr('ফল', 'Result'), `${visit.suitable ? tr('উপযুক্ত', 'Suitable') : tr('উপযুক্ত নয়', 'Not suitable')} · ${tr('স্কোর', 'Score')} ${visit.score}/100`],
              ...checklist.filter((c) => Object.hasOwn(visit.checklist, c.key)).map((c): [string, string] => {
                const a = visit.checklist[c.key];
                return [label(c), typeof a === 'boolean' ? yes(a) : String(a ?? '')];
              }),
              ...(visit.latitude !== null ? [['GPS', `${visit.latitude}, ${visit.longitude}`] as [string, string]] : []),
              ...(visit.notes ? [[tr('নোট', 'Notes'), visit.notes] as [string, string]] : []),
            ] : [],
          },
          {
            title: tr('আবেদনের ইতিহাস', 'Application history'),
            rows: events.map((e): [string, string] => [
              HISTORY_STEPS[e.action] ? pair(HISTORY_STEPS[e.action]) : label(stages.find((x) => x.code === e.to_stage)),
              `${pair(systemText(typed(e.actor_name)))} · ${formatDateTime(e.at)}${e.reason ? ` · ${e.reason}` : ''}`,
            ]),
          },
          { title: tr('প্রকল্প', 'Project'), rows: project ? [[project.code, typed(project.name)]] : [] },
        ],
        papers: [
          ...docTypes.filter((d) => d.active || latest[d.key]).map((d) => ({
            label: label(d), required: d.required, fileId: latest[d.key]?.id ?? null, mime: latest[d.key]?.mime ?? '', status: latest[d.key] ? status(latest[d.key]) : '', tone: latest[d.key] ? tone(latest[d.key]) : undefined,
          })),
          ...sitePhotos.map((f, n) => ({ label: `${tr('সাইট পরিদর্শনের ছবি', 'Site visit photo')} ${n + 1}`, required: false, fileId: f.id, mime: f.mime, status: tr('দেওয়া আছে', 'Given') })),
        ],
        words: {
          details: tr('জমির তথ্য', 'Land details'), papers: tr('কাগজপত্র', 'Papers'), missing: tr('দেওয়া হয়নি', 'Not given'),
          couldNotAdd: tr('এই ফাইলটি PDF-এ যোগ করা যায়নি। আলাদা করে খুলে দেখুন।', 'This file could not be added. Open it on its own.'),
          applicant: tr('আবেদনকারী', 'Applicant'), status: tr('অবস্থা', 'Status'), date: tr('তৈরির তারিখ', 'Date'),
          paper: tr('কাগজ', 'Paper'), required: tr('আবশ্যক', 'Required'),
          checkedBy: tr('যাচাই করেছেন', 'Checked by'), approvedBy: tr('অনুমোদন করেছেন', 'Approved by'), signature: tr('নাম, সই ও তারিখ', 'Name, signature and date'),
        },
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = `${app.ref_no}.pdf`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) {
      notify(explain(e), 'bad');
    }
    setMaking(false);
  }
  return (
    <button type="button" className="btn btn-primary" disabled={making} onClick={make}>
      <FileDown size={16} aria-hidden />{making ? tr('PDF তৈরি হচ্ছে…', 'Making the PDF…') : tr('PDF ডাউনলোড', 'Download PDF')}
    </button>
  );
}

function Documents({ data: { app, stage, files, docTypes, actsAsOwner, worksOn } }: { data: Loaded }) {
  const { backend, run, tr, label } = useApp();
  const [problem, setProblem] = useState<FileRow | null>(null);
  const docs = files.filter((f) => f.kind === 'application_doc');
  const latest = latestFiles(docs);
  const canUpload = actsAsOwner && stage.owner_can_edit;
  const canReview = worksOn && stage.kind === 'review';
  // During the review, the owner can send a new file only for a document with a problem.
  const canResend = actsAsOwner && stage.kind === 'review';
  const problems = canResend ? shownTypesWithProblem(docTypes, latest) : [];
  const review = (file: FileRow, status: string, note = '') =>
    backend.rpc('review_document', { p_file: file.id, p_status: status, p_note: note });
  const required = docTypes.filter((d) => d.active && d.required);
  const missing = required.filter((d) => !latest[d.key]);
  const shownTypes = docTypes.filter((d) => d.active || latest[d.key]);

  return (
    <Card
      title={tr('কাগজপত্র', 'Documents')}
      subtitle={canUpload
        ? tr('ছবি (JPG, PNG) বা PDF, প্রতিটি 25 MB পর্যন্ত। একই কাগজের কয়েকটি পাতা একটি PDF-এ দিন।', 'Photos (JPG, PNG) or PDF, up to 25 MB each. Put several pages of one paper in one PDF.')
        : tr('প্রতিবার ফাইল খোলার রেকর্ড রাখা হয়', 'Every time a file is opened, it is logged')}
    >
      {problems.length > 0 && (
        <Notice tone="warn" className="mb-3">{tr(
          `${problems.length}টি কাগজে সমস্যা আছে। নিচে কারণ দেখে "নতুন ফাইল দিন" চাপুন।`,
          `${problems.length} document${problems.length === 1 ? ' has a problem' : 's have problems'}. Read the reason below and press "Send a new file".`,
        )}</Notice>
      )}
      {canUpload && (
        <Notice tone={missing.length ? 'warn' : 'good'} className="mb-3">
          {missing.length
            ? tr(`আবশ্যক ${required.length}টি কাগজের ${required.length - missing.length}টি দেওয়া হয়েছে। বাকি: ${missing.map((d) => label(d)).join(', ')}।`,
              `${required.length - missing.length} of ${required.length} required papers are given. Still needed: ${missing.map((d) => label(d)).join(', ')}.`)
            : tr('সব আবশ্যক কাগজ দেওয়া হয়েছে। এখন ওপরের "জমা দিন" চাপুন।', 'Every required paper is given. Now press "Submit" above.')}
        </Notice>
      )}
      <ul className="divide-y divide-line">
        {shownTypes.map((d) => {
          const file = latest[d.key];
          const older = docs.filter((f) => f.doc_type === d.key && f.id !== file?.id).sort((a, b) => b.version - a.version);
          return (
            <li key={d.key} className="py-3 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium">{label(d)}{d.required && <span className="text-bad" title={tr('আবশ্যক', 'Required')}> *</span>}</p>
                  {file && <FileButton id={file.id} name={`${file.name} (v${file.version})`} />}
                </div>
                {!file && <Badge tone={d.required ? 'warn' : 'neutral'}>{tr('নেই', 'Missing')}</Badge>}
                {file?.review_status === 'pending' && <Badge>{tr('যাচাই হয়নি', 'Not reviewed')}</Badge>}
                {file?.review_status === 'accepted' && <Badge tone="good">{tr('অনুমোদিত', 'Approved')}</Badge>}
                {file?.review_status === 'problem' && <Badge tone="bad">{tr('সমস্যা আছে', 'Problem')}</Badge>}
              </div>
              {file?.review_status === 'problem' && <Notice tone="warn" className="mt-2">{file.review_note}</Notice>}
              <div className="mt-2 flex flex-wrap gap-2">
                {(canUpload || (canResend && file?.review_status === 'problem')) && (
                  <UploadButton kind="application_doc" refId={app.id} docType={d.key} label={file ? tr('নতুন ফাইল দিন', 'Send a new file') : tr('ফাইল দিন', 'Upload')} />
                )}
                {canReview && file && file.review_status !== 'accepted' && (
                  <ActionButton onClick={() => run(() => review(file, 'accepted'))}><Check size={16} aria-hidden />{tr('অনুমোদন', 'Approve')}</ActionButton>
                )}
                {canReview && file && file.review_status !== 'problem' && (
                  <button type="button" className="btn" onClick={() => setProblem(file)}><TriangleAlert size={16} aria-hidden />{tr('সমস্যা আছে', 'Problem')}</button>
                )}
              </div>
              {older.length > 0 && (
                <details className="mt-1">
                  <summary className="min-h-8 text-muted">{tr(`আগের ভার্সন (${older.length})`, `Older versions (${older.length})`)}</summary>
                  <ul>{older.map((f) => <li key={f.id}><FileButton id={f.id} name={`v${f.version}: ${f.name}`} />{f.review_note && <span className="text-muted"> ({f.review_note})</span>}</li>)}</ul>
                </details>
              )}
            </li>
          );
        })}
      </ul>
      {problem && (
        <FormDialog
          title={tr('কাগজে কী সমস্যা?', 'What is wrong with this document?')} onClose={() => setProblem(null)}
          fields={[{ name: 'note', label: tr('সমস্যার বিবরণ (আবেদনকারী দেখবেন)', 'Describe the problem (the applicant will see this)'), type: 'textarea', required: true }]}
          onSave={(v) => review(problem, 'problem', v.note ?? '')}
        />
      )}
    </Card>
  );
}

function shownTypesWithProblem(docTypes: DocumentType[], latest: Record<string, FileRow>) {
  return docTypes.filter((d) => latest[d.key]?.review_status === 'problem');
}

/** Messages between the company and the landowner about this application. A message to the landowner is also an SMS. */
function Messages({ data: { app, stage, messages, docTypes, actsAsOwner, worksOn } }: { data: Loaded }) {
  const { backend, run, tr, label, lang } = useApp();
  const [text, setText] = useState('');
  if (stage.kind === 'draft' || (!actsAsOwner && !worksOn)) return null;
  const open = !['approved', 'rejected'].includes(stage.kind);
  const send = () => run(async () => {
    await backend.rpc('send_application_message', { p_app: app.id, p_body: text });
    setText('');
  }, tr('বার্তা পাঠানো হয়েছে।', 'The message was sent.'));
  return (
    <Card title={tr('কথাবার্তা', 'Messages')} subtitle={worksOn
      ? tr('আবেদনকারী এখানে দেখবেন, SMS-ও যাবে', 'The applicant sees these here and also gets an SMS')
      : tr('কোম্পানির সাথে কথা বলুন', 'Write to the company')}>
      {messages.length === 0 && <Empty>{tr('এখনো কোনো বার্তা নেই।', 'No messages yet.')}</Empty>}
      <ol className="space-y-2 text-sm">
        {messages.map((m) => {
          const mine = m.from_company === worksOn;
          const doc = docTypes.find((d) => d.key === m.doc_type);
          return (
            <li key={m.id} className={`max-w-[85%] rounded-xl px-3 py-2 ${mine ? 'ms-auto bg-accent/10' : 'bg-sunken'}`}>
              {doc && <p className="text-xs font-semibold text-muted">{label(doc)}</p>}
              <p className="whitespace-pre-line" lang={lang}>{m.body}</p>
              <p className="mt-1 text-xs text-muted">
                {m.from_company ? tr('কোম্পানি', 'Company') : tr('আবেদনকারী', 'Applicant')} · {formatDateTime(m.created_at)}
              </p>
            </li>
          );
        })}
      </ol>
      {open && (
        <form className="mt-3 flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) send(); }}>
          <label className="min-w-0 flex-1 text-sm">
            <span className="sr-only">{tr('বার্তা', 'Message')}</span>
            <textarea className="input min-h-11" rows={2} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)}
              placeholder={tr('বার্তা লিখুন', 'Write a message')} />
          </label>
          <button type="submit" className="btn btn-primary" disabled={!text.trim()}><Send size={16} aria-hidden />{tr('পাঠান', 'Send')}</button>
        </form>
      )}
    </Card>
  );
}

function SiteVisit({ data: { app, stage, visits, checklist, files } }: { data: Loaded }) {
  const { backend, tr, label } = useApp();
  const [scheduling, setScheduling] = useState(false);
  const photos = files.filter((f) => f.kind === 'site_photo');
  const done = visits.filter((v) => v.completed_at);
  const active = stage.kind === 'visit';
  if (!active && !done.length) return null;

  return (
    <Card
      title={tr('সাইট পরিদর্শন', 'Site visit')} subtitle={tr('এই অংশ শুধু কোম্পানি দেখতে পায়', 'Only the company can see this part')}
      action={active && (
        <button type="button" className="btn" onClick={() => setScheduling(true)}>
          <CalendarClock size={16} aria-hidden />{app.visit_at ? tr('সময় বদলান', 'Change time') : tr('সময় ঠিক করুন', 'Set a time')}
        </button>
      )}
    >
      <div className="space-y-4">
        {done.map((v) => (
          <div key={v.id} className="rounded-lg bg-sunken p-3 text-sm">
            <p className="flex flex-wrap items-center gap-2">
              <Badge tone={v.suitable ? 'good' : 'bad'}>{v.suitable ? tr('উপযুক্ত', 'Suitable') : tr('উপযুক্ত নয়', 'Not suitable')}</Badge>
              <span>{tr('স্কোর', 'Score')}: <b>{v.score}</b>/100</span>
              <span className="text-muted">{formatDateTime(v.completed_at)}</span>
            </p>
            <dl className="mt-2">
              {checklist.filter((c) => Object.hasOwn(v.checklist, c.key)).map((c) => {
                const answer = v.checklist[c.key];
                return (
                  <div key={c.key} className="flex justify-between gap-3 py-0.5">
                    <dt className="text-muted">{label(c)}</dt>
                    <dd>{typeof answer === 'boolean' ? (answer ? tr('হ্যাঁ', 'Yes') : tr('না', 'No')) : String(answer ?? '—')}</dd>
                  </div>
                );
              })}
            </dl>
            <p className="mt-1">GPS: <MapLink latitude={v.latitude} longitude={v.longitude} /></p>
            {v.notes && <p className="mt-1 whitespace-pre-line">{v.notes}</p>}
          </div>
        ))}
        <div>
          <p className="mb-1 text-sm font-medium">{tr('সাইটের ছবি', 'Site photos')} ({photos.length})</p>
          <ul className="mb-2 flex flex-wrap gap-x-4">{photos.map((f) => <li key={f.id}><FileButton id={f.id} name={f.name} /></li>)}</ul>
          {active && <UploadButton kind="site_photo" refId={app.id} label={tr('ছবি যোগ করুন', 'Add photo')} imagesOnly />}
        </div>
        {active && <VisitForm appId={app.id} checklist={checklist.filter((c) => c.active)} />}
      </div>
      {scheduling && (
        <FormDialog
          title={tr('পরিদর্শনের সময়', 'Visit time')} onClose={() => setScheduling(false)}
          fields={[{ name: 'at', label: tr('তারিখ ও সময় (ঢাকা)', 'Date and time (Dhaka)'), type: 'datetime-local', required: true, full: true }]}
          onSave={(v) => backend.rpc('schedule_visit', { p_id: app.id, p_at: v.at ? `${v.at}:00+06:00` : null })}
        />
      )}
    </Card>
  );
}

function VisitForm({ appId, checklist }: { appId: string; checklist: ChecklistItem[] }) {
  const { backend, notify, tr, label } = useApp();
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState<Values>({});
  const yesNo = [{ value: 'yes', label: tr('হ্যাঁ', 'Yes') }, { value: 'no', label: tr('না', 'No') }];

  function locate() {
    const show = () => setOpen(true);
    if (!navigator.geolocation) { show(); return; }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setStart({ lat: coords.latitude.toFixed(6), lng: coords.longitude.toFixed(6) });
        show();
      },
      () => {
        notify(tr('GPS পাওয়া যায়নি। অবস্থান নিজে লিখুন।', 'GPS is not available. Enter the position by hand.'), 'bad');
        show();
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className="btn btn-primary" onClick={locate}>
        <LocateFixed size={16} aria-hidden />{tr('GPS নিয়ে পরিদর্শনের ফল লিখুন', 'Get GPS and enter the result')}
      </button>
      <button type="button" className="btn" onClick={() => { setStart({}); setOpen(true); }}>{tr('GPS নিজে লিখব', 'Enter GPS by hand')}</button>
      {open && (
        <FormDialog
          title={tr('পরিদর্শনের ফল', 'Visit result')} initial={start} onClose={() => setOpen(false)}
          fields={[
            ...checklist.map((c) => ({
              name: `c_${c.key}`, label: label(c), required: c.required, full: true,
              type: c.type === 'yes_no' ? 'select' as const : c.type, options: c.type === 'yes_no' ? yesNo : undefined,
            })),
            { name: 'lat', label: tr('অক্ষাংশ', 'Latitude'), type: 'number', required: true },
            { name: 'lng', label: tr('দ্রাঘিমাংশ', 'Longitude'), type: 'number', required: true },
            { name: 'score', label: tr('উপযোগিতার স্কোর (0–100)', 'Suitability score (0–100)'), type: 'number', required: true },
            { name: 'suitable', label: tr('সাইটটি কি উপযুক্ত?', 'Is the site suitable?'), type: 'select', options: yesNo, required: true },
            { name: 'notes', label: tr('নোট', 'Notes'), type: 'textarea' },
          ]}
          saveLabel={tr('ফল সেভ করুন', 'Save result')}
          onSave={async (v) => {
            const answers: Record<string, unknown> = {};
            for (const c of checklist) {
              const raw = v[`c_${c.key}`];
              if (raw === undefined || raw === '') continue;
              answers[c.key] = c.type === 'yes_no' ? raw === 'yes' : c.type === 'number' ? parseNumber(raw) ?? raw : raw;
            }
            const score = parseNumber(v.score);
            await backend.rpc('complete_visit', {
              p_id: appId, p_checklist: answers, p_latitude: parseNumber(v.lat), p_longitude: parseNumber(v.lng),
              // The database expects a whole number, so anything else is sent as empty and refused.
              p_score: score !== null && Number.isInteger(score) ? score : null,
              p_suitable: v.suitable ? v.suitable === 'yes' : null, p_notes: v.notes ?? '',
            });
          }}
        >
          <Notice tone="warn">{tr('সেভ করার পরে এই ফল বদলানো যাবে না। আগে কমপক্ষে একটি ছবি দিন।', 'The result cannot be changed after saving. Add at least one photo first.')}</Notice>
        </FormDialog>
      )}
    </div>
  );
}

function Assignment({ data: { app, stage, people } }: { data: Loaded }) {
  const { backend, me, run, tr, typed } = useApp();
  const user = me!;
  if (['draft', 'approved', 'rejected'].includes(stage.kind)) return null;
  const owner = people.find((p) => p.id === app.owner_id);
  const name = app.assigned_to === user.id ? tr('আপনি', 'You') : typed(people.find((p) => p.id === app.assigned_to)?.full_name);
  const assign = (staff: string | null) => run(() => backend.rpc('assign_application', { p_id: app.id, p_staff: staff }), tr('কাজটি দেওয়া হয়েছে।', 'Assigned.'));
  return (
    <Card title={tr('দায়িত্বে', 'Assigned to')} subtitle={app.assigned_to ? name : tr('কেউ নেননি', 'Nobody yet')}>
      {user.role === 'super_admin' ? (
        <select className="input" value={app.assigned_to ?? ''} aria-label={tr('স্টাফ বেছে নিন', 'Choose staff')} onChange={(e) => { if (e.target.value) assign(e.target.value); }}>
          <option value="" disabled>{tr('স্টাফ বেছে নিন', 'Choose staff')}</option>
          {people.filter((p) => p.role === 'staff' && p.active && p.id !== app.created_by && p.id !== owner?.created_by)
            .map((p) => <option key={p.id} value={p.id}>{typed(p.full_name)}</option>)}
        </select>
      ) : !app.assigned_to && <ActionButton onClick={() => assign(null)}>{tr('কাজটি আমি নিচ্ছি', 'Take this work')}</ActionButton>}
    </Card>
  );
}

function ProjectLink({ data: { app, projects } }: { data: Loaded }) {
  const { backend, tr } = useApp();
  const [open, setOpen] = useState(false);
  const linked = projects.find((p) => p.id === app.project_id);
  return (
    <Card title={tr('প্রকল্প', 'Project')}>
      {linked
        ? <Link to="/projects" className="text-sm text-accent hover:underline">{linked.code} · {linked.name}</Link>
        : <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>{tr('প্রকল্পে যুক্ত করুন', 'Link to a project')}</button>}
      {open && (
        <FormDialog
          title={tr('প্রকল্পে যুক্ত করুন', 'Link to a project')} onClose={() => setOpen(false)} initial={{ project: 'new', name: '' }}
          fields={[
            {
              name: 'project', label: tr('প্রকল্প', 'Project'), type: 'select', full: true,
              options: [{ value: 'new', label: tr('নতুন প্রকল্প তৈরি করুন', 'Create a new project') }, ...projects.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }))],
            },
            { name: 'name', label: tr('নতুন প্রকল্পের নাম (নতুন হলে)', 'New project name (if creating one)'), full: true },
          ]}
          onSave={(v) => backend.rpc('link_application_project', {
            p_id: app.id, p_project: v.project === 'new' ? null : v.project, p_name: v.name,
          })}
        >
          <p className="text-sm text-muted">{tr('যুক্ত করার পরে এটি বদলানো যাবে না।', 'This cannot be changed after linking.')}</p>
        </FormDialog>
      )}
    </Card>
  );
}

function HistoryCard({ data: { events, stages, docTypes } }: { data: Loaded }) {
  const { tr, pair, label, typed } = useApp();
  return (
    <Card title={tr('আবেদনের ইতিহাস', 'Application history')}>
      {events.length === 0 && <Empty>—</Empty>}
      <ol className="space-y-4 text-sm">
        {[...events].reverse().map((e) => {
          const to = stages.find((s) => s.code === e.to_stage);
          return (
            <li key={e.id} className="border-l-2 border-line pl-3">
              <p className="font-medium">
                {HISTORY_STEPS[e.action] ? pair(HISTORY_STEPS[e.action]) : label(to)}
                {e.snapshot?.doc_type && docTypes.find((d) => d.key === e.snapshot!.doc_type) && `: ${label(docTypes.find((d) => d.key === e.snapshot!.doc_type))}`}
              </p>
              {e.reason && <p className="whitespace-pre-line">{e.reason}</p>}
              <p className="text-xs text-muted">
                {pair(systemText(typed(e.actor_name)))}{e.on_behalf && ` (${tr('মালিকের পক্ষে', 'on behalf of the owner')})`} · {formatDateTime(e.at)}
              </p>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
