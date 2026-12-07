import { useState } from 'react';
import { Link } from 'react-router-dom';
import { HardHat, Layers, Pencil } from 'lucide-react';
import { useApp, useData } from '../context/App';
import type { FileRow, Project } from '../lib/models';
import { parseNumber } from '../lib/format';
import { PublicProgress, usePublicProgress } from '../components/build';
import { ProjectActions, useProjects } from '../components/projects';
import { MapLink } from '../components/land';
import SoilUpload from '../components/SoilUpload';
import type { SoilReport } from '../soil/model';
import { OfferPhoto } from '../components/market';
import { ActionButton, AddButton, Badge, Card, Empty, FileButton, FormDialog, Notice, PageHeader, Ready, UploadButton } from '../components/ui';

export default function Projects() {
  const { backend, me, run, tr, lang } = useApp();
  // Text without an English version stays as it was entered. A published project always has both.
  const both = (bn: string, en: string) => (lang === 'en' ? en || bn : bn);
  const admin = me!.role === 'super_admin';
  const progress = usePublicProgress();
  const info = useProjects().data;
  const [editing, setEditing] = useState<Partial<Project> | null>(null);
  const [soilFor, setSoilFor] = useState<string | null>(null);
  const result = useData('projects', async (b) => {
    const [projects, photos, soil] = await Promise.all([
      b.select<Project>('projects', { order: 'code' }),
      b.select<FileRow>('files', { eq: { kind: 'project_photo' }, order: 'created_at' }),
      // Only the reports this user may see: the company sees every project's reports.
      b.select<SoilReport>('soil_reports', { eq: { archived: false }, order: 'ref_no' }),
    ]);
    return { projects, photos, soil };
  });

  return (
    <div>
      <PageHeader title={tr('প্রকল্প', 'Projects')} subtitle={admin ? tr('প্রকাশ করলে লগইন করা সব ব্যবহারকারী দেখতে পাবেন', 'All signed-in users can see a published project') : undefined}>
        {admin && <AddButton onClick={() => setEditing({})}>{tr('নতুন প্রকল্প', 'New project')}</AddButton>}
      </PageHeader>
      <Notice tone="warn" className="mb-4">
        {tr(
          'প্রকল্প প্রকাশ মানে বিনিয়োগের প্রস্তাব নয়। শেয়ার বিক্রির জন্য "জমি ও শেয়ার" পাতায় আলাদা অফার লাগে, যা আগে যোগ্য আইনজীবীকে দিয়ে যাচাই করাতে হয়।',
          'A published project is not an investment offer. Shares need their own offer under "Land and shares", and a qualified lawyer must review it first.',
        )}
      </Notice>
      <Ready result={result}>
        {({ projects, photos, soil }) => (
          <>
            {projects.length === 0 && <Empty>{tr('দেখার মতো কোনো প্রকল্প নেই।', 'There are no projects to show.')}</Empty>}
            <div className="grid items-start gap-5 lg:grid-cols-2">
              {projects.map((p) => {
                const mine = photos.filter((f) => f.ref_id === p.id);
                return (
                  <Card
                    key={p.id} title={both(p.name, p.name_en)} subtitle={[p.code, both(p.location, p.location_en)].filter(Boolean).join(' · ')}
                    action={admin && <Badge tone={p.published ? 'good' : 'neutral'}>{p.published ? tr('প্রকাশিত', 'Published') : tr('প্রকাশিত নয়', 'Not published')}</Badge>}
                  >
                    <div className="space-y-3 text-sm">
                      <OfferPhoto id={mine[0]?.id ?? null} alt={both(p.name, p.name_en)} className="aspect-16/9 w-full rounded-xl" />
                      <p className="whitespace-pre-line">{both(p.description, p.description_en) || '—'}</p>
                      <PublicProgress progress={progress.find((x) => x.project_id === p.id)} />
                      {info?.filter((x) => x.project.id === p.id).map((x) => <ProjectActions key={p.id} info={x} />)}
                      <p>{tr('ম্যাপ', 'Map')}: <MapLink latitude={p.latitude} longitude={p.longitude} /></p>
                      {soil.some((r) => r.project_id === p.id) && (
                        <p>{tr('মাটির রিপোর্ট', 'Soil report')}: {soil.filter((r) => r.project_id === p.id).map((r, n) => (
                          <span key={r.id}>{n > 0 && ', '}<Link to={`/soil/${r.id}`} className="text-accent hover:underline">{r.ref_no}</Link></span>
                        ))}</p>
                      )}
                      {mine.length > 0 && (
                        <ul className="flex flex-wrap gap-x-4">
                          {mine.map((f, n) => <li key={f.id}><FileButton id={f.id} name={admin ? f.name : tr(`ছবি ${n + 1}`, `Photo ${n + 1}`)} /></li>)}
                        </ul>
                      )}
                      {admin && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          <Link to={progress.some((x) => x.project_id === p.id) ? `/construction/${p.id}` : '/construction'} className="btn"><HardHat size={16} aria-hidden />{tr('নির্মাণ', 'Construction')}</Link>
                          <button type="button" className="btn" onClick={() => setEditing(p)}><Pencil size={16} aria-hidden />{tr('পরিবর্তন', 'Edit')}</button>
                          <UploadButton kind="project_photo" refId={p.id} label={tr('ছবি যোগ করুন', 'Add photo')} imagesOnly />
                          <button type="button" className="btn" onClick={() => setSoilFor(p.id)}><Layers size={16} aria-hidden />{tr('মাটির রিপোর্ট যোগ করুন', 'Add soil report')}</button>
                          <ActionButton
                            className={`btn ${p.published ? '' : 'btn-primary'}`}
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
        )}
      </Ready>
      {soilFor && <SoilUpload project={soilFor} onClose={() => setSoilFor(null)} onDone={() => setSoilFor(null)} />}
      {editing && (
        <FormDialog
          title={editing.id ? tr('প্রকল্প পরিবর্তন', 'Edit project') : tr('নতুন প্রকল্প', 'New project')} initial={editing} onClose={() => setEditing(null)}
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
