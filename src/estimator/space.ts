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
  /**
   * Whether there is a separate living room: only when bedrooms were asked for, and not in a flat so small that its one
   * bedroom is also the living room.
   */
  living: boolean;
  /** True when the flat has bedrooms but no room for a separate living room. */
  livingDropped: boolean;
  /**
   * Whether the flat asked for can be built: every bedroom, washroom and kitchen fits. Only balconies and a separate
   * living room may be left out; a flat that loses a bedroom, washroom or kitchen is not possible.
   */
  possible: boolean;
  /** The smallest carpet area, in sq ft, for the bedrooms, washrooms and kitchens asked for. */
  askedCarpetSqft: number;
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
 * [VERIFY with the architect]: balconies, kitchens past the first, washrooms past one for each bedroom, bedrooms past
 * the first, the separate living room (the one bedroom is then also the living room), and the kitchen. Losing only
 * balconies or the living room still gives the flat asked for; losing more makes it not possible (see `possible`), and
 * the rooms left show what does fit: 200 sq ft holds one bedroom and one washroom.
 */
export function fitRooms(i: Inputs): RoomPlan {
  const assumedCarpet = i.carpetArea === null || i.carpetArea === undefined;
  // One room (a shop, store or guard room, step 6): no rooms inside it and no minimum size; the area entered is priced.
  if (i.buildingType === 'room') {
    const none: RoomCounts = { bedrooms: 0, washrooms: 0, kitchens: 0, balconies: 0 };
    const carpet = assumedCarpet ? i.unitArea : i.carpetArea;
    const zero = { living: 0, bedroom: 0, washroom: 0, kitchen: 0, balcony: 0 };
    return { counts: none, fits: true, carpetSqft: carpet, assumedCarpet, living: false, livingDropped: false, possible: true, askedCarpetSqft: 0, cut: false, sizes: zero, neededCarpetSqft: 0 };
  }
  const carpetSqft: number = assumedCarpet ? i.unitArea * CARPET_SHARE : i.carpetArea;
  const usable = carpetSqft * SQFT_TO_M2 * ROOM_SHARE;
  const c: RoomCounts = { bedrooms: i.bedrooms ?? 0, washrooms: i.washrooms ?? 0, kitchens: i.kitchens ?? 0, balconies: i.balconies ?? 0 };
  let living = c.bedrooms > 0;
  while (needM2(c, living) > usable + 1e-9) {
    if (c.balconies > 0) c.balconies -= 1;
    else if (c.kitchens > 1) c.kitchens -= 1;
    else if (c.washrooms > Math.max(1, c.bedrooms)) c.washrooms -= 1;
    else if (c.bedrooms > 1) c.bedrooms -= 1;
    else if (living) living = false;
    else if (c.kitchens > 0) c.kitchens -= 1;
    else break;
  }
  const livingDropped = c.bedrooms > 0 && !living;
  const need = needM2(c, living);
  const fits = need <= usable + 1e-9;
  // The space left over is shared by all the rooms, in proportion to their smallest sizes.
  const grow = fits && need > 0 ? usable / need : 1;
  const sqft = (m2: number) => (m2 * grow) / SQFT_TO_M2;
  const m = MIN_ROOM_M2;
  const asked: RoomCounts = { bedrooms: i.bedrooms ?? 0, washrooms: i.washrooms ?? 0, kitchens: i.kitchens ?? 0, balconies: 0 };
  return {
    counts: c, fits, carpetSqft, assumedCarpet, living, livingDropped,
    possible: fits && c.bedrooms === asked.bedrooms && c.washrooms === asked.washrooms && c.kitchens === asked.kitchens,
    // One bedroom can also be the living room; with more there is a living room too.
    askedCarpetSqft: Math.ceil(needM2(asked, asked.bedrooms > 1) / ROOM_SHARE / SQFT_TO_M2 - 1e-9),
    cut: livingDropped || c.bedrooms !== (i.bedrooms ?? 0) || c.washrooms !== (i.washrooms ?? 0) || c.kitchens !== (i.kitchens ?? 0) || c.balconies !== (i.balconies ?? 0),
    sizes: { living: sqft(m.living), bedroom: sqft(m.bedroom), washroom: sqft(m.washroom), kitchen: sqft(m.kitchen), balcony: sqft(m.balcony) },
    neededCarpetSqft: Math.ceil(need / ROOM_SHARE / SQFT_TO_M2 - 1e-9),
  };
}

/** The smallest unit area, in sq ft, for the rooms asked for (or the carpet area, when it is given). */
export const askedArea = (p: RoomPlan) => (p.assumedCarpet ? Math.ceil(p.askedCarpetSqft / CARPET_SHARE - 1e-9) : p.askedCarpetSqft);

/** Rooms in words, such as "3 bedrooms, 1 washroom". */
function roomWords(c: RoomCounts): [string, string] {
  const parts: [number, string, string, string][] = [
    [c.bedrooms, 'শোবার ঘর', 'bedroom', 'bedrooms'], [c.washrooms, 'বাথরুম', 'washroom', 'washrooms'],
    [c.kitchens, 'রান্নাঘর', 'kitchen', 'kitchens'], [c.balconies, 'বারান্দা', 'balcony', 'balconies'],
  ].filter((x) => (x[0] as number) > 0) as [number, string, string, string][];
  return [parts.map(([n, b]) => `${n}টি ${b}`).join(', '), parts.map(([n, , e, es]) => `${n} ${n === 1 ? e : es}`).join(', ')];
}

/** Why the flat asked for cannot be built in this area: what does fit, and the area the rooms asked for need. */
export function notPossibleText(p: RoomPlan, i: Inputs): [string, string] {
  const area = Math.round(p.assumedCarpet ? i.unitArea : p.carpetSqft);
  const where: [string, string] = p.assumedCarpet ? [`${area} বর্গফুটে`, `${area} sq ft`] : [`${area} বর্গফুট কার্পেট এরিয়ায়`, `${area} sq ft of carpet area`];
  const asked = roomWords({ bedrooms: i.bedrooms ?? 0, washrooms: i.washrooms ?? 0, kitchens: i.kitchens ?? 0, balconies: 0 });
  const most = p.fits ? roomWords(p.counts) : null;
  const need = askedArea(p);
  const unit: [string, string] = p.assumedCarpet ? ['বর্গফুট', 'sq ft'] : ['বর্গফুট কার্পেট এরিয়া', 'sq ft of carpet area'];
  return [
    `${where[0]} ${asked[0]} সম্ভব নয়। ${most && most[0] ? `এখানে সর্বোচ্চ ধরে: ${most[0]}।` : 'এখানে কোনো ঘর ধরে না।'} এই ঘরগুলোর জন্য কমপক্ষে ${need} ${unit[0]} লাগবে, অথবা ঘর কমান।`,
    `${asked[1]} ${asked[1].includes(',') || /^([2-9]|\d\d)/.test(asked[1]) ? 'are' : 'is'} not possible in ${where[1]}. ${most && most[1] ? `At most ${most[1]} fit here.` : 'No room fits here.'} These rooms need at least ${need} ${unit[1]}, or ask for fewer rooms.`,
  ];
}

/**
 * What fits, in words, for the page and the print, and a warning when the carpet area looks mistyped. Null when every
 * room asked for fits and the carpet area looks right.
 */
export function roomPlanText(p: RoomPlan, i: Inputs): [string, string] | null {
  const carpet = carpetWarning(i);
  // A flat that is not possible is refused at the area field instead (notPossibleText).
  if (!p.cut || !p.possible) return carpet;
  const c = p.counts;
  const s = (n: number) => Math.round(n);
  const bn: string[] = []; const en: string[] = [];
  const add = (n: number, b: string, e: string, es: string, size: number) => {
    if (n <= 0) return;
    bn.push(`${n}টি ${b} (প্রতিটি প্রায় ${s(size)} বর্গফুট)`);
    en.push(`${n} ${n === 1 ? e : es} (about ${s(size)} sq ft${n === 1 ? '' : ' each'})`);
  };
  if (p.livingDropped) add(c.bedrooms, 'শোবার ঘর, যেটি বসার ঘরও', 'bedroom that is also the living room', 'bedrooms', p.sizes.bedroom);
  else if (p.living) { add(1, 'বসার ঘর', 'living room', 'living rooms', p.sizes.living); add(c.bedrooms, 'শোবার ঘর', 'bedroom', 'bedrooms', p.sizes.bedroom); }
  add(c.washrooms, 'বাথরুম', 'washroom', 'washrooms', p.sizes.washroom);
  add(c.kitchens, 'রান্নাঘর', 'kitchen', 'kitchens', p.sizes.kitchen);
  add(c.balconies, 'বারান্দা', 'balcony', 'balconies', p.sizes.balcony);
  const gone: [string, string][] = [];
  if ((i.kitchens ?? 0) > 0 && c.kitchens === 0) gone.push(['রান্নাঘর', 'a kitchen']);
  if ((i.balconies ?? 0) > 0 && c.balconies === 0) gone.push(['বারান্দা', 'a balcony']);
  const area = s(p.assumedCarpet ? i.unitArea : p.carpetSqft);
  const where: [string, string] = p.assumedCarpet ? [`${area} বর্গফুটে`, `${area} sq ft`] : [`${area} বর্গফুট কার্পেট এরিয়ায়`, `${area} sq ft of carpet area`];
  return [
    `${carpet ? `${carpet[0]} ` : ''}${where[0]} সব ঘর ধরে না। হিসাবে ধরা হয়েছে: ${bn.join(', ')}।${gone.length ? ` ${gone.map((g) => g[0]).join(' ও ')} ধরে না।` : ''}`,
    `${carpet ? `${carpet[1]} ` : ''}Not all the rooms fit in ${where[1]}. The estimate uses ${en.join(', ')}.${gone.length ? ` There is no room for ${gone.map((g) => g[1]).join(' or ')}.` : ''}`,
  ];
}

/** Below this share of the unit area, a carpet area is probably mistyped: it is usually 70 to 85% [VERIFY]. */
export const CARPET_LOW = 0.5;

/** A warning when the carpet area is far below the unit area, as when 3333 is typed as 333. */
export function carpetWarning(i: Inputs): [string, string] | null {
  if (i.carpetArea === null || i.carpetArea === undefined || !(i.unitArea > 0) || i.carpetArea >= CARPET_LOW * i.unitArea) return null;
  const pct = Math.round((i.carpetArea / i.unitArea) * 100);
  return [
    `কার্পেট এরিয়া ইউনিটের আয়তনের মাত্র ${pct}%। সাধারণত 70–85% হয়, তাই সংখ্যাটি ঠিক আছে কি না দেখুন।`,
    `The carpet area is only ${pct}% of the unit area. It is usually 70–85%, so check the number.`,
  ];
}

/** The building the default wall and beam lengths are for: the form's starting values (2 flats of 1500 sq ft). */
const REF = Object.fromEntries(FIELDS.map((f) => [f.key, f.value])) as Inputs;
/**
 * The beams a floor has beyond those on the column lines (secondary beams), as a factor on the grid's beams: the
 * engineer's secondaryBeamFactor, or when empty the reference plan's 200 m of beams over its grid's 149.5 m (about 1.34)
 * (2026-12-20, defaults unchanged) [VERIFY with the engineer].
 */
export const secondaryBeamFactor = (i: Inputs) => (Number(i.secondaryBeamFactor) > 0 ? Number(i.secondaryBeamFactor) : REF.beamLength / gridBeams(REF));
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
  // One room: its walls are its four sides, and its beams run only on the column lines (step 6).
  if (i.buildingType === 'room') { const g = columnGrid(i); return { beamLength: round(gridBeams(i)), wallLength: round(2 * (g.lengthM + g.widthM) * i.units) }; }
  return {
    beamLength: round(gridBeams(i) * secondaryBeamFactor(i)),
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
  if (keepLengths) return rooms;
  const sized = sizedLengths(rooms);
  // A wall length measured on a chosen plan or an architect's drawing (design round, 2026-12-20) replaces the one
  // worked out from the size; without one, nothing changes.
  const planned = Number(rooms.planWallLength);
  return { ...rooms, autoWall: false, ...sized, ...(planned > 0 ? { wallLength: Math.round(planned * 10) / 10 } : {}) };
}
