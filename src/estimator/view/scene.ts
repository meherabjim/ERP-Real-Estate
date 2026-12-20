/**
 * The building view's display list (design round, 2026-12-20): world coordinates in metres, y down the screen, the
 * road at the bottom. Line widths and text sizes are in screen pixels, so text stays readable at any zoom: the SVG
 * draws them at a fixed pixel size, the PDF at a fixed size on paper, the DXF as text of the same height in metres at
 * the sheet's scale. One list feeds the screen, the PDF and the DXF.
 */
export interface P { x: number; y: number }
export type Lang = 'bn' | 'en';
export type Pair = [string, string];

/** What a mark is, which decides its colour and its DXF layer. */
export type Tone =
  | 'plot' | 'road' | 'setback' | 'building' | 'over' | 'borehole'
  | 'wall' | 'room' | 'wet' | 'core' | 'balcony' | 'parking' | 'door' | 'window' | 'column'
  | 'slab' | 'ground' | 'soil' | 'water' | 'pile' | 'dim' | 'text' | 'note';

export type VItem =
  | { kind: 'poly'; pts: P[]; tone: Tone; fill?: boolean; closed?: boolean; dash?: boolean; w?: number }
  | { kind: 'line'; a: P; b: P; tone: Tone; dash?: boolean; w?: number }
  /** An arc (a door's swing) from angle a0 to a1, in radians, y down. */
  | { kind: 'arc'; c: P; r: number; a0: number; a1: number; tone: Tone }
  | { kind: 'circle'; c: P; r: number; tone: Tone; fill?: boolean }
  | { kind: 'text'; at: P; text: string; px: number; tone: Tone; anchor?: 'start' | 'middle' | 'end'; bold?: boolean; rotate?: number; /** Moved down by this many px (lines of a label). */ dy?: number; /** The room it must fit in, in metres: smaller, or left out, when it does not. */ maxW?: number; maxH?: number; /** A shorter text for when this one does not fit. */ short?: string }
  /** A dimension: the line a–b drawn offset (in px) to its left, ticks at the ends, and the text along it. */
  | { kind: 'dim'; a: P; b: P; text: string; offset: number };

export interface Box { minX: number; minY: number; maxX: number; maxY: number }

export interface View {
  id: 'plot' | 'plan' | 'parking' | 'section';
  title: Pair;
  items: VItem[];
  /** The drawing's extent in metres, the dimensions included. */
  bounds: Box;
  /** The marks used, for the legend. */
  legend: { tone: Tone; label: Pair }[];
  /** The north arrow's angle from the top of the screen, in radians, or null where north means nothing (a section). */
  north: number | null;
  /** Short notes under the drawing; warnings are shown in red. */
  notes: { text: Pair; warn?: boolean }[];
}

/** The colours on screen and in the PDF: one set for both, readable on white. Over-limit marks are red. */
export const TONE: Record<Tone, { stroke: string; fill: string; w: number }> = {
  plot: { stroke: '#1f2937', fill: '#f3f4f6', w: 2 },
  road: { stroke: '#6b7280', fill: '#d1d5db', w: 1 },
  setback: { stroke: '#2563eb', fill: 'none', w: 1.25 },
  building: { stroke: '#111827', fill: '#bfdbfe', w: 2 },
  over: { stroke: '#dc2626', fill: '#fecaca', w: 2 },
  borehole: { stroke: '#92400e', fill: '#f59e0b', w: 1.5 },
  wall: { stroke: '#111827', fill: '#4b5563', w: 1 },
  room: { stroke: '#6b7280', fill: '#ffffff', w: 0.75 },
  wet: { stroke: '#6b7280', fill: '#e0f2fe', w: 0.75 },
  core: { stroke: '#374151', fill: '#e5e7eb', w: 1 },
  balcony: { stroke: '#6b7280', fill: '#ecfccb', w: 0.75 },
  parking: { stroke: '#4b5563', fill: '#fef9c3', w: 0.75 },
  door: { stroke: '#92400e', fill: 'none', w: 0.75 },
  window: { stroke: '#0284c7', fill: '#e0f2fe', w: 1.5 },
  column: { stroke: '#111827', fill: '#111827', w: 0.5 },
  slab: { stroke: '#111827', fill: '#9ca3af', w: 1 },
  ground: { stroke: '#78350f', fill: '#fde68a', w: 1.5 },
  soil: { stroke: '#a16207', fill: '#fef3c7', w: 0.5 },
  water: { stroke: '#0284c7', fill: 'none', w: 1.5 },
  pile: { stroke: '#374151', fill: '#d1d5db', w: 1 },
  dim: { stroke: '#4b5563', fill: 'none', w: 0.75 },
  text: { stroke: 'none', fill: '#111827', w: 0 },
  note: { stroke: 'none', fill: '#4b5563', w: 0 },
};

export const FT = 0.3048;
export const SQFT_PER_M2 = 1 / (FT * FT);

/** Numbers in the language's digits: Bangla digits in Bangla. */
export function num(lang: Lang, x: number, digits = 0): string {
  return new Intl.NumberFormat(lang === 'bn' ? 'bn-BD' : 'en-IN', { maximumFractionDigits: digits }).format(x);
}
/** A length in feet with metres in brackets, e.g. 90 ft (27.4 m). */
export function feetText(lang: Lang, metres: number): string {
  return lang === 'bn' ? `${num(lang, metres / FT)} ফুট (${num(lang, metres, 1)} মি)` : `${num(lang, metres / FT)} ft (${num(lang, metres, 1)} m)`;
}
/** A size: 12 × 10 ft. */
export function sizeText(lang: Lang, w: number, h: number): string {
  return `${num(lang, w / FT)} × ${num(lang, h / FT)} ${lang === 'bn' ? 'ফুট' : 'ft'}`;
}
export const pick = (lang: Lang, p: Pair) => (lang === 'bn' ? p[0] : p[1]);

export function boundsOf(items: VItem[], pad = 0): Box {
  const b: Box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const add = (p: P, r = 0) => {
    b.minX = Math.min(b.minX, p.x - r); b.maxX = Math.max(b.maxX, p.x + r);
    b.minY = Math.min(b.minY, p.y - r); b.maxY = Math.max(b.maxY, p.y + r);
  };
  for (const it of items) {
    if (it.kind === 'poly') it.pts.forEach((p) => add(p));
    else if (it.kind === 'line' || it.kind === 'dim') { add(it.a); add(it.b); }
    else if (it.kind === 'arc' || it.kind === 'circle') add(it.c, it.r);
    else add(it.at);
  }
  if (!Number.isFinite(b.minX)) return { minX: 0, minY: 0, maxX: 1, maxY: 1 };
  return { minX: b.minX - pad, minY: b.minY - pad, maxX: b.maxX + pad, maxY: b.maxY + pad };
}

export const rect = (x: number, y: number, w: number, h: number): P[] => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];

export function areaOf(pts: P[]): number {
  let a = 0;
  pts.forEach((p, k) => { const q = pts[(k + 1) % pts.length]; a += p.x * q.y - q.x * p.y; });
  return Math.abs(a) / 2;
}

export function inside(p: P, pts: P[]): boolean {
  let hit = false;
  for (let k = 0, j = pts.length - 1; k < pts.length; j = k, k += 1) {
    const a = pts[k]; const b = pts[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}
