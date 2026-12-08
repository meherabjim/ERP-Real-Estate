/**
 * Fitting the flat to the area given, so any size gets a sensible estimate:
 * - the rooms that fit, using the smallest room sizes, and how big each room can then be
 * - wall and beam lengths that follow the size of the building and its rooms
 */
import { CARPET_SHARE, MIN_ROOM_M2, ROOM_SHARE, SQFT_TO_M2, wallFromRooms, type Inputs } from './calc';
import { FIELDS } from './fields';
import { columnGrid } from './piling';

export type RoomCounts = { bedrooms: number; washrooms: number; kitchens: number; balconies: number };

export interface RoomPlan {
  /** The rooms used in the estimate: the ones asked for, or fewer when they do not fit. */
  counts: RoomCounts;
  /** Whether at least one room (and the washrooms and kitchen left) fits. */
  fits: boolean;
  /** Whether there is a living room: only when bedrooms were asked for. */
  living: boolean;
  /** True when some rooms were left out. */
  cut: boolean;
  carpetSqft: number;
  assumedCarpet: boolean;
  /** Each room's size in sq ft, once the space left over is shared out. */
  sizes: { living: number; bedroom: number; washroom: number; kitchen: number; balcony: number };
  /** The smallest carpet area, in sq ft, that the rooms used need. */
  neededCarpetSqft: number;
}

/**
 * Floor space the rooms need, m2. A flat with bedrooms also has a living room (in a one-room flat, the room itself).
 * Without bedrooms asked for there is no room at all, only what was asked for, such as a washroom, or open space.
 */
const needM2 = (c: RoomCounts, living: boolean) => {
  const m = MIN_ROOM_M2;
  return (living ? m.living : 0) + c.bedrooms * m.bedroom + c.washrooms * m.washroom + c.kitchens * m.kitchen + c.balconies * m.balcony;
};

/**
 * The rooms that fit in one flat. Rooms are left out one at a time until the rest fit, in this order
 * [VERIFY with the architect]: balconies past the first, washrooms past one for each bedroom, bedrooms past the first,
 * the last balcony, the last bedroom (the living room is then the one room), and the kitchen. 200 sq ft then holds
 * one room and one washroom.
 */
export function fitRooms(i: Inputs): RoomPlan {
  const assumedCarpet = i.carpetArea === null || i.carpetArea === undefined;
  const carpetSqft: number = assumedCarpet ? i.unitArea * CARPET_SHARE : i.carpetArea;
  const usable = carpetSqft * SQFT_TO_M2 * ROOM_SHARE;
  const c: RoomCounts = { bedrooms: i.bedrooms ?? 0, washrooms: i.washrooms ?? 0, kitchens: i.kitchens ?? 0, balconies: i.balconies ?? 0 };
  const living = c.bedrooms > 0;
  while (needM2(c, living) > usable + 1e-9) {
    if (c.balconies > 1) c.balconies -= 1;
    else if (c.washrooms > Math.max(1, c.bedrooms)) c.washrooms -= 1;
    else if (c.bedrooms > 1) c.bedrooms -= 1;
    else if (c.balconies > 0) c.balconies -= 1;
    else if (c.bedrooms > 0) c.bedrooms -= 1;
    else if (c.kitchens > 0) c.kitchens -= 1;
    else break;
  }
  const need = needM2(c, living);
  const fits = need <= usable + 1e-9;
  // The space left over is shared by all the rooms, in proportion to their smallest sizes.
  const grow = fits ? usable / need : 1;
  const sqft = (m2: number) => (m2 * grow) / SQFT_TO_M2;
  const m = MIN_ROOM_M2;
  return {
    counts: c, fits, carpetSqft, assumedCarpet, living,
    cut: c.bedrooms !== (i.bedrooms ?? 0) || c.washrooms !== (i.washrooms ?? 0) || c.kitchens !== (i.kitchens ?? 0) || c.balconies !== (i.balconies ?? 0),
    sizes: { living: sqft(m.living), bedroom: sqft(m.bedroom), washroom: sqft(m.washroom), kitchen: sqft(m.kitchen), balcony: sqft(m.balcony) },
    neededCarpetSqft: Math.ceil(need / ROOM_SHARE / SQFT_TO_M2 - 1e-9),
  };
}

/** The smallest unit area, in sq ft, for the rooms used (or the carpet area, when it is given). */
export const neededArea = (p: RoomPlan) => (p.assumedCarpet ? Math.ceil(p.neededCarpetSqft / CARPET_SHARE - 1e-9) : p.neededCarpetSqft);

/** What fits, in words, for the page and the print. Null when every room asked for fits. */
export function roomPlanText(p: RoomPlan, i: Inputs): [string, string] | null {
  if (!p.cut) return null;
  const c = p.counts;
  const s = (n: number) => Math.round(n);
  const bn: string[] = []; const en: string[] = [];
  const add = (n: number, b: string, e: string, es: string, size: number) => {
    if (n <= 0) return;
    bn.push(`${n}টি ${b} (প্রতিটি প্রায় ${s(size)} বর্গফুট)`);
    en.push(`${n} ${n === 1 ? e : es} (about ${s(size)} sq ft${n === 1 ? '' : ' each'})`);
  };
  if (!p.living) { /* no room was asked for */ } else if (c.bedrooms === 0) add(1, 'ঘর', 'room', 'rooms', p.sizes.living);
  else { add(1, 'বসার ঘর', 'living room', 'living rooms', p.sizes.living); add(c.bedrooms, 'শোবার ঘর', 'bedroom', 'bedrooms', p.sizes.bedroom); }
  add(c.washrooms, 'বাথরুম', 'washroom', 'washrooms', p.sizes.washroom);
  add(c.kitchens, 'রান্নাঘর', 'kitchen', 'kitchens', p.sizes.kitchen);
  add(c.balconies, 'বারান্দা', 'balcony', 'balconies', p.sizes.balcony);
  const gone: [string, string][] = [];
  if ((i.kitchens ?? 0) > 0 && c.kitchens === 0) gone.push(['রান্নাঘর', 'a kitchen']);
  if ((i.balconies ?? 0) > 0 && c.balconies === 0) gone.push(['বারান্দা', 'a balcony']);
  const area = s(i.unitArea);
  return [
    `${area} বর্গফুটে সব ঘর ধরে না। হিসাবে ধরা হয়েছে: ${bn.join(', ')}।${gone.length ? ` ${gone.map((g) => g[0]).join(' ও ')} ধরে না।` : ''}`,
    `Not all the rooms fit in ${area} sq ft. The estimate uses ${en.join(', ')}.${gone.length ? ` There is no room for ${gone.map((g) => g[1]).join(' or ')}.` : ''}`,
  ];
}

/** The building the default wall and beam lengths are for: the form's starting values (2 flats of 1500 sq ft). */
const REF = Object.fromEntries(FIELDS.map((f) => [f.key, f.value])) as Inputs;
/** Beams along every column line of the grid, m a floor. */
const gridBeams = (i: Inputs) => { const g = columnGrid(i); return g.columnsY * g.lengthM + g.columnsX * g.widthM; };
/** The outside walls of the building and the walls of its rooms, m a floor. */
const planWalls = (i: Inputs) => { const g = columnGrid(i); return 2 * (g.lengthM + g.widthM) + wallFromRooms(i); };

/**
 * Wall and beam lengths for this size. The starting values (150 m of wall and 200 m of beams a floor) are for 2 flats of
 * 1500 sq ft with 3 bedrooms; another size or other rooms change them in proportion to the column grid's beams and to
 * the outside walls plus the walls of the rooms [VERIFY with the architect's and engineer's drawings].
 */
export function sizedLengths(i: Inputs): { beamLength: number; wallLength: number } {
  const round = (x: number) => Math.round(x * 10) / 10;
  return {
    beamLength: round((REF.beamLength * gridBeams(i)) / gridBeams(REF)),
    wallLength: round((REF.wallLength * planWalls(i)) / planWalls(REF)),
  };
}

/**
 * The rooms that fit. An estimate keeps the rooms asked for, so a larger area later gets them back; every place that
 * works out its cost uses this first.
 */
export const withRoomsFitted = (i: Inputs): Inputs => ({ ...i, ...fitRooms(i).counts });

/** The rooms that fit, and the wall and beam lengths for them. With a signed design, its lengths are kept. */
export function fitSpace(i: Inputs, keepLengths: boolean): Inputs {
  const rooms = withRoomsFitted(i);
  return keepLengths ? rooms : { ...rooms, autoWall: false, ...sizedLengths(rooms) };
}
