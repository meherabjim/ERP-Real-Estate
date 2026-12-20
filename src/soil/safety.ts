/**
 * The three safety factors a report's pile values need (the server refuses pile values without them, fs_required):
 * the one used in the tables, and the method page's for clay and for sand (design round, phase 4A, 2026-12-20).
 *
 * A report that states one safety factor for every pile uses it for all three. Anything still missing is asked for in
 * the upload dialog, prefilled with what was read; the upload is never refused without a field to put it right.
 */
export type SafetyKey = 'fs_used' | 'fs_clay' | 'fs_sand';
export const SAFETY_KEYS: SafetyKey[] = ['fs_used', 'fs_clay', 'fs_sand'];
type Safety = Record<SafetyKey, number | null>;

const ok = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 1 && x <= 10;

/** Whether the report has pile values (conclusions or a borehole's capacities), which need the safety factors. */
export function needsSafety(r: { conclusions: unknown[]; boreholes: { capacities?: unknown[] }[] }): boolean {
  return r.conclusions.length > 0 || r.boreholes.some((b) => (b.capacities?.length ?? 0) > 0);
}

/**
 * Fills in the factors a one-factor report leaves out: with only one value stated (in the tables, or the same for clay
 * and sand), that value is used for the others. `filled` lists what was filled, `missing` what must still be entered.
 */
export function completeSafety<T extends Safety>(r: T): { report: T; filled: SafetyKey[]; missing: SafetyKey[] } {
  const known = SAFETY_KEYS.filter((k) => ok(r[k]));
  const values = new Set(known.map((k) => r[k] as number));
  const out = { ...r };
  const filled: SafetyKey[] = [];
  // One factor for everything: the tables' own, or clay and sand alike with no table value.
  const single = ok(r.fs_used) ? r.fs_used : values.size === 1 ? [...values][0] : null;
  if (single !== null) {
    for (const k of SAFETY_KEYS) {
      if (!ok(out[k])) { (out as Safety)[k] = single; filled.push(k); }
    }
  }
  return { report: out, filled, missing: SAFETY_KEYS.filter((k) => !ok(out[k])) };
}

/** Reads a typed safety factor (1 to 10), or null. */
export function safetyValue(text: string): number | null {
  const n = Number(text.trim().replace(',', '.'));
  return ok(n) ? n : null;
}
