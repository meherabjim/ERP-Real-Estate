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
import { capSize, columnGrid, FOOTING, footingDetail, pilesPerColumn } from './piling';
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
  piles: null | { perColumn: { corner: number; edge: number; inner: number }; total: number; capConcrete: number };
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
    const perColumn = pilesPerColumn(onePart / perPileKn);
    const total = corners * perColumn.corner + edges * perColumn.edge + inner * perColumn.inner;
    const cap = (n: number) => { const c = capSize(n, pileDia); return c.a * c.b * c.h; };
    const capConcrete = corners * cap(perColumn.corner) + edges * cap(perColumn.edge) + inner * cap(perColumn.inner);
    piles = { perColumn, total, capConcrete };
  }
  return { footprintM2, lengthM, widthM, columnsX, columnsY, columns, load, columnLoad, onePart, columnSide, columnSteelKgPerM, piles };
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
export function planFromReport(i: Inputs, choices: PileChoice[]): { patch: Inputs; total: number; perPileKn: number } | null {
  let best: { patch: Inputs; total: number; perPileKn: number } | null = null;
  let bestBig: { patch: Inputs; total: number; perPileKn: number } | null = null;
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
        pileCount: d.piles!.total, capConcrete: Math.ceil(d.piles!.capConcrete * 10) / 10,
      };
      most = Math.max(d.piles!.perColumn.corner, d.piles!.perColumn.edge, d.piles!.perColumn.inner);
      next = { ...i, ...patch };
    }
    const total = calculateEstimate(next).cost.total;
    // Very large caps (more than MAX_PER_CAP piles) are used only when no size gives smaller ones.
    if (most > MAX_PER_CAP) { if (!bestBig || total < bestBig.total) bestBig = { patch, total, perPileKn }; }
    else if (!best || total < best.total) best = { patch, total, perPileKn };
  }
  return best ?? bestBig;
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
