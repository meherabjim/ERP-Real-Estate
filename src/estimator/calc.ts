/**
 * Estimate calculations. Pure functions only: no UI, no storage.
 *
 * Volumes are net (no waste). Waste is added once, when volumes become materials.
 * Cement and bricks are rounded up, because they are bought whole, and their cost
 * uses the rounded quantity, so quantity × rate always matches the cost shown.
 */
import { beamDetail, FRAME, groundSlabSteel, liftWallM3, slabDetail, stairM3 } from './bars';
import { columnGrid, columnStages, FOOTING, foundation } from './piling';
import { hasLift, isOn, LIFT_FLOORS, otherWorks } from './works';

export { LIFT_FLOORS };

/** Checked inputs. Values are read by name, so the list of inputs can grow. */
export type Inputs = Record<string, any>;
/**
 * `sand` is coarse (Sylhet) sand for concrete. `local_sand` is fine local sand for mortar, plaster and lean concrete.
 * `stone` is stone chips and `brick_chips` broken brick (khoa).
 */
export type MaterialId = 'cement' | 'sand' | 'local_sand' | 'stone' | 'brick_chips' | 'steel' | 'bricks' | 'tiles';
export const MATERIAL_IDS: MaterialId[] = ['cement', 'sand', 'local_sand', 'stone', 'brick_chips', 'steel', 'bricks', 'tiles'];

/** Lean concrete 1:3:6 under caps, grade beams and the ground-floor slab, per m³: bags, m³ of sand, m³ of brick chips. */
export const LEAN = { cement: 4.4, sand: 0.46, coarse: 0.92, thickness: 0.075 };
/**
 * From this many floors the frame is cast with stone chips. Below it, brick chips are allowed. Piles always use stone
 * (they are cast under water and need the strength), lean concrete always uses brick chips. The whole frame uses one
 * kind, because stone columns with brick-chip beams crack where they meet. Assumed [VERIFY with the engineer].
 */
export const STONE_FROM_FLOORS = 5;
/** Bricks in 1 m² of flat brick soling under the ground floor. */
export const SOLING_BRICKS = 32;
/** A ceiling takes about half the plaster of a wall face (6 mm instead of 12 mm). */
export const CEILING_SHARE = 0.5;
/** Parapet round the roof: height and thickness in metres. */
export const PARAPET = { height: 1, thickness: 0.127 };
/** Wall tiles: m² for each washroom and each kitchen, up to door height. Assumed [VERIFY]. */
export const WALL_TILES = { washroom: 18, kitchen: 6 };

export type Aggregate = 'stone' | 'brick';
/** Which coarse aggregate each part uses. */
export function aggregates(i: Inputs): { pile: Aggregate; frame: Aggregate; lean: Aggregate; auto: boolean } {
  const chosen = i.aggregate === 'stone' || i.aggregate === 'brick' ? i.aggregate as Aggregate : null;
  // A part of the building (partEstimate) is built like the whole building.
  return { pile: 'stone', frame: chosen ?? ((i.buildingFloors ?? i.floors) >= STONE_FROM_FLOORS ? 'stone' : 'brick'), lean: 'brick', auto: !chosen };
}
/** 1 + the waste share for a material. Steel has its own, smaller waste. */
export const wasteOf = (i: Inputs, k: MaterialId) => 1 + ((k === 'steel' ? i.wasteSteel ?? i.waste : i.waste) as number) / 100;
export type TaskId = 'piling' | 'concrete' | 'brick' | 'plaster' | 'tile';
type Amounts = Record<MaterialId, number>;

export const SQFT_TO_M2 = 0.09290304;
export const SQFT_PER_KATHA = 720;
export const SMALL_PLOT_KATHA = 5; // app assumption, used only for a warning
/** Dry mortar volume divided by the wet (set) volume. Assumed [VERIFY]. */
export const DRY_MORTAR = 1.33;

/** BNBC 2020 borehole spacing guidance in metres. */
export const BORING_SPACING: Record<string, Record<string, number>> = {
  small: { uniform: 60, average: 30, erratic: 15 },
  large: { uniform: 45, average: 30, erratic: 15 },
};

/** Output per worker per day above which we ask for a check. Assumed, not from a standard. */
const MAX_OUTPUT_PER_WORKER: Record<TaskId, number> = { piling: 0.5, concrete: 1.5, brick: 1, plaster: 10, tile: 8 };
/** Buildings with this many floors or more use the "large" boring distances. Assumed: BNBC must be checked [VERIFY]. */
export const LARGE_BUILDING_FLOORS = 5;
const MIN_REALISTIC_DAYS = 45;
const MAX_REALISTIC_DAYS = 365;

// The small tolerance stops a floating-point value like 100.00000001 becoming 101. Adding 0 turns -0 into 0.
const ceil = (x: number) => Math.ceil(x - 1e-9) + 0;

export const slabVolume = (areaM2: number, thickness: number) => areaM2 * thickness;
/** `width` is the diameter of a round pile, or one side of a square pile. */
export const pileVolume = (count: number, width: number, length: number, shape: 'round' | 'square' = 'round') =>
  count * (shape === 'square' ? width ** 2 : Math.PI * (width / 2) ** 2) * length;
export const boxVolume = (count: number, a: number, b: number, c: number) => count * a * b * c;

/** `floor` is one floor. `sqft` and `m2` are the whole building. */
export function calculateAreas(i: Inputs) {
  const floor = i.units * i.unitArea;
  const sqft = floor * i.floors;
  return { floor, sqft, m2: sqft * SQFT_TO_M2 };
}

/** What the ground floor is used for. Older estimates have flats there, the same as on the floors above. */
export type GroundUse = 'flats' | 'parking' | 'house';
export const groundUse = (i: Inputs): GroundUse => (i.groundUse === 'parking' || i.groundUse === 'house' ? i.groundUse : 'flats');
/** Whether this calculation has the ground floor in it (not when only floors above are priced). */
export const hasGroundStorey = (i: Inputs) => !i.noGround && i.floors >= 1;
/** Homes on the ground floor: the flats entered (as many as above if left empty), one house, or none with parking. */
export const groundHomes = (i: Inputs) => {
  const use = groundUse(i);
  return use === 'parking' ? 0 : use === 'house' ? 1 : Math.max(1, Math.round(Number(i.groundUnits ?? i.units) || i.units));
};
/** Homes in the building: the flats on the floors above the ground floor and the ground floor's homes. */
export const homeCount = (i: Inputs) => (hasGroundStorey(i) ? i.units * (i.floors - 1) + groundHomes(i) : i.units * i.floors);
/** Floor area of the homes, in sq ft. A parking floor has none; flats or a house on the ground floor use the whole floor. */
export const homeArea = (i: Inputs) => {
  const floor = i.units * i.unitArea;
  return floor * (hasGroundStorey(i) && groundUse(i) === 'parking' ? i.floors - 1 : i.floors);
};
/** A parking ground floor: walls, doors and windows for a guard room and one toilet [VERIFY with the architect]. */
export const PARKING = { wall: 20, openings: 4, washrooms: 1 };

/** Wall length on one floor, worked out only from the rooms. */
export const wallFromRooms = (i: Inputs): number => i.units * (i.bedrooms * i.wallPerBedroom
  + i.washrooms * i.wallPerWashroom + i.kitchens * i.wallPerKitchen + i.balconies * i.wallPerBalcony);

/**
 * Door and window sizes in m2, used only while the architect's total is missing. Assumed [VERIFY]:
 * the owner's list for a typical flat (main door 1.89, bedroom door 1.68, washroom door 1.47, kitchen door 1.68,
 * balcony door 1.89, bedroom window 1.80, living and dining windows 4.50, kitchen window 1.08, washroom ventilator 0.36).
 */
export const OPENING_SIZES = { main: 1.89, bedroomDoor: 1.68, washroomDoor: 1.47, kitchenDoor: 1.68, balconyDoor: 1.89, bedroomWindow: 1.8, living: 4.5, kitchenWindow: 1.08, ventilator: 0.36 };
/** Door and window area on one floor, worked out from the rooms. 3 bedrooms, 3 washrooms, 1 kitchen and 2 balconies give 28.86 m2 a flat. */
export const openingsFromRooms = (i: Inputs): number => {
  const s = OPENING_SIZES;
  return i.units * (s.main + s.living + i.bedrooms * (s.bedroomDoor + s.bedroomWindow) + i.washrooms * (s.washroomDoor + s.ventilator)
    + i.kitchens * (s.kitchenDoor + s.kitchenWindow) + i.balconies * s.balconyDoor);
};
/** The door and window area used: the architect's value, or the one assumed from the rooms. */
export const openingArea = (i: Inputs): number => i.openingArea ?? openingsFromRooms(i);

/**
 * The smallest room sizes, in m2 of floor. Bedroom 9.5 and kitchen 4: BNBC 2012, Part 3, 1.13.2.2 and 1.13.3.2.
 * Washroom 2.8, living and dining together 9.5, and balcony 1.5: assumed [VERIFY].
 */
export const MIN_ROOM_M2 = { bedroom: 9.5, washroom: 2.8, kitchen: 4, living: 9.5, balcony: 1.5 };
/** Share of the carpet area that rooms can use. The rest is passages. Assumed [VERIFY]. */
export const ROOM_SHARE = 0.85;
/** Share of the unit area that is carpet area, while the architect has not given it. Assumed [VERIFY]. */
export const CARPET_SHARE = 0.8;

/** Bricks in 1 m3 of wall. Each brick takes up its own size plus one joint in every direction. */
export function bricksFromSize(i: Inputs): number {
  const joint = i.brickJoint ?? 10;
  return 1e9 / ((i.brickLength + joint) * (i.brickWidth + joint) * (i.brickHeight + joint));
}
export const bricksPerM3 = (i: Inputs): number => i.bricksPerM3 ?? bricksFromSize(i);

/** Grade beam size: at least 250 × 450 mm, and never smaller than the floor beams. */
export const gradeBeamSize = (i: Inputs) => ({
  width: Math.max(FRAME.gradeBeam.width, i.beamWidth ?? 0), depth: Math.max(FRAME.gradeBeam.depth, i.beamDepth ?? 0),
});

interface StoreyWalls { length: number; gross: number; openings: number; net: number }
/**
 * The brick walls of one floor: their length, the wall face, the doors and windows, and the face left after the
 * openings and the parts under the beams. `units` is the number of flats on it, or a parking floor. Another number of
 * flats than the typical floor changes the room walls only: the outer walls stay.
 */
function storeyWalls(i: Inputs, units: number | 'parking', perimeter: number): StoreyWalls {
  let length: number;
  let open: number;
  if (units === 'parking') {
    length = PARKING.wall; open = PARKING.openings;
  } else if (units === i.units) {
    length = i.autoWall ? wallFromRooms(i) : i.wallLength; open = openingArea(i);
  } else {
    const rooms = (u: number) => wallFromRooms({ ...i, units: u });
    length = i.autoWall ? rooms(units) : (i.wallLength * (perimeter + rooms(units))) / Math.max(1e-9, perimeter + rooms(i.units));
    open = i.openingArea != null ? (i.openingArea * units) / Math.max(1, i.units) : openingsFromRooms({ ...i, units });
  }
  // A wall stops at the underside of the slab, or of the beam where there is one above it.
  const wallHeight = Math.min(i.wallHeight, i.columnHeight - i.slabThickness);
  const gross = length * wallHeight;
  const openings = Math.min(open, gross);
  const beamOverlap = Math.max(0, wallHeight - (i.columnHeight - i.beamDepth));
  // A beam narrower than the wall fills only part of the wall's thickness.
  const beamShare = Math.min(1, i.beamWidth / i.wallThickness);
  const underBeams = Math.min(Math.min(i.wallUnderBeam ?? 0, length, i.beamLength) * beamOverlap * beamShare, gross - openings);
  return { length, gross, openings, net: gross - openings - underBeams };
}

export function calculateVolumes(i: Inputs) {
  const area = calculateAreas(i);
  // Ground work (grade beams, ground-floor slab, parapet and the rest) is left out when only floors are added.
  const ground = !i.noGround;
  const footprint = area.floor * SQFT_TO_M2;
  const grid = columnGrid(i);
  const perimeter = 2 * (grid.lengthM + grid.widthM);
  const gb = gradeBeamSize(i);
  // Smaller columns on upper floors (piling.ts, columnStages).
  const stages = columnStages(i);
  const concrete = {
    pile: pileVolume(i.pileCount, i.pileDia, i.pileLength, i.pileShape),
    cap: i.capConcrete as number,
    gradeBeam: ground ? boxVolume(1, i.beamLength, gb.width, gb.depth) : 0,
    groundSlab: ground ? footprint * FRAME.groundSlab.thickness : 0,
    // The slab covers the whole floor, so the parts of columns and beams inside it are left out.
    // Beam length is measured between column faces, so beams and columns do not overlap either.
    column: stages.reduce((a, s) => a + boxVolume(i.columnCount * s.floors, s.width, s.depth, i.columnHeight - i.slabThickness), 0),
    beam: boxVolume(i.floors, i.beamLength, i.beamWidth, Math.max(0, i.beamDepth - i.slabThickness)),
    slab: slabVolume(area.m2, i.slabThickness),
    stair: (i.stairCount ?? 1) * i.floors * stairM3(i.columnHeight),
    // A part of the building (partEstimate) keeps the lift walls of the whole building's floors.
    liftWall: hasLift(i) ? i.floors * liftWallM3(i.columnHeight, i.buildingFloors ?? i.floors) : 0,
  };
  /** Lean concrete under the grade beams and the ground-floor slab (the caps have their own, in the foundation). */
  const lean = ground ? (gb.width + 0.15) * LEAN.thickness * i.beamLength + footprint * LEAN.thickness : 0;
  const parapet = ground ? perimeter * PARAPET.height * PARAPET.thickness : 0;
  // The walls of a typical floor, and of the ground floor when it is used differently (parking, a house, or another
  // number of flats).
  const typical = storeyWalls(i, i.units, perimeter);
  const groundStorey = hasGroundStorey(i);
  const use = groundUse(i);
  const low = groundStorey && !(use === 'flats' && groundHomes(i) === i.units)
    ? storeyWalls(i, use === 'parking' ? 'parking' : use === 'house' ? i.units : groundHomes(i), perimeter) : null;
  const upper = i.floors - (low ? 1 : 0);
  const storeys = (f: (w: StoreyWalls) => number) => upper * f(typical) + (low ? f(low) : 0);
  const wall = storeys((w) => w.net) * i.wallThickness;
  /** Volume in m3 that would be counted twice, or is not wall, without these corrections. */
  const removed = {
    beam: boxVolume(i.floors, i.beamLength, i.beamWidth, Math.min(i.beamDepth, i.slabThickness)),
    column: stages.reduce((a, s) => a + boxVolume(i.columnCount * s.floors, s.width, s.depth, i.slabThickness), 0),
    wall: storeys((w) => w.length) * i.wallHeight * i.wallThickness - wall,
    /** The doors and windows, part of `wall` above. */
    openings: storeys((w) => w.openings) * i.wallThickness,
  };
  // Washrooms and kitchens: in every flat, and in a parking floor's toilet.
  const wetRoom = (i.washrooms ?? 0) + (i.kitchens ?? 0);
  const wetTiles = (i.washrooms ?? 0) * WALL_TILES.washroom + (i.kitchens ?? 0) * WALL_TILES.kitchen;
  const lowUnits = !low ? 0 : use === 'parking' ? 0 : use === 'house' ? i.units : groundHomes(i);
  const flatsBuilt = upper * i.units + lowUnits;
  const parkingFloor = Boolean(low) && use === 'parking';
  const tiles = isOn(i, 'withFinishes') && isOn(i, 'withTiles');
  const caps = foundation(i).caps;
  const capDepth = caps ? Math.max(...caps.groups.map((g) => g.h)) : 0;
  // Footings sit 1.5 m down; pile caps as deep as they are.
  const digDepth = caps?.footing ? FOOTING.depth : capDepth;
  // Every concrete face cast against a form: column sides, beam sides and soffits, slab soffits, stairs, lift walls,
  // grade beam sides and the sides of the caps.
  const formwork = stages.reduce((a, s) => a + 2 * (s.width + s.depth) * s.floors, 0) * (i.columnHeight - i.slabThickness) * i.columnCount
    + (2 * Math.max(0, i.beamDepth - i.slabThickness) + i.beamWidth) * i.beamLength * i.floors
    + Math.max(0, area.m2 - i.beamWidth * i.beamLength * i.floors)
    + (i.stairCount ?? 1) * i.floors * 12 * (stairM3(i.columnHeight) / 2.3)
    + (concrete.liftWall > 0 ? (2 * concrete.liftWall) / FRAME.lift.wall : 0)
    + (ground ? 2 * gb.depth * i.beamLength : 0)
    // Caps as squares of the same plan area: 4 sides × depth, for each column.
    + (ground && concrete.cap > 0 && capDepth > 0
      ? Math.max(1, i.columnCount) * 4 * Math.sqrt(concrete.cap / capDepth / Math.max(1, i.columnCount)) * capDepth : 0);
  return {
    removed,
    area,
    footprint,
    perimeter,
    concrete,
    concreteTotal: Object.values(concrete).reduce((a, b) => a + b, 0),
    lean,
    /** Wall length on a typical floor. */
    wallLength: typical.length,
    wall,
    parapet,
    /** Door and window area on a typical floor, and the wall it is cut from. */
    openings: typical.openings,
    wallGross: typical.gross,
    /** Door and window area on all floors. */
    doorArea: storeys((w) => w.openings),
    /** Homes, and washrooms and kitchens with fittings, in the whole building. */
    homes: homeCount(i),
    wetRooms: flatsBuilt * wetRoom + (parkingFloor ? PARKING.washrooms : 0),
    /** The ground floor's use, when it differs from the floors above. */
    ground: low ? { use, homes: groundHomes(i) } : null,
    // The mortar ratio is dry mortar. Cement and sand per m3 are for wet mortar, which is what fills the joints:
    // 0.30 dry is 0.226 wet, the space left by 402 bricks of 241 x 114 x 70 mm with 10 mm joints.
    mortar: (wall + parapet) * i.mortarRatio / DRY_MORTAR,
    // The sides of a beam above a wall are plastered too, so only openings are deducted. The parapet on both faces.
    plasterArea: storeys((w) => w.gross - w.openings) * i.plasterFaces + (ground ? 2 * perimeter * PARAPET.height : 0),
    /** Every ceiling, plastered thinner than a wall. */
    ceilingArea: area.m2,
    // A parking floor gets a plain cement floor, not tiles [VERIFY].
    tileArea: tiles ? area.m2 - (parkingFloor ? footprint : 0) : 0,
    wallTileArea: !tiles ? 0 : flatsBuilt * wetTiles + (parkingFloor ? PARKING.washrooms * WALL_TILES.washroom : 0),
    soling: ground ? footprint : 0,
    // As deep as the pile caps, and at least 1 m in all for the grade beams.
    // Footings: a pit for each, 300 mm wider all round, plus the top 450 mm everywhere for the grade beams and soling;
    // never less than the 1 m dug everywhere without a foundation.
    excavation: !ground ? 0 : caps?.footing && concrete.cap > 0
      ? Math.max(footprint * (0.85 + 0.15), caps.groups.reduce((s, g) => s + g.caps * (g.a + 0.6) * (g.b + 0.6) * (digDepth + 0.15), 0) + footprint * 0.45)
      : footprint * (Math.max(concrete.cap > 0 ? digDepth : 0, 0.85) + 0.15),
    formwork,
  };
}

export type Volumes = ReturnType<typeof calculateVolumes>;

/**
 * Piles and pile caps use the foundation take-off (src/estimator/piling.ts): the pile bars, spiral and rings, the
 * concrete poured with the pile head and the extra for the bored hole, the cap bars and the lean concrete under the
 * caps. Columns use their bar list too (main bars joined at every floor, ties, starter bars in the caps). Beams and
 * slabs use the steel per m3 of concrete.
 */
/** The bars in the beams, grade beams, slabs, stairs and lift walls (bars.ts). */
export function frameSteel(i: Inputs, v: Volumes) {
  const gb = gradeBeamSize(i);
  const beam = beamDetail(i, i.beamWidth, i.beamDepth, i.beamLength * i.floors);
  const gradeBeam = v.concrete.gradeBeam > 0 ? beamDetail(i, gb.width, gb.depth, i.beamLength, true) : null;
  const slab = slabDetail(i, v.area.m2, i.slabThickness);
  const ground = v.concrete.groundSlab > 0 ? groundSlabSteel(v.footprint) : null;
  const stairKg = v.concrete.stair * FRAME.stair.steelPerM3;
  const liftKg = v.concrete.liftWall * FRAME.lift.steelPerM3;
  const steelKg = (beam?.steelKg ?? 0) + (gradeBeam?.steelKg ?? 0) + (slab?.steelKg ?? 0) + (ground?.steelKg ?? 0) + stairKg + liftKg;
  return { beam, gradeBeam, slab, ground, stairKg, liftKg, steelKg };
}

/**
 * Piles and pile caps use the foundation take-off (src/estimator/piling.ts): the pile bars, spiral and rings, the
 * concrete poured with the pile head and the extra for the bored hole, the cap bars and the lean concrete under the
 * caps. Columns use their bar list too (main bars joined at every floor, ties, starter bars in the caps). Beams,
 * grade beams, slabs, stairs and lift walls use theirs (bars.ts).
 */
export function calculateQuantities(i: Inputs, v: Volumes = calculateVolumes(i)) {
  const found = foundation(i);
  const frame = frameSteel(i, v);
  const agg = aggregates(i);
  const pileMix = found.pile ? found.pile.pouredM3 : v.concrete.pile;
  const pileSteel = found.pile ? found.pile.steelKg : v.concrete.pile * i.steelPerM3;
  const capSteel = found.caps ? found.capSteelKg : v.concrete.cap * i.steelPerM3;
  const columnSteel = found.column ? found.column.steelKg : v.concrete.column * i.steelPerM3;
  /** Structural concrete other than piles: caps, grade beams, slabs, columns, beams, stairs, lift walls. */
  const frameMix = v.concreteTotal - v.concrete.pile;
  /** Structural concrete that is mixed, with the poured pile volume. */
  const mix = frameMix + pileMix;
  /** Lean concrete under the caps, the grade beams and the ground-floor slab. */
  const lean = v.lean + found.capLeanM3;
  const steel = frame.steelKg + pileSteel + capSteel + columnSteel;
  const plaster = v.plasterArea + v.ceilingArea * CEILING_SHARE;
  const net: Amounts = {
    cement: mix * i.cementPerM3 + lean * LEAN.cement + v.mortar * i.mortarCement + plaster * i.plasterCement,
    sand: mix * i.sandPerM3,
    local_sand: lean * LEAN.sand + v.mortar * i.mortarSand + plaster * i.plasterSand,
    stone: pileMix * i.stonePerM3 + (agg.frame === 'stone' ? frameMix * i.stonePerM3 : 0),
    brick_chips: lean * LEAN.coarse + (agg.frame === 'brick' ? frameMix * i.stonePerM3 : 0),
    steel,
    bricks: (v.wall + v.parapet) * bricksPerM3(i) + v.soling * SOLING_BRICKS,
    tiles: v.tileArea + v.wallTileArea,
  };
  const total = Object.fromEntries(MATERIAL_IDS.map((k) => {
    const gross = net[k] * wasteOf(i, k);
    return [k, k === 'cement' || k === 'bricks' ? ceil(gross) : gross];
  })) as Amounts;
  return { net, total, foundation: found, frame, aggregates: agg, mix, frameMix, lean, pileMix, pileSteel, plaster };
}

export function calculateCost(i: Inputs, q: ReturnType<typeof calculateQuantities>, v: Volumes) {
  const { sqft } = v.area;
  const rates: Amounts = {
    // An estimate saved before there were two sands and brick chips falls back to the one sand and stone rate.
    cement: i.rateCement, sand: i.rateSand, local_sand: i.rateLocalSand ?? i.rateSand, stone: i.rateStone, brick_chips: i.rateBrickChips ?? i.rateStone,
    steel: i.rateSteel, bricks: i.rateBricks, tiles: i.rateTiles,
  };
  const byMaterial = Object.fromEntries(MATERIAL_IDS.map((k) => [k, q.total[k] * rates[k]])) as Amounts;
  const materials = Object.values(byMaterial).reduce((a, b) => a + b, 0);
  const pileRate: number | null = i.pileType === 'precast' ? i.ratePrecastPile : i.rateBoredPile;
  const pileRateMissing = (pileRate === null || pileRate === undefined) && i.pileCount > 0;
  const pilingWork = i.pileCount * i.pileLength * (pileRate ?? 0);
  // If the piling rate already pays the piling workers, the labour percentage leaves out pile materials.
  const waste = wasteOf(i, 'cement');
  const steelWaste = wasteOf(i, 'steel');
  const coarse = (a: 'stone' | 'brick') => (a === 'stone' ? rates.stone : rates.brick_chips);
  const mixRate = (a: 'stone' | 'brick') => i.cementPerM3 * rates.cement + i.sandPerM3 * rates.sand + i.stonePerM3 * coarse(a);
  const leanRate = LEAN.cement * rates.cement + LEAN.sand * rates.local_sand + LEAN.coarse * rates.brick_chips;
  const pileMaterials = q.pileMix * mixRate('stone') * waste + q.pileSteel * rates.steel * steelWaste;
  const skipPiles = i.pileLabourIncluded && !pileRateMissing && i.pileCount > 0;
  const labourNotRepeated = skipPiles ? pileMaterials * (i.labourPct / 100) : 0;
  // A task with its own rate replaces the general rate for that task's materials only.
  const tasks = {
    concrete: (q.frameMix * mixRate(q.aggregates.frame) + q.lean * leanRate) * waste + (q.net.steel - q.pileSteel) * rates.steel * steelWaste,
    brick: (((v.wall + v.parapet) * bricksPerM3(i) + v.soling * SOLING_BRICKS) * rates.bricks
      + v.mortar * (i.mortarCement * rates.cement + i.mortarSand * rates.local_sand)) * waste,
    plaster: q.plaster * (i.plasterCement * rates.cement + i.plasterSand * rates.local_sand) * waste,
    tile: byMaterial.tiles,
  };
  const taskRates = {
    concrete: i.labourConcrete ?? null, brick: i.labourBrick ?? null, plaster: i.labourPlaster ?? null, tile: i.labourTile ?? null,
  } as Record<keyof typeof tasks, number | null>;
  const labourByTask = (Object.keys(tasks) as (keyof typeof tasks)[]).map((task) => {
    const pct = taskRates[task] ?? i.labourPct as number;
    return { task, materials: tasks[task], pct, own: taskRates[task] !== null, cost: tasks[task] * (pct / 100) };
  });
  const ownRates = labourByTask.reduce((a, t) => a + t.materials * ((t.pct - i.labourPct) / 100), 0);
  const labour = materials * (i.labourPct / 100) - labourNotRepeated + ownRates;
  const works = otherWorks(i, v);
  // Without a piling rate, this is only a subtotal. The screens and files never call it a total.
  const total = materials + labour + pilingWork + works.total;
  // Interior work: tiles with their labour, paint, doors and windows, plumbing and electrical work.
  const interior = byMaterial.tiles * (1 + (taskRates.tile ?? i.labourPct) / 100) + works.interior;
  // Pile materials, the labour on them unless the piling rate already pays it, the piling work, and breaking the pile
  // heads and testing the piles (priced as finished work). Part of the total.
  const pileWork = works.rows.filter((w) => w.id === 'pileHead' || w.id === 'integrity' || w.id === 'loadTest').reduce((a, w) => a + w.cost, 0);
  const piles = pileMaterials + (skipPiles ? 0 : pileMaterials * (i.labourPct / 100)) + pilingWork + pileWork;
  return { rates, byMaterial, materials, labour, labourNotRepeated, pilingWork, pileWork, pileRateMissing, total, piles, works,
    interior, shell: total - interior, labourByTask, perSqft: sqft > 0 ? total / sqft : 0,
    /** Cost for each sq ft of usable area, if the carpet area is known. */
    perCarpetSqft: i.carpetArea && homeArea(i) > 0 ? total / ((i.carpetArea * homeArea(i)) / i.unitArea) : null };
}

/**
 * True if two sets of inputs can be compared fairly on cost. A missing piling rate
 * counts as 0, so a design without one would look cheaper than it really is. If both
 * rates are missing, the piles must be the same, so the unknown cost cancels out.
 */
export function canCompareCost(a: Inputs, b: Inputs): boolean {
  const missing = (i: Inputs) => i.pileCount > 0
    && ((i.pileType === 'precast' ? i.ratePrecastPile : i.rateBoredPile) ?? null) === null;
  if (!missing(a) && !missing(b)) return true;
  return missing(a) && missing(b) && a.pileType === b.pileType
    && a.pileCount === b.pileCount && a.pileLength === b.pileLength && a.pileDia === b.pileDia && a.pileShape === b.pileShape
    && a.pileLabourIncluded === b.pileLabourIncluded;
}

export function calculateLabour(i: Inputs, v: Volumes) {
  const tasks: [TaskId, number, number, number][] = [
    ['piling', i.pileCount, i.crewPiling, i.outPiling],
    ['concrete', v.concreteTotal - v.concrete.pile, i.crewConcrete, i.outConcrete],
    ['brick', v.wall + v.parapet, i.crewBrick, i.outBrick],
    ['plaster', v.plasterArea + v.ceilingArea * CEILING_SHARE, i.crewPlaster, i.outPlaster],
    ['tile', v.tileArea + v.wallTileArea, i.crewTile, i.outTile],
  ];
  // Without piles (no soil report yet) there is no piling row at all.
  const rows = tasks.filter(([task, quantity]) => task !== 'piling' || quantity > 0).map(([task, quantity, crew, output]) => {
    const days = quantity > 0 ? ceil(quantity / output) : 0;
    return { task, quantity, crew, output, days, personDays: days * crew };
  });
  const totalDays = rows.reduce((a, r) => a + r.days, 0);
  // Each task can start before the last one ends, by a share of the shorter one. Nothing overlaps with piling.
  const active = rows.filter((r) => r.days > 0);
  const saved = active.reduce((a, r, n) => (n === 0 || active[n - 1].task === 'piling' ? a
    : a + Math.floor(Math.min(r.days, active[n - 1].days) * ((i.overlapPct ?? 0) / 100))), 0);
  return {
    rows,
    /** Days of work, one task after another. */
    totalDays,
    /** Days from start to finish, with the overlap. */
    elapsedDays: totalDays - saved,
    totalPersonDays: rows.reduce((a, r) => a + r.personDays, 0),
  };
}

/** Working days to calendar days, with one weekly day off. */
export const workingToCalendarDays = (days: number) => ceil((days * 7) / 6);

export type ScheduleWarning =
  | { code: 'outputTooHigh'; task: TaskId; perWorker: number; limit: number }
  | { code: 'tooShort' | 'tooLong'; days: number };

export function scheduleWarnings(labour: ReturnType<typeof calculateLabour>): ScheduleWarning[] {
  const out: ScheduleWarning[] = [];
  for (const r of labour.rows) {
    const limit = MAX_OUTPUT_PER_WORKER[r.task];
    if (r.days > 0 && r.output / r.crew > limit) {
      out.push({ code: 'outputTooHigh', task: r.task, perWorker: r.output / r.crew, limit });
    }
  }
  if (labour.elapsedDays < MIN_REALISTIC_DAYS) out.push({ code: 'tooShort', days: labour.elapsedDays });
  // Overlap never hides a long job, so this uses all the days of work.
  if (labour.totalDays > MAX_REALISTIC_DAYS) out.push({ code: 'tooLong', days: labour.totalDays });
  return out;
}

export type SoilWarning = 'erratic' | 'smallPlot' | 'smallPlotGuess' | 'shallowBoring' | 'doesNotFit';

/** Borehole depths always come from a soil report. Without one, pass null: nothing is assumed. */
export function soilGuidance(i: Inputs, depths: number[] | null = null) {
  const size = i.floors >= LARGE_BUILDING_FLOORS ? 'large' : 'small';
  const spacing = BORING_SPACING[size];
  const footprintSqft = calculateAreas(i).floor;
  const plotKnown = i.plotKatha !== null && i.plotKatha !== undefined;
  // Until the plot size is known, judge by the building footprint: the plot cannot be smaller.
  const katha = plotKnown ? i.plotKatha : footprintSqft / SQFT_PER_KATHA;
  const coverage = plotKnown ? (footprintSqft / (i.plotKatha * SQFT_PER_KATHA)) * 100 : null;
  const warnings: SoilWarning[] = [];
  if (i.soilVariability === 'erratic') warnings.push('erratic');
  if (katha <= SMALL_PLOT_KATHA) warnings.push(plotKnown ? 'smallPlot' : 'smallPlotGuess');
  if (depths?.length && Math.min(...depths) <= i.pileLength) warnings.push('shallowBoring');
  if (coverage !== null && coverage > 100) warnings.push('doesNotFit');
  return { size, spacing, recommended: spacing[i.soilVariability] ?? null, coverage, warnings };
}

export function calculateEstimate(inputs: Inputs) {
  const volumes = calculateVolumes(inputs);
  const quantities = calculateQuantities(inputs, volumes);
  const cost = calculateCost(inputs, quantities, volumes);
  const labour = calculateLabour(inputs, volumes);
  return { volumes, quantities, cost, labour };
}
export type Result = ReturnType<typeof calculateEstimate>;

/** Which part of the building a cost is for. */
export type CostPart = 'building' | 'floor' | 'flat' | 'addFloors';

/**
 * The cost of one part of the building, with the materials it needs.
 * - floor: one floor above the foundation. Every floor is built the same, so any floor costs the same. Ground work and
 *   work done once for the building (grade beams, ground-floor slab, parapet, lift, tanks, boundary wall) is left out.
 * - flat: the whole building shared equally between all flats, with its share of the piles and pile caps.
 * - addFloors: the floors above the ones already built, without piles or pile caps (they are already there).
 * `inputs.floors` is always the number of floors when the work is finished.
 */
export function partEstimate(i: Inputs, part: Exclude<CostPart, 'building'>, built = 0) {
  if (part === 'flat' || part === 'floor') {
    // The whole building, piles and foundation included, shared equally: between all flats, or between the floors.
    // So one floor always costs the same as its flats together.
    // A flat's share follows its floor area, so a parking ground floor is paid for by the flats, and flats of another
    // size on the ground floor take their own share.
    const r = calculateEstimate(i);
    const n = part === 'flat' ? Math.max(1, homeArea(i) / i.unitArea) : Math.max(1, i.floors);
    const share = (a: Amounts) => Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v / n])) as Amounts;
    // One floor built on its own, without the piles, foundation and ground floor work: the lowest floor, the
    // largest columns.
    const bare = part === 'floor'
      ? calculateEstimate({ ...i, floors: 1, pileCount: 0, capConcrete: 0, noGround: true, buildingFloors: i.floors, firstFloor: 0 }).cost.total : null;
    return {
      part, floors: part === 'floor' ? 1 : 0, sqft: (i.unitArea as number) * (part === 'flat' ? 1 : i.units), quantities: share(r.quantities.total), byMaterial: share(r.cost.byMaterial),
      materials: r.cost.materials / n, labour: r.cost.labour / n, pilingWork: r.cost.pilingWork / n, works: r.cost.works.total / n, total: r.cost.total / n,
      pileRateMissing: r.cost.pileRateMissing, days: null as number | null, bare,
    };
  }
  const floors = Math.max(0, i.floors - built);
  // The floors above those built, with their own (smaller) columns.
  const r = calculateEstimate({ ...i, floors, pileCount: 0, capConcrete: 0, noGround: true, buildingFloors: i.floors, firstFloor: built });
  return {
    part, floors, sqft: r.volumes.area.sqft, quantities: r.quantities.total, byMaterial: r.cost.byMaterial,
    materials: r.cost.materials, labour: r.cost.labour, pilingWork: 0, works: r.cost.works.total, total: r.cost.total, pileRateMissing: false,
    days: floors > 0 ? r.labour.elapsedDays : 0, bare: null as number | null,
  };
}

/** Makes the list of depths as long as the number of boreholes. */
export function syncDepths<T>(depths: T[], count: number | null): T[] {
  if (count === null || !Number.isInteger(count) || count < 1 || count > 20) return depths;
  return Array.from({ length: count }, (_, n) => depths[n] ?? depths.at(-1)!);
}
