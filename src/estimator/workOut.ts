/**
 * The estimate page's chain from the values entered to the values the result is worked out from: the rooms and lengths
 * that fit (space.ts), then the foundation (design.ts chooseFoundation) with the soil report and a signed design.
 * The page and the save-and-reopen test (tests/save-reopen.test.ts) both use it, so they cannot drift apart.
 */
import type { PileDesign } from '../lib/build';
import type { BearingSource, EstimateTotals } from '../lib/models';
import type { Result } from './calc';
import type { FoundationSource } from './design';
import { bearingAt, footingDepths } from '../soil/design';
import type { SoilDoc } from '../soil/model';
import { STRIP, syncDepths, type Inputs } from './calc';
import { AUTO_KEYS, chooseFoundation, designFits, forFoundation, foundationFloorsOf, planFromReport, shallowSoil, type PileChoice } from './design';
import { parseInputs, same } from './inputs';
import { FIELD_BY_KEY, FIELDS } from './fields';
import { FOOTING } from './piling';
import { fitSpace } from './space';

export interface WorkContext {
  /** The pile design signed at step 6 of the project, if any. */
  design: PileDesign | null;
  /** A soil report is chosen for the estimate. */
  report: boolean;
  /** The report's pile sizes with their capacity, once loaded. */
  plan: PileChoice[] | null;
  /** The report's readings, once loaded. */
  doc: Pick<SoilDoc, 'boreholes'> | null;
  /** The values a new estimate starts from (the configured defaults). */
  start: Inputs;
  /** The chosen report's share of the pile capacity without a load test (design round 4B), if it states one. */
  untestedShare?: number | null;
}

export function workOut(given: Inputs, c: WorkContext) {
  // The report's rule for piles without a load test, as a working value (never saved: not a field).
  const saved = c.report && Number(c.untestedShare) > 0 ? { ...given, pileUntestedShare: Number(c.untestedShare) } : given;
  const foundationFloors = foundationFloorsOf(saved);
  const useDesign = designFits(c.design, foundationFloors);
  // The values the app works out itself (not asked for unless a signed design is used) start from the defaults every
  // time, as on a new estimate. A saved estimate keeps the ones it worked out, for the list of estimates; working on
  // from those would not give the same foundation or total again (20 Dec 2026, tests/save-reopen.test.ts).
  const entered = useDesign ? saved : { ...saved, ...Object.fromEntries(AUTO_KEYS.map((k) => [k, c.start[k]])) };
  const fitted = fitSpace(entered, useDesign);
  // The report's SPT readings near footing level: the bearing capacity for footings, and soft ground that needs piles.
  const clayFactor = Number(entered.clayBearingFactor) || 6;
  const shallow = c.doc ? shallowSoil(c.doc.boreholes, clayFactor) : null;
  // At footing level a strength test (UCS) of the clay can give less than the SPT: then the lower is used.
  const atFooting = c.doc ? bearingAt(c.doc, FOOTING.depth, clayFactor) : null;
  const tested = atFooting && atFooting.method === 'ucs' && shallow && atFooting.bearing < shallow.bearing ? atFooting : null;
  // The bearing at a load-bearing wall's strip footing.
  const stripSoil = c.doc ? bearingAt(c.doc, STRIP.dig, clayFactor) : null;
  // Depths to try footings at below 1.5 m, down to firm ground.
  const depths = c.doc ? footingDepths(c.doc, clayFactor) : [];
  // The report's bearing capacity is used unless the user entered their own. A saved estimate keeps the bearing the
  // report gave (at footing level or deeper down): that one is the report's, not the user's own.
  const fromReport = [shallow?.bearing, tested?.bearing, ...depths.map((d) => d.bearing)];
  const ownBearing = !same(entered.soilBearing, c.start.soilBearing) && !(c.doc && fromReport.some((b) => b != null && same(b, entered.soilBearing)));
  const deeper = ownBearing ? [] : depths;
  const ground = shallow && !ownBearing ? { ...fitted, soilBearing: tested?.bearing ?? shallow.bearing } : fitted;
  // The best piles from the soil report for the foundation's floors, in case piles are chosen. Without a report (or
  // with one that has no pile values) chooseFoundation uses piles on the assumed soil friction instead. Worked out on
  // the report's bearing (`ground`): under a pile raft the soil carries part of the load by it. It was the default
  // bearing before 2026-12-21, so report A's soft top soil (24 kN/m²) was counted as 100 and too few piles came out.
  const pilePlan = useDesign || !c.report || !c.plan ? null : planFromReport(forFoundation(ground), c.plan);
  const choice = chooseFoundation(ground, { plan: pilePlan, soil: shallow, report: c.report, design: useDesign, strip: stripSoil, deeper });
  // Where the bearing capacity in use came from (2026-12-21, saved with the totals).
  const bearingSource: BearingSource = ownBearing ? 'user' : shallow ? 'report' : 'default';
  return { foundationFloors, useDesign, fitted, ground, shallow, tested, ownBearing, bearingSource, choice };
}

/** The result kept with a saved estimate, to show on reopening when the rules or rates have changed the total. */
export function totalsSnapshot(r: Result, inputs: Inputs, source: FoundationSource, bearingSource: BearingSource, savedOn: string): EstimateTotals {
  return {
    total: Math.round(r.cost.total), perSqft: Math.round(r.cost.perSqft), sqft: Math.round(r.volumes.area.sqft),
    foundation: source, bearing: Number(inputs.soilBearing) || 0, bearingSource, savedOn,
  };
}

/** The saved and the current total when they differ by a taka or more, or null. */
export function totalChange(saved: EstimateTotals | null | undefined, now: Result): { before: number; after: number } | null {
  if (!saved || typeof saved.total !== 'number') return null;
  const after = Math.round(now.cost.total);
  return Math.abs(after - saved.total) >= 1 ? { before: saved.total, after } : null;
}

/**
 * What is saved: only the estimate's own fields (public.estimator_inputs). The estimator also puts its own working
 * values into the inputs (such as pileRaft, a pile raft chosen for assumed piles); those are worked out again whenever
 * the estimate is opened, and the database refuses any value that is not a field. `dropped` lists what was left out.
 */
/** What the estimate page sends to save_estimate: the rooms asked for are kept, so a larger area later gets them back. */
export const valuesToSave = (inputs: Inputs, entered: Inputs): Inputs => savedInputs({
  ...inputs, bedrooms: entered.bedrooms, washrooms: entered.washrooms, kitchens: entered.kitchens, balconies: entered.balconies,
}).values;

export function savedInputs(inputs: Inputs): { values: Inputs; dropped: string[] } {
  const keys = Object.keys(inputs);
  return {
    values: Object.fromEntries(keys.filter((k) => k in FIELD_BY_KEY).map((k) => [k, inputs[k]])),
    dropped: keys.filter((k) => !(k in FIELD_BY_KEY)).sort(),
  };
}

/** The values a new estimate starts from: each field's configured default (estimate_defaults), or its own. */
export function startValues(defaults: Record<string, { value: unknown }>): Inputs {
  const values: Inputs = Object.fromEntries(FIELDS.map((f) => [f.key, defaults[f.key] ? defaults[f.key].value : f.value]));
  values.boreDepths = syncDepths(values.boreDepths, values.boreholes);
  return values;
}

/** A saved estimate as its page opens it: the start values, the saved values on top, then worked out. */
export const reopen = (saved: Inputs, context: Omit<WorkContext, 'start'>, start: Inputs) =>
  workOut(parseInputs({ ...start, ...saved }), { ...context, start });
