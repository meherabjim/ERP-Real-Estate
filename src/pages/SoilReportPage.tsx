import { SoilDetailsCard, detailFindings, type Details, type HoleRow } from '../components/SoilDetails';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Archive, ArrowLeft, Download, MessageSquarePlus, Pencil, Printer } from 'lucide-react';
import { ReadingSteps, SoilSummary } from '../components/SoilSummary';
import { useApp, useData } from '../context/App';
import type { FileRow, Project } from '../lib/models';
import { formatDate, formatNumber, saveBlob } from '../lib/format';
import { toSoilFile } from '../soil/transfer';
import { checkReport, PILE_NAMES, UNIT_NAMES, type LoadTest, type Question, type SoilDoc, type SoilReport } from '../soil/model';
import { ActionButton, AddButton, Badge, Card, Empty, FileButton, IconButton, Notice, PageHeader, Ready, UploadButton } from '../components/ui';
import { EngineerNotice, SignatureBadge } from './SoilReports';
import { Capacities, sameSize } from './soil/Capacities';
import { Dialogs } from './soil/Dialogs';
import { HoleCard } from './soil/HoleCard';
import type { Data, Dialog, SizeResult } from './soil/shared';

export default function SoilReportPage() {
  const { id = '' } = useParams();
  const { tr } = useApp();
  const result = useData(`soil-${id}`, async (b): Promise<Data | null> => {
    const [report] = await b.select<SoilReport>('soil_reports', { eq: { id, archived: false } });
    if (!report) return null;
    const [{ doc, sizes }, questions, tests, files, projects, holes] = await Promise.all([
      b.rpc<{ doc: SoilDoc; sizes: SizeResult[] }>('soil_report_data', { p_report: id }),
      b.select<Question>('soil_questions', { eq: { report_id: id }, order: 'created_at' }),
      b.select<LoadTest>('load_tests', { eq: { report_id: id }, order: 'test_date' }),
      b.select<FileRow>('files', { eq: { kind: 'soil_report', ref_id: id }, order: 'created_at' }),
      b.select<Project>('projects', { order: 'code' }),
      b.select<HoleRow>('boreholes', { eq: { report_id: id }, order: 'code' }),
    ]);
    return { report, doc, questions, tests, files, projects, sizes, holes };
  });
  return (
    <Ready result={result}>
      {(data) => (data ? <Report data={data} />
        : <Notice tone="warn">{tr('রিপোর্টটি নেই, বা আপনার দেখার অনুমতি নেই।', 'This report does not exist, or you do not have access to it.')}</Notice>)}
    </Ready>
  );
}

function Report({ data }: { data: Data }) {
  const { me, run, backend, tr, pair, typed, lang } = useApp();
  const { report, doc, questions, tests, files, projects, sizes, holes } = data;
  const { refresh } = useApp();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const admin = me!.role === 'super_admin';
  const staff = admin || me!.role === 'staff';
  /** Someone's own report for their own site. */
  const own = !report.project_id && report.created_by === me!.id;
  const canEdit = (staff || own) && !backend.viewing && report.signature_status === 'unsigned';
  const labs = [...new Set(doc.boreholes.flatMap((h) => h.labs.map((l) => l.test_type)))];
  const findings = [...checkReport(doc), ...detailFindings(report as unknown as Details, holes, labs)];
  const open = questions.filter((q) => !q.answer).length;
  const both = (bn: string, en: string) => (lang === 'en' ? en || bn : bn);
  const asked = (text: string) => questions.some((q) => q.question === text);
  // null: the report does not say.
  const facts: [string, string | null][] = [
    report.project_id
      ? [tr('প্রকল্প', 'Project'), typed(projects.find((p) => p.id === report.project_id)?.name) || '—']
      : [tr('জমির ঠিকানা', 'Site address'), report.site_name],
    [tr('মাটি পরীক্ষার প্রতিষ্ঠান', 'Soil consultant'), report.consultant || null],
    [tr('প্রকৌশলী', 'Engineer'), report.engineer_name || null],
    [tr('লাইসেন্স নম্বর', 'Licence number'), report.license_no || null],
    [tr('রিপোর্টের তারিখ', 'Report date'), report.report_date ? formatDate(report.report_date) : null],
    [tr('কত তলার জন্য', 'Storeys'), report.storeys ? String(report.storeys) : null],
    [tr('টেবিলে ধরা নিরাপত্তা গুণক', 'Safety factor in the tables'), report.fs_used === null ? null : String(report.fs_used)],
    [tr('রিপোর্টে লেখা (কাদা / বালি)', 'Stated factor (clay / sand)'), `${report.fs_clay ?? '—'} / ${report.fs_sand ?? '—'}`],
  ];

  return (
    <>
    <SoilSummary report={report} doc={doc} title={both(report.title, report.title_en)} sizes={sizes} tests={tests} questions={questions} findings={findings} />
    <div className="no-print space-y-5">
      {/* A report without a project belongs to one estimate. */}
      <Link to={report.project_id ? '/soil' : '/estimates'} className="no-print inline-flex min-h-9 items-center gap-1.5 text-sm text-accent hover:underline">
        <ArrowLeft size={16} aria-hidden />{report.project_id ? tr('সব মাটির রিপোর্ট', 'All soil reports') : tr('সব এস্টিমেট', 'All estimates')}
      </Link>
      <PageHeader title={both(report.title, report.title_en)} subtitle={report.ref_no}>
        <button type="button" className="btn btn-primary" onClick={() => window.print()}>
          <Printer size={16} aria-hidden />{tr('সারসংক্ষেপ PDF / প্রিন্ট', 'Summary PDF / print')}
        </button>
        {(staff || own) && (
          <button type="button" className="btn" title={tr('এই অ্যাপে আবার আপলোড করার জন্য রিপোর্টের সব তথ্য একটি ফাইলে। পড়ার জন্য নয়।', 'All the report’s data in one file, to upload into this app again. Not for reading.')}
            onClick={() => saveBlob(new Blob([JSON.stringify(toSoilFile(doc, report.title_en, questions), null, 1)], { type: 'application/json' }), `${report.ref_no}.json`)}>
            <Download size={16} aria-hidden />{tr('তথ্যের ফাইল (আবার আপলোডের জন্য)', 'Data file (to upload again)')}
          </button>
        )}
        {canEdit && <button type="button" className="btn" onClick={() => setDialog({ kind: 'details' })}><Pencil size={16} aria-hidden />{tr('তথ্য বদলান', 'Edit details')}</button>}
        {admin && canEdit && <button type="button" className="btn btn-primary" onClick={() => setDialog({ kind: 'accept' })}>{tr('সই করা রিপোর্ট গ্রহণ করুন', 'Accept signed report')}</button>}
        {(admin || (own && canEdit)) && <IconButton icon={Archive} label={tr('তালিকা থেকে সরান', 'Remove from list')} onClick={() => setDialog({ kind: 'archive' })} />}
      </PageHeader>
      <EngineerNotice />
      <p className="text-sm text-muted">{tr('রিপোর্টটি শুধু বোরিং করা জায়গাগুলোর মাটি দেখায়, মাঝের মাটি আলাদা হতে পারে।', 'The report covers only the places that were bored. The soil between them can be different.')}</p>

      <Card title={tr('রিপোর্টের তথ্য', 'Report details')} action={<SignatureBadge report={report} />}>
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          {facts.map(([name, value]) => (
            <div key={name}>
              <dt className="text-muted">{name}</dt>
              <dd className={value === null ? 'text-muted' : 'font-medium'}>{value ?? tr('রিপোর্টে লেখা নেই', 'Not in the report')}</dd>
            </div>
          ))}
        </dl>
        {report.signature_status === 'signed' && (
          <p className="mt-3 text-sm">{tr('গ্রহণের তারিখ', 'Accepted on')}: {formatDate(report.checked_at)} · {report.check_note}</p>
        )}
        {(staff || own) && (
          <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-3 text-sm">
            {files.map((f) => <FileButton key={f.id} id={f.id} name={f.name} />)}
            {!files.length && <span className="text-muted">{tr('রিপোর্টের ফাইল এখনো দেওয়া হয়নি', 'The report file has not been uploaded')}</span>}
            {canEdit && <UploadButton kind="soil_report" refId={report.id} label={tr('রিপোর্টের ফাইল দিন', 'Upload report file')} />}
          </div>
        )}
      </Card>

      <SoilDetailsCard report={report as unknown as Details} holes={holes} labs={labs} canEdit={canEdit} onSaved={refresh} />

      <Card
        title={tr('স্বয়ংক্রিয় যাচাই', 'Automatic checks')}
        subtitle={findings.length
          ? tr(`${findings.length}টি বিষয় পাওয়া গেছে, এর মধ্যে ${findings.filter((f) => f.level === 'serious').length}টি গুরুতর`, `${findings.length} found, ${findings.filter((f) => f.level === 'serious').length} of them serious`)
          : tr('সেভ করা তথ্যে কোনো গরমিল পাওয়া যায়নি। এতে রিপোর্ট নিরাপদ প্রমাণ হয় না।', 'No mismatch was found in the saved data. This does not prove the report is safe.')}
      >
        <ul className="divide-y divide-line text-sm">
          {findings.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-2 py-2">
              <Badge tone={f.level === 'serious' ? 'bad' : 'warn'}>{f.level === 'serious' ? tr('গুরুতর', 'Serious') : tr('যাচাই করুন', 'Check')}</Badge>
              <span className="min-w-0 flex-1 basis-60">{pair(f.text)}</span>
              {canEdit && !f.text.some(asked) && (
                <ActionButton className="btn no-print" onClick={() => run(() => backend.rpc('add_soil_question', { p_report: report.id, p_question: f.text[0], p_question_en: f.text[1] }), tr('প্রশ্নের তালিকায় যোগ হয়েছে।', 'Added to the questions.'))}>
                  <MessageSquarePlus size={16} aria-hidden />{tr('প্রশ্ন হিসেবে রাখুন', 'Add as question')}
                </ActionButton>
              )}
            </li>
          ))}
        </ul>
      </Card>

      <Card
        title={tr('প্রকৌশলীর কাছে প্রশ্ন', 'Questions for the engineer')} subtitle={tr(`${open}টির উত্তর বাকি`, `${open} not answered`)}
        action={canEdit && <AddButton onClick={() => setDialog({ kind: 'question' })}>{tr('প্রশ্ন যোগ করুন', 'Add question')}</AddButton>}
      >
        {!questions.length && <Empty>{tr('এখনো কোনো প্রশ্ন নেই।', 'There are no questions yet.')}</Empty>}
        <ol className="divide-y divide-line text-sm">
          {questions.map((q, n) => (
            <li key={q.id} className="flex flex-wrap items-start gap-2 py-2">
              <div className="min-w-0 flex-1 basis-60">
                <p>{n + 1}. {both(q.question, q.question_en)}</p>
                {q.answer && <p className="mt-1 text-muted">{tr('উত্তর', 'Answer')} ({formatDate(q.answered_at)}): {both(q.answer, q.answer_en)}</p>}
              </div>
              {!q.answer && <Badge tone="warn">{tr('উত্তর বাকি', 'Not answered')}</Badge>}
              {!q.answer && admin && canEdit && <button type="button" className="btn no-print" onClick={() => setDialog({ kind: 'answer', question: q })}>{tr('উত্তর লিখুন', 'Record answer')}</button>}
            </li>
          ))}
        </ol>
      </Card>

      <Capacities
        sizes={sizes} canEdit={canEdit} onAdd={() => setDialog({ kind: 'conclusion' })} conclusions={doc.conclusions}
        onRemove={(c, name) => setDialog({ kind: 'remove', name, change: (d) => ({ ...d, conclusions: d.conclusions.filter((x) => !sameSize(x, c)) }) })}
      />

      <Card
        title={tr('পাইল লোড টেস্ট', 'Pile load tests')} subtitle={tr('উপযুক্ত ও পাস করা টেস্ট না থাকলে ক্ষমতার 50% ধরা হয়। একই মাপের পাইলে কোনো টেস্ট ফেল করলেও 50% ধরা হয়।', '50% of the capacity is used unless there is a suitable passed test. A failed test on the same pile size also keeps it at 50%.')}
        action={admin && <AddButton onClick={() => setDialog({ kind: 'loadTest' })}>{tr('টেস্ট যোগ করুন', 'Add test')}</AddButton>}
      >
        {!tests.length && <Empty>{tr('কোনো লোড টেস্ট নেই।', 'There are no load tests.')}</Empty>}
        <ul className="divide-y divide-line text-sm">
          {tests.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-2 py-2">
              <span className="min-w-0 flex-1 basis-60">
                {formatDate(t.test_date)} · {pair(PILE_NAMES[t.pile_type])}, {t.diameter_m} × {t.length_m} {tr('মিটার', 'm')} · {formatNumber(t.test_load_kn)} {pair(UNIT_NAMES.kN)} · {t.engineer_name} ({t.license_no})
              </span>
              <Badge tone={t.passed ? 'good' : 'bad'}>{t.passed ? tr('পাস', 'Passed') : tr('ফেল', 'Failed')}</Badge>
            </li>
          ))}
        </ul>
      </Card>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">{tr('বোরহোল', 'Boreholes')} ({doc.boreholes.length})</h2>
          {canEdit && <AddButton onClick={() => setDialog({ kind: 'borehole', hole: null })}>{tr('বোরহোল যোগ করুন', 'Add borehole')}</AddButton>}
        </div>
        {doc.boreholes.map((h) => <HoleCard key={h.code} hole={h} canEdit={canEdit} open={setDialog} />)}
      </section>

      <Card title={tr('মাটির রিপোর্ট কীভাবে পড়বেন', 'How to read a soil report')} subtitle={tr('যেকোনো মাটির রিপোর্টে এই ৮টি জিনিস দেখুন। সারসংক্ষেপ PDF-এও এটি থাকে।', 'Look for these 8 things in any soil report. The summary PDF has them too.')}>
        <ReadingSteps />
      </Card>

      {dialog && <Dialogs dialog={dialog} data={data} onClose={() => setDialog(null)} />}
    </div>
    </>
  );
}
