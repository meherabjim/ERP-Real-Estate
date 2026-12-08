import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Upload } from 'lucide-react';
import { BackendError } from '../backend/types';
import { useApp, useData } from '../context/App';
import type { Project } from '../lib/models';
import { findValue } from '../lib/names';
import { formatDate, parseNumber } from '../lib/format';
import type { SoilDoc, SoilReport } from '../soil/model';
import SoilUpload from '../components/SoilUpload';
import { AddButton, Badge, Empty, FormDialog, Notice, PageHeader, Ready, type Field, type Values } from '../components/ui';

export default function SoilReports() {
  const { backend, me, tr, typed, lang } = useApp();
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fields = useReportFields();
  // Only a project's reports are listed here. A report uploaded for an estimate belongs to that estimate alone.
  const canAdd = me!.role === 'super_admin' || me!.role === 'staff';
  const result = useData('soil-reports', async (b) => {
    const [reports, projects] = await Promise.all([
      b.select<SoilReport>('soil_reports', { eq: { archived: false }, order: 'updated_at', desc: true }),
      b.select<Project>('projects', { order: 'code' }),
    ]);
    return { reports: reports.filter((r) => r.project_id !== null), projects };
  });
  return (
    <div className="space-y-5">
      <PageHeader title={tr('মাটির রিপোর্ট', 'Soil reports')}>
        {canAdd && !backend.viewing && <button type="button" className="btn btn-primary" onClick={() => setUploading(true)}><Upload size={16} aria-hidden />{tr('রিপোর্ট আপলোড', 'Upload report')}</button>}
        {canAdd && <AddButton onClick={() => setAdding(true)}>{tr('নতুন রিপোর্ট', 'New report')}</AddButton>}
      </PageHeader>
      <EngineerNotice />
      <Ready result={result}>
        {({ reports, projects }) => (
          <>
            {reports.length === 0 && <Empty>{tr('কোনো প্রকল্পের মাটির রিপোর্ট নেই। এস্টিমেটের জন্য আপলোড করা রিপোর্ট শুধু সেই এস্টিমেটেই থাকে।', 'No project has a soil report yet. A report uploaded for an estimate stays with that estimate only.')}</Empty>}
            {/* Each report belongs to one project. It is never shared between projects. */}
            {[...new Set(reports.map((r) => r.project_id ?? ''))].map((pid) => {
              const project = projects.find((p) => p.id === pid);
              return (
                <section key={pid || 'own'} className="space-y-3">
                  <h2 className="font-semibold">{`${project?.code ?? ''} · ${typed(project?.name) || '—'}`}</h2>
                  <ul className="grid gap-4 md:grid-cols-2">
                    {reports.filter((r) => (r.project_id ?? '') === pid).map((r) => (
                      <li key={r.id} className="card">
                        <Link to={`/soil/${r.id}`} className="hover:text-accent"><h3 className="font-semibold">{lang === 'en' ? r.title_en || r.title : r.title}</h3></Link>
                        <p className="text-sm text-muted">{r.ref_no}{r.consultant ? ` · ${r.consultant}` : ''}</p>
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                          <SignatureBadge report={r} />
                          {r.report_date && <span className="text-muted">{tr('রিপোর্টের তারিখ', 'Report date')}: {formatDate(r.report_date)}</span>}
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
            {uploading && <SoilUpload projects={projects} needProject onClose={() => setUploading(false)} onDone={(id) => navigate(`/soil/${id}`)} />}
            {adding && (
              <FormDialog
                title={tr('নতুন মাটির রিপোর্ট', 'New soil report')} fields={fields(projects, true, true)} onClose={() => setAdding(false)}
                onSave={async (v) => {
                  if (!v.project_id) throw new BackendError('project_required');
                  const id = await backend.rpc<string>('save_soil_report_both', {
                    p_id: null, p_revision: null, p_doc: { ...readDetails(v), boreholes: [], conclusions: [] },
                  });
                  navigate(`/soil/${id}`);
                }}
              />
            )}
          </>
        )}
      </Ready>
    </div>
  );
}

export function EngineerNotice() {
  const { tr } = useApp();
  return (
    <Notice tone="warn">
      {tr(
        'এই অ্যাপ রিপোর্টের গরমিল খুঁজতে সাহায্য করে, কিন্তু পাইল বা ফাউন্ডেশনের নকশা করে না। কোনো সমস্যা না পেলেও রিপোর্ট নিরাপদ, এমন নয়। লাইসেন্সপ্রাপ্ত প্রকৌশলীর সিদ্ধান্ত নিন।',
        'This app helps find mistakes in a report, but it does not design piles or foundations. A report with no problems found is not proven safe. A licensed engineer must decide.',
      )}
    </Notice>
  );
}

export function SignatureBadge({ report }: { report: SoilReport }) {
  const { pair } = useApp();
  return <Badge tone={report.signature_status === 'signed' ? 'good' : 'warn'}>{pair(findValue('soil_reports', 'signature_status', report.signature_status))}</Badge>;
}

/** The report's own details, used when adding and editing a report. */
export function useReportFields() {
  const { tr, typed } = useApp();
  return (projects: Project[], canChooseProject = true, needProject = false): Field[] => [
    { name: 'title', label: tr('শিরোনাম (বাংলায়)', 'Title in Bangla'), required: true },
    { name: 'title_en', label: tr('শিরোনাম (ইংরেজিতে)', 'Title in English') },
    ...(canChooseProject ? [{ name: 'project_id', label: tr('প্রকল্প', 'Project'), type: 'select' as const, full: true, required: needProject, options: projects.map((p) => ({ value: p.id, label: `${p.code} · ${typed(p.name)}` })), hint: tr('এক জমির রিপোর্ট অন্য জমিতে ব্যবহার করা যায় না', 'A report for one site cannot be used for another') }] : []),
    { name: 'site_name', label: tr('জমির ঠিকানা', 'Site address'), required: true, full: true, show: (v) => !needProject && !v.project_id },
    { name: 'consultant', label: tr('মাটি পরীক্ষার প্রতিষ্ঠান', 'Soil consultant'), full: true },
    { name: 'engineer_name', label: tr('সই করা প্রকৌশলীর নাম', 'Name of the signing engineer') },
    { name: 'license_no', label: tr('লাইসেন্স নম্বর', 'Licence number') },
    { name: 'report_date', label: tr('রিপোর্টের পুরো তারিখ', 'Full report date'), type: 'date' },
    { name: 'storeys', label: tr('কত তলার জন্য', 'Number of storeys'), type: 'number', hint: tr('নিচতলাসহ, যেমন নিচতলা ও আরও 9 তলা হলে 10', 'Count the ground floor too, so G+9 is 10') },
    { name: 'groundwater_m', label: tr('সারাংশে পানির স্তর', 'Water level in the summary'), type: 'number', suffix: tr('মিটার', 'm') },
    { name: 'fs_used', label: tr('পাইলের টেবিলে ধরা মান', 'Used in the pile tables'), type: 'number', heading: tr('নিরাপত্তা গুণক', 'Safety factor'), hint: tr('পাইলের ক্ষমতা বসানোর আগে তিনটিই লাগবে', 'All three are needed before pile values') },
    { name: 'fs_clay', label: tr('কাদার জন্য রিপোর্টে লেখা', 'Stated for clay'), type: 'number' },
    { name: 'fs_sand', label: tr('বালির জন্য রিপোর্টে লেখা', 'Stated for sand'), type: 'number' },
  ];
}

const DETAIL_KEYS = ['title', 'project_id', 'site_name', 'consultant', 'engineer_name', 'license_no', 'report_date', 'storeys',
  'groundwater_m', 'fs_used', 'fs_clay', 'fs_sand'] as const;
export const detailValues = (doc: SoilDoc): Values => Object.fromEntries(DETAIL_KEYS.map((k) => [k, doc[k]]));

/** A number from a form box, or null if the box is empty and not required. */
export function readNumber(value: unknown, required = false): number | null {
  if (value === null || value === undefined || String(value).trim() === '') {
    if (required) throw new BackendError('fill_required');
    return null;
  }
  const n = parseNumber(value);
  if (n === null) throw new BackendError('invalid_number');
  return n;
}

export function readDetails(v: Values): Omit<SoilDoc, 'boreholes' | 'conclusions'> & { title_en: string } {
  return {
    title_en: String(v.title_en ?? '').trim(),
    title: v.title ?? '', project_id: v.project_id || null, site_name: v.project_id ? '' : v.site_name ?? '', consultant: v.consultant ?? '', engineer_name: v.engineer_name ?? '',
    license_no: v.license_no ?? '', report_date: v.report_date || null, storeys: readNumber(v.storeys),
    groundwater_m: readNumber(v.groundwater_m), fs_used: readNumber(v.fs_used),
    fs_clay: readNumber(v.fs_clay), fs_sand: readNumber(v.fs_sand),
  };
}
