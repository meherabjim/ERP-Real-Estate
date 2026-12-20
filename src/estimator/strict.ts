/**
 * Checks on an estimate's loads, piles and bricks. They can show that an estimate is unsafe, but
 * never that a design is safe. Only a licensed structural engineer can decide that.
 */
import type { Backend } from '../backend/types';
import { bricksPerM3, DRY_MORTAR, type Inputs, type Result } from './calc';
import { LOADS } from './loads';

/** What the database function pile_capacity() returns. Forces are in kN. */
export interface Capacity {
  /** True when at least one borehole's value was worked out from its SPT readings. */
  from_spt?: boolean;
  /**
   * With a value from SPT readings, the weakest borehole's value by the usual method and by BNBC 2020 (Part 6, Chapter
   * 3); the lower is the one used (design_kn) [VERIFY with the engineer].
   */
  spt_usual_kn?: number | null;
  spt_bnbc_kn?: number | null;
  complete: boolean;
  boreholes: number;
  missing: string[];
  lowest_borehole?: string;
  design_kn?: number;
  conclusion_kn?: number | null;
  conclusion_above?: boolean;
  fs_used?: number;
  fs_stated?: number;
  fs_adjusted_kn?: number;
  load_tested?: boolean;
  allowable_kn?: number;
  strict_kn?: number;
  signed?: boolean;
  storeys?: number | null;
}

/** Asks the database for the capacity of one pile in this estimate. */
export const loadCapacity = (b: Backend, report: string, i: Inputs) => b.rpc<Capacity>('pile_capacity', {
  p_report: report, p_pile_type: i.pileType, p_diameter: i.pileDia, p_length: i.pileLength,
});

/** The report's capacity for many pile sizes in one call, in the same order. Sent as JSON text so it arrives as jsonb. */
export const loadCapacities = (b: Backend, report: string, pileType: string, sizes: { pileDia: number; pileLength: number }[]) =>
  b.rpc<Capacity[]>('pile_capacities', {
    p_report: report, p_pile_type: pileType, p_sizes: JSON.stringify(sizes.map((s) => ({ diameter: s.pileDia, length: s.pileLength }))),
  });

/**
 * Weight of only the concrete and brickwork in this estimate, without piles, at the unit weights of LOADS (BNBC 2020
 * Part 6, Section 2.2) [VERIFY with the engineer]. The real load is higher, because people, furniture, finishes, water
 * and wind or earthquake forces are not included.
 */
export const ownWeight = (r: Result) =>
  // The ground-floor slab lies on the ground, so it does not load the piles.
  (r.volumes.concreteTotal - r.volumes.concrete.pile - r.volumes.concrete.groundSlab) * LOADS.concrete
  + (r.volumes.wall + r.volumes.parapet) * LOADS.brick;

/** The floor finishes on every floor, kN: a dead load (finishLoad, BNBC 2020 Part 6, Section 2.2) [VERIFY]. */
export const finishWeight = (i: Inputs, r: Result) => (Number(i.finishLoad) || 0) * r.volumes.area.m2;

/**
 * The live load, kN: people and furniture on every floor (liveLoad, BNBC 2020 Part 6, Section 2.3, 2.0 kN/m² for homes)
 * and people on the flat roof (LOADS.liveRoof over the building's footprint) [VERIFY with the engineer].
 * Checked 2026-12-18: area.m2 is the floors times one floor's built area (calc.ts calculateAreas), with no roof in it,
 * so the roof is not already in the floors' live load and its 1.5 kN/m² over the footprint is added once, here.
 */
export const liveWeight = (i: Inputs, r: Result) => (Number(i.liveLoad) || 0) * r.volumes.area.m2 + LOADS.liveRoof * (r.volumes.footprint || 0);

/**
 * Assumed load from people, furniture and finishes: the finishes (dead) and the live load. The real load is still
 * higher, because water tanks, stairs, lifts, wind and earthquakes are not included.
 */
export const floorLoad = (i: Inputs, r: Result) => finishWeight(i, r) + liveWeight(i, r);

/**
 * Bricks and mortar in 1 m3 of wall cannot fill more than 1 m3. The mortar ratio is for dry mortar,
 * which shrinks when wet: the gaps around 241 x 114 x 70 mm bricks with 10 mm joints need 0.228 m3
 * of wet mortar, or 0.30 m3 dry.
 */
export function brickCheck(i: Inputs) {
  const brick = (i.brickLength * i.brickWidth * i.brickHeight) / 1e9;
  const count = bricksPerM3(i);
  const bricks = count * brick;
  const mortar = i.mortarRatio / DRY_MORTAR;
  return { count, bricks, mortar, filled: bricks + mortar, possible: bricks + mortar <= 1 + 1e-9 };
}

/** The safety factor the database uses for pile values worked out from SPT readings. */
export const SPT_FS = 3;
/** The safety factor a passed pile load test allows [VERIFY with the engineer against BNBC 2020 Part 6]. */
export const TESTED_FS = 2;

/**
 * The value of one pile used for the design, with one safety factor only. The report's value already has its safety
 * factor (2.5 to 3), so it is used as it is. A value worked out from SPT readings uses the engineer's factor
 * (pileSafetyFactor, 3 unless changed). When the user plans a load test (pileLoadTest), the factor comes down to 2.0
 * (loadTestSafetyFactor) unless the report has its own rule for untested piles: then the test only lifts that rule.
 * A load test already in the report counts in the database.
 */
export function pileValueKn(capacity: Capacity | null | undefined, i: Inputs): number | null {
  if (!capacity?.complete || capacity.strict_kn == null) return null;
  if (capacity.load_tested) return capacity.strict_kn;
  const used = capacity.from_spt ? SPT_FS : Math.max(Number(capacity.fs_used) || 0, Number(capacity.fs_stated) || 0);
  if (!(used > 0)) return capacity.strict_kn * untestedFactor(capacity, i);
  const own = capacity.from_spt ? Number(i.pileSafetyFactor) || SPT_FS : used;
  // A planned load test is credited once (combined round, 2026-12-21): when the report has its own rule for untested
  // piles, the test lifts that rule and the report's safety factor stays; otherwise the factor comes down to the tested
  // one (loadTestSafetyFactor, 2.0 unless changed).
  const fs = i.pileLoadTest === true && !hasUntestedRule(capacity, i) ? Math.min(own, testedFs(i)) : own;
  return (capacity.strict_kn * used) / fs * untestedFactor(capacity, i);
}

/** The safety factor a passed pile load test allows: the estimate's own value, TESTED_FS when empty. */
export const testedFs = (i: Inputs) => (Number(i.loadTestSafetyFactor) >= 1 ? Number(i.loadTestSafetyFactor) : TESTED_FS);

/** The report states its own share for piles without a load test, and its piles were not load tested already. */
export const hasUntestedRule = (capacity: Capacity | null | undefined, i: Inputs) => {
  const share = Number(i.pileUntestedShare);
  return share > 0 && share < 1 && !capacity?.load_tested;
};

/**
 * The report's own rule for piles without a load test (design round 4B, 2026-12-20): when the report says to take half
 * the capacity unless a pile load test is done, and no test is planned (pileLoadTest) or in the report, the value is
 * halved. pileUntestedShare is the estimator's working value from the chosen report (soil_reports.untested_share).
 */
export function untestedFactor(capacity: Capacity | null | undefined, i: Inputs): number {
  if (!hasUntestedRule(capacity, i) || i.pileLoadTest === true) return 1;
  return Number(i.pileUntestedShare);
}

export function pileCheck(i: Inputs, r: Result, capacity: Capacity | null) {
  const own = ownWeight(r);
  const assumed = own + floorLoad(i, r);
  const load = Math.max(assumed, i.buildingLoad ?? 0);
  const perPile = pileValueKn(capacity, i);
  return {
    own,
    assumed,
    load,
    loadTooLow: i.buildingLoad !== null && i.buildingLoad < own,
    total: perPile === null ? null : perPile * i.pileCount,
    tooFew: perPile !== null && perPile * i.pileCount < load,
    /** Lowest count that could carry this load evenly. The real design normally needs more. */
    atLeast: perPile ? Math.ceil(load / perPile) : null,
  };
}
