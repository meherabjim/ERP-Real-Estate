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
 * - concrete 25 MPa, steel 420 MPa, 1.5% steel in columns, loads multiplied by 1.4 for the column size
 */
import { calculateEstimate, type Inputs, type Result } from './calc';
import { capDetail, capSize, columnGrid, pileRoom, FOOTING, footingDetail, pilesPerColumn } from './piling';
import { floorLoad, ownWeight, pileValueKn, type Capacity } from './strict';

export const DESIGN = { extra: 0.1, fc: 25, fy: 420, steel: 0.015, factor: 1.4 };

export interface Design {
  footprintM2: number; lengthM: number; widthM: number;
  columnsX: number; columnsY: number; columns: number;
  /** Total load on the piles, kN. */
  load: number;
  /** Load on the most loaded (inner) column, kN. */
  columnLoad: number;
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

/** `perPileKn` is the strict capacity of one pile from the soil report check; `pileDia` its width in metres. */
export function preliminaryDesign(i: Inputs, r: Result, perPileKn: number | null, pileDia: number): Design {
  const { footprintM2, lengthM, widthM, columnsX, columnsY, columns, corners, edges, inner } = columnGrid(i);
  const load = Math.max((ownWeight(r) + floorLoad(i, r)) * (1 + DESIGN.extra), i.buildingLoad ?? 0);
  // Parts of the floor: corners 1 each, edges 2, inner columns 4.
  const parts = corners + 2 * edges + 4 * inner;
  const onePart = load / parts;
  const columnLoad = onePart * (inner > 0 ? 4 : edges > 0 ? 2 : 1);
  // Ground-floor column: factored load over the axial strength of a tied column (0.65 x 0.80 x Po).
  const strength = 0.65 * 0.8 * (0.85 * DESIGN.fc * (1 - DESIGN.steel) + DESIGN.fy * DESIGN.steel); // N/mm2 of gross area
  const area = (columnLoad * 1000 * DESIGN.factor) / strength; // mm2
  const columnSide = Math.max(0.3, Math.ceil(Math.sqrt(area) / 50) * 0.05);
  const columnSteelKgPerM = columnSide * columnSide * DESIGN.steel * 7850;

  let piles: Design['piles'] = null;
  if (perPileKn && perPileKn > 0) {
    const gravity = pilesPerColumn(onePart / perPileKn);
    // With the earthquake on, a corner or edge column also carries the push of the sway (quakeForces). The worst
    // direction is used for all of them, as the earthquake can come from any side.
    const push = quakePilesOn(i) ? quakeForces(i, r).added : 0;
    const perColumn = push > 0 ? {
      corner: Math.max(gravity.corner, Math.ceil((onePart + push) / perPileKn - 1e-9)),
      edge: Math.max(gravity.edge, Math.ceil((2 * onePart + push) / perPileKn - 1e-9)),
      inner: gravity.inner,
    } : gravity;
    const count = (c: typeof gravity) => corners * c.corner + edges * c.edge + inner * c.inner;
    const total = count(perColumn);
    const cap = (n: number) => { const c = capSize(n, pileDia); return c.a * c.b * c.h; };
    const capConcrete = corners * cap(perColumn.corner) + edges * cap(perColumn.edge) + inner * cap(perColumn.inner);
    piles = { perColumn, total, capConcrete, quake: total - count(gravity) };
  }
  return { footprintM2, lengthM, widthM, columnsX, columnsY, columns, load, columnLoad, onePart, columnSide, columnSteelKgPerM, piles };
}

/**
 * A rough earthquake check by the equivalent static method of BNBC 2020 [VERIFY with the engineer]: Dhaka, zone
 * coefficient Z = 0.20, homes I = 1, an intermediate concrete moment frame R = 5, soft-to-medium soil (site class SD:
 * S = 1.35, TB 0.2 s, TC 0.8 s, TD 2.0 s), period T = 0.0466 h^0.9, Sa = (2/3)(Z I / R) Cs, and the base shear
 * V = Sa W with W the building's own weight and 25% of the floor load. The forces grow with height, so the turning
 * moment is about V × 0.7 h. The columns take it as push and pull in proportion to their distance from the middle
 * (M x / Σx²), and the outer row takes the most. In the working-load combination D + 0.75 L + 0.75 × 0.7 E only 0.525
 * of it is added. Wind on a heavy concrete building of up to about 15 floors is usually smaller than this.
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
  'columnCount', 'columnWidth', 'columnDepth', 'pileCount', 'capConcrete', 'footingLoad', 'pileType', 'pileShape', 'pileDia', 'pileLength',
  'beamLength', 'wallLength', 'autoWall', // from the size of the building and its rooms (space.ts)
] as const;

/** Whether a building this tall can be put on footings without a soil report. */
export const footingsWithoutReport = (i: Inputs) => (i.buildingFloors ?? i.floors) <= FOOTING.maxFloors;

/**
 * Without a soil report the piles cannot be sized. A small building (up to 5 floors) gets footings on the assumed
 * bearing capacity instead; a taller one, or one whose footings would not fit between the columns, gets no foundation
 * until there is a report. The columns are always worked out. Three passes, because the columns and footings add
 * a little weight.
 */
export function frameOnly(i: Inputs, footings = true): Inputs {
  let patch: Inputs = { pileCount: 0, capConcrete: 0, footingLoad: null };
  for (let pass = 0; pass < 3; pass += 1) {
    const next = { ...i, ...patch };
    const d = preliminaryDesign(next, calculateEstimate(next), null, i.pileDia);
    const columns = { columnCount: d.columns, columnWidth: Math.min(1, d.columnSide), columnDepth: Math.min(1, d.columnSide), pileCount: 0 };
    const footing = footings && footingsWithoutReport(i) ? footingDetail({ ...next, ...columns, footingLoad: d.onePart }) : null;
    patch = { ...columns, footingLoad: footing ? d.onePart : null, capConcrete: footing ? Math.ceil(footing.m3 * 10) / 10 : 0 };
  }
  return patch;
}

/** One pile size, with the soil report's capacity for it. */
export interface PileChoice { pileDia: number; pileLength: number; capacity: Capacity | null | undefined }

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
}

export function planFromReport(i: Inputs, choices: PileChoice[]): PilePlan | null {
  let best: { patch: Inputs; total: number; perPileKn: number; rank: number } | null = null;
  let cheapest: { patch: Inputs; total: number; room: number } | null = null;
  for (const c of choices) {
    const perPileKn = pileValueKn(c.capacity, i) ?? 0;
    if (perPileKn <= 0) continue;
    const size = { pileType: 'bored', pileShape: 'round', pileDia: c.pileDia, pileLength: c.pileLength };
    let next: Inputs = { ...i, ...size };
    let patch: Inputs = size;
    let most = 0;
    for (let pass = 0; pass < 2; pass += 1) {
      const d = preliminaryDesign(next, calculateEstimate(next), perPileKn, c.pileDia);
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
    const total = calculateEstimate(next).cost.total;
    // Very large caps (more than MAX_PER_CAP piles) are used only when no size avoids them, and more piles than fit
    // under the building at the usual spacing only when no size fits.
    const rank = (patch.pileCount as number) > pileRoom(next) ? 2 : most > MAX_PER_CAP ? 1 : 0;
    if (!best || rank < best.rank || (rank === best.rank && total < best.total)) best = { patch, total, perPileKn, rank };
    if (!cheapest || total < cheapest.total) cheapest = { patch, total, room: pileRoom(next) };
  }
  if (!best) return null;
  const c = cheapest!;
  const passed = c.patch !== best.patch && (c.patch.pileCount as number) > c.room;
  return {
    patch: best.patch, total: best.total, perPileKn: best.perPileKn,
    ...(passed ? { tooMany: { pileDia: c.patch.pileDia as number, pileLength: c.patch.pileLength as number, piles: c.patch.pileCount as number, room: c.room } } : {}),
  };
}

/**
 * What a pile load test would save: without a test only half the report's pile value is used, with one the full value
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
 * Pile sizes with a value taken from an assumed side friction, for a rough estimate without a soil report: the friction
 * times the side area of the pile, nothing for the tip. It already includes the safety margin, and is not doubled for a
 * load test [VERIFY with the engineer].
 */
export const assumedPileChoices = (i: Inputs): PileChoice[] => PILE_CHOICES.map((s) => ({
  ...s,
  capacity: { complete: true, boreholes: 0, missing: [], load_tested: true, strict_kn: Math.round(Number(i.pileFriction ?? 15) * Math.PI * s.pileDia * s.pileLength) },
}));

/** The most piles under one column the plan prefers; larger groups act less well together [VERIFY with the engineer]. */
export const MAX_PER_CAP = 9;

/**
 * The bored pile sizes tried with a soil report: 16 to 24 inch, 40 to 80 ft long [VERIFY with the engineer]. A one-floor
 * building then gets short, thin piles, and a tall one longer piles. A size the report does not cover is left out.
 */
export const PILE_CHOICES = [0.406, 0.457, 0.508, 0.61].flatMap((pileDia) => [12.2, 15.2, 18.3, 19.8, 21.3, 24.4].map((pileLength) => ({ pileDia, pileLength })));
