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
import { SQFT_TO_M2, type Inputs, type Result } from './calc';
import { floorLoad, ownWeight } from './strict';

export const DESIGN = { span: 5, aspect: 1.3, extra: 0.1, minPiles: 2, fc: 25, fy: 420, steel: 0.015, factor: 1.4, edge: 0.15 };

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
  const footprintM2 = i.units * i.unitArea * SQFT_TO_M2;
  const lengthM = Math.sqrt(footprintM2 * DESIGN.aspect);
  const widthM = footprintM2 / lengthM;
  const columnsX = Math.max(2, Math.ceil(lengthM / DESIGN.span) + 1);
  const columnsY = Math.max(2, Math.ceil(widthM / DESIGN.span) + 1);
  const columns = columnsX * columnsY;
  const load = Math.max((ownWeight(r) + floorLoad(i, r)) * (1 + DESIGN.extra), i.buildingLoad ?? 0);
  // Parts of the floor: corners 1 each, edges 2, inner columns 4.
  const corners = 4;
  const edges = 2 * (columnsX - 2) + 2 * (columnsY - 2);
  const inner = (columnsX - 2) * (columnsY - 2);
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
    const count = (share: number) => Math.max(DESIGN.minPiles, Math.ceil((onePart * share) / perPileKn));
    const perColumn = { corner: count(1), edge: count(2), inner: count(4) };
    const total = corners * perColumn.corner + edges * perColumn.edge + inner * perColumn.inner;
    const cap = (n: number) => {
      const cols = Math.ceil(Math.sqrt(n)); const rows = Math.ceil(n / cols); const s = 3 * pileDia; const pad = pileDia + 2 * DESIGN.edge;
      return ((cols - 1) * s + pad) * ((rows - 1) * s + pad) * Math.max(0.75, 2 * pileDia);
    };
    const capConcrete = corners * cap(perColumn.corner) + edges * cap(perColumn.edge) + inner * cap(perColumn.inner);
    piles = { perColumn, total, capConcrete };
  }
  return { footprintM2, lengthM, widthM, columnsX, columnsY, columns, load, columnLoad, columnSide, columnSteelKgPerM, piles };
}
