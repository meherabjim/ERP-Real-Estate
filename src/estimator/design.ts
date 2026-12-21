/**
 * A preliminary design, the way an engineer sizes a building before the full design: columns on a regular grid,
 * the load each column carries, the piles under each column, the pile caps and the ground-floor column size.
 * It is only for the budget and for checking the engineer's numbers. It is NOT a structural design: it leaves out
 * earthquake and wind, beams, slabs and every detail, and a licensed engineer must design the building.
 *
 * Assumptions [VERIFY with the engineer]:
 * - columns about 5 m apart both ways, on a footprint about 1.3 times as long as it is wide
 * - each column carries its share of the floor around it: a corner column 1 part, an edge column 2, an inner column 4
 * - 10% is added to the app's load for stairs, lift, water tanks and parapets
 * - at least 2 piles under each column, 3 pile widths apart, and the cap 150 mm past the piles
 * - concrete 25 MPa, steel 420 MPa, 1.5% steel in columns; the column is sized for 1.2 × dead + 1.6 × live load
 *   (BNBC 2020 Part 6, Section 2.7), dead and live kept apart; the loads are those of loads.ts
 */
import { calculateEstimate, homeCount, type Inputs, type Result, isLoadBearing, LOAD_BEARING_PATCH, SMALL_JOB, STRIP } from './calc';
import { jobSqft } from './room';
import { capDetail, capSize, columnGrid, DETAIL, pileRoom, FOOTING, footingDetail, footingSize, groupFactor, pilesFor, pilesPerColumn, clayShareOf } from './piling';
import type { Text } from './fields';
import { finishWeight, floorLoad, hasUntestedRule, liveWeight, ownWeight, pileValueKn, SPT_FS, testedFs, untestedFactor, type Capacity } from './strict';
import { factoredLoad, LOADS } from './loads';
import { assumedCapacityKn, SAMPLE_PROFILES } from './assumedSoil';

/** Concrete 25 MPa, steel 420 MPa, 1.5% steel in a column [VERIFY with the engineer]. Loads: loads.ts. */
export const DESIGN = { fc: 25, fy: 420, steel: 0.015 };

export interface Design {
  footprintM2: number; lengthM: number; widthM: number;
  columnsX: number; columnsY: number; columns: number;
  /** Total load on the piles, kN. */
  load: number;
  /** Load on the most loaded (inner) column, kN, unfactored (dead + live). */
  columnLoad: number;
  /** Of the total load, the dead load (own weight, finishes, the roof tank) and the live load, kN. */
  dead: number; live: number;
  /** The most loaded column's factored load for its size, 1.2 D + 1.6 L (BNBC 2020 Part 6, Section 2.7), kN. */
  factoredColumnLoad: number;
  /** One part of the load: a corner column carries 1, an edge column 2, an inner column 4. kN. */
  onePart: number;
  /** Ground-floor column side, m (square). */
  columnSide: number;
  /** Steel in one ground-floor column, kg per metre of height. */
  columnSteelKgPerM: number;
  /** Null without a pile capacity from a soil report. */
  piles: null | { perColumn: { corner: number; edge: number; inner: number }; total: number; capConcrete: number;
    /** Of the total, the piles added for the earthquake under the outer columns. */
    quake: number };
}


/**
 * The building's own weight that the columns bring down to the foundation, kN: ownWeight without two things that
 * would be counted twice.
 * - Footings or a raft on the ground (no piles) carry their own weight straight to the soil, and footingSize already
 *   adds 10% for the footing and the soil on it. Counting their concrete here too made the footings bigger, which made
 *   them heavier on the next pass: a 2-floor house went to a raft. Pile caps stay in, as the piles carry them.
 * - The outer walls' part where the outer beams are (volumes.wallInBeams): the beams' concrete is already counted.
 */
export function carriedWeight(i: Inputs, r: Result): number {
  const footings = !((Number(i.pileCount) || 0) > 0) ? r.volumes.concrete.cap : 0;
  return ownWeight(r) - footings * LOADS.concrete - (r.volumes.wallInBeams ?? 0) * LOADS.brick;
}

/**
 * The roof water tank, full, kN: the engineer's value, or TANK.perHome for each home. Where 10 kN comes from (assumed,
 * [VERIFY with the engineer]): 5 people a home (as the estimate counts people for the lift), about 150 litres each a
 * day, one day stored on the roof: 750 litres, about 7.5 kN, and with the tank and its stand rounded up to 1 tonne.
 */
export const TANK = { perHome: 10 };
export function tankLoad(i: Inputs): number {
  const set = i.waterTankLoad;
  if (set !== null && set !== undefined && set !== '' && Number.isFinite(Number(set))) return Math.max(0, Number(set));
  return isLoadBearing(i) ? 0 : TANK.perHome * homeCount(i);
}

/** `perPileKn` is the strict capacity of one pile from the soil report check; `pileDia` its width in metres. */
export function preliminaryDesign(i: Inputs, r: Result, perPileKn: number | null, pileDia: number): Design {
  const { footprintM2, lengthM, widthM, columnsX, columnsY, columns, corners, edges, inner } = columnGrid(i);
  // No 10% on top any more (2026-12-17): the stairs, lift walls and parapet are already in the own weight. The roof
  // water tank is the one load the estimate did not count.
  const deadOwn = carriedWeight(i, r) + finishWeight(i, r) + tankLoad(i);
  const liveOwn = liveWeight(i, r);
  const own = deadOwn + liveOwn;
  const load = Math.max(own, i.buildingLoad ?? 0);
  // The engineer's total load (buildingLoad), when higher, keeps the same share of dead and live load.
  const scale = own > 0 ? load / own : 1;
  const dead = deadOwn * scale;
  const live = liveOwn * scale;
  // Parts of the floor: corners 1 each, edges 2, inner columns 4.
  const parts = corners + 2 * edges + 4 * inner;
  const onePart = load / parts;
  const columnShare = (inner > 0 ? 4 : edges > 0 ? 2 : 1) / parts;
  const columnLoad = load * columnShare;
  // Ground-floor column: the factored load 1.2 D + 1.6 L (BNBC 2020 Part 6, Section 2.7) over the axial strength of a
  // tied column (0.65 x 0.80 x Po, BNBC 2020 Part 6, Chapter 6) [VERIFY with the engineer].
  const factoredColumnLoad = factoredLoad(dead * columnShare, live * columnShare);
  const strength = 0.65 * 0.8 * (0.85 * DESIGN.fc * (1 - DESIGN.steel) + DESIGN.fy * DESIGN.steel); // N/mm2 of gross area
  const area = (factoredColumnLoad * 1000) / strength; // mm2
  const columnSide = Math.max(0.3, Math.ceil(Math.sqrt(area) / 50) * 0.05);
  const columnSteelKgPerM = columnSide * columnSide * DESIGN.steel * 7850;

  let piles: Design['piles'] = null;
  if (perPileKn && perPileKn > 0) {
    const share = clayShareOf(i);
    const gravity = pilesPerColumn(onePart / perPileKn, share);
    // With the earthquake on, a corner or edge column also carries the push of the sway (quakeForces). The worst
    // direction is used for all of them, as the earthquake can come from any side.
    const push = quakePilesOn(i) ? quakeForces(i, r).added : 0;
    const perColumn = push > 0 ? {
      corner: Math.max(gravity.corner, pilesFor((onePart + push) / perPileKn, share)),
      edge: Math.max(gravity.edge, pilesFor((2 * onePart + push) / perPileKn, share)),
      inner: gravity.inner,
    } : gravity;
    const count = (c: typeof gravity) => corners * c.corner + edges * c.edge + inner * c.inner;
    const total = count(perColumn);
    const cap = (n: number) => { const c = capSize(n, pileDia); return c.a * c.b * c.h; };
    const capConcrete = corners * cap(perColumn.corner) + edges * cap(perColumn.edge) + inner * cap(perColumn.inner);
    piles = { perColumn, total, capConcrete, quake: total - count(gravity) };
  }
  return { footprintM2, lengthM, widthM, columnsX, columnsY, columns, load, columnLoad, dead, live, factoredColumnLoad, onePart, columnSide, columnSteelKgPerM, piles };
}

/**
 * A rough earthquake check by the equivalent static method of BNBC 2020 Part 6, Section 2.5 (earthquake loads)
 * [VERIFY with the engineer]: Dhaka, zone
 * coefficient Z = 0.20, homes I = 1, an intermediate concrete moment frame R = 5, soft-to-medium soil (site class SD:
 * S = 1.35, TB 0.2 s, TC 0.8 s, TD 2.0 s), period T = 0.0466 h^0.9, Sa = (2/3)(Z I / R) Cs, and the base shear
 * V = Sa W with W the building's own weight and 25% of the floor load. The forces grow with height, so the turning
 * moment is about V × 0.7 h. The columns take it as push and pull in proportion to their distance from the middle
 * (M x / Σx²), and the outer row takes the most. In the working-load combination D + 0.75 L + 0.75 × 0.7 E only 0.525
 * of it is added. Wind on a heavy concrete building of up to about 15 floors is usually smaller than this.
 * The piles are checked at working loads, as their allowable values are. The members' strength combinations with the
 * earthquake stay 1.2 D + 1.0 L + 1.0 E and 0.9 D + 1.0 E (BNBC 2020 Part 6, Section 2.7; loads.ts COMBINATIONS).
 * Null without piles.
 */
export const QUAKE = { Z: 0.2, I: 1, R: 5, S: 1.35, TB: 0.2, TC: 0.8, TD: 2.0, Ct: 0.0466, m: 0.9, liveShare: 0.25, lever: 0.7, asd: 0.525 };

/** From this many floors the earthquake push on the outer columns is checked, and added to the piles when asked. */
export const QUAKE_FLOORS = 4;
/** Whether the piles under the outer columns are sized for the earthquake too (on unless turned off). */
export const quakePilesOn = (i: Inputs) => i.withQuakePiles !== false && (Number(i.buildingFloors ?? i.floors) || 0) >= QUAKE_FLOORS;

/** The earthquake forces, and the extra push on one column of the outer row that takes the most. */
export function quakeForces(i: Inputs, r: Result) {
  const q = QUAKE;
  const h = (Number(i.buildingFloors ?? i.floors) || 1) * (Number(i.columnHeight) || 3);
  const T = q.Ct * h ** q.m;
  const Cs = T <= q.TB ? q.S * (1 + (1.5 * T) / q.TB) : T <= q.TC ? 2.5 * q.S : T <= q.TD ? (2.5 * q.S * q.TC) / T : (2.5 * q.S * q.TC * q.TD) / (T * T);
  const Sa = (2 / 3) * ((q.Z * q.I) / q.R) * Cs;
  const W = ownWeight(r) + q.liveShare * (Number(i.liveLoad) || 0) * r.volumes.area.m2;
  const V = Sa * W;
  const M = V * q.lever * h;
  const g = columnGrid(i);
  // The push on one outer column when the building sways across a side B with n rows of k columns.
  const outer = (B: number, n: number, k: number) => {
    const s = B / (n - 1);
    let sum = 0;
    for (let j = 0; j < n; j += 1) sum += (-B / 2 + j * s) ** 2;
    return { dN: (M * (B / 2)) / (k * sum), columns: k };
  };
  const across = outer(g.widthM, g.columnsY, g.columnsX);
  const along = outer(g.lengthM, g.columnsX, g.columnsY);
  const worst = across.dN >= along.dN ? across : along;
  /** The extra load on one outer column in the working-load combination. */
  const added = q.asd * worst.dN;
  return { h, T, Sa, W, V, M, dN: worst.dN, columns: worst.columns, added };
}

/** The earthquake check shown with the estimate. Null without piles. */
export function earthquakeCheck(i: Inputs, r: Result) {
  const piles = Number(i.pileCount) || 0;
  if (!(piles > 0)) return null;
  const f = quakeForces(i, r);
  const d = preliminaryDesign(i, r, null, Number(i.pileDia) || 0);
  // The load one pile carries now, at least: the gravity load shared by all the piles.
  const perPile = d.load / piles;
  return {
    ...f,
    /** The extra load on an edge column, as a share of its load from the floors. */
    edgeIncrease: f.added / (2 * d.onePart),
    /** About how many more piles the outer columns on both sides may need. */
    extraPiles: 2 * Math.ceil((f.columns * f.added) / perPile),
    /** The piles in the estimate already include them (planFromReport with withQuakePiles on). */
    included: Number(i.quakePiles) > 0,
  };
}

/** The values the estimate works out itself, the way an engineer sizes the building first. */
export const AUTO_KEYS = [
  'columnCount', 'columnWidth', 'columnDepth', 'pileCount', 'capConcrete', 'footingLoad', 'footingDepth', 'pileType', 'pileShape', 'pileDia', 'pileLength',
  'beamLength', 'wallLength', 'autoWall', // from the size of the building and its rooms (space.ts)
] as const;

/**
 * The pressure under a load-bearing wall's strip footing, kN/m², at working loads (LOADS, BNBC 2020 Part 6, Section 2.2
 * and 2.3) [VERIFY with the engineer]: the building's concrete and brickwork, the strip's
 * own bricks, and the people, furniture and finishes on every floor, over the bottom of the strip. Null without a strip.
 */
export function stripPressure(i: Inputs, r: Result = calculateEstimate(i)): number | null {
  const strip = r.volumes.strip;
  if (!strip || !(strip.brick > 0)) return null;
  const area = strip.brick / STRIP.brickHeight;
  return (ownWeight(r) + strip.brick * LOADS.brick + floorLoad(i, r)) / area;
}

/**
 * The strip footing's width against the soil (combined round, phase 3 item 16): the load a metre of wall, the width it
 * needs at this bearing, and the footing's own bottom width (its brickwork's base, STRIP.widthPerThickness times the
 * wall). Null without a strip footing or a bearing.
 */
export function stripWidth(i: Inputs, bearing: number, r: Result = calculateEstimate(i)): { lineKn: number; need: number; width: number; bearing: number } | null {
  const strip = r.volumes.strip;
  if (!strip || !(strip.length > 0) || !(bearing > 0)) return null;
  const lineKn = (ownWeight(r) + strip.brick * LOADS.brick + floorLoad(i, r)) / strip.length;
  return { lineKn, need: lineKn / bearing, width: strip.brick / STRIP.brickHeight / strip.length, bearing };
}

/** Whether a building this tall can be put on footings without a soil report. */
export const footingsWithoutReport = (i: Inputs) => (i.buildingFloors ?? i.floors) <= FOOTING.maxFloors;

/**
 * Without a soil report the piles cannot be sized. A small building (up to 5 floors) gets footings on the assumed
 * bearing capacity instead; a taller one, or one whose footings would not fit between the columns, gets no foundation
 * until there is a report. The columns are always worked out. Three passes, because the columns and footings add
 * a little weight.
 */
export function frameOnly(i: Inputs, footings = true, always = false, passes = 3): Inputs {
  // The passes size the columns only (their weight changes the load a little). The foundation is worked out once, at
  // the end: its concrete never goes back into the load that sizes it (2026-12-17; before, a footing made bigger by its
  // own weight got heavier on the next pass, and a 2-floor house ended on a raft).
  let columns: Inputs = { pileCount: 0, capConcrete: 0, footingLoad: null };
  let d = preliminaryDesign({ ...i, ...columns }, calculateEstimate({ ...i, ...columns }), null, i.pileDia);
  for (let pass = 0; pass < passes; pass += 1) {
    columns = { columnCount: d.columns, columnWidth: Math.min(1, d.columnSide), columnDepth: Math.min(1, d.columnSide), pileCount: 0, capConcrete: 0, footingLoad: null };
    const next = { ...i, ...columns };
    d = preliminaryDesign(next, calculateEstimate(next), null, i.pileDia);
  }
  const { capConcrete: _c, footingLoad: _f, ...sized } = columns;
  const footing = footings && (always || footingsWithoutReport(i)) ? footingDetail({ ...i, ...sized, footingLoad: d.onePart }) : null;
  return { ...sized, footingLoad: footing ? d.onePart : null, capConcrete: footing ? Math.ceil(footing.m3 * 10) / 10 : 0 };
}

/**
 * The floors the piles and pile caps are designed for: foundationFloors, or the floors built now when it is empty.
 * 0 means no piles (footings). A foundation for fewer floors than are built now is never used: it counts as the floors
 * built now.
 */
export function foundationFloorsOf(i: Inputs): number {
  const floors = Math.max(0, Math.round(Number(i.floors) || 0));
  const f = i.foundationFloors;
  if (f === null || f === undefined || f === '' || !Number.isFinite(Number(f))) return floors;
  const n = Math.max(0, Math.round(Number(f)));
  return n === 0 ? 0 : Math.max(n, floors);
}

/** True when foundationFloors asks for less than the floors built now (other than 0), so it was not used. */
export const foundationTooLow = (i: Inputs) => {
  const n = Number(i.foundationFloors);
  return i.foundationFloors !== null && i.foundationFloors !== undefined && i.foundationFloors !== '' && n > 0 && n < Number(i.floors);
};

/**
 * Whether a pile design signed at step 6 is used as it is: only for the floors it was signed for, never for a foundation
 * of 0 floors. A design signed before its floors were recorded is used (the page says its floors are not known).
 */
export const designFits = (design: { floors?: number | null } | null, foundationFloors: number) =>
  design !== null && foundationFloors > 0 && (design.floors == null || design.floors === foundationFloors);

/** The building as tall as its foundation is designed for, to size the piles and caps with. */
export function forFoundation(i: Inputs): Inputs {
  const ff = foundationFloorsOf(i);
  return ff === 0 || ff === Number(i.floors) ? i : { ...i, floors: ff, buildingFloors: ff };
}

/**
 * The estimate's inputs with a foundation patch (piles, caps or footings) worked out for forFoundation(i). The columns
 * of the floors built now are sized for those floors, not for the foundation's.
 */
export function withFoundation(i: Inputs, patch: Inputs): Inputs {
  if (foundationFloorsOf(i) === Number(i.floors)) return { ...i, ...patch };
  const c = frameOnly(i, false);
  return { ...i, ...patch, columnCount: c.columnCount, columnWidth: c.columnWidth, columnDepth: c.columnDepth };
}

/** What the foundation is: footings, one raft (mat), piles, or none that this soil can carry. */
export type FoundationKind = 'strip' | 'footing' | 'mat' | 'pile' | 'none';

/**
 * Rules for a foundation on the ground instead of piles [VERIFY all with the engineer; section 13 of the plan]:
 * - the bearing capacity from the SPT readings between 1.5 and 3 m (footing level): sand 10 × N, clay and silt 6 × N
 *   kN/m², from the weakest borehole;
 * - soft ground (N below 4 anywhere from 1.5 to 4.5 m, in any borehole) needs piles;
 * - a raft (piling.ts) when separate footings would not fit or would cover more than half the ground, as long as the
 *   whole building's load over the raft's area stays within the bearing capacity; otherwise piles.
 * The clay factor is an engineer's setting (clayBearingFactor); 6 unless changed.
 */
export const SHALLOW = { from: 1.5, to: 3, softTo: 4.5, softN: 4, sand: 10, clay: 6 };

/** The soil near footing level, from the soil report's SPT readings. */
export interface ShallowSoil {
  /** The lowest bearing capacity, kN/m², where it is, and how it was worked out: factor × N for that soil. */
  bearing: number; borehole: string; depth: number; soil: string; n: number; factor: number;
  /** The first soft reading, if any. */
  soft: { borehole: string; depth: number; n: number } | null;
}

/** Bearing capacity and soft ground near footing level from the boreholes' SPT readings. Null without readings there. */
export function shallowSoil(holes: { code: string; spt: { depth_m: number; soil: string; n_field: number; n60?: number | null }[] }[], clay = SHALLOW.clay): ShallowSoil | null {
  let low: Omit<ShallowSoil, 'soft'> | null = null;
  let soft: ShallowSoil['soft'] = null;
  const e = 1e-9;
  for (const h of holes) {
    const near = h.spt.filter((x) => x.depth_m >= SHALLOW.from - e && x.depth_m <= SHALLOW.softTo + e).sort((a, b) => a.depth_m - b.depth_m);
    for (const x of near) {
      const n = x.n60 ?? x.n_field;
      if (n < SHALLOW.softN && !soft) soft = { borehole: h.code, depth: x.depth_m, n };
    }
    // The readings at footing level; without one, the first reading below it.
    const level = near.filter((x) => x.depth_m <= SHALLOW.to + e);
    for (const x of level.length ? level : near.slice(0, 1)) {
      const n = x.n60 ?? x.n_field;
      const factor = x.soil === 'sand' ? SHALLOW.sand : clay;
      if (!low || factor * n < low.bearing) low = { bearing: factor * n, borehole: h.code, depth: x.depth_m, soil: x.soil, n, factor };
    }
  }
  return low ? { ...low, bearing: Math.floor(low.bearing), soft } : null;
}

/** How much of the ground under the columns separate footings would cover (1 = all of it). */
export function footingShare(i: Inputs): number {
  const part = Number(i.footingLoad) || 0;
  const bearing = Number(i.soilBearing) || 0;
  const g = columnGrid(i);
  const area = g.lengthM * g.widthM;
  if (!(part > 0) || !(bearing > 0) || !(area > 0)) return 0;
  const kinds: [number, number][] = [[g.corners, 1], [g.edges, 2], [g.inner, 4]];
  return kinds.reduce((a, [n, parts]) => a + n * footingSize(part * parts, bearing).b ** 2, 0) / area;
}

/**
 * Where the foundation in the estimate comes from: the design signed at step 6 of the project, piles from the soil
 * report, footings or a raft on the ground, piles on an assumed soil friction (no report, or a report without pile
 * values), or none at all when even those piles do not fit under the building.
 */
export type FoundationSource = 'design' | 'report' | 'strip' | 'footing' | 'raft' | 'assumedPiles' | 'none';
/** Every foundation source is handled: a new one is a type error at each switch (full round, phase 2). */
export const FOUNDATION_SOURCES: readonly FoundationSource[] = ['design', 'report', 'strip', 'footing', 'raft', 'assumedPiles', 'none'];
export function unhandledSource(source: never): never {
  throw new Error(`Unhandled foundation source: ${String(source)}`);
}

/** The foundation in one line, for the automatic choices on the page. */
export function foundationLine(source: FoundationSource, floors: number): Text {
  const of = tx;
  const fl = `${floors} ${floors === 1 ? 'floor' : 'floors'}`;
  switch (source) {
    case 'design': return of('ভিত: প্রকল্পের সই করা কাঠামোর নকশা থেকে পাইল।', 'Foundation: piles from the project’s signed structural design.');
    case 'report': return of('ভিত: মাটির রিপোর্ট থেকে পাইলের সংখ্যা, ব্যাস ও দৈর্ঘ্য।', 'Foundation: the number, width and length of the piles come from the soil report.');
    case 'assumedPiles': return of('ভিত: ধরে নেওয়া মাটিতে পাইল; আনুমানিক, মাটির রিপোর্ট লাগবে।', 'Foundation: piles on an assumed soil; approximate, soil report needed.');
    case 'footing': return of(`ভিত: ${floors} তলা ভবনের জন্য ফুটিং।`, `Foundation: footings for a building of ${fl}.`);
    case 'strip': return of('ভিত: ভারবাহী ইটের দেয়ালের নিচে ইটের ধাপ ফুটিং; কলাম, বিম ও পাইল নেই।', 'Foundation: a stepped brick footing under load-bearing brick walls; no columns, beams or piles.');
    case 'raft': return of(`ভিত: ${floors} তলা ভবনের জন্য র‍্যাফট।`, `Foundation: a raft for a building of ${fl}.`);
    case 'none': return of('ভিত: ধরা যায়নি; ধরে নেওয়া পাইলও ভবনের নিচে ধরে না। মাটির রিপোর্ট লাগবে।', 'Foundation: none counted; even assumed piles do not fit under the building. A soil report is needed.');
    default: return unhandledSource(source);
  }
}

export interface FoundationChoice {
  kind: FoundationKind;
  source: FoundationSource;
  /** The piles used, from the report or on the assumed friction; null for a design or a foundation on the ground. */
  plan: PilePlan | null;
  /** The foundation's own values (piles, caps or footings, and the columns), put over the inputs. */
  patch: Inputs;
  /** The estimate's inputs with this foundation. */
  inputs: Inputs;
  why: Text;
  /** Shown as a warning: a choice the soil or the building does not support, or what is missing. */
  warn: Text | null;
  /** True when the warning is only information (shown amber, not red): combined round phase 5, 2026-12-21. */
  warnInfo?: boolean;
  /** True when nothing fitted and the closest pile raft is counted, marked [VERIFY with the engineer]. */
  closest?: boolean;
  /**
   * Why the building needs piles (the load, the number of floors or soft ground), when they were chosen for that and
   * not asked for: the piling switch cannot leave them out (2026-12-21).
   */
  needed?: Text;
  /**
   * Piling switched off with no soil report although the building is too heavy for the ground (owner's answer of
   * 2026-12-21): a raft on the assumed soil is counted, no piles, and the total is flagged red.
   */
  soilTest?: boolean;
}

/** The red line under the total when it is not final: no foundation fits (closest), or piling is off on weak soil. */
export function reviewText(c: Pick<FoundationChoice, 'closest' | 'soilTest'>): Text | null {
  if (c.soilTest) {
    return tx('মাটি পরীক্ষা করানো দরকার: মাটির রিপোর্ট নেই আর পাইলিং বন্ধ, কিন্তু এই ভার ধরে নেওয়া মাটিতে র‍্যাফটেও বেশি। সম্ভবত পাইল লাগবে; পাইলের খরচ এই মোটে নেই।',
      'Soil test recommended: there is no soil report and piling is off, but this load is too much for the assumed soil even on a raft. Piles are likely needed; their cost is not in this total.');
  }
  if (c.closest) {
    return tx('প্রকৌশলীর পর্যালোচনা দরকার: যত পাইল লাগে তা ভবনের নিচে ধরে না, তাই এই মোট চূড়ান্ত নয়। ফাউন্ডেশনের অংশে উপায়গুলো দেখুন।',
      'Needs engineer review: the piles needed do not fit under the building, so this total is not final. See the options in the foundation part.');
  }
  return null;
}

const tx = (bn: string, en: string): Text => ({ bn, en });
/** How every estimate on assumed piles is marked: on the page, the print and the list. */
export const ASSUMED_MARK = tx('আনুমানিক, মাটির রিপোর্ট লাগবে', 'approximate, soil report needed');

/** The deepest reading every borehole of the two sample reports reaches, m (27.4): below it the readings are extended. */
export const SAMPLE_DEPTH = Math.min(...SAMPLE_PROFILES.flatMap((r) => r.holes.map((h) => h.spt[h.spt.length - 1][0])));

/**
 * The owner's order of 20 Dec 2026: an estimate on the assumed soil (no soil report: pileWithoutTest) whose piles are
 * longer than the sample readings reach (SAMPLE_DEPTH, where assumedSoil.ts takes the last reading to go on) says so on
 * the page and in the print. Null otherwise; a real report is never extended.
 */
export function deepPileNote(i: Inputs): Text | null {
  if (i.pileWithoutTest !== true || !(Number(i.pileCount) > 0) || !(Number(i.pileLength) > SAMPLE_DEPTH + 0.05)) return null;
  const len = String(Number(Number(i.pileLength).toFixed(1)));
  return tx(
    `আনুমানিক, ২৭.৪ মিটারের নিচে মাটির রিপোর্ট লাগবে: পাইল ${len} মিটার লম্বা, কিন্তু নমুনা মাটির রিপোর্টের পাঠ ২৭.৪ মিটার পর্যন্ত; তার নিচে শেষ পাঠটিই চলবে ধরে নেওয়া হয়েছে।`,
    `Approximate, soil report needed below 27.4 m: the piles are ${len} m long, but the sample soil reports' readings go to 27.4 m; below that the last reading is taken to go on.`);
}
const join = (parts: Text[]): Text | null => (parts.length ? tx(parts.map((w) => w.bn).join(' '), parts.map((w) => w.en).join(' ')) : null);

const mmOf = (m: number) => String(Math.round(m * 1000));
const ftOf = (m: number) => String(Math.floor(m / 0.3048 + 1e-6));
/** The piles wanted and the room for them, for the "no foundation" warning. */
function missText(a: { plan: PilePlan | null }, lang: 'bn' | 'en'): string {
  const p = a.plan?.patch;
  if (!p) return '';
  const n = String(p.pileCount);
  return lang === 'bn' ? ` সবচেয়ে কাছের চেষ্টা: ${n}টি পাইল লাগে।` : ` The nearest try needs ${n} piles.`;
}

/** Piles on the assumed soil friction for the foundation's floors, if they fit under the building at the usual spacing. */
export function assumedPiles(i: Inputs): { plan: PilePlan | null; fits: boolean } {
  const tall = forFoundation(i);
  const plan = planFromReport(tall, assumedPileChoices(tall));
  return { plan, fits: Boolean(plan) && (plan!.patch.pileCount as number) <= pileRoom({ ...tall, ...plan!.patch }) };
}

/**
 * The foundation, chosen the way an engineer would (section 13 of the plan), for the foundation's floors
 * (foundationFloors), unless the user chose a type (foundationType 'footing', 'mat' or 'pile'; 'auto' by default):
 * 1. the design signed at step 6, when it is for these floors (`design`);
 * 2. footings, when the foundation is for at most 5 floors, the ground is not soft and they fit between the columns;
 * 3. combined footings (one long footing under each line of columns), when separate ones would not fit or would cover
 *    more than half the ground, but these leave a clear gap and cover at most 75% (piling.ts combinedDetail);
 * 4. a raft (mat), when combined footings would not do either, and the soil carries it;
 * 5. piles from the soil report (`plan`) otherwise;
 * 6. without a report (or one with no pile values), piles on the assumed soil friction (pileFriction);
 * 7. no foundation only when even those piles do not fit under the building. The total is then incomplete.
 * A foundation for 0 floors (foundationFloors) is always on the ground. `soilBearing` in the inputs is the bearing
 * capacity to use (from the report where it has one). The patch marks assumed piles with pileWithoutTest, so a saved
 * estimate still says so.
 */
/**
 * The piling switch (withPiling, 2026-12-20, the owner's order):
 * - a small load-bearing job (up to 2 floors and 400 sq ft) gets a strip footing and no piles; on 2 floors the piles
 *   are an option, off unless 'yes' (calc.ts isLoadBearing);
 * - without a soil report (or one with no pile values), 'no' never leaves the foundation out (owner, 2026-12-21): when
 *   piles are needed (by the load, the number of floors or soft ground) 'no' is refused and the piles stay counted,
 *   with the reason; when they are not needed, the footings or raft the ground carries are counted instead;
 *   'auto' counts piles when the design needs them; 'yes' always counts piles;
 * - when a soil report's pile values or a signed design need piles, they are always counted and the switch is locked;
 *   a report without pile values does not lock it (owner, 2026-12-21).
 */
export const pilingOff = (i: Inputs) => i.withPiling === 'no';
export const pilingAsked = (i: Inputs) => i.withPiling === 'yes';

/**
 * The note for a total with no foundation: only when no foundation fits at all. The piling switch never leaves the
 * foundation out (2026-12-21), so the input is not read any more.
 */
export function noFoundationNote(_i?: Inputs): Text {
  return tx('মোট খরচ অসম্পূর্ণ: কোনো ফাউন্ডেশন ধরা যায়নি, কারণ ধরে নেওয়া পাইলও ভবনের নিচে ধরে না। মাটির রিপোর্ট ও প্রকৌশলীর নকশা লাগবে। ফ্ল্যাট ও তলার ভাগেও ফাউন্ডেশন নেই।',
      'The total is incomplete: no foundation could be counted, as even assumed piles do not fit under the building. A soil report and an engineer’s design are needed. The flat and floor shares leave it out too.');
}

/**
 * How the piling switch shows on the page: hidden for a small load-bearing job of 1 floor (or one the user set to
 * load-bearing walls), and locked on, with the reason, when the soil report or a signed design needs piles.
 */
export function pilingSwitch(i: Inputs, source: FoundationSource, needed: Text | null = null): { show: boolean; locked: Text | null } {
  const small = String(i.structure ?? 'auto') === 'auto' && String(i.foundationType ?? 'auto') === 'auto'
    && (Number(i.buildingFloors ?? i.floors) || 0) <= SMALL_JOB.floors && jobSqft(i) <= SMALL_JOB.sqft;
  if (String(i.structure ?? 'auto') === 'loadBearing' || (small && (Number(i.buildingFloors ?? i.floors) || 0) < SMALL_JOB.floors)) return { show: false, locked: null };
  switch (source) {
    case 'design': return { show: true, locked: tx('সবসময় চালু: প্রকল্পের সই করা নকশায় পাইল আছে।', 'Always on: the project’s signed design has piles.') };
    case 'report': return { show: true, locked: tx('সবসময় চালু: মাটির রিপোর্ট অনুযায়ী এই ভবনে পাইল লাগে।', 'Always on: the soil report says this building needs piles.') };
    // Piles on the assumed soil are never forced (owner's rules of 2026-12-21 and 2026-12-21): without a soil report,
    // or with a report that gives no pile values, the switch stays the user's choice (default off); off, the ground's
    // foundation or a flagged raft is counted (pilingOffChoice). Only a report's own pile values ('report') lock it.
    // `needed` stays in the why.
    case 'assumedPiles': void needed; return { show: true, locked: null };
    case 'strip': case 'footing': case 'raft': case 'none': return { show: true, locked: null };
    default: return unhandledSource(source);
  }
}

export function chooseFoundation(i: Inputs, o: Parameters<typeof chooseFoundationAsIs>[1]): FoundationChoice {
  const c = pilingOffChoice(i, o);
  // From 3 floors, piling off and no soil report: a soil test is recommended (no cost), unless the flag already says so.
  const floors = Number(foundationFloorsOf(i) || i.buildingFloors || i.floors) || 0;
  if (pilingOff(i) && !o.report && !o.design && floors >= SOIL_TEST_FLOORS && !c.soilTest && c.source !== 'strip') {
    return { ...c, warn: join([...(c.warn ? [c.warn] : []), SOIL_TEST_NOTE]) };
  }
  return c;
}

/** Floors from which a soil test is recommended when piling is off and there is no soil report (owner, 2026-12-21). */
export const SOIL_TEST_FLOORS = 3;

function pilingOffChoice(i: Inputs, o: Parameters<typeof chooseFoundationAsIs>[1]): FoundationChoice {
  const c = chooseFoundationAsIs(i, o);
  // "Include piling cost: no" (the default from the combined round, 2026-12-21) only matters for piles on the assumed
  // soil: a soil report's piles and a signed design are always counted (the switch is locked). Without a report the
  // switch is never forced (owner's rule of 2026-12-21): the footings or raft the ground carries are counted, and when
  // the building is too heavy even for a raft, a raft is still counted on the assumed soil, flagged red (owner's
  // answer), with no pile cost. "auto" keeps the old rule (piles when the design needs them).
  // A soil report forces piling on only when it actually says piles are needed, by its pile values (source 'report';
  // owner, 2026-12-21). A report without pile values does not: its piles would only be worked out on the assumed
  // friction ('assumedPiles'), so the switch stays the user's choice, and off, the reason is shown.
  if (!pilingOff(i) || c.kind !== 'pile' || c.source !== 'assumedPiles') return c;
  const off = o.report
    ? tx('মাটির রিপোর্টে পাইলের মান নেই, তাই পাইল ধরা আপনার পছন্দ; "পাইলিংয়ের খরচ ধরুন" বন্ধ, তাই পাইল ধরা হয়নি।', 'The soil report gives no pile values, so piling is your choice; "Include piling cost" is off, so no piles are counted.')
    : tx('"পাইলিংয়ের খরচ ধরুন" বন্ধ, তাই পাইল ধরা হয়নি।', '"Include piling cost" is off, so no piles are counted.');
  const ground = chooseFoundationAsIs({ ...i, foundationType: 'footing' }, o);
  if (ground.kind !== 'pile' && ground.kind !== 'none') {
    return { ...ground, why: join([off, c.needed ? tx(`মাটির ওপরের ফাউন্ডেশন ধরা হয়েছে; তবে পাইল লাগতে পারে, কারণ ${c.needed.bn}।`, `The foundation on the ground is counted; piles may still be needed, because ${c.needed.en}.`)
      : tx('এই ভবনে পাইল না হলেও চলে, তাই মাটির ওপরের ফাউন্ডেশন ধরা হয়েছে।', 'This building does not need piles, so the foundation on the ground is counted.'), ground.why])!,
      warn: ground.warn };
  }
  const raft = chooseFoundationAsIs({ ...i, foundationType: 'mat', raftAnyway: true }, o);
  if (raft.kind !== 'mat') return c;
  const q = Number(i.soilBearing) || 0;
  if (o.report) {
    return { ...raft, soilTest: true, why: join([off, tx(`রিপোর্টের মাটিতে (${q} কিলোনিউটন/বর্গমিটার) একটি র‍্যাফট ধরা হয়েছে, যদিও এই ভার তার জন্য বেশি।`, `A raft is counted on the report's soil (${q} kN/m²), although this load is too much for it.`)])!,
      warn: tx(`প্রকৌশলীকে জিজ্ঞেস করুন: রিপোর্টে পাইলের মান নেই, তবে সম্ভবত পাইল লাগবে${c.needed ? `, কারণ ${c.needed.bn}` : ''}। পাইলের খরচ এই মোটে নেই।`, `Ask the engineer: the soil report gives no pile values, but piles are likely needed${c.needed ? `, because ${c.needed.en}` : ''}. Their cost is not in this total.`) };
  }
  return { ...raft, soilTest: true, why: join([off, tx(`ধরে নেওয়া মাটিতে (${q} কিলোনিউটন/বর্গমিটার) একটি র‍্যাফট ধরা হয়েছে, যদিও এই ভার তার জন্য বেশি।`, `A raft is counted on the assumed soil (${q} kN/m²), although this load is too much for it.`)])!,
    warn: tx(`মাটি পরীক্ষা করানো দরকার; সম্ভবত পাইল লাগবে${c.needed ? `, কারণ ${c.needed.bn}` : ''}। পাইলের খরচ এই মোটে নেই।`, `Soil test recommended; piles are likely needed${c.needed ? `, because ${c.needed.en}` : ''}. Their cost is not in this total.`) };
}

/** The note for a building of 3 floors or more with piling off and no soil report (owner's rule of 2026-12-21; no cost). */
export const SOIL_TEST_NOTE: Text = tx('মাটি পরীক্ষা করানোর পরামর্শ: ৩ তলা বা তার বেশি ভবনে মাটির রিপোর্ট ছাড়া ফাউন্ডেশন নিশ্চিত নয়।',
  'Soil test recommended: for a building of 3 floors or more the foundation is not certain without a soil report.');

function chooseFoundationAsIs(i: Inputs, o: {
  plan: PilePlan | null; soil: ShallowSoil | null; report: boolean; design?: boolean;
  /** The soil report's bearing capacity at the strip footing's depth (soil/design.ts bearingAt), for load-bearing walls. */
  strip?: { bearing: number; borehole: string; depth: number } | null;
  /** Depths below 1.5 m to try footings at, down to firm ground (soil/design.ts footingDepths). */
  deeper?: { depth: number; bearing: number; borehole: string; soft: boolean }[];
}): FoundationChoice {
  if (o.design) {
    return { kind: 'pile', source: 'design', plan: null, patch: { pileWithoutTest: false }, inputs: { ...i, pileWithoutTest: false }, why: tx('প্রকল্পের সই করা কাঠামোর নকশা অনুযায়ী পাইল।', 'Piles from the project’s signed structural design.'), warn: null };
  }
  // A small job on load-bearing walls (step 6): a brick strip footing under the walls, no frame and no piles, with or
  // without a soil report.
  if (isLoadBearing(i)) {
    const patch = { ...LOAD_BEARING_PATCH, pileWithoutTest: false };
    const chosen = String(i.structure ?? 'auto') === 'loadBearing';
    return {
      kind: 'strip', source: 'strip', plan: null, patch, inputs: { ...i, ...patch },
      why: chosen ? tx('আপনি ভারবাহী ইটের দেয়াল বেছে নিয়েছেন: দেয়ালের নিচে ইটের ধাপ ফুটিং, কলাম-বিম নেই।', 'You chose load-bearing brick walls: a stepped brick footing under the walls, no columns or beams.')
        : tx(`ছোট কাজ (${SMALL_JOB.floors} তলা ও ${SMALL_JOB.sqft} বর্গফুট পর্যন্ত): ভারবাহী ইটের দেয়াল, নিচে ইটের ধাপ ফুটিং, কলাম-বিম নেই।`, `A small job (up to ${SMALL_JOB.floors} floors and ${SMALL_JOB.sqft} sq ft): load-bearing brick walls on a stepped brick footing, no columns or beams.`),
      warn: stripWarn(i, patch, o.strip ?? null),
      warnInfo: !stripFails({ ...i, ...patch }, o.strip ?? null),
    };
  }
  const ff = foundationFloorsOf(i);
  // "Include piling cost: yes" asks for piles when the foundation type is left automatic (2026-12-20).
  const asked = String(i.foundationType ?? 'auto') === 'auto' && pilingAsked(i) ? 'pile' : String(i.foundationType ?? 'auto');
  const tall = forFoundation(i);
  const groundPatch = { ...frameOnly(ff === 0 ? i : tall, true, true), pileWithoutTest: false };
  const ground = withFoundation(i, groundPatch);
  const groundKind: FoundationKind = Number(ground.capConcrete) > 0 ? (footingDetail(ground)?.raft ? 'mat' : 'footing') : 'none';
  const q = Number(i.soilBearing) || 0;
  const name = { footing: tx('আলাদা ফুটিং', 'separate footings'), mat: tx('র‍্যাফট (পুরো ভবনের নিচে এক স্ল্যাব)', 'a raft (one slab under the whole building)'), pile: tx('পাইল', 'piles'), none: tx('কোনো ফাউন্ডেশন নয়', 'no foundation') };
  // Combined footings (piling.ts combinedDetail) are footings too, with their own name.
  const combinedName = tx('কম্বাইন্ড ফুটিং (কলামের প্রতিটি সারির নিচে একটি লম্বা ফুটিং)', 'combined footings (one long footing under each line of columns)');
  const groundName = groundKind === 'footing' && footingDetail(ground)?.combined ? combinedName : name[groundKind];
  // No foundation at all: only the columns, sized for the floors built now.
  const nothing = (why: Text, warn: Text): FoundationChoice => {
    const patch = { ...frameOnly(i, false), pileWithoutTest: false };
    return { kind: 'none', source: 'none', plan: null, patch, inputs: { ...i, ...patch }, why, warn };
  };
  const cannot = tx(`এই মাটিতে (${q} কিলোনিউটন/বর্গমিটার) ফুটিং বা র‍্যাফট ${ff || i.floors} তলার ভার নিতে পারে না।`, `On this soil (${q} kN/m²) neither footings nor a raft can carry ${ff || i.floors} floors.`);
  // When neither footings, combined footings nor a raft can carry the load, the building goes on piles (from the soil
  // report, or on the assumed soil, which tries wider and longer piles and a pile raft in turn), even when footings or a
  // raft were asked for or the foundation is set for 0 floors (2026-12-18, the owner's rule: every building gets a
  // foundation). Only when no pile fits either is there no foundation.
  const onGround = (why: Text, warn: Text | null = null): FoundationChoice => {
    if (groundKind !== 'none') return { kind: groundKind, source: groundKind === 'mat' ? 'raft' : 'footing', plan: null, patch: groundPatch, inputs: ground, why, warn };
    const piled = piles(join([why, cannot, tx('তাই পাইল ধরা হয়েছে।', 'So piles are counted.')])!,
      tx(`মাটি (${q} কিলোনিউটন/বর্গমিটার) ফুটিং বা র‍্যাফটে এই ভার নিতে পারে না`, `the soil (${q} kN/m²) cannot carry this load on footings or a raft`));
    return piled.kind === 'pile' ? piled : nothing(why, join(piled.warn ? [cannot, piled.warn] : [cannot])!);
  };
  const piles = (why: Text, needed: Text | null = null): FoundationChoice => {
    const c = o.plan ? fromReport(why) : guessed(why);
    return needed && c.kind === 'pile' ? { ...c, needed } : c;
  };
  const fromReport = (why: Text): FoundationChoice => {
    const near = o.plan!.closest;
    if (near) {
      // No size fits under the building, not even under a pile raft (combined round, 2026-12-21): the layout that comes
      // closest is counted, never one far past the room, and the total needs the engineer's review.
      const patch = { ...near.patch, pileWithoutTest: false };
      const n = String(near.patch.pileCount); const room = String(near.room);
      const mm = mmOf(Number(near.patch.pileDia)); const len = String(Number(Number(near.patch.pileLength).toFixed(1)));
      return {
        kind: 'pile', source: 'report', plan: { patch: near.patch, total: near.total, perPileKn: near.perPileKn, pileRaft: true }, patch, inputs: withFoundation(i, patch), why, closest: true,
        warn: tx(
          `রিপোর্টের পাইলের মানে কোনো মাপের পাইলই ব্যাসের ৩ গুণ দূরে দূরে ভবনের নিচে ধরে না, পাইল র‍্যাফটেও নয়। তাই সবচেয়ে কাছের উপায় ধরা হয়েছে: একটি পাইল র‍্যাফটের নিচে ${n}টি পাইল, ${mm} মিমি চওড়া, ${len} মিটার লম্বা, যেখানে ধরে ${room}টি। মোট খরচ প্রকৌশলীর পর্যালোচনা ছাড়া চূড়ান্ত নয়। উপায়: আরও চওড়া বা আরও লম্বা পাইল, পাইল লোড টেস্ট, পাইল কাছাকাছি রাখা, বা প্রকৌশলীর নকশায় অন্য ফাউন্ডেশন।`,
          `With the report's pile values no pile size fits under the building 3 widths apart, not even under a pile raft. So the closest option is counted: ${n} piles, ${mm} mm wide and ${len} m long, under one pile raft, where ${room} fit. The total needs the engineer's review. Options: wider or longer piles, a pile load test, piles closer together, or another foundation in the engineer's design.`),
      };
    }
    return { kind: 'pile', source: 'report', plan: o.plan, patch: { ...o.plan!.patch, pileWithoutTest: false }, inputs: withFoundation(i, { ...o.plan!.patch, pileWithoutTest: false }), why, warn: null };
  };
  // Piles on the assumed friction, or nothing when they do not fit.
  const guessed = (why: Text): FoundationChoice => {
    const a = assumedPiles(i);
    const friction = Number(i.pileFriction) || 0;
    const near = !a.fits ? a.plan?.closest : undefined;
    if (near) {
      // Nothing fits, not even a pile raft: the closest pile raft is counted, never no foundation (owner, 2026-12-18).
      const patch = { ...near.patch, pileWithoutTest: true };
      const n = String(near.patch.pileCount); const room = String(near.room);
      const mm = mmOf(Number(near.patch.pileDia)); const len = String(Number(Number(near.patch.pileLength).toFixed(1)));
      return {
        kind: 'pile', source: 'assumedPiles', plan: { patch: near.patch, total: near.total, perPileKn: near.perPileKn, pileRaft: true }, patch, inputs: withFoundation(i, patch), why, closest: true,
        warn: tx(
          `ধরে নেওয়া মাটিতে (অ্যাপের দুটি নমুনা মাটির রিপোর্টের SPT, যেটায় কম আসে) কোনো পাইলই ব্যাসের ৩ গুণ দূরে দূরে ভবনের নিচে ধরে না, পাইল র‍্যাফটেও নয়। তাই সবচেয়ে কাছের উপায় ধরা হয়েছে: একটি পাইল র‍্যাফটের নিচে ${n}টি পাইল, ${mm} মিমি চওড়া, ${len} মিটার লম্বা, যেখানে ধরে ${room}টি। প্রকৌশলীর সাথে যাচাই করুন: পাইল কাছাকাছি, আরও চওড়া বা লম্বা পাইল, বা মাটি পরীক্ষা লাগবে। ${ASSUMED_MARK.bn}।`,
          `On the assumed soil (the SPT readings of the app's two sample soil reports, the lower of the two) no piles fit under the building 3 widths apart, not even under a pile raft. So the closest option is counted: ${n} piles, ${mm} mm wide and ${len} m long, under one pile raft, where ${room} fit. [VERIFY with the engineer]: closer piles, wider or longer piles, or a soil test. ${ASSUMED_MARK.en}.`),
      };
    }
    if (!a.plan || !a.fits) {
      return nothing(why, tx(
        `ধরে নেওয়া মাটিতে (অ্যাপের দুটি নমুনা মাটির রিপোর্টের SPT, যেটায় কম আসে) যত পাইল লাগে, তা ব্যাসের ৩ গুণ দূরে দূরে ভবনের নিচে ধরে না: ${mmOf(Math.max(...LARGE_PILES))} মিমি চওড়া পাইলে, ${ftOf(ASSUMED_DEPTH)} ফুট পর্যন্ত লম্বা পাইলে, আর মাটির ওপর ভার রাখা পাইল র‍্যাফটেও নয়।${missText(a, 'bn')} তাই কোনো ফাউন্ডেশন ধরা হয়নি; মোট খরচ অসম্পূর্ণ। মাটির রিপোর্ট ও প্রকৌশলীর নকশা লাগবে।`,
        `On the assumed soil (the SPT readings of the app's two sample soil reports, the lower of the two) the piles needed do not fit under the building 3 widths apart: not with ${mmOf(Math.max(...LARGE_PILES))} mm piles, not ${ftOf(ASSUMED_DEPTH)} ft long, and not under a pile raft that rests on the soil too.${missText(a, 'en')} So no foundation is counted; the total is incomplete. A soil report and an engineer’s design are needed.`));
    }
    const patch = { ...a.plan.patch, pileWithoutTest: true };
    const raftNote = a.plan.pileRaft ? tx(' আলাদা ক্যাপে পাইল ধরে না, তাই পুরো ভবনের নিচে একটি পাইল র‍্যাফট, যার নিচের মাটিও কিছু ভার নেয়; প্রকৌশলীর নকশা লাগবে।', ' The piles do not fit under separate caps, so there is one pile raft under the whole building, with the soil under it carrying part of the load; it needs an engineer’s design.') : tx('', '');
    return {
      kind: 'pile', source: 'assumedPiles', plan: a.plan, patch, inputs: withFoundation(i, patch), why,
      warn: tx(`${o.report ? 'মাটির রিপোর্টে পাইলের মান নেই' : 'মাটির রিপোর্ট নেই'}, তাই পাইল ধরে নেওয়া মাটিতে হিসাব করা: অ্যাপের দুটি নমুনা মাটির রিপোর্টের SPT, যেটায় কম আসে, নরম স্তরে ঘর্ষণ কমপক্ষে ${friction} কিলোনিউটন/বর্গমিটার। ${ASSUMED_MARK.bn}; রিপোর্টের পরে পাইলের সংখ্যা ও দৈর্ঘ্য বদলাবে।${raftNote.bn}`,
        `${o.report ? 'The soil report has no pile values' : 'There is no soil report'}, so the piles are worked out on an assumed soil: the SPT readings of the app's two sample soil reports, the lower of the two, with at least ${friction} kN/m² of friction in soft layers. Approximate, soil report needed; the number and length of the piles will change after a soil test.${raftNote.en}`),
    };
  };
  const soft = o.soil?.soft;
  const m = (x: number) => String(Number(x.toFixed(1)));
  const softText = soft ? tx(`${soft.borehole}-এ ${m(soft.depth)} মিটারে মাটি নরম (N = ${soft.n})`, `the ground is soft in ${soft.borehole} at ${m(soft.depth)} m (N = ${soft.n})`) : null;

  if (ff === 0) {
    if (groundKind === 'none') return onGround(tx('ফাউন্ডেশন 0 তলার জন্য দেওয়া, অর্থাৎ এখনকার তলাগুলোর জন্যই।', 'The foundation is set for 0 floors, that is for the floors built now.'));
    return onGround(tx('ফাউন্ডেশন 0 তলার জন্য দেওয়া, তাই পাইল নেই।', 'The foundation is set for 0 floors, so there are no piles.'),
      Number(i.floors) > FOOTING.maxFloors
        ? tx(`${i.floors} তলা ভবন সাধারণত ফুটিংয়ে হয় না; মাটির রিপোর্ট দেখে প্রকৌশলী পাইল বলতে পারেন।`, `A ${i.floors}-floor building is not usually on footings; the engineer may ask for piles after reading the soil report.`)
        : null);
  }
  if (asked === 'footing' || asked === 'mat') {
    const askedName = name[asked as 'footing' | 'mat'];
    const warns: Text[] = [];
    if (groundKind !== 'none' && groundKind !== asked) warns.push(tx(`${askedName.bn} চাওয়া হয়েছিল, কিন্তু এই ভারে ${groundName.bn} লাগে, তাই সেটাই ধরা হয়েছে।`, `${askedName.en} were asked for, but this load needs ${groundName.en}, so that is counted.`));
    if (softText) warns.push(tx(`মাটির রিপোর্টে ${softText.bn}; প্রকৌশলী পাইল বলতে পারেন।`, `In the soil report ${softText.en}; the engineer may ask for piles.`));
    if (ff > FOOTING.maxFloors) warns.push(tx(`${ff} তলা ভবন সাধারণত মাটির ওপরের ফাউন্ডেশনে হয় না; প্রকৌশলীর সাথে মিলিয়ে নিন।`, `A ${ff}-floor building is not usually on a shallow foundation; check with the engineer.`));
    return onGround(tx(`আপনি ${askedName.bn} বেছে নিয়েছেন।`, `You chose ${askedName.en}.`), join(warns));
  }
  if (asked === 'pile') {
    const why = tx('আপনি পাইল বেছে নিয়েছেন।', 'You chose piles.');
    return o.plan ? fromReport(why) : guessed(why);
  }
  // Why the ground will not do, if it will not.
  const because = ff > FOOTING.maxFloors ? tx(`${ff} তলার ভার ফুটিংয়ের জন্য বেশি`, `${ff} floors are too heavy for footings`)
    : softText ?? (groundKind === 'none' ? tx(`মাটি (${q} কিলোনিউটন/বর্গমিটার) এই ভার নিতে পারে না, র‍্যাফটেও নয়`, `the soil (${q} kN/m²) cannot carry this load, not even on a raft`) : null);
  // Before a raft or piles: footings deeper down, at each depth the report has readings for, down to firm ground,
  // where the soil carries them and there is no soft ground just under them (the owner's decision after step 9).
  if (ff <= FOOTING.maxFloors && (because || groundKind === 'mat')) {
    for (const d of o.deeper ?? []) {
      if (d.soft) continue;
      const deep = { ...i, soilBearing: d.bearing, footingDepth: d.depth };
      const patch = { ...frameOnly(ff === 0 ? deep : forFoundation(deep), true, true), soilBearing: d.bearing, footingDepth: d.depth, pileWithoutTest: false };
      const inputs = withFoundation(deep, patch);
      const detail = footingDetail(inputs);
      if (!(Number(inputs.capConcrete) > 0) || detail?.raft) continue;
      const at = String(Number(d.depth.toFixed(2)));
      const kindName = detail?.combined ? tx('কম্বাইন্ড ফুটিং', 'Combined footings') : tx('আলাদা ফুটিং', 'Separate footings');
      return {
        kind: 'footing', source: 'footing', plan: null, patch, inputs,
        why: tx(`${kindName.bn}, ${at} মিটার গভীরে: সেখানে ${d.borehole}-এ মাটি ${d.bearing} কিলোনিউটন/বর্গমিটার ভার নেয়${because ? `; ১.৫ মিটারে ${because.bn}` : ''}।`,
          `${kindName.en}, ${at} m deep: the soil there carries ${d.bearing} kN/m² in ${d.borehole}${because ? `; at 1.5 m ${because.en}` : ''}.`),
        warn: tx('গভীর ফুটিং প্রকৌশলীর সাথে মিলিয়ে নিন; পানির স্তরের নিচে খুঁড়লে পানি সেচতে হবে।', 'Check the deeper footings with the engineer; digging below the water level needs pumping out.'),
      };
    }
  }
  if (!because) {
    const en = groundName.en;
    return onGround(tx(`${groundName.bn}: মাটি ${q} কিলোনিউটন/বর্গমিটার ভার নেয়, ${ff} তলার জন্য যথেষ্ট।`,
      `${en[0].toUpperCase()}${en.slice(1)}: the soil carries ${q} kN/m², enough for ${ff} floor${ff === 1 ? '' : 's'}.`));
  }
  const why = tx(`পাইল, কারণ ${because.bn}।`, `Piles, because ${because.en}.`);
  return piles(why, because);
}

/** True when the strip footing is too narrow for the bearing, or the soil report cannot carry its pressure. */
function stripFails(i: Inputs, soil: { bearing: number } | null): boolean {
  const w = stripWidth(i, soil?.bearing ?? (Number(i.soilBearing) || 0));
  if (w && w.need > w.width + 1e-9) return true;
  const p = soil ? stripPressure(i) : null;
  return !!soil && p !== null && p > soil.bearing;
}

/**
 * The warning for a strip footing. With the soil report's bearing at the strip's depth, the pressure under the strip is
 * checked against it: when the soil cannot carry it, the strip stays in the cost (an engineer must choose deeper,
 * wider, new sand or short piles) and the warning says so [DECIDE: kept, with a warning].
 */
function stripWarn(i: Inputs, patch: Inputs, soil: { bearing: number; borehole: string; depth: number } | null): Text {
  const usual = tx('ভারবাহী দেয়ালের ছাদ ও ফুটিং প্রকৌশলীর সাথে মিলিয়ে নিন।', 'Check the roof and the footing of load-bearing walls with an engineer.');
  // The footing's width against the bearing (combined round, phase 3 item 16): the width the load needs, and the
  // bearing it was checked at, the soil report's or the assumed one.
  const w = stripWidth({ ...i, ...patch }, soil?.bearing ?? (Number(i.soilBearing) || 0));
  const widthText = w ? tx(`ফুটিংয়ের প্রস্থ: দেয়ালের প্রতি মিটারে প্রায় ${Math.round(w.lineKn)} কিলোনিউটন ভার, ${w.bearing} কিলোনিউটন/বর্গমিটার মাটিতে (${soil ? 'মাটির রিপোর্ট' : 'ধরে নেওয়া, মাটির রিপোর্ট নেই'}) অন্তত ${w.need.toFixed(2)} মিটার চওড়া লাগে; ফুটিং ${w.width.toFixed(2)} মিটার চওড়া${w.need > w.width + 1e-9 ? ', যা কম' : ''}।`,
    `Footing width: about ${Math.round(w.lineKn)} kN a metre of wall, on ${w.bearing} kN/m² (${soil ? 'from the soil report' : 'assumed, no soil report'}) it needs at least ${w.need.toFixed(2)} m; the footing is ${w.width.toFixed(2)} m wide${w.need > w.width + 1e-9 ? ', which is too narrow' : ''}.`) : null;
  const p = soil ? stripPressure({ ...i, ...patch }) : null;
  if (!soil || p === null || p <= soil.bearing) return widthText ? tx(`${widthText.bn} ${usual.bn}`, `${widthText.en} ${usual.en}`) : usual;
  const n = (x: number) => String(Math.round(x));
  const at = String(Number(soil.depth.toFixed(2)));
  return tx(`দেয়ালের ফুটিংয়ের নিচে চাপ প্রায় ${n(p)} কিলোনিউটন/বর্গমিটার, কিন্তু মাটির রিপোর্ট অনুযায়ী ${soil.borehole}-এ ${at} মিটারে মাটি নেয় মাত্র ${n(soil.bearing)}। এই মাটিতে এই ফুটিং চলবে না: আরও গভীরে বা চওড়া করে, নরম মাটি সরিয়ে বালি দিয়ে, বা ছোট পাইলে। প্রকৌশলীকে দিয়ে নকশা করান; এই খরচ সাধারণ ফুটিংয়ের।`,
    `The pressure under the wall footing is about ${n(p)} kN/m², but the soil report says the soil in ${soil.borehole} at ${at} m carries only ${n(soil.bearing)}. This footing will not do on this soil: go deeper or wider, replace the soft soil with sand, or use short piles. Have an engineer design it; this cost is for the usual footing.`);
}

/**
 * The foundation's source read back from an estimate and its result, for a saved estimate, the print and the lists. Piles
 * on the assumed friction are marked with pileWithoutTest (chooseFoundation); a signed design reads as 'report'.
 */
export function sourceOf(i: Inputs, r: Result): FoundationSource {
  const f = r.quantities.foundation;
  if (r.volumes.strip) return 'strip';
  if (f.pile) return i.pileWithoutTest === true ? 'assumedPiles' : 'report';
  if (f.caps?.footing) return f.caps.raft ? 'raft' : 'footing';
  return 'none';
}

/** Footings asked for (foundation for 0 floors) under a building taller than footings usually carry. */
export const footingsTooTall = (i: Inputs) => foundationFloorsOf(i) === 0 && Number(i.floors) > FOOTING.maxFloors;

/** One pile size, with the soil report's capacity for it. */
export interface PileChoice {
  pileDia: number; pileLength: number; capacity: Capacity | null | undefined;
  /**
   * The share of the pile's load from clay and silt friction, the part the group efficiency reduces (assumedSoil.ts).
   * The assumed soil and a report's readings always give it (soil/design.ts reportPileChoices, 1 when a report's
   * readings cannot give it). Empty means no soil layers are known: taken as all clay, the safer side (the owner's
   * decision of 2026-12-18, as piling.ts clayShareOf).
   */
  clayShare?: number | null;
  /** 0 the usual sizes; 1 the wider 762 mm piles; 2 the longer piles, down to the report's deepest reading; 3 the large piles (LARGE_PILES). Tried in turn, only when the earlier ones do not fit. */
  stage?: number;
}

/**
 * A pile raft, tried when no pile size fits under the building at 3 widths apart: one raft over all the piles, the
 * soil under it carrying part of the load, so fewer piles are needed. The soil carries PILE_RAFT.soil of its bearing
 * capacity (soilBearing) over the raft's area, at most PILE_RAFT.most of the load; the piles carry the rest, as one
 * group (groupFactor), at least one under each column. The owner's decisions of 2026-12-18: these two limits stay, and
 * with the earthquake on (quakePilesOn) the outer columns get earthquake piles by the larger-of-the-two rule, as
 * separate caps do (pileRaftQuake). [VERIFY with the engineer: a piled raft needs his design.]
 */
export const PILE_RAFT = { soil: 0.5, most: 0.4 };
/** The soil share in use: the estimate's own (pileRaftSoilShare, an engineer's default the admin sets), else 0.5. */
export const raftSoilShare = (i: Inputs): number => {
  const v = Number(i.pileRaftSoilShare);
  return i.pileRaftSoilShare !== null && i.pileRaftSoilShare !== undefined && i.pileRaftSoilShare !== '' && v >= 0 && v <= 1 ? v : PILE_RAFT.soil;
};

/**
 * The foundation taken from the soil report: for every bored pile size the report covers, the preliminary design gives
 * the piles under each column, the pile caps and the column size, and the one with the lowest total cost is chosen,
 * preferring sizes with at most MAX_PER_CAP piles under a column. With a planned load test the full pile value is used.
 * It runs twice, because the columns and caps change the building's weight a little. Null if the report covers no size.
 */
export interface PilePlan {
  patch: Inputs; total: number; perPileKn: number;
  /** The cheapest size of all, when it was passed over because its piles do not fit under the building at the usual spacing. */
  tooMany?: { pileDia: number; pileLength: number; piles: number; room: number };
  /** True when no pile size fitted under separate caps and the piles are under one pile raft (PILE_RAFT). */
  pileRaft?: boolean;
  /**
   * When nothing fits, not even a pile raft: the pile raft that comes closest (the fewest piles for the room under the
   * building at 3 widths apart), with that room. Counted on the assumed soil, marked [VERIFY with the engineer].
   */
  closest?: { patch: Inputs; total: number; perPileKn: number; room: number };
}

/**
 * calculateEstimate for `next`, the same inputs with `patch` laid over them, reusing the last result when the patch
 * has not changed (2026-12-20, for speed: the second pass of a size often gives the same patch as the first).
 */
function sameAsLast() {
  let key = ''; let last: Result | null = null;
  return (patch: Inputs, next: Inputs): Result => {
    const k = JSON.stringify(patch);
    if (last && k === key) return last;
    key = k; last = calculateEstimate(next);
    return last;
  };
}

/** `raftIfCheaper` (on by default): a pile raft cheaper than the separate caps that fit is taken instead. */
export function planFromReport(i: Inputs, choices: PileChoice[], o: { raftIfCheaper?: boolean } = {}): PilePlan | null {
  interface Sized { patch: Inputs; total: number; perPileKn: number; rank: number; room: number; stage: number; c: PileChoice }
  const sized: Sized[] = [];
  for (const c of choices) {
    const perPileKn = pileValueKn(c.capacity, i) ?? 0;
    if (perPileKn <= 0) continue;
    const size = { pileType: 'bored', pileShape: 'round', pileDia: c.pileDia, pileLength: c.pileLength, pileClayShare: c.clayShare ?? 1, pileRaft: false };
    let next: Inputs = { ...i, ...size };
    let patch: Inputs = size;
    let most = 0;
    const est = sameAsLast();
    for (let pass = 0; pass < 2; pass += 1) {
      const d = preliminaryDesign(next, est(patch, next), perPileKn, c.pileDia);
      patch = {
        ...size, columnCount: d.columns, columnWidth: Math.min(1, d.columnSide), columnDepth: Math.min(1, d.columnSide),
        pileCount: d.piles!.total, capConcrete: Math.ceil(d.piles!.capConcrete * 10) / 10, quakePiles: d.piles!.quake,
      };
      // Caps that would almost touch become one pile raft, with its own concrete.
      const caps = capDetail({ ...i, ...patch });
      if (caps?.raft) patch.capConcrete = Math.ceil(caps.m3 * 10) / 10;
      most = Math.max(d.piles!.perColumn.corner, d.piles!.perColumn.edge, d.piles!.perColumn.inner);
      next = { ...i, ...patch };
    }
    const total = est(patch, next).cost.total;
    // Very large caps (more than MAX_PER_CAP piles) are used only when no size avoids them, and more piles than fit
    // under the building at the usual spacing only when no size fits.
    const room = pileRoom(next);
    const rank = (patch.pileCount as number) > room ? 2 : most > MAX_PER_CAP ? 1 : 0;
    sized.push({ patch, total, perPileKn, rank, room, stage: c.stage ?? 0, c });
  }
  if (!sized.length) return null;
  const pick = (pool: Sized[]) => pool.reduce<Sized | null>((b, x) => (!b || x.rank < b.rank || (x.rank === b.rank && x.total < b.total) ? x : b), null);
  const planOf = (best: Sized, pool: Sized[]): PilePlan => {
    const c = pool.reduce((a, x) => (x.total < a.total ? x : a));
    const passed = c !== best && (c.patch.pileCount as number) > c.room;
    return {
      patch: best.patch, total: best.total, perPileKn: best.perPileKn,
      ...(passed ? { tooMany: { pileDia: c.patch.pileDia as number, pileLength: c.patch.pileLength as number, piles: c.patch.pileCount as number, room: c.room } } : {}),
    };
  };
  // The usual sizes first; only when none fits under the building, wider piles, then longer ones (owner, 2026-12-17).
  // Separate caps of any width or length that fit come before a pile raft.
  // A pile raft that is cheaper than the separate caps chosen is taken instead (2026-12-18, the sanity grid): with
  // separate caps first whatever their price, one more floor could switch to a cheaper pile raft and cost less than
  // the floor below it. [DECIDE] the cheaper of the two, both with the engineer's design.
  const cheaperRaft = (than: number): PilePlan | null => {
    const fit = sized.map((x) => pileRaftPlan(i, x.patch, x.perPileKn)).filter((x) => x.fits && x.total < than);
    if (!fit.length) return null;
    const r = fit.reduce((a, x) => (x.total < a.total ? x : a));
    return { patch: r.patch, total: r.total, perPileKn: r.perPileKn, pileRaft: true };
  };
  for (const stage of [0, 1, 2, 3]) {
    const pool = sized.filter((x) => x.stage <= stage);
    const best = pool.length ? pick(pool) : null;
    if (best && best.rank < 2) return ((o.raftIfCheaper ?? true) && cheaperRaft(best.total)) || planOf(best, sized.filter((x) => x.stage === 0).length ? sized.filter((x) => x.stage === 0) : pool);
  }
  // Still none fits: a pile raft, the soil under it carrying part of the load (PILE_RAFT), the cheapest that fits of
  // every size tried, of every stage (checked 2026-12-18). [DECIDE] separate caps that fit, even with more than
  // MAX_PER_CAP piles, still come before a cheaper pile raft: the usual way, and a piled raft needs the engineer's design.
  const tries = sized.map((x) => pileRaftPlan(i, x.patch, x.perPileKn));
  const rafts = tries.filter((x) => x.fits);
  if (rafts.length) {
    const r = rafts.reduce((a, x) => (x.total < a.total ? x : a));
    return { patch: r.patch, total: r.total, perPileKn: r.perPileKn, pileRaft: true };
  }
  // Nothing fits: the pile raft closest to fitting, for a foundation that is never left out (owner, 2026-12-18).
  const over = (x: (typeof tries)[number]) => (x.patch.pileCount as number) / Math.max(1, x.room);
  const near = tries.reduce((a, x) => (over(x) < over(a) || (over(x) === over(a) && x.total < a.total) ? x : a));
  return { ...planOf(pick(sized)!, sized), closest: { patch: near.patch, total: near.total, perPileKn: near.perPileKn, room: near.room } };
}

/** The pile raft for one pile size (PILE_RAFT): its piles, and whether they fit under the building 3 widths apart. */
function pileRaftPlan(i: Inputs, sizedPatch: Inputs, perPileKn: number) {
  const next0: Inputs = { ...i, ...sizedPatch, pileRaft: true, quakePiles: 0 };
  const D = Number(next0.pileDia) || 0;
  const g = columnGrid(next0);
  const area = (g.lengthM + D + 2 * DETAIL.cap.edge) * (g.widthM + D + 2 * DETAIL.cap.edge);
  const share = clayShareOf(next0);
  let patch: Inputs = { ...sizedPatch, pileRaft: true, quakePiles: 0 };
  const est = sameAsLast();
  for (let pass = 0; pass < 2; pass += 1) {
    const next = { ...i, ...patch };
    const r = est(patch, next);
    const d = preliminaryDesign(next, r, null, D);
    const carry = Math.min(raftSoilShare(i) * area * (Number(i.soilBearing) || 0), PILE_RAFT.most * d.load);
    const need = Math.max(0, d.load - carry) / perPileKn;
    let n = Math.max(g.columns, Math.ceil(need - 1e-9));
    while (n * groupFactor(n, share) < need - 1e-9) n += 1;
    const quake = pileRaftQuake(next, r, d, n, d.load > 0 ? carry / d.load : 0, perPileKn, share);
    patch = { ...patch, pileCount: n + quake, quakePiles: quake };
    const caps = capDetail({ ...i, ...patch });
    if (caps) patch.capConcrete = Math.ceil(caps.m3 * 10) / 10;
  }
  const next = { ...i, ...patch };
  const room = pileRoom(next);
  return { patch, perPileKn, total: est(patch, next).cost.total, fits: (patch.pileCount as number) <= room, room };
}

/**
 * The earthquake piles of a pile raft (owner, 2026-12-18), by the larger-of-the-two rule of separate caps
 * (preliminaryDesign): the raft's `n` piles are spread by each column's share of the floor (corner 1 part, edge 2,
 * inner 4), and a corner or edge column needs enough piles for its share of the load the soil does not carry plus the
 * whole push of the sway (quakeForces), at the raft's group factor. Only the piles missing under the outer columns
 * are added. 0 when the earthquake is off.
 */
export function pileRaftQuake(i: Inputs, r: Result, d: Design, n: number, soilShare: number, perPileKn: number, share: number): number {
  if (!quakePilesOn(i) || perPileKn <= 0 || d.onePart <= 0) return 0;
  const push = quakeForces(i, r).added;
  if (push <= 0) return 0;
  const { corners, edges, inner } = columnGrid(i);
  const parts = corners + 2 * edges + 4 * inner;
  const f = groupFactor(n, share);
  const missing = (p: number) => {
    const has = (n * p) / parts;
    const needs = (p * d.onePart * (1 - soilShare) + push) / perPileKn / f;
    return Math.max(0, Math.ceil(needs - has - 1e-9));
  };
  return corners * missing(1) + edges * missing(2);
}

/**
 * What a pile load test would save: with a test the safety factor comes down from the report's (2.5 to 3) to 2.0
 * (the test must carry twice the design load). Null when a test is already planned or the report has one, or when it
 * would not save anything after its own cost.
 */
export function loadTestSaving(i: Inputs, choices: PileChoice[]): { before: number; after: number; saving: number } | null {
  if (i.pileLoadTest === true) return null;
  const without = planFromReport(i, choices);
  const tested = planFromReport({ ...i, pileLoadTest: true }, choices);
  if (!without || !tested) return null;
  const saving = without.total - tested.total;
  return saving > 0 ? { before: without.patch.pileCount as number, after: tested.patch.pileCount as number, saving } : null;
}

/**
 * Pile sizes with a value from the assumed soil (assumedSoil.ts), for an estimate without a soil report: the SPT method
 * the database uses for a report, on the two sample reports' readings, the lower of the two, with the assumed friction
 * (pileFriction) as the floor for soft layers. It counts as a value from SPT readings, so the safety factor setting and a
 * planned load test act on it as they do with a report.
 */
export const assumedPileChoices = (i: Inputs): PileChoice[] => {
  // The same for every estimate with the same assumed friction: worked out once for each (2026-12-20, for speed).
  const friction = Number(i.pileFriction ?? 6);
  const kept = ASSUMED_CHOICES.get(friction);
  if (kept) return kept;
  const list = assumedChoicesFor(friction);
  if (ASSUMED_CHOICES.size > 50) ASSUMED_CHOICES.clear();
  ASSUMED_CHOICES.set(friction, list);
  return list;
};
const ASSUMED_CHOICES = new Map<number, PileChoice[]>();
const assumedChoicesFor = (friction: number): PileChoice[] => [...PILE_CHOICES.map((x) => ({ ...x, stage: 0 })), ...extraPileChoices(ASSUMED_DEPTH)].map((s) => {
  const a = assumedCapacityKn(s.pileDia, s.pileLength, friction);
  const holes = SAMPLE_PROFILES.reduce((n, r) => n + r.holes.length, 0);
  return {
    ...s,
    clayShare: a?.clayShare ?? null,
    capacity: a ? {
      complete: true, boreholes: holes, missing: [], from_spt: true, fs_used: 3, fs_stated: 3, load_tested: false,
      design_kn: a.kn, strict_kn: a.kn, lowest_borehole: a.borehole,
    } : null,
  };
});

/** The most piles under one column the plan prefers; larger groups act less well together [VERIFY with the engineer]. */
export const MAX_PER_CAP = 9;

/**
 * The bored pile sizes tried with a soil report: 16 to 24 inch, 40 to 80 ft long [VERIFY with the engineer]. A one-floor
 * building then gets short, thin piles, and a tall one longer piles. A size the report does not cover is left out.
 */
export const PILE_CHOICES = [0.406, 0.457, 0.508, 0.61].flatMap((pileDia) => [12.2, 15.2, 18.3, 19.8, 21.3, 24.4].map((pileLength) => ({ pileDia, pileLength })));

/** The wider pile tried when no usual size fits (stage 1), and the step of the longer lengths (stage 2), m. */
export const WIDE_PILE = 0.762;
/**
 * The large bored piles tried last (stage 3), at every length, when no 406 to 762 mm pile fits (the owner's order of
 * 2026-12-20, for towers): 900, 1,000 and 1,200 mm. The 600 and 750 mm sizes asked for are the 610 and 762 mm piles
 * (24 and 30 inch) already tried. [VERIFY with the engineer and piling contractors: rigs for 1 m and wider bores.]
 */
export const LARGE_PILES = [0.9, 1.0, 1.2];
const LONGER_STEP = 3.048;
/**
 * The longest pile tried on the assumed soil, m (120 ft): past the deepest sample reading (27.4 m every borehole
 * reaches) the last reading is taken to go on (assumedSoil.ts). [DECIDE] 36.6 m, the safer of the lengths in use for
 * Dhaka towers; [VERIFY with the engineer].
 */
export const ASSUMED_LONGEST = 36.58;
const ASSUMED_DEPTH = ASSUMED_LONGEST;

/**
 * The sizes tried after the usual ones when none fits under the building (the owner's order of 2026-12-17): first
 * 762 mm piles at the usual lengths (stage 1), then every width at lengths past 24.4 m in 10 ft steps, down to
 * `deepest`, the deepest reading every borehole reaches (stage 2), then the large piles (LARGE_PILES) at all those
 * lengths (stage 3, 2026-12-20).
 */
export function extraPileChoices(deepest: number): (PileChoice & { stage: number })[] {
  const lengths = [...new Set(PILE_CHOICES.map((c) => c.pileLength))];
  const dias = [...new Set(PILE_CHOICES.map((c) => c.pileDia)), WIDE_PILE];
  const longer: number[] = [];
  for (let l = Math.max(...lengths) + LONGER_STEP; l <= deepest + 0.05; l += LONGER_STEP) longer.push(Math.round(l * 10) / 10);
  return [
    ...lengths.map((pileLength) => ({ pileDia: WIDE_PILE, pileLength, capacity: null, stage: 1 })),
    ...dias.flatMap((pileDia) => longer.map((pileLength) => ({ pileDia, pileLength, capacity: null, stage: 2 }))),
    ...LARGE_PILES.flatMap((pileDia) => [...lengths, ...longer].map((pileLength) => ({ pileDia, pileLength, capacity: null, stage: 3 }))),
  ];
}

/** One way of piling the building, worked out to show on the page (combined round, phase 1). */
export interface PileWorking {
  loadTest: boolean;
  pileDia: number; pileLength: number;
  /** The report's value for this size (its table, or its SPT readings) and the borehole that gives the lowest. */
  reportKn: number | null; fromSpt: boolean; borehole: string | null;
  /** The report's safety factor and the one used; the share for untested piles (1 when it does not apply). */
  fsReport: number | null; fsUsed: number | null; share: number;
  perPileKn: number;
  /** The estimate's total with this foundation. */
  total: number;
  /** The building's load on its foundation, kN (under a pile raft the soil carries part of it). */
  loadKn: number;
  piles: number; pileRaft: boolean;
  /** Pile centres 3 widths apart, m; how many fit under the building at that spacing. */
  spacingM: number; room: number; fits: boolean;
  /** Plan area of the caps (or the pile raft) and of the building, m². */
  capAreaM2: number; footprintM2: number;
}

/** The report's piles with and without a planned load test, as counted (the closest layout when nothing fits). */
export function pileWorking(i: Inputs, choices: PileChoice[]): PileWorking[] {
  const out: PileWorking[] = [];
  for (const loadTest of [false, true]) {
    const at: Inputs = { ...i, pileLoadTest: loadTest };
    const p = planFromReport(at, choices);
    if (!p) continue;
    const patch = p.closest?.patch ?? p.patch;
    const perPileKn = p.closest?.perPileKn ?? p.perPileKn;
    const next: Inputs = { ...at, ...patch };
    const D = Number(patch.pileDia) || 0;
    const c = choices.find((x) => Math.abs(x.pileDia - D) < 1e-6 && Math.abs(x.pileLength - Number(patch.pileLength)) < 1e-6);
    const cap = c?.capacity ?? null;
    const used = cap && !cap.from_spt ? Math.max(Number(cap.fs_used) || 0, Number(cap.fs_stated) || 0) || null : null;
    const own = cap?.from_spt ? Number(at.pileSafetyFactor) || SPT_FS : used;
    const fsUsed = cap?.load_tested || own === null ? own : loadTest && !hasUntestedRule(cap, at) ? Math.min(own, testedFs(at)) : own;
    const share = untestedFactor(cap, at);
    const caps = capDetail(next);
    const g = columnGrid(next);
    const r = calculateEstimate(next);
    const d = preliminaryDesign(next, r, perPileKn, D);
    const room = pileRoom(next);
    out.push({
      loadTest, pileDia: D, pileLength: Number(patch.pileLength), reportKn: cap?.strict_kn ?? null, fromSpt: Boolean(cap?.from_spt),
      borehole: cap?.lowest_borehole ?? null, fsReport: used, fsUsed, share: Math.round(share * 1000) / 1000, perPileKn, total: p.closest?.total ?? p.total,
      loadKn: Math.round(d.load), piles: Number(patch.pileCount), pileRaft: patch.pileRaft === true,
      spacingM: DETAIL.cap.spacing * D, room, fits: !p.closest && Number(patch.pileCount) <= room,
      capAreaM2: caps ? caps.groups.reduce((s, x) => s + x.caps * x.a * x.b, 0) : 0, footprintM2: g.footprintM2,
    });
  }
  return out;
}
