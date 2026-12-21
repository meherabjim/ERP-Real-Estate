/**
 * Estimate calculations. Pure functions only: no UI, no storage.
 *
 * Volumes are net (no waste). Waste is added once, when volumes become materials.
 * Cement and bricks are rounded up, because they are bought whole, and their cost
 * uses the rounded quantity, so quantity × rate always matches the cost shown.
 */
import { beamDetail, coreM3, FRAME, groundSlabSteel, slabDetail, stairM3 } from './bars';
import { concreteLiftWalls, concreteStairs, coreWallThickness, liftCount } from './highRise';
import { builtArea, columnGrid, columnStages, footingDepthOf, foundation, LEAN } from './piling';
import { LAND_UNIT_SQFT, landSqft, SQFT_PER_KATHA } from './land';
import { isSimple, jobSqft, roomOpenings, roomPlan } from './room';
import { contingencyRow, hasLift, isOn, LIFT_FLOORS, LITRES_PER_PERSON, otherWorks, PEOPLE_PER_FLAT, stairFlights } from './works';

export { LIFT_FLOORS };

/** Checked inputs. Values are read by name, so the list of inputs can grow. */
export type Inputs = Record<string, any>;
/**
 * `sand` is coarse (Sylhet) sand for concrete. `local_sand` is fine local sand for mortar, plaster and lean concrete.
 * `stone` is stone chips and `brick_chips` broken brick (khoa).
 */
export type MaterialId = 'cement' | 'sand' | 'local_sand' | 'stone' | 'brick_chips' | 'steel' | 'bricks' | 'tiles';
export const MATERIAL_IDS: MaterialId[] = ['cement', 'sand', 'local_sand', 'stone', 'brick_chips', 'steel', 'bricks', 'tiles'];

/** Lean concrete 1:3:6 (piling.ts, so the piling table can use it too). */
export { LEAN };
/**
 * From this many floors the frame is cast with stone chips. Below it, brick chips are allowed. Piles always use stone
 * (they are cast under water and need the strength), lean concrete always uses brick chips. The whole frame uses one
 * kind, because stone columns with brick-chip beams crack where they meet. Assumed [VERIFY with the engineer].
 */
export const STONE_FROM_FLOORS = 5;
/** Bricks in 1 m² of flat brick soling under the ground floor, and its thickness (one brick laid flat). */
export const SOLING_BRICKS = 32;
export const SOLING_THICKNESS = 0.075;
/** A ceiling takes about half the plaster of a wall face (6 mm instead of 12 mm). */
export const CEILING_SHARE = 0.5;
/** Parapet round the roof: height and thickness in metres. */
export const PARAPET = { height: 1, thickness: 0.127 };
/** Wall tiles: m² for each washroom and each kitchen, up to door height. Assumed [VERIFY]. */
export const WALL_TILES = { washroom: 18, kitchen: 6 };
/**
 * The cement-sand bed under tiles, and a parking floor's plain cement floor, in metres of wet 1:4 mortar: 25 mm under
 * floors, 12 mm behind wall tiles. 1 m3 of wet 1:4 mortar takes about 7.3 bags of cement and 1.02 m3 of sand, and the
 * cement slurry and grout about 0.01 bag a m2 more. Assumed [VERIFY with the contractor].
 */
export const TILE_BED = { floor: 0.025, wall: 0.012, cement: 7.3, sand: 1.02, slurry: 0.01 };
/** Cement (bags) and sand (m3) for the tile beds and plain cement floors. */
export function tileBed(floorM2: number, wallM2: number) {
  const m3 = floorM2 * TILE_BED.floor + wallM2 * TILE_BED.wall;
  return { m3, cement: m3 * TILE_BED.cement + (floorM2 + wallM2) * TILE_BED.slurry, sand: m3 * TILE_BED.sand };
}

export type Aggregate = 'stone' | 'brick';
/** Which coarse aggregate each part uses. */
export function aggregates(i: Inputs): { pile: Aggregate; frame: Aggregate; lean: Aggregate; auto: boolean } {
  const chosen = i.aggregate === 'stone' || i.aggregate === 'brick' ? i.aggregate as Aggregate : null;
  // A part of the building (partEstimate) is built like the whole building.
  return { pile: 'stone', frame: chosen ?? ((i.buildingFloors ?? i.floors) >= STONE_FROM_FLOORS ? 'stone' : 'brick'), lean: 'brick', auto: !chosen };
}
/** 1 + the waste share for a material. Steel has its own, smaller waste. */
export const wasteOf = (i: Inputs, k: MaterialId) => 1 + ((k === 'steel' ? i.wasteSteel ?? i.waste : i.waste) as number) / 100;
export type TaskId = 'piling' | 'concrete' | 'brick' | 'plaster' | 'tile' | 'earth' | 'footing' | 'curing';
type Amounts = Record<MaterialId, number>;

export const SQFT_TO_M2 = 0.09290304;
export { LAND_UNIT_SQFT, landSqft, SQFT_PER_KATHA };
export const SMALL_PLOT_KATHA = 5; // app assumption, used only for a warning
/** Dry mortar volume divided by the wet (set) volume. Assumed [VERIFY]. */
export const DRY_MORTAR = 1.33;

/** BNBC 2020 borehole spacing guidance in metres. */
export const BORING_SPACING: Record<string, Record<string, number>> = {
  small: { uniform: 60, average: 30, erratic: 15 },
  large: { uniform: 45, average: 30, erratic: 15 },
};

/** Output per worker per day above which we ask for a check. Assumed, not from a standard. */
const MAX_OUTPUT_PER_WORKER: Record<TaskId, number> = { piling: 0.5, concrete: 1.5, brick: 1, plaster: 10, tile: 8, earth: 4, footing: 1, curing: Infinity };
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
  // One room: the inside area typed, with its walls round it (builtArea).
  const floor = i.units * builtArea(i);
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
  // With one floor the ground floor is the only floor. Until 2026-12-17 its flats were then always the flats per floor,
  // while 2 floors used the ground floor's own number: with fewer flats below, a second floor made the ground floor's
  // walls (and a strip footing under them) smaller, so the building cheaper. Now one floor uses it too (the owner's
  // decision); left empty it is the flats per floor, as before.
  return use === 'parking' ? 0 : use === 'house' ? 1 : Math.max(1, Math.round(Number(i.groundUnits ?? i.units) || i.units));
};
/** Homes in the building: the flats on the floors above the ground floor and the ground floor's homes. */
export const homeCount = (i: Inputs) => (hasGroundStorey(i) ? i.units * (i.floors - 1) + groundHomes(i) : i.units * i.floors);
/** Floor area of the homes, in sq ft. A parking floor has none; flats or a house on the ground floor use the whole floor. */
export const homeArea = (i: Inputs) => {
  const floor = i.units * builtArea(i);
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
  // Rooms (combined round): each room's doors, windows and shop shutter as entered (room.ts roomOpenings), all in its
  // outer walls; by default one door of 0.9 × 2.1 m and two windows of 1.2 × 1.2 m, a shop a shutter and no window.
  const room = roomPlan(i);
  if (room) return roomOpenings(i, room).area;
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

/**
 * Grade beam size: at least 250 × 450 mm, and never smaller than the floor beams. They run only along the column lines
 * of the grid (the floors above also have secondary beams), so they are never longer than the floor beams.
 */
export const gradeBeamSize = (i: Inputs) => {
  const g = columnGrid(i);
  const lines = g.columnsY * g.lengthM + g.columnsX * g.widthM;
  return {
    width: Math.max(FRAME.gradeBeam.width, i.beamWidth ?? 0), depth: Math.max(FRAME.gradeBeam.depth, i.beamDepth ?? 0),
    length: Number.isFinite(lines) && lines > 0 ? Math.min(i.beamLength, lines) : i.beamLength,
  };
};

/**
 * A small job built with load-bearing brick walls instead of a frame (step 6 of the plan): on "auto" when the whole
 * building is at most 2 floors and its floor at most 400 sq ft and no foundation type was chosen; or as the user chose
 * (`structure` 'loadBearing' or 'frame'). [VERIFY with an engineer: both limits are settings to check.]
 */
export const SMALL_JOB = { sqft: 400, floors: 2 };
export function isLoadBearing(i: Inputs): boolean {
  const s = String(i.structure ?? 'auto');
  if (s === 'loadBearing') return true;
  if (s === 'frame') return false;
  const floors = Number(i.buildingFloors ?? i.floors) || 0;
  // On 2 floors piles are an option, off unless "Include piling cost" is 'yes' (2026-12-20): then it is a frame on piles.
  if (floors === SMALL_JOB.floors && i.withPiling === 'yes') return false;
  return String(i.foundationType ?? 'auto') === 'auto' && floors <= SMALL_JOB.floors && jobSqft(i) <= SMALL_JOB.sqft;
}
/** A load-bearing building has no columns, beams, pile caps, footings or piles: the walls carry the roof. */
export const LOAD_BEARING_PATCH: Inputs = { columnCount: 0, beamLength: 0, capConcrete: 0, pileCount: 0, wallUnderBeam: null };
/**
 * The stepped brick strip footing under load-bearing walls and the RCC band on them [VERIFY with an engineer]:
 * the footing is dug 0.9 m deep; its brickwork is 0.6 m high and on average twice the wall's thickness wide, on 75 mm
 * of lean concrete 150 mm wider; the trench is 300 mm wider than the brickwork. One 150 mm deep RCC band as wide as the
 * wall on every floor, with 4 bars of 10 mm and 8 mm rings at 150 mm, about 4.3 kg a metre.
 */
export const STRIP = { dig: 0.9, brickHeight: 0.6, widthPerThickness: 2, leanWider: 0.15, trenchWider: 0.3, band: 0.15, bandKgPerM: 4.3 };
/**
 * The bars in the band and the lintels (combined round, phase 3 item 7: the bar size is shown): 4 bars of 10 mm
 * (4 × 0.617 kg/m) and 8 mm rings at 150 mm, the rest of the 4.3 kg a metre.
 */
export const BAND_BARS = { mainMm: 10, mainBars: 4, ringMm: 8, ringAt: 0.15 };
export const bandMainKgPerM = BAND_BARS.mainBars * (BAND_BARS.mainMm ** 2) / 162;

/**
 * Lintels over the doors, windows and shutters (combined round, 2026-12-21: always counted) [VERIFY with an engineer]:
 * RCC as wide as the wall and 150 mm deep, resting 150 mm on the wall at each end, with about 4.3 kg of bars a metre
 * (4 bars of 10 mm and 8 mm rings, as the band). Where the openings' widths are not known (flats, from their area), the
 * lintels' length is the openings' area over an average opening height of 1.5 m, with a quarter added for the ends.
 */
export const LINTEL = { depth: 0.15, bearing: 0.15, kgPerM: 4.3, averageHeight: 1.5, endsShare: 0.25 };
/** The damp-proof course: 25 mm of concrete on the ground floor's walls (combined round) [VERIFY with an engineer]. */
export const DPC = { thickness: 0.025 };
/** A tin roof reaches 0.3 m past the walls all round [VERIFY]. */
export const TIN_EAVES = 0.3;

export { isSimple };
export const tinRoof = (i: Inputs) => isSimple(i) && i.roofType === 'tin';

/** Lintel length of all the openings on one floor, m. */
function lintelLength(i: Inputs, openings: number): number {
  const room = roomPlan(i);
  const L = LINTEL;
  if (room) {
    const o = roomOpenings(i, room);
    const each = (w: number) => (w > 0 ? w + 2 * L.bearing : 0);
    return room.count * ((o.doors) * each(o.widths.door) + o.windows * each(o.widths.window) + (o.shutterWidth > 0 ? each(o.shutterWidth) : 0));
  }
  return (openings / L.averageHeight) * (1 + L.endsShare);
}

interface StoreyWalls {
  length: number; gross: number; openings: number; net: number;
  /** The average thickness of the wall left after the openings (outer and inner walls by their own faces). */
  thickness: number;
  /** m³ of solid wall a metre high, and m³ of the doors and windows, each at the thickness of the wall it is in. */
  solid: number; openingM3: number;
  /**
   * m³ of the outer walls counted where the outer beams are: with no wall under beams entered, the bricks go up to the
   * slab, but the outer walls are always under the outer beams, whose concrete is counted too. Used for the load only.
   */
  inBeams: number;
  /** The lintels over this floor's openings: their length, m, and concrete, m³ (they take the place of brickwork). */
  lintel: number; lintelM3: number;
}

/**
 * The openings that are in the outer walls when they are assumed from the rooms: the windows (living, bedrooms,
 * kitchen), the washroom ventilators and the balcony doors. The main door and the doors between rooms are inner.
 */
export const outerOpeningsFromRooms = (i: Inputs): number => {
  const s = OPENING_SIZES;
  if (i.buildingType === 'room') return openingsFromRooms(i);
  return i.units * (s.living + i.bedrooms * s.bedroomWindow + i.washrooms * s.ventilator + i.kitchens * s.kitchenWindow + i.balconies * s.balconyDoor);
};

/**
 * The brick outer wall on one floor, m: the building's perimeter less the columns that stand in it. Wall lengths leave
 * out the parts inside columns (the wall length's own rule), so the outer walls do too. The columns on the edge of the
 * grid (corners and edges), in proportion when the column count is not the grid's, each take their average side
 * (over the column sizes of all floors).
 */
export function outerWallLength(i: Inputs, perimeter: number): number {
  const g = columnGrid(i);
  const count = Number(i.columnCount) || 0;
  const edge = g.columns > 0 ? (count * (g.corners + g.edges)) / g.columns : 0;
  const stages = columnStages(i);
  const floors = stages.reduce((a, st) => a + st.floors, 0);
  const side = floors > 0 ? stages.reduce((a, st) => a + st.floors * ((st.width + st.depth) / 2), 0) / floors : 0;
  return Math.max(0, perimeter - edge * side);
}

/** Outer wall thickness, m: the input, or the inner wall's for estimates saved before there was one. */
export const outerWall = (i: Inputs) => Number(i.outerWallThickness ?? i.wallThickness) || i.wallThickness;
/**
 * The brick walls of one floor: their length, the wall face, the doors and windows, and the face left after the
 * openings and the parts under the beams. `units` is the number of flats on it, or a parking floor. Another number of
 * flats than the typical floor changes the room walls only: the outer walls stay.
 */
function storeyWalls(i: Inputs, units: number | 'parking', perimeter: number, core = 0): StoreyWalls {
  const room = units === 'parking' ? null : roomPlan(i);
  let length: number;
  let open: number;
  if (units === 'parking') {
    length = PARKING.wall; open = PARKING.openings;
  } else if (room) {
    // Rooms (combined round): the walls on their centre line, all at the outer thickness, and the rooms' own doors,
    // windows and shutters; the stored wall length and the walls a bedroom are not used.
    length = room.centreLine; open = openingsFromRooms(i);
  } else if (units === i.units) {
    length = i.autoWall ? wallFromRooms(i) : i.wallLength; open = openingArea(i);
  } else {
    const rooms = (u: number) => wallFromRooms({ ...i, units: u });
    length = i.autoWall ? rooms(units) : (i.wallLength * (perimeter + rooms(units))) / Math.max(1e-9, perimeter + rooms(i.units));
    open = i.openingArea != null ? (i.openingArea * units) / Math.max(1, i.units) : openingsFromRooms({ ...i, units });
  }
  // Step 5: the outer walls (the building's perimeter less its columns, at most the whole length) at the outer
  // thickness, the rest at the inner one. A parking floor's guard room and toilet are inner walls. [DECIDE] Room walls
  // still use the metres per room; the plan's room-size formula (section 9, point 3) is left for later.
  const outer = units === 'parking' ? 0 : room ? length : Math.min(outerWallLength(i, perimeter), length);
  // The concrete core's walls (bars.ts coreM3) stand where inner brick walls would be (2026-12-20): that length of
  // inner wall is left out, at most all of it.
  length -= Math.min(Math.max(0, core), length - outer);
  const inner = length - outer;
  const thickOut = outerWall(i);
  // A wall stops at the underside of the slab, or of the beam where there is one above it.
  const wallHeight = Math.min(i.wallHeight, i.columnHeight - i.slabThickness);
  const gross = length * wallHeight;
  const openings = Math.min(open, gross);
  // Windows, ventilators and balcony doors are in the outer walls, the other doors in the inner ones. With the
  // architect's total (no split known) the openings are shared by wall length. What does not fit in one goes in the other.
  const outerWanted = units === 'parking' || length <= 0 ? 0
    : i.openingArea == null ? outerOpeningsFromRooms({ ...i, units }) : (openings * outer) / length;
  let outerOpen = Math.min(outerWanted, outer * wallHeight, openings);
  const innerOpen = Math.min(openings - outerOpen, inner * wallHeight);
  outerOpen = openings - innerOpen;
  // Rounding can leave a face of ±1e-14 when the openings fill the wall: such a face is none.
  const outerFace = Math.max(0, outer * wallHeight - outerOpen);
  const innerFace = Math.max(0, inner * wallHeight - innerOpen);
  const thickness = outerFace + innerFace > 1e-9 ? (outerFace * thickOut + innerFace * i.wallThickness) / (outerFace + innerFace)
    : length > 0 ? (outer * thickOut + inner * i.wallThickness) / length : i.wallThickness;
  const beamOverlap = Math.max(0, wallHeight - (i.columnHeight - i.beamDepth));
  // A beam narrower than the wall fills only part of the wall's thickness.
  const beamShare = Math.min(1, i.beamWidth / thickness);
  const underBeams = Math.min(Math.min(i.wallUnderBeam ?? 0, length, i.beamLength) * beamOverlap * beamShare, gross - openings);
  const inBeams = i.wallUnderBeam == null ? Math.min(outer, i.beamLength) * beamOverlap * Math.min(thickOut, i.beamWidth) : 0;
  // The lintels over the openings (always counted, combined round), in place of that brickwork.
  const lintel = openings > 0 ? lintelLength(i, openings) : 0;
  const lintelFace = Math.min(lintel * LINTEL.depth, Math.max(0, gross - openings - underBeams));
  // Only the lintel that fits in the wall left is counted, its bars and forms too (combined round, 2026-12-21).
  return { length, gross, openings, net: gross - openings - underBeams - lintelFace, thickness,
    solid: outer * thickOut + inner * i.wallThickness, openingM3: outerOpen * thickOut + innerOpen * i.wallThickness, inBeams,
    lintel: lintelFace / LINTEL.depth, lintelM3: lintelFace * thickness };
}

export function calculateVolumes(i: Inputs) {
  const area = calculateAreas(i);
  // Ground work (grade beams, ground-floor slab, parapet and the rest) is left out when only floors are added.
  const ground = !i.noGround;
  const footprint = area.floor * SQFT_TO_M2;
  const grid = columnGrid(i);
  // A tin roof (simple mode, phase 4): no roof slab, ceiling or parapet; the sheets on their frame are a work of their own.
  const tin = tinRoof(i);
  const slabArea = Math.max(0, area.m2 - (tin ? footprint : 0));
  const perimeter = 2 * (grid.lengthM + grid.widthM);
  const gb = gradeBeamSize(i);
  // Load-bearing walls (step 6): no grade beams; a strip footing under the walls and an RCC band on them instead.
  const loadBearing = isLoadBearing(i);
  // Smaller columns on upper floors (piling.ts, columnStages).
  const stages = columnStages(i);
  // The lifts (highRise.ts liftCount), for the whole building's homes and floor, and the core wall thickness.
  const whole = { ...i, floors: i.buildingFloors ?? i.floors };
  const lifts = liftCount(hasLift(i), i, homeCount(whole), whole.floors * i.units * builtArea(i) * SQFT_TO_M2);
  const coreWall = coreWallThickness(i, FRAME.lift.wall);
  // One shared core a floor (bars.ts coreM3): the lift bank, and in a high-rise building the stairs against it.
  // Which shafts are concrete is the engineer's choice (highRise.ts concreteLiftWalls, concreteStairs; defaults as before).
  const core = coreM3(i.columnHeight, i.buildingFloors ?? i.floors, coreWall, concreteLiftWalls(i) ? lifts : 0, concreteStairs(i));
  const concrete = {
    pile: pileVolume(i.pileCount, i.pileDia, i.pileLength, i.pileShape),
    cap: i.capConcrete as number,
    gradeBeam: ground && !loadBearing ? boxVolume(1, gb.length, gb.width, gb.depth) : 0,
    // Load-bearing walls (a small job): brick soling and plain cement concrete, no bars (plan 14.5).
    groundSlab: ground ? footprint * (loadBearing ? CC_FLOOR : FRAME.groundSlab.thickness) : 0,
    // The slab covers the whole floor, so the parts of columns and beams inside it are left out.
    // Beam length is measured between column faces, so beams and columns do not overlap either.
    column: stages.reduce((a, s) => a + boxVolume(i.columnCount * s.floors, s.width, s.depth, i.columnHeight - i.slabThickness), 0),
    beam: boxVolume(i.floors, i.beamLength, i.beamWidth, Math.max(0, i.beamDepth - i.slabThickness)),
    slab: slabVolume(slabArea, i.slabThickness),
    // Flights by the stair rule (works.ts stairFlights): none for 1 floor unless asked, plus the stair to the roof.
    stair: stairFlights(i) * stairM3(i.columnHeight),
    // A part of the building (partEstimate) keeps the lift walls of the whole building's floors. One shaft a lift, in one
    // bank; in a high-rise building (highRise.ts) thicker core walls, and core walls round every stair too.
    liftWall: i.floors * core.m3,
    /** The RCC band on load-bearing walls (step 6), set with the walls below. */
    band: 0,
  };
  /** Lean concrete under the grade beams and the ground-floor slab (the caps have their own, in the foundation). */
  let lean = ground && !loadBearing ? (gb.width + 0.15) * LEAN.thickness * gb.length + footprint * LEAN.thickness : 0;
  const parapet = ground && !tin ? perimeter * PARAPET.height * PARAPET.thickness : 0;
  // The walls of a typical floor, and of the ground floor when it is used differently (parking, a house, or another
  // number of flats).
  const typical = storeyWalls(i, i.units, perimeter, core.length);
  const groundStorey = hasGroundStorey(i);
  const use = groundUse(i);
  const low = groundStorey && !(use === 'flats' && groundHomes(i) === i.units)
    ? storeyWalls(i, use === 'parking' ? 'parking' : use === 'house' ? i.units : groundHomes(i), perimeter, core.length) : null;
  const upper = i.floors - (low ? 1 : 0);
  const storeys = (f: (w: StoreyWalls) => number) => upper * f(typical) + (low ? f(low) : 0);
  // The RCC band on load-bearing walls: on every floor, as wide as the wall, so it takes the place of that brickwork.
  const bandM3 = loadBearing ? storeys((w) => w.solid) * STRIP.band : 0;
  const bandLength = loadBearing ? storeys((w) => w.length) : 0;
  // Floor by floor (2026-12-21, found by the random check): a band takes the place of its own floor's brickwork only.
  // Where openings and lintels fill a floor's wall, its band has no brick to replace and never takes another floor's.
  const wall = storeys((w) => Math.max(0, w.net * w.thickness - (loadBearing ? w.solid * STRIP.band : 0)));
  const lintelLength = storeys((w) => w.lintel);
  const lintelM3 = storeys((w) => w.lintelM3);
  // The strip footing under the ground floor's walls: brickwork, its lean concrete and the trench.
  const base = low ?? typical;
  const strip = loadBearing && ground ? {
    length: base.length,
    brick: STRIP.widthPerThickness * base.solid * STRIP.brickHeight,
    lean: (STRIP.widthPerThickness * base.solid + STRIP.leanWider * base.length) * LEAN.thickness,
    trench: (STRIP.widthPerThickness * base.solid + STRIP.trenchWider * base.length) * STRIP.dig,
  } : null;
  if (strip) lean += strip.lean;
  // The band and the lintels are one part: RCC in the walls.
  concrete.band = bandM3 + lintelM3;
  /** Volume in m3 that would be counted twice, or is not wall, without these corrections. */
  const removed = {
    beam: boxVolume(i.floors, i.beamLength, i.beamWidth, Math.min(i.beamDepth, i.slabThickness)),
    column: stages.reduce((a, s) => a + boxVolume(i.columnCount * s.floors, s.width, s.depth, i.slabThickness), 0),
    wall: storeys((w) => w.solid) * i.wallHeight - wall,
    /** The doors and windows, part of `wall` above. */
    openings: storeys((w) => w.openingM3),
  };
  // Washrooms and kitchens: in every flat, and in a parking floor's toilet.
  const wetRoom = (i.washrooms ?? 0) + (i.kitchens ?? 0);
  const wetTiles = (i.washrooms ?? 0) * WALL_TILES.washroom + (i.kitchens ?? 0) * WALL_TILES.kitchen;
  const lowUnits = !low ? 0 : use === 'parking' ? 0 : use === 'house' ? i.units : groundHomes(i);
  const flatsBuilt = upper * i.units + lowUnits;
  const parkingFloor = Boolean(low) && use === 'parking';
  // Tiles are their own tick (step 5), no longer under the finishes.
  const tiles = isOn(i, 'withTiles');
  const caps = foundation(i).caps;
  const capDepth = caps ? Math.max(...caps.groups.map((g) => g.h)) : 0;
  // Footings sit 1.5 m down, or deeper when the soil needs it; pile caps as deep as they are.
  const digDepth = caps?.footing ? footingDepthOf(i) : capDepth;
  // Every concrete face cast against a form: column sides, beam sides and soffits, slab soffits, stairs, lift walls,
  // grade beam sides and the sides of the caps.
  const formwork = stages.reduce((a, s) => a + 2 * (s.width + s.depth) * s.floors, 0) * (i.columnHeight - i.slabThickness) * i.columnCount
    + (2 * Math.max(0, i.beamDepth - i.slabThickness) + i.beamWidth) * i.beamLength * i.floors
    + Math.max(0, slabArea - i.beamWidth * i.beamLength * i.floors)
    + stairFlights(i) * 12 * (stairM3(i.columnHeight) / 2.3)
    + (concrete.liftWall > 0 ? (2 * concrete.liftWall) / coreWall : 0)
    + (ground && !loadBearing ? 2 * gb.depth * gb.length : 0)
    // The band's two sides.
    + 2 * STRIP.band * bandLength
    // The lintels' soffit and two sides.
    + lintelM3 / LINTEL.depth + 2 * LINTEL.depth * lintelLength
    // A raft has one edge all round; caps are squares of the same plan area: 4 sides × depth, for each column.
    + (ground && concrete.cap > 0 && caps?.raft ? 2 * (caps.groups[0].a + caps.groups[0].b) * caps.groups[0].h
      // Combined footings: each long footing's own edge.
      : ground && concrete.cap > 0 && caps?.combined ? caps.groups.reduce((a, g) => a + g.caps * 2 * (g.a + g.b) * g.h, 0)
      : ground && concrete.cap > 0 && capDepth > 0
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
    /** Of `wall`, the outer walls' part where the outer beams are (StoreyWalls.inBeams), for the load only. */
    wallInBeams: Math.min(wall, storeys((w) => w.inBeams)),
    parapet,
    /** The strip footing under load-bearing walls (step 6), null otherwise; and the RCC band's length. */
    strip,
    bandLength,
    /** The lintels over the openings on all floors: length, m, and concrete, m³ (in concrete.band). */
    lintelLength, lintelM3,
    /** Slab area, m²: every floor, less the roof when it is tin. */
    slabArea,
    /** A tin roof's area, m² (TIN_EAVES past the walls all round), 0 with a concrete roof. */
    tinRoofArea: ground && tin ? (grid.lengthM + 2 * TIN_EAVES) * (grid.widthM + 2 * TIN_EAVES) : 0,
    /** The damp-proof course on the ground floor's walls, m² (length × thickness), when it is on. */
    dpcArea: ground && isOn(i, 'withDpc') ? (low ?? typical).solid : 0,
    /** Of the strip footing's brickwork, the mortar, m³ (part of `mortar`). */
    stripMortar: (strip?.brick ?? 0) * i.mortarRatio / DRY_MORTAR,
    /** A shop's rolling shutters, sq ft (priced as a work, not as a door). */
    shutterSqft: (() => { const r = roomPlan(i); return r ? roomOpenings(i, r).shutterSqft * i.floors : 0; })(),
    /** Door and window area on a typical floor, and the wall it is cut from. */
    openings: typical.openings,
    wallGross: typical.gross,
    /** Door and window area on all floors. */
    doorArea: storeys((w) => w.openings),
    /** Homes, and washrooms and kitchens with fittings, in the whole building. */
    homes: homeCount(i),
    /** The lifts (highRise.ts) and the thickness of their walls, m (the core's in a high-rise building). */
    lifts,
    coreWall,
    wetRooms: flatsBuilt * wetRoom + (parkingFloor ? PARKING.washrooms : 0),
    /** The ground floor's use, when it differs from the floors above. */
    ground: low ? { use, homes: groundHomes(i) } : null,
    /**
     * Brickwork of one typical floor, and of the ground floor when it is used differently (null otherwise), m³, without
     * the parapet: the floor-wise table shares the walls and plaster by these (2026-12-21).
     */
    storeyWalls: { typical: typical.net * typical.thickness, ground: low ? low.net * low.thickness : null },
    // The mortar ratio is dry mortar. Cement and sand per m3 are for wet mortar, which is what fills the joints:
    // 0.30 dry is 0.226 wet, the space left by 402 bricks of 241 x 114 x 70 mm with 10 mm joints.
    mortar: (wall + parapet + (strip?.brick ?? 0)) * i.mortarRatio / DRY_MORTAR,
    // The sides of a beam above a wall are plastered too, so only openings are deducted. The parapet on both faces.
    // Tiled washroom and kitchen walls get the tile bed instead of plaster (step 5: tiles replace plaster, not add).
    plasterArea: Math.max(0, storeys((w) => w.gross - w.openings) * i.plasterFaces + (ground ? 2 * perimeter * PARAPET.height : 0)
      - (tiles ? flatsBuilt * wetTiles + (parkingFloor ? PARKING.washrooms * WALL_TILES.washroom : 0) : 0)),
    /** Every ceiling, plastered thinner than a wall. */
    ceilingArea: slabArea,
    // A parking floor gets a plain cement floor, not tiles [VERIFY].
    tileArea: tiles ? area.m2 - (parkingFloor ? footprint : 0) : 0,
    wallTileArea: !tiles ? 0 : flatsBuilt * wetTiles + (parkingFloor ? PARKING.washrooms * WALL_TILES.washroom : 0),
    /** Plain cement (net finish) floors: every floor without tiles, and a parking floor with them (step 5). */
    cementFloorArea: !tiles ? area.m2 : parkingFloor ? footprint : 0,
    soling: ground ? footprint : 0,
    // Sand under the ground floor. The floor is raised by fillDepth; the ground-floor slab, its lean concrete and the
    // brick soling take the top of that height, and the grade beams their own part, so only the rest is sand.
    fill: ground ? fillVolume(i, footprint, gb, loadBearing ? CC_LAYERS : FLOOR_LAYERS) : 0,
    // As deep as the pile caps, and at least 1 m in all for the grade beams.
    // Footings: a pit for each, 300 mm wider all round, plus the top 450 mm everywhere for the grade beams and soling;
    // never less than the 1 m dug everywhere without a foundation.
    // Load-bearing walls: the trench for the strip footing, and 300 mm over the floor for the soling and the floor.
    // Load-bearing walls: only the trench along the walls at the footing's depth (combined round, 2026-12-21).
    excavation: !ground ? 0 : strip ? strip.trench : caps?.footing && concrete.cap > 0
      ? Math.max(footprint * (0.85 + 0.15), caps.groups.reduce((s, g) => s + g.caps * (g.a + 0.6) * (g.b + 0.6) * (digDepth + 0.15), 0) + footprint * 0.45)
      // A pile raft reaches past the outer columns, so its pit is the raft and 300 mm all round.
      : caps?.raft && concrete.cap > 0
        ? Math.max(footprint, caps.groups.reduce((s, g) => s + g.caps * (g.a + 0.6) * (g.b + 0.6), 0)) * (Math.max(digDepth, 0.85) + 0.15)
        : footprint * (Math.max(concrete.cap > 0 ? digDepth : 0, 0.85) + 0.15),
    formwork,
  };
}

export type Volumes = ReturnType<typeof calculateVolumes>;

/** The layers on the sand under the ground floor: slab, lean concrete and brick soling, in metres. */
export const FLOOR_LAYERS = FRAME.groundSlab.thickness + LEAN.thickness + SOLING_THICKNESS;
/** Load-bearing walls: the floor is plain cement concrete on brick soling (plan 14.5) [VERIFY with an engineer]. */
export const CC_FLOOR = 0.075;
export const CC_LAYERS = CC_FLOOR + SOLING_THICKNESS;
export function fillVolume(i: Inputs, footprint: number, gb: { width: number; depth: number; length: number }, layers = FLOOR_LAYERS) {
  const raise = Number(i.fillDepth ?? 0) || 0;
  const sand = raise - layers;
  if (!(sand > 0)) return 0;
  const beams = gb.width * gb.length * Math.max(0, Math.min(gb.depth, raise) - layers);
  return Math.max(0, footprint * sand - beams);
}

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
  const gradeBeam = v.concrete.gradeBeam > 0 ? beamDetail(i, gb.width, gb.depth, gb.length, true) : null;
  const slab = slabDetail(i, v.slabArea, i.slabThickness);
  // No bars in the plain concrete floor of load-bearing walls.
  const ground = v.concrete.groundSlab > 0 && !v.strip ? groundSlabSteel(v.footprint) : null;
  const stairKg = v.concrete.stair * FRAME.stair.steelPerM3;
  const liftKg = v.concrete.liftWall * FRAME.lift.steelPerM3;
  const bandKg = (v.bandLength ?? 0) * STRIP.bandKgPerM + (v.lintelLength ?? 0) * LINTEL.kgPerM;
  const steelKg = (beam?.steelKg ?? 0) + (gradeBeam?.steelKg ?? 0) + (slab?.steelKg ?? 0) + (ground?.steelKg ?? 0) + stairKg + liftKg + bandKg;
  return { beam, gradeBeam, slab, ground, stairKg, liftKg, bandKg, steelKg };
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
  const bed = tileBed(v.tileArea + v.cementFloorArea, v.wallTileArea);
  const net: Amounts = {
    cement: mix * i.cementPerM3 + lean * LEAN.cement + v.mortar * i.mortarCement + plaster * i.plasterCement + bed.cement,
    sand: mix * i.sandPerM3,
    local_sand: lean * LEAN.sand + v.mortar * i.mortarSand + plaster * i.plasterSand + bed.sand,
    stone: pileMix * i.stonePerM3 + (agg.frame === 'stone' ? frameMix * i.stonePerM3 : 0),
    brick_chips: lean * LEAN.coarse + (agg.frame === 'brick' ? frameMix * i.stonePerM3 : 0),
    steel,
    bricks: (v.wall + v.parapet + (v.strip?.brick ?? 0)) * bricksPerM3(i) + v.soling * SOLING_BRICKS,
    tiles: v.tileArea + v.wallTileArea,
  };
  const total = Object.fromEntries(MATERIAL_IDS.map((k) => {
    const gross = net[k] * wasteOf(i, k);
    return [k, k === 'cement' || k === 'bricks' ? ceil(gross) : gross];
  })) as Amounts;
  /** The bricks bought (with waste) for the walls, the parapet and the soling, each on its own (the self-check). */
  const brickWaste = wasteOf(i, 'bricks');
  const brickParts = { wall: v.wall * bricksPerM3(i) * brickWaste, parapet: v.parapet * bricksPerM3(i) * brickWaste, soling: v.soling * SOLING_BRICKS * brickWaste,
    footing: (v.strip?.brick ?? 0) * bricksPerM3(i) * brickWaste };
  return { net, total, foundation: found, frame, aggregates: agg, mix, frameMix, lean, pileMix, pileSteel, plaster, bed, brickParts };
}

/**
 * The bored piling rate is for a 500 mm (20 inch) pile. A wider bore takes a larger rig, more mud and more time, so
 * the rate a metre goes up with the width, and a narrower one costs less [VERIFY with piling contractors' quotes].
 * Without this, many thin piles look cheaper than fewer wide ones only because every metre was priced the same.
 * Precast piles are priced by the metre as entered.
 */
export const BORING_RATE_DIA = 0.508;
export const boringScale = (i: Inputs) => (i.pileType === 'precast' || !(Number(i.pileDia) > 0) ? 1 : Number(i.pileDia) / BORING_RATE_DIA);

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
  const pilingWork = i.pileCount * i.pileLength * (pileRate ?? 0) * boringScale(i);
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
    brick: (((v.wall + v.parapet + (v.strip?.brick ?? 0)) * bricksPerM3(i) + v.soling * SOLING_BRICKS) * rates.bricks
      + v.mortar * (i.mortarCement * rates.cement + i.mortarSand * rates.local_sand)) * waste,
    plaster: q.plaster * (i.plasterCement * rates.cement + i.plasterSand * rates.local_sand) * waste,
    // The tiles and the cement-sand bed under them.
    tile: byMaterial.tiles + (q.bed.cement * rates.cement + q.bed.sand * rates.local_sand) * waste,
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
  const listed = otherWorks(i, v);
  // Pile materials, the labour on them unless the piling rate already pays it, the piling work, and breaking the pile
  // heads and testing the piles (priced as finished work). Part of the total.
  const pileWork = listed.rows.filter((w) => w.id === 'pileHead' || w.id === 'integrity' || w.id === 'loadTest').reduce((a, w) => a + w.cost, 0);
  const piles = pileMaterials + (skipPiles ? 0 : pileMaterials * (i.labourPct / 100)) + pilingWork + pileWork;
  // The contingency on the piles is its own line among the other work, outside the pile cost.
  const extra = contingencyRow(i, piles);
  const works = extra ? { ...listed, rows: [...listed.rows, extra], total: listed.total + extra.cost } : listed;
  // Without a piling rate, this is only a subtotal. The screens and files never call it a total.
  const total = materials + labour + pilingWork + works.total;
  // Interior work: tiles with their labour, paint, doors and windows, plumbing and electrical work.
  const interior = tasks.tile * (1 + (taskRates.tile ?? i.labourPct) / 100) + works.interior;
  return { rates, byMaterial, materials, labour, labourNotRepeated, pilingWork, pileWork, pileRateMissing, total, piles, pileMaterials, works,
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

/**
 * A small load-bearing job, one step after another (combined round, phase 3 item 12): digging the footing trench and
 * filling it back, the brick footing, the walls, the band, lintels and roof cast, the curing before the props come off
 * (curingDays, with a concrete roof), the plaster and the floors. Nothing overlaps, so the days from start to finish are
 * the days in the table. A step that is switched off or has nothing to do is left out.
 */
function loadBearingLabour(i: Inputs, v: Volumes) {
  const strip = v.strip!;
  const earth = isOn(i, 'withEarthwork') ? v.excavation : 0;
  const tasks: [TaskId, number, number, number][] = [
    ['earth', earth, Number(i.crewEarth) || 6, Number(i.outEarth) || 8],
    ['footing', strip.brick, i.crewBrick, i.outBrick],
    ['brick', v.wall + v.parapet, i.crewBrick, i.outBrick],
    ['concrete', v.concreteTotal - v.concrete.pile, i.crewConcrete, i.outConcrete],
    ['plaster', v.plasterArea + v.ceilingArea * CEILING_SHARE, i.crewPlaster, i.outPlaster],
    ['tile', v.tileArea + v.wallTileArea, i.crewTile, i.outTile],
  ];
  const rows = tasks.filter(([, quantity]) => quantity > 0).map(([task, quantity, crew, output]) => {
    const days = ceil(quantity / output);
    return { task, quantity, crew, output, gangs: 1, days, personDays: days * crew };
  });
  // Curing after the roof slab is cast: a wait, no crew.
  const curing = v.concrete.slab > 0 ? Math.max(0, Math.round(Number(i.curingDays ?? 14))) : 0;
  if (curing > 0) {
    const at = rows.findIndex((r) => r.task === 'concrete') + 1;
    rows.splice(at > 0 ? at : rows.length, 0, { task: 'curing', quantity: curing, crew: 0, output: 1, gangs: 1, days: curing, personDays: 0 });
  }
  const spans: Spans = {};
  let end = 0;
  for (const r of rows) { spans[r.task] = { start: end, end: end + r.days }; end += r.days; }
  return { rows, totalDays: end, elapsedDays: end, spans, totalPersonDays: rows.reduce((a, r) => a + r.personDays, 0) };
}

export function calculateLabour(i: Inputs, v: Volumes) {
  if (v.strip) return loadBearingLabour(i, v);
  const tasks: [TaskId, number, number, number][] = [
    ['piling', i.pileCount, i.crewPiling, i.outPiling],
    ['concrete', v.concreteTotal - v.concrete.pile, i.crewConcrete, i.outConcrete],
    ['brick', v.wall + v.parapet, i.crewBrick, i.outBrick],
    ['plaster', v.plasterArea + v.ceilingArea * CEILING_SHARE, i.crewPlaster, i.outPlaster],
    ['tile', v.tileArea + v.wallTileArea, i.crewTile, i.outTile],
  ];
  const floors = Math.max(1, Math.round(i.floors) || 1);
  const gangs = crewsFor(i, v.footprint);
  // Without piles (no soil report yet) there is no piling row at all. A crew entered is one team; a bigger building
  // has more teams of the same size working side by side (gangs), each with the same daily output.
  const rows = tasks.filter(([task, quantity]) => task !== 'piling' || quantity > 0).map(([task, quantity, crew, output]) => {
    const n = gangs[task];
    const days = quantity > 0 ? ceil(quantity / (output * n)) : 0;
    return { task, quantity, crew: crew * n, output: output * n, gangs: n, days, personDays: days * crew * n };
  });
  const totalDays = rows.reduce((a, r) => a + r.days, 0);
  const overlap = (i.overlapPct ?? 0) / 100;
  let elapsed = totalDays;
  // When each task works, in working days from the start (2026-12-21: the phase table shows these, so its days agree
  // with the days of work in the work table).
  let spans: Spans = {};
  if (overlap > 0 && floors >= 2) {
    const f = floorByFloor(rows, floors, overlap, (v.concrete.cap + v.concrete.gradeBeam) / Math.max(1e-9, tasks[1][1]));
    elapsed = Math.min(totalDays, Math.ceil(f.end - 1e-9));
    spans = f.spans;
  } else {
    // One floor: each task can start before the last one ends, by a share of the shorter one. Nothing overlaps with
    // piling. Without overlap the tasks follow one another.
    const active = rows.filter((r) => r.days > 0);
    let end = 0;
    active.forEach((r, n) => {
      const cut = overlap > 0 && n > 0 && active[n - 1].task !== 'piling' ? Math.floor(Math.min(r.days, active[n - 1].days) * overlap) : 0;
      const start = end - cut;
      spans[r.task] = { start, end: start + r.days };
      end = start + r.days;
    });
    elapsed = end;
  }
  return {
    rows,
    /** Days of work, one task after another. */
    totalDays,
    /** Days from start to finish: floor by floor when tasks may overlap. */
    elapsedDays: elapsed,
    /** When each task starts and ends, in working days from the start (the last end is elapsedDays, or about it). */
    spans,
    totalPersonDays: rows.reduce((a, r) => a + r.personDays, 0),
  };
}

/**
 * Teams working side by side on a bigger building [VERIFY with the contractor]: a second piling rig from 150 piles,
 * a second concrete team from 500 m² of floor, and a second team for brickwork, plaster and tiles from 6 floors
 * (they work on different floors at the same time). Never more than 2 of each.
 */
export const CREWS = { pilesPerRig: 150, floorM2PerConcreteTeam: 500, floorsPerFinishTeam: 5, most: 2 };

export function crewsFor(i: Inputs, footprintM2: number): Record<TaskId, number> {
  const c = CREWS;
  const of = (x: number) => Math.min(c.most, Math.max(1, Math.ceil(x - 1e-9)));
  const finish = of((Math.max(1, i.floors) || 1) / c.floorsPerFinishTeam);
  return { piling: of((i.pileCount || 0) / c.pilesPerRig), concrete: of(footprintM2 / c.floorM2PerConcreteTeam), brick: finish, plaster: finish, tile: finish, earth: 1, footing: 1, curing: 1 };
}

/**
 * Floor by floor (line of balance): piling first, then the foundation concrete, then the frame one floor at a time.
 * Brickwork on a floor starts once the slab above it is cast; plaster and tiles follow the task before them floor by
 * floor, starting when that task has done (100 − overlap)% of the floor. Each team moves up one floor at a time and
 * works on one floor at a time. Returns the day the last task ends.
 */
/** When a task starts and ends, in working days from the start. */
export type Spans = Partial<Record<TaskId, { start: number; end: number }>>;

function floorByFloor(rows: { task: TaskId; days: number }[], floors: number, overlap: number, foundationShare: number): { end: number; spans: Spans } {
  const days = (t: TaskId) => rows.find((r) => r.task === t)?.days ?? 0;
  const concrete = days('concrete');
  const foundation = concrete * Math.min(1, Math.max(0, foundationShare));
  const perFloor = (concrete - foundation) / floors;
  const start = days('piling') + foundation;
  const frame = Array.from({ length: floors }, (_, k) => start + (k + 1) * perFloor);
  const spans: Spans = {};
  if (days('piling') > 0) spans.piling = { start: 0, end: days('piling') };
  if (concrete > 0) spans.concrete = { start: days('piling'), end: frame[floors - 1] };
  let ready = frame.map((_, k) => frame[Math.min(k + 1, floors - 1)]);
  let lead = 0; // how long the task before takes on one floor (none after the frame)
  let end = frame[floors - 1];
  for (const t of ['brick', 'plaster', 'tile'] as TaskId[]) {
    const d = days(t) / floors;
    if (!(d > 0)) continue;
    const done: number[] = [];
    for (let k = 0; k < floors; k += 1) done.push(Math.max(k ? done[k - 1] : 0, ready[k] - lead * overlap) + d);
    spans[t] = { start: done[0] - d, end: done[floors - 1] };
    ready = done;
    lead = d;
    end = Math.max(end, done[floors - 1]);
  }
  return { end, spans };
}

/** Working days to calendar days, with one weekly day off. */
export const workingToCalendarDays = (days: number) => ceil((days * 7) / 6);

export type ScheduleWarning =
  | { code: 'outputTooHigh'; task: TaskId; perWorker: number; limit: number }
  | { code: 'tooShort' | 'tooLong'; days: number };

/**
 * Working days after which the time to build looks too long: a year for a small building, and 40 more for each
 * floor above the fifth (a 10-floor building usually takes two to two and a half years) [VERIFY with a contractor].
 */
export const longAfterDays = (floors = 1) => MAX_REALISTIC_DAYS + 40 * Math.max(0, (Number(floors) || 1) - 5);

export function scheduleWarnings(labour: ReturnType<typeof calculateLabour>, floors = 1): ScheduleWarning[] {
  const out: ScheduleWarning[] = [];
  for (const r of labour.rows) {
    const limit = MAX_OUTPUT_PER_WORKER[r.task];
    if (r.days > 0 && r.output / r.crew > limit) {
      out.push({ code: 'outputTooHigh', task: r.task, perWorker: r.output / r.crew, limit });
    }
  }
  // A load-bearing job runs its steps one after another, curing included, so a short time is real, not a crew mistake
  // (combined round, 2026-12-21).
  const sequential = labour.rows.some((x) => x.task === 'earth');
  if (!sequential && labour.elapsedDays < MIN_REALISTIC_DAYS) out.push({ code: 'tooShort', days: labour.elapsedDays });
  // The time from start to finish, floor by floor with the teams the size of the building needs.
  if (labour.elapsedDays > longAfterDays(floors)) out.push({ code: 'tooLong', days: labour.elapsedDays });
  return out;
}

export type SoilWarning = 'erratic' | 'smallPlot' | 'smallPlotGuess' | 'shallowBoring' | 'doesNotFit';

/** Borehole depths always come from a soil report. Without one, pass null: nothing is assumed. */
export function soilGuidance(i: Inputs, depths: number[] | null = null) {
  const size = i.floors >= LARGE_BUILDING_FLOORS ? 'large' : 'small';
  const spacing = BORING_SPACING[size];
  const footprintSqft = calculateAreas(i).floor;
  const land = landSqft(i);
  const plotKnown = land !== null;
  // Until the plot size is known, judge by the building footprint: the plot cannot be smaller.
  const katha = (land ?? footprintSqft) / SQFT_PER_KATHA;
  const coverage = land !== null ? (footprintSqft / land) * 100 : null;
  const warnings: SoilWarning[] = [];
  if (i.soilVariability === 'erratic') warnings.push('erratic');
  if (katha <= SMALL_PLOT_KATHA) warnings.push(plotKnown ? 'smallPlot' : 'smallPlotGuess');
  if (depths?.length && Math.min(...depths) <= i.pileLength) warnings.push('shallowBoring');
  if (coverage !== null && coverage > 100) warnings.push('doesNotFit');
  return { size, spacing, recommended: spacing[i.soilVariability] ?? null, coverage, warnings };
}

export function calculateEstimate(given: Inputs) {
  // A load-bearing building (step 6) has no frame: every part below sees no columns, beams or foundation of its own.
  const inputs = isLoadBearing(given) ? { ...given, ...LOAD_BEARING_PATCH } : given;
  const volumes = calculateVolumes(inputs);
  const quantities = calculateQuantities(inputs, volumes);
  const cost = calculateCost(inputs, quantities, volumes);
  const labour = calculateLabour(inputs, volumes);
  return { volumes, quantities, cost, labour };
}
export type Result = ReturnType<typeof calculateEstimate>;

/** Which part of the building a cost is for. 'start' is a whole building of 1 floor and 1 flat, built first. */
export type CostPart = 'building' | 'start' | 'floor' | 'flat' | 'addFloors';

/** What adding floors needs to know besides the inputs. */
export interface PartOptions {
  /** The floors the existing foundation was designed for; null or left out when it is not known. */
  designedFloors?: number | null;
  /** Flats on the top new floor, when it has fewer than a full floor. */
  lastUnits?: number | null;
}

/**
 * A water tank on the roof holds this many days of water (of WATER_DAYS in all); it is built again on the new roof
 * when floors are added [VERIFY with the engineer].
 */
export const ROOF_TANK_DAYS = 1;

interface Totals { quantities: Amounts; byMaterial: Amounts; materials: number; labour: number; pilingWork: number; works: number; total: number }
const totalsOf = (r: Result): Totals => ({
  quantities: r.quantities.total, byMaterial: r.cost.byMaterial, materials: r.cost.materials, labour: r.cost.labour,
  pilingWork: r.cost.pilingWork, works: r.cost.works.total, total: r.cost.total,
});
/** The sum of totals, each times its weight. */
function mix(parts: [Totals, number][]): Totals {
  const amounts = (key: 'quantities' | 'byMaterial') => Object.fromEntries(MATERIAL_IDS.map((id) => [id, parts.reduce((a, [t, w]) => a + (t[key][id] ?? 0) * w, 0)])) as Amounts;
  const sum = (key: 'materials' | 'labour' | 'pilingWork' | 'works' | 'total') => parts.reduce((a, [t, w]) => a + t[key] * w, 0);
  return { quantities: amounts('quantities'), byMaterial: amounts('byMaterial'), materials: sum('materials'), labour: sum('labour'), pilingWork: sum('pilingWork'), works: sum('works'), total: sum('total') };
}

/** The floors the foundation is designed for (foundationFloors), never fewer than the floors built now. */
const foundationFloorsFor = (i: Inputs) => {
  const f = Number(i.foundationFloors);
  return i.foundationFloors === null || i.foundationFloors === undefined || i.foundationFloors === '' || !(f > 0) ? i.floors : Math.max(Math.round(f), i.floors);
};

/**
 * The cost of one part of the building, with the materials it needs. `inputs.floors` is always the number of floors
 * when the work is finished.
 * - floor: the building without its foundation shared between its floors, plus the foundation shared between the
 *   floors it is designed for (foundationFloors). `bare` is one floor built on its own, without the foundation, the
 *   ground floor and the work done once for the building.
 * - flat: the whole building, foundation included, shared by floor area between all flats, in three parts: the flat's
 *   own floor work, its share of the foundation and its share of the common parts (stairs, lift, roof, ground floor).
 * - addFloors: the floors above those built, without piles or caps (they are already there), with the new roof's
 *   waterproofing and the roof tank built again on the new roof. The top new floor may have fewer flats
 *   (lastUnits): only their area is built, on the whole floor's columns. needsEngineer when the existing foundation
 *   is not known to carry the floors in all.
 */
export function partEstimate(i: Inputs, part: Exclude<CostPart, 'building' | 'start'>, built = 0, o: PartOptions = {}) {
  const none = { bare: null as number | null, foundation: null as number | null, flat: null as { ownWork: number; foundationShare: number; commonShare: number } | null,
    add: null as { stair: number; roof: number; tank: number; lastUnits: number; designedFloors: number | null; needsEngineer: boolean } | null };
  if (part === 'flat' || part === 'floor') {
    const full = calculateEstimate(i);
    const noFoundation = calculateEstimate({ ...i, pileCount: 0, capConcrete: 0 });
    const whole = totalsOf(full);
    const rest = totalsOf(noFoundation);
    const found = mix([[whole, 1], [rest, -1]]);
    const common = { part, pileRateMissing: full.cost.pileRateMissing, days: null as number | null };
    if (part === 'floor') {
      const floors = Math.max(1, i.floors);
      const ff = Math.max(1, foundationFloorsFor(i));
      const t = mix([[rest, 1 / floors], [found, 1 / ff]]);
      // One floor built on its own: the lowest floor, the largest columns.
      const bare = calculateEstimate({ ...i, floors: 1, pileCount: 0, capConcrete: 0, noGround: true, buildingFloors: i.floors, firstFloor: 0 }).cost.total;
      return { ...common, ...none, floors: 1, sqft: (i.unitArea as number) * i.units, ...t, bare, foundation: found.total / ff };
    }
    // A flat's share follows its floor area, so a parking ground floor is paid for by the flats, and flats of another
    // size on the ground floor take their own share.
    const n = Math.max(1, homeArea(i) / i.unitArea);
    const t = mix([[whole, 1 / n]]);
    // The flat's own work: its share of the floors alone, without the ground floor, stairs, lift, roof and foundation.
    const own = calculateEstimate({ ...i, pileCount: 0, capConcrete: 0, noGround: true, stairCount: 0, withLift: 'no', buildingFloors: i.buildingFloors ?? i.floors }).cost.total;
    const foundationShare = found.total / n;
    const ownWork = Math.min(own / Math.max(1, i.units * i.floors), t.total - foundationShare);
    return { ...common, ...none, floors: 0, sqft: i.unitArea as number, ...t, flat: { ownWork, foundationShare, commonShare: t.total - foundationShare - ownWork } };
  }
  const floors = Math.max(0, i.floors - built);
  const lastUnits = Math.max(1, Math.min(i.units, Math.round(Number(o.lastUnits) || i.units)));
  // The floors above those built, with their own (smaller) columns and no ground work.
  const above = { ...i, pileCount: 0, capConcrete: 0, noGround: true, buildingFloors: i.floors };
  const all = calculateEstimate({ ...above, floors, firstFloor: built });
  const runs = lastUnits < i.units && floors > 0
    ? [...(floors > 1 ? [calculateEstimate({ ...above, floors: floors - 1, firstFloor: built })] : []), calculateEstimate({ ...above, floors: 1, units: lastUnits, firstFloor: i.floors - 1 })]
    : [all];
  const t = mix(runs.map((r) => [totalsOf(r), 1] as [Totals, number]));
  // The new stair flights are part of the new floors; shown on their own.
  const stair = floors > 0 ? all.cost.total - calculateEstimate({ ...above, floors, firstFloor: built, stairCount: 0 }).cost.total : 0;
  // The roof moves up: waterproofing on the new roof, and the roof tank built again there.
  const roof = floors > 0 && isOn(i, 'withRoof') ? lastUnits * builtArea(i) * SQFT_TO_M2 * (Number(i.rateRoof) || 0) : 0;
  const tank = floors > 0 && isOn(i, 'withWaterTank') ? ((homeCount(i) * PEOPLE_PER_FLAT * LITRES_PER_PERSON * ROOF_TANK_DAYS) / 1000) * (Number(i.rateWaterTank) || 0) : 0;
  const designed = Number(o.designedFloors) > 0 ? Math.round(Number(o.designedFloors)) : null;
  return {
    part, ...none, floors, sqft: runs.reduce((a, r) => a + r.volumes.area.sqft, 0), ...t,
    works: t.works + roof + tank, total: t.total + roof + tank, pilingWork: 0, pileRateMissing: false,
    days: floors > 0 ? all.labour.elapsedDays : 0,
    add: { stair, roof, tank, lastUnits, designedFloors: designed, needsEngineer: designed === null || i.floors > designed },
  };
}
export type PartResult = ReturnType<typeof partEstimate>;

/** Makes the list of depths as long as the number of boreholes. */
export function syncDepths<T>(depths: T[], count: number | null): T[] {
  if (count === null || !Number.isInteger(count) || count < 1 || count > 20) return depths;
  return Array.from({ length: count }, (_, n) => depths[n] ?? depths.at(-1)!);
}
