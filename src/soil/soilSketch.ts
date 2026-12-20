/**
 * The plot from a soil report's location sketch (full round, phase 3). The sketch is a page of lines and written
 * lengths such as 92'-4". Its lines come from the page's drawing operators (pdf.js getOperatorList): thin filled shapes
 * or stroked paths, turned into straight segments; the boreholes are the small round shapes.
 *
 * How the plot is read:
 * - each written length is matched to the line it stands beside; lines that end at a borehole are the borehole's
 *   distances from the sides, not sides of the plot;
 * - the plot's outline is the outer boundary of the remaining lines (always taking the outermost turn);
 * - a sketch marked "Not to scale" is drawn only roughly, so the sides take their written lengths and only their
 *   directions from the drawing; the outline is closed by spreading the small misclosure over the sides by length
 *   (the Bowditch rule), and the area is worked out from that;
 * - a side without a written length takes its drawn length on the scale of the others, and the plot needs confirming;
 * - a line inside the plot from side to side (as on the second sample report's page 30) makes the area unclear: the
 *   plot may be only one part. The whole outline's area is given, and the plot is marked "needs confirmation".
 * Nothing here is used by the estimate's numbers: it fills the building model (buildingModel.ts) with its source.
 */
import type { Text } from '../estimator/fields';

export interface Pt { x: number; y: number }
export interface Segment { a: Pt; b: Pt }
export interface SketchLabel { text: string; at: Pt }
export interface Sketch {
  segments: Segment[];
  /** The centres and radii of the small round shapes (boreholes). */
  circles: { at: Pt; r: number }[];
  labels: SketchLabel[];
  notToScale: boolean;
}
export interface PlotSide { feet: number; labels: string[]; written: boolean; from: Pt; to: Pt }
export interface PlotReading {
  sides: PlotSide[];
  /** Corner points in feet after closing the outline, counter-clockwise. */
  outline: Pt[];
  areaSqft: number;
  /** How far the written lengths missed closing the outline, in feet, before it was spread over the sides. */
  misclosureFt: number;
  notToScale: boolean;
  needsConfirmation: boolean;
  reasons: Text[];
  /**
   * The boreholes on the sketch (design round 4C), in feet in the outline's frame (from the first corner, at the
   * sketch's own scale; a sketch not to scale places them roughly). Missing for plots read before.
   */
  boreholes?: { code: string; x: number; y: number }[];
  /** The roads written on the sketch, where they are and their width in feet when it is written. */
  roads?: { x: number; y: number; widthFt: number | null }[];
}

const t = (bn: string, en: string): Text => ({ bn, en });
/** Points closer than this (page units, 1/72 inch) are the same point. */
const SNAP = 4;
/** How far a written length may stand from its line. */
const LABEL_REACH = 28;
/** A thin filled shape is a line if it is at most this wide and much longer than wide. */
const THIN = 3.5;

/** A written length in feet: 92'-4", 92’-4”, 30'-10", 120'-3"; also 28.1 m. Null otherwise. */
export function feetOf(text: string): number | null {
  const s = text.trim().replace(/[’′]/g, "'").replace(/[”″“]/g, '"');
  const ft = /^(\d{1,4})\s*'\s*-?\s*(\d{1,2}(?:\.\d+)?)?\s*"?$/.exec(s);
  if (ft) return Number(ft[1]) + (ft[2] ? Number(ft[2]) / 12 : 0);
  const m = /^(\d{1,4}(?:\.\d+)?)\s*m$/i.exec(s);
  return m ? Number(m[1]) / 0.3048 : null;
}

const dist = (p: Pt, q: Pt) => Math.hypot(p.x - q.x, p.y - q.y);
const len = (s: Segment) => dist(s.a, s.b);

/** A closed path as straight segments: a thin filled shape is its centre line, anything else its edges. */
export function segmentsOfPath(points: Pt[]): Segment[] {
  const pts = points.filter((p, k) => k === 0 || dist(p, points[k - 1]) > 1e-6);
  if (pts.length > 1 && dist(pts[0], pts[pts.length - 1]) < 1e-6) pts.pop();
  if (pts.length === 4) {
    const e = [0, 1, 2, 3].map((k) => ({ a: pts[k], b: pts[(k + 1) % 4] }));
    const [l0, l1] = [len(e[0]), len(e[1])];
    const [short, long] = l0 < l1 ? [l0, l1] : [l1, l0];
    if (short <= THIN && long > 3 * short) {
      // The centre line along the long sides.
      const mid = (s: Segment) => ({ x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 });
      return l0 < l1 ? [{ a: mid(e[0]), b: mid(e[2]) }] : [{ a: mid(e[1]), b: mid(e[3]) }];
    }
  }
  const out: Segment[] = [];
  for (let k = 0; k + 1 < pts.length; k += 1) out.push({ a: pts[k], b: pts[k + 1] });
  return out;
}

/** The point on a segment nearest p, and where along it (0 to 1). */
function project(s: Segment, p: Pt): { at: Pt; u: number; d: number } {
  const dx = s.b.x - s.a.x; const dy = s.b.y - s.a.y;
  const l2 = dx * dx + dy * dy || 1;
  const u = Math.max(0, Math.min(1, ((p.x - s.a.x) * dx + (p.y - s.a.y) * dy) / l2));
  const at = { x: s.a.x + u * dx, y: s.a.y + u * dy };
  return { at, u, d: dist(at, p) };
}

/** Drops repeated lines (drawn twice) and very short ones. */
function clean(segments: Segment[]): Segment[] {
  const out: Segment[] = [];
  for (const s of segments) {
    if (len(s) < SNAP) continue;
    if (out.some((o) => (dist(o.a, s.a) < SNAP && dist(o.b, s.b) < SNAP) || (dist(o.a, s.b) < SNAP && dist(o.b, s.a) < SNAP))) continue;
    out.push(s);
  }
  return out;
}

/** Splits each line where another ends on it (a T-junction), so the outline can be walked; with the line each piece is of. */
function split(segments: Segment[]): { seg: Segment; parent: number }[] {
  const out: { seg: Segment; parent: number }[] = [];
  segments.forEach((s, parent) => {
    const cuts = [0, 1];
    for (const o of segments) {
      if (o === s) continue;
      for (const p of [o.a, o.b]) {
        const q = project(s, p);
        if (q.d < SNAP && q.u > 0.01 && q.u < 0.99) cuts.push(q.u);
      }
    }
    cuts.sort((x, y) => x - y);
    const at = (u: number) => ({ x: s.a.x + u * (s.b.x - s.a.x), y: s.a.y + u * (s.b.y - s.a.y) });
    for (let k = 0; k + 1 < cuts.length; k += 1) if (cuts[k + 1] - cuts[k] > 1e-3) out.push({ seg: { a: at(cuts[k]), b: at(cuts[k + 1]) }, parent });
  });
  return out;
}

/** The outer boundary of a set of lines: from the lowest-left point, always the outermost turn. */
function outerBoundary(segments: Segment[]): { nodes: Pt[]; edges: number[] } | null {
  const nodes: Pt[] = [];
  const node = (p: Pt) => { let k = nodes.findIndex((n) => dist(n, p) < SNAP); if (k < 0) { nodes.push(p); k = nodes.length - 1; } return k; };
  const adj = new Map<number, { to: number; edge: number }[]>();
  segments.forEach((s, e) => {
    const [a, b] = [node(s.a), node(s.b)];
    if (a === b) return;
    adj.set(a, [...(adj.get(a) ?? []), { to: b, edge: e }]);
    adj.set(b, [...(adj.get(b) ?? []), { to: a, edge: e }]);
  });
  // Lines that hang loose (one end free) are not part of any outline: drop them until none are left.
  let changed = true;
  while (changed) {
    changed = false;
    for (const [k, list] of adj) {
      if (list.length === 1) {
        const { to } = list[0];
        adj.delete(k);
        adj.set(to, (adj.get(to) ?? []).filter((x) => x.to !== k));
        changed = true;
      }
    }
  }
  const live = [...adj.keys()].filter((k) => (adj.get(k) ?? []).length > 0);
  if (live.length < 3) return null;
  const start = live.reduce((m, k) => (nodes[k].y < nodes[m].y - 1e-9 || (Math.abs(nodes[k].y - nodes[m].y) < 1e-9 && nodes[k].x < nodes[m].x) ? k : m), live[0]);
  const angle = (from: number, to: number) => Math.atan2(nodes[to].y - nodes[from].y, nodes[to].x - nodes[from].x);
  // Walk counter-clockwise round the outside: at each point turn as far right as possible (from the reversed heading).
  // At the start the way back is taken as -x, so the first line is the one most to the right.
  let prev = -1; let at = start;
  const loop: number[] = [];
  const edges: number[] = [];
  for (let guard = 0; guard < 4 * nodes.length + 8; guard += 1) {
    const back = prev < 0 ? Math.PI : angle(at, prev);
    const options = (adj.get(at) ?? []).filter((x) => x.to !== prev || (adj.get(at) ?? []).length === 1);
    if (!options.length) return null;
    // Turning counter-clockwise from the way back, the first line met is the outermost one.
    const turn = (x: { to: number }) => { let d = angle(at, x.to) - back; while (d <= 1e-9) d += 2 * Math.PI; return d; };
    const next = options.reduce((m, x) => (turn(x) < turn(m) ? x : m));
    loop.push(at); edges.push(next.edge);
    prev = at; at = next.to;
    if (at === start) break;
  }
  if (at !== start) return null;
  return { nodes: loop.map((k) => nodes[k]), edges };
}

/** The plot read from a sketch, or null when no outline with written lengths is found. */
export function readPlot(sketch: Sketch): PlotReading | null {
  const all = clean(sketch.segments);
  // Lines that end at a borehole give the borehole's place, not a side of the plot.
  const nearBorehole = (s: Segment) => sketch.circles.some((c) => dist(s.a, c.at) < c.r + SNAP || dist(s.b, c.at) < c.r + SNAP);
  const written = sketch.labels.map((l) => ({ ...l, feet: feetOf(l.text) })).filter((l): l is SketchLabel & { feet: number } => l.feet !== null);
  // Each written length goes to the nearest line it stands beside.
  const owner = written.map((l) => {
    const near = all.map((s, k) => ({ k, ...project(s, l.at) })).filter((x) => x.u > 0.02 && x.u < 0.98 && x.d < LABEL_REACH);
    return near.length ? near.reduce((m, x) => (x.d < m.d ? x : m)).k : -1;
  });
  const sideLines = all.map((_, k) => k).filter((k) => !nearBorehole(all[k]) && owner.includes(k));
  if (sideLines.length < 3) return null;
  const parts = split(sideLines.map((k) => all[k]));
  const pieces = parts.map((p) => p.seg);
  // The written lengths on each piece: on the piece of its line nearest to it.
  const onPiece = new Map<number, { text: string; feet: number }[]>();
  written.forEach((l, j) => {
    const line = sideLines.indexOf(owner[j]);
    if (line < 0) return;
    const mine = parts.map((p, k) => ({ k, p })).filter((x) => x.p.parent === line).map((x) => ({ k: x.k, d: project(x.p.seg, l.at).d }));
    const k = mine.reduce((m, x) => (x.d < m.d ? x : m)).k;
    onPiece.set(k, [...(onPiece.get(k) ?? []), { text: l.text.trim(), feet: l.feet }]);
  });
  const outer = outerBoundary(pieces);
  if (!outer) return null;
  const reasons: Text[] = [];
  // Straight runs of the outline (pieces of one side split at a junction) make one side with their lengths added.
  const runs: { from: Pt; to: Pt; pieces: number[] }[] = [];
  outer.edges.forEach((e, k) => {
    const from = outer.nodes[k]; const to = outer.nodes[(k + 1) % outer.nodes.length];
    const last = runs[runs.length - 1];
    const dir = Math.atan2(to.y - from.y, to.x - from.x);
    if (last && Math.abs(Math.atan2(last.to.y - last.from.y, last.to.x - last.from.x) - dir) < 0.02) { last.to = to; last.pieces.push(e); } else runs.push({ from, to, pieces: [e] });
  });
  if (runs.length > 1) {
    const first = runs[0]; const last = runs[runs.length - 1];
    const d1 = Math.atan2(first.to.y - first.from.y, first.to.x - first.from.x); const d2 = Math.atan2(last.to.y - last.from.y, last.to.x - last.from.x);
    if (Math.abs(d1 - d2) < 0.02) { first.from = last.from; first.pieces.unshift(...last.pieces); runs.pop(); }
  }
  // The scale of the drawing from the sides with written lengths, for a side without one.
  const drawn = (r: { pieces: number[] }) => r.pieces.reduce((a, e) => a + len(pieces[e]), 0);
  const scales = runs.filter((r) => r.pieces.every((e) => onPiece.has(e))).map((r) => r.pieces.flatMap((e) => onPiece.get(e)!).reduce((a, x) => a + x.feet, 0) / drawn(r));
  const scale = scales.length ? scales.sort((a, b) => a - b)[Math.floor(scales.length / 2)] : 0;
  const sides: PlotSide[] = runs.map((r) => {
    const marks = r.pieces.flatMap((e) => onPiece.get(e) ?? []);
    const writtenAll = r.pieces.every((e) => onPiece.has(e));
    const feet = writtenAll ? marks.reduce((a, x) => a + x.feet, 0) : drawn(r) * scale;
    return { feet, labels: marks.map((x) => x.text), written: writtenAll, from: r.from, to: r.to };
  });
  if (sides.some((s) => !s.written)) {
    reasons.push(t('প্লটের একটি দিকের মাপ লেখা নেই; আঁকা মাপ থেকে ধরা হয়েছে।', 'A side of the plot has no written length; its drawn length is used.'));
  }
  // Closing the outline: the written lengths along the drawn directions, the misclosure spread by length (Bowditch).
  const vec = sides.map((s) => { const a = Math.atan2(s.to.y - s.from.y, s.to.x - s.from.x); return { x: Math.cos(a) * s.feet, y: Math.sin(a) * s.feet }; });
  const miss = vec.reduce((m, v) => ({ x: m.x + v.x, y: m.y + v.y }), { x: 0, y: 0 });
  const perimeter = sides.reduce((a, s) => a + s.feet, 0);
  const outline: Pt[] = [{ x: 0, y: 0 }];
  vec.forEach((v, k) => {
    const w = sides[k].feet / (perimeter || 1);
    const p = outline[outline.length - 1];
    if (k < vec.length - 1) outline.push({ x: p.x + v.x - miss.x * w, y: p.y + v.y - miss.y * w });
  });
  const area = Math.abs(outline.reduce((a, p, k) => { const q = outline[(k + 1) % outline.length]; return a + p.x * q.y - q.x * p.y; }, 0)) / 2;
  const misclosureFt = Math.hypot(miss.x, miss.y);
  // A sketch not to scale has rough directions, so more misclosure is expected there [VERIFY with the surveyor].
  if (perimeter > 0 && misclosureFt / perimeter > (sketch.notToScale ? 0.05 : 0.02)) {
    reasons.push(t('লেখা মাপগুলো দিয়ে প্লটের সীমানা মেলে না; মাপগুলো জরিপের সাথে মিলিয়ে নিন।', 'The written lengths do not close the outline well; check them against the survey.'));
  }
  // A line with written length inside the outline, from side to side: the plot may be one part only.
  const onOutline = new Set(outer.edges);
  const inner = [...onPiece.keys()].filter((k) => !onOutline.has(k));
  for (const k of inner) {
    const marks = onPiece.get(k)!.map((x) => x.text).join(', ');
    reasons.push(t(`প্লটের ভেতরে একটি দাগ (${marks}) প্লটকে ভাগ করেছে; পুরো জায়গা প্লট, না এক অংশ, তা নিশ্চিত করুন।`,
      `A line inside the plot (${marks}) divides it; confirm whether the plot is the whole outline or one part.`));
  }
  // Page points into the outline's feet: from the first corner, at the sketch's scale (design round 4C).
  const origin = sides[0].from;
  const toFeet = (p: Pt) => ({ x: (p.x - origin.x) * scale, y: (p.y - origin.y) * scale });
  const codes = sketch.labels.map((l) => ({ at: l.at, m: /B\.?\s*H\.?\s*[-–]?\s*(\d+)/i.exec(l.text) })).filter((l) => l.m);
  // A borehole mark is often two rings with one centre: keep one point per centre.
  const marks: Pt[] = [];
  for (const c of sketch.circles) if (!marks.some((m) => dist(m, c.at) < SNAP)) marks.push(c.at);
  // Each written code goes to its nearest mark, nearest pairs first; a mark with no code is kept only when the
  // sketch writes no codes at all (then the marks are numbered in page order).
  const pairs = marks.flatMap((m, i) => codes.map((l, j) => ({ i, j, d: dist(l.at, m) }))).filter((p) => p.d < 60).sort((a, b) => a.d - b.d);
  const codeOf = new Map<number, string>();
  const usedCode = new Set<number>();
  for (const p of pairs) {
    if (codeOf.has(p.i) || usedCode.has(p.j)) continue;
    codeOf.set(p.i, `BH-${Number(codes[p.j].m![1])}`);
    usedCode.add(p.j);
  }
  const boreholes = scale > 0 ? marks.flatMap((m, i) => codeOf.has(i) ? [{ code: codeOf.get(i)!, ...toFeet(m) }]
    : codes.length === 0 ? [{ code: `BH-${i + 1}`, ...toFeet(m) }] : [])
    .sort((a, b) => Number(a.code.slice(3)) - Number(b.code.slice(3))) : [];
  const roads = scale > 0 ? sketch.labels.filter((l) => /\broad\b|রাস্তা/i.test(l.text)).map((l) => {
    const width = /(\d+)\s*['’′]\s*(?:-?\s*(\d+)\s*["”″])?\s*(?:wide|width)?/i.exec(l.text);
    return { ...toFeet(l.at), widthFt: width ? Number(width[1]) + (width[2] ? Number(width[2]) / 12 : 0) : null };
  }) : [];
  return { sides, outline, areaSqft: area, misclosureFt, notToScale: sketch.notToScale, needsConfirmation: reasons.length > 0, reasons, boreholes, roads };
}

/** Many points all about as far from their middle: a circle drawn with short straight lines (a borehole mark). */
function roundShape(points: Pt[]): boolean {
  if (points.length < 10) return false;
  const xs = points.map((p) => p.x); const ys = points.map((p) => p.y);
  const c = { x: (Math.max(...xs) + Math.min(...xs)) / 2, y: (Math.max(...ys) + Math.min(...ys)) / 2 };
  const r = points.map((p) => dist(p, c));
  const mean = r.reduce((a, x) => a + x, 0) / r.length;
  return mean > 1 && mean < 20 && r.every((x) => Math.abs(x - mean) < 0.35 * mean);
}

/** pdf.js operators used here (pdfjs.OPS), passed in so this file needs no pdf.js import. */
export interface Ops { save: number; restore: number; transform: number; constructPath: number; moveTo: number; lineTo: number; curveTo: number; curveTo2: number; curveTo3: number; rectangle: number; closePath: number }

/**
 * The lines, round shapes and words of one page, from pdf.js: page.getOperatorList() and page.getTextContent().
 * Paths are put on the page with the current transform; a path with curves is a round shape (a borehole).
 */
export function sketchOfPage(list: { fnArray: number[]; argsArray: unknown[][] }, ops: Ops, words: { str: string; transform: number[]; width?: number; height?: number }[]): Sketch {
  type M = [number, number, number, number, number, number];
  const mul = (m: M, n: M): M => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  let ctm: M = [1, 0, 0, 1, 0, 0];
  const stack: M[] = [];
  const segments: Segment[] = [];
  const circles: Sketch['circles'] = [];
  for (let k = 0; k < list.fnArray.length; k += 1) {
    const f = list.fnArray[k]; const a = list.argsArray[k];
    if (f === ops.save) stack.push(ctm);
    else if (f === ops.restore) ctm = stack.pop() ?? ctm;
    else if (f === ops.transform) ctm = mul(ctm, a as unknown as M);
    else if (f === ops.constructPath) {
      const [sub, xy] = a as [number[], number[]];
      const on = (x: number, y: number): Pt => ({ x: ctm[0] * x + ctm[2] * y + ctm[4], y: ctm[1] * x + ctm[3] * y + ctm[5] });
      let i = 0; let curved = false;
      const paths: Pt[][] = [];
      for (const s of sub) {
        if (s === ops.moveTo) { paths.push([on(xy[i], xy[i + 1])]); i += 2; }
        else if (s === ops.lineTo) { (paths[paths.length - 1] ?? paths[paths.push([]) - 1]).push(on(xy[i], xy[i + 1])); i += 2; }
        else if (s === ops.curveTo) { curved = true; (paths[paths.length - 1] ?? paths[paths.push([]) - 1]).push(on(xy[i + 4], xy[i + 5])); i += 6; }
        else if (s === ops.curveTo2 || s === ops.curveTo3) { curved = true; (paths[paths.length - 1] ?? paths[paths.push([]) - 1]).push(on(xy[i + 2], xy[i + 3])); i += 4; }
        else if (s === ops.rectangle) {
          const [x, y, w, h] = [xy[i], xy[i + 1], xy[i + 2], xy[i + 3]]; i += 4;
          paths.push([on(x, y), on(x + w, y), on(x + w, y + h), on(x, y + h), on(x, y)]);
        }
      }
      const all = paths.flat();
      if ((curved || roundShape(all)) && all.length) {
        const xs = all.map((p) => p.x); const ys = all.map((p) => p.y);
        const r = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 2;
        circles.push({ at: { x: (Math.max(...xs) + Math.min(...xs)) / 2, y: (Math.max(...ys) + Math.min(...ys)) / 2 }, r });
      } else for (const p of paths) segments.push(...segmentsOfPath(p));
    }
  }
  // A word's middle: pdf.js gives where its baseline starts, the direction of the text (turned for a side written
  // upwards), and its width and height.
  const labels = words.filter((w) => w.str.trim()).map((w) => {
    const [a, b] = [w.transform[0], w.transform[1]];
    const n = Math.hypot(a, b) || 1;
    const dir = { x: a / n, y: b / n };
    const along = (w.width ?? 0) / 2; const up = (w.height ?? 0) / 3;
    return { text: w.str.trim(), at: { x: w.transform[4] + dir.x * along - dir.y * up, y: w.transform[5] + dir.y * along + dir.x * up } };
  });
  return { segments, circles, labels, notToScale: words.some((w) => /not\s+to\s+scale/i.test(w.str)) };
}

/** Whether a page's words look like a location sketch with written lengths. */
export const looksLikeSketch = (words: { str: string }[]) =>
  words.some((w) => /location\s+sketch|site\s+plan|key\s+plan|not\s+to\s+scale/i.test(w.str)) && words.filter((w) => feetOf(w.str) !== null).length >= 3;
