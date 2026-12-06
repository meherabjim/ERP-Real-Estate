/**
 * The whole land application in one PDF for the admin: a cover report with the details, site visit, history and
 * the list of papers, then each paper. Photos become pages, and uploaded PDFs keep their own pages. Text is drawn
 * by the browser, so Bangla is shaped correctly. Every page gets the reference and its page number.
 * Opening each file is logged, as it is when a file is opened one by one.
 */
import type { Backend } from '../backend/types';
import { loadFile } from './files';

/** A4 at 150 dots per inch, and in PDF points. */
const PX = { w: 1240, h: 1754 };
const PT = { w: 595.28, h: 841.89 };
const M = 84; // side margin
const FOOT = 110; // room kept for the page footer
const C = { navy: '#0c1f3f', ink: '#16233b', muted: '#5b6a85', line: '#dde4ee', soft: '#f4f7fb', good: '#1f7a4d', goodBg: '#e3f3ea', bad: '#a3311f', badBg: '#fbe9e6', warn: '#7a5200', warnBg: '#fdf1d8' };

export interface Paper { label: string; required: boolean; fileId: string | null; mime: string; status: string; tone?: 'good' | 'bad' | 'warn' }
export interface PapersInput {
  company: string;
  title: string;
  reference: string;
  status: string;
  applicant: string;
  date: string;
  /** The form's answers: label and value. */
  details: [string, string][];
  /** More parts of the report, such as the site visit and the approval history. */
  sections: { title: string; rows: [string, string][] }[];
  papers: Paper[];
  words: {
    details: string; papers: string; missing: string; couldNotAdd: string; applicant: string; status: string; date: string;
    paper: string; required: string; checkedBy: string; approvedBy: string; signature: string;
  };
}

const font = (size: number, weight = 400) => `${weight} ${size}px "Noto Sans Bengali Variable", "Noto Sans Bengali", system-ui, sans-serif`;

function newCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = PX.w; canvas.height = PX.h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, PX.w, PX.h);
  ctx.textBaseline = 'top';
  return { canvas, ctx };
}

/** Splits text into lines that fit the width. */
function lines(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  for (const paragraph of String(text).split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width > width && line) { out.push(line); line = word; } else line = next;
    }
    out.push(line);
  }
  return out;
}

const toPng = (canvas: HTMLCanvasElement) => new Promise<Uint8Array>((done, fail) => canvas.toBlob(async (b) => {
  if (!b) { fail(new Error('canvas')); return; }
  done(new Uint8Array(await b.arrayBuffer()));
}, 'image/png'));

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

/** The report pages. Long parts continue on the next page under a small header. */
function reportPages(input: PapersInput): HTMLCanvasElement[] {
  const pages: HTMLCanvasElement[] = [];
  let { canvas, ctx } = newCanvas();
  const W = PX.w - M * 2;
  const smallHeader = () => {
    ctx.font = font(20, 600); ctx.fillStyle = C.muted; ctx.fillText(`${input.company}  ·  ${input.title}  ·  ${input.reference}`, M, 50);
    ctx.fillStyle = C.line; ctx.fillRect(M, 84, W, 2);
  };
  let y = 0;
  const room = (h: number) => {
    if (y + h <= PX.h - FOOT) return;
    pages.push(canvas); ({ canvas, ctx } = newCanvas()); smallHeader(); y = 120;
  };

  // Header band
  ctx.fillStyle = C.navy; ctx.fillRect(0, 0, PX.w, 230);
  ctx.fillStyle = '#ffffff'; ctx.font = font(24, 600); ctx.fillText(input.company.toUpperCase(), M, 62);
  ctx.font = font(52, 700); ctx.fillText(input.title, M, 104);
  ctx.textAlign = 'right'; ctx.font = font(24, 400); ctx.fillStyle = '#c9d6ea';
  ctx.fillText(input.reference, PX.w - M, 70); ctx.fillText(input.date, PX.w - M, 108); ctx.textAlign = 'left';
  y = 270;

  // Summary boxes
  const boxes: [string, string][] = [[input.words.applicant, input.applicant], [input.words.status, input.status], [input.words.date, input.date]];
  const bw = (W - 40) / 3;
  boxes.forEach(([k, v], n) => {
    const x = M + n * (bw + 20);
    ctx.fillStyle = C.soft; roundRect(ctx, x, y, bw, 108, 14); ctx.fill();
    ctx.font = font(20, 400); ctx.fillStyle = C.muted; ctx.fillText(k, x + 24, y + 20);
    ctx.font = font(28, 700); ctx.fillStyle = C.ink; ctx.fillText(lines(ctx, v || '—', bw - 48)[0], x + 24, y + 54);
  });
  y += 150;

  const heading = (text: string) => {
    room(120);
    ctx.font = font(30, 700); ctx.fillStyle = C.navy; ctx.fillText(text, M, y); y += 50;
    ctx.fillStyle = C.navy; ctx.fillRect(M, y, W, 3); y += 14;
  };
  const LABEL = 400;
  const rows = (items: [string, string][]) => {
    items.forEach(([k, v], n) => {
      ctx.font = font(22, 400); const left = lines(ctx, k, LABEL - 30);
      ctx.font = font(23, 600); const right = lines(ctx, v || '—', W - LABEL - 24);
      const h = Math.max(left.length, right.length) * 32 + 24;
      room(h);
      if (n % 2 === 0) { ctx.fillStyle = C.soft; ctx.fillRect(M, y, W, h); }
      ctx.font = font(22, 400); ctx.fillStyle = C.muted; left.forEach((l, i) => ctx.fillText(l, M + 16, y + 12 + i * 32));
      ctx.font = font(23, 600); ctx.fillStyle = C.ink; right.forEach((l, i) => ctx.fillText(l, M + LABEL, y + 12 + i * 32));
      y += h;
    });
    y += 34;
  };

  heading(input.words.details); rows(input.details);
  for (const s of input.sections) if (s.rows.length) { heading(s.title); rows(s.rows); }

  // Papers table
  heading(input.words.papers);
  input.papers.forEach((p, n) => {
    ctx.font = font(23, 400); const text = lines(ctx, p.label, W - 330);
    const h = text.length * 32 + 24;
    room(h);
    if (n % 2 === 0) { ctx.fillStyle = C.soft; ctx.fillRect(M, y, W, h); }
    ctx.font = font(22, 600); ctx.fillStyle = C.muted; ctx.fillText(String(n + 1).padStart(2, '0'), M + 16, y + 13);
    ctx.font = font(23, 400); ctx.fillStyle = C.ink; text.forEach((l, i) => ctx.fillText(l, M + 70, y + 12 + i * 32));
    const tone = p.fileId ? (p.tone ?? 'good') : (p.required ? 'bad' : 'warn');
    const [fg, bg] = tone === 'good' ? [C.good, C.goodBg] : tone === 'bad' ? [C.bad, C.badBg] : [C.warn, C.warnBg];
    const label = p.fileId ? p.status : `${input.words.missing}${p.required ? ` · ${input.words.required}` : ''}`;
    ctx.font = font(20, 700); const pw = ctx.measureText(label).width + 36;
    ctx.fillStyle = bg; roundRect(ctx, PX.w - M - pw - 12, y + 8, pw, 38, 19); ctx.fill();
    ctx.fillStyle = fg; ctx.fillText(label, PX.w - M - pw + 6, y + 15);
    y += h;
  });
  y += 60;

  // Signatures
  room(200);
  const sw = (W - 60) / 2;
  [input.words.checkedBy, input.words.approvedBy].forEach((who, n) => {
    const x = M + n * (sw + 60);
    ctx.font = font(22, 600); ctx.fillStyle = C.ink; ctx.fillText(who, x, y);
    ctx.fillStyle = C.muted; ctx.fillRect(x, y + 120, sw, 2);
    ctx.font = font(19, 400); ctx.fillText(input.words.signature, x, y + 132);
  });
  pages.push(canvas);
  return pages;
}

/** The heading over each paper: its number and name. Returns where the content starts. */
function paperHeader(ctx: CanvasRenderingContext2D, input: PapersInput, n: number, label: string): number {
  ctx.font = font(20, 600); ctx.fillStyle = C.muted;
  ctx.fillText(`${input.reference}  ·  ${input.words.paper} ${String(n).padStart(2, '0')}`, M, 56);
  ctx.font = font(32, 700); ctx.fillStyle = C.navy;
  const text = lines(ctx, label, PX.w - M * 2);
  text.forEach((l, i) => ctx.fillText(l, M, 92 + i * 42));
  const y = 92 + text.length * 42 + 10;
  ctx.fillStyle = C.navy; ctx.fillRect(M, y, PX.w - M * 2, 3);
  return y + 30;
}

/** A page with the paper's name at the top and the photo below it, scaled to fit. */
async function photoPage(input: PapersInput, n: number, label: string, blob: Blob): Promise<HTMLCanvasElement> {
  const { canvas, ctx } = newCanvas();
  const top = paperHeader(ctx, input, n, label);
  const img = await createImageBitmap(blob);
  const scale = Math.min((PX.w - M * 2) / img.width, (PX.h - top - FOOT - 20) / img.height, 4);
  const w = img.width * scale; const h = img.height * scale;
  ctx.drawImage(img, (PX.w - w) / 2, top, w, h);
  ctx.strokeStyle = C.line; ctx.lineWidth = 2; ctx.strokeRect((PX.w - w) / 2, top, w, h);
  img.close();
  return canvas;
}

/** A page put before the pages of an uploaded PDF, or saying a file could not be added. */
function titlePage(input: PapersInput, n: number, label: string, note = ''): HTMLCanvasElement {
  const { canvas, ctx } = newCanvas();
  const y = paperHeader(ctx, input, n, label);
  if (note) { ctx.font = font(24, 400); ctx.fillStyle = C.bad; lines(ctx, note, PX.w - M * 2).forEach((l, i) => ctx.fillText(l, M, y + i * 34)); }
  return canvas;
}

export async function papersPdf(backend: Backend, input: PapersInput): Promise<Blob> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  await document.fonts.load(font(24)).catch(() => undefined);
  await document.fonts.load(font(24, 700)).catch(() => undefined);
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${input.title} ${input.reference}`);
  pdf.setAuthor(input.company);
  const addCanvas = async (canvas: HTMLCanvasElement) => {
    const png = await pdf.embedPng(await toPng(canvas));
    pdf.addPage([PT.w, PT.h]).drawImage(png, { x: 0, y: 0, width: PT.w, height: PT.h });
  };
  for (const c of reportPages(input)) await addCanvas(c);
  let n = 0;
  for (const p of input.papers) {
    if (!p.fileId) continue;
    n += 1;
    try {
      const blob = await loadFile(backend, p.fileId);
      if (p.mime === 'application/pdf') {
        const source = await PDFDocument.load(await blob.arrayBuffer(), { ignoreEncryption: true });
        await addCanvas(titlePage(input, n, p.label));
        for (const page of await pdf.copyPages(source, source.getPageIndices())) pdf.addPage(page);
      } else {
        await addCanvas(await photoPage(input, n, p.label, blob));
      }
    } catch {
      await addCanvas(titlePage(input, n, p.label, input.words.couldNotAdd));
    }
  }
  // The reference and page number on every page, also on the pages of uploaded PDFs.
  const helvetica = await pdf.embedFont(StandardFonts.Helvetica);
  const all = pdf.getPages();
  all.forEach((page, i) => {
    const { width } = page.getSize();
    const text = `${input.reference}   ${i + 1} / ${all.length}`;
    const size = 8;
    page.drawLine({ start: { x: 40, y: 30 }, end: { x: width - 40, y: 30 }, thickness: 0.5, color: rgb(0.85, 0.88, 0.92) });
    page.drawText(text, { x: width - 40 - helvetica.widthOfTextAtSize(text, size), y: 18, size, font: helvetica, color: rgb(0.36, 0.42, 0.52) });
  });
  const bytes = await pdf.save();
  return new Blob([bytes as BlobPart], { type: 'application/pdf' });
}
