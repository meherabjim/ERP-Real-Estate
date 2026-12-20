/**
 * The building view as files (design round, 2026-12-20, phase 5), from the same shapes the screen draws
 * (render.ts): a PDF with one A3 sheet per drawing at a standard scale, with a title block, legend, north arrow and
 * scale bar, and the 3D picture; and a DXF in metres, a layer per kind of line.
 *
 * Bangla in the PDF: pdf-lib cannot shape Bangla (its letters and vowel signs come out in the wrong order), so the
 * browser draws each Bangla text on a canvas with the Noto Sans Bengali font and the PDF places it as a sharp
 * picture at the same spot and size; lines and English text stay vector. Without the browser (tests), the PDF is
 * made in English.
 */
import { shapes, scaleBarFeet, type Shape } from './render';
import { TONE, num, pick, type Lang, type Pair, type View } from './scene';

export interface TextPicture { png: Uint8Array; width: number; height: number; baseline: number; pxPerMm: number }
/** Draws a text (Bangla) as a PNG: its size in mm, colour, weight. Supplied by the page (a canvas). */
export type TextPainter = (text: string, sizeMm: number, color: string, bold: boolean) => Promise<TextPicture>;

export interface ExportInfo {
  lang: Lang;
  estimate: string;
  date: string;
  summary: string;
  /** The 3D view as a PNG, when there is one. */
  snapshot?: { png: Uint8Array; width: number; height: number } | null;
  paint?: TextPainter;
}

const A3 = { w: 420, h: 297 };
const MARGIN = 12;
const TITLE = { w: 140, h: 42 };
const SCALES = [50, 75, 100, 150, 200, 250, 300, 400, 500, 750, 1000, 1500, 2000];
const PT = 72 / 25.4;
/** Screen pixels to paper millimetres: 12 px text is 3.2 mm. */
const PX_MM = 0.27;
const LATIN = /^[\x20-\x7E×²³·–]*$/;

/** The standard scale at which a view fits a space in millimetres. */
export function paperScale(view: View, w: number, h: number): number {
  const bw = view.bounds.maxX - view.bounds.minX; const bh = view.bounds.maxY - view.bounds.minY;
  return SCALES.find((s) => (bw * 1000) / s <= w && (bh * 1000) / s <= h) ?? SCALES[SCALES.length - 1];
}

const hex = (c: string) => {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c);
  return m ? [parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255] as const : [0, 0, 0] as const;
};

export async function viewsPdf(views: View[], info: ExportInfo): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb, degrees, LineCapStyle } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  const lang: Lang = info.paint ? info.lang : 'en';
  doc.setTitle(info.estimate);
  doc.setProducer('ERP estimate');
  const helv = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const colour = (c: string) => { const [r, g, b] = hex(c); return rgb(r, g, b); };

  type Page = ReturnType<typeof doc.addPage>;
  const embedded = new Map<TextPicture, Awaited<ReturnType<typeof doc.embedPng>>>();
  /** A text at a point in mm (y down), its baseline there, turned clockwise by `rotate` degrees. */
  async function text(page: Page, t: string, x: number, y: number, sizeMm: number, color: string, anchor: 'start' | 'middle' | 'end', isBold: boolean, rotate = 0) {
    if (!t.trim()) return;
    const th = (rotate * Math.PI) / 180;
    const place = (lx: number, ly: number) => ({ x: x + lx * Math.cos(th) - ly * Math.sin(th), y: y + lx * Math.sin(th) + ly * Math.cos(th) });
    if (LATIN.test(t) || !info.paint) {
      const f = isBold ? bold : helv;
      const clean = t.replace(/[^\x20-\x7E×²³·]/g, (ch) => (ch === '–' ? '-' : ''));
      const w = f.widthOfTextAtSize(clean, sizeMm * PT) / PT;
      const p = place(anchor === 'middle' ? -w / 2 : anchor === 'end' ? -w : 0, 0);
      page.drawText(clean, { x: p.x * PT, y: (A3.h - p.y) * PT, size: sizeMm * PT, font: f, color: colour(color), rotate: degrees(-rotate) });
      return;
    }
    const pic = await info.paint(t, sizeMm, color, isBold);
    let img = embedded.get(pic);
    if (!img) { img = await doc.embedPng(pic.png); embedded.set(pic, img); }
    const w = pic.width / pic.pxPerMm; const h = pic.height / pic.pxPerMm; const base = pic.baseline / pic.pxPerMm;
    const ax = anchor === 'middle' ? w / 2 : anchor === 'end' ? w : 0;
    // The picture's lower left corner, from the baseline point.
    const p = place(-ax, h - base);
    page.drawImage(img, { x: p.x * PT, y: (A3.h - p.y) * PT, width: w * PT, height: h * PT, rotate: degrees(-rotate) });
  }
  function draw(page: Page, s: Shape) {
    if (s.t === 'path') {
      const d = s.pts.map((p, k) => `${k ? 'L' : 'M'} ${(p.x * PT).toFixed(2)} ${(p.y * PT).toFixed(2)}`).join(' ') + (s.closed ? ' Z' : '');
      page.drawSvgPath(d, {
        x: 0, y: A3.h * PT,
        ...(s.fill !== 'none' && s.closed ? { color: colour(s.fill) } : {}),
        ...(s.w > 0 && s.stroke !== 'none' ? { borderColor: colour(s.stroke), borderWidth: s.w * PT, borderDashArray: s.dash ? [3 * s.w * PT + 2, 2 * s.w * PT + 1.5] : undefined, borderLineCap: LineCapStyle.Butt } : { borderWidth: 0 }),
      });
    } else if (s.t === 'circle') {
      page.drawCircle({ x: s.c.x * PT, y: (A3.h - s.c.y) * PT, size: s.r * PT, ...(s.fill !== 'none' ? { color: colour(s.fill) } : {}), borderColor: colour(s.stroke), borderWidth: s.w * PT });
    }
  }
  const box = (page: Page, x: number, y: number, w: number, h: number, stroke = '#111827', width = 0.35, fill?: string) =>
    page.drawRectangle({ x: x * PT, y: (A3.h - y - h) * PT, width: w * PT, height: h * PT, borderColor: colour(stroke), borderWidth: width * PT, ...(fill ? { color: colour(fill) } : {}) });

  const sheets = views.length + (info.snapshot ? 1 : 0);
  for (const [n, view] of views.entries()) {
    const page = doc.addPage([A3.w * PT, A3.h * PT]);
    const area = { x: MARGIN, y: MARGIN + 10, w: A3.w - 2 * MARGIN, h: A3.h - 2 * MARGIN - TITLE.h - 14 };
    const scale = paperScale(view, area.w - 10, area.h - 10);
    const k = 1000 / scale;
    // At the standard scale, centred in the area.
    const bw = (view.bounds.maxX - view.bounds.minX) * k; const bh = (view.bounds.maxY - view.bounds.minY) * k;
    const frame = { k, ox: area.x + (area.w - bw) / 2 - view.bounds.minX * k, oy: area.y + (area.h - bh) / 2 - view.bounds.minY * k, unit: PX_MM };
    const all = shapes(view, frame);
    for (const s of all) draw(page, s);
    for (const s of all) if (s.t === 'text') await text(page, s.text, s.at.x, s.at.y, s.size, s.color, s.anchor, s.bold, s.rotate);
    // The frame, the title on top.
    box(page, MARGIN / 2, MARGIN / 2, A3.w - MARGIN, A3.h - MARGIN, '#111827', 0.5);
    await text(page, pick(lang, view.title), MARGIN, MARGIN + 4, 5, '#111827', 'start', true);
    await text(page, info.summary, MARGIN, MARGIN + 9.5, 3.2, '#374151', 'start', false);
    // The north arrow and the scale bar.
    if (view.north !== null) {
      const c = { x: A3.w - MARGIN - 12, y: MARGIN + 14 };
      const tip = (a: number, r: number) => ({ x: c.x + r * Math.sin(view.north! + a), y: c.y - r * Math.cos(view.north! + a) });
      const pts = [tip(0, 9), tip(2.5, 5), tip(Math.PI, 2), tip(-2.5, 5)];
      draw(page, { t: 'circle', c, r: 7, stroke: '#111827', fill: 'none', w: 0.25, tone: 'text' });
      draw(page, { t: 'path', pts, closed: true, stroke: '#111827', fill: '#111827', w: 0.2, dash: false, tone: 'text' });
      await text(page, lang === 'bn' ? 'উত্তর' : 'N', c.x, c.y - 10.5, 3, '#111827', 'middle', true);
    }
    const barFt = scaleBarFeet((40 / k));
    const barMm = barFt * 0.3048 * k;
    const by = A3.h - MARGIN - TITLE.h - 6;
    for (let s2 = 0; s2 < 4; s2 += 1) box(page, MARGIN + (s2 * barMm) / 4, by, barMm / 4, 1.6, '#111827', 0.2, s2 % 2 ? '#ffffff' : '#111827');
    await text(page, `0`, MARGIN, by - 1, 2.6, '#111827', 'middle', false);
    await text(page, lang === 'bn' ? `${num('bn', barFt)} ফুট` : `${barFt} ft`, MARGIN + barMm, by - 1, 2.6, '#111827', 'middle', false);
    // The legend and the notes, bottom left.
    let lx = MARGIN; const ly = A3.h - MARGIN - TITLE.h + 4;
    for (const l of view.legend) {
      const t = TONE[l.tone];
      box(page, lx, ly - 3, 6, 3.5, t.stroke === 'none' ? '#111827' : t.stroke, 0.3, t.fill === 'none' ? '#ffffff' : t.fill);
      await text(page, pick(lang, l.label), lx + 7.5, ly, 2.8, '#111827', 'start', false);
      lx += 12 + pick(lang, l.label).length * 1.6;
    }
    let ny = ly + 7;
    for (const note of view.notes.slice(0, 6)) {
      await text(page, pick(lang, note.text).slice(0, 150), MARGIN, ny, 2.7, note.warn ? '#b91c1c' : '#374151', 'start', Boolean(note.warn));
      ny += 4.6;
    }
    await titleBlock(page, pick(lang, view.title), scale, n + 1, sheets);
  }
  if (info.snapshot) {
    const page = doc.addPage([A3.w * PT, A3.h * PT]);
    const img = await doc.embedPng(info.snapshot.png);
    const aw = A3.w - 2 * MARGIN; const ah = A3.h - 2 * MARGIN - TITLE.h - 16;
    const s = Math.min(aw / info.snapshot.width, ah / info.snapshot.height);
    const w = info.snapshot.width * s; const h = info.snapshot.height * s;
    page.drawImage(img, { x: (MARGIN + (aw - w) / 2) * PT, y: (A3.h - (MARGIN + 14 + (ah - h) / 2) - h) * PT, width: w * PT, height: h * PT });
    box(page, MARGIN / 2, MARGIN / 2, A3.w - MARGIN, A3.h - MARGIN, '#111827', 0.5);
    const title: Pair = ['ত্রিমাত্রিক ছবি', '3D view'];
    await text(page, pick(lang, title), MARGIN, MARGIN + 4, 5, '#111827', 'start', true);
    await text(page, info.summary, MARGIN, MARGIN + 9.5, 3.2, '#374151', 'start', false);
    await titleBlock(page, pick(lang, title), null, sheets, sheets);
  }
  return doc.save();

  async function titleBlock(page: Page, title: string, scale: number | null, n: number, of: number) {
    const x = A3.w - MARGIN / 2 - TITLE.w; const y = A3.h - MARGIN / 2 - TITLE.h;
    box(page, x, y, TITLE.w, TITLE.h, '#111827', 0.5);
    box(page, x, y, TITLE.w, 10, '#b91c1c', 0.5, '#fee2e2');
    await text(page, lang === 'bn' ? 'শুধু এস্টিমেটের জন্য, নির্মাণের জন্য নয়' : 'For estimate only, not for construction', x + 4, y + 6.8, 3.6, '#b91c1c', 'start', true);
    await text(page, info.estimate, x + 4, y + 16, 3.6, '#111827', 'start', true);
    await text(page, title, x + 4, y + 22.5, 3.1, '#111827', 'start', false);
    const bits = [
      scale ? (lang === 'bn' ? `স্কেল ১:${num('bn', scale)} (এ৩)` : `Scale 1:${scale} (A3)`) : '',
      lang === 'bn' ? info.date.replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]) : info.date,
      lang === 'bn' ? `পাতা ${num('bn', n)}/${num('bn', of)}` : `Sheet ${n} of ${of}`,
    ].filter(Boolean).join('   ');
    await text(page, bits, x + 4, y + 29, 2.9, '#374151', 'start', false);
    await text(page, lang === 'bn' ? 'মাপ ফুটে, বন্ধনীতে মিটার। স্থপতি ও প্রকৌশলীর সাথে যাচাই করুন।' : 'Sizes in feet, metres in brackets. Check with the architect and engineer.', x + 4, y + 35.5, 2.6, '#374151', 'start', false);
  }
}

/** The views as one DXF in metres (the drawings side by side, 10 m apart, y up), a layer per kind of mark. English. */
export async function viewsDxf(views: View[]): Promise<string> {
  const { DxfWriter, point3d, Units } = await import('@tarikjabiri/dxf');
  const dxf = new DxfWriter();
  dxf.setUnits(Units.Meters);
  const layers = new Set<string>();
  const layer = (name: string) => { if (!layers.has(name)) { dxf.addLayer(name, 7, 'CONTINUOUS'); layers.add(name); } dxf.setCurrentLayerName(name); };
  let x0 = 0;
  for (const view of views) {
    // Text 12 px tall becomes 0.3 m, as on a 1:100 sheet.
    const frame = { k: 1, ox: x0 - view.bounds.minX, oy: -view.bounds.minY, unit: 0.025 };
    const p = (q: { x: number; y: number }) => point3d(q.x, -q.y, 0);
    for (const s of shapes(view, frame)) {
      layer(s.tone.toUpperCase());
      if (s.t === 'path') {
        if (s.pts.length === 2 && !s.closed) dxf.addLine(p(s.pts[0]), p(s.pts[1]));
        else dxf.addLWPolyline(s.pts.map((q) => ({ point: { x: q.x, y: -q.y } })), { flags: s.closed ? 1 : 0 });
      } else if (s.t === 'circle') dxf.addCircle(p(s.c), s.r);
      else {
        const clean = s.text.replace(/[^\x20-\x7E]/g, (ch) => (ch === '×' ? 'x' : ch === '²' ? '2' : ''));
        if (clean.trim()) dxf.addText(p(s.at), s.size, clean, { rotation: -s.rotate });
      }
    }
    layer('TEXT');
    dxf.addText(point3d(x0, 1.5, 0), 0.6, view.title[1].replace(/[^\x20-\x7E]/g, ''));
    x0 += view.bounds.maxX - view.bounds.minX + 10;
  }
  return dxf.stringify();
}
