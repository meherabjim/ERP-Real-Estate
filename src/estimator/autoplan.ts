/**
 * An automatic plan from the land: how much of the land one floor can cover, and how many flats of what size fit on a
 * floor with the rooms asked for. The options are worked out, checked with the room plan (space.ts), and one is
 * recommended, so the user does not have to guess the numbers.
 */
import type { Inputs } from './calc';
import { coverageLimit, farLimit } from './inputs';
import { landSqft } from './land';
import { fitRooms } from './space';

export interface PlanOption {
  units: number;
  /** Sq ft per flat, rounded down to 10. */
  unitArea: number;
  floorArea: number;
  /** The flat has some room to spare above the smallest size its rooms need. */
  roomy: boolean;
  best: boolean;
}

export interface AutoPlan {
  land: number;
  /** The floor area one floor may cover, with the usual ground coverage. */
  buildable: number;
  /** The smallest flat that holds the rooms asked for. */
  smallest: number;
  /** Floors of the buildable size the usual FAR allows, besides a parking ground floor. */
  floors: number;
  options: PlanOption[];
}

/** A flat this much larger than the smallest that fits is comfortable, not cramped. */
const COMFORT = 1.15;
const MAX_FLATS = 8;
const round10 = (n: number) => Math.floor(n / 10) * 10;

/** The smallest flat (sq ft, up to the next 10) whose bedrooms, washrooms and kitchens all fit. */
export function smallestFlat(i: Inputs): number {
  const fits = (area: number) => fitRooms({ ...i, unitArea: area, carpetArea: null }).possible;
  let lo = 50;
  let hi = 20000;
  if (!fits(hi)) return Infinity;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (fits(mid)) hi = mid;
    else lo = mid;
  }
  return Math.ceil(hi / 10) * 10;
}

/**
 * The flats that fit on one floor. The recommended option is the most flats that are still comfortable, as more flats
 * give more homes on the same land; when none is comfortable, the largest flats that still fit. Null without a land area.
 */
export function autoPlan(i: Inputs): AutoPlan | null {
  const land = landSqft(i);
  if (land === null) return null;
  const buildable = round10((land * coverageLimit(i)) / 100);
  const smallest = smallestFlat(i);
  const options: PlanOption[] = [];
  for (let n = 1; n <= MAX_FLATS; n++) {
    const unitArea = round10(buildable / n);
    if (unitArea < smallest) break;
    options.push({ units: n, unitArea, floorArea: n * unitArea, roomy: unitArea >= smallest * COMFORT, best: false });
  }
  const best = options.filter((o) => o.roomy).at(-1) ?? options[0];
  if (best) best.best = true;
  const floors = Math.max(1, Math.floor((farLimit(i) * land) / buildable + 1e-9));
  return { land, buildable, smallest, floors, options };
}

/** True when the estimate already uses this option. */
export const usesOption = (i: Inputs, o: PlanOption) => i.units === o.units && Math.abs(i.unitArea - o.unitArea) < 1;
