/**
 * The drawings (drawing.ts) as files: a vector PDF with pdf-lib (one A3 page a sheet) and a DXF with @tarikjabiri/dxf
 * (MIT), both from the same display list as the screen. The PDF uses the standard Helvetica font, which has no Bangla
 * letters, so the drawings for the PDF are made in English; the screen shows them in the chosen language.
 */
import type { Item, Sheet } from './drawing';

const MM_TO_PT = 72 / 25.4;

export async function drawingPdf(sheets: Sheet[]): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb, LineCapStyle } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.setTitle(sheets.map((s) => s.title).join(', '));
  doc.setProducer('ERP estimate');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const black = rgb(0, 0, 0); const grey = rgb(0.78, 0.78, 0.78);
  for (const sheet of sheets) {
    const page = doc.addPage([sheet.width * MM_TO_PT, sheet.height * MM_TO_PT]);
    const H = sheet.height;
    // The display list is in mm with y down the sheet; PDF points have y up.
    const pt = (p: { x: number; y: number }) => ({ x: p.x * MM_TO_PT, y: (H - p.y) * MM_TO_PT });
    const dash = (d?: string) => (d === 'dashdot' ? [6, 2, 1, 2] : d === 'dash' ? [4, 2] : undefined);
    for (const it of sheet.items) {
      if (it.kind === 'line') {
        page.drawLine({ start: pt(it.a), end: pt(it.b), thickness: it.weight * MM_TO_PT, color: black, dashArray: dash(it.dash), lineCap: LineCapStyle.Butt });
      } else if (it.kind === 'poly') {
        const ps = it.points.map(pt);
        const path = ps.map((p, k) => `${k ? 'L' : 'M'} ${p.x} ${-p.y}`).join(' ') + (it.closed ? ' Z' : '');
        page.drawSvgPath(path, { x: 0, y: 0, borderWidth: it.weight * MM_TO_PT, borderColor: black,
          ...(it.fill === 'solid' ? { color: black } : it.fill === 'grey' ? { color: grey } : it.fill === 'white' ? { color: rgb(1, 1, 1) } : {}) });
      } else if (it.kind === 'circle') {
        page.drawCircle({ ...pt(it.c), size: it.r * MM_TO_PT, borderWidth: it.weight * MM_TO_PT, borderColor: black });
      } else {
        const f = it.bold ? bold : font;
        const size = it.size * MM_TO_PT;
        const text = it.text.replace(/[^\x20-\x7E·×²³]/g, '');
        const w = f.widthOfTextAtSize(text, size);
        const p = pt(it.at);
        page.drawText(text, { x: p.x - (it.anchor === 'middle' ? w / 2 : it.anchor === 'end' ? w : 0), y: p.y, size, font: f, color: black });
      }
    }
  }
  return doc.save();
}

/** The sheets as one DXF in millimetres on paper (1 unit = 1 mm at the sheet's scale), a layer per kind of line. */
export async function drawingDxf(sheets: Sheet[]): Promise<string> {
  const { DxfWriter, point3d, Units } = await import('@tarikjabiri/dxf');
  const dxf = new DxfWriter();
  dxf.setUnits(Units.Millimeters);
  const layers = new Set<string>();
  const layer = (name: string) => { if (!layers.has(name)) { dxf.addLayer(name, 7, 'CONTINUOUS'); layers.add(name); } dxf.setCurrentLayerName(name); };
  sheets.forEach((sheet, k) => {
    // Sheets side by side, 20 mm apart; y up as DXF has it.
    const dx = k * (sheet.width + 20);
    const p = (q: { x: number; y: number }) => point3d(q.x + dx, sheet.height - q.y, 0);
    for (const it of sheet.items as Item[]) {
      layer(it.layer.toUpperCase());
      if (it.kind === 'line') dxf.addLine(p(it.a), p(it.b));
      else if (it.kind === 'poly') {
        const pts = it.points.map((q) => ({ point: { x: q.x + dx, y: sheet.height - q.y } }));
        dxf.addLWPolyline(pts, { flags: it.closed ? 1 : 0 });
      } else if (it.kind === 'circle') dxf.addCircle(p(it.c), it.r);
      else dxf.addText(p(it.at), it.size, it.text.replace(/[^\x20-\x7E]/g, ''));
    }
  });
  return dxf.stringify();
}
