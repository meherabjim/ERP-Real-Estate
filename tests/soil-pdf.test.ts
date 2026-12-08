// Reads both real soil report PDFs page by page and compares every number with the checked data files.
// Needs SOIL_PDFS: the folder with the two PDFs (8b1f94d1.pdf = report A, d4fedb23.pdf = report B). Skipped without it.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readSoilPages, type PdfPages } from '../src/soil/readPdf';
import { toItems } from '../src/soil/pdfText';
import type { SoilFile } from '../src/soil/transfer';

const DIR = process.env.SOIL_PDFS;
const REPORTS = [
  ['8b1f94d1.pdf', 'report-A-ibrahimpur.json'],
  ['d4fedb23.pdf', 'report-B-east-kafrul.json'],
] as const;

async function pages(path: string): Promise<PdfPages> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(path)), verbosity: 0 }).promise;
  const out: PdfPages = [];
  for (let n = 1; n <= doc.numPages; n++) out.push(toItems(await (await doc.getPage(n)).getTextContent()));
  await doc.destroy();
  return out;
}

const order = <T extends { pile_type: string; diameter_m: number; depth_m: number }>(rows: T[]) =>
  [...rows].sort((a, b) => a.pile_type.localeCompare(b.pile_type) || a.diameter_m - b.diameter_m || a.depth_m - b.depth_m);

describe.skipIf(!DIR || !existsSync(`${DIR}/${REPORTS[0][0]}`))('reading soil report PDFs', () => {
  for (const [pdf, json] of REPORTS) {
    it(`reads ${pdf} like the checked ${json}`, async () => {
      const want: SoilFile = JSON.parse(readFileSync(`../soil-report-data/${json}`, 'utf8'));
      const got = readSoilPages(await pages(`${DIR}/${pdf}`));
      expect(got.skipped).toEqual([]);
      const [g, w] = [got.file.report, want.report];
      expect([g.storeys, g.groundwater_m, g.fs_used, g.fs_clay, g.fs_sand]).toEqual([w.storeys, w.groundwater_m, w.fs_used, w.fs_clay, w.fs_sand]);
      expect(g.conclusions).toEqual(w.conclusions);
      expect(g.boreholes.map((b) => b.code)).toEqual(w.boreholes.map((b) => b.code));
      g.boreholes.forEach((b, k) => {
        const wb = w.boreholes[k];
        expect([b.code, b.total_depth_m, b.groundwater_m]).toEqual([wb.code, wb.total_depth_m, wb.groundwater_m]);
        expect(b.spt).toEqual(wb.spt);
        expect(order(b.capacities)).toEqual(order(wb.capacities));
        expect(b.layers.map((l) => l.thickness_m)).toEqual(wb.layers.map((l) => l.thickness_m));
      });
      // The firm, the site and the summary of work. Names are not written here, only their shape.
      expect(got.facts.consultant).toMatch(/^[A-Z][a-z]+ Soil [A-Z][a-z]+$/);
      expect(g.consultant).toBe(got.facts.consultant);
      expect(got.facts.site).toMatch(/Dhaka/);
      expect(got.facts.lab_status).toEqual({
        grain_size: 'done', atterberg: 'not_done', specific_gravity: 'done', ucs: 'done', consolidation: 'done', direct_shear: 'done',
      });
    }, 120000);
  }
});
