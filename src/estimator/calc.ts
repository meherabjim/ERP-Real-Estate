/**
 * Estimate calculations. Pure functions only: no UI, no storage.
 *
 * Volumes are net (no waste). Waste is added once, when volumes become materials.
 * Cement and bricks are rounded up, because they are bought whole, and their cost
 * uses the rounded quantity, so quantity × rate always matches the cost shown.
 */
import { foundation } from './piling';

/** Checked inputs. Values are read by name, so the list of inputs can grow. */
export type Inputs = Record<string, any>;
export type MaterialId = 'cement' | 'sand' | 'stone' | 'steel' | 'bricks' | 'tiles';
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

/** Whether the rooms fit in one flat, using the smallest room sizes. */
export function roomFit(i: Inputs) {
  const assumedCarpet = i.carpetArea === null || i.carpetArea === undefined;
  const carpetSqft: number = assumedCarpet ? i.unitArea * CARPET_SHARE : i.carpetArea;
  const usable = carpetSqft * SQFT_TO_M2 * ROOM_SHARE;
  const m = MIN_ROOM_M2;
  const others = m.living + i.washrooms * m.washroom + i.kitchens * m.kitchen + i.balconies * m.balcony;
  const needed = others + i.bedrooms * m.bedroom;
  return {
    fits: needed <= usable + 1e-9,
    carpetSqft, assumedCarpet,
    /** The most bedrooms that fit with these washrooms, kitchens and balconies. */
    maxBedrooms: Math.max(0, Math.floor((usable - others) / m.bedroom + 1e-9)),
    /** The smallest carpet area, in sq ft, that these rooms need. */
    neededCarpetSqft: Math.ceil(needed / ROOM_SHARE / SQFT_TO_M2),
  };
}

/** Bricks in 1 m3 of wall. Each brick takes up its own size plus one joint in every direction. */
export function bricksFromSize(i: Inputs): number {
  const joint = i.brickJoint ?? 10;
  return 1e9 / ((i.brickLength + joint) * (i.brickWidth + joint) * (i.brickHeight + joint));
}
export const bricksPerM3 = (i: Inputs): number => i.bricksPerM3 ?? bricksFromSize(i);

export function calculateVolumes(i: Inputs) {
  const area = calculateAreas(i);
  const concrete = {
    pile: pileVolume(i.pileCount, i.pileDia, i.pileLength, i.pileShape),
    cap: i.capConcrete as number,
    // The slab covers the whole floor, so the parts of columns and beams inside it are left out.
    // Beam length is measured between column faces, so beams and columns do not overlap either.
    column: boxVolume(i.columnCount * i.floors, i.columnWidth, i.columnDepth, i.columnHeight - i.slabThickness),
    beam: boxVolume(i.floors, i.beamLength, i.beamWidth, Math.max(0, i.beamDepth - i.slabThickness)),
    slab: slabVolume(area.m2, i.slabThickness),
  };
  // Only one of these is ever used.
  const wallLength: number = i.autoWall ? wallFromRooms(i) : i.wallLength;
  // A wall stops at the underside of the slab, or of the beam where there is one above it.
  const wallHeight = Math.min(i.wallHeight, i.columnHeight - i.slabThickness);
  const gross = wallLength * wallHeight;
  const openings = Math.min(openingArea(i), gross);
  const beamOverlap = Math.max(0, wallHeight - (i.columnHeight - i.beamDepth));
  // A beam narrower than the wall fills only part of the wall's thickness.
  const beamShare = Math.min(1, i.beamWidth / i.wallThickness);
  const underBeams = Math.min(Math.min(i.wallUnderBeam ?? 0, wallLength, i.beamLength) * beamOverlap * beamShare, gross - openings);
  const wall = boxVolume(i.floors, gross - openings - underBeams, i.wallThickness, 1);
  /** Volume in m3 that would be counted twice, or is not wall, without these corrections. */
  const removed = {
    beam: boxVolume(i.floors, i.beamLength, i.beamWidth, Math.min(i.beamDepth, i.slabThickness)),
    column: boxVolume(i.columnCount * i.floors, i.columnWidth, i.columnDepth, i.slabThickness),
    wall: boxVolume(i.floors, wallLength, i.wallHeight, i.wallThickness) - wall,
    /** The doors and windows, part of `wall` above. */
    openings: boxVolume(i.floors, openings, i.wallThickness, 1),
  };
  return {
    removed,
    area,
    concrete,
    concreteTotal: Object.values(concrete).reduce((a, b) => a + b, 0),
    wallLength,
    wall,
    // The mortar ratio is dry mortar. Cement and sand per m3 are for wet mortar, which is what fills the joints:
    // 0.30 dry is 0.226 wet, the space left by 402 bricks of 241 x 114 x 70 mm with 10 mm joints.
    mortar: wall * i.mortarRatio / DRY_MORTAR,
    // The sides of a beam above a wall are plastered too, so only openings are deducted.
    plasterArea: (gross - openings) * i.plasterFaces * i.floors,
    tileArea: area.m2,
  };
}

export type Volumes = ReturnType<typeof calculateVolumes>;

/**
 * Piles and pile caps use the foundation take-off (src/estimator/piling.ts): the pile bars, spiral and rings, the
 * concrete poured with the pile head and the extra for the bored hole, the cap bars and the lean concrete under the
 * caps. Columns use their bar list too (main bars joined at every floor, ties, starter bars in the caps). Beams and
 * slabs use the steel per m3 of concrete.
 */
export function calculateQuantities(i: Inputs, v: Volumes = calculateVolumes(i)) {
  const found = foundation(i);
  const pileMix = found.pile ? found.pile.pouredM3 : v.concrete.pile;
  const pileSteel = found.pile ? found.pile.steelKg : v.concrete.pile * i.steelPerM3;
  const capSteel = found.caps ? found.capSteelKg : v.concrete.cap * i.steelPerM3;
  const columnSteel = found.column ? found.column.steelKg : v.concrete.column * i.steelPerM3;
  /** Concrete that is mixed: everything, with the poured pile volume and the lean concrete under the caps. */
  const mix = v.concreteTotal - v.concrete.pile + pileMix + found.capLeanM3;
  const steel = (v.concrete.beam + v.concrete.slab) * i.steelPerM3 + pileSteel + capSteel + columnSteel;
  const net: Amounts = {
    cement: mix * i.cementPerM3 + v.mortar * i.mortarCement + v.plasterArea * i.plasterCement,
    sand: mix * i.sandPerM3 + v.mortar * i.mortarSand + v.plasterArea * i.plasterSand,
    stone: mix * i.stonePerM3,
    steel,
    bricks: v.wall * bricksPerM3(i),
    tiles: v.tileArea,
  };
  const total = Object.fromEntries(Object.entries(net).map(([k, q]) => {
    const gross = q * (1 + i.waste / 100);
    return [k, k === 'cement' || k === 'bricks' ? ceil(gross) : gross];
  })) as Amounts;
  return { net, total, foundation: found, mix, pileMix, pileSteel };
}

export function calculateCost(i: Inputs, q: ReturnType<typeof calculateQuantities>, v: Volumes) {
  const { sqft } = v.area;
  const rates: Amounts = {
    cement: i.rateCement, sand: i.rateSand, stone: i.rateStone,
    steel: i.rateSteel, bricks: i.rateBricks, tiles: i.rateTiles,
  };
  const byMaterial = Object.fromEntries(
    (Object.keys(rates) as MaterialId[]).map((k) => [k, q.total[k] * rates[k]]),
  ) as Amounts;
  const materials = Object.values(byMaterial).reduce((a, b) => a + b, 0);
  const pileRate: number | null = i.pileType === 'precast' ? i.ratePrecastPile : i.rateBoredPile;
  const pileRateMissing = (pileRate === null || pileRate === undefined) && i.pileCount > 0;
  const pilingWork = i.pileCount * i.pileLength * (pileRate ?? 0);
  // If the piling rate already pays the piling workers, the labour percentage leaves out pile materials.
  const mixRate = i.cementPerM3 * rates.cement + i.sandPerM3 * rates.sand + i.stonePerM3 * rates.stone;
  const pileMaterials = (q.pileMix * mixRate + q.pileSteel * rates.steel) * (1 + i.waste / 100);
  const skipPiles = i.pileLabourIncluded && !pileRateMissing && i.pileCount > 0;
  const labourNotRepeated = skipPiles ? pileMaterials * (i.labourPct / 100) : 0;
  // A task with its own rate replaces the general rate for that task's materials only.
  const waste = 1 + i.waste / 100;
  const tasks = {
    concrete: ((q.mix - q.pileMix) * mixRate + (q.net.steel - q.pileSteel) * rates.steel) * waste,
    brick: (v.wall * bricksPerM3(i) * rates.bricks + v.mortar * (i.mortarCement * rates.cement + i.mortarSand * rates.sand)) * waste,
    plaster: v.plasterArea * (i.plasterCement * rates.cement + i.plasterSand * rates.sand) * waste,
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
  // Without a piling rate, this is only a subtotal. The screens and files never call it a total.
  const total = materials + labour + pilingWork;
  // Only tiles are interior work for now. Room-by-room fit-out comes later.
  const interior = byMaterial.tiles * (1 + (taskRates.tile ?? i.labourPct) / 100);
  // Pile materials, the labour on them unless the piling rate already pays it, and the piling work. Part of the total.
  const piles = pileMaterials + (skipPiles ? 0 : pileMaterials * (i.labourPct / 100)) + pilingWork;
  return { rates, byMaterial, materials, labour, labourNotRepeated, pilingWork, pileRateMissing, total, piles,
    interior, shell: total - interior, labourByTask, perSqft: sqft > 0 ? total / sqft : 0,
    /** Cost for each sq ft of usable area, if the carpet area is known. */
    perCarpetSqft: i.carpetArea ? total / (i.carpetArea * i.units * i.floors) : null };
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
    ['brick', v.wall, i.crewBrick, i.outBrick],
    ['plaster', v.plasterArea, i.crewPlaster, i.outPlaster],
    ['tile', v.tileArea, i.crewTile, i.outTile],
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
 * - floor: one floor above the foundation. Every floor is built the same, so any floor costs the same.
 * - flat: the whole building shared equally between all flats, with its share of the piles and pile caps.
 * - addFloors: the floors above the ones already built, without piles or pile caps (they are already there).
 * `inputs.floors` is always the number of floors when the work is finished.
 */
export function partEstimate(i: Inputs, part: Exclude<CostPart, 'building'>, built = 0) {
  if (part === 'flat') {
    const r = calculateEstimate(i);
    const n = Math.max(1, i.units * i.floors);
    const share = (a: Amounts) => Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v / n])) as Amounts;
    return {
      part, floors: 0, sqft: i.unitArea as number, quantities: share(r.quantities.total), byMaterial: share(r.cost.byMaterial),
      materials: r.cost.materials / n, labour: r.cost.labour / n, pilingWork: r.cost.pilingWork / n, total: r.cost.total / n,
      pileRateMissing: r.cost.pileRateMissing, days: null as number | null,
    };
  }
  const floors = part === 'floor' ? 1 : Math.max(0, i.floors - built);
  const r = calculateEstimate({ ...i, floors, pileCount: 0, capConcrete: 0 });
  return {
    part, floors, sqft: r.volumes.area.sqft, quantities: r.quantities.total, byMaterial: r.cost.byMaterial,
    materials: r.cost.materials, labour: r.cost.labour, pilingWork: 0, total: r.cost.total, pileRateMissing: false,
    days: floors > 0 ? r.labour.elapsedDays : 0,
  };
}

/** Makes the list of depths as long as the number of boreholes. */
export function syncDepths<T>(depths: T[], count: number | null): T[] {
  if (count === null || !Number.isInteger(count) || count < 1 || count > 20) return depths;
  return Array.from({ length: count }, (_, n) => depths[n] ?? depths.at(-1)!);
}
