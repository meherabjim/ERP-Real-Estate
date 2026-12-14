/** The land under the building: its area from the value entered and its unit. */
import type { Inputs } from './calc';

/** Sq ft in one katha (Dhaka). */
export const SQFT_PER_KATHA = 720;
/** Sq ft in one unit of land: a katha, a sq ft, or a decimal (shotok, a hundredth of an acre). */
export const LAND_UNIT_SQFT: Record<string, number> = { katha: SQFT_PER_KATHA, sqft: 1, decimal: 435.6 };
/** The land area in sq ft, from the value and its unit (the key is still called plotKatha). Null when not given. */
export const landSqft = (i: Inputs): number | null =>
  i.plotKatha === null || i.plotKatha === undefined || !(Number(i.plotKatha) > 0) ? null : Number(i.plotKatha) * (LAND_UNIT_SQFT[i.landUnit] ?? SQFT_PER_KATHA);
