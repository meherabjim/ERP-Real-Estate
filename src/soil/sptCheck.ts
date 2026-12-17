/**
 * A second opinion on the report's pile capacities: the same pile worked out again from the SPT values of the
 * borehole log by a common textbook method, so a value that is far too high stands out. It does not replace the
 * engineer's calculation; the methods differ, so only a large gap is reported. [VERIFY with a geotechnical engineer]
 *
 * Bored piles, ultimate values in kN, SPT N (the corrected N60 when given, else the field value, at most 50):
 * - sand and silt: side friction N kPa (at most 100 kPa), and end bearing 13 N (L/D) kPa, at most 130 N kPa, with the
 *   length in the bearing layer (Meyerhof 1976, a third of the value for driven piles);
 * - clay: undrained strength cu = 6 N kPa (Stroud 1974), side friction 0.55 cu (O'Neill and Reese 1999), end bearing
 *   9 cu.
 * Each SPT value stands for the soil half way to the next one. The pile's own weight is not taken off.
 *
 * Next to it, the BNBC 2020 value (Part 6, Chapter 3, pile foundations) [VERIFY with the engineer]: clay and silt skin
 * friction 1.67 N kPa, at most 70; end bearing clay 45 N kPa, silt 40 N kPa at most 300; sand as above. [DECIDE]
 * (2026-12-18) The flag on a report value that is too high stays on the textbook value above: BNBC's lower clay values
 * would flag most reports, and the design already takes the lower of the two (assumedSoil.ts, app.spt_capacity_kn).
 */
import { KN, type Borehole, type PileRow, type Spt } from './model';

export const SPT_CHECK = { sandSkin: 1, sandSkinMax: 100, sandBase: 13, sandBaseMax: 130, cuPerN: 6, alpha: 0.55, clayBase: 9, nMax: 50 };
/** BNBC 2020 Part 6, Chapter 3, for clay and silt (kPa per N) [VERIFY with the engineer]. */
export const SPT_BNBC = { skin: 1.67, skinMax: 70, clayBase: 45, siltBase: 40, siltBaseMax: 300 };
/** The report's value is flagged when it is more than this many times the second opinion. */
export const SPT_CHECK_HIGH = 1.5;
/**
 * Only piles at least this long are compared. Short piles end near a change of layer, where the end bearing depends
 * on details the log does not give, and they are not used for a tall building anyway.
 */
export const SPT_CHECK_MIN_DEPTH = 12;

const nOf = (s: Spt) => Math.min(SPT_CHECK.nMax, s.n60 ?? s.n_field);

/** The ultimate capacity of a bored pile from the borehole's SPT values, in kN. Null without SPT values. */
export function sptCapacity(h: Borehole, diameterM: number, depthM: number): number | null {
  return sptUltimate(h, diameterM, depthM, false);
}

/** The same pile's ultimate capacity with BNBC 2020's clay and silt values (SPT_BNBC), in kN. Null without SPT values. */
export function sptCapacityBnbc(h: Borehole, diameterM: number, depthM: number): number | null {
  return sptUltimate(h, diameterM, depthM, true);
}

function sptUltimate(h: Borehole, diameterM: number, depthM: number, bnbc: boolean): number | null {
  const spt = [...h.spt].filter((s) => s.n_field >= 0).sort((a, b) => a.depth_m - b.depth_m);
  if (spt.length < 2 || !(diameterM > 0) || !(depthM > 0)) return null;
  const c = SPT_CHECK;
  const perimeter = Math.PI * diameterM;
  let skin = 0;
  for (let k = 0; k < spt.length; k += 1) {
    const top = k === 0 ? 0 : (spt[k - 1].depth_m + spt[k].depth_m) / 2;
    const bottom = k === spt.length - 1 ? depthM : (spt[k].depth_m + spt[k + 1].depth_m) / 2;
    const length = Math.min(bottom, depthM) - top;
    if (length <= 0) break;
    const n = nOf(spt[k]);
    const fine = bnbc ? spt[k].soil !== 'sand' : spt[k].soil === 'clay';
    const f = !fine ? Math.min(c.sandSkinMax, c.sandSkin * n) : bnbc ? Math.min(SPT_BNBC.skin * n, SPT_BNBC.skinMax) : c.alpha * c.cuPerN * n;
    skin += f * perimeter * length;
  }
  // The end bearing from the value nearest the tip, and how far the pile goes into that layer.
  const tip = spt.reduce((best, s) => (Math.abs(s.depth_m - depthM) < Math.abs(best.depth_m - depthM) ? s : best), spt[0]);
  const n = nOf(tip);
  let layerTop = 0;
  for (const s of spt) if (s.depth_m <= depthM && s.soil !== tip.soil) layerTop = s.depth_m;
  const into = Math.max(diameterM, depthM - layerTop);
  const sandBase = Math.min(c.sandBaseMax * n, c.sandBase * n * (into / diameterM));
  const q = bnbc
    ? (tip.soil === 'clay' ? SPT_BNBC.clayBase * n : tip.soil === 'silt' ? Math.min(SPT_BNBC.siltBase * n, SPT_BNBC.siltBaseMax) : sandBase)
    : (tip.soil === 'clay' ? c.clayBase * c.cuPerN * n : sandBase);
  return skin + q * (Math.PI * diameterM * diameterM) / 4;
}

export interface SptComparison { code: string; diameterM: number; depthM: number; reportKn: number; ownKn: number; ratio: number;
  /** The BNBC 2020 value of the same pile, shown next to it (not used for the flag). */
  bnbcKn: number | null }

/** The report's ultimate value (side and end) against the second opinion, for each bored pile row of each borehole. */
export function sptComparisons(holes: Borehole[], fsUsed: number | null): SptComparison[] {
  const out: SptComparison[] = [];
  for (const h of holes) {
    for (const row of h.capacities as PileRow[]) {
      if (row.pile_type !== 'bored' || row.depth_m < SPT_CHECK_MIN_DEPTH) continue;
      const ultimate = row.skin !== null && row.base !== null ? row.skin + row.base : fsUsed ? row.value * fsUsed + (row.weight ?? 0) : null;
      if (ultimate === null || !(ultimate > 0)) continue;
      const own = sptCapacity(h, row.diameter_m, row.depth_m);
      if (!own || !(own > 0)) continue;
      const reportKn = ultimate * KN[row.unit];
      out.push({ code: h.code, diameterM: row.diameter_m, depthM: row.depth_m, reportKn, ownKn: own, ratio: reportKn / own, bnbcKn: sptCapacityBnbc(h, row.diameter_m, row.depth_m) });
    }
  }
  return out;
}

/** The rows where the report's value is well above the second opinion, the largest gap first. */
export function sptTooHigh(holes: Borehole[], fsUsed: number | null): SptComparison[] {
  return sptComparisons(holes, fsUsed).filter((x) => x.ratio > SPT_CHECK_HIGH).sort((a, b) => b.ratio - a.ratio);
}
