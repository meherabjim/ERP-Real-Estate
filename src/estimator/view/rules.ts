/**
 * The admin's tables for drawing the building (design round, 2026-12-20; public.design_tables, migration 6500): RAJUK
 * setbacks by plot size and the smallest rooms. The values here are the same starting values the migration puts in the
 * database, used until the table is read. They are from the Dhaka Imarat Nirman Bidhimala 2008 and BNBC 2020 as given
 * in secondary sources [VERIFY with the architect: check with the architect].
 */
export interface SetbackRow { maxKatha: number; frontM: number; rearM: number; sideM: number }
export interface RoomMinRow { kind: string; areaM2: number; widthM: number }
export interface DesignRules { setbacks: SetbackRow[]; roomMinimums: RoomMinRow[] }

export const DEFAULT_RULES: DesignRules = {
  setbacks: [
    { maxKatha: 2, frontM: 1.5, rearM: 1.0, sideM: 0.8 },
    { maxKatha: 3, frontM: 1.5, rearM: 1.0, sideM: 0.8 },
    { maxKatha: 4, frontM: 1.5, rearM: 1.5, sideM: 1.0 },
    { maxKatha: 5, frontM: 1.5, rearM: 2.0, sideM: 1.0 },
    { maxKatha: 7, frontM: 1.5, rearM: 2.0, sideM: 1.25 },
    { maxKatha: 10, frontM: 1.5, rearM: 2.0, sideM: 1.5 },
    { maxKatha: 20, frontM: 3.0, rearM: 3.0, sideM: 1.5 },
    { maxKatha: 100000, frontM: 3.0, rearM: 3.0, sideM: 3.0 },
  ],
  roomMinimums: [
    { kind: 'bedroom', areaM2: 9.5, widthM: 2.6 },
    { kind: 'living', areaM2: 11.0, widthM: 3.0 },
    { kind: 'kitchen', areaM2: 5.0, widthM: 1.8 },
    { kind: 'washroom', areaM2: 2.8, widthM: 1.2 },
    { kind: 'balcony', areaM2: 1.5, widthM: 1.0 },
    { kind: 'stair', areaM2: 0, widthM: 1.25 },
    { kind: 'corridor', areaM2: 0, widthM: 1.0 },
  ],
};

/** The road width below which the front setback grows by half the shortfall, so the road can be widened. */
export const NARROW_ROAD_FT = 20;
const FT = 0.3048;

/**
 * The setbacks for a plot, in metres: the table's row for its size, and in front half of what a narrow road lacks of
 * 20 ft (the road can later be widened to 6 m) [VERIFY with the architect].
 */
export function setbacksFor(rules: DesignRules, katha: number, roadWidthFt: number | null, narrowFt = NARROW_ROAD_FT): SetbackRow & { roadExtraM: number } {
  const rows = [...rules.setbacks].sort((a, b) => a.maxKatha - b.maxKatha);
  const row = rows.find((r) => katha <= r.maxKatha + 1e-9) ?? rows[rows.length - 1] ?? DEFAULT_RULES.setbacks[0];
  const roadExtraM = roadWidthFt !== null && roadWidthFt > 0 && roadWidthFt < narrowFt ? ((narrowFt - roadWidthFt) * FT) / 2 : 0;
  return { ...row, frontM: row.frontM + roadExtraM, roadExtraM };
}

/** The smallest size of a kind of room, from the table (or the default), or null. */
export function roomMinimum(rules: DesignRules, kind: string): RoomMinRow | null {
  return rules.roomMinimums.find((r) => r.kind === kind) ?? DEFAULT_RULES.roomMinimums.find((r) => r.kind === kind) ?? null;
}

/** Reads the rules from public.design_tables rows, falling back to the defaults for anything missing or malformed. */
export function rulesFrom(rows: { key: string; rows: unknown }[] | null | undefined): DesignRules {
  const get = (key: string) => rows?.find((r) => r.key === key)?.rows;
  const setbacks = get('setbacks');
  const mins = get('roomMinimums');
  const okSet = Array.isArray(setbacks) && setbacks.length > 0 && setbacks.every((r) => r && typeof r.maxKatha === 'number' && typeof r.frontM === 'number' && typeof r.rearM === 'number' && typeof r.sideM === 'number');
  const okMin = Array.isArray(mins) && mins.length > 0 && mins.every((r) => r && typeof r.kind === 'string' && typeof r.areaM2 === 'number' && typeof r.widthM === 'number');
  return { setbacks: okSet ? (setbacks as SetbackRow[]) : DEFAULT_RULES.setbacks, roomMinimums: okMin ? (mins as RoomMinRow[]) : DEFAULT_RULES.roomMinimums };
}
