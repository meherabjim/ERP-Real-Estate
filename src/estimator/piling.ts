/**
 * The foundation take-off, the way an engineer works out the bar list of piles, pile caps and columns:
 * how many bars, how thick and how long, where the rings or the spiral go and how far apart, and how much concrete.
 *
 * The estimate uses it for the steel and concrete of the piles and pile caps. It is for the budget only. The
 * engineer's signed drawings decide the real bars.
 *
 * Detailing rules [VERIFY with the engineer]. The bar size, number, spacing and cover the engineer enters in the
 * estimate (the "Bar design" section) replace them:
 * - Bored pile: main bars at least 0.5% of the pile area and at least 6 bars (16 mm up to 550 mm piles, such as 18 and 20 inch, and 20 mm above),
 *   running the full length and 40 bar widths into the cap; 75 mm cover; a 10 mm spiral at 75 mm in the top 3 m and
 *   150 mm below; a 12 mm stiffener ring every 2 m inside the cage; 0.6 m of extra concrete at the head that is
 *   broken off later, and 10% extra concrete for the bored hole.
 * - Precast pile: main bars at least 1.25% of the pile area and at least 4 bars; 40 mm cover; 8 mm ties at 75 mm for
 *   3 pile widths at each end and 150 mm between.
 * - Bars come 12 m long; each joint overlaps 50 bar widths.
 * - Pile cap: piles 3 pile widths apart, 150 mm past the outer piles, at least 750 mm or 2 pile widths deep; 20 mm
 *   bars at 150 mm both ways at the bottom, bent up the sides, and 12 mm at 200 mm both ways at the top; 75 mm
 *   cover; 75 mm of lean concrete under it.
 * - Column: 1.5% steel (at least 4 bars, an even number; 20 mm bars from 400 mm columns, 16 mm below); 40 mm cover;
 *   10 mm ties at 100 mm near each floor and beam, over the column's width, a sixth of its height or 450 mm,
 *   whichever is most, and between them at 16 bar widths, 48 tie widths, the column's width or 300 mm, whichever is
 *   least; bars joined at each floor with a 50 bar width overlap, and started in the pile cap.
 */
import type { Inputs, Result } from './calc';
import { roomPlan } from './room';

/** Lean concrete 1:3:6 under caps, grade beams and the ground-floor slab, per m³: bags, m³ of sand, m³ of brick chips. */
export const LEAN = { cement: 4.4, sand: 0.46, coarse: 0.92, thickness: 0.075 };

export const DETAIL = {
  stock: 12, anchor: 40, lap: 50,
  bored: { minSteel: 0.005, minBars: 6, cover: 0.075, tie: 10, topZone: 3, topPitch: 0.075, pitch: 0.15, ring: 12, ringEvery: 2, head: 0.6, extra: 0.1 },
  precast: { minSteel: 0.0125, minBars: 4, cover: 0.04, tie: 8, endZone: 3, topPitch: 0.075, pitch: 0.15 },
  cap: { edge: 0.15, spacing: 3, minDepth: 0.75, cover: 0.075, bottom: 20, bottomAt: 0.15, top: 12, topAt: 0.2, lean: 0.075 },
  column: { steel: 0.015, cover: 0.04, tie: 10, endAt: 0.1 },
};

/** kg in one metre of a bar of `mm` millimetres. */
export const barKg = (mm: number) => (mm * mm) / 162;
const area = (mm: number) => (Math.PI * mm * mm) / 4;
/** A bar longer than one stock length is joined, and each joint overlaps. */
const withLaps = (length: number, mm: number) => length + Math.max(0, Math.ceil(length / DETAIL.stock - 1e-9) - 1) * (DETAIL.lap * mm) / 1000;

export interface BarLine {
  /** What the bar is for: 'main', 'spiral', 'ties', 'rings', 'bottom', 'top', 'starter'. */
  role: string; mm: number; count: number; length: number; kg: number;
  /** Spacing in metres, where it has one. */
  at?: number;
}
const line = (role: string, mm: number, count: number, length: number, at?: number): BarLine =>
  ({ role, mm, count, length, kg: count * length * barKg(mm), ...(at ? { at } : {}) });

export interface PileDetail {
  type: 'bored' | 'precast'; count: number; width: number; length: number; shape: 'round' | 'square';
  cover: number;
  /** Bars in one pile. */
  bars: BarLine[];
  /** Ties or spiral: close spacing, the length it covers at each end, and the spacing between. */
  ties: { mm: number; kind: 'spiral' | 'ties'; closeAt: number; closeLength: number; ends: 1 | 2; at: number };
  steelKgEach: number; steelKg: number;
  /** Concrete in the finished piles, and the concrete poured with the head and the extra for the hole. */
  netM3: number; pouredM3: number; headM3: number;
}

/** The bars and concrete of the piles. Null without piles. */
export function pileDetail(i: Inputs): PileDetail | null {
  const count = i.pileCount as number;
  if (!(count > 0) || !(i.pileDia > 0) || !(i.pileLength > 0)) return null;
  const type: 'bored' | 'precast' = i.pileType === 'precast' ? 'precast' : 'bored';
  const shape: 'round' | 'square' = i.pileShape === 'square' ? 'square' : 'round';
  const D = i.pileDia as number;
  const L = i.pileLength as number;
  const gross = shape === 'square' ? D * D : Math.PI * (D / 2) ** 2;
  const rule = DETAIL[type];
  // The engineer's bars, where they are given in the estimate (mm). Otherwise the rules above.
  const mm: number = i.pileBarMm ?? (type === 'bored' ? (D <= 0.55 ? 16 : 20) : (D <= 0.35 ? 16 : 20));
  let n = Math.max(rule.minBars, Math.ceil((rule.minSteel * gross * 1e6) / area(mm) - 1e-9));
  if (shape === 'square') n = Math.ceil(n / 4) * 4; // the same number of bars on each side
  if (i.pileBars) n = i.pileBars;
  const cover: number = i.pileCover ? i.pileCover / 1000 : rule.cover;
  const tie: number = i.pileTieMm ?? rule.tie;
  const topPitch: number = i.pileTieCloseAt ? i.pileTieCloseAt / 1000 : rule.topPitch;
  const pitch: number = i.pileTieAt ? i.pileTieAt / 1000 : rule.pitch;
  const mainLength = withLaps(L - cover + (DETAIL.anchor * mm) / 1000, mm);
  const bars: BarLine[] = [line('main', mm, n, mainLength)];
  let ties: PileDetail['ties'];
  if (type === 'bored') {
    const b = DETAIL.bored;
    const core = D - 2 * cover - tie / 1000; // centre line of the spiral
    const close = Math.min(b.topZone, L);
    const turn = (p: number) => Math.sqrt((Math.PI * core) ** 2 + p * p);
    const spiral = (close / topPitch) * turn(topPitch) + ((L - close) / pitch) * turn(pitch);
    bars.push(line('spiral', tie, 1, withLaps(spiral, tie)));
    const rings = Math.floor(L / b.ringEvery) + 1;
    bars.push(line('rings', b.ring, rings, Math.PI * (D - 2 * cover - (2 * tie + mm) / 1000) + 0.3, b.ringEvery));
    ties = { mm: tie, kind: 'spiral', closeAt: topPitch, closeLength: close, ends: 1, at: pitch };
  } else {
    const p = DETAIL.precast;
    const close = Math.min(p.endZone * D, L / 2);
    const count = 2 * Math.ceil(close / topPitch - 1e-9) + Math.ceil((L - 2 * close) / pitch - 1e-9) + 1;
    const side = D - 2 * cover;
    bars.push(line('ties', tie, count, shape === 'square' ? 4 * side + 0.2 : Math.PI * side + 0.2));
    ties = { mm: tie, kind: 'ties', closeAt: topPitch, closeLength: close, ends: 2, at: pitch };
  }
  const steelKgEach = bars.reduce((a, b) => a + b.kg, 0);
  const netM3 = count * gross * L;
  const headM3 = type === 'bored' ? count * gross * DETAIL.bored.head : 0;
  const pouredM3 = type === 'bored' ? (netM3 + headM3) * (1 + DETAIL.bored.extra) : netM3;
  return { type, count, width: D, length: L, shape, cover, bars, ties, steelKgEach, steelKg: steelKgEach * count, netM3, pouredM3, headM3 };
}

/** The size of a cap over `piles` piles of width `D`: length, width and depth in metres. */
export function capSize(piles: number, D: number) {
  const c = DETAIL.cap;
  const cols = Math.ceil(Math.sqrt(piles));
  const rows = Math.ceil(piles / cols);
  const s = c.spacing * D;
  const pad = D + 2 * c.edge;
  return { a: (cols - 1) * s + pad, b: (rows - 1) * s + pad, h: Math.max(c.minDepth, 2 * D) };
}

export interface CapGroup { piles: number; caps: number; kind?: 'corner' | 'edge' | 'inner' | 'any' | 'raft' | 'outerLine' | 'innerLine' }

/** When separate pile caps would cover more than this share of the ground under the building, one pile raft is used. */
export const CAPS_CROWDED = 0.6;

/**
 * How many piles of width D fit under the building with their centres DETAIL.cap.spacing widths apart both ways,
 * the outer ones on the edge of the building [VERIFY with the engineer: some codes allow 2.5 widths].
 */
export function pileRoom(i: Inputs, D = Number(i.pileDia) || 0): number {
  if (!(D > 0)) return 0;
  const g = columnGrid(i);
  const s = DETAIL.cap.spacing * D;
  const along = (m: number) => Math.floor(m / s + 1e-9) + 1;
  return along(g.lengthM) * along(g.widthM);
}

/** Columns about 5 m apart both ways, on a footprint about 1.3 times as long as it is wide. Assumed [VERIFY]. */
export const GRID = { span: 5, aspect: 1.3, minPiles: 2 };
const SQFT = 0.09290304;
/**
 * The longest span the column grid allows, m: the engineer's maxColumnSpan, or GRID.span (5 m) when empty
 * (2026-12-20). The grid puts as many column lines as it takes to keep every span at or under it (ceil)
 * [VERIFY with the engineer].
 */
export const spanOf = (i: Inputs) => (Number(i.maxColumnSpan) > 0 ? Number(i.maxColumnSpan) : GRID.span);

/**
 * The outside area of one flat, sq ft. For one room (buildingType 'room') the area typed is the room's inside, so the
 * outer walls are added round it, as for a square room: 100 sq ft inside with 250 mm walls is about 135.5 sq ft.
 */
export function builtArea(i: Inputs): number {
  const a = Number(i.unitArea) || 0;
  if (i.buildingType !== 'room' || !(a > 0)) return i.unitArea as number;
  // Rooms in a row (room.ts, combined round): the row's built area shared by its rooms, as the rooms are the "units".
  const p = roomPlan(i)!;
  return p.builtSqft / Math.max(1, Number(i.units) || p.count);
}

/** How deep the footings sit: 1.5 m, or deeper when the soil report needs it (footingDepth, set by chooseFoundation). */
export const footingDepthOf = (i: Inputs) => Math.max(FOOTING.depth, Number(i.footingDepth) || 0);

/** The column grid of the preliminary design: rows each way, and how many columns are at corners, edges and inside. */
export function columnGrid(i: Inputs) {
  const footprintM2 = i.units * builtArea(i) * SQFT;
  // Rooms in a row have their own outer size (room.ts); a building is GRID.aspect long for its width.
  const room = Number(i.unitArea) > 0 ? roomPlan(i) : null;
  const lengthM = room ? room.outerLength : Math.sqrt(footprintM2 * GRID.aspect);
  const widthM = room ? room.outerDepth : footprintM2 / lengthM;
  const span = spanOf(i);
  const columnsX = Math.max(2, Math.ceil(lengthM / span) + 1);
  const columnsY = Math.max(2, Math.ceil(widthM / span) + 1);
  return {
    footprintM2, lengthM, widthM, columnsX, columnsY, columns: columnsX * columnsY,
    corners: 4, edges: 2 * (columnsX - 2) + 2 * (columnsY - 2), inner: (columnsX - 2) * (columnsY - 2),
  };
}

/**
 * Group efficiency of the piles under one cap (Converse-Labarre), added 2026-12-17: piles close together carry less
 * than the sum of single piles. With m rows of n piles (as capSize lays them out) and centres DETAIL.cap.spacing
 * widths apart, θ = atan(D / s) in degrees: E = 1 − θ × ((n − 1) m + (m − 1) n) / (90 m n). At 3 widths θ = 18.4°:
 * 2 piles 0.90, 4 piles 0.80, 9 piles 0.73. [VERIFY with the engineer: some take 1 for piles in sand.]
 */
export function groupEfficiency(piles: number): number {
  if (!(piles > 1)) return 1;
  const n = Math.ceil(Math.sqrt(piles));
  const m = Math.ceil(piles / n);
  const theta = (Math.atan(1 / DETAIL.cap.spacing) * 180) / Math.PI;
  return 1 - (theta * ((n - 1) * m + (m - 1) * n)) / (90 * m * n);
}

/**
 * The efficiency of a group when only the skin friction in clay and silt is reduced (the owner's decision of
 * 2026-12-17): `clayShare` is that friction's share of one pile's load (assumedSoil.ts claySharePart). Sand friction
 * and end bearing keep their full value, so a pile in sand is 1.0. [VERIFY with the engineer.]
 */
export const groupFactor = (piles: number, clayShare: number) =>
  1 - Math.min(1, Math.max(0, clayShare)) * (1 - groupEfficiency(piles));

/**
 * The share of a pile's load the group efficiency acts on, as the foundation was designed (pileClayShare, set with
 * the piles by design.ts). Empty means no soil layers are known (an estimate saved before 2026-12-17, or piles typed
 * in): all the friction is taken as clay, so the efficiency acts on all of it, the safer side (the owner's decision of
 * 2026-12-18). Every pile design the app makes sets it.
 */
export const clayShareOf = (i: Inputs) => {
  const v = Number(i.pileClayShare);
  return i.pileClayShare === null || i.pileClayShare === undefined || i.pileClayShare === '' || !Number.isFinite(v) ? 1 : v;
};

/** The fewest piles in one cap that carry `need` single piles' load as a group: piles × groupFactor ≥ need. */
export function pilesFor(need: number, clayShare = 1): number {
  let n = Math.max(1, Math.ceil(need - 1e-9));
  while (n * groupFactor(n, clayShare) < need - 1e-9) n += 1;
  return n;
}

/**
 * Piles under each column when a column carries its share of the floor around it (corner 1 part, edge 2, inner 4)
 * and every column has at least 2. `r` is the piles needed for one part, as single piles; the group efficiency of
 * the clay friction is taken into account (pilesFor).
 */
export const pilesPerColumn = (r: number, clayShare = 1) => {
  const n = (share: number) => Math.max(GRID.minPiles, pilesFor(r * share, clayShare));
  return { corner: n(1), edge: n(2), inner: n(4) };
};

/**
 * Shares the estimate's piles between the columns the way the preliminary design does. With the design's own pile
 * count, this gives exactly the design's caps. Null when the columns are not the design's grid, or there are fewer
 * than 2 piles a column: then the piles are shared evenly.
 */
/**
 * The piles under a corner, an edge and an inner column for `total` piles on the grid `g`: the largest of the loads
 * where a column gets one more pile (k piles carry k × groupFactor(k), for a corner's 1 part, an edge's 2 and an inner
 * column's 4) whose piles still add up to at most `total`. The piles needed never go down as the load goes up, so it
 * is found by halving within each of the three (2026-12-20: trying every load in turn, three for every pile, made a
 * tower's estimate many times slower; the answer is the same).
 */
export function columnPiles(total: number, share: number, g: { corners: number; edges: number; inner: number }) {
  const sum = (c: ReturnType<typeof pilesPerColumn>) => g.corners * c.corner + g.edges * c.edge + g.inner * c.inner;
  const load = (m: number, part: number) => (m * groupFactor(m, share)) / part;
  let top = -1;
  for (const part of [1, 2, 4]) {
    let lo = 1; let hi = total;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (sum(pilesPerColumn(load(mid, part), share)) > total) hi = mid - 1;
      else { top = Math.max(top, load(mid, part)); lo = mid + 1; }
    }
  }
  return top >= 0 ? pilesPerColumn(top, share) : pilesPerColumn(0, share);
}

export function pileGroups(i: Inputs): CapGroup[] | null {
  const g = columnGrid(i);
  const all = i.pileCount as number;
  if (g.columns !== i.columnCount || all < GRID.minPiles * g.columns) return null;
  // Piles added for earthquakes (design.ts) are shared out under the edge and corner columns after the rest.
  const quake = Math.max(0, Math.min(Math.round(Number(i.quakePiles) || 0), all - GRID.minPiles * g.columns));
  const total = all - quake;
  const sum = (c: ReturnType<typeof pilesPerColumn>) => g.corners * c.corner + g.edges * c.edge + g.inner * c.inner;
  const share = clayShareOf(i);
  const best = columnPiles(total, share, g);
  // Piles left over go to the inner columns first, then the edges, then the corners.
  let left = total - sum(best);
  const each: { kind: CapGroup['kind']; piles: number }[] = [];
  for (const [kind, caps, piles] of [['inner', g.inner, best.inner], ['edge', g.edges, best.edge], ['corner', g.corners, best.corner]] as const) {
    for (let n = 0; n < caps; n += 1) {
      const more = left > 0 ? 1 : 0;
      left -= more;
      each.push({ kind, piles: piles + more });
    }
  }
  if (left > 0) return null;
  // The earthquake piles: one at a time to the outer columns, corners first, as they carry the least of the floors.
  const outer = [...each.filter((x) => x.kind === 'corner'), ...each.filter((x) => x.kind === 'edge')];
  for (let n = 0; n < quake && outer.length; n += 1) outer[n % outer.length].piles += 1;
  // Back to groups of the same kind and size.
  const groups: CapGroup[] = [];
  for (const x of each) {
    const same = groups.find((y) => y.kind === x.kind && y.piles === x.piles);
    if (same) same.caps += 1;
    else groups.push({ kind: x.kind, piles: x.piles, caps: 1 });
  }
  return groups;
}export interface CapLine extends CapGroup { a: number; b: number; h: number; m3: number; bars: BarLine[]; steelKg: number }
export interface CapDetail {
  groups: CapLine[]; m3: number; steelKg: number; leanM3: number; caps: number;
  /** Footings on the ground, not pile caps: without a soil report, for a small building. */
  footing?: boolean;
  /** Footings only: the concrete of the short columns from the footing up to the ground floor. */
  neckM3?: number;
  /** One slab (raft) under the whole building, as separate footings would not fit between the columns. */
  raft?: boolean;
  /** Combined footings: one long footing under each line of columns, as separate footings would not fit. */
  combined?: boolean;
}

/**
 * Pile caps, one under each column. The piles are shared as in the preliminary design (pileGroups), or, when the
 * columns are not on its grid, as evenly as possible.
 */
export function capDetail(i: Inputs, groups?: CapGroup[]): CapDetail | null {
  const piles = i.pileCount as number;
  const D = i.pileDia as number;
  if (!(piles > 0) || !(D > 0)) return null;
  groups ??= pileGroups(i) ?? undefined;
  if (!groups) {
    const caps = Math.max(1, Math.min(i.columnCount as number || 1, piles));
    const base = Math.floor(piles / caps);
    const more = piles - base * caps;
    groups = [{ piles: base + 1, caps: more, kind: 'any' as const }, { piles: base, caps: caps - more, kind: 'any' as const }].filter((g) => g.caps > 0 && g.piles > 0);
  }
  const c = DETAIL.cap;
  const lines: CapLine[] = groups.map((g) => {
    const { a, b, h } = capSize(g.piles, D);
    const along = (span: number, across: number, mm: number, at: number, legs: boolean) =>
      line(legs ? 'bottom' : 'top', mm, Math.floor((across - 2 * c.cover) / at + 1e-9) + 1, span - 2 * c.cover + (legs ? 2 * (h - 2 * c.cover) : 0), at);
    const bars = [
      along(a, b, c.bottom, c.bottomAt, true), along(b, a, c.bottom, c.bottomAt, true),
      along(a, b, c.top, c.topAt, false), along(b, a, c.top, c.topAt, false),
    ];
    const steelKg = bars.reduce((s, x) => s + x.kg, 0);
    return { ...g, a, b, h, m3: a * b * h, bars, steelKg };
  });
  const area = lines.reduce((s, g) => s + g.caps * g.a * g.b, 0);
  const grid = columnGrid(i);
  if (i.pileRaft === true || (grid.footprintM2 > 0 && area > CAPS_CROWDED * grid.footprintM2)) {
    // Separate caps would almost touch, or the piles only fit with the raft carrying part of the load (design.ts
    // PILE_RAFT): one pile raft under the whole building instead.
    const a = Math.round((grid.lengthM + D + 2 * c.edge) * 100) / 100;
    const b = Math.round((grid.widthM + D + 2 * c.edge) * 100) / 100;
    const h = Math.max(...lines.map((g) => g.h));
    const along = (span: number, across: number, mm: number, at: number, legs: boolean) =>
      line(legs ? 'bottom' : 'top', mm, Math.floor((across - 2 * c.cover) / at + 1e-9) + 1, span - 2 * c.cover + (legs ? 2 * (h - 2 * c.cover) : 0), at);
    const bars = [
      along(a, b, c.bottom, c.bottomAt, true), along(b, a, c.bottom, c.bottomAt, true),
      along(a, b, c.top, c.topAt, false), along(b, a, c.top, c.topAt, false),
    ];
    const steelKg = bars.reduce((s, x) => s + x.kg, 0);
    return {
      groups: [{ piles, caps: 1, kind: 'raft', a, b, h, m3: a * b * h, bars, steelKg }], caps: 1, raft: true,
      m3: a * b * h, steelKg, leanM3: (a + 2 * c.lean) * (b + 2 * c.lean) * c.lean,
    };
  }
  return {
    groups: lines,
    caps: lines.reduce((s, g) => s + g.caps, 0),
    m3: lines.reduce((s, g) => s + g.caps * g.m3, 0),
    steelKg: lines.reduce((s, g) => s + g.caps * g.steelKg, 0),
    leanM3: lines.reduce((s, g) => s + g.caps * (g.a + 2 * c.lean) * (g.b + 2 * c.lean) * c.lean, 0),
  };
}

/**
 * Footings without a soil report, for a small building [VERIFY with a soil test and the engineer]:
 * - one square footing under each column, sized for its share of the building's weight (corner 1 part, edge 2,
 *   inner 4) on the assumed bearing capacity, plus 10% for the footing and the soil on it; at least 1 m wide
 * - depth 0.15 m + a fifth of the width, at least 300 mm; bottom 1.5 m below the ground
 * - 12 mm bars 150 mm apart both ways at the bottom (16 mm from 2.5 m wide), 75 mm cover, on 75 mm lean concrete
 * - the column carries on from the footing up to the ground floor (its neck)
 */
export const FOOTING = { depth: 1.5, min: 1, extra: 0.1, maxFloors: 5, gap: 1.2, at: 0.15, cover: 0.075 };

export function footingSize(load: number, bearing: number) {
  const b = Math.round(Math.max(FOOTING.min, Math.ceil(Math.sqrt((load * (1 + FOOTING.extra)) / bearing) / 0.05 - 1e-9) * 0.05) * 100) / 100;
  const h = Math.round(Math.max(0.3, Math.ceil((0.15 + b / 5) / 0.05 - 1e-9) * 0.05) * 100) / 100;
  return { b, h };
}

/**
 * Separate footings, or a raft when they would leave less than 1.2 m to the next column's or cover more than half the
 * ground. Null with piles, without a worked-out load, or when even a raft presses the soil harder than it carries.
 */
export function footingDetail(i: Inputs): CapDetail | null {
  const part = Number(i.footingLoad) || 0;
  const bearing = Number(i.soilBearing) || 0;
  if ((i.pileCount as number) > 0 || !(part > 0) || !(bearing > 0)) return null;
  const g = columnGrid(i);
  // A raft when the user chose one, even where separate footings would fit.
  if (i.foundationType === 'mat') return raftDetail(i, g, part);
  const kinds: [CapGroup['kind'], number, number][] = [['corner', g.corners, 1], ['edge', g.edges, 2], ['inner', g.inner, 4]];
  const c = FOOTING;
  const lines: CapLine[] = [];
  // The real distance between columns, the shorter way (until 2026-12-17 the largest span allowed, GRID.span, 5 m).
  const spacing = Math.min(g.lengthM / Math.max(1, g.columnsX - 1), g.widthM / Math.max(1, g.columnsY - 1));
  for (const [kind, caps, parts] of kinds) {
    if (!caps) continue;
    const { b, h } = footingSize(part * parts, bearing);
    if (b > spacing - c.gap) return cheaper(combinedDetail(i, g, part, bearing), raftDetail(i, g, part));
    const mm = b >= 2.5 ? 16 : 12;
    const count = Math.floor((b - 2 * c.cover) / c.at + 1e-9) + 1;
    const length = b - 2 * c.cover + 0.2; // with short bends at the ends
    const bars = [line('bottom', mm, count, length, c.at), line('bottom', mm, count, length, c.at)];
    lines.push({ piles: 0, caps, kind, a: b, b, h, m3: b * b * h, bars, steelKg: bars.reduce((x, y) => x + y.kg, 0) });
  }
  // Footings covering most of the ground: one raft is simpler to dig and cast [VERIFY the share with the engineer].
  const ground = g.lengthM * g.widthM;
  if (ground > 0 && lines.reduce((s, x) => s + x.caps * x.a * x.b, 0) / ground > RAFT.share) return cheaper(combinedDetail(i, g, part, bearing), raftDetail(i, g, part));
  const columns = lines.reduce((s, x) => s + x.caps, 0);
  const neckM3 = columns * (i.columnWidth as number) * (i.columnDepth as number) * Math.max(0, footingDepthOf(i) - Math.max(...lines.map((x) => x.h)));
  const lean = DETAIL.cap.lean;
  return {
    groups: lines, caps: columns, footing: true, neckM3,
    m3: lines.reduce((s, x) => s + x.caps * x.m3, 0) + neckM3,
    steelKg: lines.reduce((s, x) => s + x.caps * x.steelKg, 0),
    leanM3: lines.reduce((s, x) => s + x.caps * (x.a + 2 * lean) * (x.b + 2 * lean) * lean, 0),
  };
}

/**
 * Combined footings, tried before a raft when separate footings would not fit (plan section 13): one long footing
 * under each line of columns, both ways tried, the one with less concrete kept [VERIFY all sizes with the engineer].
 * - a line's load is its columns' parts (corner 1, edge 2, inner 4) plus 10% for the footing and the soil on it,
 *   spread over its length: the columns' line plus COMBINED.edge past the end columns at each end
 * - width to carry that on the bearing capacity, rounded up to 50 mm, at least FOOTING.min
 * - depth as a separate footing of that width, and at least an eighth of the span between the columns, as the
 *   footing bends between them like an upside-down beam
 * - bars 150 mm apart: across at the bottom, along at the bottom and along at the top
 * - fails when two lines leave less than FOOTING.gap between them, or cover more than COMBINED.share of the ground
 *   (plan section 13: combined footings up to about 75% of the footprint). [DECIDE] RAFT.share (half) still decides
 *   when separate footings give way; these long footings are tried before the raft, with the plan's own limit, since
 *   they always cover a little more ground than separate ones and could never pass the half.
 */
export const COMBINED = { edge: 0.5, spanDepth: 8, share: 0.75, steelPerM3: 100 };

/**
 * Combined footings or the raft, whichever costs less: a m³ of concrete is taken as about COMBINED.steelPerM3 kg of
 * steel in price. Long footings under a line of columns are deep (an eighth of the span), so for a light building a
 * thin raft can be cheaper. [DECIDE] by concrete and steel, not by the estimate's own rates.
 */
function cheaper(combined: CapDetail | null, raft: CapDetail | null): CapDetail | null {
  if (!combined || !raft) return combined ?? raft;
  const price = (d: CapDetail) => d.m3 + d.steelKg / COMBINED.steelPerM3;
  return price(combined) <= price(raft) ? combined : raft;
}

function combinedDetail(i: Inputs, g: ReturnType<typeof columnGrid>, part: number, bearing: number): CapDetail | null {
  const c = FOOTING;
  // Not for footings set deeper than the usual 1.5 m (the owner's decision of 2026-12-17): long footings in a deep pit
  // are not what a small building gets; there it is separate footings, or a raft or piles.
  if (footingDepthOf(i) > c.depth) return null;
  const ground = g.lengthM * g.widthM;
  const tries = [
    { along: g.lengthM, across: g.widthM, inLine: g.columnsX, lines: g.columnsY },
    { along: g.widthM, across: g.lengthM, inLine: g.columnsY, lines: g.columnsX },
  ].map(({ along, across, inLine, lines: count }) => {
    const length = Math.round((along + 2 * COMBINED.edge) * 100) / 100;
    const span = along / Math.max(1, inLine - 1);
    const spacing = across / Math.max(1, count - 1);
    // An outer line: 2 corners and edge columns between them; an inner line: 2 edge columns and inner ones between.
    const kinds: [CapGroup['kind'], number, number][] = [['outerLine', Math.min(2, count), 2 + 2 * (inLine - 2)], ['innerLine', Math.max(0, count - 2), 4 + 4 * (inLine - 2)]];
    const groups: CapLine[] = [];
    for (const [kind, caps, parts] of kinds) {
      if (!caps) continue;
      const width = Math.round(Math.max(c.min, Math.ceil((part * parts * (1 + c.extra)) / (bearing * length) / 0.05 - 1e-9) * 0.05) * 100) / 100;
      const h = Math.round(Math.max(0.3, Math.ceil((0.15 + width / 5) / 0.05 - 1e-9) * 0.05, Math.ceil(span / COMBINED.spanDepth / 0.05 - 1e-9) * 0.05) * 100) / 100;
      const mm = width >= 2.5 ? 16 : 12;
      const bars = [
        line('bottom', mm, Math.floor((length - 2 * c.cover) / c.at + 1e-9) + 1, width - 2 * c.cover + 0.2, c.at),
        line('bottom', mm, Math.floor((width - 2 * c.cover) / c.at + 1e-9) + 1, length - 2 * c.cover + 0.2, c.at),
        line('top', RAFT.top, Math.floor((width - 2 * c.cover) / c.at + 1e-9) + 1, length - 2 * c.cover + 0.2, c.at),
      ];
      groups.push({ piles: 0, caps, kind, a: length, b: width, h, m3: length * width * h, bars, steelKg: bars.reduce((x, y) => x + y.kg, 0) });
    }
    const outer = groups[0].b; const inner = groups[1]?.b ?? outer;
    // The narrowest clear gap between two lines next to each other.
    const gap = count < 2 ? Infinity : spacing - (count > 2 ? Math.max((outer + inner) / 2, inner) : outer);
    const area = groups.reduce((s, x) => s + x.caps * x.a * x.b, 0);
    const ok = gap >= c.gap && !(ground > 0 && area / ground > COMBINED.share);
    return { groups, ok, m3: groups.reduce((s, x) => s + x.caps * x.m3, 0) };
  }).filter((x) => x.ok).sort((x, y) => x.m3 - y.m3);
  const best = tries[0];
  if (!best) return null;
  const lines = best.groups.reduce((s, x) => s + x.caps, 0);
  const neckM3 = g.columns * (i.columnWidth as number) * (i.columnDepth as number) * Math.max(0, footingDepthOf(i) - Math.max(...best.groups.map((x) => x.h)));
  const lean = DETAIL.cap.lean;
  return {
    groups: best.groups, caps: lines, footing: true, combined: true, neckM3,
    m3: best.m3 + neckM3,
    steelKg: best.groups.reduce((s, x) => s + x.caps * x.steelKg, 0),
    leanM3: best.groups.reduce((s, x) => s + x.caps * (x.a + 2 * lean) * (x.b + 2 * lean) * lean, 0),
  };
}

/**
 * A raft: one slab under the whole building, used when separate footings would be too wide to fit between the columns,
 * or would cover more than half (RAFT.share) of the ground under the columns.
 * It reaches RAFT.edge past the outer columns, is RAFT.base + RAFT.perFloor per floor thick (0.3 to 1 m), with a mesh of
 * bars both ways at the bottom and at the top, on lean concrete. Null when even the raft presses the soil harder than
 * its bearing capacity: then the building needs piles [VERIFY all sizes with the engineer].
 */
/** Concrete's weight in kN/m³ (as in strict.ts). */
const RAFT_CONCRETE_KN = 24;

export const RAFT = { edge: 0.5, base: 0.25, perFloor: 0.05, min: 0.3, max: 1, bottom: 16, top: 12, at: 0.15, share: 0.5 };

function raftDetail(i: Inputs, g: ReturnType<typeof columnGrid>, part: number): CapDetail | null {
  const r = RAFT;
  const a = Math.round((g.lengthM + 2 * r.edge) * 100) / 100;
  const b = Math.round((g.widthM + 2 * r.edge) * 100) / 100;
  const load = part * (g.corners + 2 * g.edges + 4 * g.inner);
  const floors = Number(i.buildingFloors ?? i.floors) || 1;
  const h = Math.min(r.max, Math.max(r.min, Math.ceil((r.base + r.perFloor * floors) / 0.05 - 1e-9) * 0.05));
  // The raft's own weight on the soil, in place of the 10% a separate footing adds for itself: a raft is thick and
  // covers all the ground, so the 10% is too little (the load from the columns leaves the foundation out, design.ts
  // carriedWeight). [DECIDE] the gross pressure, the safer side; the soil dug out for it is not taken off.
  // raftAnyway: piling switched off with no soil report (design.ts chooseFoundation, owner's answer of 2026-12-21): the
  // raft is counted on the assumed soil although it presses harder than the soil carries, flagged red.
  if (i.raftAnyway !== true && (load + a * b * h * RAFT_CONCRETE_KN) / (a * b) > (Number(i.soilBearing) || 0)) return null;
  const c = FOOTING.cover;
  const mesh = (role: string, mm: number) => [
    line(role, mm, Math.floor((b - 2 * c) / r.at + 1e-9) + 1, a - 2 * c + 0.2, r.at),
    line(role, mm, Math.floor((a - 2 * c) / r.at + 1e-9) + 1, b - 2 * c + 0.2, r.at),
  ];
  const bars = [...mesh('bottom', r.bottom), ...mesh('top', r.top)];
  const steelKg = bars.reduce((x, y) => x + y.kg, 0);
  // The columns carry on from the raft up to the ground floor.
  const neckM3 = g.columns * (i.columnWidth as number) * (i.columnDepth as number) * Math.max(0, footingDepthOf(i) - h);
  const slabM3 = a * b * h;
  const m3 = slabM3 + neckM3;
  const lean = DETAIL.cap.lean;
  return {
    groups: [{ piles: 0, caps: 1, kind: 'raft', a, b, h, m3: slabM3, bars, steelKg }], caps: 1, footing: true, raft: true, neckM3,
    m3, steelKg, leanM3: (a + 2 * lean) * (b + 2 * lean) * lean,
  };
}

/**
 * Smaller columns higher up: every 3 floors the column carries the floors above it only, so its area can shrink with
 * that load (each side by the square root), rounded up to 50 mm, never below 300 mm or the entered size
 * [VERIFY with the engineer]. Off (columnTaper false), or up to 3 floors, every floor has the ground-floor size.
 */
export const TAPER = { every: 3, min: 0.3, step: 0.05 };

export interface ColumnStage { first: number; floors: number; width: number; depth: number }

/**
 * The column size floor by floor, in runs of the same size. `firstFloor` (0 = ground) and `buildingFloors` let a
 * part of the building (the upper floors, or one floor) take the sizes of its own floors.
 */
export function columnStages(i: Inputs): ColumnStage[] {
  const w = i.columnWidth as number; const d = i.columnDepth as number; const floors = i.floors as number;
  const total = (i.buildingFloors ?? floors) as number;
  const first = (i.firstFloor ?? Math.max(0, total - floors)) as number;
  if (!(floors > 0)) return [];
  if (i.columnTaper === false || total <= TAPER.every) return [{ first, floors, width: w, depth: d }];
  const size = (x: number, share: number) => Math.min(x, Math.max(Math.min(x, TAPER.min),
    Math.round(Math.ceil((x * Math.sqrt(share)) / TAPER.step - 1e-9) * TAPER.step * 100) / 100));
  const out: ColumnStage[] = [];
  for (let f = first; f < first + floors; f += 1) {
    const share = (total - Math.floor(f / TAPER.every) * TAPER.every) / total;
    const width = size(w, share); const depth = size(d, share);
    const last = out.at(-1);
    if (last && last.width === width && last.depth === depth) last.floors += 1;
    else out.push({ first: f, floors: 1, width, depth });
  }
  return out;
}

export interface ColumnSize {
  width: number; depth: number; first: number; floors: number;
  bars: BarLine[];
  ties: { mm: number; closeAt: number; closeLength: number; at: number; perFloor: number };
  /** Steel in one column for one floor. */
  kgPerFloor: number;
}

export interface ColumnDetail extends ColumnSize {
  height: number; count: number;
  /** Every size from the ground up; the first is the one above (the lowest floor). */
  stages: ColumnSize[];
  /** Steel in every column on every floor, with the starter bars. */
  steelKg: number;
}

/** The bars of one column size for one floor. */
function columnSize(i: Inputs, s: ColumnStage): ColumnSize {
  const b = s.width; const d = s.depth; const h = i.columnHeight as number;
  const c = DETAIL.column;
  const mm: number = i.columnBarMm ?? (Math.min(b, d) >= 0.4 ? 20 : 16);
  let n = Math.max(4, Math.ceil((c.steel * b * d * 1e6) / area(mm) - 1e-9));
  if (n % 2) n += 1;
  if (i.columnBars) n = i.columnBars;
  const close = Math.max(Math.max(b, d), h / 6, 0.45);
  const at: number = i.columnTieAt ? i.columnTieAt / 1000
    : Math.floor(Math.min((16 * mm) / 1000, (48 * c.tie) / 1000, Math.min(b, d), 0.3) / 0.025 + 1e-9) * 0.025;
  const perFloor = 2 * Math.ceil(close / c.endAt - 1e-9) + Math.max(0, Math.ceil((h - 2 * close) / at - 1e-9)) + 1;
  const tieLength = 2 * (b - 2 * c.cover + d - 2 * c.cover) + 0.25; // with two 135° hooks
  const bars = [
    line('main', mm, n, h + (DETAIL.lap * mm) / 1000),
    line('ties', c.tie, perFloor, tieLength),
  ];
  return { width: b, depth: d, first: s.first, floors: s.floors, bars, ties: { mm: c.tie, closeAt: c.endAt, closeLength: close, at, perFloor },
    kgPerFloor: bars.reduce((x, y) => x + y.kg, 0) };
}

/** The bars of the columns, size by size (see columnStages), with the starter bars in the caps or footings. */
export function columnDetail(i: Inputs, capDepth: number | null): ColumnDetail | null {
  const h = i.columnHeight as number;
  if (!((i.columnWidth as number) > 0) || !((i.columnDepth as number) > 0) || !(h > 0) || !(i.columnCount > 0) || !(i.floors > 0)) return null;
  const stages = columnStages(i).map((s) => columnSize(i, s));
  const ground = stages[0];
  const mm = ground.bars[0].mm; const n = ground.bars[0].count;
  const starter = capDepth ? line('starter', mm, n, capDepth - DETAIL.cap.cover + (12 * mm) / 1000) : null;
  const count = i.columnCount as number;
  const floors = i.floors as number;
  return {
    ...ground, floors, height: h, count, stages, bars: starter ? [...ground.bars, starter] : ground.bars,
    steelKg: count * (stages.reduce((a, s) => a + s.kgPerFloor * s.floors, 0) + (starter?.kg ?? 0)),
  };
}

export interface Foundation {
  pile: PileDetail | null; caps: CapDetail | null; column: ColumnDetail | null;
  /** Steel and lean concrete of the caps, scaled to the cap concrete in the estimate. */
  capSteelKg: number; capLeanM3: number;
}

/** Everything above for the estimate's inputs. */
export function foundation(i: Inputs): Foundation {
  const pile = pileDetail(i);
  const caps = capDetail(i) ?? footingDetail(i);
  const scale = caps && caps.m3 > 0 ? (i.capConcrete as number) / caps.m3 : 0;
  // On footings the column bars start in the footing, 1.5 m below the ground (or deeper, footingDepthOf).
  const column = columnDetail(i, caps ? (caps.footing ? footingDepthOf(i) : Math.max(...caps.groups.map((g) => g.h))) : null);
  return { pile, caps, column, capSteelKg: caps ? caps.steelKg * scale : 0, capLeanM3: caps ? caps.leanM3 * scale : 0 };
}

/**
 * The piling estimate on its own: the piles (materials, labour and boring work) and the pile caps (concrete, bars,
 * lean concrete and labour). Its pile total is the same as the pile cost inside the whole estimate.
 */
export function foundationCost(i: Inputs, r: Result) {
  const q = r.quantities;
  const f = q.foundation;
  const w = 1 + i.waste / 100;
  // Steel has its own, smaller waste, the same as in the whole estimate.
  const sw = 1 + (i.wasteSteel ?? i.waste) / 100;
  const rates = r.cost.rates;
  const mix = (m3: number) => ({ m3, cement: m3 * i.cementPerM3 * w, sand: m3 * i.sandPerM3 * w, stone: m3 * i.stonePerM3 * w });
  const mixCost = (m: ReturnType<typeof mix>) => m.cement * rates.cement + m.sand * rates.sand + m.stone * rates.stone;
  const pileConcrete = mix(q.pileMix);
  const pileSteel = q.pileSteel * sw;
  const pileMaterials = mixCost(pileConcrete) + pileSteel * rates.steel;
  // Breaking the pile heads and testing the piles, priced as finished work (works.ts).
  const extra = r.cost.works.rows.filter((x) => x.id === 'pileHead' || x.id === 'integrity' || x.id === 'loadTest');
  const pileLabour = r.cost.piles - pileMaterials - r.cost.pilingWork - r.cost.pileWork;
  const byBar = new Map<number, number>();
  for (const b of f.pile?.bars ?? []) byBar.set(b.mm, (byBar.get(b.mm) ?? 0) + b.kg * (f.pile?.count ?? 0) * sw);
  // The caps as the bill of quantities has them: the cap concrete with the frame's coarse aggregate, and the lean
  // concrete under it with its own leaner mix of local sand and brick chips.
  const capM3 = r.volumes.concrete.cap;
  const stone = q.aggregates.frame === 'stone';
  const lean = f.capLeanM3;
  const capConcrete = {
    m3: capM3 + lean, lean,
    cement: (capM3 * i.cementPerM3 + lean * LEAN.cement) * w,
    sand: capM3 * i.sandPerM3 * w,
    local_sand: lean * LEAN.sand * w,
    stone: stone ? capM3 * i.stonePerM3 * w : 0,
    brick_chips: ((stone ? 0 : capM3 * i.stonePerM3) + lean * LEAN.coarse) * w,
  };
  const capSteel = (f.caps ? f.capSteelKg : capM3 * i.steelPerM3) * sw;
  const capMaterials = capConcrete.cement * rates.cement + capConcrete.sand * rates.sand + capConcrete.local_sand * rates.local_sand
    + capConcrete.stone * rates.stone + capConcrete.brick_chips * rates.brick_chips + capSteel * rates.steel;
  const capLabour = capMaterials * ((i.labourConcrete ?? i.labourPct) / 100);
  const piles = r.cost.piles;
  const caps = capMaterials + capLabour;
  return {
    pile: { concrete: pileConcrete, steel: pileSteel, byBar: [...byBar].sort((a, b) => b[0] - a[0]), materials: pileMaterials,
      labour: Math.max(0, pileLabour), work: r.cost.pilingWork, extra, rateMissing: r.cost.pileRateMissing, total: piles },
    cap: { concrete: capConcrete, lean: f.capLeanM3, steel: capSteel, materials: capMaterials, labour: capLabour, total: caps },
    total: piles + caps,
  };
}
