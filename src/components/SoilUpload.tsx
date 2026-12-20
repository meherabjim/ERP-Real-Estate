/**
 * Adds a soil report from a PDF, a photo or a saved data file. Numbers come from a data file, from the checked data
 * of exactly the same PDF, or from reading the PDF's tables page by page (src/soil/readPdf.ts). A table that does not
 * match the expected layout is skipped, never guessed, and the reader shows what it found before anything is saved.
 */
import { useRef, useState } from 'react';
import { FileText, Upload } from 'lucide-react';
import { BackendError } from '../backend/types';
import { useApp } from '../context/App';
import { checkUpload, uploadFile } from '../lib/files';
import type { Project } from '../lib/models';
import { pdfPages, pdfSketch } from '../soil/pdfText';
import { readSoilPages, type LabKey, type ReadFacts, type ReadResult } from '../soil/readPdf';
import { readSoilFile, type SoilFile } from '../soil/transfer';
import { completeSafety, needsSafety, SAFETY_KEYS, safetyValue, type SafetyKey } from '../soil/safety';
import { formatNumber } from '../lib/format';
import { Dialog, Notice } from './ui';

async function sha256(file: File) {
  const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

interface Chosen { file: File | null; data: SoilFile | null; name: string; read?: ReadResult; facts?: ReadFacts }

const LAB_KEYS: LabKey[] = ['ucs', 'consolidation', 'direct_shear', 'grain_size', 'atterberg', 'specific_gravity'];
/** A test with results in the report was done. Otherwise the report's summary of work says. */
function labStatus(data: SoilFile | null, facts: ReadFacts | undefined) {
  const withResults = new Set<string>(data?.report.boreholes.flatMap((b) => b.labs.map((l) => l.test_type)) ?? []);
  return Object.fromEntries(LAB_KEYS.flatMap((k) => (withResults.has(k) ? [[k, 'done']] : facts?.lab_status[k] ? [[k, facts.lab_status[k]]] : [])));
}

/**
 * With `project`, the report is added to that project. An empty `project` adds it to the user's own site, for one
 * estimate. With `needProject`, a project must be chosen.
 */
export default function SoilUpload({ project, projects = [], needProject = false, onDone, onClose }: {
  project?: string; projects?: Project[]; needProject?: boolean; onDone: (id: string) => void; onClose: () => void;
}) {
  const { backend, tr, lang, typed, explain, notify, refresh } = useApp();
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [target, setTarget] = useState(project ?? '');
  const [site, setSite] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<[number, number] | null>(null);
  /** The safety factors still to be entered (prefilled with what was read), or null when none are missing. */
  const [fs, setFs] = useState<Record<SafetyKey, string> | null>(null);
  /** The factors taken from the report's one safety factor. */
  const [fsFilled, setFsFilled] = useState<SafetyKey[]>([]);
  /** If only the file upload fails, trying again uses the report that was already created. */
  const created = useRef<string | null>(null);

  async function choose(file: File) {
    setError(null);
    setBusy(true);
    created.current = null;
    setFs(null);
    setFsFilled([]);
    try {
      if (file.name.toLowerCase().endsWith('.json')) {
        if (file.size > 5 * 1024 * 1024) throw new BackendError('file_size');
        setChosen(withSafety({ file: null, data: readSoilFile(await file.text()), name: file.name }));
      } else {
        checkUpload(file, 'soil_report');
        const pdf = file.type === 'application/pdf';
        const known = pdf && backend.knownSoilReport ? await backend.knownSoilReport(await sha256(file)) : null;
        let read: ReadResult | undefined;
        if (pdf) {
          // Every page is read, also for a report we already have, for the firm, the site and the lab tests.
          setProgress([0, 0]);
          try {
            read = readSoilPages(await pdfPages(await file.arrayBuffer(), (done, total) => setProgress([done, total])));
          } catch {
            read = undefined;
          }
        }
        const facts = read?.facts;
        if (facts?.site && !project) setSite((old) => old || facts.site);
        if (known) {
          const data = readSoilFile(JSON.stringify(known));
          data.report.consultant ||= facts?.consultant ?? '';
          setChosen(withSafety({ file, data, name: file.name, facts }));
        } else if (pdf) {
          const found = read && read.file.report.boreholes.length > 0;
          setChosen(withSafety({ file, data: found ? read!.file : null, name: file.name, read, facts }));
        } else setChosen({ file, data: null, name: file.name });
      }
    } catch (e) {
      setChosen(null);
      setError(explain(e));
    }
    setProgress(null);
    setBusy(false);
  }

  /**
   * Pile values need the three safety factors (design round 4A): one stated factor is used for all three, and any still
   * missing get fields in this dialog, prefilled with what was read.
   */
  function withSafety(c: Chosen): Chosen {
    if (!c.data || !needsSafety(c.data.report)) return c;
    const done = completeSafety(c.data.report);
    setFsFilled(done.filled);
    if (done.missing.length) setFs(Object.fromEntries(SAFETY_KEYS.map((k) => [k, done.report[k] === null ? '' : String(done.report[k])])) as Record<SafetyKey, string>);
    return { ...c, data: { ...c.data, report: done.report } };
  }

  async function save() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (!chosen) throw new BackendError('file_missing_choose');
      if (needProject && !target) throw new BackendError('project_required');
      if (!target && site.trim().length < 3) throw new BackendError('site_required');
      const place = { project_id: target || null, site_name: target ? '' : site.trim() };
      const consultant = chosen.facts?.consultant ?? '';
      // The safety factors typed here replace the ones read.
      let data = chosen.data;
      if (fs && data) {
        const typed = Object.fromEntries(SAFETY_KEYS.map((k) => [k, safetyValue(fs[k])])) as Record<SafetyKey, number | null>;
        if (SAFETY_KEYS.some((k) => typed[k] === null)) throw new BackendError('fs_required');
        data = { ...data, report: { ...data.report, ...typed } };
      }
      if (!created.current) {
        const id = data
          ? await backend.rpc<string>('import_soil_report', {
            p_project: target || null, p_doc: { ...data.report, ...place }, p_questions: data.questions,
          })
          : await backend.rpc<string>('save_soil_report_both', {
            p_id: null, p_revision: null, p_doc: { title: 'মাটির রিপোর্ট', title_en: 'Soil report', consultant, ...place, boreholes: [], conclusions: [] },
          });
        created.current = id;
        // Which lab tests were done, from the report itself.
        const lab = labStatus(chosen.data, chosen.facts);
        if (Object.keys(lab).length) {
          const [saved] = await backend.select<{ revision: number }>('soil_reports', { eq: { id } });
          if (saved) await backend.rpc('save_soil_details', { p_id: id, p_revision: saved.revision, p_details: { lab_status: lab, boreholes: [] } });
        }
      }
      if (chosen.file) await uploadFile(backend, chosen.file, 'soil_report', created.current);
      // The report's rule for piles without a load test (design round 4B). Not keeping it never stops the report being added.
      if (chosen.facts?.untested_share) {
        try { await backend.rpc('set_soil_untested_share', { p_id: created.current, p_share: chosen.facts.untested_share }); }
        catch (e) { console.warn('The rule for piles without a load test could not be kept.', e); }
      }
      // The plot from the report's location sketch, for the building model (full round, phase 3). Not reading it never
      // stops the report being added.
      if (chosen.file && chosen.file.type === 'application/pdf') {
        try {
          const plot = await pdfSketch(await chosen.file.arrayBuffer());
          if (plot) await backend.rpc('set_soil_plot', { p_id: created.current, p_plot: plot });
        } catch (e) { console.warn('The plot could not be read from the sketch.', e); }
      }
      notify(tr('মাটির রিপোর্ট যোগ হয়েছে।', 'The soil report was added.'));
      refresh();
      onDone(created.current);
    } catch (e) {
      // Never a refusal without a field to put it right: the safety factors are asked for here.
      if (e instanceof BackendError && e.code === 'fs_required' && chosen?.data && !fs) {
        const r = chosen.data.report;
        setFs(Object.fromEntries(SAFETY_KEYS.map((k) => [k, r[k] === null ? '' : String(r[k])])) as Record<SafetyKey, string>);
      }
      setError(explain(e));
      setBusy(false);
    }
  }

  const count = chosen?.data?.report.boreholes.length ?? 0;
  const read = chosen?.read;
  const r = chosen?.data?.report;
  const fixed = (x: number, d = 1) => formatNumber(Number(x.toFixed(d)));
  return (
    <Dialog title={tr('মাটির রিপোর্ট আপলোড', 'Upload a soil report')} onClose={onClose}>
      <form noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <label className="relative flex min-h-32 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line bg-sunken p-4 text-center focus-within:border-accent hover:border-accent">
          {chosen ? <FileText size={28} className="text-accent" aria-hidden /> : <Upload size={28} className="text-accent" aria-hidden />}
          <span className="font-semibold break-all">{chosen?.name ?? tr('ফাইল বেছে নিন', 'Choose a file')}</span>
          <span className="text-xs text-muted">{tr('PDF বা ছবি, সর্বোচ্চ 25 MB', 'PDF or photo, up to 25 MB')}</span>
          <input
            type="file" className="sr-only" disabled={busy} accept="application/pdf,image/jpeg,image/png,image/webp,.json,application/json"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = ''; // so the same file can be chosen again
              if (file) choose(file);
            }}
          />
        </label>
        {progress && (
          <Notice>{progress[1]
            ? tr(`পাতা পড়া হচ্ছে: ${progress[0]} / ${progress[1]}`, `Reading pages: ${progress[0]} of ${progress[1]}`)
            : tr('PDF খোলা হচ্ছে…', 'Opening the PDF…')}</Notice>
        )}
        {chosen && !busy && (chosen.data
          ? <Notice tone="good">{read
            ? tr(`${read.pages}টি পাতা পড়া হয়েছে। ${count}টি বোরহোলের তথ্য পাওয়া গেছে। সংরক্ষণের আগে নিচের হিসাব রিপোর্টের সাথে মিলিয়ে নিন।`, `Read ${read.pages} pages and found data for ${count} boreholes. Check the summary below against the report before saving.`)
            : tr(`${count}টি বোরহোলের তথ্য পাওয়া গেছে। ইঞ্জিনিয়ারকে দিয়ে মিলিয়ে নিন।`, `Found data for ${count} boreholes. Have an engineer check it.`)}</Notice>
          : <Notice>{read && read.textPages === 0
            ? tr('PDF-টি স্ক্যান করা ছবি, এতে লেখা নেই। ফাইলটি রাখা হবে, সংখ্যাগুলো রিপোর্টের পাতায় বসাতে হবে।', 'The PDF is a scanned image with no text. The file will be kept. Enter its numbers on the report page.')
            : tr('ফাইলটি রাখা হবে। এর টেবিল পড়া যায়নি, তাই সংখ্যাগুলো রিপোর্টের পাতায় বসাতে হবে। আন্দাজ করা হবে না।', 'The file will be kept. Its tables could not be read, so enter its numbers on the report page. They are never guessed.')}</Notice>)}
        {chosen?.facts?.consultant && !busy && <p className="text-sm">{tr('মাটি পরীক্ষার প্রতিষ্ঠান', 'Soil consultant')}: <b className="font-semibold">{chosen.facts.consultant}</b></p>}
        {read && r && !busy && (
          <div className="space-y-2 text-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="text-xs text-muted">
                  <tr>
                    <th className="py-1 pr-3 font-medium">{tr('বোরহোল', 'Borehole')}</th>
                    <th className="py-1 pr-3 font-medium">{tr('গভীরতা', 'Depth')}</th>
                    <th className="py-1 pr-3 font-medium">{tr('পানির স্তর', 'Water level')}</th>
                    <th className="py-1 pr-3 font-medium">SPT</th>
                    <th className="py-1 pr-3 font-medium">{tr('মাটির স্তর', 'Layers')}</th>
                    <th className="py-1 font-medium">{tr('পাইলের মান', 'Pile values')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {r.boreholes.map((b) => (
                    <tr key={b.code}>
                      <td className="py-1 pr-3 font-semibold">{b.code}</td>
                      <td className="py-1 pr-3">{tr(`${fixed(b.total_depth_m)} মি`, `${fixed(b.total_depth_m)} m`)}</td>
                      <td className="py-1 pr-3">{b.groundwater_m === null ? '—' : tr(`${fixed(b.groundwater_m, 2)} মি`, `${fixed(b.groundwater_m, 2)} m`)}</td>
                      <td className="py-1 pr-3">{formatNumber(b.spt.length)}</td>
                      <td className="py-1 pr-3">{formatNumber(b.layers.length)}</td>
                      <td className="py-1">{formatNumber(b.capacities.length)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {r.conclusions.length > 0 && (
              <p>{tr('রিপোর্টের সুপারিশ', 'Report recommends')}: {r.conclusions.map((c) => tr(
                `${fixed(c.diameter_m * 1000, 0)} মিমি পাইল ${fixed(c.depth_m)} মিটারে ${fixed(c.value)} টন`,
                `${fixed(c.diameter_m * 1000, 0)} mm pile at ${fixed(c.depth_m)} m: ${fixed(c.value)} ton`,
              )).join('; ')}</p>
            )}
            <p>{tr('নিরাপত্তা গুণক', 'Safety factor')}: {r.fs_used ?? '—'}
              {r.fs_clay !== null && r.fs_sand !== null && tr(` (পদ্ধতির পাতায় কাদায় ${r.fs_clay}, বালিতে ${r.fs_sand})`, ` (method page: clay ${r.fs_clay}, sand ${r.fs_sand})`)}
            </p>
            {read.skipped.length > 0 && (
              <Notice tone="warn">{tr(
                `এই পাতাগুলোর টেবিল পড়া যায়নি, হাতে বসাতে হবে: ${read.skipped.map(([n]) => n).join(', ')}`,
                `The tables on these pages could not be read and must be entered by hand: ${read.skipped.map(([n]) => n).join(', ')}`,
              )}</Notice>
            )}
          </div>
        )}
        {fsFilled.length > 0 && !fs && !busy && (
          <Notice>{tr(`রিপোর্টে একটিই নিরাপত্তা গুণক (${chosen?.data?.report.fs_used ?? ''}) লেখা, তাই সব পাইলে সেটিই ধরা হয়েছে।`, `The report states one safety factor (${chosen?.data?.report.fs_used ?? ''}), so it is used for every pile.`)}</Notice>
        )}
        {fs && !busy && (
          <fieldset className="space-y-2 rounded-lg border border-line p-3 text-sm" data-testid="fs-fields">
            <legend className="px-1 font-medium">{tr('রিপোর্টের নিরাপত্তা গুণক (পাইলের মানের জন্য লাগবে)', 'The report\'s safety factors (needed for its pile values)')}</legend>
            <p className="text-muted">{tr('যা পড়া গেছে তা বসানো আছে। রিপোর্ট দেখে বাকিগুলো দিন।', 'What could be read is filled in. Enter the rest from the report.')}</p>
            <div className="grid gap-2 sm:grid-cols-3">
              {SAFETY_KEYS.map((k) => (
                <label key={k} className="block">
                  <span className="mb-1 block">{k === 'fs_used' ? tr('টেবিলে ব্যবহৃত', 'Used in the tables') : k === 'fs_clay' ? tr('কাদা মাটিতে', 'For clay') : tr('বালি মাটিতে', 'For sand')}</span>
                  <input className="input" id={`soil-${k}`} inputMode="decimal" value={fs[k]} aria-invalid={safetyValue(fs[k]) === null}
                    onChange={(e) => { created.current = null; setFs({ ...fs, [k]: e.target.value }); }} />
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {project === undefined && (projects.length > 0 || needProject) && (
          <label className="block text-sm">
            <span className="mb-1 block font-medium">{tr('প্রকল্প', 'Project')}</span>
            <select className="input" value={target} disabled={busy} onChange={(e) => { created.current = null; setTarget(e.target.value); }}>
              <option value="">{needProject ? tr('প্রকল্প বেছে নিন', 'Choose a project') : tr('কোনো প্রকল্প নয়', 'No project')}</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {typed(p.name)}</option>)}
            </select>
          </label>
        )}
        {needProject && !target ? null : target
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
