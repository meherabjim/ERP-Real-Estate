/**
 * Bars in the frame above the pile caps: beams, grade beams, slabs, stairs and the lift walls, the way an engineer
 * details them for a budget. Piles, pile caps and columns are in piling.ts. It is for the budget and for checking the
 * engineer's drawings only. The engineer's signed drawings decide the real bars.
 *
 * Rules [VERIFY with the engineer]. ACI 318 and BNBC 2020 Part 6 practice for an intermediate moment frame:
 * - Beam: main bars 16 mm (20 mm from 500 mm deep). Bottom bars at least 0.8% of b × d, at least 2. Two top bars run
 *   the whole length, and extra top bars over each support reach a third of the span each side, so that the top over
 *   the supports is at least 0.6%. 40 mm cover. Rings (stirrups) 10 mm with 16 mm bars and up, 8 mm below, with two
 *   legs. Near each column, over twice the beam depth: d/4, 8 main bar widths, 24 ring widths or 300 mm, whichever is
 *   least. In the middle: d/2 or 300 mm, whichever is less. Spacing is rounded down to 10 mm, and never under 75 mm.
 * - Grade beam: at least 250 × 450 mm, the same rules, with the same bars top and bottom.
 * - Slab: 10 mm bars. Bottom at 150 mm across the short span and 50 mm more along the long span, extra top bars over
 *   the beams covering half the slab each way, never less than 0.18% of the slab each way, never more than 3 times the
 *   thickness or 450 mm apart. 10% for laps and bends.
 * - Ground-floor slab on the ground: one mesh of 10 mm at 200 mm both ways.
 * - Stairs: a 150 mm waist, 12 mm main bars at 150 mm and 10 mm at 200 mm across, about 80 kg a cubic metre.
 * - Lift walls: 200 mm thick, 12 mm bars at 200 mm both ways on both faces, about 100 kg a cubic metre.
 */
import type { Inputs } from './calc';
import { barKg, columnGrid, type BarLine } from './piling';

export const FRAME = {
  stock: 12, lap: 50,
  beam: { cover: 0.04, bottom: 0.008, top: 0.006, topBars: 2, hinge: 2, maxAt: 0.3 },
  gradeBeam: { width: 0.25, depth: 0.45 },
  slab: { mm: 10, at: 0.15, longMore: 0.05, topShare: 0.5, min: 0.0018, laps: 0.1 },
  groundSlab: { mm: 10, at: 0.2, thickness: 0.125 },
  stair: { width: 1.2, waist: 0.15, riser: 0.15, tread: 0.25, steelPerM3: 80, mainMm: 12, mainAt: 0.15, crossMm: 10, crossAt: 0.2 },
  lift: { wall: 0.2, inside: [2.1, 2.4] as const, door: 1.1, pit: 1.5, steelPerM3: 100, mm: 12, at: 0.2 },
};

const area = (mm: number) => (Math.PI * mm * mm) / 4;
const down10 = (m: number) => Math.max(0.075, Math.floor(m / 0.01 + 1e-9) * 0.01);
/** Laps every 12 m bar, as a share of the length. */
const lapShare = (mm: number) => 1 + (FRAME.lap * mm) / 1000 / FRAME.stock;
const bar = (role: string, mm: number, count: number, length: number, at?: number): BarLine =>
  ({ role, mm, count, length, kg: count * length * barKg(mm), ...(at ? { at } : {}) });

/** The average distance between columns, centre to centre, in metres. */
export function spanOf(i: Inputs): number {
  const g = columnGrid(i);
  const x = g.lengthM / Math.max(1, g.columnsX - 1);
  const y = g.widthM / Math.max(1, g.columnsY - 1);
  return (x + y) / 2;
}

export interface BeamDetail {
  width: number; depth: number; length: number; span: number; clear: number; cover: number;
  main: number; bottom: number; top: number; topExtra: number;
  rings: { mm: number; closeAt: number; closeLength: number; at: number; perSpan: number };
  bars: BarLine[]; steelKg: number; kgPerM: number;
}

/** The bars of `length` metres of beam, `width` × `depth` metres. `same` puts the bottom bars on top too (grade beams). */
export function beamDetail(i: Inputs, width: number, depth: number, length: number, same = false): BeamDetail | null {
  if (!(width > 0) || !(depth > 0) || !(length > 0)) return null;
  const b = FRAME.beam;
  const main: number = i.beamBarMm ?? (depth >= 0.5 ? 20 : 16);
  const ring: number = i.beamStirrupMm ?? (main >= 16 ? 10 : 8);
  const d = depth - b.cover - ring / 1000 - main / 2000;
  const bottom = Math.max(2, Math.ceil((b.bottom * width * d * 1e6) / area(main) - 1e-9));
  const topAll = Math.max(b.topBars, Math.ceil((b.top * width * d * 1e6) / area(main) - 1e-9));
  const top = same ? bottom : b.topBars;
  const topExtra = same ? 0 : Math.max(0, topAll - b.topBars);
  const span = spanOf(i);
  const clear = Math.max(0.5, span - (i.columnWidth ?? 0.3));
  const closeAt: number = i.beamStirrupCloseAt ? i.beamStirrupCloseAt / 1000
    : down10(Math.min(d / 4, (8 * main) / 1000, (24 * ring) / 1000, b.maxAt));
  const at: number = i.beamStirrupAt ? i.beamStirrupAt / 1000 : down10(Math.min(d / 2, b.maxAt));
  const zone = Math.min(b.hinge * depth, clear / 2);
  const perSpan = 2 * Math.ceil(zone / closeAt - 1e-9) + Math.max(0, Math.ceil((clear - 2 * zone) / at - 1e-9)) + 1;
  const spans = length / span;
  const ringLength = 2 * (width - 2 * b.cover) + 2 * (depth - 2 * b.cover) + 0.25; // with two 135° hooks
  const bars = [
    bar('bottom', main, bottom, length * lapShare(main)),
    bar('top', main, top, length * lapShare(main)),
    ...(topExtra > 0 ? [bar('topExtra', main, topExtra, (length * 2) / 3)] : []),
    bar('rings', ring, Math.ceil(perSpan * spans - 1e-9), ringLength, at), // a whole number of spans stays whole
  ];
  const steelKg = bars.reduce((s, x) => s + x.kg, 0);
  return {
    width, depth, length, span, clear, cover: b.cover, main, bottom, top, topExtra,
    rings: { mm: ring, closeAt, closeLength: zone, at, perSpan }, bars, steelKg, kgPerM: steelKg / length,
  };
}

export interface SlabDetail { mm: number; at: number; longAt: number; topAt: number; kgPerM2: number; steelKg: number; areaM2: number }

/** The bars of `areaM2` of suspended slab `thickness` metres thick. */
export function slabDetail(i: Inputs, areaM2: number, thickness: number): SlabDetail | null {
  if (!(areaM2 > 0) || !(thickness > 0)) return null;
  const s = FRAME.slab;
  const mm: number = i.slabBarMm ?? s.mm;
  const most = Math.min(3 * thickness, 0.45);
  const least = area(mm) / (s.min * thickness * 1e6); // spacing that just gives 0.18%
  const at = Math.min(i.slabBarAt ? i.slabBarAt / 1000 : s.at, most, least);
  const longAt = Math.min(at + s.longMore, most, least);
  const topAt = longAt;
  const perM2 = (1 / at + 1 / longAt + (2 * s.topShare) / topAt) * barKg(mm) * (1 + s.laps);
  return { mm, at, longAt, topAt, kgPerM2: perM2, steelKg: perM2 * areaM2, areaM2 };
}

/** One mesh both ways in a slab on the ground. */
export function groundSlabSteel(areaM2: number) {
  const g = FRAME.groundSlab;
  const kgPerM2 = (2 / g.at) * barKg(g.mm) * (1 + FRAME.slab.laps);
  return { mm: g.mm, at: g.at, kgPerM2, steelKg: kgPerM2 * areaM2 };
}

/** Concrete in one stair from one floor to the next: two flights, the steps and two landings. */
export function stairM3(floorHeight: number) {
  const s = FRAME.stair;
  const risers = Math.max(2, Math.round(floorHeight / s.riser));
  const perFlight = Math.ceil(risers / 2);
  const going = (perFlight - 1) * s.tread;
  const rise = floorHeight / 2;
  const flight = Math.sqrt(going * going + rise * rise);
  const waist = 2 * flight * s.width * s.waist;
  const steps = risers * 0.5 * (floorHeight / risers) * s.tread * s.width;
  const landings = 2 * (2 * s.width + 0.1) * s.width * s.waist;
  return waist + steps + landings;
}

/** The inside of a stair shaft (a high-rise building's core): the two flights side by side with a 100 mm gap, across;
 * their going with a landing at each end, along. */
export function stairShaft(floorHeight: number) {
  const s = FRAME.stair;
  const risers = Math.max(2, Math.round(floorHeight / s.riser));
  const going = (Math.ceil(risers / 2) - 1) * s.tread;
  return { across: 2 * s.width + 0.1, along: going + 2 * s.width };
}

/**
 * The concrete core of one floor (2026-12-20, one shared core): the lifts side by side in one bank, so the wall between
 * two lifts is counted once; in a high-rise building (`stairs` > 0) a stair shaft against each end of the bank, so
 * their common wall is counted once too (at most two stairs touch the bank; a stair without lifts stands alone). Wall
 * lengths are on the wall's centre line, less one door opening a lift and a stair. `wall` is the thickness: 200 mm, or
 * the core's in a high-rise building (highRise.ts). The lift pit under the lowest floor is shared out over `floors`.
 * Returns the concrete, m³, and the wall length, m, which takes the place of that much brick wall.
 */
export function coreM3(floorHeight: number, floors: number, wall: number, lifts: number, stairs: number) {
  const l = FRAME.lift;
  const side = l.inside[1] + wall;
  const liftLength = lifts > 0 ? lifts * 2 * (l.inside[0] + wall + side) - (lifts - 1) * side - lifts * l.door : 0;
  const shaft = stairShaft(floorHeight);
  const stairLength = stairs * (2 * (shaft.across + wall + shaft.along + wall) - l.door);
  const shared = lifts > 0 ? Math.min(stairs, 2) * side : 0;
  const length = liftLength + stairLength - shared;
  const pit = floors > 0 ? (liftLength * wall * l.pit) / floors : 0;
  return { m3: length * wall * floorHeight + pit, length };
}
