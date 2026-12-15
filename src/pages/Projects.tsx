/** Every project and where it is: upcoming, ongoing or finished. For the admin this is also where construction starts and opens. */
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, HardHat, Layers, Pencil, Play } from 'lucide-react';
import { useApp, useData } from '../context/App';
import { PHASES, phaseOf, type Phase } from '../lib/build';
import type { FileRow, Project } from '../lib/models';
import { parseNumber, today } from '../lib/format';
import { PublicProgress, StartBuild, usePublicProgress } from '../components/build';
import { ProjectActions, useProjects } from '../components/projects';
import { MapLink } from '../components/land';
import SoilUpload from '../components/SoilUpload';
import type { SoilReport } from '../soil/model';
import { Photo } from '../components/photo';
import { ActionButton, AddButton, Badge, Card, Empty, FileButton, FormDialog, PageHeader, Ready, Tabs, UploadButton } from '../components/ui';

export default function Projects() {
  const { backend, me, run, tr, pair, lang } = useApp();
  // Text without an English version stays as it was entered. A published project always has both.
  const both = (bn: string, en: string) => (lang === 'en' ? en || bn : bn);
  const admin = me!.role === 'super_admin';
  const progress = usePublicProgress();
  const info = useProjects().data;
  const [params, setParams] = useSearchParams();
  // The dashboard's "New project" button opens the form straight away.
  const [editing, setEditing] = useState<Partial<Project> | null>(() => (admin && params.get('new') ? {} : null));
  const [soilFor, setSoilFor] = useState<string | null>(null);
  const [starting, setStarting] = useState<Project | null>(null);
  const shown = (['ongoing', 'upcoming', 'finished'] as const).find((x) => x === params.get('show')) ?? 'all';
  // "See details" on the dashboard opens just that project.
  const one = params.get('project');
  const phase = (p: Project) => phaseOf(progress.find((x) => x.project_id === p.id), today());
  const ORDER: Record<Phase, number> = { ongoing: 0, upcoming: 1, finished: 2 };
  const result = useData('projects', async (b) => {
    const [projects, photos, soil, soilFiles] = await Promise.all([
      b.select<Project>('projects', { order: 'code' }),
      b.select<FileRow>('files', { eq: { kind: 'project_photo' }, order: 'created_at' }),
      // Only the reports this user may see: the admin sees every project's reports, users the public ones of published projects.
      b.select<SoilReport>('soil_reports', { eq: { archived: false }, order: 'ref_no' }),
      b.select<FileRow>('files', { eq: { kind: 'soil_report' }, order: 'created_at' }),
    ]);
    return { projects, photos, soil: soil.filter((r) => r.project_id), soilFiles };
  });

  return (
    <div>
      <PageHeader
        title={admin ? tr('প্রকল্প ও নির্মাণ', 'Projects and construction') : tr('প্রকল্প', 'Projects')}
        subtitle={admin ? tr('প্রকল্পের তথ্য, ছবি আর মাটির রিপোর্ট এখানে। নির্মাণের হিসাব প্রতিটি প্রকল্প থেকে খুলুন।', 'Project details, photos and soil reports are here. Open the construction records from each project.') : undefined}
      >
        {admin && <AddButton onClick={() => setEditing({})}>{tr('নতুন প্রকল্প', 'New project')}</AddButton>}
      </PageHeader>
      <Ready result={result}>
        {({ projects, photos, soil, soilFiles }) => {
          const count = (x: Phase) => projects.filter((p) => phase(p) === x).length;
          const list = one ? projects.filter((p) => p.id === one)
            : projects.filter((p) => shown === 'all' || phase(p) === shown).sort((a, b) => ORDER[phase(a)] - ORDER[phase(b)]);
          return (
          <>
            {one && (
              <Link to="/projects" className="btn mb-5 min-h-11!"><ArrowLeft size={18} aria-hidden />{tr(`সব প্রকল্প (${projects.length})`, `All projects (${projects.length})`)}</Link>
            )}
            {!one && projects.length > 0 && (
              <Tabs
                value={shown} onChange={(v) => setParams(v === 'all' ? {} : { show: v }, { replace: true })}
                tabs={[['all', tr(`সব (${projects.length})`, `All (${projects.length})`)],
                  ...(['ongoing', 'upcoming', 'finished'] as const).map((x): [string, string] => [x, `${pair(PHASES[x])} (${count(x)})`])]}
              />
            )}
            {list.length === 0 && <Empty>{projects.length ? tr('এই ভাগে কোনো প্রকল্প নেই।', 'No projects here.') : tr('দেখার মতো কোনো প্রকল্প নেই।', 'There are no projects to show.')}</Empty>}
            <div className={one ? 'max-w-3xl' : 'grid items-start gap-5 lg:grid-cols-2'}>
              {list.map((p) => {
                const mine = photos.filter((f) => f.ref_id === p.id);
                const now = phase(p);
                const built = progress.some((x) => x.project_id === p.id);
                return (
                  <Card
                    key={p.id} title={both(p.name, p.name_en)} subtitle={[p.code, both(p.location, p.location_en)].filter(Boolean).join(' · ')}
                    action={(
                      <span className="flex flex-wrap justify-end gap-1.5">
                        <Badge tone={now === 'ongoing' ? 'accent' : now === 'finished' ? 'good' : 'warn'}>{pair(PHASES[now])}</Badge>
                        {admin && <Badge tone={p.published ? 'good' : 'neutral'}>{p.published ? tr('প্রকাশিত', 'Published') : tr('প্রকাশিত নয়', 'Not published')}</Badge>}
                      </span>
                    )}
                  >
                    <div className="space-y-3 text-sm">
                      <Photo id={mine.at(-1)?.id ?? null} alt={both(p.name, p.name_en)} className="aspect-16/9 w-full rounded-xl" />
                      <p className="whitespace-pre-line">{both(p.description, p.description_en) || '—'}</p>
                      <PublicProgress progress={progress.find((x) => x.project_id === p.id)} />
                      {info?.filter((x) => x.project.id === p.id).map((x) => <ProjectActions key={p.id} info={x} />)}
                      <p>{tr('ম্যাপ', 'Map')}: <MapLink latitude={p.latitude} longitude={p.longitude} /></p>
                      {soil.some((r) => r.project_id === p.id) && (
                        <div>
                          <p className="font-medium">{tr('মাটি পরীক্ষার রিপোর্ট', 'Soil test report')}</p>
                          <ul className="space-y-1">
                            {soil.filter((r) => r.project_id === p.id).map((r) => {
                              const pdf = soilFiles.filter((f) => f.ref_id === r.id).at(-1);
                              return (
                                <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                  {admin ? <Link to={`/soil/${r.id}`} className="text-accent hover:underline">{r.ref_no}</Link> : <span>{r.ref_no}</span>}
                                  {pdf && <FileButton id={pdf.id} name={tr('PDF দেখুন', 'Open the PDF')} />}
                                  {admin && (
                                    <Badge tone={p.published && r.shown ? 'good' : 'neutral'}>
                                      {p.published && r.shown ? tr('ব্যবহারকারীরা দেখতে পান', 'Users can see it') : tr('শুধু আপনি দেখতে পান', 'Only you can see it')}
                                    </Badge>
                                  )}
                                  {admin && p.published && (
                                    <ActionButton
                                      className="btn"
                                      onClick={() => run(
                                        () => backend.rpc('set_soil_report_shown', { p_id: r.id, p_shown: !r.shown }),
                                        r.shown ? tr('রিপোর্টটি প্রাইভেট করা হয়েছে।', 'The report is private now.') : tr('ব্যবহারকারীরা এখন রিপোর্টটি দেখতে পাবেন।', 'Users can see the report now.'),
                                      )}
                                    >
                                      {r.shown ? tr('প্রাইভেট করুন', 'Make private') : tr('ব্যবহারকারীদের দেখান', 'Show to users')}
                                    </ActionButton>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      )}
                      {mine.length > 0 && (
                        <ul className="flex flex-wrap gap-x-4">
                          {mine.map((f, n) => <li key={f.id}><FileButton id={f.id} name={admin ? f.name : tr(`ছবি ${n + 1}`, `Photo ${n + 1}`)} /></li>)}
                        </ul>
                      )}
                      {admin && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {built
                            ? <Link to={`/construction/${p.id}`} className="btn btn-primary"><HardHat size={16} aria-hidden />{tr('নির্মাণের হিসাব', 'Construction records')}</Link>
                            : <button type="button" className="btn btn-primary" onClick={() => setStarting(p)}><Play size={16} aria-hidden />{tr('নির্মাণ শুরু করুন', 'Start construction')}</button>}
                          <button type="button" className="btn" onClick={() => setEditing(p)}><Pencil size={16} aria-hidden />{tr('পরিবর্তন', 'Edit')}</button>
                          <UploadButton kind="project_photo" refId={p.id} label={tr('ছবি যোগ করুন', 'Add photo')} imagesOnly />
                          <button type="button" className="btn" onClick={() => setSoilFor(p.id)}><Layers size={16} aria-hidden />{tr('মাটির রিপোর্ট যোগ করুন', 'Add soil report')}</button>
                          <ActionButton
                            className="btn"
                            onClick={() => run(
                              () => backend.rpc('set_project_published', { p_id: p.id, p_published: !p.published }),
                              p.published ? tr('প্রকাশ বন্ধ করা হয়েছে।', 'Project unpublished.') : tr('প্রকল্প প্রকাশিত হয়েছে।', 'Project published.'),
                            )}
                          >
                            {p.published ? tr('প্রকাশ বন্ধ করুন', 'Unpublish') : tr('প্রকাশ করুন', 'Publish')}
                          </ActionButton>
                        </div>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          </>
          );
        }}
      </Ready>
      {starting && <StartBuild project={starting.id} name={both(starting.name, starting.name_en)} onClose={() => setStarting(null)} />}
      {soilFor && <SoilUpload project={soilFor} onClose={() => setSoilFor(null)} onDone={() => setSoilFor(null)} />}
      {editing && (
        <FormDialog
          title={editing.id ? tr('প্রকল্প পরিবর্তন', 'Edit project') : tr('নতুন প্রকল্প', 'New project')} initial={editing}
          onClose={() => { setEditing(null); if (params.has('new')) setParams({}, { replace: true }); }}
          fields={[
            { name: 'name', label: tr('প্রকল্পের নাম (বাংলায়)', 'Project name in Bangla'), required: true },
            { name: 'name_en', label: tr('প্রকল্পের নাম (ইংরেজিতে)', 'Project name in English') },
            { name: 'location', label: tr('ঠিকানা (বাংলায়)', 'Location in Bangla') },
            { name: 'location_en', label: tr('ঠিকানা (ইংরেজিতে)', 'Location in English') },
            { name: 'description', label: tr('বিবরণ (বাংলায়)', 'Description in Bangla'), type: 'textarea' },
            { name: 'description_en', label: tr('বিবরণ (ইংরেজিতে)', 'Description in English'), type: 'textarea', hint: tr('প্রকাশ করতে দুই ভাষাতেই লাগবে', 'Both languages are needed to publish') },
            { name: 'latitude', label: tr('অক্ষাংশ', 'Latitude'), type: 'number' },
            { name: 'longitude', label: tr('দ্রাঘিমাংশ', 'Longitude'), type: 'number' },
          ]}
          onSave={(v) => backend.rpc('save_project', {
            p_id: editing.id ?? null, p_name: v.name ?? '', p_location: v.location ?? '', p_description: v.description ?? '',
            p_latitude: parseNumber(v.latitude), p_longitude: parseNumber(v.longitude),
            p_name_en: v.name_en ?? '', p_location_en: v.location_en ?? '', p_description_en: v.description_en ?? '',
          })}
        />
      )}
    </div>
  );
}
