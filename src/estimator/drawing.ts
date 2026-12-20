/**
 * The 2D drawings of the estimate (full round, phase 4): a typical floor plan at 1:100 and a site plan at 1:200, as one
 * display list in millimetres on an A3 sheet, so the screen (React SVG), the PDF (pdf-lib) and the DXF file draw
 * exactly the same thing.
 *
 * Drawing standard: cut walls 0.5 mm, columns 0.6 mm and filled, thin lines 0.18 mm, dimensions 0.13 mm; grid lines
 * dash-dot with bubbles (A, B, C along the length, 1, 2, 3 across); overall and span dimensions; room names with their
 * areas; a north arrow, a scale bar and a title block that says "Preliminary, not for construction".
 *
 * Everything comes from the estimate: the column grid (piling.ts columnGrid), the flats per floor and their area, the
 * stairs and the lift, the walls' thickness. The room layout inside a flat is schematic (an even split of the rooms the
 * estimate counts) [VERIFY with the architect]: it shows the rooms, not a design.
 */
import { columnGrid } from './piling';
import { isLoadBearing, type Inputs, type Result } from './calc';
import { hasLift, hasStair } from './works';
import type { BuildingModel } from './buildingModel';

export interface P { x: number; y: number }
export type Layer = 'wall' | 'column' | 'grid' | 'dim' | 'text' | 'room' | 'core' | 'site' | 'frame';
export type Item =
  | { kind: 'line'; a: P; b: P; weight: number; layer: Layer; dash?: 'dashdot' | 'dash' }
  | { kind: 'poly'; points: P[]; weight: number; layer: Layer; fill?: 'solid' | 'grey' | 'white' | 'none'; closed?: boolean }
  | { kind: 'circle'; c: P; r: number; weight: number; layer: Layer }
  | { kind: 'text'; at: P; text: string; size: number; layer: Layer; anchor?: 'start' | 'middle' | 'end'; bold?: boolean };
export interface Sheet {
  title: string;
  /** 1:scale. */
  scale: number;
  width: number; height: number;
  items: Item[];
  /** What is drawn, counted, so the drawing can be checked against the estimate. */
  counts: { columns: number; stairs: number; lifts: number; flats: number; floorAreaSqft: number; rooms: number };
}
export interface Labels {
  lang: 'bn' | 'en';
  project: string;
  date: string;
}

export const WEIGHT = { cut: 0.5, column: 0.6, thin: 0.18, dim: 0.13, grid: 0.18, frame: 0.35 };
const A3 = { width: 420, height: 297 };
const STAIR = { width: 2.6, length: 5.5 };
const LIFT = { width: 2.0, length: 2.2 };
const SCALES = [50, 100, 150, 200, 250, 300, 400, 500, 1000];

const W = (lang: 'bn' | 'en', bn: string, en: string) => (lang === 'bn' ? bn : en);
const LATIN = (k: number) => (k < 26 ? String.fromCharCode(65 + k) : `${String.fromCharCode(64 + Math.floor(k / 26))}${String.fromCharCode(65 + (k % 26))}`);
const BANGLA = ['ক', 'খ', 'গ', 'ঘ', 'ঙ', 'চ', 'ছ', 'জ', 'ঝ', 'ট', 'ঠ', 'ড', 'ঢ', 'ত', 'থ', 'দ', 'ধ', 'ন', 'প', 'ফ', 'ব', 'ভ', 'ম', 'য', 'র', 'ল'];
/** Grid letters: A, B, C in English, ক, খ, গ in Bangla. */
const letter = (k: number, lang: 'bn' | 'en' = 'en') => (lang === 'bn' ? (k < BANGLA.length ? BANGLA[k] : `${BANGLA[Math.floor(k / BANGLA.length) - 1]}${BANGLA[k % BANGLA.length]}`) : LATIN(k));
const metre = (lang: 'bn' | 'en') => (lang === 'bn' ? 'মি' : 'm');
const n1 = (x: number) => String(Math.round(x * 10) / 10);
const n0 = (x: number) => Math.round(x).toLocaleString('en-IN');

/** The smallest standard scale, from the one asked, at which a size in metres fits the space in millimetres. */
function fitScale(wish: number, sizeM: { x: number; y: number }, space: { x: number; y: number }): number {
  return SCALES.find((s) => s >= wish && (sizeM.x * 1000) / s <= space.x && (sizeM.y * 1000) / s <= space.y) ?? SCALES[SCALES.length - 1];
}

/** The frame, the title block, the north arrow and the scale bar, common to both sheets. */
function sheetParts(items: Item[], title: string, scale: number, l: Labels, north: P) {
  const { width, height } = A3;
  items.push({ kind: 'poly', points: [{ x: 10, y: 10 }, { x: width - 10, y: 10 }, { x: width - 10, y: height - 10 }, { x: 10, y: height - 10 }], weight: WEIGHT.frame, layer: 'frame', closed: true });
  // The title block, bottom right.
  const x0 = width - 130; const y0 = height - 48;
  items.push({ kind: 'poly', points: [{ x: x0, y: y0 }, { x: width - 10, y: y0 }, { x: width - 10, y: height - 10 }, { x: x0, y: height - 10 }], weight: WEIGHT.frame, layer: 'frame', closed: true });
  items.push({ kind: 'line', a: { x: x0, y: y0 + 12 }, b: { x: width - 10, y: y0 + 12 }, weight: WEIGHT.thin, layer: 'frame' });
  items.push({ kind: 'text', at: { x: x0 + 4, y: y0 + 8 }, text: W(l.lang, 'প্রাথমিক, নির্মাণের জন্য নয়', 'Preliminary, not for construction'), size: 4, layer: 'text', bold: true });
  items.push({ kind: 'text', at: { x: x0 + 4, y: y0 + 19 }, text: title, size: 3.5, layer: 'text', bold: true });
  items.push({ kind: 'text', at: { x: x0 + 4, y: y0 + 25 }, text: l.project, size: 2.8, layer: 'text' });
  items.push({ kind: 'text', at: { x: x0 + 4, y: y0 + 31 }, text: `${W(l.lang, 'স্কেল', 'Scale')} 1:${scale}  ·  ${W(l.lang, 'এ৩', 'A3')}  ·  ${l.date}`, size: 2.8, layer: 'text' });
  items.push({ kind: 'text', at: { x: x0 + 4, y: y0 + 36 }, text: W(l.lang, 'মাপ মিটারে। প্রাথমিক এস্টিমেট থেকে আঁকা।', 'Dimensions in metres. Drawn from the preliminary estimate.'), size: 2.3, layer: 'text' });
  // The north arrow: up the sheet [VERIFY: the plot's real north comes from the survey].
  items.push({ kind: 'circle', c: north, r: 7, weight: WEIGHT.thin, layer: 'frame' });
  items.push({ kind: 'poly', points: [{ x: north.x, y: north.y - 9 }, { x: north.x + 3.5, y: north.y + 5 }, { x: north.x, y: north.y + 2 }, { x: north.x - 3.5, y: north.y + 5 }], weight: WEIGHT.thin, layer: 'frame', fill: 'solid', closed: true });
  items.push({ kind: 'text', at: { x: north.x, y: north.y - 11 }, text: W(l.lang, 'উত্তর', 'N'), size: 3, layer: 'text', anchor: 'middle', bold: true });
  // The scale bar: 5 parts of a round length.
  const step = scale <= 100 ? 1 : scale <= 200 ? 2 : 5;
  const part = (step * 1000) / scale;
  const sx = 20; const sy = height - 20;
  for (let k = 0; k < 5; k += 1) {
    items.push({ kind: 'poly', points: [{ x: sx + k * part, y: sy }, { x: sx + (k + 1) * part, y: sy }, { x: sx + (k + 1) * part, y: sy + 2 }, { x: sx + k * part, y: sy + 2 }], weight: WEIGHT.dim, layer: 'frame', fill: k % 2 ? 'none' : 'solid', closed: true });
    items.push({ kind: 'text', at: { x: sx + k * part, y: sy - 1.5 }, text: String(k * step), size: 2.2, layer: 'text', anchor: 'middle' });
  }
  items.push({ kind: 'text', at: { x: sx + 5 * part, y: sy - 1.5 }, text: `${5 * step} ${metre(l.lang)}`, size: 2.2, layer: 'text', anchor: 'middle' });
}

/** A dimension line from a to b (on paper), offset to one side, with ticks and the length in metres. */
function dimension(items: Item[], a: P, b: P, metres: number, offset: number) {
  const dx = b.x - a.x; const dy = b.y - a.y; const L = Math.hypot(dx, dy) || 1;
  const nx = -dy / L; const ny = dx / L;
  const p = { x: a.x + nx * offset, y: a.y + ny * offset }; const q = { x: b.x + nx * offset, y: b.y + ny * offset };
  items.push({ kind: 'line', a: p, b: q, weight: WEIGHT.dim, layer: 'dim' });
  for (const e of [a, b]) items.push({ kind: 'line', a: { x: e.x + nx * (offset - 1.5 * Math.sign(offset)), y: e.y + ny * (offset - 1.5 * Math.sign(offset)) }, b: { x: e.x + nx * (offset + 1.5 * Math.sign(offset)), y: e.y + ny * (offset + 1.5 * Math.sign(offset)) }, weight: WEIGHT.dim, layer: 'dim' });
  for (const e of [p, q]) items.push({ kind: 'line', a: { x: e.x - 1, y: e.y + 1 }, b: { x: e.x + 1, y: e.y - 1 }, weight: WEIGHT.thin, layer: 'dim' });
  // The length beside the line: above a horizontal one, to the outside of an upright one.
  const upright = Math.abs(dy) > Math.abs(dx);
  const out = nx * offset >= 0 ? 1 : -1;
  items.push({ kind: 'text', at: upright ? { x: (p.x + q.x) / 2 + 1.5 * out, y: (p.y + q.y) / 2 + 1 } : { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 - 1.2 }, text: n1(metres), size: 2.5, layer: 'dim', anchor: upright ? (out > 0 ? 'start' : 'end') : 'middle' });
}

/** A rectangle in metres, drawn on paper. */
type Rect = { x: number; y: number; w: number; h: number };

/**
 * The typical floor plan, 1:100 (a larger standard scale when the building does not fit A3). The flats stand side by
 * side along the length; the stairs and the lift are in the middle of the building, between the flats.
 */
export function buildPlan(i: Inputs, r: Result, l: Labels): Sheet {
  const items: Item[] = [];
  const grid = columnGrid(i);
  const loadBearing = isLoadBearing(i);
  const L = grid.lengthM; const D = grid.widthM;
  const scale = fitScale(100, { x: L + 6, y: D + 6 }, { x: A3.width - 40, y: A3.height - 90 });
  const k = 1000 / scale;
  const ox = 30 + Math.max(0, (A3.width - 170 - L * k) / 2); const oy = 52;
  const at = (x: number, y: number): P => ({ x: ox + x * k, y: oy + y * k });
  const rect = (a: Rect, weight: number, layer: Layer, fill: 'solid' | 'grey' | 'white' | 'none' = 'none') => items.push({ kind: 'poly', points: [at(a.x, a.y), at(a.x + a.w, a.y), at(a.x + a.w, a.y + a.h), at(a.x, a.y + a.h)], weight, layer, fill, closed: true });
  const t = Number(i.outerWallThickness ?? i.wallThickness) || 0.25;
  const ti = Number(i.wallThickness) || 0.125;
  const flats = i.buildingType === 'room' ? 1 : Math.max(1, Math.round(Number(i.units) || 1));
  const stairs = hasStair(i) ? Math.max(0, Math.round(Number(i.stairCount ?? 1) || 0)) : 0;
  // The lifts the estimate counts (calc.ts volumes, highRise.ts liftCount).
  const lifts = hasLift(i) ? Math.max(1, Math.round(Number(r.volumes.lifts) || 1)) : 0;

  // The outer walls: cut, two lines with grey poché between.
  rect({ x: 0, y: 0, w: L, h: D }, WEIGHT.cut, 'wall', 'grey');
  rect({ x: t, y: t, w: L - 2 * t, h: D - 2 * t }, WEIGHT.cut, 'wall', 'white');
  // The core in the middle: stairs and lifts side by side, or the lifts behind the stairs when side by side would
  // take more than a third of the length (a tall building's core).
  const inRow = stairs * STAIR.width + lifts * LIFT.width;
  const stacked = inRow > L / 3 && stairs > 0 && lifts > 0;
  const coreW = stacked ? Math.max(stairs * STAIR.width, lifts * LIFT.width) : inRow;
  const coreX = (L - coreW) / 2;
  const stairH = Math.min(STAIR.length, D - 2 * t - (stacked ? LIFT.length : 0));
  const coreY = stacked ? (D - stairH - LIFT.length) / 2 : (D - stairH) / 2;
  const coreRooms: { rect: Rect; name: string }[] = [];
  for (let s2 = 0; s2 < stairs; s2 += 1) coreRooms.push({ rect: { x: coreX + s2 * STAIR.width, y: coreY, w: STAIR.width, h: stairH }, name: W(l.lang, 'সিঁড়ি', 'Stair') });
  for (let s2 = 0; s2 < lifts; s2 += 1) {
    coreRooms.push({ rect: stacked
      ? { x: coreX + s2 * LIFT.width, y: coreY + stairH, w: LIFT.width, h: LIFT.length }
      : { x: coreX + stairs * STAIR.width + s2 * LIFT.width, y: (D - LIFT.length) / 2, w: LIFT.width, h: LIFT.length }, name: W(l.lang, 'লিফট', 'Lift') });
  }
  for (const c of coreRooms) {
    rect(c.rect, WEIGHT.cut, 'core');
    if (c.name === W(l.lang, 'সিঁড়ি', 'Stair')) {
      // The treads, thin lines across the flight.
      for (let y = c.rect.y + 0.3; y < c.rect.y + c.rect.h - 0.2; y += 0.3) items.push({ kind: 'line', a: at(c.rect.x, y), b: at(c.rect.x + c.rect.w / 2 - 0.05, y), weight: WEIGHT.thin, layer: 'core' });
    } else {
      items.push({ kind: 'line', a: at(c.rect.x, c.rect.y), b: at(c.rect.x + c.rect.w, c.rect.y + c.rect.h), weight: WEIGHT.thin, layer: 'core' });
      items.push({ kind: 'line', a: at(c.rect.x + c.rect.w, c.rect.y), b: at(c.rect.x, c.rect.y + c.rect.h), weight: WEIGHT.thin, layer: 'core' });
    }
    items.push({ kind: 'text', at: at(c.rect.x + c.rect.w / 2, c.rect.y - 0.3), text: c.name, size: 2.5, layer: 'text', anchor: 'middle' });
  }

  // The flats: the length less the core, shared evenly; a party wall between each two.
  const left = flats > 1 && coreW > 0 ? Math.ceil(flats / 2) : flats;
  const bands: { x0: number; x1: number; count: number }[] = coreW > 0 && flats > 1
    ? [{ x0: t, x1: coreX, count: left }, { x0: coreX + coreW, x1: L - t, count: flats - left }]
    : [{ x0: t, x1: L - t, count: flats }];
  let roomCount = 0;
  let flatNo = 0;
  for (const b of bands) {
    const fw = (b.x1 - b.x0) / Math.max(1, b.count);
    for (let f = 0; f < b.count; f += 1) {
      const x = b.x0 + f * fw;
      if (f > 0) rect({ x: x - ti / 2, y: t, w: ti, h: D - 2 * t }, WEIGHT.cut, 'wall', 'grey');
      flatNo += 1;
      roomCount += flatRooms(items, at, { x: x + (f > 0 ? ti / 2 : 0), y: t, w: fw - (f > 0 ? ti / 2 : 0), h: D - 2 * t }, i, l, flatNo, flats);
    }
  }
  if (coreW > 0 && flats > 1) {
    rect({ x: coreX - ti / 2, y: t, w: ti, h: D - 2 * t }, WEIGHT.cut, 'wall', 'grey');
    rect({ x: coreX + coreW - ti / 2, y: t, w: ti, h: D - 2 * t }, WEIGHT.cut, 'wall', 'grey');
  }

  // The column grid: dash-dot lines, bubbles, and the columns filled at each crossing.
  const xs = Array.from({ length: grid.columnsX }, (_, k2) => (L * k2) / (grid.columnsX - 1));
  const ys = Array.from({ length: grid.columnsY }, (_, k2) => (D * k2) / (grid.columnsY - 1));
  let columns = 0;
  if (!loadBearing) {
    xs.forEach((x, k2) => {
      items.push({ kind: 'line', a: at(x, -2.7), b: at(x, D + 0.6), weight: WEIGHT.grid, layer: 'grid', dash: 'dashdot' });
      items.push({ kind: 'circle', c: at(x, -3.0), r: 3, weight: WEIGHT.thin, layer: 'grid' });
      items.push({ kind: 'text', at: { x: at(x, -3.0).x, y: at(x, -3.0).y + 1 }, text: letter(k2, l.lang), size: 2.8, layer: 'grid', anchor: 'middle' });
    });
    ys.forEach((y, k2) => {
      items.push({ kind: 'line', a: at(-2.7, y), b: at(L + 0.6, y), weight: WEIGHT.grid, layer: 'grid', dash: 'dashdot' });
      items.push({ kind: 'circle', c: at(-3.0, y), r: 3, weight: WEIGHT.thin, layer: 'grid' });
      items.push({ kind: 'text', at: { x: at(-3.0, y).x, y: at(-3.0, y).y + 1 }, text: String(k2 + 1), size: 2.8, layer: 'grid', anchor: 'middle' });
    });
    const cw = Number(i.columnWidth) || 0.3; const cd = Number(i.columnDepth) || 0.3;
    for (const x of xs) for (const y of ys) {
      const cx = Math.min(L - cw / 2, Math.max(cw / 2, x)); const cy = Math.min(D - cd / 2, Math.max(cd / 2, y));
      rect({ x: cx - cw / 2, y: cy - cd / 2, w: cw, h: cd }, WEIGHT.column, 'column', 'solid');
      columns += 1;
    }
    // Span dimensions along the top, overall below and to the right.
    for (let k2 = 0; k2 + 1 < xs.length; k2 += 1) dimension(items, at(xs[k2], -1.2), at(xs[k2 + 1], -1.2), xs[k2 + 1] - xs[k2], -3);
    for (let k2 = 0; k2 + 1 < ys.length; k2 += 1) dimension(items, at(L + 0.6, ys[k2]), at(L + 0.6, ys[k2 + 1]), ys[k2 + 1] - ys[k2], -4);
  }
  dimension(items, at(0, D), at(L, D), L, 10);
  dimension(items, at(L, 0), at(L, D), D, -22);

  const floorAreaSqft = (r.volumes.area.sqft / Math.max(1, Number(i.floors) || 1));
  items.push({ kind: 'text', at: { x: ox, y: oy + D * k + 22 }, text: W(l.lang,
    `সাধারণ তলার নকশা · তলার আয়তন ${n0(floorAreaSqft)} বর্গফুট · ${flats}টি ${i.buildingType === 'room' ? 'ঘর' : 'ফ্ল্যাট'} · ${columns}টি কলাম · ${stairs}টি সিঁড়ি${lifts ? ` · ${lifts}টি লিফট` : ''}`,
    `Typical floor plan · floor area ${n0(floorAreaSqft)} sq ft · ${flats} ${i.buildingType === 'room' ? 'room' : flats === 1 ? 'flat' : 'flats'} · ${columns} columns · ${stairs} ${stairs === 1 ? 'stair' : 'stairs'}${lifts ? ` · ${lifts} ${lifts === 1 ? 'lift' : 'lifts'}` : ''}`), size: 3, layer: 'text', bold: true });
  sheetParts(items, W(l.lang, 'সাধারণ তলার নকশা', 'Typical floor plan'), scale, l, { x: A3.width - 30, y: 40 });
  return { title: W(l.lang, 'সাধারণ তলার নকশা', 'Typical floor plan'), scale, ...A3, items, counts: { columns, stairs, lifts, flats, floorAreaSqft, rooms: roomCount } };
}

/** The rooms of one flat (schematic): living and dining at the front, kitchen beside it, bedrooms and washrooms behind. */
function flatRooms(items: Item[], at: (x: number, y: number) => P, f: Rect, i: Inputs, l: Labels, no: number, flats: number): number {
  const room = (a: Rect, name: string) => {
    items.push({ kind: 'poly', points: [at(a.x, a.y), at(a.x + a.w, a.y), at(a.x + a.w, a.y + a.h), at(a.x, a.y + a.h)], weight: WEIGHT.thin, layer: 'room', closed: true });
    const c = at(a.x + a.w / 2, a.y + a.h / 2);
    items.push({ kind: 'text', at: { x: c.x, y: c.y - 0.5 }, text: name, size: 2.3, layer: 'text', anchor: 'middle' });
    items.push({ kind: 'text', at: { x: c.x, y: c.y + 2.6 }, text: W(l.lang, `${n1(a.w * a.h)} বর্গমিটার`, `${n1(a.w * a.h)} m²`), size: 2, layer: 'text', anchor: 'middle' });
  };
  const title = flats === 1 ? W(l.lang, i.buildingType === 'room' ? 'ঘর' : 'ফ্ল্যাট', i.buildingType === 'room' ? 'Room' : 'Flat') : W(l.lang, `ফ্ল্যাট ${letter(no - 1, 'bn')}`, `Flat ${letter(no - 1)}`);
  if (i.buildingType === 'room') { room(f, title); return 1; }
  const beds = Math.max(0, Math.round(Number(i.bedrooms) || 0));
  const baths = Math.max(0, Math.round(Number(i.washrooms) || 0));
  const kitchens = Math.max(0, Math.round(Number(i.kitchens) || 0));
  const front = f.h * 0.45;
  const kw = kitchens ? Math.min(f.w * 0.35, 3) : 0;
  room({ x: f.x, y: f.y + f.h - front, w: f.w - kw, h: front }, W(l.lang, `${title}: বসার ও খাবার ঘর`, `${title}: living and dining`));
  let count = 1;
  if (kitchens) { room({ x: f.x + f.w - kw, y: f.y + f.h - front, w: kw, h: front }, W(l.lang, 'রান্নাঘর', 'Kitchen')); count += 1; }
  const back = f.h - front;
  // The washrooms in a band along the back wall, the bedrooms in front of them.
  const bathH = baths ? Math.min(2.0, back * 0.35) : 0;
  for (let b = 0; b < baths; b += 1) { room({ x: f.x + (b * f.w) / baths, y: f.y, w: f.w / baths, h: bathH }, W(l.lang, 'বাথরুম', 'Bath')); count += 1; }
  for (let b = 0; b < beds; b += 1) { room({ x: f.x + (b * f.w) / beds, y: f.y + bathH, w: f.w / beds, h: back - bathH }, W(l.lang, 'শোবার ঘর', 'Bedroom')); count += 1; }
  return count;
}

/** The site plan, 1:200: the plot (the sketch's outline, or the rectangle), the building on it, the road in front. */
export function buildSitePlan(i: Inputs, model: BuildingModel, l: Labels): Sheet {
  const items: Item[] = [];
  const grid = columnGrid(i);
  const FT = 0.3048;
  const outline = model.plot.outline && model.plot.outline.length >= 3 ? model.plot.outline.map((p) => ({ x: p.x * FT, y: p.y * FT })) : null;
  const length = (model.plot.lengthFt?.value ?? 0) * FT; const width = (model.plot.widthFt?.value ?? 0) * FT;
  const pts = outline ?? (length > 0 && width > 0 ? [{ x: 0, y: 0 }, { x: length, y: 0 }, { x: length, y: width }, { x: 0, y: width }] : null);
  const minX = pts ? Math.min(...pts.map((p) => p.x)) : 0; const minY = pts ? Math.min(...pts.map((p) => p.y)) : 0;
  const sizeX = pts ? Math.max(...pts.map((p) => p.x)) - minX : grid.lengthM + 6; const sizeY = pts ? Math.max(...pts.map((p) => p.y)) - minY : grid.widthM + 6;
  const scale = fitScale(200, { x: Math.max(sizeX, grid.lengthM) + 8, y: Math.max(sizeY, grid.widthM) + 12 }, { x: A3.width - 60, y: A3.height - 100 });
  const k = 1000 / scale;
  const ox = 40; const oy = 45;
  // y grows down the sheet; the road is at the bottom (the plot's first side).
  const at = (x: number, y: number): P => ({ x: ox + (x - minX) * k, y: oy + (sizeY - (y - minY)) * k });
  if (pts) {
    items.push({ kind: 'poly', points: pts.map((p) => at(p.x, p.y)), weight: WEIGHT.cut, layer: 'site', closed: true });
    pts.forEach((p, k2) => {
      const q = pts[(k2 + 1) % pts.length];
      dimension(items, at(p.x, p.y), at(q.x, q.y), Math.hypot(q.x - p.x, q.y - p.y), 6);
    });
  }
  // The building, centred on the plot [VERIFY with the architect: RAJUK setbacks decide where it stands].
  const bx = minX + (sizeX - grid.lengthM) / 2; const by = minY + (sizeY - grid.widthM) / 2;
  items.push({ kind: 'poly', points: [at(bx, by), at(bx + grid.lengthM, by), at(bx + grid.lengthM, by + grid.widthM), at(bx, by + grid.widthM)], weight: WEIGHT.cut, layer: 'wall', fill: 'grey', closed: true });
  const floors = model.floors.value;
  const c = at(bx + grid.lengthM / 2, by + grid.widthM / 2);
  items.push({ kind: 'text', at: { x: c.x, y: c.y }, text: W(l.lang, `ভবন, ${floors} তলা`, `Building, ${floors} ${floors === 1 ? 'floor' : 'floors'}`), size: 3, layer: 'text', anchor: 'middle', bold: true });
  items.push({ kind: 'text', at: { x: c.x, y: c.y + 4 }, text: `${n1(grid.lengthM)} × ${n1(grid.widthM)} ${metre(l.lang)}`, size: 2.5, layer: 'text', anchor: 'middle' });
  // The road in front, below the plot.
  const roadY = oy + sizeY * k + 14;
  items.push({ kind: 'line', a: { x: ox - 10, y: roadY }, b: { x: ox + sizeX * k + 10, y: roadY }, weight: WEIGHT.thin, layer: 'site' });
  items.push({ kind: 'line', a: { x: ox - 10, y: roadY + 12 }, b: { x: ox + sizeX * k + 10, y: roadY + 12 }, weight: WEIGHT.thin, layer: 'site' });
  items.push({ kind: 'text', at: { x: ox + (sizeX * k) / 2, y: roadY + 7 }, text: W(l.lang, 'রাস্তা', 'Road'), size: 3, layer: 'text', anchor: 'middle' });
  const area = model.plot.areaSqft?.value ?? null;
  const notes = [
    area !== null ? W(l.lang, `জমি ${n0(area)} বর্গফুট (${n1(area / 720)} কাঠা)`, `Plot ${n0(area)} sq ft (${n1(area / 720)} katha)`) : W(l.lang, 'জমির আয়তন দেওয়া হয়নি', 'Plot area not entered'),
    model.plot.shape === 'assumedRectangle' ? W(l.lang, 'জমির দৈর্ঘ্য ও প্রস্থ দেওয়া নেই: আয়তক্ষেত্র ধরে নেওয়া', 'Plot sides not given: a rectangle is assumed') : '',
    model.plot.needsConfirmation ? W(l.lang, 'মাটির রিপোর্টের নকশা থেকে জমি: নিশ্চিত করা দরকার', 'Plot from the soil report sketch: needs confirmation') : '',
  ].filter(Boolean);
  notes.forEach((s, k2) => items.push({ kind: 'text', at: { x: ox, y: roadY + 22 + k2 * 5 }, text: s, size: 3, layer: 'text', bold: k2 === 0 }));
  sheetParts(items, W(l.lang, 'সাইট প্ল্যান', 'Site plan'), scale, l, { x: A3.width - 30, y: 40 });
  const columns = isLoadBearing(i) ? 0 : grid.columns;
  return { title: W(l.lang, 'সাইট প্ল্যান', 'Site plan'), scale, ...A3, items, counts: { columns, stairs: model.stairs.value, lifts: model.lift.value ? 1 : 0, flats: model.flatsPerFloor.value, floorAreaSqft: model.floorAreaSqft.value, rooms: 0 } };
}
