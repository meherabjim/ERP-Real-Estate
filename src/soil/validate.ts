/**
 * The status of each value the reader found (section 15.6 of the estimate plan): `ok` (used), `flagged` (used only
 * after a person accepts it) or `missing`. Each flag names the page it came from. These checks are on top of
 * checkReport (model.ts), which still runs when the report is saved.
 *
 * Checks [VERIFY the limits with the engineer]:
 * - SPT depths go down, without repeats;
 * - field N from 0 to 50 (more is usually a refusal, which the report should say);
 * - the water level is within the borehole's depth;
 * - the layers add up to the borehole's depth, within 0.3 m;
 * - a pile's value rises with its length;
 * - a reading far from the other boreholes at the same depth (3 or more boreholes): more than the larger of 10 and
 *   the others' middle value away from that middle value;
 * - one unit for all pile values.
 */
import type { Pair, SoilDoc } from './model';

export type ValueStatus = 'ok' | 'flagged' | 'missing';
/** One value or table the reader looks for: "spt:BH-1", "water:BH-1", "layers:BH-1", "piles:BH-1", "conclusion", "fs", "units". */
export interface ReadValue { key: string; page: number | null; status: ValueStatus }
export interface ReadFlag { key: string; page: number | null; status: Exclude<ValueStatus, 'ok'>; text: Pair }

export const N_MAX = 50;
export const LAYER_GAP = 0.3;
export const OUTLIER = { minHoles: 3, minGap: 10, sameDepth: 0.3 };

const m = (x: number) => String(Number(x.toFixed(2)));
const median = (xs: number[]) => {
  const a = [...xs].sort((p, q) => p - q);
  const k = Math.floor(a.length / 2);
  return a.length % 2 ? a[k] : (a[k - 1] + a[k]) / 2;
};

/**
 * The flags and the status of every value. `pageOf` gives the page each value was read from (by key); `extra` holds
 * flags the reader raised itself (a row it could not read, a unit the page does not state).
 */
export function validateRead(doc: Pick<SoilDoc, 'boreholes' | 'conclusions' | 'fs_used'>, pageOf: Record<string, number>, extra: ReadFlag[] = []) {
  const flags: ReadFlag[] = [...extra];
  const flag = (key: string, text: Pair, status: ReadFlag['status'] = 'flagged') => flags.push({ key, page: pageOf[key] ?? null, status, text });
  const keys: string[] = [];
  for (const h of doc.boreholes) {
    const spt = `spt:${h.code}`;
    const water = `water:${h.code}`;
    const layers = `layers:${h.code}`;
    const piles = `piles:${h.code}`;
    keys.push(spt, water, layers);
    if (h.capacities.length) keys.push(piles);
    if (!h.spt.length) flag(spt, [`${h.code}-এর এসপিটি টেবিল পাওয়া যায়নি।`, `No SPT table was found for ${h.code}.`], 'missing');
    for (let k = 1; k < h.spt.length; k += 1) {
      if (h.spt[k].depth_m <= h.spt[k - 1].depth_m + 1e-9) {
        flag(spt, [`${h.code}-এ ${m(h.spt[k].depth_m)} মিটারের গভীরতা আগের সারির চেয়ে বেশি নয়।`, `In ${h.code} the depth ${m(h.spt[k].depth_m)} m is not below the row before it.`]);
      }
    }
    for (const s of h.spt) {
      if (s.n_field < 0 || s.n_field > N_MAX) {
        flag(spt, [`${h.code}-এ ${m(s.depth_m)} মিটারে N = ${s.n_field}, ০ থেকে ${N_MAX}-এর বাইরে। রিপোর্টে প্রত্যাখ্যানের কথা আছে কিনা দেখুন।`,
          `In ${h.code} at ${m(s.depth_m)} m, N = ${s.n_field} is outside 0 to ${N_MAX}. Check whether the report notes a refusal.`]);
      }
    }
    if (h.groundwater_m === null) flag(water, [`${h.code}-এর পানির স্তর পাওয়া যায়নি।`, `No water level was found for ${h.code}.`], 'missing');
    else if (h.total_depth_m > 0 && h.groundwater_m > h.total_depth_m + 1e-9) {
      flag(water, [`${h.code}-এর পানির স্তর ${m(h.groundwater_m)} মিটার, বোরহোলের গভীরতা ${m(h.total_depth_m)} মিটারের চেয়ে বেশি।`,
        `The water level of ${h.code}, ${m(h.groundwater_m)} m, is below the borehole's depth of ${m(h.total_depth_m)} m.`]);
    }
    if (!h.layers.length) flag(layers, [`${h.code}-এর মাটির স্তর পাওয়া যায়নি।`, `No soil layers were found for ${h.code}.`], 'missing');
    else if (h.total_depth_m > 0) {
      const sum = h.layers.reduce((a, l) => a + l.thickness_m, 0);
      if (Math.abs(sum - h.total_depth_m) > LAYER_GAP + 1e-9) {
        flag(layers, [`${h.code}-এর স্তরগুলো মিলে ${m(sum)} মিটার, কিন্তু বোরহোল ${m(h.total_depth_m)} মিটার।`, `The layers of ${h.code} add up to ${m(sum)} m, but the borehole is ${m(h.total_depth_m)} m.`]);
      }
    }
    const sizes = new Map<string, typeof h.capacities>();
    for (const c of h.capacities) sizes.set(`${c.pile_type}-${c.diameter_m}`, [...(sizes.get(`${c.pile_type}-${c.diameter_m}`) ?? []), c]);
    for (const rows of sizes.values()) {
      const sorted = [...rows].sort((a, b) => a.depth_m - b.depth_m);
      const drop = sorted.find((c, k) => k > 0 && c.value < sorted[k - 1].value - 1e-9);
      if (drop) {
        flag(piles, [`${h.code}-এ ${m(drop.diameter_m)} মিটার পাইলের মান ${m(drop.depth_m)} মিটারে আগের দৈর্ঘ্যের চেয়ে কমে গেছে।`,
          `In ${h.code} the value of the ${m(drop.diameter_m)} m pile drops at ${m(drop.depth_m)} m, below the shorter length's.`]);
      }
    }
  }
  // A reading far from the other boreholes at the same depth.
  const withSpt = doc.boreholes.filter((h) => h.spt.length);
  if (withSpt.length >= OUTLIER.minHoles) {
    for (const h of withSpt) {
      for (const s of h.spt) {
        const others = withSpt.filter((o) => o !== h).map((o) => o.spt.find((x) => Math.abs(x.depth_m - s.depth_m) <= OUTLIER.sameDepth)).filter((x) => x !== undefined);
        if (others.length < OUTLIER.minHoles - 1) continue;
        const mid = median(others.map((x) => x!.n_field));
        if (Math.abs(s.n_field - mid) > Math.max(OUTLIER.minGap, mid)) {
          flag(`spt:${h.code}`, [`${h.code}-এ ${m(s.depth_m)} মিটারে N = ${s.n_field}, অন্য বোরহোলে একই গভীরতায় প্রায় ${m(mid)}।`,
            `In ${h.code} at ${m(s.depth_m)} m, N = ${s.n_field}, while the other boreholes give about ${m(mid)} at that depth.`]);
        }
      }
    }
  }
  const units = new Set([...doc.boreholes.flatMap((h) => h.capacities.map((c) => c.unit)), ...doc.conclusions.map((c) => c.unit)]);
  keys.push('conclusion', 'fs');
  if (units.size > 1) {
    keys.push('units');
    flag('units', ['পাইলের মানগুলো একই এককে নেই।', 'The pile values are not all in the same unit.']);
  }
  if (!doc.conclusions.length) flag('conclusion', ['রিপোর্টের উপসংহারে পাইলের মান পাওয়া যায়নি।', 'No pile value was found in the conclusion.'], 'missing');
  if (doc.fs_used === null) flag('fs', ['নিরাপত্তা গুণক পাওয়া যায়নি।', 'No safety factor was found.'], 'missing');
  for (const f of flags) if (!keys.includes(f.key)) keys.push(f.key);
  const values: ReadValue[] = keys.map((key) => {
    const own = flags.filter((f) => f.key === key);
    return { key, page: pageOf[key] ?? null, status: own.some((f) => f.status === 'missing') ? 'missing' : own.length ? 'flagged' : 'ok' };
  });
  return { values, flags };
}
