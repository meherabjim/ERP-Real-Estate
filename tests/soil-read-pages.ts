/**
 * Made-up soil report pages for the reader tests: text items placed the way pdf.js gives them (x from the left, y up
 * from the bottom, w the width, so the right edge is x + w). No real report or name is in here.
 */
import type { PdfPages, TextItem } from '../src/soil/readPdf';

/** An item whose right edge is at `r`. Numbers line up on their right edge, as in a printed table. */
export const at = (s: string, r: number, y: number, w = 6 * s.length): TextItem => ({ x: r - w, y, w, s });
const fmt = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(2));

export interface SptRow { ft: number; n: number; n60: number; nc: number; soil: string }

/** Table 2.x: ft, m, field N, N60 and corrected N, and the soil word, for one borehole. */
export function sptPage(hole: number, rows: SptRow[], table = `TABLE – 2.${hole}`): TextItem[] {
  const out: TextItem[] = [at(`${table} : SPT values`, 200, 780, 160), at(`Bore Hole No. ${hole}`, 300, 760, 80)];
  rows.forEach((r, k) => {
    const y = 700 - 20 * k;
    out.push(at(String(r.ft), 50, y), at((r.ft * 0.3048).toFixed(2), 110, y), at(String(r.n), 160, y), at(fmt(r.n60), 210, y), at(fmt(r.nc), 260, y), at(r.soil, 330, y, 30));
  });
  return out;
}

export interface PileRowIn { ft: number; skin: number; cum: number; base: number; weight: number; value: number }

/** Table 3.x: bored pile capacities for one size, in short tons. */
export function boredPage(hole: number, inch: number, rows: PileRowIn[]): TextItem[] {
  const out: TextItem[] = [at(`TABLE – 3.${hole} Bored Pile capacity`, 260, 780, 220), at(`Bore Hole No. ${hole}`, 300, 760, 80), at(`${inch} inch Dia`, 400, 740, 60)];
  rows.forEach((r, k) => {
    const y = 700 - 20 * k;
    out.push(at(String(r.ft), 50, y), at((r.ft * 0.3048).toFixed(2), 110, y), at(fmt(r.skin), 160, y), at(fmt(r.cum), 210, y),
      at(fmt(r.base), 260, y), at(fmt(r.weight), 310, y), at(fmt(r.value), 360, y));
  });
  return out;
}

/** A boring log: total depth, water level in feet and inches, and layers (thickness in feet, description). */
export function logPage(hole: number, totalFt: number, gwl: string, layers: [string, string][]): TextItem[] {
  const out: TextItem[] = [
    at(`Bore Hole No. ${hole}`, 300, 790, 80), at(`Total Depth = ${totalFt} ft`, 300, 775, 100), at(`GWL ( - ) ${gwl}`, 300, 760, 80),
    { x: 40, y: 720, w: 70, s: 'Depth of soil strata' }, { x: 130, y: 720, w: 120, s: 'Description of Soil Strata' },
  ];
  layers.forEach(([thick, desc], k) => {
    const y = 650 - 80 * k;
    out.push({ x: 45, y, w: 30, s: thick }, { x: 125, y: y + 4, w: 120, s: desc });
  });
  return out;
}

/** The conclusion and summary page. */
export const conclusionPage = (): TextItem[] => [
  { x: 40, y: 760, w: 300, s: 'CONCLUSION' },
  { x: 40, y: 740, w: 400, s: 'The average bearing capacities (F.S.= 2.5) of bored piles with embedment length up to 65 ft are' },
  { x: 40, y: 720, w: 300, s: '65 Ton for 20 inch dia pile.' },
  { x: 40, y: 700, w: 300, s: 'Proposed building (G + 9)' },
  { x: 40, y: 680, w: 300, s: 'Water Table Level below : 5\'-0"' },
];

/** The test report in the known layout: two boreholes, one bored pile table, logs and a conclusion. */
export function knownReport(): PdfPages {
  const rows = (soils: string[], ns: number[]): SptRow[] => ns.map((n, k) => ({ ft: 5 * (k + 1), n, n60: n * 0.9, nc: n * 1.1, soil: soils[k] }));
  const soils = ['Clay', 'Clay', 'Silt', 'Silt', 'Sand', 'Sand', 'Sand', 'Sand', 'Sand', 'Sand'];
  return [
    [{ x: 40, y: 790, w: 200, s: 'TEST SOIL LABORATORY' }, { x: 40, y: 770, w: 200, s: 'Report on sub-soil investigation' }],
    sptPage(1, rows(soils, [2, 3, 5, 8, 12, 15, 18, 22, 26, 31])),
    sptPage(2, rows(soils, [3, 4, 6, 9, 13, 16, 20, 24, 28, 33])),
    boredPage(1, 20, [20, 25, 30, 35, 40, 45, 50, 55, 60, 65].map((ft, k) => ({ ft, skin: 2 + k, cum: 10 + 8 * k, base: 5 + k, weight: 2 + 0.5 * k, value: 6 + 4 * k }))),
    logPage(1, 50, '4\'-6"', [['8\'-0"', 'Grey soft clayey silt.'], ['42\'-0"', 'Medium dense fine sand.']]),
    logPage(2, 50, '5\'-0"', [['10\'-0"', 'Grey very soft silty clay.'], ['40\'-0"', 'Loose to medium dense fine sand.']]),
    conclusionPage(),
  ];
}

/** Another lab's SPT page: depths in metres with decimals, N and N60 under their headers, soil as a code or a description. */
export function metricSptPage(hole: number, rows: { m: number; n: number | null; n60: number; soil: string }[], note = ''): TextItem[] {
  const out: TextItem[] = [
    { x: 40, y: 790, w: 300, s: `Borehole No. ${hole} ${note}` }, { x: 40, y: 775, w: 200, s: 'Standard Penetration Test (SPT N-value)' },
    at('Depth (m)', 60, 735, 50), at('N', 120, 735, 6), at('N60', 180, 735, 18), { x: 220, y: 735, w: 60, s: 'Soil description' },
  ];
  rows.forEach((r, k) => {
    const y = 700 - 20 * k;
    out.push(at(r.m.toFixed(1), 60, y, 18));
    if (r.n !== null) out.push(at(String(r.n), 120, y, 12));
    out.push(at(r.n60.toFixed(1), 180, y, 18));
    if (r.soil) r.soil.split(' ').forEach((w, j) => out.push({ x: 220 + 45 * j, y, w: 40, s: w }));
  });
  return out;
}

/** Another lab's bored pile page: depth in metres, one 600 mm size, values in kN. */
export function metricPilePage(hole: number): TextItem[] {
  const out: TextItem[] = [
    { x: 40, y: 790, w: 300, s: `Borehole No. ${hole}` }, { x: 40, y: 775, w: 300, s: 'Safe capacity of bored cast-in-situ piles (kN)' },
    { x: 40, y: 760, w: 80, s: '600 mm dia' }, at('Depth (m)', 60, 735, 50),
  ];
  for (let k = 0; k < 8; k += 1) {
    const y = 700 - 20 * k;
    const d = 12 + 3 * k;
    out.push(at(d.toFixed(1), 60, y, 24), at(String(40 + 5 * k), 120, y, 18), at(String(300 + 60 * k), 180, y, 24), at(String(200 + 10 * k), 240, y, 24),
      at(String(60 + 6 * k), 300, y, 18), at(String(180 + 30 * k), 360, y, 24));
  }
  return out;
}

/** Another lab's boring log: the depth and the water level in metres. */
export const metricLogPage = (hole: number, depth: string, water: string): TextItem[] => [
  { x: 40, y: 790, w: 300, s: `Boring log of Borehole No. ${hole}` }, { x: 40, y: 770, w: 300, s: `Boring depth : ${depth}` }, { x: 40, y: 750, w: 300, s: `Ground water level : ${water}` },
];
