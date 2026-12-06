/** What the soil engineer must also record: borehole dates and seasons, which lab tests were done, and any exception, with its reason. */
import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { useApp } from '../context/App';
import { formatDate, parseNumber, today } from '../lib/format';
import type { Name } from '../lib/names';
import type { Finding, SoilReport } from '../soil/model';
import { Badge, Card, Dialog, Notice } from './ui';

export const LAB_STATUS_TESTS: Record<string, Name> = {
  ucs: ['চাপশক্তি (UCS)', 'Strength (UCS)'], consolidation: ['কনসোলিডেশন', 'Consolidation'], direct_shear: ['ডাইরেক্ট শিয়ার', 'Direct shear'],
  grain_size: ['দানার আকার', 'Grain size'], atterberg: ['অ্যাটারবার্গ সীমা', 'Atterberg limits'], specific_gravity: ['আপেক্ষিক গুরুত্ব', 'Specific gravity'],
};
export const LAB_STATUS: Record<string, Name> = { done: ['হয়েছে', 'Done'], not_done: ['হয়নি', 'Not done'], missing: ['তথ্য নেই', 'Missing'] };
export const SEASONS: Record<string, Name> = { dry: ['শুষ্ক মৌসুম', 'Dry season'], monsoon: ['বর্ষা', 'Monsoon'] };

export interface HoleRow { code: string; groundwater_m: number | null; drilled_on: string | null; season: string | null }
export type Details = Pick<SoilReport, 'id' | 'revision'> & {
  lab_status: Record<string, string>; groundwater_m: number | null; design_groundwater_m: number | null; groundwater_reason: string;
  fs_exception: number | null; fs_exception_reason: string; fs_exception_by: string; fs_sand: number | null; fs_clay: number | null;
};

/** The highest groundwater is the smallest depth below the ground. */
export const highestWater = (holes: HoleRow[]) => {
  const levels = holes.map((h) => h.groundwater_m).filter((x): x is number => x !== null);
  return levels.length ? Math.min(...levels) : null;
};

/** Problems in these details. `labs` lists the lab tests that have results. */
export function detailFindings(r: Details, holes: HoleRow[], labs: string[]): Finding[] {
  const out: Finding[] = [];
  const add = (id: string, level: Finding['level'], bn: string, en: string) => out.push({ id, level, text: [bn, en] });
  const undated = holes.filter((h) => !h.drilled_on || !h.season).map((h) => h.code);
  if (undated.length) add('hole-dates', 'check', `এই বোরহোলগুলোর বোরিংয়ের তারিখ বা মৌসুম নেই: ${undated.join(', ')}। বর্ষায় পানির স্তর ওপরে থাকে।`, `These boreholes have no boring date or season: ${undated.join(', ')}. Groundwater is higher in the monsoon.`);
  for (const [test, name] of Object.entries(LAB_STATUS_TESTS)) {
    const status = r.lab_status[test];
    const has = labs.includes(test);
    if (status === 'not_done' && has) add(`lab-${test}`, 'serious', `${name[0]}: কাজের তালিকায় "হয়নি", কিন্তু রিপোর্টে ফল আছে।`, `${name[1]}: the list of work says "not done", but the report has results.`);
    else if (status === 'done' && !has && test !== 'specific_gravity') add(`lab-${test}`, 'check', `${name[0]}: "হয়েছে" বলা আছে, কিন্তু কোনো ফল দেওয়া হয়নি।`, `${name[1]}: marked as done, but no results are entered.`);
    else if (!status || status === 'missing') add(`lab-${test}`, 'check', `${name[0]}: পরীক্ষাটি হয়েছে কি না জানা নেই।`, `${name[1]}: it is not known whether this test was done.`);
  }
  const high = highestWater(holes);
  if (r.design_groundwater_m !== null && high !== null && r.design_groundwater_m > high) {
    add('water-override', 'check', `নকশার পানির স্তর ${r.design_groundwater_m} মিটার ধরা হয়েছে, যা সবচেয়ে ওপরের মাপা স্তরের (${high} মিটার) চেয়ে নিচে। কারণ: ${r.groundwater_reason}`, `The design groundwater is ${r.design_groundwater_m} m, below the highest measured level (${high} m). Reason: ${r.groundwater_reason}`);
  }
  if (r.fs_exception !== null) {
    add('fs-exception', 'check', `বালির জন্য নিরাপত্তা গুণক ${r.fs_exception} ধরা হয়েছে (${r.fs_exception_by})। কারণ: ${r.fs_exception_reason}`, `A safety factor of ${r.fs_exception} is used for sand (${r.fs_exception_by}). Reason: ${r.fs_exception_reason}`);
  }
  return out;
}

export function SoilDetailsCard({ report, holes, labs, canEdit, onSaved }: { report: Details; holes: HoleRow[]; labs: string[]; canEdit: boolean; onSaved: () => void }) {
  const { tr, pair } = useApp();
  const [editing, setEditing] = useState(false);
  const high = highestWater(holes);
  return (
    <Card
      title={tr('বোরিং, ল্যাব পরীক্ষা ও প্রকৌশলীর সিদ্ধান্ত', 'Boring, lab tests and the engineer’s decisions')}
      action={canEdit && <button type="button" className="btn" onClick={() => setEditing(true)}><Pencil size={16} aria-hidden />{tr('বদলান', 'Edit')}</button>}
    >
      <div className="grid gap-5 text-sm lg:grid-cols-3">
        <div>
          <h3 className="mb-1 font-semibold">{tr('বোরিংয়ের তারিখ ও মৌসুম', 'Boring date and season')}</h3>
          <ul className="space-y-0.5">
            {holes.map((h) => <li key={h.code}><b className="font-medium">{h.code}</b>: {h.drilled_on ? formatDate(h.drilled_on) : <span className="text-warn">{tr('তারিখ নেই', 'No date')}</span>} · {h.season ? pair(SEASONS[h.season]) : <span className="text-warn">{tr('মৌসুম নেই', 'No season')}</span>}</li>)}
          </ul>
        </div>
        <div>
          <h3 className="mb-1 font-semibold">{tr('ল্যাব পরীক্ষা হয়েছে কি না', 'Were the lab tests done?')}</h3>
          <ul className="space-y-0.5">
            {Object.entries(LAB_STATUS_TESTS).map(([k, name]) => {
              const s = report.lab_status[k];
              return <li key={k} className="flex flex-wrap items-center gap-2">{pair(name)}: <Badge tone={s === 'done' ? 'good' : s === 'not_done' ? 'neutral' : 'warn'}>{pair(LAB_STATUS[s ?? 'missing'])}</Badge>{labs.includes(k) && <span className="text-xs text-muted">{tr('ফল দেওয়া আছে', 'results entered')}</span>}</li>;
            })}
          </ul>
        </div>
        <div className="space-y-3">
          <div>
            <h3 className="mb-1 font-semibold">{tr('নকশার পানির স্তর', 'Design groundwater')}</h3>
            <p>{tr('সবচেয়ে ওপরের মাপা স্তর', 'Highest measured')}: <b>{high === null ? '—' : tr(`মাটির ${high} মিটার নিচে`, `${high} m below ground`)}</b></p>
            {report.design_groundwater_m !== null
              ? <p>{tr('প্রকৌশলীর নেওয়া মান', 'Engineer’s value')}: <b>{report.design_groundwater_m} {tr('মিটার', 'm')}</b>. {tr('কারণ', 'Reason')}: {report.groundwater_reason}</p>
              : <p className="text-muted">{tr('প্রকৌশলী অন্য মান না দিলে সবচেয়ে ওপরের স্তরই ধরা হয়।', 'Unless the engineer records another value, the highest level is used.')}</p>}
          </div>
          <div>
            <h3 className="mb-1 font-semibold">{tr('বালিতে নিরাপত্তা গুণক', 'Safety factor in sand')}</h3>
            {report.fs_exception !== null
              ? <p><b>{report.fs_exception}</b> · {report.fs_exception_by}. {tr('কারণ', 'Reason')}: {report.fs_exception_reason}</p>
              : <p className="text-muted">{tr(`কোনো ব্যতিক্রম নেই, তাই পাইলের তলা বালিতে হলে ${Math.max(report.fs_sand ?? 0, report.fs_clay ?? 0) || '—'} ধরা হয়।`, `No exception, so ${Math.max(report.fs_sand ?? 0, report.fs_clay ?? 0) || '—'} is used when a pile tip is in sand.`)}</p>}
          </div>
        </div>
      </div>
      {editing && <DetailsDialog report={report} holes={holes} onClose={() => setEditing(false)} onSaved={onSaved} />}
    </Card>
  );
}

function DetailsDialog({ report, holes, onClose, onSaved }: { report: Details; holes: HoleRow[]; onClose: () => void; onSaved: () => void }) {
  const { backend, tr, pair, explain, notify } = useApp();
  const [labs, setLabs] = useState<Record<string, string>>({ ...report.lab_status });
  const [rows, setRows] = useState(holes.map((h) => ({ code: h.code, drilled_on: h.drilled_on ?? '', season: h.season ?? '' })));
  const [water, setWater] = useState(report.design_groundwater_m === null ? '' : String(report.design_groundwater_m));
  const [waterWhy, setWaterWhy] = useState(report.groundwater_reason);
  const [fs, setFs] = useState(report.fs_exception === null ? '' : String(report.fs_exception));
  const [fsWhy, setFsWhy] = useState(report.fs_exception_reason);
  const [fsBy, setFsBy] = useState(report.fs_exception_by);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const num = (s: string) => (s.trim() === '' ? null : parseNumber(s));
  async function save() {
    setBusy(true);
    setError(null);
    try {
      await backend.rpc('save_soil_details', {
        p_id: report.id, p_revision: report.revision, p_details: {
          lab_status: Object.fromEntries(Object.entries(labs).filter(([, v]) => v)),
          design_groundwater_m: num(water), groundwater_reason: waterWhy, fs_exception: num(fs), fs_exception_reason: fsWhy, fs_exception_by: fsBy,
          boreholes: rows.map((r) => ({ code: r.code, drilled_on: r.drilled_on || null, season: r.season || null })),
        },
      });
      notify(tr('সেভ হয়েছে।', 'Saved.'));
      onSaved();
      onClose();
    } catch (e) {
      setError(explain(e));
      setBusy(false);
    }
  }
  return (
    <Dialog title={tr('বোরিং, ল্যাব পরীক্ষা ও প্রকৌশলীর সিদ্ধান্ত', 'Boring, lab tests and the engineer’s decisions')} onClose={onClose}>
      <form noValidate className="space-y-5 text-sm" onSubmit={(e) => { e.preventDefault(); if (!busy) void save(); }}>
        <fieldset>
          <legend className="mb-2 font-semibold">{tr('বোরিংয়ের তারিখ ও মৌসুম', 'Boring date and season')}</legend>
          <div className="space-y-2">
            {rows.map((r, n) => (
              <div key={r.code} className="grid grid-cols-[4rem_1fr_1fr] items-center gap-2">
                <b>{r.code}</b>
                <input className="input" type="date" max={today()} aria-label={tr(`${r.code}: বোরিংয়ের তারিখ`, `${r.code}: boring date`)} value={r.drilled_on} onChange={(e) => setRows(rows.map((x, i) => (i === n ? { ...x, drilled_on: e.target.value } : x)))} />
                <select className="input" aria-label={tr(`${r.code}: মৌসুম`, `${r.code}: season`)} value={r.season} onChange={(e) => setRows(rows.map((x, i) => (i === n ? { ...x, season: e.target.value } : x)))}>
                  <option value="">{tr('জানা নেই', 'Not known')}</option>
                  {Object.entries(SEASONS).map(([k, v]) => <option key={k} value={k}>{pair(v)}</option>)}
                </select>
              </div>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-2 font-semibold">{tr('ল্যাব পরীক্ষা হয়েছে কি না (রিপোর্টের কাজের তালিকা দেখে)', 'Were the lab tests done? (from the report’s list of work)')}</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {Object.entries(LAB_STATUS_TESTS).map(([k, name]) => (
              <label key={k} className="grid gap-1">{pair(name)}
                <select className="input" value={labs[k] ?? ''} onChange={(e) => setLabs({ ...labs, [k]: e.target.value })}>
                  <option value="">{tr('বেছে নিন', 'Choose')}</option>
                  {Object.entries(LAB_STATUS).map(([s, v]) => <option key={s} value={s}>{pair(v)}</option>)}
                </select>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="mb-1 font-semibold">{tr('প্রকৌশলীর নেওয়া পানির স্তর (ঐচ্ছিক)', 'Engineer’s groundwater level (optional)')}</legend>
          <label className="grid gap-1">{tr('মাটির কত মিটার নিচে', 'Metres below ground')}<input className="input" inputMode="decimal" value={water} onChange={(e) => setWater(e.target.value)} /></label>
          <label className="grid gap-1">{tr('কারণ (লিখিত সিদ্ধান্ত থেকে)', 'Reason (from the written decision)')}<textarea className="input" rows={2} maxLength={500} value={waterWhy} onChange={(e) => setWaterWhy(e.target.value)} /></label>
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="mb-1 font-semibold">{tr('বালিতে নিরাপত্তা গুণকের ব্যতিক্রম (ঐচ্ছিক)', 'Exception to the safety factor in sand (optional)')}</legend>
          <Notice tone="warn">{tr('শুধু প্রকৌশলীর সই করা লিখিত সিদ্ধান্ত থাকলে দিন। এটি সব পাইল যাচাইয়ে ব্যবহার হবে।', 'Enter this only with the engineer’s signed written decision. It is used in every pile check.')}</Notice>
          <label className="grid gap-1">{tr('নিরাপত্তা গুণক', 'Safety factor')}<input className="input" inputMode="decimal" value={fs} onChange={(e) => setFs(e.target.value)} /></label>
          <label className="grid gap-1">{tr('প্রকৌশলীর নাম ও লাইসেন্স নম্বর', 'Engineer’s name and licence number')}<input className="input" maxLength={200} value={fsBy} onChange={(e) => setFsBy(e.target.value)} /></label>
          <label className="grid gap-1">{tr('কারণ', 'Reason')}<textarea className="input" rows={2} maxLength={500} value={fsWhy} onChange={(e) => setFsWhy(e.target.value)} /></label>
        </fieldset>
        <p className="text-xs text-muted">{tr('ফোন, NID বা ব্যাংকের নম্বর লিখবেন না।', 'Do not enter phone, NID or bank numbers.')}</p>
        {error && <Notice tone="bad" role="alert">{error}</Notice>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>{tr('বাতিল', 'Cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{tr('সেভ করুন', 'Save')}</button>
        </div>
      </form>
    </Dialog>
  );
}
