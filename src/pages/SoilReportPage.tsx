import { SoilDetailsCard, detailFindings, type Details, type HoleRow } from '../components/SoilDetails';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Archive, ArrowLeft, ChevronDown, Download, MessageSquarePlus, Pencil, Trash2 } from 'lucide-react';
import { BackendError } from '../backend/types';
import { useApp, useData } from '../context/App';
import type { Capacity } from '../estimator/strict';
import type { FileRow, Project } from '../lib/models';
import { formatDate, formatNumber, saveBlob } from '../lib/format';
import { toSoilFile } from '../soil/transfer';
import {
  checkReport, KN, LAB_FIELDS, LAB_TYPES, PILE_NAMES, PSI_TO_KPA, SOIL_NAMES, SOURCE_NAMES, UNIT_NAMES,
  type Borehole, type ForceUnit, type Lab, type LabType, type LoadTest, type PileRow, type PileValue, type Question, type SoilDoc, type SoilReport,
} from '../soil/model';
import { layerLines, mergePiles, parseLayers, parsePiles, parseSpt, sptLines, toMetres, type LengthUnit } from '../soil/parse';
import {
  ActionButton, AddButton, Badge, Card, Empty, FileButton, FormDialog, IconButton, Notice, PageHeader, Ready, TableScroll, UploadButton,
  type Field, type Values,
} from '../components/ui';
import { detailValues, EngineerNotice, readDetails, readNumber, SignatureBadge, useReportFields } from './SoilReports';

const PCF_TO_KN = 0.157087;
const round = (n: number, digits = 2) => Number(n.toFixed(digits));

interface PileSize { pile_type: 'bored' | 'precast'; diameter_m: number; depth_m: number }
type SizeResult = PileSize & { capacity: Capacity };
interface Data {
  report: SoilReport; doc: SoilDoc; questions: Question[]; tests: LoadTest[]; files: FileRow[]; projects: Project[]; sizes: SizeResult[]; holes: HoleRow[];
}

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

type Dialog =
  | { kind: 'details' | 'question' | 'accept' | 'archive' | 'conclusion' | 'loadTest' }
  | { kind: 'answer'; question: Question }
  | { kind: 'borehole'; hole: Borehole | null }
  | { kind: 'lab' | 'piles'; hole: Borehole }
  | { kind: 'remove'; name: string; change: (doc: SoilDoc) => SoilDoc };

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
    <div className="space-y-5">
      {/* A report without a project belongs to one estimate. */}
      <Link to={report.project_id ? '/soil' : '/estimates'} className="no-print inline-flex min-h-9 items-center gap-1.5 text-sm text-accent hover:underline">
        <ArrowLeft size={16} aria-hidden />{report.project_id ? tr('সব মাটির রিপোর্ট', 'All soil reports') : tr('সব এস্টিমেট', 'All estimates')}
      </Link>
      <PageHeader title={both(report.title, report.title_en)} subtitle={report.ref_no}>
        {(staff || own) && (
          <button type="button" className="btn" onClick={() => saveBlob(new Blob([JSON.stringify(toSoilFile(doc, report.title_en, questions), null, 1)], { type: 'application/json' }), `${report.ref_no}.json`)}>
            <Download size={16} aria-hidden />{tr('ফাইলে রাখুন', 'Save to a file')}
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

      {dialog && <Dialogs dialog={dialog} data={data} onClose={() => setDialog(null)} />}
    </div>
  );
}

const sameSize = (a: PileSize, b: PileSize) => a.pile_type === b.pile_type && a.diameter_m === b.diameter_m && a.depth_m === b.depth_m;

function Capacities({ sizes, conclusions, canEdit, onAdd, onRemove }: {
  sizes: SizeResult[]; conclusions: PileValue[]; canEdit: boolean; onAdd: () => void; onRemove: (c: PileValue, name: string) => void;
}) {
  const { tr, pair } = useApp();
  const depths = [...new Set(sizes.map((s) => s.depth_m))].sort((a, b) => a - b);
  const [chosen, setChosen] = useState<string | null>(null);
  // Starts at the depth of the report's own conclusion.
  const depth = chosen ?? String(conclusions[0]?.depth_m ?? depths[0] ?? '');
  const shown = depth === 'all' ? sizes : sizes.filter((s) => String(s.depth_m) === depth);
  const kn = (x: number | null | undefined) => (x === null || x === undefined ? '—' : formatNumber(x));
  return (
    <Card
      title={tr('পাইলের ক্ষমতা (কিলোনিউটন)', 'Pile capacity (kN)')} subtitle={tr('প্রতিটি পাইলের জন্য, রিপোর্টের টেবিল থেকে', 'For one pile, from the tables in the report')}
      action={canEdit && <AddButton onClick={onAdd}>{tr('রিপোর্টের সিদ্ধান্ত যোগ করুন', 'Add a conclusion value')}</AddButton>}
    >
      {!sizes.length && <Empty>{tr('পাইলের ক্ষমতার কোনো তথ্য নেই।', 'There is no pile capacity data.')}</Empty>}
      {sizes.length > 0 && (
        <label className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          {tr('পাইলের গভীরতা', 'Pile depth')}
          <select className="input w-auto!" value={depth} onChange={(e) => setChosen(e.target.value)}>
            {depths.map((d) => <option key={d} value={d}>{tr(`${d} মিটার (প্রায় ${Math.round(d / 0.3048)} ফুট)`, `${d} m (about ${Math.round(d / 0.3048)} ft)`)}</option>)}
            <option value="all">{tr('সব গভীরতা', 'All depths')}</option>
          </select>
        </label>
      )}
      {sizes.length > 0 && (
        <TableScroll>
          <table className="table">
            <thead>
              <tr>
                <th>{tr('পাইল (মিটার)', 'Pile (m)')}</th><th>{tr('সবচেয়ে দুর্বল', 'Weakest')}</th>
                <th className="num">{tr('সবচেয়ে কম মান', 'Lowest value')}</th><th className="num">{tr('রিপোর্টের সিদ্ধান্ত', 'Conclusion')}</th>
                <th className="num">{tr('লেখা গুণকে', 'At stated factor')}</th><th className="num">{tr('অনুমোদিত ক্ষমতা', 'Allowed')}</th>
                <th className="num">{tr('কড়া যাচাইয়ের মান', 'Strict check')}</th>
                {canEdit && <th className="no-print"><span className="sr-only">{tr('সিদ্ধান্ত মুছুন', 'Remove conclusion')}</span></th>}
              </tr>
            </thead>
            <tbody>
              {shown.map((s) => {
                const c = s.capacity;
                const name = `${pair(PILE_NAMES[s.pile_type])} ${s.diameter_m} × ${s.depth_m}`;
                const own = conclusions.find((x) => sameSize(x, s));
                return (
                  <tr key={name}>
                    <td>{name}</td>
                    {c.complete ? (
                      <>
                        <td>{c.lowest_borehole}</td>
                        <td className="num">{kn(c.design_kn)}</td>
                        <td className={`num ${c.conclusion_above ? 'font-semibold text-bad' : ''}`}>{kn(c.conclusion_kn)}</td>
                        <td className="num">{kn(c.fs_adjusted_kn)} ({c.fs_stated})</td>
                        <td className="num">{kn(c.allowable_kn)}</td>
                        <td className="num font-semibold">{kn(c.strict_kn)}</td>
                      </>
                    ) : (
                      <td colSpan={6} className="whitespace-normal! text-bad">
                        {c.boreholes ? tr(`এই বোরহোলের মান নেই: ${c.missing.join(', ')}`, `No value for: ${c.missing.join(', ')}`) : tr('কোনো বোরহোল নেই', 'No boreholes')}
                      </td>
                    )}
                    {canEdit && <td className="no-print">{own && <IconButton icon={Trash2} label={tr(`${name}: সিদ্ধান্ত মুছুন`, `${name}: remove conclusion`)} onClick={() => onRemove(own, name)} />}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableScroll>
      )}
      <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-muted">
        <li>{tr('অনুমোদিত ক্ষমতা: সবচেয়ে কম বোরহোলের মান। উপযুক্ত লোড টেস্ট না থাকলে এর 50%।', 'Allowed: the lowest borehole value, or 50% of it without a suitable load test.')}</li>
        <li>{tr('কড়া যাচাইয়ের মান: সবচেয়ে কম বোরহোল, রিপোর্টের সিদ্ধান্ত এবং রিপোর্টে লেখা নিরাপত্তা গুণকের মধ্যে যেটি সবচেয়ে কম। লোড টেস্ট না থাকলে এরও 50%। এস্টিমেটের সতর্কতায় এটি লাগে, নকশায় নয়।', 'Strict check: the lowest of the lowest borehole, the conclusion and the value at the stated safety factor, also cut to 50% without a load test. Estimates use it for warnings. It is not for design.')}</li>
        <li>{tr('টেস্টের লোড সবচেয়ে কম মানের অন্তত দ্বিগুণ হতে হবে। এটি একটি অনুমান, প্রকৌশলীকে দিয়ে নিশ্চিত করুন।', 'The test load must be at least twice the lowest value. This is an assumption, so confirm it with the engineer.')}</li>
      </ul>
    </Card>
  );
}

function HoleCard({ hole: h, canEdit, open }: { hole: Borehole; canEdit: boolean; open: (d: Dialog) => void }) {
  const { tr, pair, lang } = useApp();
  const metre = tr('মিটার', 'm');
  const without = (change: (x: Borehole) => Borehole) => (d: SoilDoc): SoilDoc => ({ ...d, boreholes: d.boreholes.map((x) => (x.code === h.code ? change(x) : x)) });
  return (
    <details className="group card p-0!">
      <summary className="flex min-h-12 list-none flex-wrap items-center gap-x-3 px-4 py-2 [&::-webkit-details-marker]:hidden">
        <b className="font-semibold">{h.code}</b>
        <span className="text-sm text-muted">
          {tr('গভীরতা', 'Depth')} {h.total_depth_m} {metre} · {tr('পানির স্তর', 'Water level')} {h.groundwater_m ?? '—'} {h.groundwater_m !== null && metre}
        </span>
        <ChevronDown size={18} className="ml-auto shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-5 border-t border-line p-4 text-sm">
        {canEdit && (
          <div className="no-print flex flex-wrap gap-2">
            <button type="button" className="btn" onClick={() => open({ kind: 'borehole', hole: h })}><Pencil size={16} aria-hidden />{tr('লগ ও SPT বদলান', 'Edit log and SPT')}</button>
            <button type="button" className="btn" onClick={() => open({ kind: 'lab', hole: h })}>{tr('ল্যাব পরীক্ষা যোগ করুন', 'Add lab test')}</button>
            <button type="button" className="btn" onClick={() => open({ kind: 'piles', hole: h })}>{tr('পাইলের ক্ষমতা যোগ করুন', 'Add pile capacity')}</button>
            <IconButton icon={Trash2} label={tr(`${h.code}: বোরহোল মুছুন`, `${h.code}: remove borehole`)} onClick={() => open({ kind: 'remove', name: h.code, change: (d) => ({ ...d, boreholes: d.boreholes.filter((x) => x.code !== h.code) }) })} />
          </div>
        )}
        {h.layers.length > 0 && (
          <div>
            <h3 className="mb-1 font-semibold">{tr('মাটির স্তর', 'Soil layers')}</h3>
            <ol className="list-decimal pl-5">{h.layers.map((l, n) => <li key={n}>{lang === 'en' ? l.soil_en || l.soil : l.soil}: {l.thickness_m} {metre}</li>)}</ol>
          </div>
        )}
        <div>
          <h3 className="mb-1 font-semibold">{tr('SPT মান', 'SPT values')}</h3>
          <TableScroll>
            <table className="table">
              <thead><tr><th className="num">{tr('গভীরতা (মিটার)', 'Depth (m)')}</th><th>{tr('মাটি', 'Soil')}</th><th className="num">{tr('মাঠের মান', 'Field')}</th><th className="num">{tr('শক্তি সংশোধিত', 'Energy corrected')}</th><th className="num">{tr('পুরো সংশোধিত', 'Fully corrected')}</th></tr></thead>
              <tbody>{h.spt.map((s) => <tr key={s.depth_m}><td className="num">{s.depth_m}</td><td>{pair(SOIL_NAMES[s.soil])}</td><td className="num">{s.n_field}</td><td className="num">{s.n60 ?? '—'}</td><td className="num">{s.n_corrected ?? '—'}</td></tr>)}</tbody>
            </table>
          </TableScroll>
        </div>
        <div>
          <h3 className="mb-1 font-semibold">{tr('ল্যাব পরীক্ষা', 'Lab tests')}</h3>
          {!h.labs.length && <Empty>{tr('কোনো ল্যাব পরীক্ষা নেই।', 'There are no lab tests.')}</Empty>}
          <ul className="divide-y divide-line">
            {h.labs.map((l) => {
              const name = `${pair(LAB_TYPES[l.test_type].name)}, ${l.depth_m} ${metre}`;
              return (
                <li key={`${l.test_type}${l.source}${l.depth_m}`} className="flex items-center gap-2 py-1.5">
                  <span className="min-w-0 flex-1">
                    <b className="font-medium">{name}</b> <span className="text-muted">({pair(SOURCE_NAMES[l.source])}{l.sample_no && `, ${l.sample_no}`})</span>
                    <span className="block">{LAB_TYPES[l.test_type].fields.filter((k) => l.results[k] !== undefined).map((k) => `${pair(LAB_FIELDS[k].name)} ${l.results[k]} ${pair(LAB_FIELDS[k].unit)}`.trim()).join(' · ')}</span>
                  </span>
                  {canEdit && <IconButton icon={Trash2} label={tr(`${name}: মুছুন`, `${name}: remove`)} onClick={() => open({ kind: 'remove', name, change: without((x) => ({ ...x, labs: x.labs.filter((y) => !sameLab(y, l)) })) })} />}
                </li>
              );
            })}
          </ul>
        </div>
        <details>
          <summary className="min-h-10 py-2 font-semibold text-accent">{tr(`রিপোর্টে পাইলের ক্ষমতা (${h.capacities.length}টি)`, `Pile capacity in the report (${h.capacities.length})`)}</summary>
          {!h.capacities.length && <Empty>{tr('পাইলের ক্ষমতার কোনো তথ্য নেই।', 'There is no pile capacity data.')}</Empty>}
          <ul className="divide-y divide-line">
            {h.capacities.map((c) => {
              const name = `${pair(PILE_NAMES[c.pile_type])} ${c.diameter_m} × ${c.depth_m} ${metre}`;
              return (
                <li key={name} className="flex items-center gap-2 py-1.5">
                  <span className="min-w-0 flex-1">
                    <b className="font-medium">{name}</b>: {c.value} {pair(UNIT_NAMES[c.unit])}
                    {c.unit !== 'kN' && ` = ${formatNumber(round(c.value * KN[c.unit], 1))} ${pair(UNIT_NAMES.kN)}`}
                    {c.skin !== null && <span className="block text-muted">{tr('গা', 'Skin')} {c.skin} + {tr('তলা', 'base')} {c.base} − {tr('ওজন', 'weight')} {c.weight}</span>}
                  </span>
                  {canEdit && <IconButton icon={Trash2} label={tr(`${name}: মুছুন`, `${name}: remove`)} onClick={() => open({ kind: 'remove', name: `${h.code}: ${name}`, change: without((x) => ({ ...x, capacities: x.capacities.filter((y) => !sameSize(y, c)) })) })} />}
                </li>
              );
            })}
          </ul>
        </details>
      </div>
    </details>
  );
}

const sameLab = (a: Lab, b: Lab) => a.test_type === b.test_type && a.source === b.source && a.depth_m === b.depth_m;

function Dialogs({ dialog, data, onClose }: { dialog: Dialog; data: Data; onClose: () => void }) {
  const { me, backend, tr, pair, lang } = useApp();
  const navigate = useNavigate();
  const reportFields = useReportFields();
  const { report, doc, projects } = data;
  const saveDoc = (next: SoilDoc) => backend.rpc('save_soil_report_both', { p_id: report.id, p_revision: report.revision, p_doc: { title_en: report.title_en, ...next } });
  const updateHole = (code: string, change: (h: Borehole) => Borehole) =>
    saveDoc({ ...doc, boreholes: doc.boreholes.map((h) => (h.code === code ? change(h) : h)) });

  // Units have no default, so nobody saves feet as metres, or one kind of ton as another, by accident.
  const lengthUnit: Field = {
    name: 'length', label: tr('মাপের একক', 'Length unit'), type: 'select', required: true,
    options: [{ value: 'metric', label: tr('মিটার', 'Metres') }, { value: 'imperial', label: tr('ফুট (পাইলের ব্যাস ইঞ্চিতে)', 'Feet (inches for pile diameter)') }],
  };
  const forceUnit: Field = {
    name: 'unit', label: tr('ক্ষমতার একক', 'Force unit'), type: 'select', required: true, full: true,
    options: (Object.keys(UNIT_NAMES) as ForceUnit[]).map((u) => ({ value: u, label: pair(UNIT_NAMES[u]) })),
    hint: tr('শুধু "টন" লেখা থাকলে মাটি পরীক্ষার প্রতিষ্ঠানকে জিজ্ঞেস করুন', 'If the report only says "ton", ask the soil consultant'),
  };
  const pileType: Field = {
    name: 'pile_type', label: tr('পাইলের ধরন', 'Pile type'), type: 'select', required: true,
    options: (['bored', 'precast'] as const).map((p) => ({ value: p, label: pair(PILE_NAMES[p]) })),
  };
  const need = (v: Values, ...names: string[]) => { if (names.some((n) => !v[n])) throw new BackendError('fill_required'); };

  switch (dialog.kind) {
    case 'details':
      return (
        <FormDialog
          title={tr('রিপোর্টের তথ্য বদলান', 'Edit report details')} fields={reportFields(projects, me!.role === 'super_admin' || me!.role === 'staff')} initial={{ ...detailValues(doc), title_en: report.title_en }} onClose={onClose}
          onSave={(v) => saveDoc({ ...doc, ...readDetails(v) })}
        />
      );
    case 'question':
      return (
        <FormDialog
          title={tr('প্রকৌশলীর কাছে প্রশ্ন', 'Question for the engineer')} onClose={onClose}
          fields={[
            { name: 'question', label: tr('প্রশ্ন (বাংলায়)', 'Question in Bangla'), type: 'textarea', required: true },
            { name: 'question_en', label: tr('প্রশ্ন (ইংরেজিতে)', 'Question in English'), type: 'textarea' },
          ]}
          onSave={(v) => backend.rpc('add_soil_question', { p_report: report.id, p_question: v.question ?? '', p_question_en: v.question_en ?? '' })}
        />
      );
    case 'answer':
      return (
        <FormDialog
          title={tr('প্রকৌশলীর উত্তর লিখুন', 'Record the engineer’s answer')} onClose={onClose}
          fields={[{ name: 'answer', label: tr('উত্তর (বাংলায়)', 'Answer in Bangla'), type: 'textarea', required: true, hint: tr('কে উত্তর দিয়েছেন তা-ও লিখুন। সেভ করার পরে বদলানো যায় না।', 'Also say who answered. It cannot be changed after saving.') },
            { name: 'answer_en', label: tr('উত্তর (ইংরেজিতে)', 'Answer in English'), type: 'textarea' }]}
          onSave={(v) => backend.rpc('answer_soil_question', { p_id: dialog.question.id, p_answer: v.answer ?? '', p_answer_en: v.answer_en ?? '' })}
        >
          <p className="text-sm">{lang === 'en' ? dialog.question.question_en || dialog.question.question : dialog.question.question}</p>
        </FormDialog>
      );
    case 'accept':
      return (
        <FormDialog
          title={tr('সই করা রিপোর্ট গ্রহণ করুন', 'Accept the signed report')} saveLabel={tr('গ্রহণ করুন', 'Accept')} onClose={onClose}
          fields={[{ name: 'note', label: tr('কী যাচাই করেছেন', 'What you checked'), type: 'textarea', required: true, hint: tr('যেমন: সই, সিল ও লাইসেন্স নম্বর কীভাবে মিলিয়েছেন', 'For example: how you checked the signature, seal and licence number') }]}
          onSave={(v) => backend.rpc('accept_soil_report', { p_id: report.id, p_revision: report.revision, p_note: v.note ?? '' })}
        >
          <Notice tone="warn">{tr('গ্রহণ করার পরে রিপোর্টের তথ্য আর বদলানো যাবে না। আপলোড করা ফাইলে প্রকৌশলীর আসল সই ও লাইসেন্স নম্বর নিজে দেখে নিন। এটি প্রকৌশলীর সইয়ের বিকল্প নয়।', 'The report data cannot be changed after this. Check the engineer’s real signature and licence number in the uploaded file yourself. This does not replace the engineer’s signature.')}</Notice>
        </FormDialog>
      );
    case 'archive':
      return (
        <FormDialog
          title={report.title} danger saveLabel={tr('তালিকা থেকে সরান', 'Remove from list')} success={tr('তালিকা থেকে সরানো হয়েছে।', 'Removed from the list.')} fields={[]} onClose={onClose}
          onSave={async () => { await backend.rpc('archive_soil_report', { p_id: report.id }); navigate('/soil'); }}
        >
          <p className="text-sm">{tr('রিপোর্টটি আর তালিকায় দেখা যাবে না। এর রেকর্ড থেকে যাবে।', 'The report will no longer be in the list. Its record is kept.')}</p>
        </FormDialog>
      );
    case 'remove':
      return (
        <FormDialog
          title={dialog.name} danger saveLabel={tr('মুছুন', 'Remove')} success={tr('মুছে ফেলা হয়েছে।', 'Removed.')} fields={[]} onClose={onClose}
          onSave={() => saveDoc(dialog.change(doc))}
        >
          <p className="text-sm">{tr('রিপোর্ট থেকে এই তথ্য মুছে যাবে। পরিবর্তনটি অডিট লগে থাকবে।', 'This will be removed from the report. The audit log keeps a record of the change.')}</p>
        </FormDialog>
      );
    case 'borehole': {
      const h = dialog.hole;
      return (
        <FormDialog
          title={h ? h.code : tr('নতুন বোরহোল', 'New borehole')} onClose={onClose}
          initial={h ? {
            code: h.code, length: 'metric', depth: h.total_depth_m, water: h.groundwater_m, layers: layerLines(h.layers), spt: sptLines(h.spt, (s) => pair(SOIL_NAMES[s])),
          } : {}}
          fields={[
            { name: 'code', label: tr('বোরহোলের নম্বর', 'Borehole number'), required: true, disabled: Boolean(h), hint: tr('যেমন BH-1', 'For example BH-1') },
            { ...lengthUnit, hint: tr('নিচের সব গভীরতা ও পুরুত্ব এই এককে দিন', 'Use this unit for every depth and thickness below') },
            { name: 'depth', label: tr('বোরিংয়ের মোট গভীরতা', 'Total boring depth'), type: 'number', required: true },
            { name: 'water', label: tr('পানির স্তরের গভীরতা', 'Depth to water'), type: 'number' },
            { name: 'layers', label: tr('মাটির স্তর', 'Soil layers'), type: 'textarea', hint: tr('প্রতি লাইনে: পুরুত্ব, বাংলা বর্ণনা | ইংরেজি বর্ণনা। ইংরেজি না দিলেও চলবে।', 'One per line: thickness, Bangla description | English description. The English part is optional.') },
            { name: 'spt', label: tr('SPT মান', 'SPT values'), type: 'textarea', hint: tr('প্রতি লাইনে: গভীরতা, মাটি (কাদা, পলি বা বালি), মাঠের মান, শক্তি সংশোধিত মান, পুরো সংশোধিত মান। শেষের দুটি না থাকলে বাদ দিন। যেমন: 5, কাদা, 4, 4, 4', 'One per line: depth, soil (clay, silt or sand), field value, energy-corrected value, fully corrected value. Leave out the last two if missing. For example: 5, clay, 4, 4, 4') },
          ]}
          onSave={(v) => {
            need(v, 'code', 'length');
            const unit = v.length as LengthUnit;
            const water = readNumber(v.water);
            const fields = {
              total_depth_m: toMetres(readNumber(v.depth, true)!, unit), groundwater_m: water === null ? null : toMetres(water, unit),
              layers: parseLayers(v.layers ?? '', unit), spt: parseSpt(v.spt ?? '', unit),
            };
            if (h) return updateHole(h.code, (x) => ({ ...x, ...fields }));
            return saveDoc({ ...doc, boreholes: [...doc.boreholes, { code: String(v.code).trim(), ...fields, labs: [], capacities: [] }] });
          }}
        />
      );
    }
    case 'lab': {
      const types = Object.keys(LAB_TYPES) as LabType[];
      return (
        <FormDialog
          title={`${dialog.hole.code}: ${tr('ল্যাব পরীক্ষা', 'lab test')}`} onClose={onClose}
          fields={[
            { name: 'test_type', label: tr('পরীক্ষার ধরন', 'Test type'), type: 'select', required: true, options: types.map((t) => ({ value: t, label: pair(LAB_TYPES[t].name) })) },
            { name: 'source', label: tr('রিপোর্টের কোন পাতা', 'Page in the report'), type: 'select', required: true, options: (['sheet', 'summary'] as const).map((s) => ({ value: s, label: pair(SOURCE_NAMES[s]) })), hint: tr('দুই জায়গার ফল আলাদা করে দিলে গরমিল ধরা পড়বে', 'Enter both pages separately so mismatches can be found') },
            { ...lengthUnit, hint: undefined },
            { name: 'depth', label: tr('নমুনার গভীরতা', 'Sample depth'), type: 'number', required: true, hint: tr('একটি সীমা দেওয়া থাকলে ওপরের গভীরতা দিন', 'For a range, enter the upper depth') },
            { name: 'sample_no', label: tr('নমুনার নম্বর', 'Sample number') },
            {
              name: 'units', label: tr('চাপ ও একক ওজনের একক', 'Pressure and unit weight units'), type: 'select', required: true,
              show: (v) => ['ucs', 'direct_shear'].includes(v.test_type),
              options: [{ value: 'si', label: tr('কিলোপ্যাসকেল এবং কিলোনিউটন/ঘনমিটার', 'kPa and kN/m³') }, { value: 'us', label: tr('পিএসআই এবং পাউন্ড/ঘনফুট', 'psi and lb/ft³ (pcf)') }],
            },
            ...Object.entries(LAB_FIELDS).map(([key, f]): Field => ({
              name: key, label: pair(f.name), type: 'number', suffix: ['qu_kpa', 'cohesion_kpa', 'dry_unit_weight'].includes(key) ? undefined : pair(f.unit),
              show: (v) => Boolean(v.test_type) && LAB_TYPES[v.test_type as LabType].fields.includes(key),
            })),
          ]}
          onSave={(v) => {
            need(v, 'test_type', 'source', 'length');
            const type = v.test_type as LabType;
            if (['ucs', 'direct_shear'].includes(type)) need(v, 'units');
            const results: Record<string, number> = {};
            for (const key of LAB_TYPES[type].fields) {
              const n = readNumber(v[key]);
              if (n === null) continue;
              const us = v.units === 'us' && ['ucs', 'direct_shear'].includes(type);
              const factor = us && key.endsWith('_kpa') ? PSI_TO_KPA : us && key === 'dry_unit_weight' ? PCF_TO_KN : 1;
              results[key] = factor === 1 ? n : round(n * factor);
            }
            const lab: Lab = {
              test_type: type, source: v.source, sample_no: v.sample_no ?? '', results,
              depth_m: toMetres(readNumber(v.depth, true)!, v.length),
            };
            return updateHole(dialog.hole.code, (h) => ({ ...h, labs: [...h.labs.filter((x) => !sameLab(x, lab)), lab] }));
          }}
        />
      );
    }
    case 'piles':
      return (
        <FormDialog
          title={`${dialog.hole.code}: ${tr('পাইলের ক্ষমতা', 'pile capacity')}`} onClose={onClose}
          fields={[
            pileType, lengthUnit, forceUnit,
            { name: 'rows', label: tr('ক্ষমতার টেবিল', 'Capacity table'), type: 'textarea', required: true, hint: tr('প্রতি লাইনে: ব্যাস, গভীরতা, অনুমোদিত ক্ষমতা, গায়ের মোট ক্ষমতা, তলার ক্ষমতা, পাইলের ওজন। শেষের তিনটি একসাথে দিন, বা বাদ দিন। একই পাইল আবার দিলে আগের মান বদলে যাবে।', 'One per line: diameter, depth, allowable capacity, total skin friction, end bearing, pile weight. Give all of the last three or none. Entering the same pile again replaces its values.') },
          ]}
          onSave={(v) => {
            need(v, 'pile_type', 'length', 'rows');
            if (!v.unit) throw new BackendError('unit_unclear');
            const rows: PileRow[] = parsePiles(v.rows, v.length, v.unit, v.pile_type);
            return updateHole(dialog.hole.code, (h) => ({ ...h, capacities: mergePiles(h.capacities, rows) }));
          }}
        />
      );
    case 'conclusion':
      return (
        <FormDialog
          title={tr('রিপোর্টের সিদ্ধান্তে পাইলের ক্ষমতা', 'Pile capacity in the conclusion')} onClose={onClose}
          fields={[
            pileType, lengthUnit, forceUnit,
            { name: 'rows', label: tr('সিদ্ধান্তের মান', 'Conclusion values'), type: 'textarea', required: true, hint: tr('প্রতি লাইনে: ব্যাস, গভীরতা, ক্ষমতা। যেমন: 20, 60, 70', 'One per line: diameter, depth, capacity. For example: 20, 60, 70') },
          ]}
          onSave={(v) => {
            need(v, 'pile_type', 'length', 'rows');
            if (!v.unit) throw new BackendError('unit_unclear');
            const rows = parsePiles(v.rows, v.length, v.unit, v.pile_type)
              .map(({ pile_type, diameter_m, depth_m, value, unit }): PileValue => ({ pile_type, diameter_m, depth_m, value, unit }));
            return saveDoc({ ...doc, conclusions: mergePiles(doc.conclusions, rows) });
          }}
        />
      );
    case 'loadTest':
      return (
        <FormDialog
          title={tr('পাইল লোড টেস্ট', 'Pile load test')} onClose={onClose}
          fields={[
            pileType,
            { name: 'date', label: tr('টেস্টের তারিখ', 'Test date'), type: 'date', required: true },
            { name: 'diameter', label: tr('পাইলের ব্যাস', 'Pile diameter'), type: 'number', required: true, suffix: tr('মিটার', 'm') },
            { name: 'length_m', label: tr('পাইলের দৈর্ঘ্য', 'Pile length'), type: 'number', required: true, suffix: tr('মিটার', 'm') },
            { name: 'load', label: tr('সর্বোচ্চ টেস্ট লোড', 'Highest test load'), type: 'number', required: true, suffix: pair(UNIT_NAMES.kN) },
            { name: 'result', label: tr('ফল', 'Result'), type: 'select', required: true, options: [{ value: 'pass', label: tr('পাস', 'Passed') }, { value: 'fail', label: tr('ফেল', 'Failed') }] },
            { name: 'engineer', label: tr('প্রকৌশলীর নাম', 'Engineer’s name'), required: true },
            { name: 'license', label: tr('লাইসেন্স নম্বর', 'Licence number'), required: true },
          ]}
          onSave={async (v) => {
            need(v, 'pile_type', 'date', 'result');
            return backend.rpc('add_load_test', {
              p_report: report.id, p_pile_type: v.pile_type, p_diameter: readNumber(v.diameter, true), p_length: readNumber(v.length_m, true),
              p_load_kn: readNumber(v.load, true), p_passed: v.result === 'pass', p_date: v.date, p_engineer: v.engineer ?? '', p_license: v.license ?? '',
            });
          }}
        >
          <Notice tone="warn">{tr('সই করা টেস্ট রিপোর্ট দেখে তথ্য দিন। সেভ করার পরে বদলানো বা মোছা যায় না।', 'Copy the details from the signed test report. They cannot be changed or deleted after saving.')}</Notice>
        </FormDialog>
      );
  }
}
