/**
 * Per-sq-ft ranges for the sanity grid (tests/sanity.test.ts) where the normal ones (selfCheck.ts USUAL) do not apply.
 * Normal buildings always use USUAL, unchanged. The reasons are in docs/progress.md (final round).
 * [VERIFY with a quantity surveyor] both sets.
 */
import { limit, USUAL } from './selfCheck';

type Ranges = ReturnType<typeof USUAL>;
/** What the large-tower ranges depend on (2026-12-20): the floors, one floor's area and whether there is a concrete core. */
export interface TowerShape { floors: number; floorSqft: number; core: boolean }
/**
 * Large-tower exceptions, approved by the owner on 20 Dec 2026 [VERIFY with a quantity surveyor]:
 * - a building with a concrete core of 25 floors or more: steel up to 7.0 kg a sq ft. The core's walls (250 to 350 mm,
 *   reinforced throughout) add about 0.6 to 1.0 kg a sq ft on a 5,000 sq ft floor; the grid gave 6.07 to 6.66.
 * - a floor of 15,000 sq ft or more: steel from 3.5 kg and bricks from 2.0 a sq ft. A large floor has few walls for its
 *   area and its slabs and beams are spread over more floor; the grid gave steel 3.99 and bricks 2.64 to 2.96.
 * The normal ranges (selfCheck.ts USUAL) are not changed.
 */
export const TOWER = { coreFloors: 25, coreSteelMax: 7, largeFloorSqft: 15000, largeSteelMin: 3.5, largeBricksMin: 2 };
export const SANITY_RANGES: Record<'tiny' | 'large', (piles: boolean, outerWall?: number, shape?: TowerShape) => Ranges> = {
  // One room of 30 to 150 sq ft on load-bearing brick walls (step 6): the walls and their stepped brick footing are
  // most of the building, so many bricks and little steel (only the bands and the roof slab), and the door and window
  // weigh on a small floor. The plan's hand price for 100 sq ft was ৳2,33,332 (about ৳2,333 a sq ft). The cost leaves
  // the boundary wall out: it follows the land, not the room.
  // Its top steel is the load-bearing one the admin sets (owner, 2026-12-21: 4 -> 4.1 kg a sq ft).
  tiny: () => ({
    steel: [1, limit('lbSteelMax')],
    cement: [0.35, 0.8],
    bricks: [20, 45],
    chips: [0.8, 1.6],
    cost: [1800, 4500],
  }),
  // 20 to 40 floors of 5,000 to 20,000 sq ft a floor, on piles: a large floor has fewer walls for its area (fewer
  // bricks, and less mortar and plaster cement), and a tall frame more steel in its columns and for the earthquake.
  // The cost range stays the piled one: a tower is not cheaper to build than a mid-rise building.
  large: (_piles, _wall, shape) => {
    const big = (shape?.floorSqft ?? 0) >= TOWER.largeFloorSqft;
    const cored = Boolean(shape?.core) && (shape?.floors ?? 0) >= TOWER.coreFloors;
    return {
      steel: [big ? TOWER.largeSteelMin : 4, cored ? TOWER.coreSteelMax : 6],
      cement: [0.28, 0.55],
      bricks: [big ? TOWER.largeBricksMin : 3, 14],
      chips: [0.8, 1.6],
      cost: [2400, 3200],
    };
  },
};

/**
 * The typical buildings the normal ranges (selfCheck.ts USUAL) are meant for, rebuilt from data on 2026-12-20 (the
 * owner's order): the sanity grid's normal buildings (1 to 20 floors; 1 to 4 flats of 600 to 2,000 sq ft; 3, 5 and 10
 * katha; soils 50 to 200 kN/m²; with and without earthquake piles) grouped by floors and floor area, and the band is
 * every floors × floor-area cell where at least 95% of the cases pass the normal ranges (steel, cement, bricks and
 * cost). All 8 such cells pass at 100%. The grid is in docs/progress.md. The cells are kept as they are, not joined
 * into wider bands, since the cells next to them pass at 88% or less. Other normal buildings get only the physical
 * bounds below (the owner's decision, 18 Dec 2026).
 */
export const TYPICAL_BAND: { floors: [number, number]; floorSqft: [number, number] }[] = [
  { floors: [2, 2], floorSqft: [3000, 3000] },
  { floors: [2, 2], floorSqft: [4500, 4500] },
  { floors: [3, 6], floorSqft: [2400, 2400] },
  { floors: [6, 7], floorSqft: [3000, 3000] },
];
export const isTypical = (floors: number, floorSqft: number) =>
  TYPICAL_BAND.some((b) => floors >= b.floors[0] && floors <= b.floors[1] && floorSqft >= b.floorSqft[0] && floorSqft <= b.floorSqft[1]);

/**
 * Wide physical bounds for a normal building outside the typical band: wide enough for any real design (a slender
 * tower of small floors, a 1-floor building carrying its whole foundation, a large floor plate), tight enough to catch
 * a real bug. Steel: the slab bars alone are about 1 kg a sq ft, and 15 kg is three times the top of the usual range;
 * a figure ten times too high (about 45 kg) or near zero is caught. Cement 0.2 to 1.2 bags, bricks 3 to 30 and the cost
 * ৳1,000 to ৳8,000 a sq ft are likewise about half the lowest and twice the highest a real design gives. The grid gave
 * steel 3.3 to 10.3, cement 0.31 to 0.84, bricks 6.7 to 17.7 and ৳1,530 to ৳5,340 before the high-rise work.
 */
export const PHYSICAL: Ranges = {
  steel: [1.5, 15],
  cement: [0.2, 1.2],
  bricks: [3, 30],
  chips: [0.3, 4],
  cost: [1000, 8000],
};

/** The mid-rise twin a tower is compared with: the same floors at 10 floors, on the same soil and land. */
export const MID_RISE_FLOORS = 10;
