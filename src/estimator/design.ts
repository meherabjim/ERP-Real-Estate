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
import { capSize, columnGrid, pilesPerColumn } from './piling';
import { floorLoad, ownWeight, type Capacity } from './strict';

export const DESIGN = { extra: 0.1, fc: 25, fy: 420, steel: 0.015, factor: 1.4 };

export interface Design {
  footprintM2: number; lengthM: number; widthM: number;
  columnsX: number; columnsY: number; columns: number;
  /** Total load on the piles, kN. */
  load: number;
  /** Load on the most loaded (inner) column, kN. */
  columnLoad: number;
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
  return { footprintM2, lengthM, widthM, columnsX, columnsY, columns, load, columnLoad, columnSide, columnSteelKgPerM, piles };
}

/**
 * What one bored pile carries when there is no soil report yet, kN: 6 kPa of safe skin friction over the pile's side.
 * The two Dhaka reports we have allow 6.0 to 11 kPa for 16 to 24 inch piles 40 to 80 ft long, after the strict safety
 * factor, so this is their lowest [VERIFY with the soil report]. An estimate without a report is then not cheaper
 * than one with a report. (It was 10 kPa until 2026-12-08, which made estimates without a report too cheap.)
 */
export function assumedPileKn(i: Inputs): number {
  return Math.round(6 * Math.PI * i.pileDia * i.pileLength);
}

/** The values the estimate works out itself, the way an engineer sizes the building first. */
export const AUTO_KEYS = ['columnCount', 'columnWidth', 'columnDepth', 'pileCount', 'capConcrete'] as const;

/**
 * The columns, piles and pile caps for these inputs: worked out again whenever the floors, flats or sizes change, so
 * 1 floor and 10 floors each get their own foundation. Two passes, because the columns and caps add a little weight.
 */
export function autoFoundation(i: Inputs, perPileKn: number): Inputs {
  let patch: Inputs = {};
  for (let pass = 0; pass < 2; pass += 1) {
    const next = { ...i, ...patch };
    const d = preliminaryDesign(next, calculateEstimate(next), perPileKn, i.pileDia);
    patch = {
      columnCount: d.columns, columnWidth: Math.min(1, d.columnSide), columnDepth: Math.min(1, d.columnSide),
      pileCount: d.piles!.total, capConcrete: Math.ceil(d.piles!.capConcrete * 10) / 10,
    };
  }
  return patch;
}

/** One pile size, with the soil report's capacity for it. */
export interface PileChoice { pileDia: number; pileLength: number; capacity: Capacity | null | undefined }

/**
 * The foundation taken from the soil report: for every bored pile size the report covers, the preliminary design gives
 * the piles under each column, the pile caps and the column size, and the one with the lowest total cost is chosen.
 * It runs twice, because the columns and caps change the building's weight a little. Null if the report covers no size.
 */
export function planFromReport(i: Inputs, choices: PileChoice[]): { patch: Inputs; total: number; perPileKn: number } | null {
  let best: { patch: Inputs; total: number; perPileKn: number } | null = null;
  for (const c of choices) {
    const perPileKn = c.capacity?.complete ? c.capacity.strict_kn ?? 0 : 0;
    if (perPileKn <= 0) continue;
    const size = { pileType: 'bored', pileShape: 'round', pileDia: c.pileDia, pileLength: c.pileLength };
    let next: Inputs = { ...i, ...size };
    let patch: Inputs = size;
    for (let pass = 0; pass < 2; pass += 1) {
      const d = preliminaryDesign(next, calculateEstimate(next), perPileKn, c.pileDia);
      patch = {
        ...size, columnCount: d.columns, columnWidth: Math.min(1, d.columnSide), columnDepth: Math.min(1, d.columnSide),
        pileCount: d.piles!.total, capConcrete: Math.ceil(d.piles!.capConcrete * 10) / 10,
      };
      next = { ...i, ...patch };
    }
    const total = calculateEstimate(next).cost.total;
    if (!best || total < best.total) best = { patch, total, perPileKn };
  }
  return best;
}

/**
 * The bored pile sizes tried, with or without a soil report: 16 to 24 inch, 40 to 80 ft long [VERIFY with the engineer].
 * A one-floor building then gets short, thin piles, and a tall one longer piles, instead of one fixed size for all.
 * A size the soil report does not cover is left out by the capacity check.
 */
export const PILE_CHOICES = [0.406, 0.457, 0.508, 0.61].flatMap((pileDia) => [12.2, 15.2, 18.3, 19.8, 21.3, 24.4].map((pileLength) => ({ pileDia, pileLength })));

/** Before a soil report: the lowest-cost pile size when each pile carries only the low assumed load above. */
export function assumedPlan(i: Inputs) {
  return planFromReport(i, PILE_CHOICES.map((s) => ({
    ...s, capacity: { complete: true, boreholes: 0, missing: [], strict_kn: assumedPileKn({ ...i, ...s }) },
  })));
}
