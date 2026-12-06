/**
 * Adds a soil report from a PDF, a photo or a saved data file. Numbers come only from a data
 * file, or from the checked data of exactly the same PDF. They are never read from a PDF by guessing.
 */
import { useRef, useState } from 'react';
import { FileText, Upload } from 'lucide-react';
import { BackendError } from '../backend/types';
import { useApp } from '../context/App';
import { checkUpload, uploadFile } from '../lib/files';
import type { Project } from '../lib/models';
import { readSoilFile, type SoilFile } from '../soil/transfer';
import { Dialog, Notice } from './ui';

async function sha256(file: File) {
  const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

interface Chosen { file: File | null; data: SoilFile | null; name: string }

/** With `project`, the report is added to that project. An empty `project` adds it to the user's own site. */
export default function SoilUpload({ project, projects = [], onDone, onClose }: {
  project?: string; projects?: Project[]; onDone: (id: string) => void; onClose: () => void;
}) {
  const { backend, tr, lang, typed, explain, notify, refresh } = useApp();
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [target, setTarget] = useState(project ?? '');
  const [site, setSite] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** If only the file upload fails, trying again uses the report that was already created. */
  const created = useRef<string | null>(null);

  async function choose(file: File) {
    setError(null);
    setBusy(true);
    created.current = null;
    try {
      if (file.name.toLowerCase().endsWith('.json')) {
        if (file.size > 5 * 1024 * 1024) throw new BackendError('file_size');
        setChosen({ file: null, data: readSoilFile(await file.text()), name: file.name });
      } else {
        checkUpload(file, 'soil_report');
        const data = file.type === 'application/pdf' && backend.knownSoilReport ? await backend.knownSoilReport(await sha256(file)) : null;
        setChosen({ file, data: data ? readSoilFile(JSON.stringify(data)) : null, name: file.name });
      }
    } catch (e) {
      setChosen(null);
      setError(explain(e));
    }
    setBusy(false);
  }

  async function save() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (!chosen) throw new BackendError('file_missing_choose');
      if (!target && site.trim().length < 3) throw new BackendError('site_required');
      const place = { project_id: target || null, site_name: target ? '' : site.trim() };
      created.current ??= chosen.data
        ? await backend.rpc<string>('import_soil_report', {
          p_project: target || null, p_doc: { ...chosen.data.report, ...place }, p_questions: chosen.data.questions,
        })
        : await backend.rpc<string>('save_soil_report_both', {
          p_id: null, p_revision: null, p_doc: { title: 'মাটির রিপোর্ট', title_en: 'Soil report', ...place, boreholes: [], conclusions: [] },
        });
      if (chosen.file) await uploadFile(backend, chosen.file, 'soil_report', created.current);
      notify(tr('মাটির রিপোর্ট যোগ হয়েছে।', 'The soil report was added.'));
      refresh();
      onDone(created.current);
    } catch (e) {
      setError(explain(e));
      setBusy(false);
    }
  }

  const count = chosen?.data?.report.boreholes.length ?? 0;
  return (
    <Dialog title={tr('মাটির রিপোর্ট আপলোড', 'Upload a soil report')} onClose={onClose}>
      <form noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <label className="relative flex min-h-32 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line bg-sunken p-4 text-center focus-within:border-accent hover:border-accent">
          {chosen ? <FileText size={28} className="text-accent" aria-hidden /> : <Upload size={28} className="text-accent" aria-hidden />}
          <span className="font-semibold break-all">{chosen?.name ?? tr('ফাইল বেছে নিন', 'Choose a file')}</span>
          <span className="text-xs text-muted">{tr('PDF, ছবি বা তথ্যের ফাইল, সর্বোচ্চ 25 MB', 'PDF, photo or data file, up to 25 MB')}</span>
          <input
            type="file" className="sr-only" disabled={busy} accept="application/pdf,image/jpeg,image/png,image/webp,.json,application/json"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = ''; // so the same file can be chosen again
              if (file) choose(file);
            }}
          />
        </label>
        {chosen && (chosen.data
          ? <Notice tone="good">{tr(`${count}টি বোরহোলের তথ্য পাওয়া গেছে। ইঞ্জিনিয়ারকে দিয়ে মিলিয়ে নিন।`, `Found data for ${count} boreholes. Have an engineer check it.`)}</Notice>
          : <Notice>{tr('ফাইলটি রাখা হবে। সংখ্যাগুলো রিপোর্টের পাতায় বসাতে হবে, ফাইল থেকে আন্দাজ করা হবে না।', 'The file will be kept. Enter its numbers on the report page. They are never guessed from the file.')}</Notice>)}
        {project === undefined && projects.length > 0 && (
          <label className="block text-sm">
            <span className="mb-1 block font-medium">{tr('প্রকল্প', 'Project')}</span>
            <select className="input" value={target} disabled={busy} onChange={(e) => { created.current = null; setTarget(e.target.value); }}>
              <option value="">{tr('কোনো প্রকল্প নয়', 'No project')}</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {typed(p.name)}</option>)}
            </select>
          </label>
        )}
        {target
          ? <p className="text-sm">{tr('প্রকল্প', 'Project')}: <b className="font-semibold">{typed(projects.find((p) => p.id === target)?.name) || '—'}</b></p>
          : (
            <label className="block text-sm">
              <span className="mb-1 block font-medium">{tr('রিপোর্টটি কোন জমির? ঠিকানা লিখুন', 'Which site is this report for? Enter its address')}<span className="text-bad" aria-hidden> *</span></span>
              <input className="input" value={site} maxLength={200} disabled={busy} aria-required onChange={(e) => { created.current = null; setSite(e.target.value); }} lang={lang} />
            </label>
          )}
        {error && <Notice tone="bad" role="alert">{error}</Notice>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>{tr('বাতিল', 'Cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={busy || !chosen}>{busy ? tr('অপেক্ষা করুন…', 'Please wait…') : tr('আপলোড করুন', 'Upload')}</button>
        </div>
      </form>
    </Dialog>
  );
}
