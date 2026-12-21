/**
 * One room, or rooms in a row (combined round, phase 3 and 4, 2026-12-21): a room, a shop, a store or a guard room.
 *
 * The rooms stand side by side along the front, each `width` wide inside and `length` deep inside, and the rooms in a
 * row share their side walls (each counted once). Every wall is at the outer wall's thickness `t`.
 * - Walls are measured on their centre line: the outer rectangle 2 × (n × (width + t) + length + t), and one wall
 *   `length` long between each two rooms (the centre-line method takes half a wall off at each end of a cross wall).
 *   A 152 sq ft room of 12 ft × 12 ft 8 in with 10 inch walls: about 16 m.
 * - The built area is the outer face: (n × width + (n + 1) × t) × (length + 2t). The same room: about 195 sq ft.
 * - Without a width and length, the width is the whole feet of the square root of the area and the length the rest
 *   (152 sq ft: 12 ft × 12 ft 8 in). With one of them, the other is the area over it.
 */
import type { Inputs } from './calc';

const FT = 0.3048;
const SQFT = FT * FT;

export interface RoomPlan {
  /** Rooms in the row. */
  count: number;
  /** Inside width (along the front) and depth of one room, m. */
  width: number; length: number;
  /** Wall thickness, m. */
  wall: number;
  /** Outer size of the row, m (outer faces). */
  outerLength: number; outerDepth: number;
  /** Centre-line length of all the walls, and of the outer walls only, m. */
  centreLine: number; outerCentreLine: number;
  /** Inside area of one room and built area of the row (outer faces), sq ft. */
  innerSqft: number; builtSqft: number;
  /** What the rooms are for. */
  use: RoomUse;
}

/**
 * The inside area a floor, sq ft, for the small-job limits: in room mode the rooms' own inside area (their width and
 * length win over the stored flat size), otherwise homes × home size (combined round, 2026-12-21).
 */
export function jobSqft(i: Inputs): number {
  const p = roomPlan(i);
  return p ? p.count * p.innerSqft : (Number(i.units) || 0) * (Number(i.unitArea) || 0);
}

/** The simple mode (phase 4): room mode, or one floor of at most 400 sq ft (calc.ts SMALL_JOB). Only then can the roof be tin. */
export const SIMPLE_SQFT = 400;
export function isSimple(i: Inputs): boolean {
  return i.buildingType === 'room' || ((Number(i.buildingFloors ?? i.floors) || 0) <= 1 && jobSqft(i) <= SIMPLE_SQFT);
}

export type RoomUse = 'room' | 'shop' | 'store' | 'guard';
export const roomUse = (i: Inputs): RoomUse => (['shop', 'store', 'guard'].includes(String(i.roomUse)) ? i.roomUse as RoomUse : 'room');
export const roomCount = (i: Inputs) => Math.max(1, Math.round(Number(i.roomCount) || 1));

/** The plan of the rooms in room mode, null otherwise. */
export function roomPlan(i: Inputs): RoomPlan | null {
  if (i.buildingType !== 'room') return null;
  const count = roomCount(i);
  const t = Number(i.outerWallThickness ?? i.wallThickness) || 0;
  const given = { w: Number(i.roomWidth) || 0, l: Number(i.roomLength) || 0 };
  const area = Number(i.unitArea) || 0;
  let wFt: number; let lFt: number;
  if (given.w > 0 && given.l > 0) { wFt = given.w; lFt = given.l; }
  else if (given.w > 0) { wFt = given.w; lFt = area / given.w; }
  else if (given.l > 0) { lFt = given.l; wFt = area / given.l; }
  else { wFt = Math.max(1, Math.floor(Math.sqrt(area) + 1e-9)); lFt = area / wFt; }
  const width = wFt * FT; const length = lFt * FT;
  const outerLength = count * width + (count + 1) * t;
  const outerDepth = length + 2 * t;
  const outerCentreLine = 2 * (count * (width + t) + length + t);
  return {
    count, width, length, wall: t, outerLength, outerDepth, outerCentreLine,
    centreLine: outerCentreLine + (count - 1) * length,
    innerSqft: wFt * lFt, builtSqft: (outerLength * outerDepth) / SQFT, use: roomUse(i),
  };
}

/** The usual doors and windows of one room, editable on the form: a shop has a shutter in front and no window. */
export function roomOpenings(i: Inputs, p: RoomPlan) {
  const shop = p.use === 'shop';
  const doors = i.roomDoors != null ? Math.max(0, Number(i.roomDoors) || 0) : shop ? 0 : 1;
  const windows = i.roomWindows != null ? Math.max(0, Number(i.roomWindows) || 0) : shop ? 0 : 2;
  const back = shop && i.backDoor === true ? 1 : 0;
  const door = (Number(i.doorWidth) || 0) * (Number(i.doorHeight) || 0);
  const window = (Number(i.windowWidth) || 0) * (Number(i.windowHeight) || 0);
  // The rolling shutter is as wide as the room's front wall unless entered, ft; never wider than the front.
  const shutterWidth = shop ? Math.min(p.width, i.shutterWidth != null ? Number(i.shutterWidth) * FT : p.width) : 0;
  const shutterHeight = shop ? Number(i.shutterHeight) || 0 : 0;
  return {
    doors: doors + back, windows, shutterWidth, shutterHeight,
    /** Door, window and shutter area of all the rooms, m². */
    area: p.count * ((doors + back) * door + windows * window + shutterWidth * shutterHeight),
    shutterSqft: (p.count * shutterWidth * shutterHeight) / SQFT,
    /** Openings' widths of all the rooms, for the lintels over them, m. */
    widths: { door: Number(i.doorWidth) || 0, window: Number(i.windowWidth) || 0, shutter: shutterWidth },
  };
}

/** The smallest habitable room, m² (BNBC 2012, Part 3, 1.13.2.2, as calc.ts MIN_ROOM_M2.bedroom). */
const HABITABLE_M2 = 9.5;
const tx = (bn: string, en: string) => ({ bn, en });

/**
 * Soft notes on the layout (combined round, phase 3 item 11 and phase 4 item 4), never a block: a room smaller than a
 * habitable room (fine for a store or a guard room), and flats with no kitchen and no washroom, which are not homes.
 */
export function layoutNotes(i: Inputs): { bn: string; en: string }[] {
  const p = roomPlan(i);
  if (p) {
    const m2 = p.innerSqft * SQFT;
    return p.use === 'room' && m2 > 0 && m2 < HABITABLE_M2
      ? [tx(`ঘরটি বসবাসের ঘরের সবচেয়ে ছোট মাপের (প্রায় ${Math.round(HABITABLE_M2 / SQFT)} বর্গফুট) চেয়ে ছোট। স্টোর বা গার্ড রুম হলে ঠিক আছে।`,
        `The room is smaller than the smallest habitable room (about ${Math.round(HABITABLE_M2 / SQFT)} sq ft). That is fine for a store or a guard room.`)]
      : [];
  }
  if (Number(i.kitchens) === 0 && Number(i.washrooms) === 0) {
    return [tx('রান্নাঘর ও বাথরুম ছাড়া ফ্ল্যাট বসবাসের উপযোগী নয়। শুধু ঘর বা দোকান হলে "কী বানাবেন" ঘরে "ঘর বা দোকান" বেছে নিন।',
      'A flat with no kitchen and no washroom is not a home. For rooms or shops only, choose "Rooms or shops" as "What is built".')];
  }
  return [];
}

/** "1টি রুম" / "3 shops": the rooms in words, never flats (combined round, phase 3 item 11). Digits as in the rest of the app. */
export function roomsText(i: Inputs): { bn: string; en: string } | null {
  const p = roomPlan(i);
  if (!p) return null;
  const bn = { room: 'রুম', shop: 'দোকান', store: 'স্টোর', guard: 'গার্ড রুম' }[p.use];
  const en = { room: ['room', 'rooms'], shop: ['shop', 'shops'], store: ['store', 'stores'], guard: ['guard room', 'guard rooms'] }[p.use];
  return { bn: `${p.count}টি ${bn}`, en: `${p.count} ${en[p.count === 1 ? 0 : 1]}` };
}
