/**
 * An architect's floor plan from a DXF file (full round, phase 3), read with dxf-parser (MIT):
 * - every LINE, and every straight piece of a LWPOLYLINE or POLYLINE, in millimetres (the file's $INSUNITS; without
 *   it, millimetres are assumed and said so);
 * - walls: pairs of parallel lines 100 to 400 mm apart that run beside each other for most of their length; the wall
 *   is the line midway, as thick as the gap;
 * - rooms: the closed spaces the wall lines make (@turf/polygonize), at least 1.5 m², named by a TEXT or MTEXT
 *   inside them;
 * - the floor: the outline of all the walls.
 * When something cannot be read (no lines, no wall pairs, no closed rooms), the reading says why and the building
 * model keeps the values entered. Nothing here changes the estimate's numbers.
 */
import DxfParser from 'dxf-parser';
import { polygonize } from '@turf/polygonize';
import { featureCollection, lineString } from '@turf/helpers';
import type { Text } from './fields';

export interface P { x: number; y: number }
export interface Line { a: P; b: P }
export interface DrawingReading {
  ok: boolean;
  units: string;
  walls: { line: Line; thicknessMm: number }[];
  wallLengthM: number;
  rooms: { name: string; areaM2: number }[];
  floorAreaM2: number;
  reasons: Text[];
}

const t = (bn: string, en: string): Text => ({ bn, en });
export const WALL_MM = { min: 100, max: 400 };
const ROOM_MIN_M2 = 1.5;
/** $INSUNITS to millimetres. */
const UNIT_MM: Record<number, [number, string]> = { 1: [25.4, 'inches'], 2: [304.8, 'feet'], 4: [1, 'mm'], 5: [10, 'cm'], 6: [1000, 'm'] };

const len = (l: Line) => Math.hypot(l.b.x - l.a.x, l.b.y - l.a.y);
const dot = (a: P, b: P) => a.x * b.x + a.y * b.y;

interface Entity { type: string; vertices?: { x: number; y: number; bulge?: number }[]; shape?: boolean; closed?: boolean; text?: string; position?: P; startPoint?: P; layer?: string }

/** The straight lines and the words of a DXF file's model space, in millimetres. */
export function dxfLines(text: string): { lines: Line[]; words: { text: string; at: P }[]; units: string; unitsKnown: boolean } {
  const doc = new DxfParser().parseSync(text) as { header?: Record<string, unknown>; entities?: Entity[] } | null;
  const code = Number(doc?.header?.$INSUNITS);
  const [k, units] = UNIT_MM[code] ?? [1, 'mm'];
  const at = (p: { x: number; y: number }): P => ({ x: p.x * k, y: p.y * k });
  const lines: Line[] = [];
  const words: { text: string; at: P }[] = [];
  for (const e of doc?.entities ?? []) {
    if (e.type === 'LINE' && e.vertices?.length === 2) lines.push({ a: at(e.vertices[0]), b: at(e.vertices[1]) });
    else if ((e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') && e.vertices && e.vertices.length > 1) {
      const v = e.vertices.map(at);
      for (let j = 0; j + 1 < v.length; j += 1) lines.push({ a: v[j], b: v[j + 1] });
      if (e.shape || e.closed) lines.push({ a: v[v.length - 1], b: v[0] });
    } else if ((e.type === 'TEXT' || e.type === 'MTEXT') && e.text) {
      const p = e.position ?? e.startPoint;
      if (p) words.push({ text: e.text.replace(/\\[A-Za-z][^;]*;|[{}]/g, '').trim(), at: at(p) });
    }
  }
  return { lines: lines.filter((l) => len(l) > 1), words, units, unitsKnown: Boolean(UNIT_MM[code]) };
}

/** Walls: parallel line pairs 100 to 400 mm apart, beside each other for at least half the shorter line. */
export function findWalls(lines: Line[]): { line: Line; thicknessMm: number }[] {
  const walls: { line: Line; thicknessMm: number }[] = [];
  const used = new Set<number>();
  for (let i = 0; i < lines.length; i += 1) {
    if (used.has(i)) continue;
    const a = lines[i]; const la = len(a);
    const u = { x: (a.b.x - a.a.x) / la, y: (a.b.y - a.a.y) / la };
    const n = { x: -u.y, y: u.x };
    let best: { j: number; gap: number; from: number; to: number } | null = null;
    for (let j = 0; j < lines.length; j += 1) {
      if (j === i || used.has(j)) continue;
      const b = lines[j]; const lb = len(b);
      const v = { x: (b.b.x - b.a.x) / lb, y: (b.b.y - b.a.y) / lb };
      if (Math.abs(Math.abs(dot(u, v)) - 1) > 1e-3) continue;
      const gap = Math.abs(dot({ x: b.a.x - a.a.x, y: b.a.y - a.a.y }, n));
      if (gap < WALL_MM.min - 1e-6 || gap > WALL_MM.max + 1e-6) continue;
      // How far they run beside each other, along the first line.
      const s1 = dot({ x: b.a.x - a.a.x, y: b.a.y - a.a.y }, u); const s2 = dot({ x: b.b.x - a.a.x, y: b.b.y - a.a.y }, u);
      const from = Math.max(0, Math.min(s1, s2)); const to = Math.min(la, Math.max(s1, s2));
      if (to - from < 0.5 * Math.min(la, lb)) continue;
      if (!best || gap < best.gap) best = { j, gap, from, to };
    }
    if (!best) continue;
    used.add(i); used.add(best.j);
    const side = dot({ x: lines[best.j].a.x - a.a.x, y: lines[best.j].a.y - a.a.y }, n) > 0 ? 1 : -1;
    const off = (best.gap / 2) * side;
    const p = (s: number): P => ({ x: a.a.x + u.x * s + n.x * off, y: a.a.y + u.y * s + n.y * off });
    walls.push({ line: { a: p(best.from), b: p(best.to) }, thicknessMm: best.gap });
  }
  return walls;
}

/** Joins wall centre lines that stop short of each other (by up to the thickest wall), so rooms close. */
function joinEnds(walls: { line: Line; thicknessMm: number }[]): Line[] {
  const reach = Math.max(...walls.map((w) => w.thicknessMm), 0) * 0.75 + 1;
  const lines = walls.map((w) => ({ a: { ...w.line.a }, b: { ...w.line.b } }));
  // Each end is moved onto the nearest other line if it is within reach of it (extended).
  for (const l of lines) {
    for (const end of ['a', 'b'] as const) {
      const p = l[end];
      let best: { q: P; d: number } | null = null;
      for (const o of lines) {
        if (o === l) continue;
        const d = { x: o.b.x - o.a.x, y: o.b.y - o.a.y }; const L = Math.hypot(d.x, d.y) || 1;
        const u = { x: d.x / L, y: d.y / L };
        const s = dot({ x: p.x - o.a.x, y: p.y - o.a.y }, u);
        if (s < -reach || s > L + reach) continue;
        const q = { x: o.a.x + u.x * s, y: o.a.y + u.y * s };
        const dd = Math.hypot(p.x - q.x, p.y - q.y);
        if (dd <= reach && (!best || dd < best.d)) best = { q, d: dd };
      }
      if (best) l[end] = best.q;
    }
  }
  return lines;
}

/** Cuts lines where they cross or meet, as polygonize needs. */
function node(lines: Line[]): Line[] {
  const out: Line[] = [];
  for (const l of lines) {
    const cuts = [0, 1];
    const d = { x: l.b.x - l.a.x, y: l.b.y - l.a.y };
    for (const o of lines) {
      if (o === l) continue;
      const e = { x: o.b.x - o.a.x, y: o.b.y - o.a.y };
      const den = d.x * e.y - d.y * e.x;
      if (Math.abs(den) < 1e-9) continue;
      const w = { x: o.a.x - l.a.x, y: o.a.y - l.a.y };
      const s = (w.x * e.y - w.y * e.x) / den; const r = (w.x * d.y - w.y * d.x) / den;
      if (s > 1e-6 && s < 1 - 1e-6 && r > -1e-6 && r < 1 + 1e-6) cuts.push(s);
    }
    cuts.sort((x, y) => x - y);
    for (let k = 0; k + 1 < cuts.length; k += 1) {
      if (cuts[k + 1] - cuts[k] < 1e-6) continue;
      const p = (s: number) => ({ x: Math.round((l.a.x + d.x * s) * 10) / 10, y: Math.round((l.a.y + d.y * s) * 10) / 10 });
      out.push({ a: p(cuts[k]), b: p(cuts[k + 1]) });
    }
  }
  return out;
}

const areaOf = (ring: number[][]) => Math.abs(ring.reduce((a, p, k) => { const q = ring[(k + 1) % ring.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
const inside = (p: P, ring: number[][]) => {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i]; const [xj, yj] = ring[j];
    if ((yi > p.y) !== (yj > p.y) && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};

/** A DXF floor plan read into walls, rooms and the floor area, with the reasons when a part could not be read. */
export function readDrawing(text: string): DrawingReading {
  const reasons: Text[] = [];
  let parsed: ReturnType<typeof dxfLines>;
  try {
    parsed = dxfLines(text);
  } catch {
    return { ok: false, units: '', walls: [], wallLengthM: 0, rooms: [], floorAreaM2: 0, reasons: [t('ফাইলটি পড়া যায়নি: এটি নকশার ফাইল নয়, বা নষ্ট।', 'The file could not be read: it is not a DXF file, or it is damaged.')] };
  }
  if (!parsed.unitsKnown) reasons.push(t('ফাইলে মাপের একক লেখা নেই; মিলিমিটার ধরা হয়েছে।', 'The file does not say its units; millimetres are assumed.'));
  if (!parsed.lines.length) {
    return { ok: false, units: parsed.units, walls: [], wallLengthM: 0, rooms: [], floorAreaM2: 0, reasons: [...reasons, t('নকশায় কোনো রেখা পাওয়া যায়নি।', 'No lines were found in the drawing.')] };
  }
  const walls = findWalls(parsed.lines);
  if (!walls.length) {
    return { ok: false, units: parsed.units, walls, wallLengthM: 0, rooms: [], floorAreaM2: 0,
      reasons: [...reasons, t('১০০ থেকে ৪০০ মিলিমিটার দূরে সমান্তরাল রেখার জোড়া (দেয়াল) পাওয়া যায়নি; দেয়াল হয়তো একক রেখায় আঁকা।', 'No pairs of parallel lines 100 to 400 mm apart (walls) were found; the walls may be drawn as single lines.')] };
  }
  const wallLengthM = walls.reduce((a, w) => a + len(w.line), 0) / 1000;
  const pieces = node(joinEnds(walls));
  const polys = polygonize(featureCollection(pieces.map((l) => lineString([[l.a.x, l.a.y], [l.b.x, l.b.y]]))));
  const rings = polys.features.map((f) => f.geometry.coordinates[0]).filter((r) => areaOf(r) / 1e6 >= ROOM_MIN_M2);
  // The rooms are the closed faces between the wall centre lines, named by a word inside them.
  const rooms = rings.map((ring) => {
    const word = parsed.words.find((w) => inside(w.at, ring));
    return { name: word?.text ?? '', areaM2: Math.round((areaOf(ring) / 1e6) * 100) / 100 };
  });
  if (!rooms.length) reasons.push(t('দেয়াল দিয়ে ঘেরা কোনো ঘর পাওয়া যায়নি; দেয়ালের দৈর্ঘ্য নেওয়া হয়েছে, ঘর নয়।', 'No rooms closed by walls were found; the wall length is used, not the rooms.'));
  // The floor: the faces together, out to the outside of the outer walls (half their thickness beyond the centre line,
  // along the edges that belong to one face only).
  const key = (p: number[]) => `${Math.round(p[0])},${Math.round(p[1])}`;
  const uses = new Map<string, number>();
  for (const r of rings) for (let k = 0; k + 1 < r.length; k += 1) { const e = [key(r[k]), key(r[k + 1])].sort().join('|'); uses.set(e, (uses.get(e) ?? 0) + 1); }
  let outer = 0;
  for (const r of rings) for (let k = 0; k + 1 < r.length; k += 1) if (uses.get([key(r[k]), key(r[k + 1])].sort().join('|')) === 1) outer += Math.hypot(r[k + 1][0] - r[k][0], r[k + 1][1] - r[k][1]);
  const outerWall = Math.max(...walls.map((w) => w.thicknessMm));
  const floorAreaM2 = rings.reduce((a, r) => a + areaOf(r), 0) / 1e6 + (outer * outerWall) / 2 / 1e6 + (outerWall / 1000) ** 2;
  return { ok: true, units: parsed.units, walls, wallLengthM, rooms, floorAreaM2: rooms.length ? Math.round(floorAreaM2 * 100) / 100 : 0, reasons };
}
