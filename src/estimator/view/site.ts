/**
 * The plot to scale (design round, 2026-12-20, phase 2a–b): the plot (the soil report's sketch, the sides entered, or
 * a rectangle assumed from the area), the road on its side, the setbacks from the admin's table, and the building's
 * footprint placed against the front setback. Coverage and FAR are shown, in red above the usual limits.
 *
 * Everything is worked out in a frame where the road is at the bottom; a plot entered with the road on another side is
 * turned back so the road is drawn where the user said. The sketch's own outline keeps its page directions (the
 * page's top taken as north).
 */
import { columnGrid } from '../piling';
import { coverageLimit, coverageText, farLimit, farText } from '../inputs';
import { landSqft } from '../land';
import type { Inputs } from '../calc';
import type { BuildingModel } from '../buildingModel';
import { setbacksFor, NARROW_ROAD_FT, type DesignRules } from './rules';
import { areaOf, boundsOf, feetText, FT, inside, num, rect, sizeText, SQFT_PER_M2, type Lang, type P, type Pair, type View, type VItem } from './scene';

export interface Site {
  view: View;
  /** The plot in square feet and katha, its sides in feet (null when not known). */
  plotSqft: number | null;
  katha: number | null;
  /** The sketch's own katha when it differs from the land entered by more than a tenth, else null. */
  drawnKatha: number | null;
  sidesFt: [number, number] | null;
  shape: BuildingModel['plot']['shape'];
  /** One floor's footprint in square feet, the share of the plot it covers, FAR. */
  floorSqft: number;
  coveragePct: number | null;
  far: number | null;
  /** Whether the building fits inside the setbacks; the over-limit flags. */
  fits: boolean;
  coverageHigh: boolean;
  farHigh: boolean;
  setbacks: { frontM: number; rearM: number; sideM: number; roadExtraM: number };
  roadWidthFt: number | null;
}

const KATHA_SQFT = 720;
const DEFAULT_ROAD_FT = 20;

const rot = (p: P, a: number): P => ({ x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) });

/** The intersection of two lines, each through a point along a direction; null when parallel. */
function meet(p: P, d: P, q: P, e: P): P | null {
  const den = d.x * e.y - d.y * e.x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((q.x - p.x) * e.y - (q.y - p.y) * e.x) / den;
  return { x: p.x + d.x * t, y: p.y + d.y * t };
}

/** The polygon moved in by each edge's own distance (a convex plot; a sketch's four sides are). */
export function insetPolygon(pts: P[], by: number[]): P[] {
  const n = pts.length;
  const sign = pts.reduce((a, p, k) => { const q = pts[(k + 1) % n]; return a + (p.x * q.y - q.x * p.y); }, 0) > 0 ? 1 : -1;
  const lines = pts.map((p, k) => {
    const q = pts[(k + 1) % n];
    const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    const d = { x: (q.x - p.x) / len, y: (q.y - p.y) / len };
    // The inward normal: to the left of the edge for a positive (y-down: clockwise on screen) polygon.
    const nrm = { x: -d.y * sign, y: d.x * sign };
    return { p: { x: p.x + nrm.x * by[k], y: p.y + nrm.y * by[k] }, d };
  });
  return lines.map((l, k) => {
    const prev = lines[(k - 1 + n) % n];
    return meet(prev.p, prev.d, l.p, l.d) ?? l.p;
  });
}

const segDist = (p: P, a: P, b: P) => {
  const dx = b.x - a.x; const dy = b.y - a.y; const L = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
};

export function siteView(i: Inputs, model: BuildingModel, rules: DesignRules, lang: Lang): Site {
  const T = (bn: string, en: string): Pair => [bn, en];
  const land = landSqft(i);
  // The land entered is what the estimate counts with; the sketch's area is shown beside it when they differ.
  const drawnSqft = model.plot.areaSqft?.value ?? null;
  const plotSqft = land ?? drawnSqft ?? null;
  const katha = plotSqft !== null ? plotSqft / KATHA_SQFT : null;
  const roadWidthFt = Number(i.roadWidth) > 0 ? Number(i.roadWidth) : model.plot.roads?.find((r) => r.widthFt)?.widthFt ?? null;
  const roadM = (roadWidthFt ?? DEFAULT_ROAD_FT) * FT;
  const grid = columnGrid(i);
  const floorSqft = grid.footprintM2 * SQFT_PER_M2;

  // The plot in a y-down frame, with the index of its front (road) edge.
  let pts: P[] | null = null;
  let front = 0;
  let turnBack = 0;
  // North: the top of the page for a sketch, assumed up for a plot entered by its sides.
  const northUp = 0;
  const sketch = model.plot.outline && model.plot.outline.length >= 3 ? model.plot.outline : null;
  if (sketch) {
    // The sketch is in PDF points turned to feet, y up: flip it so the page's top stays at the top.
    pts = sketch.map((p) => ({ x: p.x * FT, y: -p.y * FT }));
    const roads = (model.plot.roads ?? []).map((r) => ({ x: r.x * FT, y: -r.y * FT }));
    if (roads.length) {
      const d = pts.map((p, k) => Math.min(...roads.map((r) => segDist(r, p, pts![(k + 1) % pts!.length]))));
      front = d.indexOf(Math.min(...d));
    }
  } else if (model.plot.lengthFt && model.plot.widthFt) {
    const W = model.plot.widthFt.value * FT; const D = model.plot.lengthFt.value * FT;
    // Bottom (front), right, top (back), left; the road edge by the side chosen.
    pts = [{ x: 0, y: D }, { x: W, y: D }, { x: W, y: 0 }, { x: 0, y: 0 }];
    front = ({ front: 0, right: 1, back: 2, left: 3 } as Record<string, number>)[String(i.roadSide ?? 'front')] ?? 0;
  }

  const items: VItem[] = [];
  const notes: View['notes'] = [];
  // The narrow-road rule's width is the admin's default (narrowRoadFt, combined round), 20 ft unless changed.
  const narrowFt = Number(i.narrowRoadFt) > 0 ? Number(i.narrowRoadFt) : NARROW_ROAD_FT;
  const sb = setbacksFor(rules, katha ?? 0, roadWidthFt, narrowFt);
  let fits = true;
  if (pts) {
    // Turn the plot so its front edge runs left to right at the bottom.
    const a = pts[front]; const b = pts[(front + 1) % pts.length];
    let angle = -Math.atan2(b.y - a.y, b.x - a.x);
    let local = pts.map((p) => rot(p, angle));
    const fy = rot(a, angle).y;
    const cy = local.reduce((s, p) => s + p.y, 0) / local.length;
    if (cy > fy) { angle += Math.PI; local = pts.map((p) => rot(p, angle)); }
    // Everything is turned back afterwards, so the road is drawn on the side given and a sketch keeps its page directions.
    turnBack = -angle;
    const n = local.length;
    const yFront = rot(a, angle).y;
    // The rear edge: the one whose middle is farthest from the front.
    const mids = local.map((p, k) => (p.y + local[(k + 1) % n].y) / 2);
    const rear = mids.indexOf(Math.min(...mids));
    const by = local.map((_, k) => (k === front ? sb.frontM : k === rear ? sb.rearM : sb.sideM));
    const buildable = insetPolygon(local, by);

    // The footprint: the column grid's length and width, against the front setback, in the middle across.
    const xs = buildable.map((p) => p.x);
    const midX = (Math.min(...xs) + Math.max(...xs)) / 2;
    const bottom = yFront - sb.frontM;
    const place = (along: number, deep: number) => rect(midX - along / 2, bottom - deep, along, deep);
    const shrink = (r: P[]) => { const c = { x: (r[0].x + r[2].x) / 2, y: (r[0].y + r[2].y) / 2 }; return r.map((p) => ({ x: p.x + Math.sign(c.x - p.x) * 0.001, y: p.y + Math.sign(c.y - p.y) * 0.001 })); };
    const ok = (r: P[]) => shrink(r).every((p) => inside(p, buildable));
    const options = [place(grid.lengthM, grid.widthM), place(grid.widthM, grid.lengthM)];
    const width = Math.max(...xs) - Math.min(...xs);
    options.sort((p, q) => Math.abs((p[1].x - p[0].x) - width) - Math.abs((q[1].x - q[0].x) - width));
    const footprint = options.find(ok) ?? options[0];
    fits = ok(footprint);

    // The road, beyond the front edge.
    const lx = local.map((p) => p.x);
    const road = rect(Math.min(...lx) - 3, yFront, Math.max(...lx) - Math.min(...lx) + 6, roadM);
    const out = (p: P) => rot(p, turnBack);
    // Text along the front (or across it, for the sides), turned the way the plot is and never upside down.
    const along = (extra: number) => { let d = (turnBack * 180) / Math.PI + extra; while (d >= 90) d -= 180; while (d < -90) d += 180; return Math.abs(d) < 0.5 ? undefined : d; };
    items.push({ kind: 'poly', pts: road.map(out), tone: 'road', fill: true, closed: true });
    items.push({ kind: 'text', at: out({ x: (Math.min(...lx) + Math.max(...lx)) / 2, y: yFront + roadM / 2 }), px: 13, tone: 'text', anchor: 'middle', bold: true, rotate: along(0), maxW: Math.max(...lx) - Math.min(...lx), maxH: roadM,
      text: roadWidthFt ? (lang === 'bn' ? `রাস্তা, ${feetText(lang, roadM)} চওড়া` : `Road, ${feetText(lang, roadM)} wide`) : (lang === 'bn' ? 'রাস্তা (চওড়া দেওয়া হয়নি)' : 'Road (width not given)') });
    // The plot, its sides, the setback line and the footprint.
    items.push({ kind: 'poly', pts: local.map(out), tone: 'plot', fill: true, closed: true });
    const sign = local.reduce((s, p, k) => { const q = local[(k + 1) % n]; return s + (p.x * q.y - q.x * p.y); }, 0) > 0 ? 1 : -1;
    local.forEach((p, k) => {
      const q = local[(k + 1) % n];
      if (k === front) return;
      items.push({ kind: 'dim', a: out(p), b: out(q), text: feetText(lang, Math.hypot(q.x - p.x, q.y - p.y)), offset: 26 * -sign });
    });
    const fa = local[front]; const fb = local[(front + 1) % n];
    // The front side's size beyond the road, clear of the road's name.
    items.push({ kind: 'dim', a: out({ x: fa.x, y: fa.y + roadM }), b: out({ x: fb.x, y: fb.y + roadM }), text: feetText(lang, Math.hypot(fb.x - fa.x, fb.y - fa.y)), offset: 12 * -sign });
    items.push({ kind: 'poly', pts: buildable.map(out), tone: 'setback', closed: true, dash: true });
    items.push({ kind: 'poly', pts: footprint.map(out), tone: fits ? 'building' : 'over', fill: true, closed: true });
    const fw = footprint[1].x - footprint[0].x; const fd = footprint[3].y - footprint[0].y;
    const c = { x: (footprint[0].x + footprint[2].x) / 2, y: (footprint[0].y + footprint[2].y) / 2 };
    const floors = model.floors.value;
    const fpx = footprint.map(out).map((p) => p.x); const across = (Math.max(...fpx) - Math.min(...fpx)) * 0.95;
    items.push({ kind: 'text', at: out(c), dy: -6, maxW: across, px: 13, tone: 'text', anchor: 'middle', bold: true,
      text: lang === 'bn' ? `ভবন, ${num(lang, floors)} তলা` : `Building, ${floors} ${floors === 1 ? 'floor' : 'floors'}` });
    items.push({ kind: 'text', at: out(c), dy: 10, maxW: across, px: 12, tone: 'text', anchor: 'middle', text: sizeText(lang, fw, fd) });
    // The setbacks written in their gaps.
    const gapText = (m: number, which: Pair) => `${lang === 'bn' ? which[0] : which[1]} ${num(lang, m, 2)} ${lang === 'bn' ? 'মি' : 'm'}`;
    const rearGap = footprint[0].y - Math.min(...local.map((p) => p.y));
    const sideGap = footprint[0].x - Math.min(...lx);
    items.push({ kind: 'text', at: out({ x: c.x, y: yFront - sb.frontM / 2 }), px: 11, tone: 'note', anchor: 'middle', rotate: along(0), maxW: fw, maxH: sb.frontM, text: gapText(sb.frontM, T('সামনে ছাড়', 'Front setback')) });
    items.push({ kind: 'text', at: out({ x: c.x, y: footprint[0].y - Math.max(0.5, rearGap / 2) }), px: 11, tone: 'note', anchor: 'middle', rotate: along(0), maxW: fw, maxH: rearGap, text: gapText(sb.rearM, T('পেছনে ছাড়', 'Rear setback')) });
    items.push({ kind: 'text', at: out({ x: footprint[0].x - Math.max(0.4, sideGap / 2), y: c.y }), px: 11, tone: 'note', anchor: 'middle', rotate: along(90), maxW: fd, maxH: sideGap, text: gapText(sb.sideM, T('পাশে', 'Side')) });
    // The sketch's boreholes, in the same frame as its outline.
    for (const h of model.plot.boreholes ?? []) {
      if (!sketch) break;
      const p = out(rot({ x: h.x * FT, y: -h.y * FT }, angle));
      items.push({ kind: 'circle', c: p, r: 0.6, tone: 'borehole', fill: true });
      items.push({ kind: 'text', at: { x: p.x + 0.9, y: p.y - 0.6 }, px: 11, tone: 'text', text: h.code.replace('BH-', lang === 'bn' ? 'বোরহোল ' : 'BH-').replace(/\d+/, (d) => num(lang, Number(d))) });
    }
    // The plot's area under the drawing; a sketch that disagrees with the land entered is pointed out.
    const plotArea = areaOf(local) * SQFT_PER_M2;
    notes.push({ text: T(`আঁকা জমি ${num('bn', plotArea)} বর্গফুট (${num('bn', plotArea / KATHA_SQFT, 1)} কাঠা)।`, `The plot drawn is ${Math.round(plotArea).toLocaleString('en-US')} sq ft (${Math.round((plotArea / KATHA_SQFT) * 10) / 10} katha).`) });
    if (land && Math.abs(plotArea - land) > 0.1 * land) notes.push({ warn: true, text: T(
      `রিপোর্টের নকশায় জমি প্রায় ${num('bn', plotArea / KATHA_SQFT, 1)} কাঠা, কিন্তু এস্টিমেটে ${num('bn', land / KATHA_SQFT, 1)} কাঠা দেওয়া। হিসাব দেওয়া মাপে; জমির মাপ মিলিয়ে নিন।`,
      `The report's sketch shows about ${Math.round((plotArea / KATHA_SQFT) * 10) / 10} katha, but ${Math.round((land / KATHA_SQFT) * 10) / 10} katha is entered. The estimate uses the size entered; check the plot size.`) });
  } else {
    notes.push({ text: T('জমির আয়তন বা মাপ দেওয়া হয়নি, তাই জমি আঁকা যায়নি।', 'The plot area or sides are not given, so the plot cannot be drawn.'), warn: true });
    items.push({ kind: 'poly', pts: rect(0, 0, grid.lengthM, grid.widthM), tone: 'building', fill: true, closed: true });
  }

  // The numbers under the drawing.
  const cov = coverageText(i);
  const far = farText(i);
  const coveragePct = cov?.pct ?? (plotSqft ? Math.round((floorSqft / plotSqft) * 1000) / 10 : null);
  const coverageHigh = coveragePct !== null && coveragePct > coverageLimit(i);
  const farHigh = Boolean(far?.high);
  if (model.plot.shape === 'assumedRectangle') notes.push({ text: T('জমির দৈর্ঘ্য ও প্রস্থ দেওয়া নেই, তাই আয়তন থেকে একটি আয়তক্ষেত্র ধরে নেওয়া হয়েছে।', 'The plot sides are not given, so a rectangle is assumed from the area.') });
  if (model.plot.needsConfirmation) notes.push({ text: T('জমি মাটির রিপোর্টের নকশা থেকে; মাপ নিশ্চিত করা দরকার।', 'The plot is from the soil report sketch; its sizes need confirming.') });
  if (coveragePct !== null) notes.push({ warn: coverageHigh, text: T(
    `ভবন জমির ${num('bn', coveragePct, 1)}% ঢাকে${coverageHigh ? `, সাধারণ সীমা ${num('bn', coverageLimit(i), 1)}% এর বেশি` : ''}।`,
    `The building covers ${coveragePct}% of the plot${coverageHigh ? `, more than the usual ${coverageLimit(i)}%` : ''}.`) });
  if (far) notes.push({ warn: farHigh, text: T(
    `ফ্লোর এরিয়া রেশিও ${num('bn', far.far, 2)}${farHigh ? `, সাধারণ সীমা ${num('bn', farLimit(i), 1)} এর বেশি` : ''}।`,
    `Floor area ratio ${far.far}${farHigh ? `, more than the usual ${farLimit(i)}` : ''}.`) });
  if (pts && !fits) notes.push({ warn: true, text: T('ভবনটি ছাড়ের (সেটব্যাক) ভেতরে আঁটে না: লাল অংশ দেখুন।', 'The building does not fit inside the setbacks: see the part in red.') });
  if (roadWidthFt !== null && roadWidthFt < narrowFt) notes.push({ text: T(
    `রাস্তা ${num('bn', narrowFt)} ফুটের কম, তাই সামনে আরও ${num('bn', sb.roadExtraM, 2)} মি ছাড়া হয়েছে।`,
    `The road is narrower than ${narrowFt} ft, so the front setback is ${Math.round(sb.roadExtraM * 100) / 100} m more.`) });
  notes.push({ text: T('ছাড়ের মাপ সাধারণ নিয়ম থেকে; স্থপতির সাথে যাচাই করুন।', 'The setbacks are the usual values; check with the architect.') });

  const legend: View['legend'] = [
    { tone: 'plot', label: T('জমি', 'Plot') },
    { tone: 'road', label: T('রাস্তা', 'Road') },
    { tone: 'setback', label: T('ছাড়ের সীমা', 'Setback line') },
    { tone: fits ? 'building' : 'over', label: fits ? T('ভবন', 'Building') : T('ছাড়ের বাইরে', 'Outside the setbacks') },
  ];
  if (sketch && model.plot.boreholes?.length) legend.push({ tone: 'borehole', label: T('বোরহোল', 'Borehole') });
  const sides = model.plot.lengthFt && model.plot.widthFt ? [model.plot.widthFt.value, model.plot.lengthFt.value] as [number, number] : null;
  return {
    view: { id: 'plot', title: T('জমি ও ভবনের জায়গা', 'Plot and building'), items, bounds: boundsOf(items, 2.5), legend, north: northUp, notes },
    plotSqft, katha, drawnKatha: land && drawnSqft && Math.abs(drawnSqft - land) > 0.1 * land ? drawnSqft / KATHA_SQFT : null, sidesFt: sides, shape: model.plot.shape, floorSqft, coveragePct, far: far?.far ?? null, fits, coverageHigh, farHigh,
    setbacks: { frontM: sb.frontM, rearM: sb.rearM, sideM: sb.sideM, roadExtraM: sb.roadExtraM }, roadWidthFt,
  };
}
