/**
 * A view (scene.ts) turned into plain shapes for one output: screen pixels, millimetres on paper, or metres in a DXF.
 * The world (metres) is mapped by a scale `k` and a shift; line widths and text sizes, given in screen pixels, are
 * multiplied by `unit` (1 on screen). The SVG, the PDF and the DXF all draw these same shapes.
 */
import { TONE, type Box, type P, type Tone, type View } from './scene';

export type Shape =
  | { t: 'path'; pts: P[]; closed: boolean; stroke: string; fill: string; w: number; dash: boolean; tone: Tone }
  | { t: 'circle'; c: P; r: number; stroke: string; fill: string; w: number; tone: Tone }
  | { t: 'text'; at: P; text: string; size: number; color: string; anchor: 'start' | 'middle' | 'end'; bold: boolean; rotate: number; tone: Tone };

export interface Frame { k: number; ox: number; oy: number; unit: number }

/** The frame that fits a box of the world into a space, centred; k is output units per metre. */
export function fit(b: Box, width: number, height: number, margin: number, unit = 1): Frame {
  const w = Math.max(1e-6, b.maxX - b.minX); const h = Math.max(1e-6, b.maxY - b.minY);
  const k = Math.min((width - 2 * margin) / w, (height - 2 * margin) / h);
  return { k, ox: margin + (width - 2 * margin - w * k) / 2 - b.minX * k, oy: margin + (height - 2 * margin - h * k) / 2 - b.minY * k, unit };
}

/** A text's width in ems, near enough for both scripts. */
export const textWidth = (t: string) => [...t].reduce((a, ch) => a + (/[\u0980-\u09FF]/.test(ch) ? (/[\u09BE-\u09CC\u09CD\u0981-\u0983]/.test(ch) ? 0.3 : 0.78) : /[ .,()]/.test(ch) ? 0.3 : 0.56), 0);

export function shapes(view: View, f: Frame): Shape[] {
  const at = (p: P): P => ({ x: f.ox + p.x * f.k, y: f.oy + p.y * f.k });
  const out: Shape[] = [];
  const line = (a: P, b: P, tone: Tone, w: number, dash = false) => out.push({ t: 'path', pts: [a, b], closed: false, stroke: TONE[tone].stroke, fill: 'none', w: w * f.unit, dash, tone });
  for (const it of view.items) {
    const tone = TONE[it.kind === 'dim' ? 'dim' : it.tone];
    if (it.kind === 'poly') {
      out.push({ t: 'path', pts: it.pts.map(at), closed: it.closed ?? false, stroke: tone.stroke, fill: it.fill ? tone.fill : 'none', w: (it.w ?? tone.w) * f.unit, dash: it.dash ?? false, tone: it.tone });
    } else if (it.kind === 'line') {
      line(at(it.a), at(it.b), it.tone, it.w ?? tone.w, it.dash);
    } else if (it.kind === 'arc') {
      const n = 12; const pts: P[] = [];
      for (let s = 0; s <= n; s += 1) { const a = it.a0 + ((it.a1 - it.a0) * s) / n; pts.push(at({ x: it.c.x + it.r * Math.cos(a), y: it.c.y + it.r * Math.sin(a) })); }
      out.push({ t: 'path', pts, closed: false, stroke: tone.stroke, fill: 'none', w: tone.w * f.unit, dash: true, tone: it.tone });
    } else if (it.kind === 'circle') {
      out.push({ t: 'circle', c: at(it.c), r: Math.max(it.r * f.k, 4 * f.unit), stroke: tone.stroke, fill: it.fill ? tone.fill : 'none', w: tone.w * f.unit, tone: it.tone });
    } else if (it.kind === 'text') {
      const p = at(it.at);
      // A label wider than its room is made smaller, down to 9 px, and left out when it still does not fit; a second
      // line is left out of a room too low for two.
      let size = it.px * f.unit;
      let label = it.text;
      if (it.maxW !== undefined) {
        const room = it.maxW * f.k;
        const sized = (t: string) => Math.max(9 * f.unit, Math.min(size, (size * room) / (textWidth(t) * size || 1)));
        if (textWidth(label) * sized(label) > room * 1.04 && it.short) label = it.short;
        size = sized(label);
        if (textWidth(label) * size > room * 1.04) continue;
      }
      if (it.maxH !== undefined && it.dy && it.maxH * f.k < 30 * f.unit) continue;
      // A one-line label in a gap lower than the text is left out.
      if (it.maxH !== undefined && !it.dy && it.maxH * f.k < size * 1.1) continue;
      out.push({ t: 'text', at: { x: p.x, y: p.y + (it.dy ?? 0) * f.unit }, text: label, size, color: tone.fill === 'none' ? tone.stroke : tone.fill, anchor: it.anchor ?? 'start', bold: it.bold ?? false, rotate: it.rotate ?? 0, tone: it.tone });
    } else {
      // A dimension: offset to one side, extension lines, slashes at the ends, the text in the middle.
      const a = at(it.a); const b = at(it.b);
      const dx = b.x - a.x; const dy = b.y - a.y; const L = Math.hypot(dx, dy) || 1;
      const n = { x: -dy / L, y: dx / L };
      const o = it.offset * f.unit;
      const pa = { x: a.x + n.x * o, y: a.y + n.y * o }; const pb = { x: b.x + n.x * o, y: b.y + n.y * o };
      const c = TONE.dim;
      line(pa, pb, 'dim', c.w);
      const g = Math.sign(o) * 3 * f.unit;
      line({ x: a.x + n.x * g, y: a.y + n.y * g }, { x: pa.x + n.x * g, y: pa.y + n.y * g }, 'dim', c.w * 0.75);
      line({ x: b.x + n.x * g, y: b.y + n.y * g }, { x: pb.x + n.x * g, y: pb.y + n.y * g }, 'dim', c.w * 0.75);
      const s = 4 * f.unit; const u = { x: dx / L, y: dy / L };
      for (const e of [pa, pb]) line({ x: e.x - (u.x + n.x) * s, y: e.y - (u.y + n.y) * s }, { x: e.x + (u.x + n.x) * s, y: e.y + (u.y + n.y) * s }, 'dim', c.w * 1.5);
      // The text beside the line, on the far side from the drawing, reading left to right or bottom to top.
      let angle = Math.atan2(dy, dx);
      // Read left to right, or bottom to top for an upright line.
      if (angle > Math.PI / 2 - 1e-6) angle -= Math.PI; else if (angle <= -Math.PI / 2 - 1e-6) angle += Math.PI;
      const away = Math.sign(o) || 1;
      const size = 11 * f.unit;
      const centre = { x: (pa.x + pb.x) / 2 + n.x * away * 9 * f.unit, y: (pa.y + pb.y) / 2 + n.y * away * 9 * f.unit };
      // From the text's middle to its baseline, along the text's own downward direction.
      const mid = { x: centre.x - Math.sin(angle) * size * 0.35, y: centre.y + Math.cos(angle) * size * 0.35 };
      out.push({ t: 'text', at: mid, text: it.text, size, color: '#374151', anchor: 'middle', bold: false, rotate: (angle * 180) / Math.PI, tone: 'dim' });
    }
  }
  return out;
}

/** A round length for the scale bar near `target` metres: 1, 2, 5, 10, 20, 50 ... in feet. */
export function scaleBarFeet(targetM: number): number {
  const ft = targetM / 0.3048;
  const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];
  return steps.reduce((best, s) => (Math.abs(s - ft) < Math.abs(best - ft) ? s : best), steps[0]);
}
