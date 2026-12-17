/**
 * The assumed soil for piles without a soil report (section 16 of the estimate plan, the owner's choice of 2026-12-15).
 * Instead of one friction value down the whole pile, the pile is worked out on the SPT readings of the two sample soil
 * reports in the app (two sites in Dhaka, kept apart: one report is never mixed into the other), by the same method the
 * database uses for a report without its own capacity table (app.spt_capacity_kn, Meyerhof 1976, bored piles):
 *   skin friction:  sand 1.0 × N kPa, clay and silt 0.5 × cu with cu = 6 × N kPa, each at most 100, N at most 50
 *   end bearing:    sand 13.3 × N × L/D kPa (at most 133 × N), clay and silt 9 × cu
 *   allowable load: (skin + end bearing − pile weight) / 3, concrete at 24 kN/m³
 * Each report gives its weakest borehole, as with a report; the lower of the two reports is used. The assumed friction
 * (pileFriction, 6 kPa safe) is only a floor for the soft top layers: no layer's friction is taken below 3 × that
 * before the safety factor of 3 [VERIFY with the engineer]. A pile longer than the readings (30 m) gets no value.
 */

/** The SPT readings of every borehole of the two sample reports: depth (m), soil, N (corrected where the report has it). */
export const SAMPLE_PROFILES: { name: string; holes: { code: string; spt: [number, 'sand' | 'clay' | 'silt', number][] }[] }[] = [
  {
    name: 'A',
    holes: [
      { code: 'BH-1', spt: [[1.524, 'clay', 5], [3.048, 'clay', 10], [4.572, 'clay', 13], [6.096, 'clay', 9], [7.62, 'sand', 11], [9.144, 'sand', 26], [10.668, 'sand', 17], [12.192, 'sand', 30], [13.716, 'sand', 35], [15.24, 'sand', 38], [16.764, 'sand', 38], [18.288, 'sand', 38], [19.812, 'sand', 38], [21.336, 'sand', 38], [22.86, 'sand', 38], [24.384, 'sand', 38], [25.908, 'sand', 38], [27.432, 'sand', 38], [28.956, 'sand', 38], [30.48, 'sand', 38]] },
      { code: 'BH-2', spt: [[1.524, 'clay', 4], [3.048, 'clay', 10], [4.572, 'clay', 10], [6.096, 'clay', 10], [7.62, 'clay', 12], [9.144, 'sand', 20], [10.668, 'sand', 19], [12.192, 'sand', 23], [13.716, 'sand', 28], [15.24, 'sand', 38], [16.764, 'sand', 38], [18.288, 'sand', 38], [19.812, 'sand', 38], [21.336, 'sand', 38], [22.86, 'sand', 38], [24.384, 'sand', 38], [25.908, 'sand', 38], [27.432, 'sand', 38], [28.956, 'sand', 38]] },
      { code: 'BH-3', spt: [[1.524, 'clay', 5], [3.048, 'clay', 7], [4.572, 'clay', 10], [6.096, 'clay', 11], [7.62, 'sand', 13], [9.144, 'sand', 23], [10.668, 'sand', 23], [12.192, 'sand', 33], [13.716, 'sand', 38], [15.24, 'sand', 38], [16.764, 'sand', 38], [18.288, 'sand', 38], [19.812, 'sand', 38], [21.336, 'sand', 38], [22.86, 'sand', 38], [24.384, 'sand', 38], [25.908, 'sand', 38], [27.432, 'sand', 38], [28.956, 'sand', 38], [30.48, 'sand', 38]] },
      { code: 'BH-4', spt: [[1.524, 'clay', 5], [3.048, 'clay', 5], [4.572, 'clay', 10], [6.096, 'clay', 10], [7.62, 'sand', 11], [9.144, 'sand', 23], [10.668, 'sand', 26], [12.192, 'sand', 38], [13.716, 'sand', 38], [15.24, 'sand', 38], [16.764, 'sand', 38], [18.288, 'sand', 38], [19.812, 'sand', 38], [21.336, 'sand', 38], [22.86, 'sand', 38], [24.384, 'sand', 38], [25.908, 'sand', 38], [27.432, 'sand', 38], [28.956, 'sand', 38], [30.48, 'sand', 38]] },
      { code: 'BH-5', spt: [[1.524, 'clay', 7], [3.048, 'clay', 8], [4.572, 'clay', 10], [6.096, 'clay', 10], [7.62, 'sand', 14], [9.144, 'sand', 18], [10.668, 'sand', 26], [12.192, 'sand', 29], [13.716, 'sand', 38], [15.24, 'sand', 38], [16.764, 'sand', 38], [18.288, 'sand', 38], [19.812, 'sand', 38], [21.336, 'sand', 38], [22.86, 'sand', 38], [24.384, 'sand', 38], [25.908, 'sand', 38], [27.432, 'sand', 38], [28.956, 'sand', 38], [30.48, 'sand', 38]] },
      { code: 'BH-6', spt: [[1.524, 'clay', 4], [3.048, 'clay', 9], [4.572, 'clay', 8], [6.096, 'clay', 10], [7.62, 'sand', 13], [9.144, 'sand', 17], [10.668, 'sand', 21], [12.192, 'sand', 25], [13.716, 'sand', 33], [15.24, 'sand', 38], [16.764, 'sand', 38], [18.288, 'sand', 38], [19.812, 'sand', 38], [21.336, 'sand', 38], [22.86, 'sand', 38], [24.384, 'sand', 38], [25.908, 'sand', 38], [27.432, 'sand', 38], [28.956, 'sand', 38], [30.48, 'sand', 38]] },
    ],
  },
  {
    name: 'B',
    holes: [
      { code: 'BH-1', spt: [[1.524, 'clay', 1], [3.048, 'clay', 6], [4.572, 'clay', 11], [6.096, 'clay', 12], [7.62, 'sand', 10], [9.144, 'sand', 13], [10.668, 'sand', 17], [12.192, 'sand', 22], [13.716, 'sand', 26], [15.24, 'sand', 27], [16.764, 'sand', 38], [18.288, 'sand', 38], [19.812, 'sand', 38], [21.336, 'sand', 38], [22.86, 'sand', 38], [24.384, 'sand', 38], [25.908, 'sand', 38], [27.432, 'sand', 38], [28.956, 'sand', 38], [30.48, 'sand', 38]] },
      { code: 'BH-2', spt: [[1.524, 'clay', 5], [3.048, 'clay', 7], [4.572, 'clay', 8], [6.096, 'clay', 11], [7.62, 'sand', 12], [9.144, 'sand', 14], [10.668, 'sand', 21], [12.192, 'sand', 23], [13.716, 'sand', 25], [15.24, 'sand', 33], [16.764, 'sand', 38], [18.288, 'sand', 38], [19.812, 'sand', 38], [21.336, 'sand', 38], [22.86, 'sand', 38], [24.384, 'sand', 38], [25.908, 'sand', 38], [27.432, 'sand', 38], [28.956, 'sand', 38], [30.48, 'sand', 50]] },
      { code: 'BH-3', spt: [[1.524, 'clay', 3], [3.048, 'clay', 6], [4.572, 'clay', 10], [6.096, 'clay', 12], [7.62, 'sand', 14], [9.144, 'sand', 14], [10.668, 'sand', 19], [12.192, 'sand', 19], [13.716, 'sand', 23], [15.24, 'sand', 23], [16.764, 'sand', 26], [18.288, 'sand', 31], [19.812, 'sand', 34], [21.336, 'sand', 36], [22.86, 'sand', 38], [24.384, 'sand', 38], [25.908, 'sand', 38], [27.432, 'sand', 38]] },
      { code: 'BH-4', spt: [[1.524, 'clay', 2], [3.048, 'clay', 3], [4.572, 'clay', 7], [6.096, 'clay', 9], [7.62, 'sand', 13], [9.144, 'sand', 14], [10.668, 'sand', 19], [12.192, 'sand', 21], [13.716, 'sand', 26], [15.24, 'sand', 31], [16.764, 'sand', 35], [18.288, 'sand', 38], [19.812, 'sand', 38], [21.336, 'sand', 38], [22.86, 'sand', 38], [24.384, 'sand', 38], [25.908, 'sand', 38], [27.432, 'sand', 38]] },
      { code: 'BH-5', spt: [[1.524, 'clay', 3], [3.048, 'clay', 7], [4.572, 'clay', 8], [6.096, 'clay', 9], [7.62, 'clay', 10], [9.144, 'sand', 13], [10.668, 'sand', 19], [12.192, 'sand', 23], [13.716, 'sand', 26], [15.24, 'sand', 34], [16.764, 'sand', 38], [18.288, 'sand', 38], [19.812, 'sand', 38], [21.336, 'sand', 38], [22.86, 'sand', 38], [24.384, 'sand', 38], [25.908, 'sand', 38], [27.432, 'sand', 38]] },
    ],
  },
];

/** The safety factor of the SPT method, the same as the database's. */
const FS = 3;

/**
 * One borehole's allowable load on a bored pile, kN, from its SPT readings, as app.spt_capacity_kn works it out. Null
 * when the readings do not reach the pile tip. `floorKpa` is the lowest friction any layer is taken at, before the
 * safety factor (0 for none).
 */
export function sptCapacityKn(spt: [number, string, number][], dia: number, length: number, floorKpa = 0): number | null {
  const p = sptParts(spt, dia, length, floorKpa);
  return p && Math.max(0, (p.clay + p.sand + p.base - p.weight) / FS);
}

/**
 * The parts of one pile's ultimate load, kN, before the safety factor: skin friction in clay and silt layers, skin
 * friction in sand layers, end bearing, and the pile's own weight. Null when the readings do not reach the tip.
 */
export function sptParts(spt: [number, string, number][], dia: number, length: number, floorKpa = 0) {
  if (!(dia > 0) || !(length > 0) || !spt.length) return null;
  const rows = [...spt].sort((a, b) => a[0] - b[0]);
  if (rows[rows.length - 1][0] < length - 0.05) return null;
  let prev = 0;
  let clay = 0;
  let sand = 0;
  for (const [depth, soil, raw] of rows) {
    if (prev >= length) break;
    const dz = Math.min(length, depth) - prev;
    prev = depth;
    if (dz <= 0) continue;
    const n = Math.min(raw, 50);
    const f = soil === 'sand' ? Math.min(n, 100) : Math.min(0.5 * 6 * n, 100);
    const kn = Math.max(f, floorKpa) * Math.PI * dia * dz;
    if (soil === 'sand') sand += kn; else clay += kn;
  }
  const tip = [...rows].sort((a, b) => Math.abs(a[0] - length) - Math.abs(b[0] - length) || a[0] - b[0])[0];
  const n = Math.min(tip[2], 50);
  const area = (Math.PI * dia * dia) / 4;
  const base = (tip[1] === 'sand' ? Math.min((13.3 * n * length) / dia, 133 * n) : 9 * 6 * n) * area;
  return { clay, sand, base, weight: 24 * area * length };
}

/**
 * The share of one pile's load that comes from skin friction in clay and silt layers (0 to 1), the part the group
 * efficiency acts on (piling.ts groupEfficiency): sand friction and end bearing keep their full value. Each layer's
 * friction counts by its own soil, so a pile through clay into sand has only its clay part reduced.
 * [VERIFY with the engineer.] Null when the readings do not reach the tip.
 */
export function claySharePart(spt: [number, string, number][], dia: number, length: number, floorKpa = 0): number | null {
  const p = sptParts(spt, dia, length, floorKpa);
  if (!p) return null;
  const total = p.clay + p.sand + p.base - p.weight;
  return total > 0 ? Math.min(1, p.clay / total) : 1;
}

/**
 * The clay share of the weakest borehole (the one with the lowest load) among `holes`, for a pile size: the borehole
 * that sets the pile's value also sets how much of it the group efficiency reduces. Null when none reaches the tip.
 */
export function clayShareOfHoles(holes: [number, string, number][][], dia: number, length: number, floorKpa = 0): number | null {
  let low: { kn: number; share: number } | null = null;
  for (const spt of holes) {
    const kn = sptCapacityKn(spt, dia, length, floorKpa);
    const share = claySharePart(spt, dia, length, floorKpa);
    if (kn === null || share === null) continue;
    if (!low || kn < low.kn) low = { kn, share };
  }
  return low?.share ?? null;
}

/**
 * The assumed allowable load of one bored pile, kN: each sample report's weakest borehole, then the lower report.
 * `frictionKpa` is the assumed safe friction (pileFriction), used as a floor for the soft layers. Null when a report's
 * readings do not reach the pile tip.
 */
export function assumedCapacityKn(dia: number, length: number, frictionKpa: number): { kn: number; report: string; borehole: string; clayShare: number } | null {
  let low: { kn: number; report: string; borehole: string; clayShare: number } | null = null;
  for (const r of SAMPLE_PROFILES) {
    for (const h of r.holes) {
      const floor = Math.max(0, frictionKpa) * FS;
      const kn = sptCapacityKn(h.spt, dia, length, floor);
      if (kn === null) return null;
      if (!low || kn < low.kn) low = { kn, report: r.name, borehole: h.code, clayShare: claySharePart(h.spt, dia, length, floor) ?? 1 };
    }
  }
  return low && { ...low, kn: Math.trunc(low.kn * 10) / 10 };
}
