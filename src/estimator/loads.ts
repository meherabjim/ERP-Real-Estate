/**
 * The one table of loads the estimate uses, from BNBC 2020 Part 6 (Structural Design), Chapter 2 (Loads). strict.ts,
 * design.ts, siteGuide.ts and the printed estimate all take their loads from here, so they never differ.
 * [VERIFY with the engineer: the signed design sets the real loads.]
 *
 * - concrete: 24 kN/m³, reinforced concrete (Part 6, Section 2.2, dead loads: unit weights of materials).
 * - brick: 19 kN/m³, brickwork, from BNBC's 1.91 kN/m² for each 100 mm of brick wall (Section 2.2).
 * - finish: 1.5 kN/m², floor finish (Section 2.2).
 * - live: 2.0 kN/m², flats and other homes (Section 2.3, live loads: residential, 1.92 kN/m², taken as 2.0).
 * - liveStair: 4.8 kN/m², stairs and exits (Section 2.3). The estimate counts the stairs at the floor value; the
 *   engineer designs the stair for this value.
 * - liveRoof: 1.5 kN/m², a flat roof people can walk on (Section 2.3, roofs).
 */
export const LOADS = { concrete: 24, brick: 19, finish: 1.5, live: 2.0, liveStair: 4.8, liveRoof: 1.5 } as const;

/**
 * The factored loads of BNBC 2020 Part 6, Section 2.7 (combinations of loads, strength design) [VERIFY with the
 * engineer]:
 * - gravity: 1.2 D + 1.6 L, dead and live kept apart;
 * - with the earthquake: 1.2 D + 1.0 L + 1.0 E, and 0.9 D + 1.0 E.
 */
export const COMBINATIONS = {
  gravity: { dead: 1.2, live: 1.6 },
  quake: { dead: 1.2, live: 1.0, quake: 1.0 },
  quakeUplift: { dead: 0.9, quake: 1.0 },
} as const;

/** The gravity load for sizing a member, kN: 1.2 D + 1.6 L (BNBC 2020 Part 6, Section 2.7). */
export const factoredLoad = (dead: number, live: number) => COMBINATIONS.gravity.dead * dead + COMBINATIONS.gravity.live * live;
