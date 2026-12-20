/**
 * The floor plan generator (design round, 2026-12-20, phases 2d and 3): a typical floor laid out by rules on the
 * estimate's footprint (the column grid's length and width), in two or three options to pick from, and the parking
 * floor when the ground floor is for parking.
 *
 * Rules: the flats stand side by side, each the full depth, so every bedroom, the living room and the kitchen have an
 * outer wall and a window. Bedrooms along the back wall, each with its own washroom in a back corner (two washrooms meet
 * at most back to back, never a row of them); the living and dining room at the front with the kitchen beside it; a
 * common washroom only when there are more washrooms than bedrooms. The core (stairs, lifts, lobby) is in the middle
 * between the flats, or at the end for one flat. Two stairs above 33 m, a lift from 6 floors.
 *
 * The estimate's numbers do not come from here. The plan measures its own walls and doors and windows, shown beside the
 * estimate's; "Use this plan's walls" puts them into the estimate (planWallLength and openingArea).
 * [VERIFY with the architect: a plan for the estimate only, not a design.]
 */
import { columnGrid } from '../piling';
import { groundUse, isLoadBearing, openingArea, type Inputs, type Result } from '../calc';
import { hasLift, hasStair } from '../works';
import { roomMinimum, type DesignRules } from './rules';
import { boundsOf, num, rect, sizeText, SQFT_PER_M2, FT, type Lang, type P, type Pair, type View, type VItem, type Tone } from './scene';

export type RoomKind = 'bedroom' | 'washroom' | 'kitchen' | 'living' | 'lobby' | 'stair' | 'lift' | 'store' | 'room' | 'guard' | 'drive' | 'bay' | 'balcony';
export interface R { x: number; y: number; w: number; h: number }
/**
 * A room: `r` is its whole extent (its size on the label); `parts` the rectangles it is made of when it is not one
 * (a bedroom with its washroom cut from a corner, the living room running on as the dining space).
 */
export interface Room { kind: RoomKind; name: Pair; r: R; parts?: R[]; flat: number | null; /** A short name for a small drawing. */ short?: Pair }
/** A door in a wall line: from `at` along the wall for `width`; it swings to the side `swing` (+1: +y or +x). */
export interface Door { at: P; width: number; along: 'x' | 'y'; swing: 1 | -1; height: number }
export interface Win { a: P; b: P; height: number }
export interface Check { ok: boolean; text: Pair }

export interface PlanOption {
  id: 'middle' | 'back' | 'flipped';
  name: Pair;
  view: View;
  parking: View | null;
  rooms: Room[];
  doors: Door[];
  windows: Win[];
  balconies: R[];
  /** The plan's walls on one floor (centre lines, every wall once) and its door and window area, per floor. */
  wallM: number;
  openingM2: number;
  /** The estimate's, for the comparison. */
  estimateWallM: number;
  estimateOpeningM2: number;
  checks: Check[];
  footprint: { lengthM: number; widthM: number };
  core: R | null;
  stairs: number;
  lifts: number;
  parkingBays: number | null;
}

const STAIR = { w: 2.7, d: 5.4 };
const LIFT = { w: 2.0, d: 2.2 };
const DOOR = { main: 1.0, room: 0.9, wet: 0.75, balcony: 1.5, height: 2.1 };
const WINDOW = { bed: [1.5, 1.5], living: [1.8, 1.5], kitchen: [1.0, 1.2], wet: [0.6, 0.6] } as const;
const WASH = { w: 1.5, d: 2.2 };
const BALCONY_DEPTH = 1.2;
const PASSAGE = 1.0;
const BAY = { w: 2.5, d: 5.0, drive: 6.0 };
const HIGH_M = 33;
const LIFT_FROM = 6;

const W = (bn: string, en: string): Pair => [bn, en];
const bnNo = (k: number) => num('bn', k);
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
export const partsOf = (q: { r: R; parts?: R[] }) => q.parts ?? [q.r];
export function bbox(rs: R[]): R {
  const x0 = Math.min(...rs.map((r) => r.x)); const y0 = Math.min(...rs.map((r) => r.y));
  return { x: x0, y: y0, w: Math.max(...rs.map((r) => r.x + r.w)) - x0, h: Math.max(...rs.map((r) => r.y + r.h)) - y0 };
}
const areaOfRoom = (q: { r: R; parts?: R[] }) => partsOf(q).reduce((a, p) => a + p.w * p.h, 0);

/** An interval list less one interval. */
function cut(spans: [number, number][], [s, e]: [number, number]): [number, number][] {
  return spans.flatMap(([a, b]): [number, number][] => (e <= a + 1e-9 || s >= b - 1e-9 ? [[a, b]] : [...(s > a ? [[a, s] as [number, number]] : []), ...(e < b ? [[e, b] as [number, number]] : [])]));
}

/**
 * Every wall once, as segments: the edges of each room (not those between two parts of one room), overlapping pieces
 * on one line joined.
 */
export function wallSegments(rooms: { r: R; parts?: R[] }[]): { a: P; b: P }[] {
  const lines = new Map<string, { h: boolean; at: number; spans: [number, number][] }>();
  const k = (v: number) => (Math.round(v * 1000) / 1000).toFixed(3);
  for (const q of rooms) {
    const parts = partsOf(q);
    const edges = parts.flatMap((p, idx) => [
      { h: true, at: p.y, s: p.x, e: p.x + p.w, idx }, { h: true, at: p.y + p.h, s: p.x, e: p.x + p.w, idx },
      { h: false, at: p.x, s: p.y, e: p.y + p.h, idx }, { h: false, at: p.x + p.w, s: p.y, e: p.y + p.h, idx },
    ]);
    for (const ed of edges) {
      let spans: [number, number][] = [[ed.s, ed.e]];
      for (const o of edges) if (o.idx !== ed.idx && o.h === ed.h && Math.abs(o.at - ed.at) < 1e-6) spans = cut(spans, [o.s, o.e]);
      const key = `${ed.h ? 'h' : 'v'}${k(ed.at)}`;
      const line = lines.get(key) ?? { h: ed.h, at: ed.at, spans: [] };
      line.spans.push(...spans.filter(([a, b]) => b - a > 1e-6));
      lines.set(key, line);
    }
  }
  const out: { a: P; b: P }[] = [];
  for (const { h, at, spans } of lines.values()) {
    if (!spans.length) continue;
    spans.sort((a, b) => a[0] - b[0]);
    let [s, e] = spans[0];
    const flush = () => out.push(h ? { a: { x: s, y: at }, b: { x: e, y: at } } : { a: { x: at, y: s }, b: { x: at, y: e } });
    for (const [a, b] of spans.slice(1)) {
      if (a <= e + 1e-6) e = Math.max(e, b);
      else { flush(); [s, e] = [a, b]; }
    }
    flush();
  }
  return out;
}
export const wallLength = (rooms: { r: R; parts?: R[] }[]) => wallSegments(rooms).reduce((a, s) => a + Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y), 0);

interface Ctx {
  i: Inputs; lang: Lang; rules: DesignRules;
  L: number; D: number;
  rooms: Room[]; doors: Door[]; windows: Win[]; balconies: R[]; checks: Check[];
}

/**
 * One flat in the full depth of the footprint, laid out in its own frame (the living room at the bottom, the way in on
 * the right) and then turned: `living` 'top' puts the living room at the back, `entry` 'left' mirrors it.
 *
 * The front band is the living room with the kitchen beside it on the outer side. The bedrooms stand along the back
 * wall, two or three across, each with its washroom cut from a front corner (two washrooms meet back to back at most).
 * A passage in front of them and a dining space down the entry side belong to the living room; further bedrooms stand
 * along the outer side wall, opening onto the dining space; a common washroom only when there are more washrooms than
 * bedrooms.
 */
function flat(c: Ctx, f: R, no: number, flats: number, living: 'top' | 'bottom', entry: 'left' | 'right' | 'front', lobby: [number, number] | null) {
  const { i } = c;
  const fw = f.w; const fh = f.h;
  const mx = entry === 'left'; const my = living === 'top';
  const mapR = (r: R): R => ({ x: f.x + (mx ? fw - r.x - r.w : r.x), y: f.y + (my ? fh - r.y - r.h : r.y), w: r.w, h: r.h });
  const mapP = (p: P): P => ({ x: f.x + (mx ? fw - p.x : p.x), y: f.y + (my ? fh - p.y : p.y) });
  const door = (at: P, width: number, along: 'x' | 'y', swing: 1 | -1) => {
    let { x, y } = at; let s: number = swing;
    if (along === 'x') { if (mx) x = fw - at.x - width; if (my) { y = fh - at.y; s = -s; } }
    else { if (mx) { x = fw - at.x; s = -s; } if (my) y = fh - at.y - width; }
    c.doors.push({ at: { x: f.x + x, y: f.y + y }, width, along, swing: s as 1 | -1, height: DOOR.height });
  };
  const win = (a: P, b: P, height: number) => c.windows.push({ a: mapP(a), b: mapP(b), height });
  const room = (kind: RoomKind, name: Pair, parts: R[], short?: Pair) => {
    const m = parts.filter((p) => p.w > 1e-3 && p.h > 1e-3).map(mapR);
    c.rooms.push({ kind, name, r: bbox(m), parts: m.length > 1 ? m : undefined, flat: no, short });
  };
  const label = flats > 1 ? W(`ফ্ল্যাট ${bnNo(no)}: `, `Flat ${no}: `) : W('', '');
  const beds = Math.max(0, Math.round(Number(i.bedrooms) || 0));
  const baths = Math.max(0, Math.round(Number(i.washrooms) || 0));
  const kitchen = Math.round(Number(i.kitchens) || 0) > 0;
  let balconies = Math.max(0, Math.round(Number(i.balconies) || 0));
  const attached = Math.min(beds, baths);
  const common = Math.max(0, baths - attached);

  // The front band: the living room, the kitchen on the outer side.
  const Ld = beds > 0 ? clamp(fh * 0.32, 3.6, 4.8) : fh;
  const kw = kitchen ? clamp(fw * 0.35, 2.4, 3.2) : 0;
  const livingParts: R[] = [{ x: kw, y: fh - Ld, w: fw - kw, h: Ld }];
  if (kitchen) {
    room('kitchen', W('রান্নাঘর', 'Kitchen'), [{ x: 0, y: fh - Ld, w: kw, h: Ld }]);
    door({ x: kw, y: fh - Ld + 0.3 }, DOOR.room, 'y', -1);
    win({ x: kw / 2 - WINDOW.kitchen[0] / 2, y: fh }, { x: kw / 2 + WINDOW.kitchen[0] / 2, y: fh }, WINDOW.kitchen[1]);
  }

  let bathsLeft = attached;
  if (beds > 0) {
    const cols = Math.max(1, Math.min(beds, Math.floor(fw / 3.0)));
    const rest = beds - cols;
    // With every bedroom in the back row they take the spare depth, up to 4.2 m.
    const cw0 = fw / cols;
    const cut0 = attached > 0 ? Math.min(WASH.w, cw0 * 0.45) * WASH.d : 0;
    const minBed = roomMinimum(c.rules, 'bedroom')?.areaM2 ?? 0;
    // Deep enough for the smallest bedroom (with its washroom cut out), leaving the side column at least 3 m.
    const need = minBed > 0 ? (minBed + cut0) / cw0 : 0;
    const Bd = rest === 0 && common === 0 ? clamp(Math.max(fh - Ld - PASSAGE, need), 3.0, 4.2)
      : Math.min(Math.max(clamp(fh * 0.3, 3.0, 4.0), need), Math.max(clamp(fh * 0.3, 3.0, 4.0), fh - Ld - PASSAGE - 3.0));
    const dw = rest > 0 || common > 0 ? clamp(fw * 0.42, 2.4, 3.6) : fw;
    const oc = fw - dw;
    const Md = fh - Ld - Bd - PASSAGE;
    // The passage in front of the back bedrooms and the dining space down the entry side: part of the living room.
    livingParts.push({ x: 0, y: Bd, w: fw, h: PASSAGE });
    if (Md > 0.05) livingParts.push({ x: oc, y: Bd + PASSAGE, w: dw, h: Md });
    // The back row.
    const cw = fw / cols;
    for (let k = 0; k < cols; k += 1) {
      const x0 = k * cw;
      const bath = bathsLeft > 0;
      if (bath) bathsLeft -= 1;
      const right = k % 2 === 0; // the washroom in the front corner nearer the next bedroom
      const ww = bath ? Math.min(WASH.w, cw * 0.45) : 0; const wd = bath ? Math.min(WASH.d, Bd - 1.0) : 0;
      const wx = right ? x0 + cw - ww : x0;
      room('bedroom', W(`শোবার ঘর ${bnNo(k + 1)}`, `Bedroom ${k + 1}`), bath
        ? [right ? { x: x0, y: 0, w: cw - ww, h: Bd } : { x: x0 + ww, y: 0, w: cw - ww, h: Bd }, { x: wx, y: 0, w: ww, h: Bd - wd }]
        : [{ x: x0, y: 0, w: cw, h: Bd }], W(`শোবার ${bnNo(k + 1)}`, `Bed ${k + 1}`));
      // The door from the passage, at the end away from the washroom.
      door({ x: right ? x0 + 0.25 : x0 + cw - 0.25 - DOOR.room, y: Bd }, DOOR.room, 'x', -1);
      if (bath) {
        room('washroom', W('বাথরুম', 'Washroom'), [{ x: wx, y: Bd - wd, w: ww, h: wd }]);
        door({ x: right ? wx : wx + ww, y: Bd - wd + 0.25 }, Math.min(DOOR.wet, wd - 0.4), 'y', right ? 1 : -1);
      }
      // On the back wall a balcony while there are more than the living room's left, else a window.
      const freeX = right ? x0 : x0 + ww; const free = cw - ww;
      if (balconies > 1) {
        const bw = Math.min(free - 0.4, 3.0);
        c.balconies.push(mapR({ x: freeX + (free - bw) / 2, y: -BALCONY_DEPTH, w: bw, h: BALCONY_DEPTH }));
        door({ x: freeX + (free - DOOR.room) / 2, y: 0 }, DOOR.room, 'x', 1);
        balconies -= 1;
      } else {
        const wl = Math.min(WINDOW.bed[0], free - 0.6);
        win({ x: freeX + (free - wl) / 2, y: 0 }, { x: freeX + (free + wl) / 2, y: 0 }, WINDOW.bed[1]);
      }
    }
    // The outer side column: the other bedrooms, then the common washrooms; what is left is dining space.
    if (oc > 0.05 && Md > 0.05) {
      const washD = common > 0 ? Math.min(1.8, Md / (rest + common)) : 0;
      const bedH = rest > 0 ? (Md - common * washD) / rest : 0;
      let y = Bd + PASSAGE;
      for (let k = 0; k < rest; k += 1) {
        const bath = bathsLeft > 0;
        if (bath) bathsLeft -= 1;
        const ww = bath ? Math.min(WASH.w, oc * 0.4) : 0; const wd = bath ? Math.min(WASH.d, bedH - 1.0) : 0;
        // The washroom in the outer corner at the far end from the door; the door near the passage.
        room('bedroom', W(`শোবার ঘর ${bnNo(cols + k + 1)}`, `Bedroom ${cols + k + 1}`), bath
          ? [{ x: ww, y, w: oc - ww, h: bedH }, { x: 0, y, w: ww, h: bedH - wd }]
          : [{ x: 0, y, w: oc, h: bedH }], W(`শোবার ${bnNo(cols + k + 1)}`, `Bed ${cols + k + 1}`));
        door({ x: oc, y: y + 0.25 }, DOOR.room, 'y', -1);
        const wl = Math.min(WINDOW.bed[0], bedH - wd - 0.5);
        if (wl > 0.5) win({ x: 0, y: y + (bedH - wd - wl) / 2 }, { x: 0, y: y + (bedH - wd + wl) / 2 }, WINDOW.bed[1]);
        if (bath) {
          room('washroom', W('বাথরুম', 'Washroom'), [{ x: 0, y: y + bedH - wd, w: ww, h: wd }]);
          door({ x: ww, y: y + bedH - wd + 0.25 }, Math.min(DOOR.wet, wd - 0.4), 'y', -1);
          win({ x: 0, y: y + bedH - wd / 2 - WINDOW.wet[0] / 2 }, { x: 0, y: y + bedH - wd / 2 + WINDOW.wet[0] / 2 }, WINDOW.wet[1]);
        }
        y += bedH;
      }
      for (let k = 0; k < common; k += 1) {
        const w2 = Math.min(oc, 2.0);
        room('washroom', W('বাথরুম', 'Washroom'), [{ x: oc - w2, y, w: w2, h: washD }]);
        door({ x: oc, y: y + (washD - DOOR.wet) / 2 }, Math.min(DOOR.wet, washD - 0.2), 'y', -1);
        if (w2 >= oc - 0.01) win({ x: 0, y: y + washD / 2 - WINDOW.wet[0] / 2 }, { x: 0, y: y + washD / 2 + WINDOW.wet[0] / 2 }, WINDOW.wet[1]);
        if (w2 < oc - 0.01) livingParts.push({ x: 0, y, w: oc - w2, h: washD });
        y += washD;
      }
      if (rest === 0 && common === 0) livingParts.push({ x: 0, y: Bd + PASSAGE, w: oc, h: Md });
    }
  }
  room('living', flats > 1 ? W(`বসার ও খাবার ঘর, ফ্ল্যাট ${bnNo(no)}`, `Living and dining, flat ${no}`) : W('বসার ও খাবার ঘর', 'Living and dining'), livingParts, W('বসার ঘর', 'Living'));
  // The living room's front: its balcony, or a window.
  const front = livingParts[0];
  if (balconies > 0) {
    const bw = Math.min(front.w - 0.6, 3.6);
    c.balconies.push(mapR({ x: front.x + (front.w - bw) / 2, y: fh, w: bw, h: BALCONY_DEPTH }));
    door({ x: front.x + (front.w - DOOR.balcony) / 2, y: fh }, DOOR.balcony, 'x', -1);
  } else {
    const wl = Math.min(WINDOW.living[0], front.w - 0.6);
    win({ x: front.x + (front.w - wl) / 2, y: fh }, { x: front.x + (front.w + wl) / 2, y: fh }, WINDOW.living[1]);
  }
  // The flat's own door: from the lobby on the entry side, or from the road with no core.
  if (entry === 'front') {
    door({ x: fw - 0.3 - DOOR.main, y: fh }, DOOR.main, 'x', -1);
    return;
  }
  // Where the entry side meets the lobby (the lobby in the flat's frame); the living room runs from the passage down.
  const toLocal = (g: number) => (my ? fh - (g - f.y) : g - f.y);
  const span = lobby ? [toLocal(lobby[0]), toLocal(lobby[1])].sort((a, b) => a - b) : [0, fh];
  const reach = beds > 0 ? Math.min(...livingParts.map((p) => p.y)) : 0; // the living room's top on the entry side
  const lo = Math.max(reach, span[0]) + 0.2; const hi = Math.min(fh, span[1]) - 0.2;
  const ok = hi - lo >= DOOR.main;
  door({ x: fw, y: ok ? (lo + hi - DOOR.main) / 2 : fh - Ld / 2 - DOOR.main / 2 }, DOOR.main, 'y', -1);
  if (!ok) c.checks.push({ ok: false, text: W(`${label[0] || 'ফ্ল্যাট: '}লবি থেকে বসার ঘরে সরাসরি ঢোকা যায় না।`, `${label[1] || 'The flat: '}the living room cannot be entered straight from the lobby.`) });
}

export interface PlanInputs { i: Inputs; r: Result; rules: DesignRules; lang: Lang }

/** The options for this building: two or three, the first the usual one. */
export function planOptions(p: PlanInputs): PlanOption[] {
  const ids: PlanOption['id'][] = ['middle', 'back', 'flipped'];
  const one = p.i.buildingType === 'room';
  const all = (one ? ids.slice(0, 1) : ids).map((id) => buildOption(p, id));
  // The third (bedrooms at the front) only when its flats can be entered from the lobby.
  return all.filter((o) => o.id !== 'flipped' || !o.checks.some((c) => !c.ok && c.text[1].includes('cannot be entered')));
}

function buildOption({ i, r, rules, lang }: PlanInputs, id: PlanOption['id']): PlanOption {
  const grid = columnGrid(i);
  const L = grid.lengthM; const D = grid.widthM;
  const c: Ctx = { i, lang, rules, L, D, rooms: [], doors: [], windows: [], balconies: [], checks: [] };
  const floors = Math.max(1, Math.round(Number(i.floors) || 1));
  const h = Number(i.columnHeight) || 3;
  const heightM = floors * h;
  const stairs = hasStair(i) ? Math.max(0, Math.round(Number(i.stairCount ?? 1) || 0)) : 0;
  const lifts = hasLift(i) ? Math.max(1, Math.round(Number(r.volumes.lifts) || 1)) : 0;
  const room = i.buildingType === 'room';
  const flats = Math.max(1, Math.round(Number(i.units) || 1));

  // The core: stairs and lifts side by side across, in a column the full depth with the lobby in front.
  const coreRooms = stairs + lifts;
  let core: R | null = null;
  if (coreRooms > 0 && !room) {
    const stack = stairs * STAIR.w + lifts * LIFT.w > L / 3 && stairs > 0 && lifts > 0;
    const coreW = stack ? Math.max(stairs * STAIR.w, lifts * LIFT.w) : stairs * STAIR.w + lifts * LIFT.w;
    const coreD = Math.min(D - 2, stack ? STAIR.d + LIFT.d : Math.max(stairs ? STAIR.d : 0, lifts ? LIFT.d : 0));
    const x0 = flats === 1 ? 0 : (L - coreW) / 2;
    // In the middle, the core rooms in the middle of the depth with a store behind; at the back, against the back wall.
    const y0 = id === 'back' || id === 'flipped' ? 0 : Math.max(0, (D - coreD) / 2 - 0.6);
    core = { x: x0, y: 0, w: coreW, h: D };
    let sx = x0;
    for (let k = 0; k < stairs; k += 1) {
      c.rooms.push({ kind: 'stair', name: W(stairs > 1 ? `সিঁড়ি ${bnNo(k + 1)}` : 'সিঁড়ি', stairs > 1 ? `Stair ${k + 1}` : 'Stair'), r: { x: sx, y: y0, w: STAIR.w, h: Math.min(STAIR.d, coreD) }, flat: null });
      sx += STAIR.w;
    }
    let lx = stack ? x0 : sx;
    const ly = stack ? y0 + Math.min(STAIR.d, coreD) : y0;
    for (let k = 0; k < lifts; k += 1) {
      c.rooms.push({ kind: 'lift', name: W(lifts > 1 ? `লিফট ${bnNo(k + 1)}` : 'লিফট', lifts > 1 ? `Lift ${k + 1}` : 'Lift'), r: { x: lx, y: ly, w: LIFT.w, h: LIFT.d }, flat: null });
      lx += LIFT.w;
    }
    const used = c.rooms.filter((q) => q.kind === 'stair' || q.kind === 'lift').map((q) => q.r);
    const top = Math.min(...used.map((q) => q.y)); const bottom = Math.max(...used.map((q) => q.y + q.h));
    if (top > 0.3) c.rooms.push({ kind: 'store', name: W('স্টোর ও শ্যাফট', 'Store and shaft'), r: { x: x0, y: 0, w: coreW, h: top }, flat: null });
    // Any gap beside the stairs or lifts belongs to the lobby, in front of the core.
    const lobbyParts: R[] = [{ x: x0, y: bottom, w: coreW, h: D - bottom }];
    if (!stack && lifts && stairs && STAIR.d > LIFT.d) lobbyParts.push({ x: x0 + stairs * STAIR.w, y: ly + LIFT.d, w: lifts * LIFT.w, h: bottom - ly - LIFT.d });
    c.rooms.push({ kind: 'lobby', name: W('লবি', 'Lobby'), r: bbox(lobbyParts), parts: lobbyParts.length > 1 ? lobbyParts : undefined, flat: null });
    // The lobby's door to the road side: the building's entrance.
    c.doors.push({ at: { x: x0 + (coreW - DOOR.main * 1.2) / 2, y: D }, width: DOOR.main * 1.2, along: 'x', swing: -1, height: DOOR.height });
  }

  // The flats: on either side of the core, or beside it for one flat.
  const living: 'top' | 'bottom' = id === 'flipped' ? 'top' : 'bottom';
  if (room) {
    const w = L / flats;
    for (let k = 0; k < flats; k += 1) {
      const rr = { x: k * w, y: 0, w, h: D };
      c.rooms.push({ kind: 'room', name: W(flats > 1 ? `ঘর ${bnNo(k + 1)}` : 'ঘর', flats > 1 ? `Room ${k + 1}` : 'Room'), r: rr, flat: k + 1 });
      c.doors.push({ at: { x: rr.x + 0.3, y: D }, width: DOOR.room, along: 'x', swing: -1, height: DOOR.height });
      const wl = Math.min(WINDOW.bed[0], w - 1.4);
      if (wl > 0.4) c.windows.push({ a: { x: rr.x + w - 0.3 - wl, y: D }, b: { x: rr.x + w - 0.3, y: D }, height: WINDOW.bed[1] });
      const wb = Math.min(WINDOW.bed[0], w - 0.6);
      c.windows.push({ a: { x: rr.x + (w - wb) / 2, y: 0 }, b: { x: rr.x + (w + wb) / 2, y: 0 }, height: WINDOW.bed[1] });
    }
  } else {
    const leftCount = core ? (flats === 1 ? 0 : Math.ceil(flats / 2)) : flats;
    const bands: { x0: number; x1: number; count: number; entry: 'left' | 'right' | 'front' }[] = core
      ? [{ x0: 0, x1: core.x, count: leftCount, entry: 'right' }, { x0: core.x + core.w, x1: L, count: flats - leftCount, entry: 'left' }]
      : [{ x0: 0, x1: L, count: flats, entry: 'front' }];
    let no = 0;
    const lobbyRooms = c.rooms.filter((q) => q.kind === 'lobby');
    const lobby: [number, number] | null = lobbyRooms.length ? [Math.min(...lobbyRooms.map((q) => q.r.y)), Math.max(...lobbyRooms.map((q) => q.r.y + q.r.h))] : null;
    for (const b of bands) {
      if (b.count <= 0 || b.x1 - b.x0 < 0.5) continue;
      const fw = (b.x1 - b.x0) / b.count;
      for (let k = 0; k < b.count; k += 1) {
        no += 1;
        flat(c, { x: b.x0 + k * fw, y: 0, w: fw, h: D }, no, flats, living, b.entry, lobby);
      }
      if (b.count > 1 && b.entry !== 'front') c.checks.push({ ok: false, text: W(
        'এক পাশে একাধিক ফ্ল্যাট: দূরের ফ্ল্যাটে যেতে করিডোর লাগবে; স্থপতির সাথে নকশা ঠিক করুন।',
        'More than one flat on a side: the far flats need a corridor; settle the layout with the architect.') });
    }
    if (flats > 1 && L / flats < 6) c.checks.push({ ok: false, text: W('ফ্ল্যাটগুলো খুব সরু (৬ মিটারের কম)।', 'The flats are very narrow (under 6 m).') });
  }

  // The rule checks.
  const checkRooms = (kind: RoomKind, rule: string, name: Pair) => {
    const m = roomMinimum(rules, rule);
    if (!m) return;
    const rs = c.rooms.filter((q) => q.kind === kind);
    if (!rs.length) return;
    // The area of all its parts; the width across its whole extent.
    const small = rs.filter((q) => areaOfRoom(q) < m.areaM2 - 1e-6 || Math.min(q.r.w, q.r.h) < m.widthM - 1e-6);
    const smallest = rs.reduce((a, q) => (areaOfRoom(q) < areaOfRoom(a) ? q : a));
    const sq = (q: Room) => Math.round(areaOfRoom(q) * SQFT_PER_M2);
    c.checks.push({ ok: small.length === 0, text: small.length === 0
      ? W(`${name[0]} কমপক্ষে ${num('bn', m.areaM2 * SQFT_PER_M2)} বর্গফুট, ${num('bn', m.widthM / FT, 1)} ফুট চওড়া: ঠিক আছে।`, `${name[1]} at least ${Math.round(m.areaM2 * SQFT_PER_M2)} sq ft and ${Math.round((m.widthM / FT) * 10) / 10} ft wide: met.`)
      : W(`${name[0]} ছোট: সবচেয়ে ছোটটি ${num('bn', sq(smallest))} বর্গফুট (${sizeText('bn', smallest.r.w, smallest.r.h)}), দরকার কমপক্ষে ${num('bn', m.areaM2 * SQFT_PER_M2)} বর্গফুট ও ${num('bn', m.widthM / FT, 1)} ফুট চওড়া।`,
        `${name[1]} too small: the smallest is ${sq(smallest)} sq ft (${sizeText('en', smallest.r.w, smallest.r.h)}); at least ${Math.round(m.areaM2 * SQFT_PER_M2)} sq ft and ${Math.round((m.widthM / FT) * 10) / 10} ft wide are needed.`) });
  };
  checkRooms('bedroom', 'bedroom', W('শোবার ঘর', 'Bedrooms'));
  checkRooms('living', 'living', W('বসার ঘর', 'Living rooms'));
  checkRooms('kitchen', 'kitchen', W('রান্নাঘর', 'Kitchens'));
  checkRooms('washroom', 'washroom', W('বাথরুম', 'Washrooms'));
  // Whether a stretch (a door, a window) lies on an edge of one of the room's parts.
  const e = 0.02;
  const onEdge = (q: Room, along: 'x' | 'y', at: number, s0: number, s1: number) => partsOf(q).some((p) => along === 'x'
    ? (Math.abs(at - p.y) < e || Math.abs(at - (p.y + p.h)) < e) && s0 >= p.x - e && s1 <= p.x + p.w + e
    : (Math.abs(at - p.x) < e || Math.abs(at - (p.x + p.w)) < e) && s0 >= p.y - e && s1 <= p.y + p.h + e);
  const doorOn = (q: Room) => c.doors.some((d) => (d.along === 'x' ? onEdge(q, 'x', d.at.y, d.at.x, d.at.x + d.width) : onEdge(q, 'y', d.at.x, d.at.y, d.at.y + d.width)));
  const needDoor = c.rooms.filter((q) => ['bedroom', 'washroom', 'kitchen', 'living', 'room', 'lobby'].includes(q.kind));
  const noDoor = needDoor.filter((q) => !doorOn(q));
  c.checks.push({ ok: noDoor.length === 0, text: noDoor.length === 0 ? W('প্রতিটি ঘরে দরজা আছে।', 'Every room has a door.')
    : W(`${num('bn', noDoor.length)}টি ঘরে দরজা নেই।`, `${noDoor.length} ${noDoor.length === 1 ? 'room has' : 'rooms have'} no door.`) });
  // Rooms people live in have a window (or a balcony door) on an outer wall.
  const outer = (along: 'x' | 'y', at: number) => (along === 'x' ? at < e || at > D - e : at < e || at > L - e);
  const lit = (q: Room) => c.windows.some((w) => {
    const along = Math.abs(w.a.y - w.b.y) < 1e-6 ? 'x' : 'y';
    const at = along === 'x' ? w.a.y : w.a.x;
    const [s0, s1] = along === 'x' ? [Math.min(w.a.x, w.b.x), Math.max(w.a.x, w.b.x)] : [Math.min(w.a.y, w.b.y), Math.max(w.a.y, w.b.y)];
    return onEdge(q, along, at, s0, s1);
  }) || c.doors.some((d) => outer(d.along, d.along === 'x' ? d.at.y : d.at.x) && (d.along === 'x' ? onEdge(q, 'x', d.at.y, d.at.x, d.at.x + d.width) : onEdge(q, 'y', d.at.x, d.at.y, d.at.y + d.width))
    && c.balconies.some((b) => d.along === 'x' && d.at.x >= b.x - e && d.at.x + d.width <= b.x + b.w + e));
  // A window drawn on a wall between two flats is no window: only windows on the outer walls count.
  const inner = c.windows.filter((w) => !(Math.abs(w.a.y - w.b.y) < 1e-6 ? outer('x', w.a.y) : outer('y', w.a.x)));
  c.windows.splice(0, c.windows.length, ...c.windows.filter((w) => !inner.includes(w)));
  const dark = c.rooms.filter((q) => ['bedroom', 'living', 'kitchen', 'room'].includes(q.kind) && !lit(q));
  c.checks.push({ ok: dark.length === 0, text: dark.length === 0 ? W('থাকার প্রতিটি ঘরে বাইরের দেয়ালে জানালা বা বারান্দার দরজা আছে।', 'Every room has a window or a balcony door on an outer wall.')
    : W(`${num('bn', dark.length)}টি ঘরে বাইরের দেয়ালে জানালা নেই (মাঝের ফ্ল্যাটে এমন হয়); স্থপতির সাথে দেখুন।`, `${dark.length} ${dark.length === 1 ? 'room has' : 'rooms have'} no window on an outer wall (as in a flat between others); check with the architect.`) });
  // The kitchen beside the dining room: they share a wall.
  const share = (a: R, b: R) => {
    const v = (Math.abs(a.x + a.w - b.x) < e || Math.abs(b.x + b.w - a.x) < e) && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.5;
    const h = (Math.abs(a.y + a.h - b.y) < e || Math.abs(b.y + b.h - a.y) < e) && Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.5;
    return v || h;
  };
  const kitchens = c.rooms.filter((q) => q.kind === 'kitchen');
  const nextTo = kitchens.every((k) => c.rooms.some((q) => q.kind === 'living' && q.flat === k.flat && partsOf(q).some((p) => share(k.r, p))));
  if (kitchens.length) c.checks.push({ ok: nextTo, text: nextTo ? W('রান্নাঘর খাবার ঘরের পাশে।', 'The kitchen is beside the dining room.') : W('রান্নাঘর খাবার ঘরের পাশে নয়।', 'A kitchen is not beside the dining room.') });
  // No row of washrooms: three or more side by side.
  const wet = c.rooms.filter((q) => q.kind === 'washroom').sort((a, b) => a.r.y - b.r.y || a.r.x - b.r.x);
  let run = 1; let longest = wet.length ? 1 : 0;
  for (let k = 1; k < wet.length; k += 1) {
    run = Math.abs(wet[k - 1].r.x + wet[k - 1].r.w - wet[k].r.x) < e && Math.abs(wet[k - 1].r.y - wet[k].r.y) < e ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  if (wet.length) c.checks.push({ ok: longest < 3, text: longest < 3 ? W('বাথরুম শোবার ঘরের সাথে, সারি করে নয়।', 'Washrooms go with the bedrooms, not in a row.') : W('তিন বা বেশি বাথরুম পাশাপাশি সারিতে।', 'Three or more washrooms stand in a row.') });
  // The core: in the middle or at the back; stairs and lifts by height.
  if (core) c.checks.push({ ok: true, text: flats === 1 ? W('সিঁড়ি-লিফট এক পাশে (একটি ফ্ল্যাট)।', 'Stairs and lifts at one side (one flat).') : id === 'middle' ? W('সিঁড়ি-লিফট মাঝখানে।', 'Stairs and lifts in the middle.') : W('সিঁড়ি-লিফট মাঝখানে, পেছনের দেয়াল ঘেঁষে।', 'Stairs and lifts in the middle, against the back wall.') });
  const highM = heightM > HIGH_M;
  if (!room && floors > 1) c.checks.push({ ok: !highM || stairs >= 2, text: highM
    ? (stairs >= 2 ? W(`ভবন ${num('bn', heightM, 1)} মিটার উঁচু (৩৩ মিটারের বেশি): দুটি সিঁড়ি আছে।`, `The building is ${Math.round(heightM * 10) / 10} m tall (over 33 m): it has two stairs.`)
      : W(`ভবন ${num('bn', heightM, 1)} মিটার উঁচু (৩৩ মিটারের বেশি): দুটি সিঁড়ি লাগবে, এস্টিমেটে ${num('bn', stairs)}টি।`, `The building is ${Math.round(heightM * 10) / 10} m tall (over 33 m): it needs two stairs; the estimate has ${stairs}.`))
    : W(`ভবন ${num('bn', heightM, 1)} মিটার উঁচু: একটি সিঁড়িই যথেষ্ট।`, `The building is ${Math.round(heightM * 10) / 10} m tall: one stair is enough.`) });
  if (!room && floors >= LIFT_FROM) c.checks.push({ ok: lifts > 0, text: lifts > 0 ? W(`${num('bn', floors)} তলা: লিফট আছে।`, `${floors} floors: there is a lift.`) : W(`${num('bn', floors)} তলা: ৬ তলা থেকে লিফট লাগে, এস্টিমেটে লিফট নেই।`, `${floors} floors: a lift is needed from 6 floors; the estimate has none.`) });

  // The measured walls and openings, and the estimate's.
  const wallM = wallLength(c.rooms);
  const openingM2 = c.doors.reduce((a, d) => a + d.width * d.height, 0) + c.windows.reduce((a, w) => a + Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) * w.height, 0);
  const estimateWallM = Number(r.volumes.wallLength) || Number(i.wallLength) || 0;
  const estimateOpeningM2 = openingArea(i);

  const name: Record<PlanOption['id'], Pair> = {
    middle: W('ক: সিঁড়ি মাঝখানে, বসার ঘর সামনে', 'A: core in the middle, living at the front'),
    back: W('খ: সিঁড়ি পেছনে, বসার ঘর সামনে', 'B: core at the back, living at the front'),
    flipped: W('গ: সিঁড়ি পেছনে, শোবার ঘর সামনে', 'C: core at the back, bedrooms at the front'),
  };
  if (room) name[id] = W('ঘর', flats > 1 ? 'Rooms' : 'Room');
  const view = planView(c, grid, core, name[id], lang);
  const parking = groundUse(i) === 'parking' ? parkingView(i, grid, c.rooms.filter((q) => q.kind === 'stair' || q.kind === 'lift'), core, lang) : null;
  return {
    id, name: name[id], view: view, parking: parking?.view ?? null, rooms: c.rooms, doors: c.doors, windows: c.windows, balconies: c.balconies,
    wallM, openingM2, estimateWallM, estimateOpeningM2, checks: c.checks, footprint: { lengthM: L, widthM: D }, core, stairs, lifts,
    parkingBays: parking?.bays ?? null,
  };
}

const TONE_OF: Partial<Record<RoomKind, Tone>> = { washroom: 'wet', stair: 'core', lift: 'core', lobby: 'core', store: 'core', bay: 'parking', drive: 'road', guard: 'core' };

/** A door's leaf and swing, and the gap it makes in the wall. */
export function doorItems(d: Door): VItem[] {
  const out: VItem[] = [];
  const hinge = d.at;
  if (d.along === 'x') {
    out.push({ kind: 'line', a: hinge, b: { x: hinge.x + d.width, y: hinge.y }, tone: 'room', w: 3.5 });
    out.push({ kind: 'line', a: hinge, b: { x: hinge.x, y: hinge.y + d.swing * d.width }, tone: 'door', w: 1.25 });
    out.push({ kind: 'arc', c: hinge, r: d.width, a0: 0, a1: (d.swing * Math.PI) / 2, tone: 'door' });
  } else {
    out.push({ kind: 'line', a: hinge, b: { x: hinge.x, y: hinge.y + d.width }, tone: 'room', w: 3.5 });
    out.push({ kind: 'line', a: hinge, b: { x: hinge.x + d.swing * d.width, y: hinge.y }, tone: 'door', w: 1.25 });
    out.push({ kind: 'arc', c: hinge, r: d.width, a0: Math.PI / 2, a1: d.swing > 0 ? 0 : Math.PI, tone: 'door' });
  }
  return out;
}

function columnsOf(i: Inputs, grid: ReturnType<typeof columnGrid>): VItem[] {
  const out: VItem[] = [];
  const cw = Number(i.columnWidth) || 0.3; const cd = Number(i.columnDepth) || 0.3;
  for (let a = 0; a < grid.columnsX; a += 1) for (let b = 0; b < grid.columnsY; b += 1) {
    const x = Math.min(grid.lengthM - cw / 2, Math.max(cw / 2, (grid.lengthM * a) / (grid.columnsX - 1)));
    const y = Math.min(grid.widthM - cd / 2, Math.max(cd / 2, (grid.widthM * b) / (grid.columnsY - 1)));
    out.push({ kind: 'poly', pts: rect(x - cw / 2, y - cd / 2, cw, cd), tone: 'column', fill: true, closed: true });
  }
  return out;
}

function roomLabel(items: VItem[], q: { name: Pair; r: R; parts?: R[]; short?: Pair }, lang: Lang, small = false) {
  // In the room's largest part; the size is the room's whole extent.
  const big = partsOf(q).reduce((a, p) => (p.w * p.h > a.w * a.h ? p : a));
  const cx = big.x + big.w / 2; const cy = big.y + big.h / 2;
  items.push({ kind: 'text', at: { x: cx, y: cy }, dy: -5, text: lang === 'bn' ? q.name[0] : q.name[1], px: small ? 10 : 11, tone: 'text', anchor: 'middle', bold: !small, maxW: big.w * 0.92, short: q.short ? (lang === 'bn' ? q.short[0] : q.short[1]) : undefined });
  items.push({ kind: 'text', at: { x: cx, y: cy }, dy: 9, text: sizeText(lang, q.r.w, q.r.h), px: 10, tone: 'note', anchor: 'middle', maxW: big.w * 0.92, maxH: big.h });
}

function planView(c: Ctx, grid: ReturnType<typeof columnGrid>, core: R | null, title: Pair, lang: Lang): View {
  const items: VItem[] = [];
  const { L, D } = c;
  for (const b of c.balconies) items.push({ kind: 'poly', pts: rect(b.x, b.y, b.w, b.h), tone: 'balcony', fill: true, closed: true });
  // Each room's parts filled, then its walls once (none between two parts of one room), the outer wall heavier.
  for (const q of c.rooms) for (const p of partsOf(q)) items.push({ kind: 'poly', pts: rect(p.x, p.y, p.w, p.h), tone: TONE_OF[q.kind] ?? 'room', fill: true, closed: true, w: 0 });
  for (const s of wallSegments(c.rooms)) items.push({ kind: 'line', a: s.a, b: s.b, tone: 'wall', w: 1.75 });
  items.push({ kind: 'poly', pts: rect(0, 0, L, D), tone: 'wall', closed: true, w: 3.5 });
  // Stair treads and lift crosses.
  for (const q of c.rooms) {
    if (q.kind === 'stair') {
      const mid = q.r.x + q.r.w / 2;
      items.push({ kind: 'line', a: { x: mid, y: q.r.y + 0.3 }, b: { x: mid, y: q.r.y + q.r.h - 1.2 }, tone: 'core', w: 1 });
      for (let y = q.r.y + 0.3; y < q.r.y + q.r.h - 1.2; y += 0.28) items.push({ kind: 'line', a: { x: q.r.x, y }, b: { x: q.r.x + q.r.w, y }, tone: 'core', w: 0.5 });
    } else if (q.kind === 'lift') {
      items.push({ kind: 'line', a: { x: q.r.x, y: q.r.y }, b: { x: q.r.x + q.r.w, y: q.r.y + q.r.h }, tone: 'core', w: 0.75 });
      items.push({ kind: 'line', a: { x: q.r.x + q.r.w, y: q.r.y }, b: { x: q.r.x, y: q.r.y + q.r.h }, tone: 'core', w: 0.75 });
    }
  }
  if (!isLoadBearing(c.i)) items.push(...columnsOf(c.i, grid));
  for (const w of c.windows) items.push({ kind: 'line', a: w.a, b: w.b, tone: 'window', w: 4 });
  for (const d of c.doors) items.push(...doorItems(d));
  for (const q of c.rooms) if (q.kind !== 'store' || q.r.h > 1) roomLabel(items, q, lang, q.r.w < 2.2);
  for (const b of c.balconies) items.push({ kind: 'text', at: { x: b.x + b.w / 2, y: b.y + b.h / 2 }, text: lang === 'bn' ? 'বারান্দা' : 'Balcony', px: 10, tone: 'note', anchor: 'middle' });
  // The overall sizes.
  items.push({ kind: 'dim', a: { x: 0, y: D }, b: { x: L, y: D }, text: `${num(lang, L / FT)} ${lang === 'bn' ? 'ফুট' : 'ft'} (${num(lang, L, 1)} ${lang === 'bn' ? 'মি' : 'm'})`, offset: c.balconies.some((b) => b.y >= D) ? 60 : 30 });
  items.push({ kind: 'dim', a: { x: L, y: D }, b: { x: L, y: 0 }, text: `${num(lang, D / FT)} ${lang === 'bn' ? 'ফুট' : 'ft'} (${num(lang, D, 1)} ${lang === 'bn' ? 'মি' : 'm'})`, offset: 30 });
  const legend: View['legend'] = [
    { tone: 'room', label: W('ঘর', 'Room') }, { tone: 'wet', label: W('বাথরুম', 'Washroom') }, { tone: 'core', label: W('সিঁড়ি, লিফট, লবি', 'Stairs, lifts, lobby') },
    { tone: 'balcony', label: W('বারান্দা', 'Balcony') }, { tone: 'window', label: W('জানালা', 'Window') }, { tone: 'door', label: W('দরজা', 'Door') }, { tone: 'column', label: W('কলাম', 'Column') },
  ];
  const notes: View['notes'] = [{ text: W('এস্টিমেটের জন্য নকশা, নির্মাণের জন্য নয়। ঘরের মাপ দেয়ালের মাঝ বরাবর।', 'A plan for the estimate, not for building. Room sizes are to the middle of the walls.') }];
  if (core === null && !c.rooms.some((q) => q.kind === 'room') && Number(c.i.floors) > 1) notes.push({ text: W('এস্টিমেটে সিঁড়ি নেই।', 'The estimate has no stair.'), warn: true });
  return { id: 'plan', title, items, bounds: boundsOf(items, 2.5), legend, north: 0, notes };
}

/** The parking floor: the core as above, car bays on both sides of a driveway along the length, a guard room. */
function parkingView(i: Inputs, grid: ReturnType<typeof columnGrid>, coreRooms: Room[], core: R | null, lang: Lang): { view: View; bays: number } {
  const items: VItem[] = [];
  const L = grid.lengthM; const D = grid.widthM;
  items.push({ kind: 'poly', pts: rect(0, 0, L, D), tone: 'parking', fill: true, closed: true, w: 1 });
  const rooms: { name: Pair; r: R; tone: Tone }[] = coreRooms.map((q) => ({ name: q.name, r: q.r, tone: 'core' as Tone }));
  if (core) {
    const bottom = Math.max(...coreRooms.map((q) => q.r.y + q.r.h));
    rooms.push({ name: W('লবি', 'Lobby'), r: { x: core.x, y: bottom, w: core.w, h: D - bottom }, tone: 'core' });
  }
  // The driveway along the length, in the middle of the depth; a row of bays behind and in front when they fit.
  const rows = D >= BAY.d * 2 + BAY.drive ? 2 : D >= BAY.d + BAY.drive ? 1 : 0;
  let bays = 0;
  if (rows > 0) {
    const driveY = rows === 2 ? (D - BAY.drive) / 2 : D - BAY.drive;
    items.push({ kind: 'poly', pts: rect(0, driveY, L, BAY.drive), tone: 'road', fill: true, closed: true });
    items.push({ kind: 'text', at: { x: L * 0.25, y: driveY + BAY.drive / 2 }, text: lang === 'bn' ? 'গাড়ি চলার পথ' : 'Driveway', px: 11, tone: 'text', anchor: 'middle', bold: true });
    const blocked = (x: number, y: number) => rooms.some((q) => x + BAY.w > q.r.x + 0.01 && x < q.r.x + q.r.w - 0.01 && y + BAY.d > q.r.y + 0.01 && y < q.r.y + q.r.h - 0.01);
    const ys = rows === 2 ? [driveY - BAY.d, driveY + BAY.drive] : [driveY - BAY.d];
    // The entry from the road: the front row keeps a driveway width clear at the far end from the core.
    const entryX = core && core.x + core.w / 2 > L / 2 ? 0 : L - BAY.drive;
    for (const y of ys) {
      for (let x = 0.3; x + BAY.w <= L - 0.3 + 1e-6; x += BAY.w) {
        if (blocked(x, y) || (y > driveY && x + BAY.w > entryX && x < entryX + BAY.drive)) continue;
        bays += 1;
        items.push({ kind: 'poly', pts: rect(x, y, BAY.w, BAY.d), tone: 'parking', closed: true, w: 1 });
        items.push({ kind: 'text', at: { x: x + BAY.w / 2, y: y + BAY.d / 2 }, text: num(lang, bays), px: 10, tone: 'note', anchor: 'middle' });
      }
    }
    if (rows === 2) items.push({ kind: 'poly', pts: rect(entryX, driveY + BAY.drive, BAY.drive, D - driveY - BAY.drive), tone: 'road', fill: true, closed: true });
    items.push({ kind: 'text', at: { x: entryX + BAY.drive / 2, y: D - 0.6 }, text: lang === 'bn' ? 'ঢোকার পথ' : 'Way in', px: 11, tone: 'text', anchor: 'middle', bold: true });
  }
  for (const q of rooms) {
    items.push({ kind: 'poly', pts: rect(q.r.x, q.r.y, q.r.w, q.r.h), tone: q.tone, fill: true, closed: true, w: 1.5 });
    roomLabel(items, q, lang, q.r.w < 2);
  }
  items.push({ kind: 'poly', pts: rect(0, 0, L, D), tone: 'wall', closed: true, w: 1.5, dash: true });
  items.push(...columnsOf(i, grid));
  items.push({ kind: 'dim', a: { x: 0, y: D }, b: { x: L, y: D }, text: `${num(lang, L / FT)} ${lang === 'bn' ? 'ফুট' : 'ft'} (${num(lang, L, 1)} ${lang === 'bn' ? 'মি' : 'm'})`, offset: 30 });
  items.push({ kind: 'dim', a: { x: L, y: D }, b: { x: L, y: 0 }, text: `${num(lang, D / FT)} ${lang === 'bn' ? 'ফুট' : 'ft'} (${num(lang, D, 1)} ${lang === 'bn' ? 'মি' : 'm'})`, offset: 30 });
  const notes: View['notes'] = [{ text: W(`নিচতলা খোলা, কলামের ওপর। প্রায় ${num('bn', bays)}টি গাড়ি (${num('bn', BAY.w / FT, 1)} × ${num('bn', BAY.d / FT, 1)} ফুটের জায়গা)।`,
    `The ground floor is open, on columns. About ${bays} ${bays === 1 ? 'car' : 'cars'} (${Math.round((BAY.w / FT) * 10) / 10} × ${Math.round((BAY.d / FT) * 10) / 10} ft bays).`) }];
  if (rows === 0) notes.push({ warn: true, text: W('ভবন গাড়ি রাখার জন্য যথেষ্ট গভীর নয়।', 'The building is not deep enough for car parking.') });
  notes.push({ text: W('গাড়ির জায়গা ও কলাম মিলিয়ে নিতে স্থপতির সাথে কথা বলুন।', 'Check the bays against the columns with the architect.') });
  return {
    view: { id: 'parking', title: W('নিচতলা: পার্কিং', 'Ground floor: parking'), items, bounds: boundsOf(items, 2.5),
      legend: [{ tone: 'parking', label: W('গাড়ির জায়গা', 'Car bay') }, { tone: 'road', label: W('গাড়ি চলার পথ', 'Driveway') }, { tone: 'core', label: W('সিঁড়ি, লিফট, লবি', 'Stairs, lifts, lobby') }, { tone: 'column', label: W('কলাম', 'Column') }],
      north: 0, notes },
    bays,
  };
}
