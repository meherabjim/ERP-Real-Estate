import { BackendError } from '../backend/types';
import { onUserChange, STORED_DRAFT } from '../lib/memory';
import SoilUpload from '../components/SoilUpload';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Building, ChartColumn, ClipboardList, FolderKanban, House, Landmark, Layers, Ruler, Copy, FileSpreadsheet, Printer, RefreshCw, RotateCcw, Save, SlidersHorizontal, Upload, FileText, type LucideIcon } from 'lucide-react';
import { useApp, useData } from '../context/App';
import {
  bricksFromSize, bricksPerM3, calculateEstimate, openingsFromRooms, wallFromRooms, type CostPart, type Inputs, type PartOptions,
} from '../estimator/calc';
import { bearingLayer, designWater, rawSptNote, reportPileChoices, settlementWarning, soilFlags } from '../soil/design';
import { assumedCapacityKn } from '../estimator/assumedSoil';
import { footingDepthOf } from '../estimator/piling';
import { MAX_FLOORS, PART_NAMES } from '../components/CostPart';
import { FIELD_BY_KEY, FIELDS, NEAR_SWITCH, PRICE_OF, SECTIONS, shownField, unitName, type InputField } from '../estimator/fields';
import { byModeEmpty, checkInputs, fieldApplies, coverageText, farText, landText, parseInputs, plotMisfitText, same, type DefaultRow } from '../estimator/inputs';
import { loadCapacities, loadCapacity, type Capacity } from '../estimator/strict';
import { pileSizeWhy, resultRows, wholeMoney } from '../estimator/tables';
import type { Estimate, Project } from '../lib/models';
import type { GateSign } from '../lib/build';
import { downloadCsv, formatDate, formatNumber, today } from '../lib/format';
import type { SoilDoc, SoilReport } from '../soil/model';
import EstimateReport from '../components/EstimateReport';
import RatesDialog from '../components/RatesDialog';
import PilingEstimate from '../components/PilingEstimate';
import MaterialsByPart from '../components/MaterialsByPart';
import PreliminaryDesign from '../components/PreliminaryDesign';
import SiteGuide from '../components/SiteGuide';
import type { SoilFacts as GuideSoil } from '../estimator/siteGuide';
import { RateSources, type RateRow, type ReportSummary } from '../components/StrictCheck';
import { AutoPlan } from './estimate/AutoPlan';
import { reopen, startValues, totalChange, totalsSnapshot, valuesToSave, workOut } from '../estimator/workOut';
import { buildingModel } from '../estimator/buildingModel';
import type { DrawingReading } from '../estimator/dxf';
import { ModelCard } from './estimate/ModelCard';
import { BuildingView } from './estimate/BuildingView';
import { BillCard } from './estimate/BillCard';
import { storeysWarning } from '../soil/safety';
import { AUTO_KEYS, deepPileNote, reviewText, pilingSwitch, forFoundation, foundationTooLow, pileWorking, PILE_CHOICES } from '../estimator/design';
import { PileWorkingTable } from './estimate/PileWorkingTable';
import { hasUntestedRule, testedFs } from '../estimator/strict';
import { highRiseWarnings, serviceWarnings, wallWarnings } from '../estimator/works';
import { layoutNotes, roomsText } from '../estimator/room';
import { carpetWarning, fitRooms, roomPlanText } from '../estimator/space';
import { ActionButton, Card, Dialog, FormDialog, Notice, PageHeader, Ready } from '../components/ui';
import { InputBox, Part, SoilHelp } from './estimate/Inputs';
import { Results } from './estimate/Results';

/**
 * Unsaved work. It is kept while the app is open, so visiting another page does not lose it, and in the browser, so
 * a reload does not lose it either (such as switches turned off). It is cleared when the estimate is saved or
 * discarded, and when the person logs out.
 */
interface Draft { raw: Inputs; confirmed: Inputs; name: string; project: string; soil: string }

const drafts = new Map<string, Partial<Draft>>();
const STORED = STORED_DRAFT;
const storedDraft = (key: string): Partial<Draft> | undefined => {
  try { const text = localStorage.getItem(STORED + key); return text ? JSON.parse(text) as Partial<Draft> : undefined; } catch { return undefined; }
};
const keepDraft = (key: string, draft: Partial<Draft> | null) => {
  try { if (draft) localStorage.setItem(STORED + key, JSON.stringify(draft)); else localStorage.removeItem(STORED + key); } catch { /* still kept until the page is closed */ }
};
// The drafts kept in the browser carry the user's id in their key, and are removed when the person logs out.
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

/** The parts of the finishes, shown only while the finishes are ticked. */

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
  // A soil report uploaded for a new estimate stays with it while the person moves around the app. After a reload or a
  // new login the unsaved estimate keeps its values but not the report, which is taken off the list below.
  const earlier = (): Partial<Draft> => {
    const inMemory = drafts.get(draftKey);
    if (inMemory) return inMemory;
    const kept = storedDraft(draftKey) ?? {};
    if (loaded || !kept.soil) return kept;
    const { soil: _, ...rest } = kept;
    return rest;
  };
  // A new estimate never starts from an old unsaved one without asking (design round 6.1, 2026-12-20: a 20-floor draft
  // came back on its own). A saved estimate's own unsaved changes come back as before.
  const [offered, setOffered] = useState<Partial<Draft> | null>(() => {
    if (loaded) return null;
    const old = earlier();
    return Object.keys(old.raw ?? {}).length > 0 || old.name ? old : null;
  });
  const [draft, setDraft] = useState<Partial<Draft>>(() => (loaded ? earlier() : {}));
  const [copyFallback, setCopyFallback] = useState<string | null>(null);
  const [asking, setAsking] = useState<'discard' | 'rates' | 'soil' | 'prices' | 'percents' | null>(null);

  // The values a new estimate starts from.
  const standard = useMemo<Inputs>(() => startValues(defaults), [defaults]);
  const base = useMemo<Inputs>(() => ({ ...standard, ...saved?.inputs }), [standard, saved]);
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
  const entered = lastValid.current;

  // The pile design signed at step 6 of the project, if the user can see it.
  const design = useData(project ? `structure-${project}` : null, async (b) => (await b.select<GateSign>('build_gate_signs', { eq: { project_id: project, gate: 'structure' } }))[0]?.design ?? null).data ?? null;
  // The soil report's capacity for every bored pile size it covers that reaches the pile bearing layer (soil/design.ts):
  // the usual sizes, without the lengths that stop above that layer. With no such layer, all the usual sizes.
  const plan = useData(soil ? `soil-plan-${soil}` : null, async (b) => {
    const doc = (await b.rpc<{ doc: SoilDoc }>('soil_report_data', { p_report: soil }))?.doc;
    // With the report's readings: the usual sizes, then wider and longer ones, each with its clay share (soil/design.ts).
    const sizes = doc ? reportPileChoices(doc) : PILE_CHOICES;
    const capacities = await loadCapacities(b, soil, 'bored', sizes);
    return sizes.map((s, n) => ({ ...s, capacity: capacities[n] }));
  });
  // The foundation is worked out every time, the way an engineer sizes a building first, so 1 floor and 10 floors each
  // get their own piles, caps and columns: the lowest-cost bored pile size with the soil report's capacity. Without a
  // report the piles cannot be sized, so the piles and pile caps are left out and only the columns are worked out.
  // A design signed at step 6 of the project is used as it is, but only for the floors it was signed for: for any other
  // foundation floors the piles are worked out again and a warning says so. A design signed before the floors were
  // recorded is used, with a note.
  // The piles and caps are sized for the foundation's floors (foundationFloors, or the floors built now). The rooms that
  // fit in the area given, wall and beam lengths for that size (space.ts) and the foundation: workOut below.
  // While a value is wrong the result stays on the last correct one, but a mistyped carpet area is still pointed out.
  // The fields shown in a part. Each switch is followed by its price, so the price is easy to find and change.
  const shownFields = (fields: InputField[]): InputField[] => fields
    .filter((f) => !f.hidden && !auto.includes(f.key) && fieldApplies(f.key, parsed) && !(soil && f.key === 'pileWithoutTest') && !NEAR_SWITCH.has(f.key) && !(f.key === 'withPiling' && !pilingSwitch(fitted, source, choice.needed ?? null).show))
    .flatMap((f) => [f, ...(PRICE_OF[f.key] ?? []).filter((k) => fieldApplies(k, parsed) && (k !== 'groundUnits' || (raw.buildingType !== 'room' && (raw.groundUse ?? 'flats') === 'flats' && Number(parsed.floors) >= 1))).map((k) => FIELD_BY_KEY[k])]);
  const roomPlan = useMemo(() => (valid ? roomPlanText(fitRooms(entered), entered) : carpetWarning(parsed)), [valid, entered, parsed]);
  // How much of the land one floor covers, with a warning above the usual RAJUK limit.
  const coverage = useMemo(() => (valid ? coverageText(entered) : null), [valid, entered]);
  // All the floors together over the land, with a warning above the usual RAJUK limit.
  const far = useMemo(() => (valid ? farText(entered) : null), [valid, entered]);
  // No estimate at all until the land is given, and none for flats that do not fit on it: the reason is shown instead.
  const misfit = useMemo(() => (errors.units ? plotMisfitText(parsed) : null), [errors.units, parsed]);
  const blocked: [string, string] | null = errors.plotKatha
    ? ['আগে জমির আয়তন দিন (লেআউট অংশের প্রথম ঘর)। জমির মাপ জানলে তবেই বোঝা যায় এক তলায় কয়টি ফ্ল্যাট ধরে, তারপর এস্টিমেট দেখাবে।',
      'First enter the land area (the first box under Layout). Only with the size of the land can the app tell how many flats fit on a floor; then the estimate is shown.']
    : misfit;
  // The report's SPT readings: the bearing capacity for footings, soft ground that needs piles, and what the report
  // should warn about.
  const soilDoc = useData(soil ? `soil-doc-${soil}` : null, (b) => b.rpc<{ doc: SoilDoc }>('soil_report_data', { p_report: soil }));
  const flags = useMemo(() => (soilDoc.data?.doc ? soilFlags(soilDoc.data.doc) : []), [soilDoc.data]);
  // The rooms and lengths that fit, and the foundation and where it comes from (workOut.ts, design.ts chooseFoundation):
  // the signed design, piles from the report, footings, a raft, piles on the assumed soil friction, or none when even
  // those do not fit. The report's bearing capacity is used unless the user entered their own (ownBearing).
  // The chosen report's rule for piles without a load test (design round 4B).
  const knOf = (x: number) => tr(`${formatNumber(Math.round(x))} কিলোনিউটন`, `${formatNumber(Math.round(x))} kN`);
  const untestedShare = soil ? reports.find((x) => x.id === soil)?.untested_share ?? null : null;
  const { foundationFloors, useDesign, fitted, ground, shallow, tested, ownBearing, bearingSource, choice } = useMemo(() => workOut(entered, {
    design, report: Boolean(soil), plan: soil ? plan.data ?? null : null, doc: soilDoc.data?.doc ?? null, start: standard, untestedShare,
  }), [entered, design, soil, plan.data, soilDoc.data, standard, untestedShare]);
  const inputs = choice.inputs;
  const source = choice.source;
  // The piles in use, from the report or on the assumed friction.
  const planned = choice.plan;
  const perPileKn = planned?.perPileKn ?? null;
  // What a pile load test would save, from the soil report's piles (not for assumed piles or a signed design).
  // The report's piles with and without a load test (combined round, phase 1), and what a test would save.
  const working = useMemo(() => (source === 'report' && plan.data && !useDesign ? pileWorking(forFoundation(ground), plan.data) : []), [source, plan.data, ground, useDesign]);
  const loadTest = useMemo(() => {
    if (working.length < 2 || fitted.pileLoadTest === true) return null;
    const saving = working[0].total - working[1].total;
    return saving > 0 ? { before: working[0].piles, after: working[1].piles, saving } : null;
  }, [working, fitted.pileLoadTest]);
  /** The values the app works out itself, so they are not asked for. */
  const auto: string[] = useDesign ? [] : [...AUTO_KEYS];
  const check = useData(
    soil ? `pile-${soil}-${inputs.pileType}-${inputs.pileDia}-${inputs.pileLength}` : null,
    (b): Promise<Capacity | null> => loadCapacity(b, soil, inputs),
  );
  const capacity = check.data ?? null;
  const result = useMemo(() => calculateEstimate(inputs), [inputs]);
  const moved = totalChange(saved?.totals, result);
  // A saved version's values worked out the way a saved estimate opens, with this page's soil report and design, for
  // comparing versions in the bill of quantities (phase 5).
  const computeSaved = useCallback((values: Inputs) => {
    try {
      const w = reopen(values, { design, report: Boolean(soil), plan: soil ? plan.data ?? null : null, doc: soilDoc.data?.doc ?? null, untestedShare }, standard);
      return { inputs: w.choice.inputs, result: calculateEstimate(w.choice.inputs) };
    } catch { return null; }
  }, [design, soil, plan.data, soilDoc.data, standard, untestedShare]);
  // The building model (phase 3): the drawing read here, the soil report's sketch, the values entered, the defaults.
  const [drawing, setDrawing] = useState<DrawingReading | null>(null);
  const plotSketch = soil ? reports.find((x) => x.id === soil)?.plot_sketch ?? null : null;
  // Design round 4E: an architect's drawing read here gives the estimate its wall length (the quantities follow it).
  useEffect(() => {
    if (!drawing?.ok || !(drawing.wallLengthM > 0)) return;
    const walls = Math.round(drawing.wallLengthM * 10) / 10;
    if (Number(draft.raw?.planWallLength) !== walls) changeInputs({ planWallLength: walls });
  }, [drawing]); // eslint-disable-line react-hooks/exhaustive-deps
  const model = useMemo(() => buildingModel({ entered, start: standard, inputs, result, bearingSource, plotSketch, drawing }),
    [entered, standard, inputs, result, bearingSource, plotSketch, drawing]);
  // Borehole details come only from the selected report.
  const summary = useData(soil ? `soil-summary-${soil}` : null, async (b): Promise<ReportSummary> => ({
    boreholes: await b.select<ReportSummary['boreholes'][number]>('boreholes', { eq: { report_id: soil }, order: 'code' }),
    ...await (async () => {
      const [r] = await b.select<SoilReport & { design_groundwater_m: number | null; groundwater_reason: string }>('soil_reports', { eq: { id: soil } });
      return { groundwater: r?.groundwater_m ?? null, design: r?.design_groundwater_m == null ? null : { value: r.design_groundwater_m, reason: r.groundwater_reason } };
    })(),
  })).data ?? null;
  // What the guide for the site needs from the report: the layers and water of each borehole, and the weakest one.
  const soilFacts: GuideSoil | null = soil && summary ? {
    boreholes: summary.boreholes as unknown as GuideSoil['boreholes'], groundwater: summary.groundwater,
    lowestBorehole: capacity?.lowest_borehole, fs: capacity?.fs_used ? Math.max(capacity.fs_used, capacity.fs_stated ?? 0) : null,
  } : null;
  // Footings and rafts: whether the soil under them may settle too much (BNBC 2020 limits), and a report with only the
  // field SPT N. Warnings only; shown with the report's other warnings and printed.
  const caps = result.quantities.foundation.caps;
  const settlement = useMemo(() => {
    const doc = soilDoc.data?.doc;
    if (!doc || !caps?.footing || !caps.groups.length) return null;
    const width = Math.max(...caps.groups.map((g) => Math.min(g.a, g.b)));
    return settlementWarning(doc, footingDepthOf(inputs), width);
  }, [soilDoc.data, caps, inputs]);
  const rawN = useMemo(() => (soilDoc.data?.doc ? rawSptNote(soilDoc.data.doc) : null), [soilDoc.data]);
  // The report made for another number of storeys (design round 4C).
  const storeysNote = soil ? storeysWarning(reports.find((x) => x.id === soil)?.storeys, foundationFloors) : null;
  const extraSoil: [string, string][] = [...(storeysNote ? [storeysNote] : []), ...(settlement ? [settlement] : []), ...(rawN ? [rawN] : [])];
  // One pile's value from SPT readings by the usual method and by BNBC 2020 (the lower is used).
  const sptBoth = capacity?.from_spt && capacity.spt_usual_kn != null && capacity.spt_bnbc_kn != null
    ? { usual: capacity.spt_usual_kn, bnbc: capacity.spt_bnbc_kn }
    : source === 'assumedPiles' ? (() => { const a = assumedCapacityKn(inputs.pileDia, inputs.pileLength, Number(inputs.pileFriction ?? 6)); return a && { usual: a.usual, bnbc: a.bnbc }; })() : null;
  const designMatches = design !== null && inputs.pileCount === design.pile_count && inputs.pileType === design.pile_type
    && Math.abs(inputs.pileDia - design.diameter_m) < 0.001 && Math.abs(inputs.pileLength - design.length_m) < 0.01;
  const chooseSoil = (id: string) => setDraft((d) => ({ ...d, soil: id }));

  // Once, when a new estimate is opened: never again while it is open, so a report uploaded now stays.
  const forgot = useRef(false);
  const forgetUnsaved = () => { if (!backend.viewing) backend.rpc('forget_unsaved_soil_reports').catch(() => { /* tried again next time */ }); };
  useEffect(() => {
    if (forgot.current || loaded || draft.soil) return;
    forgot.current = true;
    forgetUnsaved();
  }, [loaded, draft.soil]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // While the old draft is offered it is kept as it is, so closing the page does not lose it.
    if (offered && !dirty) return;
    if (dirty) drafts.set(draftKey, draft);
    else drafts.delete(draftKey);
    keepDraft(draftKey, dirty ? draft : null);
  }, [dirty, draft, draftKey, offered]);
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
  const [chosenBuilt, setBuilt] = useState(1);
  // If the number of floors is lowered below the floors already built, at least one floor stays new.
  const built = Math.max(1, Math.min(chosenBuilt, inputs.floors - 1));
  // With one floor there is nothing to add, so the printout shows the whole building.
  const [partOptions, setPartOptions] = useState<PartOptions>({});
  // With one floor there is nothing to add; 'start' prints as the whole building it is.
  const printedPart: Exclude<CostPart, 'start'> = (part === 'addFloors' && inputs.floors < 2) || part === 'start' ? 'building' : part;
  function choosePart(p: CostPart) {
    setPart(p);
    // Only one floor and one flat now: the whole building of that size, with its own foundation.
    if (p === 'start') {
      if (inputs.floors !== 1 || inputs.units !== 1) changeInputs({ floors: 1, units: 1 });
      return;
    }
    if (p !== 'addFloors') return;
    // The number of floors is the total when the work is finished, so there must be at least one new floor.
    const b = Math.min(Math.max(1, chosenBuilt), MAX_FLOORS - 1);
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
        // The rooms asked for are kept, so a larger area later gets them back. Only the estimate's own fields are sent:
        // the estimator's working values (pileRaft, quakePiles, pileClayShare) are worked out again when it is opened.
        p_inputs: valuesToSave(inputs, entered),
        p_confirmed: confirmed, p_soil_report: soil || null,
      });
      // The result as saved, so a later change of rules or rates shows the old and the new total. Not saving it does
      // not stop the estimate being saved.
      const [stored] = await backend.select<Estimate>('estimates', { eq: { id } });
      try {
        await backend.rpc('set_estimate_totals', { p_id: id, p_revision: stored.revision, p_totals: totalsSnapshot(result, inputs, source, bearingSource, today()) });
      } catch (e) { console.warn('The totals could not be kept with the estimate.', e); }
      // The prices the admin changed here become the market price from today, for the estimates made after this one.
      const prices = me!.role === 'super_admin' && !backend.viewing
        ? Object.keys(draft.raw ?? {}).filter((k) => /^rate/.test(k) && FIELD_BY_KEY[k]?.type === 'number' && typeof inputs[k] === 'number'
          && defaults[k] && !same(inputs[k], defaults[k].value))
        : [];
      let kept = true;
      for (const k of prices) {
        try { await backend.rpc('set_market_rate', { p_key: k, p_value: inputs[k] }); } catch { kept = false; }
      }
      drafts.delete(draftKey);
      keepDraft(draftKey, null);
      notify(!prices.length ? tr('এস্টিমেট সেভ হয়েছে।', 'Estimate saved.')
        : kept ? tr(`এস্টিমেট সেভ হয়েছে। নতুন ${prices.length}টি দাম আজকের বাজারদর হিসেবে রাখা হয়েছে, পরের এস্টিমেটে এগুলোই বসবে।`, `Estimate saved. The ${prices.length} new price${prices.length === 1 ? '' : 's'} are kept as today's market price, for the next estimates.`)
          : tr('এস্টিমেট সেভ হয়েছে, কিন্তু সব নতুন দাম বাজারদর হিসেবে রাখা যায়নি। সেটিংসে দেখুন।', 'Estimate saved, but not every new price could be kept as the market price. Check Settings.'), kept ? undefined : 'bad');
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
      // A refused value that is not a field the user can change: a plain message, and the value's name in the log.
      if (e instanceof BackendError && e.code === 'estimate_invalid' && e.detail && !FIELD_BY_KEY[e.detail]) {
        console.warn(`save_estimate refused the value ${e.detail}`);
        notify(tr('এস্টিমেটটি সেভ করা যায়নি: অ্যাপের নিজে হিসাব করা একটি মান গ্রহণ করা হয়নি। আবার চেষ্টা করুন; আবার হলে জানান।',
          'The estimate could not be saved: a value the app works out itself was not accepted. Try again; if it happens again, report it.'), 'bad');
        return;
      }
      notify(explain(e, Object.fromEntries(FIELDS.map((f) => [f.key, f.label[lang]]))), 'bad');
      if (!name.trim()) document.getElementById('est-name')?.focus();
    }
  }

  const title = name.trim() || tr('নতুন এস্টিমেট', 'New estimate');
  async function copy() {
    const text = resultRows(title, result, inputs, lang, false).map((r) => r.join('\t')).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      notify(tr('টেবিল কপি হয়েছে।', 'Table copied.'));
    } catch {
      setCopyFallback(text);
    }
  }

  const confirm = (values: Inputs) => setDraft((d) => ({ ...d, confirmed: { ...confirmed, ...values } }));
  const onRates = me!.role === 'super_admin' && !backend.viewing ? () => setAsking('prices') : undefined;
  const reportName = (r: SoilReport) => [r.ref_no, lang === 'en' ? r.title_en || r.title : r.title, !r.project_id && r.site_name].filter(Boolean).join(' · ');
  const uploadButton = canUpload && (
    <button type="button" className="btn btn-primary" onClick={() => setAsking('soil')}>
      <Upload size={16} aria-hidden />{soil ? tr('নতুন রিপোর্ট আপলোড', 'Upload a new report') : tr('মাটির রিপোর্ট আপলোড', 'Upload soil report')}
    </button>
  );
  // Rooms or shops are named by their count and use, not as a building (combined round, 2026-12-21).
  const rooms = roomsText(inputs);
  const shownTitle = saved || name.trim() ? title
    : rooms ? tr(`${rooms.bn}: এস্টিমেট`, `${rooms.en[0].toUpperCase()}${rooms.en.slice(1)}: estimate`)
    : tr(`${inputs.floors} তলা ভবনের এস্টিমেট`, `${inputs.floors}-floor building estimate`);
  const linkedProject = projects.find((p) => p.id === project);
  const linkedReport = reports.find((r) => r.id === soil);
  const rates = FIELDS.filter((f) => /^rate/.test(f.key) || f.key === 'labourPct').map((f): RateRow => {
    const d = defaults[f.key];
    return {
      key: f.key, name: f.label[lang], unit: unitName(f.unit, lang),
      source: (lang === 'bn' ? d?.source_bn : d?.source_en) ?? '', date: d?.price_date ?? d?.updated_at ?? null, own: !same(inputs[f.key], d?.value),
    };
  });
  return (
    <>
    <EstimateReport
      title={printedPart === 'building' ? (part === 'start' ? `${tr(PART_NAMES.start[0], PART_NAMES.start[1])} · ${shownTitle}` : shownTitle) : `${tr(PART_NAMES[printedPart][0], PART_NAMES[printedPart][1])} · ${shownTitle}`} refNo={saved?.ref_no ?? ''} valid={valid} inputs={inputs} result={result}
      capacity={capacity} review={reviewText(choice)} part={printedPart} built={built} partOptions={partOptions} roomPlan={roomPlan} soilWarnings={[...flags.map((f) => [f.text[0], f.text[1]] as [string, string]), ...extraSoil]}
      address={linkedProject ? typed(lang === 'en' ? linkedProject.location_en || linkedProject.location : linkedProject.location) : ''}
      soilInfo={soil && soilDoc.data?.doc ? {
        boreholes: soilDoc.data.doc.boreholes.length, water: designWater(soilDoc.data.doc)?.depth ?? null,
        bearingTop: bearingLayer(soilDoc.data.doc)?.top ?? null, weakest: capacity?.lowest_borehole ?? shallow?.borehole ?? null,
      } : null}
      why={[choice.why.bn, choice.why.en]} warn={choice.warn ? [choice.warn.bn, choice.warn.en] : null} warnInfo={!!choice.warnInfo}
      rates={rates.map((x) => ({ key: x.key, name: x.name, unit: x.unit, date: x.date }))}
      guide={{ perPileKn: useDesign ? null : perPileKn, fromReport: source === 'report', soil: soilFacts, loadTest: useDesign ? null : loadTest, sizeWhy: useDesign || !planned?.tooMany ? null : pileSizeWhy(planned.tooMany, planned.patch) }}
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
        <button type="button" className="btn" disabled={!valid} onClick={() => downloadCsv(resultRows(title, result, inputs, lang, true, Boolean(soil)), 'estimate')}><FileSpreadsheet size={16} aria-hidden />CSV</button>
        <button type="button" className="btn" disabled={!valid} onClick={() => { void document.fonts.ready.then(() => window.print()); }}><Printer size={16} aria-hidden />{tr('প্রিন্ট', 'Print')}</button>
        {dirty && <button type="button" className="btn" onClick={() => setAsking('discard')}><RotateCcw size={16} aria-hidden />{tr('পরিবর্তন বাদ দিন', 'Discard')}</button>}
        <ActionButton className="btn btn-primary" disabled={!dirty && Boolean(saved)} onClick={save}><Save size={16} aria-hidden />{tr('সেভ করুন', 'Save')}</ActionButton>
      </PageHeader>
      {offered && (
        <Notice tone="warn" className="mb-3" data-testid="old-draft">
          <p>{(() => {
            const o = offered.raw ?? {};
            const parts = [o.floors != null && tr(`${o.floors} তলা`, `${o.floors} floors`), o.units != null && tr(`প্রতি তলায় ${o.units}টি ফ্ল্যাট`, `${o.units} flats a floor`),
              o.unitArea != null && tr(`${o.unitArea} বর্গফুট`, `${o.unitArea} sq ft`), o.plotKatha != null && tr(`${o.plotKatha} কাঠা`, `${o.plotKatha} katha`)].filter(Boolean).join(', ');
            return tr(`আগের একটি সেভ না করা এস্টিমেট রাখা আছে${offered.name ? ` ("${offered.name}")` : ''}${parts ? `: ${parts}` : ''}। সেটি চালিয়ে যাবেন, না নতুন শুরু করবেন?`,
              `An earlier unsaved estimate is kept${offered.name ? ` ("${offered.name}")` : ''}${parts ? `: ${parts}` : ''}. Continue it, or start a new one?`);
          })()}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" onClick={() => { setDraft(offered); setOffered(null); }}>{tr('আগেরটি চালিয়ে যান', 'Continue the earlier one')}</button>
            <button type="button" className="btn" onClick={() => { drafts.delete(draftKey); if (!dirty) keepDraft(draftKey, null); setOffered(null); }}>{tr('নতুন শুরু করুন', 'Start a new one')}</button>
          </div>
        </Notice>
      )}
      {/* The building at a glance, as a client would first ask about it. */}
      <ul className="flex flex-wrap gap-2 text-sm" aria-label={tr('ভবনের সারাংশ', 'The building at a glance')}>
        {([
          [Building, tr(`${formatNumber(fitted.floors)} তলা`, fitted.floors === 1 ? '1 floor' : `${formatNumber(fitted.floors)} floors`)],
          ...(fitted.buildingType === 'room'
            ? [[House, tr(`একটি ঘর, ভেতরে ${formatNumber(fitted.unitArea)} বর্গফুট`, `One room, ${formatNumber(fitted.unitArea)} sq ft inside`)]]
            : [[House, tr(`প্রতি তলায় ${formatNumber(fitted.units)}টি ফ্ল্যাট`, fitted.units === 1 ? '1 flat a floor' : `${formatNumber(fitted.units)} flats a floor`)],
              [Ruler, tr(`প্রতিটি ${formatNumber(fitted.unitArea)} বর্গফুট`, `${formatNumber(fitted.unitArea)} sq ft each`)]]),
          ...(landText(fitted) ? [[Landmark, tr(...landText(fitted)!)]] : []),
          [Layers, soil ? tr('মাটির রিপোর্ট আছে', 'Soil report added') : tr('মাটির রিপোর্ট নেই', 'No soil report')],
        ] as [LucideIcon, string][]).map(([Icon, text]) => (
          <li key={String(text)} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 shadow-xs">
            <Icon size={15} className="text-accent" aria-hidden />{text}
          </li>
        ))}
      </ul>
      {/* Name, project and soil report side by side in one short row, so the figures below come into view sooner. */}
      <Card className="no-print">
        <div className="grid gap-x-5 gap-y-4 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.5fr)]">
          <div className="min-w-0">
            <label htmlFor="est-name" className="mb-1.5 flex items-center gap-1.5 text-sm font-medium"><ClipboardList size={15} className="text-accent" aria-hidden />{tr('এস্টিমেটের নাম', 'Estimate name')}<span className="text-bad" aria-hidden>*</span></label>
            <input id="est-name" className="input" maxLength={120} placeholder={shownTitle} value={name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} />
          </div>
          <div className="min-w-0">
            <label htmlFor="est-project" className="mb-1.5 flex items-center gap-1.5 text-sm font-medium"><FolderKanban size={15} className="text-accent" aria-hidden />{tr('প্রকল্প', 'Project')}<span className="text-xs font-normal text-muted">({tr('ঐচ্ছিক', 'optional')})</span></label>
            <select id="est-project" className="input" value={project} onChange={(e) => { const id = e.target.value; setDraft((d) => ({ ...d, project: id })); chooseSoil(id ? projectReport(id)?.id ?? '' : ''); }}>
              <option value="">{tr('কোনো প্রকল্প নয়', 'No project')}</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {typed(p.name)}</option>)}
            </select>
          </div>
          <div className="min-w-0 md:col-span-2 xl:col-span-1">
            <p className="mb-1.5 flex items-center gap-1.5 text-sm font-medium"><Layers size={15} className="text-accent" aria-hidden />{tr('মাটির রিপোর্ট', 'Soil report')}</p>
            <div className="flex flex-wrap items-center gap-2">
              <p
                id="est-soil"
                className={`flex min-h-10 min-w-0 flex-1 basis-40 items-center gap-2 rounded-lg px-3 text-sm ${soil ? 'bg-good-soft text-ink' : 'border border-dashed border-line text-muted'}`}
              >
                <span className={`size-2 shrink-0 rounded-full ${soil ? 'bg-good' : 'bg-warn'}`} aria-hidden />
                <span className="truncate">{linkedReport ? reportName(linkedReport) : soil ? tr('যুক্ত রিপোর্টটি দেখা যাচ্ছে না', 'The linked report is not available') : tr('এখনো আপলোড হয়নি', 'Not uploaded yet')}</span>
              </p>
              {uploadButton}
              {soil && <Link to={`/soil/${soil}`} className="btn"><FileText size={16} aria-hidden />{tr('রিপোর্ট দেখুন', 'Open report')}</Link>}
            </div>
          </div>
          <p className="-mt-2 text-xs text-muted md:col-span-2 xl:col-span-3 xl:text-end">
            {project
              ? tr('এই প্রকল্পের মাটির রিপোর্ট নিজে থেকে যুক্ত হয়। রিপোর্টটি শুধু এই প্রকল্পের।', 'The project’s soil report is used. It belongs to this project only.')
              : tr('এই জমির রিপোর্ট আপলোড করুন। এটি শুধু এই এস্টিমেটের থাকবে, অন্য কোনো এস্টিমেটে দেখাবে না।', 'Upload the report for this site. It stays with this estimate only and is not shown in any other.')}
          </p>
          <div className="md:col-span-2 xl:col-span-3">
            {!soil && (source === 'assumedPiles' || source === 'footing' || source === 'raft' || source === 'strip') && (
              <p className={`rounded-xl px-4 py-2.5 text-sm ${source === 'assumedPiles' ? 'bg-warn-soft font-medium' : 'bg-sunken text-muted'}`}>{source === 'assumedPiles' && planned
                ? tr(`মাটির রিপোর্ট নেই, তাই এই ${fitted.floors} তলা ভবনের ওজনে ধরে নেওয়া মাটিতে (অ্যাপের দুটি নমুনা মাটির রিপোর্টের SPT, যেটায় কম আসে) পাইল ধরা হয়েছে: ${planned.patch.pileCount}টি পাইল, ${Math.round(Number(planned.patch.pileDia) * 1000)} মিমি × ${planned.patch.pileLength} মিটার। আনুমানিক, মাটির রিপোর্ট লাগবে।`,
                  `There is no soil report, so for this ${fitted.floors}-floor building's weight piles on an assumed soil (the SPT readings of the app's two sample soil reports, the lower of the two) are counted: ${planned.patch.pileCount} piles, ${Math.round(Number(planned.patch.pileDia) * 1000)} mm × ${planned.patch.pileLength} m. Approximate, soil report needed.`)
                : source === 'strip'
                  ? tr('ছোট কাজ: ভারবাহী ইটের দেয়াল, নিচে ইটের ধাপ ফুটিং। এর জন্য মাটির রিপোর্ট লাগে না; ফুটিংয়ের মাপ প্রকৌশলীর সাথে মিলিয়ে নিন।', 'A small job: load-bearing brick walls on a stepped brick footing. It needs no soil report; check the footing size with an engineer.')
                : source === 'footing'
                  ? tr('মাটির রিপোর্ট নেই; এই ছোট ভবন ধরে নেওয়া মাটির মানে ফুটিংয়ে ধরা হয়েছে। রিপোর্ট দিলে সঠিক হিসাব হবে।', 'There is no soil report; this small building is put on footings on an assumed soil value. With a report, the numbers will be right.')
                  : tr('মাটির রিপোর্ট নেই; এই ভবন ধরে নেওয়া মাটির মানে র‍্যাফটে ধরা হয়েছে। রিপোর্ট দিলে সঠিক হিসাব হবে।', 'There is no soil report; this building is put on a raft on an assumed soil value. With a report, the numbers will be right.')}</p>
            )}
          </div>
        </div>
      </Card>

      <div className="grid items-start gap-5 lg:grid-cols-2">
        {/* The building view (design round): first on a narrow screen, above the values; on a wide screen at the top of
            the right column, kept in view while the results scroll under it (it folds away). */}
        {!blocked && (
          <div className="min-w-0 lg:col-start-2 lg:row-start-1">
            <BuildingView inputs={inputs} result={result} model={model} drawing={drawing} title={title} waterTableM={summary?.design?.value ?? summary?.groundwater ?? null}
              isAdmin={me!.role === 'super_admin' && !backend.viewing} onUsePlan={changeInputs} />
          </div>
        )}
        {/* On a wide screen the values stay in view beside the long results, with their own scroll. */}
        <section className="slim-scroll min-w-0 space-y-3 lg:sticky lg:top-18 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:max-h-[calc(100dvh-5.5rem)] lg:overflow-y-auto lg:pe-1" aria-label={tr('মান দিন', 'Enter values')}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-lg font-semibold"><SlidersHorizontal size={20} className="text-accent" aria-hidden />{tr('মান দিন', 'Enter values')}</h2>
            <button type="button" className="btn" onClick={() => setAsking('rates')}><RefreshCw size={16} aria-hidden />{tr('এখনকার দর বসান', 'Use current rates')}</button>
          </div>
          {SECTIONS.map((s, n) => (
            <Fragment key={s.id}>
            {s.id === 'works' && me!.role === 'super_admin' && <RateSources inputs={inputs} rates={rates} onRates={onRates} />}
            <Part id={s.id} n={n + 1} title={s.name[lang]} note={s.note?.[lang]} open={n === 0} problems={shownFields(s.fields).filter((f) => errors[f.key]).length}>
              <div className="grid gap-4 sm:grid-cols-2">
                {shownFields(s.fields).map((f) => (
                  <InputBox
                    key={f.key} field={shownField(f, raw)} value={byModeEmpty(f, raw) ? parsed[f.key] : raw[f.key]} error={errors[f.key]} source={defaults[f.key]} isDefault={byModeEmpty(f, raw) || same(parsed[f.key], defaults[f.key]?.value)} onChange={(v) => changeInput(f.key, v)}
                    locked={f.key === 'withPiling' ? pilingSwitch(fitted, source, choice.needed ?? null).locked : null}
                    placeholder={f.key === 'openingArea' ? tr(`অটো: ${formatNumber(openingsFromRooms(inputs))}`, `Auto: ${formatNumber(openingsFromRooms(inputs))}`) : undefined}
                  />
                ))}
              </div>
              {s.id === 'soil' && <SoilHelp inputs={inputs} summary={summary} />}
              {s.id === 'piling' && (
                <>
                  {source !== 'design' && (
                    <Notice tone={source === 'none' ? 'bad' : choice.warn ? 'warn' : undefined} className="mt-4">
                      {tr('ফাউন্ডেশন: ', 'Foundation: ')}{choice.why[lang]}{choice.warn && <> {choice.warn[lang]}</>}
                      {deepPileNote(inputs) && <strong className="mt-1 block" data-deep-piles>{deepPileNote(inputs)![lang]}</strong>}
                      {shallow && <> {tr(
                        `মাটির রিপোর্টের SPT থেকে ভারবহন ক্ষমতা: ${shallow.borehole}, ${Number(shallow.depth.toFixed(1))} মিটারে ${shallow.soil === 'sand' ? 'বালি' : shallow.soil === 'silt' ? 'পলি' : 'কাদা'}, ${shallow.factor} × N ${shallow.n} = ${shallow.bearing} কিলোনিউটন/বর্গমিটার${ownBearing ? `; আপনার দেওয়া ${formatNumber(Number(inputs.soilBearing))} ব্যবহার হচ্ছে` : ''}।`,
                        `Bearing capacity from the soil report's SPT: ${shallow.borehole}, ${shallow.soil} at ${Number(shallow.depth.toFixed(1))} m, ${shallow.factor} × N ${shallow.n} = ${shallow.bearing} kN/m²${ownBearing ? `; the ${formatNumber(Number(inputs.soilBearing))} you entered is used` : ''}.`)}</>}
                      {tested && !ownBearing && <> {tr(
                        `${tested.borehole}-এ ${Number(tested.depth.toFixed(1))} মিটারে কাদার চাপশক্তি পরীক্ষায় ${formatNumber(tested.qu ?? 0)} কিলোপ্যাসকেল, তা থেকে মাটি নেয় ${tested.bearing} কিলোনিউটন/বর্গমিটার; কম বলে এটিই ধরা হয়েছে।`,
                        `A strength test of the clay in ${tested.borehole} at ${Number(tested.depth.toFixed(1))} m gives ${formatNumber(tested.qu ?? 0)} kPa, so the soil carries ${tested.bearing} kN/m²; it is lower, so it is used.`)}</>}
                    </Notice>
                  )}
                  {flags.map((f) => <Notice key={f.id} tone={f.level === 'serious' ? 'bad' : 'warn'} className="mt-4">{tr(f.text[0], f.text[1])}</Notice>)}
                  {extraSoil.map((w) => <Notice key={w[1]} tone="warn" className="mt-4">{tr(w[0], w[1])}</Notice>)}
                  {design && (
                    <Notice tone={useDesign && designMatches ? 'good' : 'warn'} className="mt-4">
                      {tr(`প্রকল্পের কাঠামোর নকশা (6 নম্বর ধাপে সই করা): ${design.pile_count}টি ${design.pile_type === 'bored' ? 'বোরড' : 'প্রিকাস্ট'} পাইল, ব্যাস ${design.diameter_m} মিটার, দৈর্ঘ্য ${design.length_m} মিটার। লোড টেস্ট ${design.load_test === 'required' ? 'লাগবে' : 'লাগবে না'}।`,
                        `The project’s structural design (signed at step 6): ${design.pile_count} ${design.pile_type} piles, ${design.diameter_m} m wide and ${design.length_m} m long. Load test ${design.load_test === 'required' ? 'needed' : 'not needed'}.`)}
                      {design.floors == null && useDesign && ' ' + tr('নকশাটি কত তলার জন্য, তা রেকর্ডে নেই; প্রকৌশলীর কাছে মিলিয়ে নিন।', 'The record does not say how many floors the design is for; check with the engineer.')}
                      {!useDesign && ' ' + (foundationFloors === 0
                        ? (source === 'footing' ? tr('ফাউন্ডেশন 0 তলার জন্য দেওয়া হয়েছে, তাই এই পাইলের নকশা ব্যবহার হচ্ছে না; ফুটিং ধরা হয়েছে।', 'The foundation is set for 0 floors, so this pile design is not used; footings are counted instead.')
                          : source === 'raft' ? tr('ফাউন্ডেশন 0 তলার জন্য দেওয়া হয়েছে, তাই এই পাইলের নকশা ব্যবহার হচ্ছে না; র‍্যাফট ধরা হয়েছে।', 'The foundation is set for 0 floors, so this pile design is not used; a raft is counted instead.')
                          : source === 'none' ? tr('ফাউন্ডেশন 0 তলার জন্য দেওয়া হয়েছে, তাই এই পাইলের নকশা ব্যবহার হচ্ছে না; কোনো ফাউন্ডেশন ধরা যায়নি।', 'The foundation is set for 0 floors, so this pile design is not used; no foundation could be counted.')
                          : tr('ফাউন্ডেশন 0 তলার জন্য দেওয়া হয়েছে, তাই এই পাইলের নকশা ব্যবহার হচ্ছে না; ফুটিং বা র‍্যাফট ধরে না, তাই এখনকার তলার জন্য পাইল আবার হিসাব করা হয়েছে।', 'The foundation is set for 0 floors, so this pile design is not used; footings and a raft will not do, so piles are worked out again for the floors built now.'))
                        : tr(`নকশাটি ${design.floors} তলার জন্য সই করা, কিন্তু ফাউন্ডেশন এখন ${foundationFloors} তলার জন্য। তাই পাইল আবার হিসাব করা হয়েছে; প্রকৌশলীকে দিয়ে নকশা ঠিক করিয়ে নিন।`,
                          `The design was signed for ${design.floors} floors, but the foundation is now for ${foundationFloors}. So the piles are worked out again; ask the engineer to revise the design.`))}
                      {useDesign && !designMatches && (
                        <button type="button" className="btn btn-primary mt-2 flex" onClick={() => {
                          const values = { pileCount: design.pile_count, pileType: design.pile_type, pileDia: design.diameter_m, pileLength: design.length_m, ...(design.pile_type === 'bored' ? { pileShape: 'round' } : {}) };
                          changeInputs(values);
                          confirm(values);
                        }}>{tr('নকশার মান বসান', 'Use the design values')}</button>
                      )}
                    </Notice>
                  )}
                  {!useDesign && planned?.tooMany && (
                    <Notice className="mt-4">{tr(...pileSizeWhy(planned.tooMany, planned.patch))}</Notice>
                  )}
                  {!useDesign && source === 'report' && perPileKn && Number(inputs.pileUntestedShare) > 0 && inputs.pileLoadTest !== true && (
                    <Notice className="mt-4" data-testid="untested-share">{tr(
                      `রিপোর্টে লেখা: পাইল লোড টেস্ট না হলে পাইলের ক্ষমতার ${Math.round(Number(inputs.pileUntestedShare) * 100)}% ধরতে হবে। লোড টেস্ট হবে না, তাই রিপোর্টের মান ${knOf(perPileKn / Number(inputs.pileUntestedShare))}-এর বদলে একটি পাইলে ${knOf(perPileKn)} ধরা হয়েছে।`,
                      `The report says: without a pile load test, take ${Math.round(Number(inputs.pileUntestedShare) * 100)}% of the pile capacity. No load test is planned, so ${knOf(perPileKn)} a pile is used instead of the report's ${knOf(perPileKn / Number(inputs.pileUntestedShare))}.`)}</Notice>
                  )}
                  {working.length > 1 && <PileWorkingTable rows={working} chosen={inputs.pileLoadTest === true} />}
                  {!useDesign && loadTest && (
                    <Notice className="mt-4">
                      {hasUntestedRule(capacity, inputs)
                        ? tr(`পরামর্শ: পাইল লোড টেস্ট করলে রিপোর্টের "টেস্ট না হলে ${Math.round(Number(inputs.pileUntestedShare) * 100)}%" নিয়ম উঠে যায়। তখন পাইল ${loadTest.before}টি থেকে কমে প্রায় ${loadTest.after}টি লাগবে, টেস্টের খরচ বাদেও প্রায় ${wholeMoney(loadTest.saving)} কম। চাইলে ওপরে "পাইল লোড টেস্ট করা হবে" চালু করুন।`,
                          `Tip: a pile load test lifts the report's rule of ${Math.round(Number(inputs.pileUntestedShare) * 100)}% for untested piles. About ${loadTest.after} piles would then do instead of ${loadTest.before}, about ${wholeMoney(loadTest.saving)} less even after the test's cost. To use it, turn on "A pile load test will be done" above.`)
                        : tr(`পরামর্শ: পাইল লোড টেস্ট করলে নিরাপত্তা গুণক রিপোর্টের মান থেকে ${testedFs(inputs)}-এ নামানো যায়। তখন পাইল ${loadTest.before}টি থেকে কমে প্রায় ${loadTest.after}টি লাগবে, টেস্টের খরচ বাদেও প্রায় ${wholeMoney(loadTest.saving)} কম। চাইলে ওপরে "পাইল লোড টেস্ট করা হবে" চালু করুন।`,
                          `Tip: with a pile load test the safety factor can come down from the report's to ${testedFs(inputs)}. About ${loadTest.after} piles would then do instead of ${loadTest.before}, about ${wholeMoney(loadTest.saving)} less even after the test's cost. To use it, turn on "A pile load test will be done" above.`)}
                    </Notice>
                  )}
                </>
              )}
              {s.id === 'layout' && <AutoPlan inputs={inputs} source={source} onUse={backend.viewing ? undefined : changeInputs} />}
              {s.id === 'layout' && coverage &&<Notice tone={coverage.high ? 'warn' : undefined} className="mt-4">{tr(coverage.text[0], coverage.text[1])}</Notice>}
              {s.id === 'layout' && far?.high && <Notice tone="warn" className="mt-4">{tr(far.text[0], far.text[1])}</Notice>}
              {s.id === 'layout' && foundationFloors !== Number(inputs.floors) && source !== 'strip' && (
                <Notice className="mt-4">{foundationFloors === 0
                  ? (source === 'footing' ? tr(`ফাউন্ডেশন 0 তলার জন্য: পাইল নেই, কলামের নিচে ফুটিং ধরা হয়েছে। এখন ${inputs.floors} তলা।`, `Foundation for 0 floors: no piles, footings under the columns. ${inputs.floors} floors built now.`)
                    : source === 'raft' ? tr(`ফাউন্ডেশন 0 তলার জন্য: পাইল নেই, পুরো ভবনের নিচে র‍্যাফট ধরা হয়েছে। এখন ${inputs.floors} তলা।`, `Foundation for 0 floors: no piles, a raft under the whole building. ${inputs.floors} floors built now.`)
                    : source === 'none' ? tr(`ফাউন্ডেশন 0 তলার জন্য: এই মাটিতে ফুটিং, র‍্যাফট বা পাইল কোনোটাই ধরে না। এখন ${inputs.floors} তলা।`, `Foundation for 0 floors: on this soil neither footings, a raft nor piles will do. ${inputs.floors} floors built now.`)
                    : tr(`ফাউন্ডেশন 0 তলার জন্য: এই মাটিতে ফুটিং বা র‍্যাফট ধরে না, তাই এখনকার ${inputs.floors} তলার ভারে পাইল ধরা হয়েছে।`, `Foundation for 0 floors: on this soil neither footings nor a raft will do, so piles are counted for the ${inputs.floors} floors built now.`))
                  : tr(`ফাউন্ডেশন ${foundationFloors} তলার জন্য; এখন ${inputs.floors} তলা। পাইল ও পাইল ক্যাপ ${foundationFloors} তলার ভারে, কলাম ও বাকি সব ${inputs.floors} তলার হিসাবে।`,
                    `Foundation designed for ${foundationFloors} floors; ${inputs.floors} built now. Piles and pile caps carry ${foundationFloors} floors; columns and everything else are for ${inputs.floors}.`)}</Notice>
              )}
              {s.id === 'layout' && foundationTooLow(parsed) && (
                <Notice tone="warn" className="mt-4">{tr('ফাউন্ডেশন এখনকার তলার চেয়ে কম তলার জন্য হতে পারে না, তাই এখনকার তলার জন্যই ধরা হয়েছে।', 'The foundation cannot be for fewer floors than are built now, so it is counted for the floors built now.')}</Notice>
              )}
              {s.id === 'layout' && roomPlan && <Notice tone="warn" className="mt-4">{tr(roomPlan[0], roomPlan[1])}</Notice>}
              {s.id === 'layout' && highRiseWarnings(parsed).map((w) => <Notice key={w.en} tone="bad" className="mt-4">{w[lang]}</Notice>)}
              {s.id === 'layout' && layoutNotes(parsed).map((w) => <Notice key={w.en} tone="warn" className="mt-4">{w[lang]}</Notice>)}
              {s.id === 'layout' && serviceWarnings(parsed).map((w) => <Notice key={w.en} tone="warn" className="mt-4">{w[lang]}</Notice>)}
              {s.id === 'walls' && wallWarnings(parsed).map((w) => <Notice key={w.en} tone="warn" className="mt-4">{w[lang]}</Notice>)}
              {s.id === 'walls' && (
                <Notice className="mt-4">
                  {useDesign ? (inputs.autoWall
                    ? tr(`রুম থেকে হিসাব চালু: প্রতি তলায় ${formatNumber(result.volumes.wallLength)} মিটার দেয়াল ধরা হয়েছে। ওপরে দেওয়া মোট ${formatNumber(inputs.wallLength)} মিটার ব্যবহার হচ্ছে না।`,
                      `Using the rooms: ${formatNumber(result.volumes.wallLength)} m of wall on each floor. The total of ${formatNumber(inputs.wallLength)} m entered above is not used.`)
                    : tr(`আপনার দেওয়া মোট চালু: প্রতি তলায় ${formatNumber(result.volumes.wallLength)} মিটার। রুমের হিসাব (${formatNumber(wallFromRooms(inputs))} মিটার) ব্যবহার হচ্ছে না।`,
                      `Using the total entered: ${formatNumber(result.volumes.wallLength)} m on each floor. The length from the rooms (${formatNumber(wallFromRooms(inputs))} m) is not used.`)) : tr(`আয়তন ও ঘর অনুযায়ী প্রতি তলায় ${formatNumber(result.volumes.wallLength)} মিটার দেয়াল ধরা হয়েছে।`, `Worked out from the size and the rooms: ${formatNumber(result.volumes.wallLength)} m of wall on each floor.`)}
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
            </Fragment>
          ))}
        </section>
        <section className="min-w-0 space-y-4 lg:col-start-2 lg:row-start-2" aria-label={tr('ফলাফল', 'Results')}>
          <h2 className="flex items-center gap-2 text-lg font-semibold"><ChartColumn size={20} className="text-accent" aria-hidden />{tr('ফলাফল', 'Results')}</h2>
          {blocked ? <Notice tone="bad" role="alert">{tr(blocked[0], blocked[1])}</Notice> : (
            <>
              {!valid && <Notice tone="bad" role="alert">{tr('কিছু মান ঠিক নেই, তাই শেষ সঠিক হিসাবটি দেখানো হচ্ছে।', 'Some values are not valid, so the last correct result is shown.')}</Notice>}
              {/* Opened unchanged, but the total is not the one saved: the rules or rates changed since (2026-12-21). */}
              {!dirty && moved && (
                <Notice tone="warn" data-testid="total-moved">{tr(
                  `বর্তমান নিয়ম ও দরে আবার হিসাব করা হয়েছে। সেভ করার সময় মোট ছিল ${wholeMoney(moved.before)}${saved?.totals?.savedOn ? ` (${formatDate(saved.totals.savedOn)})` : ''}, এখন ${wholeMoney(moved.after)}।`,
                  `Recalculated with current rules/rates. The total when saved was ${wholeMoney(moved.before)}${saved?.totals?.savedOn ? ` (${formatDate(saved.totals.savedOn)})` : ''}; now it is ${wholeMoney(moved.after)}.`)}</Notice>
              )}
              <div className={valid ? '' : 'opacity-60'}><Results result={result} inputs={inputs} pilesConfirmed review={reviewText(choice)} onPercents={() => setAsking('percents')}
                part={part} built={built} options={partOptions} onPart={choosePart} onBuilt={changeBuilt} onNewFloors={(n) => changeInputs({ floors: built + n })}
                onOptions={setPartOptions} onFoundationFloors={(n) => changeInput('foundationFloors', n)} /></div>
            </>
          )}
        </section>
      </div>

      {!blocked && (
      <>

      <ModelCard model={model} drawing={drawing} onDrawing={setDrawing} />

      <BillCard inputs={inputs} result={result} title={title} estimateId={saved?.id ?? null} compute={computeSaved} />

      <PreliminaryDesign inputs={inputs} result={result} perPileKn={useDesign ? null : perPileKn} source={source} report={Boolean(soil)} />

      <PilingEstimate inputs={inputs} result={result} sptBoth={sptBoth} />

      <SiteGuide inputs={inputs} result={result} perPileKn={useDesign ? null : perPileKn} fromReport={source === 'report'} soil={soilFacts} />

      <MaterialsByPart inputs={inputs} result={result} />
      </>
      )}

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
          fields={[]} onClose={() => setAsking(null)} onSave={async () => { setDraft({}); if (!loaded && draft.soil) forgetUnsaved(); }}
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
