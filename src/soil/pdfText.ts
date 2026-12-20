/** Takes the text of every page of a PDF in the browser, with each piece's place on the page. */
import type { PdfPages, TextItem } from './readPdf';
import { looksLikeSketch, readPlot, sketchOfPage, type Ops, type PlotReading } from './soilSketch';

interface Content { items: unknown[] }

/** Turns pdf.js text content into positioned items. Also used by the tests, which load pdf.js for Node. */
export function toItems(content: Content): TextItem[] {
  return content.items
    .filter((i): i is { str: string; transform: number[]; width: number } => typeof (i as { str?: unknown }).str === 'string')
    .filter((i) => i.str.trim())
    .map((i) => ({ x: i.transform[4], y: i.transform[5], w: i.width, s: i.str.trim() }));
}

export async function pdfPages(data: ArrayBuffer, onPage?: (done: number, total: number) => void): Promise<PdfPages> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data), isEvalSupported: false }).promise;
  const pages: PdfPages = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      pages.push(toItems(await page.getTextContent()));
      page.cleanup();
      onPage?.(n, doc.numPages);
    }
  } finally {
    await doc.destroy();
  }
  return pages;
}

/**
 * The plot from the report's location sketch (soilSketch.ts), or null when no page has one that can be read. Read in
 * the browser when the report is added; failing here never stops the report being added.
 */
export async function pdfSketch(data: ArrayBuffer): Promise<PlotReading | null> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data), isEvalSupported: false }).promise;
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const words = (await page.getTextContent()).items.filter((i): i is typeof i & { str: string; transform: number[]; width: number; height: number } => 'str' in i);
      if (!looksLikeSketch(words)) { page.cleanup(); continue; }
      const plot = readPlot(sketchOfPage(await page.getOperatorList(), pdfjs.OPS as unknown as Ops, words));
      page.cleanup();
      if (plot) return plot;
    }
    return null;
  } finally {
    await doc.destroy();
  }
}
