import { BackendError } from '../backend/types';
import { onUserChange } from '../lib/memory';
import SoilUpload from '../components/SoilUpload';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Check, ChevronDown, Copy, FileSpreadsheet, Info, Printer, RefreshCw, RotateCcw, Save, Upload, FileText } from 'lucide-react';
import { useApp, useData } from '../context/App';
import {
  BORING_SPACING, bricksFromSize, bricksPerM3, calculateEstimate, openingsFromRooms, LARGE_BUILDING_FLOORS, scheduleWarnings, soilGuidance, syncDepths,
  wallFromRooms, workingToCalendarDays,
  type CostPart, type Inputs, type Result, type ScheduleWarning, type SoilWarning,
} from '../estimator/calc';
import { MAX_FLOORS, PART_NAMES, PartCost, PartPicker } from '../components/CostPart';
import { FIELD_BY_KEY, FIELDS, SECTIONS, SOURCES, unitName, type InputField, type Text } from '../estimator/fields';
import { checkInputs, parseInputs, requiredInfo, same, type DefaultRow, type InfoItem } from '../estimator/inputs';
import { loadCapacity, strictIssues, type Capacity } from '../estimator/strict';
import { costName, elementIds, ELEMENTS, inputText, materialIds, MATERIALS, NOT_INCLUDED, resultRows, TASKS, wholeCost, wholeMoney } from '../estimator/tables';
import type { Estimate, Project } from '../lib/models';
import type { GateSign } from '../lib/build';
import { downloadCsv, formatDate, formatNumber, today } from '../lib/format';
import type { SoilReport } from '../soil/model';
import EstimateReport from '../components/EstimateReport';
import RatesDialog from '../components/RatesDialog';
import PilingEstimate from '../components/PilingEstimate';
import MaterialsByPart from '../components/MaterialsByPart';
import PreliminaryDesign from '../components/PreliminaryDesign';
import CostChart from '../components/CostChart';
import { PILE_LENGTHS, PILE_SIZES, PileOptions, RateSources, SoilFacts, StrictCheck, type RateRow, type ReportSummary } from '../components/StrictCheck';
import { planFromReport } from '../estimator/design';
import { ActionButton, Badge, Card, Dialog, FormDialog, Notice, PageHeader, Ready, TableScroll } from '../components/ui';
import { StatusBadge } from './Config';

/** Unsaved work, kept while the app is open so that visiting another page does not lose it. */
interface Draft { raw: Inputs; confirmed: Inputs; name: string; project: string; soil: string }
const drafts = new Map<string, Partial<Draft>>();
onUserChange(() => drafts.clear());

export default function EstimatePage() {
  const { id = 'new' } = useParams();
  const { me, tr } = useApp();
  const result = useData(`estimate-${id}`, async (b) => {
    const [defaults, projects, reports, rows] = await Promise.all([
      b.rpc<DefaultRow[]>('estimate_defaults'), b.select<Project>('projects', { order: 'code' }),
      b.select<SoilReport>('soil_reports', { eq: { archived: false }, order: 'ref_no' }),
      id === 'new' ? [] : b.select<Estimate>('estimates', { eq: { id, archived: false } }),
    ]);
    return { defaults: Object.fromEntries(defaults.map((d) => [d.key, d])), projects, reports, saved: rows[0] as Estimate | undefined };
  });
  return (
    <Ready result={result}>
      {({ defaults, projects, reports, saved }) => (id !== 'new' && !saved
        ? <Notice tone="warn">{tr('এস্টিমেটটি নেই, বা আপনার দেখার অনুমতি নেই।', 'This estimate does not exist, or you do not have access to it.')}</Notice>
        : <Editor key={id} draftKey={`${me!.id}:${id}`} saved={saved ?? null} defaults={defaults} projects={projects} reports={reports} />)}
    </Ready>
  );
}

/** Opens the part of the form that holds an input, then moves to it. */
function goTo(field: { key: string; section: string }) {
  const section = document.getElementById(`part-${field.section}`) as HTMLDetailsElement | null;
  if (section) section.open = true;
  const input = document.getElementById(`est-${field.key}`) ?? section?.querySelector('input');
  input?.scrollIntoView({ block: 'center' });
  input?.focus({ preventScroll: true });
}

function Editor({ draftKey, saved: loaded, defaults, projects, reports }: {
  draftKey: string; saved: Estimate | null; defaults: Record<string, DefaultRow>; projects: Project[]; reports: SoilReport[];
}) {
  const { me, backend, explain, notify, refresh, tr, lang, typed } = useApp();
  const navigate = useNavigate();
  // The editor keeps its own copy of the saved version, so a reload cannot change the numbers while you type.
  const [saved, setSaved] = useState(loaded);
  const [draft, setDraft] = useState<Partial<Draft>>(() => drafts.get(draftKey) ?? {});
  const [copyFallback, setCopyFallback] = useState<string | null>(null);
  const [asking, setAsking] = useState<'discard' | 'rates' | 'soil' | 'prices' | 'percents' | null>(null);

  const base = useMemo<Inputs>(() => {
    const standard = Object.fromEntries(FIELDS.map((f) => [f.key, defaults[f.key] ? defaults[f.key].value : f.value]));
    standard.boreDepths = syncDepths(standard.boreDepths, standard.boreholes);
    return { ...standard, ...saved?.inputs };
  }, [defaults, saved]);
  const raw = useMemo<Inputs>(() => ({ ...base, ...draft.raw }), [base, draft.raw]);
  const name = draft.name ?? saved?.name ?? '';
  const project = draft.project ?? saved?.project_id ?? '';
  const soil = draft.soil ?? saved?.soil_report_id ?? '';
  const confirmed = useMemo<Inputs>(() => draft.confirmed ?? saved?.confirmed ?? {}, [draft.confirmed, saved]);
  const dirty = Object.keys(draft).length > 0;
  // With a project, its reports. Without one, the estimate owner's own reports, because each report is for one site.
  const owner = saved?.created_by ?? me!.id;
  // No list of reports to choose from. With a project, its latest report is used. Without one, only the report uploaded
  // for this estimate: it belongs to this estimate alone (the database checks this too).
  const projectReport = (id: string) => reports.filter((r) => r.project_id === id).sort((a, b) => b.ref_no.localeCompare(a.ref_no))[0];
  // The database checks this again. Nobody can add a report to someone else's estimate that its owner could not see.
  const canUpload = !backend.viewing && (project ? me!.role === 'super_admin' || me!.role === 'staff' : owner === me!.id);

  const parsed = useMemo(() => parseInputs(raw), [raw]);
  const errors = useMemo(() => checkInputs(parsed, defaults), [parsed, defaults]);
  const valid = Object.keys(errors).length === 0;
  // While a value is wrong, keep showing the last correct result.
  const lastValid = useRef(base);
  if (valid) lastValid.current = parsed;
  const inputs = lastValid.current;
  const result = useMemo(() => calculateEstimate(inputs), [inputs]);
  const info = useMemo(() => requiredInfo(inputs, confirmed, defaults), [inputs, confirmed, defaults]);

  const check = useData(
    soil ? `pile-${soil}-${inputs.pileType}-${inputs.pileDia}-${inputs.pileLength}` : null,
    (b): Promise<Capacity | null> => loadCapacity(b, soil, inputs),
  );
  const capacity = check.data ?? null;
  // Borehole details come only from the selected report.
  const summary = useData(soil ? `soil-summary-${soil}` : null, async (b): Promise<ReportSummary> => ({
    boreholes: await b.select<ReportSummary['boreholes'][number]>('boreholes', { eq: { report_id: soil }, order: 'code' }),
    ...await (async () => {
      const [r] = await b.select<SoilReport & { design_groundwater_m: number | null; groundwater_reason: string }>('soil_reports', { eq: { id: soil } });
      return { groundwater: r?.groundwater_m ?? null, design: r?.design_groundwater_m == null ? null : { value: r.design_groundwater_m, reason: r.groundwater_reason } };
    })(),
  })).data ?? null;
  // The pile design signed at step 6 of the project, if the user can see it.
  const design = useData(project ? `structure-${project}` : null, async (b) => (await b.select<GateSign>('build_gate_signs', { eq: { project_id: project, gate: 'structure' } }))[0]?.design ?? null).data ?? null;
  const designMatches = design !== null && inputs.pileCount === design.pile_count && inputs.pileType === design.pile_type
    && Math.abs(inputs.pileDia - design.diameter_m) < 0.001 && Math.abs(inputs.pileLength - design.length_m) < 0.01;
  // Choosing a soil report sets the foundation from it: the lowest-cost bored pile size the report covers, the piles under
  // each column, the pile caps and the column size. A design signed at step 6 of the project always comes first.
  const [planFor, setPlanFor] = useState<string | null>(null);
  // The foundation values when the report was chosen. If the user changes one before the report's values arrive, theirs are kept.
  const PLAN_KEYS = ['pileType', 'pileShape', 'pileDia', 'pileLength', 'pileCount', 'capConcrete', 'columnCount', 'columnWidth', 'columnDepth'];
  const planBase = useRef('');
  const foundationNow = JSON.stringify(PLAN_KEYS.map((k) => raw[k]));
  const sizes = PILE_LENGTHS.flatMap(([, pileLength]) => PILE_SIZES.map(([, pileDia]) => ({ pileDia, pileLength })));
  const plan = useData(planFor ? `soil-plan-${planFor}` : null, (b) => Promise.all(sizes.map(async (s) => ({
    ...s, capacity: await loadCapacity(b, planFor!, { ...inputs, pileType: 'bored', ...s }),
  }))));
  useEffect(() => {
    if (!planFor || !plan.data) return;
    setPlanFor(null);
    if (design || foundationNow !== planBase.current) return;
    const best = planFromReport(inputs, plan.data);
    if (!best) {
      notify(tr('এই রিপোর্টে কোনো বোরড পাইলের মাপের পুরো মান নেই, তাই পাইল বসানো যায়নি। রিপোর্টটি খুলে দেখুন।', 'The report has no complete values for any bored pile size, so the piles could not be set. Open the report to check it.'), 'bad');
      return;
    }
    changeInputs(best.patch);
    notify(tr(`মাটির রিপোর্ট থেকে বসানো হয়েছে: ${best.patch.pileCount}টি পাইল (${Math.round(best.patch.pileDia * 1000)} মিমি × ${best.patch.pileLength} মিটার), পাইল ক্যাপ ও কলামের মাপ।`,
      `Set from the soil report: ${best.patch.pileCount} piles (${Math.round(best.patch.pileDia * 1000)} mm × ${best.patch.pileLength} m), the pile caps and the column size.`));
  // Runs once when the report's values arrive.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planFor, plan.data]);
  const chooseSoil = (id: string) => { setDraft((d) => ({ ...d, soil: id })); planBase.current = foundationNow; setPlanFor(id || null); };
  const issues = useMemo(
    () => strictIssues({ inputs, result, capacity, hasReport: Boolean(soil), info, defaults, today: today(), confirmed }),
    [inputs, result, capacity, soil, info, defaults, confirmed],
  );

  useEffect(() => {
    if (dirty) drafts.set(draftKey, draft);
    else drafts.delete(draftKey);
  }, [dirty, draft, draftKey]);
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  /** Keeps only real changes, so typing a value back clears "not saved". */
  function changeInputs(patch: Inputs) {
    setDraft((old) => {
      const next = { ...old.raw, ...patch };
      const values = parseInputs({ ...base, ...next });
      const kept = Object.fromEntries(Object.entries(next).filter(([k]) => !same(values[k], base[k]) || Number.isNaN(values[k])));
      const { raw: _, ...rest } = old;
      return Object.keys(kept).length ? { ...rest, raw: kept } : rest;
    });
  }
  const changeInput = (key: string, value: Inputs[string]) => changeInputs({ [key]: value });
  // Which part of the building to price. Only a view: it is not saved with the estimate.
  const [part, setPart] = useState<CostPart>('building');
  const [built, setBuilt] = useState(1);
  function choosePart(p: CostPart) {
    setPart(p);
    if (p !== 'addFloors') return;
    // The number of floors is the total when the work is finished, so there must be at least one new floor.
    const b = Math.min(Math.max(1, built), MAX_FLOORS - 1);
    setBuilt(b);
    if (!(inputs.floors > b)) changeInputs({ floors: b + 1 });
  }
  function changeBuilt(b: number) {
    const adding = Math.max(1, inputs.floors - built);
    setBuilt(b);
    changeInputs({ floors: Math.min(MAX_FLOORS, b + adding) });
  }

  async function save() {
    if (!valid) {
      const field = FIELD_BY_KEY[Object.keys(errors)[0]];
      notify(`${field.label[lang]}: ${errors[field.key][lang]}`, 'bad');
      goTo(field);
      return;
    }
    try {
      const id = await backend.rpc<string>('save_estimate', {
        p_id: saved?.id ?? null, p_revision: saved?.revision ?? null, p_name: name, p_project: project || null,
        p_inputs: parsed, p_confirmed: confirmed, p_soil_report: soil || null,
      });
      drafts.delete(draftKey);
      notify(tr('এস্টিমেট সেভ হয়েছে।', 'Estimate saved.'));
      if (!saved) {
        setDraft({});
        refresh();
        navigate(`/estimates/${id}`, { replace: true });
        return;
      }
      const [row] = await backend.select<Estimate>('estimates', { eq: { id } });
      setSaved(row);
      setDraft({});
      refresh();
    } catch (e) {
      notify(explain(e, Object.fromEntries(FIELDS.map((f) => [f.key, f.label[lang]]))), 'bad');
      if (!name.trim()) document.getElementById('est-name')?.focus();
    }
  }

  const title = name.trim() || tr('নতুন এস্টিমেট', 'New estimate');
  async function copy() {
    const text = resultRows(title, result, inputs, lang, false, issues).map((r) => r.join('\t')).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      notify(tr('টেবিল কপি হয়েছে।', 'Table copied.'));
    } catch {
      setCopyFallback(text);
    }
  }

  const designPending = info.some((x) => x.field.design);
  const confirm = (values: Inputs) => setDraft((d) => ({ ...d, confirmed: { ...confirmed, ...values } }));
  const onRates = me!.role === 'super_admin' && !backend.viewing ? () => setAsking('prices') : undefined;
  const reportName = (r: SoilReport) => [r.ref_no, lang === 'en' ? r.title_en || r.title : r.title, !r.project_id && r.site_name].filter(Boolean).join(' · ');
  const uploadButton = canUpload && (
    <button type="button" className="btn btn-primary" onClick={() => setAsking('soil')}>
      <Upload size={16} aria-hidden />{soil ? tr('নতুন রিপোর্ট আপলোড', 'Upload a new report') : tr('মাটির রিপোর্ট আপলোড', 'Upload soil report')}
    </button>
  );
  const shownTitle = saved || name.trim() ? title : tr(`${inputs.floors} তলা ভবনের এস্টিমেট`, `${inputs.floors}-floor building estimate`);
  const linkedProject = projects.find((p) => p.id === project);
  const linkedReport = reports.find((r) => r.id === soil);
  const rates = FIELDS.filter((f) => /^rate/.test(f.key) || f.key === 'labourPct').map((f): RateRow => {
    const d = defaults[f.key];
    return {
      key: f.key, name: f.label[lang], unit: unitName(f.unit, lang), status: d?.status ?? 'default',
      source: (lang === 'bn' ? d?.source_bn : d?.source_en) ?? '', date: d?.price_date ?? null, own: !same(inputs[f.key], d?.value),
    };
  });
  return (
    <>
    <EstimateReport
      title={part === 'building' ? shownTitle : `${tr(PART_NAMES[part][0], PART_NAMES[part][1])} · ${shownTitle}`} refNo={saved?.ref_no ?? ''} saved={Boolean(saved) && !dirty} valid={valid} inputs={inputs} result={result}
      issues={issues} info={info} capacity={capacity} part={part} built={built}
      project={linkedProject ? `${linkedProject.code} · ${typed(linkedProject.name)}` : ''}
      soil={linkedReport ? `${tr('মাটির রিপোর্ট', 'Soil report')} ${linkedReport.ref_no}` : soil ? tr('যুক্ত মাটির রিপোর্টটি দেখা যাচ্ছে না', 'The linked soil report is not available') : ''}
    />
    <div className="no-print space-y-5">
      <Link to="/estimates" className="no-print inline-flex min-h-9 items-center gap-1.5 text-sm text-accent hover:underline">
        <ArrowLeft size={16} aria-hidden />{tr('সব এস্টিমেট', 'All estimates')}
      </Link>
      <PageHeader
        title={shownTitle}
        subtitle={dirty ? tr('পরিবর্তন এখনো সেভ হয়নি', 'Changes are not saved yet') : saved?.ref_no}
      >
        <button type="button" className="btn" disabled={!valid} onClick={copy}><Copy size={16} aria-hidden />{tr('কপি', 'Copy')}</button>
        <button type="button" className="btn" disabled={!valid} onClick={() => downloadCsv(resultRows(title, result, inputs, lang, true, issues), 'estimate')}><FileSpreadsheet size={16} aria-hidden />CSV</button>
        <button type="button" className="btn" disabled={!valid} onClick={() => window.print()}><Printer size={16} aria-hidden />{tr('প্রিন্ট', 'Print')}</button>
        {dirty && <button type="button" className="btn" onClick={() => setAsking('discard')}><RotateCcw size={16} aria-hidden />{tr('পরিবর্তন বাদ দিন', 'Discard')}</button>}
        <ActionButton className="btn btn-primary" disabled={!dirty && Boolean(saved)} onClick={save}><Save size={16} aria-hidden />{tr('সেভ করুন', 'Save')}</ActionButton>
      </PageHeader>

      <Notice tone="warn">
        <b className="font-semibold">{tr('এটি আনুমানিক হিসাব। নির্মাণের আগে লাইসেন্সপ্রাপ্ত কাঠামো প্রকৌশলী দিয়ে যাচাই করুন।', 'This is a rough estimate. Verify it with a licensed structural engineer before construction.')}</b>
        {designPending && <p className="mt-1">{tr('পাইল ও ফাউন্ডেশনের কিছু মান এখনো ডিফল্ট। এগুলো অবশ্যই কাঠামো প্রকৌশলীর নকশা থেকে নিতে হবে।', 'Some pile and foundation values are still defaults. They must come from the structural engineer’s design.')}</p>}
        {inputs.floors > 1 && <p className="mt-1">{tr('একাধিক তলা হলে পাইল, পাইল ক্যাপ, কলাম ও বিমের মাপ বদলাতে পারে। অ্যাপ এসব মাপ নিজে ঠিক করে না।', 'With more than one floor, the piles, pile caps, columns and beams may need other sizes. The app does not work these out.')}</p>}
      </Notice>

      <Card className="no-print">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="est-name" className="mb-1 block text-sm font-medium">{tr('এস্টিমেটের নাম', 'Estimate name')}<span className="text-bad" aria-hidden> *</span></label>
            <input id="est-name" className="input" maxLength={120} value={name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} />
          </div>
          <div>
            <label htmlFor="est-project" className="mb-1 block text-sm font-medium">{tr('প্রকল্প (ঐচ্ছিক)', 'Project (optional)')}</label>
            <select id="est-project" className="input" value={project} onChange={(e) => { const id = e.target.value; setDraft((d) => ({ ...d, project: id })); chooseSoil(id ? projectReport(id)?.id ?? '' : ''); }}>
              <option value="">{tr('কোনো প্রকল্প নয়', 'No project')}</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {typed(p.name)}</option>)}
            </select>
          </div>
          <div className="sm:col-span-2">
            <p className="mb-1 block text-sm font-medium">{tr('মাটির রিপোর্ট', 'Soil report')}</p>
            <div className="flex flex-wrap gap-2">
              <p id="est-soil" className="input flex min-w-0 flex-1 basis-60 items-center">
                {linkedReport ? reportName(linkedReport) : soil ? tr('যুক্ত রিপোর্টটি দেখা যাচ্ছে না', 'The linked report is not available') : tr('এখনো আপলোড হয়নি', 'Not uploaded yet')}
              </p>
              {uploadButton}
              {soil && <Link to={`/soil/${soil}`} className="btn"><FileText size={16} aria-hidden />{tr('রিপোর্ট দেখুন', 'Open report')}</Link>}
            </div>
            <p className="mt-1 text-xs text-muted">
              {project
                ? tr('এই প্রকল্পের মাটির রিপোর্ট নিজে থেকে যুক্ত হয়। রিপোর্টটি শুধু এই প্রকল্পের।', 'The project’s soil report is used. It belongs to this project only.')
                : tr('এই জমির রিপোর্ট আপলোড করুন। এটি শুধু এই এস্টিমেটের থাকবে, অন্য কোনো এস্টিমেটে দেখাবে না।', 'Upload the report for this site. It stays with this estimate only and is not shown in any other.')}
            </p>
          </div>
        </div>
      </Card>

      <PreliminaryDesign inputs={inputs} result={result} capacity={capacity} onUse={changeInputs} />

      <PilingEstimate inputs={inputs} result={result} />

      <MaterialsByPart inputs={inputs} result={result} />

      <StrictCheck issues={issues} inputs={inputs} result={result} capacity={capacity} report={soil} goTo={goTo}
        limits={defaults} onRates={onRates}
        onFix={(key, value) => {
          changeInput(key, value);
          if (key === 'rateSand') confirm({ [key]: value }); // the supplier's price has just been entered
        }}
        onConfirm={(key) => confirm({ [key]: inputs[key] })}
        chooseReport={uploadButton}
      />

      <RequiredInfo
        items={info}
        inputs={inputs} onConfirm={(keys) => confirm(Object.fromEntries(keys.map((key) => [key, inputs[key]])))}
        canConfirm={(key) => valid && !errors[key]}
      />

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <section className="min-w-0 space-y-3" aria-label={tr('মান দিন', 'Enter values')}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">{tr('মান দিন', 'Enter values')}</h2>
            <button type="button" className="btn" onClick={() => setAsking('rates')}><RefreshCw size={16} aria-hidden />{tr('এখনকার দর বসান', 'Use current rates')}</button>
          </div>
          {SECTIONS.map((s, n) => (
            <Part key={s.id} id={s.id} title={s.name[lang]} note={s.note?.[lang]} open={n === 0} problems={s.fields.filter((f) => errors[f.key]).length}>
              <div className="grid gap-4 sm:grid-cols-2">
                {s.fields.filter((f) => !f.hidden).map((f) => (
                  <InputBox
                    key={f.key} field={f} value={raw[f.key]} error={errors[f.key]} source={defaults[f.key]} isDefault={same(parsed[f.key], defaults[f.key]?.value)} onChange={(v) => changeInput(f.key, v)}
                    placeholder={f.key === 'openingArea' ? tr(`অটো: ${formatNumber(openingsFromRooms(inputs))}`, `Auto: ${formatNumber(openingsFromRooms(inputs))}`) : undefined}
                  />
                ))}
              </div>
              {s.id === 'soil' && <SoilHelp inputs={inputs} summary={summary} />}
              {s.id === 'piling' && (
                <>
                  {design && (
                    <Notice tone={designMatches ? 'good' : 'warn'} className="mt-4">
                      {tr(`প্রকল্পের কাঠামোর নকশা (6 নম্বর ধাপে সই করা): ${design.pile_count}টি ${design.pile_type === 'bored' ? 'বোরড' : 'প্রিকাস্ট'} পাইল, ব্যাস ${design.diameter_m} মিটার, দৈর্ঘ্য ${design.length_m} মিটার। লোড টেস্ট ${design.load_test === 'required' ? 'লাগবে' : 'লাগবে না'}।`,
                        `The project’s structural design (signed at step 6): ${design.pile_count} ${design.pile_type} piles, ${design.diameter_m} m wide and ${design.length_m} m long. Load test ${design.load_test === 'required' ? 'needed' : 'not needed'}.`)}
                      {!designMatches && (
                        <button type="button" className="btn btn-primary mt-2 flex" onClick={() => {
                          const values = { pileCount: design.pile_count, pileType: design.pile_type, pileDia: design.diameter_m, pileLength: design.length_m, ...(design.pile_type === 'bored' ? { pileShape: 'round' } : {}) };
                          changeInputs(values);
                          confirm(values);
                        }}>{tr('নকশার মান বসান', 'Use the design values')}</button>
                      )}
                    </Notice>
                  )}
                  <p className="mt-4 flex flex-wrap items-center gap-2 text-sm">{designPending
                    ? <Badge tone="bad">{tr('নিশ্চিত নয়: কাঠামোর নকশা থেকে নিন', 'Not confirmed: from the structural design')}</Badge>
                    : <Badge tone="good">{tr('নকশার সাথে মেলানো হয়েছে বলে চিহ্নিত', 'Marked as checked against the design')}</Badge>}</p>
                  <PileOptions report={soil} inputs={inputs} result={result} onChoose={changeInputs} />
                </>
              )}
              {s.id === 'walls' && (
                <Notice className="mt-4">
                  {inputs.autoWall
                    ? tr(`রুম থেকে হিসাব চালু: প্রতি তলায় ${formatNumber(result.volumes.wallLength)} মিটার দেয়াল ধরা হয়েছে। ওপরে দেওয়া মোট ${formatNumber(inputs.wallLength)} মিটার ব্যবহার হচ্ছে না।`,
                      `Using the rooms: ${formatNumber(result.volumes.wallLength)} m of wall on each floor. The total of ${formatNumber(inputs.wallLength)} m entered above is not used.`)
                    : tr(`আপনার দেওয়া মোট চালু: প্রতি তলায় ${formatNumber(result.volumes.wallLength)} মিটার। রুমের হিসাব (${formatNumber(wallFromRooms(inputs))} মিটার) ব্যবহার হচ্ছে না।`,
                      `Using the total entered: ${formatNumber(result.volumes.wallLength)} m on each floor. The length from the rooms (${formatNumber(wallFromRooms(inputs))} m) is not used.`)}
                  {' '}{inputs.openingArea === null
                    ? tr(`দরজা-জানালা ঘর থেকে অনুমান: প্রতি তলায় ${formatNumber(openingsFromRooms(inputs))} বর্গমিটার বাদ গেছে (প্রতি ফ্ল্যাটে মূল দরজা, ${inputs.bedrooms}টি শোবার ঘর, ${inputs.washrooms}টি বাথরুম, ${inputs.kitchens}টি রান্নাঘর ও ${inputs.balconies}টি বারান্দার দরজা-জানালা)। নিজের মান দিতে "দরজা-জানালার আয়তন" ঘরে লিখুন।`,
                      `Doors and windows assumed from the rooms: ${formatNumber(openingsFromRooms(inputs))} m² taken off each floor (each flat's main door, and the doors and windows of ${inputs.bedrooms} bedrooms, ${inputs.washrooms} washrooms, ${inputs.kitchens} kitchen(s) and ${inputs.balconies} balconies). To use your own, type it in "Door and window area".`)
                    : tr(`দরজা-জানালা: প্রতি তলায় ${formatNumber(inputs.openingArea)} বর্গমিটার বাদ গেছে।`, `Doors and windows: ${formatNumber(inputs.openingArea)} m² taken off each floor.`)}
                  {' '}{inputs.bricksPerM3 === null
                    ? tr(`ইটের মাপ ও জোড় থেকে প্রতি ঘনমিটারে ${formatNumber(Math.round(bricksPerM3(inputs)))}টি ইট।`, `From the brick size and joint: ${formatNumber(Math.round(bricksPerM3(inputs)))} bricks per m³.`)
                    : tr(`নিজে দেওয়া সংখ্যা: প্রতি ঘনমিটারে ${formatNumber(inputs.bricksPerM3)}টি ইট। মাপ অনুযায়ী ${formatNumber(Math.round(bricksFromSize(inputs)))}টি।`,
                      `Your own number: ${formatNumber(inputs.bricksPerM3)} bricks per m³. The brick size gives ${formatNumber(Math.round(bricksFromSize(inputs)))}.`)}
                </Notice>
              )}
            </Part>
          ))}
        </section>
        <section className="min-w-0 space-y-4" aria-label={tr('ফলাফল', 'Results')}>
          <h2 className="text-lg font-semibold">{tr('ফলাফল', 'Results')}</h2>
          {!valid && <Notice tone="bad" role="alert">{tr('কিছু মান ঠিক নেই, তাই শেষ সঠিক হিসাবটি দেখানো হচ্ছে।', 'Some values are not valid, so the last correct result is shown.')}</Notice>}
          <div className={valid ? '' : 'opacity-60'}><Results result={result} inputs={inputs} pilesConfirmed={!designPending} onPercents={() => setAsking('percents')}
            part={part} built={built} onPart={choosePart} onBuilt={changeBuilt} onNewFloors={(n) => changeInputs({ floors: built + n })} /></div>
          {me!.role === 'super_admin' && <RateSources inputs={inputs} rates={rates} onRates={onRates} />}
        </section>
      </div>

      {asking === 'soil' && (
        <SoilUpload
          project={project} projects={projects} onClose={() => setAsking(null)}
          onDone={(report) => { chooseSoil(report); setAsking(null); }}
        />
      )}
      {asking === 'percents' && (
        <FormDialog
          title={tr('এই এস্টিমেটের শতাংশ', 'Percentages for this estimate')} onClose={() => setAsking(null)}
          success={tr('বদলেছে। রাখতে চাইলে সেভ করুন।', 'Changed. Save to keep it.')}
          initial={{ waste: String(inputs.waste), labour: String(inputs.labourPct) }}
          fields={[
            { name: 'waste', label: tr('মালামালে অপচয় (%)', 'Waste on materials (%)'), type: 'number', required: true, hint: tr('0 থেকে 20', '0 to 20') },
            { name: 'labour', label: tr('শ্রমিক ও অন্যান্য খরচ (%)', 'Labour and other costs (%)'), type: 'number', required: true, hint: tr('মালামালের খরচের ওপর, 0 থেকে 100', 'On the cost of materials, 0 to 100') },
          ]}
          onSave={async (v) => {
            const next = parseInputs({ ...inputs, waste: v.waste, labourPct: v.labour });
            const problem = checkInputs(next, defaults);
            if (problem.waste || problem.labourPct || next.waste === null || next.labourPct === null) throw new BackendError('invalid_value');
            changeInputs({ waste: next.waste, labourPct: next.labourPct });
          }}
        />
      )}
      {asking === 'prices' && (
        <RatesDialog
          onClose={() => setAsking(null)}
          onSaved={async () => {
            const rows = await backend.rpc<DefaultRow[]>('estimate_defaults');
            changeInputs(Object.fromEntries(rows.filter((d) => !d.editable && (/^rate/.test(d.key) || d.key === 'labourPct')).map((d) => [d.key, d.value])));
          }}
        />
      )}
      {asking === 'discard' && (
        <FormDialog
          title={tr('পরিবর্তন বাদ দিন', 'Discard changes')} danger saveLabel={tr('বাদ দিন', 'Discard')} success={tr('পরিবর্তন বাদ দেওয়া হয়েছে।', 'Changes discarded.')}
          fields={[]} onClose={() => setAsking(null)} onSave={async () => setDraft({})}
        >
          <p className="text-sm">{tr('সেভ না করা সব পরিবর্তন মুছে যাবে।', 'All unsaved changes will be lost.')}</p>
        </FormDialog>
      )}
      {asking === 'rates' && (
        <FormDialog
          title={tr('এখনকার দর বসান', 'Use current rates')} saveLabel={tr('বসান', 'Use them')} success={tr('দর বসানো হয়েছে। রাখতে চাইলে সেভ করুন।', 'Rates updated. Save to keep them.')}
          fields={[]} onClose={() => setAsking(null)}
          onSave={async () => changeInputs(Object.fromEntries(Object.values(defaults).filter((d) => !d.editable).map((d) => [d.key, d.value])))}
        >
          <p className="text-sm">{tr('সেটিংসের এখনকার মালামালের দর, শ্রমিক খরচের হার ও শ্রমিক দলের মান এখানে বসবে। পাইলিং কাজের দর বদলাবে না।', 'This uses the current material rates, labour percentage and crews from Settings. Piling work rates do not change.')}</p>
        </FormDialog>
      )}
      {copyFallback && (
        <Dialog title={tr('টেবিল কপি করুন', 'Copy the table')} onClose={() => setCopyFallback(null)}>
          <p className="mb-2 text-sm">{tr('ব্রাউজার নিজে কপি করতে পারেনি। নিচের লেখা বাছাই করে কপি করুন।', 'The browser could not copy it. Select the text below and copy it.')}</p>
          <textarea className="input" rows={12} readOnly value={copyFallback} onFocus={(e) => e.target.select()} aria-label={tr('কপি করার লেখা', 'Text to copy')} />
        </Dialog>
      )}
    </div>
    </>
  );
}

/** How much of the cost is the piles. For a low building this is often most of it. */
function PileShare({ cost, count }: { cost: Result['cost']; count: number }) {
  const { tr } = useApp();
  const pct = cost.total > 0 ? Math.round((cost.piles / cost.total) * 100) : 0;
  return (
    <div className="mt-4 rounded-xl border border-line p-3 text-sm">
      <p className="flex flex-wrap justify-between gap-2"><span>{tr(`এর মধ্যে ${count}টি পাইল (মালামাল, শ্রমিক ও পাইলিং)`, `Of this, ${count} piles (materials, labour and piling)`)}</span><b>{wholeMoney(cost.piles)} · {pct}%</b></p>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-sunken" aria-hidden><div className={`h-full rounded-full ${pct > 50 ? 'bg-warn' : 'bg-accent'}`} style={{ width: `${pct}%` }} /></div>
      <p className="mt-1 text-muted">{tr(`পাইল ছাড়া বাকি কাজ: ${wholeMoney(cost.total - cost.piles)}। পাইলের সংখ্যা ও মাপ প্রকৌশলীর নকশা থেকে নিন।`, `Everything else: ${wholeMoney(cost.total - cost.piles)}. Take the number and size of the piles from the engineer’s design.`)}</p>
    </div>
  );
}

function Part({ id, title, note, open, problems, children }: {
  id: string; title: string; note?: string; open: boolean; problems: number; children: ReactNode;
}) {
  const { tr } = useApp();
  return (
    <details id={`part-${id}`} open={open} className="group card p-0!">
      <summary className="flex min-h-12 list-none items-center gap-2 px-4 py-2 font-semibold [&::-webkit-details-marker]:hidden">
        {title}
        {problems > 0 && <Badge tone="bad">{tr(`${problems}টি ঠিক করুন`, `${problems} to fix`)}</Badge>}
        <ChevronDown size={18} className="ml-auto shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="border-t border-line p-4">
        {note && <Notice tone="warn" className="mb-4">{note}</Notice>}
        {children}
      </div>
    </details>
  );
}

function InputBox({ field: f, value, error, source, isDefault, onChange, placeholder }: {
  field: InputField; value: Inputs[string]; error?: Text; source?: DefaultRow; isDefault: boolean; onChange: (v: Inputs[string]) => void; placeholder?: string;
}) {
  const { tr, lang } = useApp();
  const [open, setOpen] = useState(false);
  const id = `est-${f.key}`;
  const common = { id, className: 'input', 'aria-invalid': Boolean(error), 'aria-describedby': error ? `${id}-error` : undefined };
  const wide = ['text', 'depths', 'checkbox'].includes(f.type);
  return (
    <div className={wide ? 'sm:col-span-2' : ''}>
      <div className="mb-1 flex items-center gap-1">
        {f.type === 'checkbox' && (
          <input id={id} type="checkbox" className="mr-1 size-5 shrink-0 accent-accent" checked={value === true} onChange={(e) => onChange(e.target.checked)} />
        )}
        {f.type === 'depths'
          ? <span className="text-sm font-medium">{f.label[lang]} ({unitName(f.unit, lang)})</span>
          : <label htmlFor={id} className="text-sm font-medium">{f.label[lang]}</label>}
        <button
          type="button" className="-my-1 grid size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-sunken hover:text-accent"
          aria-label={tr(`${f.label.bn}: ব্যাখ্যা`, `${f.label.en}: explanation`)} aria-expanded={open} aria-controls={`${id}-info`}
          onClick={() => setOpen((v) => !v)}
        >
          <Info size={16} aria-hidden />
        </button>
      </div>
      <div id={`${id}-info`} hidden={!open} className="mb-2 space-y-1 rounded-lg bg-accent-soft px-3 py-2 text-sm">
        <p>{f.why[lang]}</p>
        <p>{tr('কে দেবেন', 'Who provides it')}: <b>{SOURCES[f.source][lang]}</b></p>
        {source && !source.editable && (
          <div className="flex flex-wrap items-center gap-2">
            {isDefault ? (
              <>
                <StatusBadge status={source.status} />
                <span>{lang === 'bn' ? source.source_bn : source.source_en}</span>
                <span className="text-muted">
                  ({source.price_date ? `${tr('দরের তারিখ', 'price date')} ${formatDate(source.price_date)}, ` : ''}{tr('হালনাগাদ', 'updated')} {formatDate(source.updated_at)})
                </span>
              </>
            ) : <span>{tr('সেটিংসের মানের বদলে এখানে আলাদা মান দেওয়া হয়েছে।', 'This estimate uses its own value instead of the configured one.')}</span>}
          </div>
        )}
      </div>
      {f.type === 'number' && (
        <span className="flex items-center gap-2">
          <input {...common} inputMode={f.integer ? 'numeric' : 'decimal'} autoComplete="off" placeholder={placeholder} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
          {f.unit && <span className="shrink-0 text-sm text-muted">{unitName(f.unit, lang)}</span>}
        </span>
      )}
      {f.type === 'select' && (
        <select {...common} value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
          {f.optional && <option value="">{tr('এখনো জানা নেই', 'Not known yet')}</option>}
          {Object.entries(f.options!).map(([k, text]) => <option key={k} value={k}>{text[lang]}</option>)}
        </select>
      )}
      {f.type === 'text' && <textarea {...common} rows={2} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />}
      {f.type === 'depths' && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(value as unknown[]).map((depth, n) => (
            <label key={n} className="text-xs text-muted">
              {tr(`বোরহোল ${n + 1}`, `Borehole ${n + 1}`)}
              <input
                className="input" inputMode="decimal" autoComplete="off" value={(depth as string | number | null) ?? ''} aria-invalid={Boolean(error)}
                onChange={(e) => onChange((value as unknown[]).map((d, i) => (i === n ? e.target.value : d)))}
              />
            </label>
          ))}
        </div>
      )}
      {error && <p id={`${id}-error`} className="mt-1 text-sm text-bad">{error[lang]}</p>}
    </div>
  );
}

function RequiredInfo({ items, inputs, onConfirm, canConfirm }: {
  items: InfoItem[]; inputs: Inputs; onConfirm: (keys: string[]) => void; canConfirm: (key: string) => boolean;
}) {
  const { tr, lang } = useApp();
  const missing = items.filter((x) => x.state === 'missing').length;
  const [checking, setChecking] = useState<{ name: string; items: InfoItem[] } | null>(null);
  // Foundation values must each be checked against the engineer's design, so they cannot be confirmed together.
  const together = (list: InfoItem[]) => list.filter((x) => x.state === 'default' && !x.field.design && canConfirm(x.field.key));
  const groups = Object.entries(SOURCES)
    .map(([id, name]) => ({ id, name, items: items.filter((x) => x.source === id) })).filter((g) => g.items.length);
  return (
    <Card
      id="needed-info" className="no-print scroll-mt-20" title={tr('যেসব তথ্য দরকার', 'Information needed')}
      subtitle={items.length
        ? tr(`${missing}টি তথ্য নেই, ${items.length - missing}টি ডিফল্ট মান নিশ্চিত করা বাকি`, `${missing} missing, ${items.length - missing} defaults to confirm`)
        : tr('সব তথ্য দেওয়া বা নিশ্চিত করা হয়েছে', 'Everything is entered or confirmed')}
    >
      <div className="grid items-start gap-2 md:grid-cols-2">
        {groups.map((g) => (
          <details key={g.id} className="group rounded-xl bg-sunken">
            <summary className="flex min-h-11 list-none items-center gap-2 px-3 py-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
              {g.name[lang]} <Badge tone="warn">{g.items.length}</Badge>
              <ChevronDown size={16} className="ml-auto shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <ul className="space-y-1 px-3 pb-3 text-sm">
              {g.items.map(({ field, state }) => (
                <li key={field.key} className="flex flex-wrap items-center gap-2">
                  <button type="button" className="min-h-9 min-w-0 flex-1 text-start hover:text-accent hover:underline" onClick={() => goTo(field)}>{field.label[lang]}</button>
                  <Badge tone={state === 'missing' ? 'bad' : 'neutral'}>{state === 'missing' ? tr('নেই', 'Missing') : tr('ডিফল্ট', 'Default')}</Badge>
                  {state === 'default' && canConfirm(field.key) && (
                    <button type="button" className="inline-flex min-h-9 items-center gap-1 rounded-md px-2 text-accent hover:bg-surface" aria-label={tr(`${field.label.bn}: মান ঠিক আছে`, `${field.label.en}: confirm value`)} onClick={() => onConfirm([field.key])}>
                      <Check size={15} aria-hidden />{tr('ঠিক আছে', 'Confirm')}
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {together(g.items).length > 1 && (
              <div className="px-3 pb-3">
                <button type="button" className="btn" onClick={() => setChecking({ name: g.name[lang], items: together(g.items) })}>
                  <Check size={16} aria-hidden />{tr(`${together(g.items).length}টি মান একসাথে মিলিয়ে নিন`, `Check ${together(g.items).length} values together`)}
                </button>
              </div>
            )}
          </details>
        ))}
      </div>
      {checking && (
        <FormDialog
          title={`${checking.name}: ${tr('মানগুলো মিলিয়ে নিন', 'check these values')}`} saveLabel={tr('সবগুলো নিশ্চিত করুন', 'Confirm all')}
          success={tr('মানগুলো নিশ্চিত হয়েছে। রাখতে চাইলে সেভ করুন।', 'Values confirmed. Save to keep this.')} onClose={() => setChecking(null)}
          fields={[{ name: 'checked', label: tr('প্রতিটি মান নকশা, কাগজ বা লিখিত দরের সাথে মিলিয়ে দেখেছি।', 'I checked every value against the drawings, papers or written prices.'), type: 'checkbox', required: true, full: true }]}
          onSave={async (v) => {
            if (v.checked !== true) throw new BackendError('fill_required');
            onConfirm(checking.items.map((x) => x.field.key));
          }}
        >
          <dl className="divide-y divide-line text-sm">
            {checking.items.map(({ field: f }) => (
              <div key={f.key} className="flex justify-between gap-4 py-1.5"><dt>{f.label[lang]}</dt><dd className="shrink-0 font-semibold">{inputText(f, inputs[f.key], lang)}</dd></div>
            ))}
          </dl>
        </FormDialog>
      )}
    </Card>
  );
}

function SoilHelp({ inputs, summary }: { inputs: Inputs; summary: ReportSummary | null }) {
  const { tr } = useApp();
  const g = soilGuidance(inputs, summary?.boreholes.map((b) => b.total_depth_m) ?? null);
  const kinds: [string, string][] = [
    ['uniform', tr('একরকম মাটি', 'Uniform soil')], ['average', tr('মাঝারি', 'Average')], ['erratic', tr('অনিয়মিত মাটি', 'Erratic soil')],
  ];
  const text: Record<SoilWarning, string> = {
    erratic: tr('মাটি অনিয়মিত। বোরহোল কাছাকাছি (15 মিটার) করতে হবে, বেশি বোরহোলও লাগতে পারে। প্রকৌশলীর সাথে কথা বলুন।', 'The soil is erratic. Boreholes must be close together (15 m), and more may be needed. Ask the engineer.'),
    smallPlot: tr('প্লট ছোট, তাই শুধু দূরত্বের নিয়ম মানলে বোরহোল খুব কম হতে পারে। সংখ্যা ও জায়গা প্রকৌশলীকে দিয়ে ঠিক করান।', 'The plot is small, so the spacing rule alone can give too few boreholes. Let the engineer set their number and position.'),
    smallPlotGuess: tr('প্লটের আয়তন দেওয়া হয়নি। ভবনের মাপ দেখে প্লটটি ছোট মনে হচ্ছে। বোরহোলের সংখ্যা ও জায়গা প্রকৌশলীকে দিয়ে ঠিক করান।', 'The plot area is missing. Judging by the building size, the plot may be small. Let the engineer set the number and position of boreholes.'),
    shallowBoring: tr('অন্তত একটি বোরহোল পাইলের চেয়ে গভীর নয়। পাইলের তলার নিচের মাটির তথ্যও দরকার।', 'At least one borehole is not deeper than the piles. Soil data below the pile tip is also needed.'),
    doesNotFit: tr('এক তলার আয়তন প্লটের চেয়ে বড়। ইউনিট, আয়তন ও প্লটের মাপ আবার দেখুন।', 'One floor is larger than the plot. Check the units, areas and plot size.'),
  };
  return (
    <div className="mt-5 space-y-3">
      <SoilFacts summary={summary} length={inputs.pileLength} />
      <h3 className="text-sm font-semibold">{tr('BNBC 2020: বোরহোলের মধ্যে দূরত্ব', 'BNBC 2020: distance between boreholes')}</h3>
      <table className="table">
        <thead><tr><th>{tr('মাটি', 'Soil')}</th><th className="num">{tr('ছোট ভবন', 'Small building')}</th><th className="num">{tr('বড় ভবন', 'Large building')}</th></tr></thead>
        <tbody>
          {kinds.map(([id, name]) => (
            <tr key={id} className={inputs.soilVariability === id ? 'bg-accent-soft' : ''}>
              <td>{name}</td>
              {['small', 'large'].map((size) => <td key={size} className={`num ${size === g.size ? 'font-semibold' : 'text-muted'}`}>{BORING_SPACING[size][id]} {tr('মিটার', 'm')}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-sm">{tr('যাচাই করার নিয়ম: বোরহোলের গভীরতা ফাউন্ডেশনের সবচেয়ে ছোট মাপের কমপক্ষে 5 গুণ। এই ভবনে এটি খাটে কি না, প্রকৌশলীর কাছে জেনে নিন।', 'Rule to verify: boreholes should be at least 5 times as deep as the smallest foundation dimension. Ask the engineer if it applies here.')}</p>
      <p className="text-sm">{tr(`${inputs.floors} তলা বলে ভবনটি ${g.size === 'large' ? 'বড়' : 'ছোট'} ধরা হয়েছে (${LARGE_BUILDING_FLOORS} তলা থেকে বড়, অনুমান)।`, `With ${inputs.floors} floor(s), this counts as a ${g.size} building (${LARGE_BUILDING_FLOORS} or more floors is large, assumed).`)} <Badge tone="warn">{tr('উৎস যাচাই বাকি', 'Source not verified')}</Badge></p>
      {g.coverage !== null && (
        <p className="text-sm">{tr(`ভবনটি প্লটের প্রায় ${formatNumber(g.coverage)}% জায়গা নেবে। রাজউকের সীমা স্থপতির সাথে যাচাই করুন।`, `The building covers about ${formatNumber(g.coverage)}% of the plot. Check the RAJUK limit with the architect.`)}</p>
      )}
      {g.warnings.map((w) => <Notice key={w} tone={w === 'doesNotFit' ? 'bad' : 'warn'}>{text[w]}</Notice>)}
    </div>
  );
}

function Results({ result: r, inputs, pilesConfirmed, onPercents, part, built, onPart, onBuilt, onNewFloors }: {
  result: Result; inputs: Inputs; pilesConfirmed: boolean; onPercents: () => void;
  part: CostPart; built: number; onPart: (p: CostPart) => void; onBuilt: (n: number) => void; onNewFloors: (n: number) => void;
}) {
  const { tr, lang } = useApp();
  const cost = wholeCost(r);
  const m3 = unitName('m³', lang);
  const chart = [
    ...materialIds.map((id) => ({ name: MATERIALS[id].name[lang], value: cost.byMaterial[id] })),
    { name: tr('শ্রমিক ও অন্যান্য', 'Labour & other'), value: cost.labour },
    { name: tr('পাইলিং কাজ', 'Piling work'), value: cost.pilingWork },
  ].filter((x) => x.value > 0).sort((a, b) => b.value - a.value);
  const warning = (w: ScheduleWarning) => {
    if (w.code === 'outputTooHigh') {
      return tr(
        `${TASKS[w.task].bn}: প্রতি শ্রমিকের দৈনিক কাজ ${formatNumber(w.perWorker)}, যা বেশি মনে হচ্ছে (অনুমিত সীমা ${w.limit})। জনবল বা দৈনিক কাজ আবার দেখুন।`,
        `${TASKS[w.task].en}: ${formatNumber(w.perWorker)} per worker per day looks too high (assumed limit ${w.limit}). Check the crew or its output.`,
      );
    }
    return w.code === 'tooShort'
      ? tr(`মোট ${w.days} কর্মদিবস খুব কম, সময়সূচি অবাস্তব মনে হচ্ছে।`, `${w.days} working days in total looks too short to be realistic.`)
      : tr(`মোট ${w.days} কর্মদিবস খুব বেশি। জনবল ও দৈনিক কাজ আবার দেখুন।`, `${w.days} working days in total is very long. Check the crews and their output.`);
  };
  return (
    <div className="space-y-4">
      <PartPicker part={part} onPart={onPart} />
      {part !== 'building' && <PartCost inputs={inputs} part={part} built={built} onBuilt={onBuilt} onNewFloors={onNewFloors} />}
      <div className="rounded-2xl bg-accent p-5 text-on-accent" aria-live="polite" data-testid="total">
        <p className="text-sm font-semibold">{costName(r, lang)}</p>
        <p className="text-3xl font-semibold">{wholeMoney(cost.total)}</p>
        <p className="mt-1 text-sm">{tr('নির্মিত এলাকার প্রতি বর্গফুটে:', 'For each sq ft of built-up area:')} {wholeMoney(cost.perSqft)} · {formatNumber(r.volumes.area.sqft)} {tr('বর্গফুট (এক তলা × তলার সংখ্যা)', 'sq ft (one floor × number of floors)')}</p>
        <p className="text-sm">{tr('কার্পেট এরিয়ার প্রতি বর্গফুটে:', 'For each sq ft of carpet area:')} {cost.perCarpetSqft === null ? tr('দেওয়া হয়নি', 'not entered') : wholeMoney(cost.perCarpetSqft)}</p>
      </div>
      {!pilesConfirmed && <Notice tone="warn">{tr(`${inputs.pileCount}টি পাইল নিশ্চিত নয়, কাঠামোর নকশা থেকে নিতে হবে।`, `${inputs.pileCount} piles are not confirmed. The number must come from the structural design.`)}</Notice>}
      {cost.pileRateMissing && (
        <Notice tone="bad">{tr('পাইলিং কাজের দর নেই, তাই মোট খরচ আসলের চেয়ে কম দেখাচ্ছে। ঠিকাদারের কাছ থেকে দর নিয়ে "দর" অংশে বসান।', 'The piling work rate is missing, so this total is too low. Get a rate from the contractor and enter it under "Rates".')}</Notice>
      )}
      <Card title={tr('মালামাল', 'Materials')} subtitle={tr(`${inputs.waste}% অপচয়সহ; সিমেন্ট ও ইট পূর্ণ সংখ্যায় ধরা হয়েছে`, `Includes ${inputs.waste}% waste; cement and bricks are rounded up`)}>
        <TableScroll>
          <table className="table">
            <thead><tr><th>{tr('মালামাল', 'Material')}</th><th className="num">{tr('পরিমাণ', 'Quantity')}</th><th className="num">{tr('দর', 'Rate')}</th><th className="num">{tr('খরচ', 'Cost')}</th></tr></thead>
            <tbody>
              {materialIds.map((id) => (
                <tr key={id}>
                  <td>{MATERIALS[id].name[lang]}</td>
                  <td className="num">{formatNumber(Number(r.quantities.total[id].toFixed(2)))} {unitName(MATERIALS[id].unit, lang)}</td>
                  <td className="num">{formatNumber(cost.rates[id])}</td><td className="num">{wholeMoney(cost.byMaterial[id])}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={3}>{tr('মোট মালামাল', 'Total materials')}</td><td className="num">{wholeMoney(cost.materials)}</td></tr></tfoot>
          </table>
        </TableScroll>
      </Card>
      <Card title={tr('খরচ', 'Cost')}>
        <table className="table">
          <tbody>
            <tr><td>{tr('মোট মালামাল', 'Total materials')}</td><td className="num">{wholeMoney(cost.materials)}</td></tr>
            <tr><td>{tr('শ্রমিক ও অন্যান্য', 'Labour and other')} ({inputs.labourPct}%)</td><td className="num">{wholeMoney(cost.labour)}</td></tr>
            {cost.labourNotRepeated > 0 && <tr><td colSpan={2} className="whitespace-normal! text-muted">{tr(`পাইলিংয়ের দরে মজুরি আছে, তাই পাইলের মালামালের ওপর ${wholeMoney(cost.labourNotRepeated)} শ্রমিক খরচ আবার যোগ হয়নি।`, `The piling rate includes labour, so ${wholeMoney(cost.labourNotRepeated)} of labour on pile materials is not added again.`)}</td></tr>}
            <tr><td>{tr('পাইলিং কাজ', 'Piling work')}</td><td className="num">{cost.pileRateMissing ? <span className="text-warn">{tr('দর নেই', 'No rate')}</span> : wholeMoney(cost.pilingWork)}</td></tr>
          </tbody>
          <tfoot><tr><td>{costName(r, lang)}</td><td className="num">{wholeMoney(cost.total)}</td></tr></tfoot>
        </table>
        <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span>{tr(`মালামালে অপচয় ${inputs.waste}% · শ্রমিক ও অন্যান্য ${inputs.labourPct}%`, `Waste on materials ${inputs.waste}% · Labour and other ${inputs.labourPct}%`)}</span>
          <button type="button" className="font-medium text-accent hover:underline" onClick={onPercents}>{tr('বদলান', 'Change')}</button>
        </p>
        {cost.piles > 0 && <PileShare cost={cost} count={inputs.pileCount} />}
        <details className="mt-3 text-sm">
          <summary className="min-h-10 cursor-pointer py-2 font-semibold text-accent">{tr('শ্রমিক খরচ কীভাবে ধরা হয়েছে', 'How labour is worked out')}</summary>
          <TableScroll>
            <table className="table">
              <thead><tr><th>{tr('কাজ', 'Work')}</th><th className="num">{tr('মালামাল', 'Materials')}</th><th className="num">{tr('হার', 'Rate')}</th><th className="num">{tr('শ্রমিক', 'Labour')}</th></tr></thead>
              <tbody>{cost.labourByTask.map((t) => <tr key={t.task}><td>{TASKS[t.task][lang]}</td><td className="num">{wholeMoney(t.materials)}</td><td className="num">{t.pct}%{t.own && ' *'}</td><td className="num">{wholeMoney(t.cost)}</td></tr>)}</tbody>
            </table>
          </TableScroll>
          <p className="mt-1 text-xs text-muted">{tr('হার মালামালের খরচের ওপর। * মানে এই কাজের আলাদা হার দেওয়া আছে। পাইলের শ্রমিক এই তালিকায় নেই। পুরো ব্যাগ ও ইট ধরায় মোটের সাথে সামান্য পার্থক্য হতে পারে।', 'Rates apply to the cost of materials. * means this work has its own rate. Pile labour is not in this list. Whole bags and bricks can make a small difference from the total.')}</p>
        </details>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {[[tr('ভবনের মূল কাঠামো', 'Building shell'), cost.shell, tr('আগে হবে', 'Built first')],
            [tr('ভেতরের কাজ', 'Interior fit-out'), cost.interior, tr('এখন শুধু টাইলস ধরা আছে', 'Only tiles for now')]].map(([name, value, hint]) => (
              <div key={String(name)} className="rounded-xl bg-sunken p-3 text-sm">
                <p className="text-muted">{name}</p><p className="text-lg font-semibold">{wholeMoney(Number(value))}</p><p className="text-xs text-muted">{hint}</p>
              </div>
          ))}
        </div>
      </Card>
      <Card title={tr('কোন খাতে কত খরচ', 'Cost by item')}><CostChart data={chart} label={tr('কোন খাতে কত খরচ', 'Cost by item')} /></Card>
      <Card title={tr('আয়তন', 'Volumes')} subtitle={tr('অপচয় ছাড়া', 'Before waste')}>
        <table className="table">
          <tbody>
            {elementIds.map((id) => <tr key={id}><td>{ELEMENTS[id][lang]}</td><td className="num">{formatNumber(r.volumes.concrete[id])} {m3}</td></tr>)}
            <tr className="font-semibold"><td>{tr('মোট কংক্রিট', 'Total concrete')}</td><td className="num">{formatNumber(r.volumes.concreteTotal)} {m3}</td></tr>
            <tr><td>{tr('দেয়াল', 'Walls')}</td><td className="num">{formatNumber(r.volumes.wall)} {m3}</td></tr>
            <tr><td>{tr('গাঁথনির মসলা (ভেজা)', 'Mortar (wet)')}</td><td className="num">{formatNumber(r.volumes.mortar)} {m3}</td></tr>
            <tr><td>{tr('প্লাস্টার', 'Plaster')}</td><td className="num">{formatNumber(r.volumes.plasterArea)} {unitName('m²', lang)}</td></tr>
          </tbody>
        </table>
      </Card>
      <Card title={tr('কাজের দিন', 'Working days')} subtitle={tr('ঠিকাদারের সাথে জনবল ও দৈনিক কাজ মিলিয়ে নিন', 'Check the crews and output with the contractor')}>
        <TableScroll>
          <table className="table">
            <thead><tr><th>{tr('কাজ', 'Task')}</th><th className="num">{tr('দিন', 'Days')}</th><th className="num">{tr('জনবল', 'Crew')}</th><th className="num">{tr('জন-দিন', 'Person-days')}</th></tr></thead>
            <tbody>
              {r.labour.rows.map((x) => <tr key={x.task}><td>{TASKS[x.task][lang]}</td><td className="num">{x.days}</td><td className="num">{x.crew}</td><td className="num">{formatNumber(x.personDays)}</td></tr>)}
            </tbody>
            <tfoot><tr><td>{tr('মোট কাজের দিন', 'Total days of work')}</td><td className="num">{r.labour.totalDays}</td><td /><td className="num">{formatNumber(r.labour.totalPersonDays)}</td></tr></tfoot>
          </table>
        </TableScroll>
        <p className="mt-2 text-xs text-muted">
          {tr(
            `${inputs.overlapPct ? `পরপর দুই কাজ ${inputs.overlapPct}% পর্যন্ত একসাথে চলবে ধরা হয়েছে।` : 'একটির পর একটি কাজ ধরা হয়েছে।'} শুরু থেকে শেষ ${r.labour.elapsedDays} কর্মদিবস, সাপ্তাহিক ছুটিসহ প্রায় ${workingToCalendarDays(r.labour.elapsedDays)} দিন। কিউরিং, বৃষ্টি, ছুটি বা মাল আসতে দেরির সময় ধরা হয়নি।`,
            `${inputs.overlapPct ? `Each task can overlap the next by up to ${inputs.overlapPct}%.` : 'Tasks are done one after another.'} From start to finish it takes ${r.labour.elapsedDays} working days, about ${workingToCalendarDays(r.labour.elapsedDays)} days with weekly days off. Curing, rain, holidays and late deliveries are not included.`,
          )}
        </p>
        {scheduleWarnings(r.labour).map((w) => <Notice key={w.code === 'outputTooHigh' ? w.task : w.code} tone="warn" className="mt-2">{warning(w)}</Notice>)}
      </Card>
      <Notice tone="warn">
        <b className="font-semibold">{tr('এই খরচে যা নেই', 'Not included in this cost')}</b>
        <p>{NOT_INCLUDED[lang]}</p>
      </Notice>
    </div>
  );
}
