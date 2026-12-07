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

export interface CapGroup { piles: number; caps: number; kind?: 'corner' | 'edge' | 'inner' | 'any' }

/** Columns about 5 m apart both ways, on a footprint about 1.3 times as long as it is wide. Assumed [VERIFY]. */
export const GRID = { span: 5, aspect: 1.3, minPiles: 2 };
const SQFT = 0.09290304;

/** The column grid of the preliminary design: rows each way, and how many columns are at corners, edges and inside. */
export function columnGrid(i: Inputs) {
  const footprintM2 = i.units * i.unitArea * SQFT;
  const lengthM = Math.sqrt(footprintM2 * GRID.aspect);
  const widthM = footprintM2 / lengthM;
  const columnsX = Math.max(2, Math.ceil(lengthM / GRID.span) + 1);
  const columnsY = Math.max(2, Math.ceil(widthM / GRID.span) + 1);
  return {
    footprintM2, lengthM, widthM, columnsX, columnsY, columns: columnsX * columnsY,
    corners: 4, edges: 2 * (columnsX - 2) + 2 * (columnsY - 2), inner: (columnsX - 2) * (columnsY - 2),
  };
}

/**
 * Piles under each column when a column carries its share of the floor around it (corner 1 part, edge 2, inner 4)
 * and every column has at least 2. `r` is the piles needed for one part.
 */
export const pilesPerColumn = (r: number) => {
  const n = (share: number) => Math.max(GRID.minPiles, Math.ceil(r * share - 1e-9));
  return { corner: n(1), edge: n(2), inner: n(4) };
};

/**
 * Shares the estimate's piles between the columns the way the preliminary design does. With the design's own pile
 * count, this gives exactly the design's caps. Null when the columns are not the design's grid, or there are fewer
 * than 2 piles a column: then the piles are shared evenly.
 */
export function pileGroups(i: Inputs): CapGroup[] | null {
  const g = columnGrid(i);
  const total = i.pileCount as number;
  if (g.columns !== i.columnCount || total < GRID.minPiles * g.columns) return null;
  const sum = (c: ReturnType<typeof pilesPerColumn>) => g.corners * c.corner + g.edges * c.edge + g.inner * c.inner;
  let best = pilesPerColumn(0);
  const steps = [...new Set(Array.from({ length: total }, (_, m) => [m + 1, (m + 1) / 2, (m + 1) / 4]).flat())].sort((a, b) => a - b);
  for (const r of steps) {
    const c = pilesPerColumn(r);
    if (sum(c) > total) break;
    best = c;
  }
  // Piles left over go to the inner columns first, then the edges, then the corners.
  let left = total - sum(best);
  const groups: CapGroup[] = [];
  for (const [kind, caps, piles] of [['inner', g.inner, best.inner], ['edge', g.edges, best.edge], ['corner', g.corners, best.corner]] as const) {
    const more = Math.min(left, caps);
    left -= more;
    if (more > 0) groups.push({ kind, piles: piles + 1, caps: more });
    if (caps - more > 0) groups.push({ kind, piles, caps: caps - more });
  }
  return left > 0 ? null : groups;
}
export interface CapLine extends CapGroup { a: number; b: number; h: number; m3: number; bars: BarLine[]; steelKg: number }
export interface CapDetail { groups: CapLine[]; m3: number; steelKg: number; leanM3: number; caps: number }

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
  return {
    groups: lines,
    caps: lines.reduce((s, g) => s + g.caps, 0),
    m3: lines.reduce((s, g) => s + g.caps * g.m3, 0),
    steelKg: lines.reduce((s, g) => s + g.caps * g.steelKg, 0),
    leanM3: lines.reduce((s, g) => s + g.caps * (g.a + 2 * c.lean) * (g.b + 2 * c.lean) * c.lean, 0),
  };
}

export interface ColumnDetail {
  width: number; depth: number; height: number; floors: number; count: number;
  bars: BarLine[];
  ties: { mm: number; closeAt: number; closeLength: number; at: number; perFloor: number };
  /** Steel in one column for one floor, and in every column on every floor with the starter bars. */
  kgPerFloor: number; steelKg: number;
}

/** The bars of one column, the same size on every floor (on the safe side: upper floors are often smaller). */
export function columnDetail(i: Inputs, capDepth: number | null): ColumnDetail | null {
  const b = i.columnWidth as number; const d = i.columnDepth as number; const h = i.columnHeight as number;
  if (!(b > 0) || !(d > 0) || !(h > 0) || !(i.columnCount > 0)) return null;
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
  const kgPerFloor = bars.reduce((s, x) => s + x.kg, 0);
  const starter = capDepth ? line('starter', mm, n, capDepth - DETAIL.cap.cover + (12 * mm) / 1000) : null;
  if (starter) bars.push(starter);
  const floors = i.floors as number; const count = i.columnCount as number;
  return {
    width: b, depth: d, height: h, floors, count, bars,
    ties: { mm: c.tie, closeAt: c.endAt, closeLength: close, at, perFloor },
    kgPerFloor, steelKg: count * (kgPerFloor * floors + (starter?.kg ?? 0)),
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
  const caps = capDetail(i);
  const scale = caps && caps.m3 > 0 ? (i.capConcrete as number) / caps.m3 : 0;
  const column = columnDetail(i, caps ? Math.max(...caps.groups.map((g) => g.h)) : null);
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
  const rates = r.cost.rates;
  const mix = (m3: number) => ({ m3, cement: m3 * i.cementPerM3 * w, sand: m3 * i.sandPerM3 * w, stone: m3 * i.stonePerM3 * w });
  const mixCost = (m: ReturnType<typeof mix>) => m.cement * rates.cement + m.sand * rates.sand + m.stone * rates.stone;
  const pileConcrete = mix(q.pileMix);
  const pileSteel = q.pileSteel * w;
  const pileMaterials = mixCost(pileConcrete) + pileSteel * rates.steel;
  const pileLabour = r.cost.piles - pileMaterials - r.cost.pilingWork;
  const byBar = new Map<number, number>();
  for (const b of f.pile?.bars ?? []) byBar.set(b.mm, (byBar.get(b.mm) ?? 0) + b.kg * (f.pile?.count ?? 0) * w);
  const capM3 = i.capConcrete as number;
  const capConcrete = mix(capM3 + f.capLeanM3);
  const capSteel = (f.caps ? f.capSteelKg : capM3 * i.steelPerM3) * w;
  const capMaterials = mixCost(capConcrete) + capSteel * rates.steel;
  const capLabour = capMaterials * ((i.labourConcrete ?? i.labourPct) / 100);
  const piles = r.cost.piles;
  const caps = capMaterials + capLabour;
  return {
    pile: { concrete: pileConcrete, steel: pileSteel, byBar: [...byBar].sort((a, b) => b[0] - a[0]), materials: pileMaterials,
      labour: Math.max(0, pileLabour), work: r.cost.pilingWork, rateMissing: r.cost.pileRateMissing, total: piles },
    cap: { concrete: capConcrete, lean: f.capLeanM3, steel: capSteel, materials: capMaterials, labour: capLabour, total: caps },
    total: piles + caps,
  };
}
