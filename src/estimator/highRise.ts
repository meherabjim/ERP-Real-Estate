/**
 * What a high-rise building needs beyond a mid-rise one (2026-12-18, the owner's decision after the sanity grid):
 * - a reinforced concrete core of shear walls round the lifts and the stairs;
 * - enough lifts for its homes and its floor area, with a fire lift;
 * - a fire fighting system (pumps, wet risers, sprinklers), always counted.
 * Basements are not in the estimator yet.
 *
 * BNBC 2020 calls a building over 33 m high a high-rise building (Part 1, definitions) and asks such buildings for
 * automatic sprinklers, wet risers with fire pumps and a fire lift (Part 4, fire protection). It sets no wall thickness
 * or lift count for a budget: those below are planning values [VERIFY with the engineer and the lift supplier].
 */
import type { Inputs } from './calc';

export const HIGH_RISE = {
  /** BNBC 2020 Part 1: higher than 33 m. */
  heightM: 33,
  /** Core walls: 250 mm up to 60 m, 300 mm up to 90 m, 350 mm above [VERIFY with the engineer]. */
  core: [[60, 0.25], [90, 0.3], [Infinity, 0.35]] as const,
  /** At least two lifts in a high-rise building: one is the fire lift (BNBC 2020 Part 4) [VERIFY]. */
  minLifts: 2,
  /** One lift for every 40 homes (the rule before 2026-12-18 gave a second lift above 40) [VERIFY with the lift supplier]. */
  homesPerLift: 40,
  /** And one for every 7,500 m² of floor above the ground, for large floors with few homes [VERIFY with the lift supplier]. */
  m2PerLift: 7500,
};

/** The building's height, m: every floor of the whole building (a part estimate keeps the whole building's). */
export const buildingHeightM = (i: Inputs) => (Number(i.buildingFloors ?? i.floors) || 0) * (Number(i.columnHeight) || 0);

export const isHighRise = (i: Inputs) => buildingHeightM(i) > HIGH_RISE.heightM + 1e-9;

/**
 * The thickness of the lift (and, in a high-rise, the stair) walls, m. Below a high-rise, the usual 200 mm lift walls.
 * The engineer's coreWallMm replaces it when entered (2026-12-20) [VERIFY with the engineer].
 */
export function coreWallThickness(i: Inputs, liftWall: number): number {
  const own = Number(i.coreWallMm);
  if (i.coreWallMm !== null && i.coreWallMm !== undefined && i.coreWallMm !== '' && Number.isFinite(own) && own > 0) return own / 1000;
  if (!isHighRise(i)) return liftWall;
  const h = buildingHeightM(i);
  return HIGH_RISE.core.find(([upTo]) => h <= upTo + 1e-9)![1];
}

/**
 * The lifts: none without one; otherwise one for every 40 homes and for every 7,500 m² of floor, at least one, and at
 * least two in a high-rise building (one of them the fire lift).
 */
export function liftCount(hasLift: boolean, i: Inputs, homes: number, floorM2: number): number {
  if (!hasLift) return 0;
  return Math.max(1, Math.ceil(homes / HIGH_RISE.homesPerLift - 1e-9), Math.ceil(floorM2 / HIGH_RISE.m2PerLift - 1e-9), isHighRise(i) ? HIGH_RISE.minLifts : 1);
}

/**
 * Which shafts have concrete walls (engineer's fields, 2026-12-20; defaults kept) [VERIFY with the engineer]: the lifts
 * unless coreLiftWalls is 'no'; the stairs in a high-rise building ('auto'), always ('yes') or never ('no').
 */
export const concreteLiftWalls = (i: Inputs) => i.coreLiftWalls !== 'no';
export function concreteStairs(i: Inputs): number {
  const c = String(i.coreStairWalls ?? 'auto');
  const on = c === 'yes' || (c !== 'no' && isHighRise(i));
  return on ? Math.max(0, Math.round(Number(i.stairCount ?? 1) || 0)) : 0;
}
