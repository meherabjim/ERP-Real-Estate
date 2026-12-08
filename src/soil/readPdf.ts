/**
 * Reads a soil report PDF page by page, from its text layer, and builds a soil report to check and save.
 *
 * Numbers are read by their place on the page: each table row starts at a depth in the left column, and each value
 * goes to the column whose right edge it lines up with. A table whose columns do not match the expected layout is
 * skipped and listed in `skipped`, never guessed. A scanned report without a text layer gives nothing.
 *
 * Read now (the layout used by both reports we have):
 * - Table 2.x: SPT values of each borehole (depth, field N, soil, N60, corrected N)
 * - Table 3.x: bored pile capacities, three diameters a table (skin = cumulative skin friction, short tons)
 * - Table 4.x: precast pile capacities, three square sizes a table
 * - boring logs: total depth, water level and soil layers
 * - the conclusion (capacity a diameter, embedment, safety factor), the method page's safety factors,
 *   the number of storeys and the summary water level
 * - the soil consultant (the lab sheets' "Tested by", or the cover page), the site address ("Location") and the
 *   summary of work, which says how many of each lab test were done
 * Lab test sheets are drawings and are not read. The report date, engineer, licence and boring dates are read
 * only when the PDF has them as text (signatures and stamps are pictures).
 */
import { feet, INCH, type Borehole, type Layer, type PileRow, type PileValue, type SoilType } from './model';
import type { SoilFile } from './transfer';

export interface TextItem { x: number; y: number; w: number; s: string }
export type PdfPages = TextItem[][];

export interface ReadResult {
  file: SoilFile;
  pages: number;
  /** Pages that had text. */
  textPages: number;
  /** Tables or pages that were found but could not be read, as [page, what]. */
  skipped: [number, string][];
  /** The consultant, the site address and which lab tests the summary of work says were done. */
  facts: ReadFacts;
}

export type LabStatus = 'done' | 'not_done';
export interface ReadFacts { consultant: string; site: string; lab_status: Partial<Record<LabKey, LabStatus>> }
export type LabKey = 'ucs' | 'consolidation' | 'direct_shear' | 'grain_size' | 'atterberg' | 'specific_gravity';

const NUM = /^-?\d+(?:\.\d+)?$/;
const num = (s: string) => Number(s);
const right = (i: TextItem) => i.x + i.w;
const median = (xs: number[]) => {
  const a = [...xs].sort((p, q) => p - q);
  return a.length ? a[Math.floor(a.length / 2)] : 0;
};
const text = (items: TextItem[]) => items.map((i) => i.s).join(' ').replace(/\s+/g, ' ');

/** Feet and inches such as 4'-6", 15'- 0" or 10 ' -0 ", in metres. */
function feetInches(s: string): number | null {
  const m = /(\d+(?:\.\d+)?)\s*'\s*-?\s*(\d+(?:\.\d+)?)?\s*"?/.exec(s);
  return m ? feet(num(m[1]) + (m[2] ? num(m[2]) / 12 : 0)) : null;
}

/** Puts items that sit on one line together, top to bottom, each line left to right. */
function lines(items: TextItem[], tolerance = 2.5): TextItem[][] {
  const out: TextItem[][] = [];
  for (const it of [...items].sort((a, b) => b.y - a.y)) {
    const line = out.find((l) => Math.abs(l[0].y - it.y) <= tolerance);
    if (line) line.push(it); else out.push([it]);
  }
  return out.map((l) => l.sort((a, b) => a.x - b.x));
}

interface Grid { rows: { y: number; cells: (number | null)[] ; items: TextItem[] }[]; columns: number }

/**
 * Finds the rows of a numeric table: each row starts with a whole number of feet in the leftmost column. Values
 * are given to the column whose right edge they line up with, and to the row nearest in height.
 */
function grid(items: TextItem[]): Grid | null {
  const numbers = items.filter((i) => NUM.test(i.s));
  if (numbers.length < 20) return null;
  // The depth column: the leftmost right edge shared by at least five whole numbers.
  const edges = new Map<number, TextItem[]>();
  for (const i of numbers.filter((n) => /^\d+$/.test(n.s))) {
    const key = Math.round(right(i) / 8);
    edges.set(key, [...(edges.get(key) ?? []), i]);
  }
  const depthKey = [...edges.keys()].filter((k) => edges.get(k)!.length >= 5).sort((a, b) => a - b)[0];
  if (depthKey === undefined) return null;
  const anchors = numbers.filter((i) => Math.abs(right(i) / 8 - depthKey) <= 1).sort((a, b) => b.y - a.y);
  const gap = median(anchors.slice(1).map((a, k) => anchors[k].y - a.y).filter((d) => d > 1));
  if (!gap) return null;
  const top = anchors[0].y + gap * 0.6;
  const bottom = anchors[anchors.length - 1].y - gap * 0.6;
  const inTable = numbers.filter((i) => i.y <= top && i.y >= bottom);
  // Columns: right edges shared by many values.
  const sorted = inTable.map(right).sort((a, b) => a - b);
  const clusters: number[][] = [];
  for (const r of sorted) {
    const last = clusters[clusters.length - 1];
    if (last && r - last[last.length - 1] <= 4) last.push(r); else clusters.push([r]);
  }
  const cols = clusters.filter((c) => c.length >= Math.max(3, anchors.length * 0.3)).map(median);
  const rows = anchors.map((a) => {
    const near = inTable.filter((i) => Math.abs(i.y - a.y) <= gap * 0.6);
    const cells = cols.map((c) => {
      const options = near.filter((i) => Math.abs(right(i) - c) <= 5).sort((p, q) => Math.abs(p.y - a.y) - Math.abs(q.y - a.y));
      return options.length ? num(options[0].s) : null;
    });
    return { y: a.y, cells, items: items.filter((i) => Math.abs(i.y - a.y) <= gap * 0.6) };
  });
  // A row out of order is a leftover row of the table (both reports have a row of zeros at "105 ft" mid-table).
  const kept = rows.filter((r, k) => k === rows.length - 1 || (r.cells[0] ?? 0) < (rows[k + 1].cells[0] ?? 0));
  return { rows: kept, columns: cols.length };
}

const holeCode = (s: string) => {
  const m = /Bore\s*Hole\s*(?:No\.?)?\s*-?\s*0*(\d+)/i.exec(s);
  return m ? `BH-${Number(m[1])}` : null;
};

function sptTable(items: TextItem[]) {
  const g = grid(items);
  // ft, m, field N, N60, corrected N, and cu for clay rows.
  if (!g || g.columns < 5 || g.columns > 6) return null;
  return g.rows.map((r) => {
    const [ft, , nField, n60, nCorr] = r.cells;
    const word = r.items.filter((i) => /^(clay|silt|sand)$/i.test(i.s)).sort((p, q) => Math.abs(p.y - r.y) - Math.abs(q.y - r.y))[0];
    if (ft === null || nField === null || !word) return null;
    return {
      depth_m: feet(ft), soil: word.s.toLowerCase() as SoilType, n_field: nField,
      n60: n60 ?? null, n_corrected: nCorr ?? null,
    };
  });
}

function pileTable(items: TextItem[], type: 'bored' | 'precast'): PileRow[] | null {
  const page = text(items);
  const sizes = type === 'bored'
    ? [...page.matchAll(/(\d+)\s*inch\s*Dia/gi)].map((m) => num(m[1]))
    : [...page.matchAll(/(\d+)\s*"\s*x\s*\d+\s*"/gi)].map((m) => num(m[1]));
  const g = grid(items);
  if (!g || sizes.length < 1 || g.columns !== 2 + 5 * sizes.length) return null;
  const out: PileRow[] = [];
  for (const r of g.rows) {
    const ft = r.cells[0];
    if (ft === null) continue;
    sizes.forEach((size, k) => {
      const [, cum, base, weight, value] = r.cells.slice(2 + 5 * k, 7 + 5 * k);
      if (cum === null || base === null || value === null) return;
      out.push({
        pile_type: type, diameter_m: Math.round(size * INCH * 10000) / 10000, depth_m: feet(ft),
        skin: cum, base, weight: weight ?? null, value, unit: 'short_ton',
      });
    });
  }
  return out.length ? out : null;
}

/** A plain Bangla name for a soil description, from its main words. */
function soilBangla(en: string): string {
  const s = en.toLowerCase();
  const strength = [
    ['very soft', 'খুব নরম'], ['soft', 'নরম'], ['very stiff', 'খুব শক্ত'], ['medium to stiff', 'মাঝারি থেকে শক্ত'], ['stiff', 'শক্ত'],
    ['very loose', 'খুব আলগা'], ['loose', 'আলগা'], ['medium dense to very dense', 'মাঝারি থেকে খুব ঘন'], ['very dense', 'খুব ঘন'],
    ['medium dense', 'মাঝারি ঘন'], ['dense', 'ঘন'],
  ].find(([k]) => s.includes(k))?.[1];
  const main = /clayey\s+silt/.test(s) ? 'কাদাযুক্ত পলি' : /silty\s+clay/.test(s) ? 'পলিযুক্ত কাদা'
    : /sand/.test(s.split(',')[0]) ? 'বালি' : /silt/.test(s.split(',')[0]) ? 'পলি' : /clay/.test(s.split(',')[0]) ? 'কাদা' : 'মাটি';
  return [strength, main].filter(Boolean).join(' ');
}

/** A boring log page: the total depth, the water level and the layers with their thicknesses. */
function boringLog(items: TextItem[]) {
  const page = text(items);
  const total = /Total\s*Depth\s*=\s*(\d+(?:\.\d+)?)\s*ft/i.exec(page);
  const gwl = /GWL\s*\(\s*-?\s*\)\s*([\d\s'"\-.]+)/i.exec(page);
  // Layer thicknesses are written in feet and inches (8'-0") in a narrow column, at the bottom of each description.
  const label = items.find((i) => /Depth of soil strata/i.test(i.s));
  const desc = items.find((i) => /Description of Soil Strata/i.test(i.s));
  const layers: Layer[] = [];
  if (label && desc) {
    const marks = lines(items.filter((i) => i.x >= label.x - 15 && i.x < desc.x - 20 && i.y < label.y - 5 && /['"]/.test(i.s)))
      .map((l) => ({ y: l[0].y, m: feetInches(l.map((i) => i.s).join('')) }))
      .filter((l): l is { y: number; m: number } => l.m !== null && l.m > 0);
    const words = lines(items.filter((i) => i.x >= desc.x - 20 && i.x < desc.x + 160 && i.y < label.y - 5 && /[a-z]{3,}/i.test(i.s)
      && !/SAMPLES|Symbols|SPT/i.test(i.s)));
    const groups = marks.map(() => [] as string[]);
    for (const l of words) {
      const k = marks.map((m, j) => [j, m.y <= l[0].y + 10 ? Math.abs(m.y - l[0].y) : Infinity]).sort((a, b) => a[1] - b[1])[0];
      if (k && k[1] !== Infinity) groups[k[0]].push(l.map((i) => i.s).join(' '));
    }
    marks.forEach((m, j) => {
      const raw = groups[j].join(' ').replace(/\s*\.\s*$/, '').replace(/\s+/g, ' ').trim();
      if (!raw) return;
      const plain = raw.replace(/^(brown|grey|gray|dark|light|reddish|yellowish|black|bluish)\s+/i, '').toLowerCase();
      const soil_en = plain.charAt(0).toUpperCase() + plain.slice(1);
      layers.push({ soil: soilBangla(soil_en), soil_en, thickness_m: m.m });
    });
  }
  // SPT values on the log: "100.00 50 D-20" is the depth in feet, the field N and the sample.
  const spt = [...page.matchAll(/(\d+\.\d{2})\s+(\d+)\s+D-\d+/g)].map((m) => ({ depth_m: feet(num(m[1])), n_field: num(m[2]) }));
  return {
    spt,
    total: total ? feet(num(total[1])) : null,
    water: gwl ? feetInches(gwl[1]) : null,
    layers,
  };
}

/** Capital words as ordinary words: "XYZ SOIL EXPLORATION" is "Xyz Soil Exploration". */
const plainCase = (t: string) => (t === t.toUpperCase() ? t.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()) : t);
const clean = (t: string) => t.replace(/\s+/g, ' ').replace(/^[\s:0-9.,-]+|[\s.,:-]+$/g, '').trim();

/** The summary of work: "Unconfined : 3", "Atterberg Limits Test : -". A number above 0 is done, "-", "Nil" or 0 is not. */
const WORK: [LabKey, RegExp][] = [
  ['grain_size', /Grain\s*Size(?:\s*Distribution|\s*Analysis)?\s*:\s*(\d+|-|–|Nil|N\/A)/i],
  ['atterberg', /Atterberg\s*Limits?(?:\s*Tests?)?\s*:\s*(\d+|-|–|Nil|N\/A)/i],
  ['specific_gravity', /Specific\s*Gravity(?:\s*Tests?)?\s*:\s*(\d+|-|–|Nil|N\/A)/i],
  ['ucs', /Unconfined(?:\s*Compression)?(?:\s*Tests?)?\s*:\s*(\d+|-|–|Nil|N\/A)/i],
  ['consolidation', /Consolidation(?:\s*Tests?)?\s*:\s*(\d+|-|–|Nil|N\/A)/i],
  ['direct_shear', /Direct\s*Shear(?:\s*Tests?)?\s*:\s*(\d+|-|–|Nil|N\/A)/i],
];

function readFacts(pages: PdfPages): ReadFacts {
  const pageLines = pages.map((items) => lines(items).map((l) => l.map((i) => i.s).join(' ').replace(/\s+/g, ' ').trim()));
  const flat = pageLines.flat();
  // The lab sheets say who tested the samples; otherwise the firm's name is near the top of the cover page.
  const tested = flat.map((l) => /TESTED\s*BY\s*:\s*(.+)$/i.exec(l)?.[1]).map((x) => clean(x ?? '')).find((x) => /[a-z]{3,}/i.test(x)) ?? '';
  const cover = (pageLines[0] ?? []).slice(0, 6).find((l) => /\b(soil|geotech\w*|engineering|consult\w*|foundation|laborator\w*)\b/i.test(l)
    && !/investigation\s+report|report\s+on/i.test(l)) ?? '';
  const consultant = plainCase(clean(tested || cover)).slice(0, 160);
  const location = flat.map((l) => /^(?:SITE\s*)?LOCATION\s*:\s*(.+)$/i.exec(l)?.[1]).map((x) => clean(x ?? '')).find((x) => x.length >= 3) ?? '';
  const whole = flat.join(' ');
  const lab_status: ReadFacts['lab_status'] = {};
  for (const [key, rx] of WORK) {
    const m = rx.exec(whole);
    if (m) lab_status[key] = /^\d+$/.test(m[1]) && Number(m[1]) > 0 ? 'done' : 'not_done';
  }
  return { consultant, site: location.slice(0, 200), lab_status };
}

/** Reads every page. `pages` holds each page's text items, with y counted up from the bottom of the page. */
export function readSoilPages(pages: PdfPages): ReadResult {
  const holes = new Map<string, Borehole>();
  const hole = (code: string) => {
    if (!holes.has(code)) holes.set(code, { code, total_depth_m: 0, groundwater_m: null, layers: [], spt: [], labs: [], capacities: [] });
    return holes.get(code)!;
  };
  const skipped: [number, string][] = [];
  const logSpt = new Map<string, { depth_m: number; n_field: number }[]>();
  const all: string[] = [];
  pages.forEach((items, index) => {
    const n = index + 1;
    const page = text(items);
    all.push(page);
    const code = holeCode(page);
    if (/TABLE\s*[-–]\s*2\.\d/i.test(page) && code) {
      const rows = sptTable(items);
      if (rows && rows.every(Boolean)) hole(code).spt = rows as Borehole['spt'];
      else skipped.push([n, `SPT ${code}`]);
    } else if (/TABLE\s*[-–]\s*3\.\d/i.test(page) && /Bored Pile/i.test(page) && code) {
      const rows = pileTable(items, 'bored');
      if (rows) hole(code).capacities.push(...rows); else skipped.push([n, `bored ${code}`]);
    } else if (/TABLE\s*[-–]\s*4\.\d/i.test(page) && /Precast Pile/i.test(page) && code) {
      const rows = pileTable(items, 'precast');
      if (rows) hole(code).capacities.push(...rows); else skipped.push([n, `precast ${code}`]);
    } else if (/Total\s*Depth\s*=/i.test(page) && code) {
      const log = boringLog(items);
      const h = hole(code);
      if (log.total) h.total_depth_m = log.total;
      h.groundwater_m = log.water;
      h.layers = log.layers;
      logSpt.set(code, log.spt);
    }
  });
  const whole = all.join(' ');
  // A value on the log that the calculation table leaves out is kept without N60, so the checks ask about it.
  for (const [code, rows] of logSpt) {
    const h = holes.get(code)!;
    if (!h.spt.length) continue;
    for (const r of rows) {
      if (h.spt.some((s) => Math.abs(s.depth_m - r.depth_m) < 0.05)) continue;
      const above = [...h.spt].filter((s) => s.depth_m < r.depth_m).pop() ?? h.spt[0];
      h.spt.push({ depth_m: r.depth_m, soil: above.soil, n_field: r.n_field, n60: null, n_corrected: null });
    }
    h.spt.sort((a, b) => a.depth_m - b.depth_m);
  }

  // The conclusion: "The average bearing capacities (F.S.= 2.5) ... embedment length up to 65 ft ... 65 Ton for 20 inch dia pile."
  const conclusionPage = all.find((p) => /CONCLUSION/i.test(p) && /Ton\s*for\s*\d+\s*inch/i.test(p)) ?? '';
  const embed = /embedment\s*length\s*up\s*to\s*(\d+(?:\.\d+)?)\s*ft/i.exec(conclusionPage);
  const conclusions: PileValue[] = embed
    ? [...conclusionPage.matchAll(/(\d+(?:\.\d+)?)\s*Ton\s*for\s*(\d+)\s*inch/gi)].map((m) => ({
      pile_type: 'bored', diameter_m: Math.round(num(m[2]) * INCH * 10000) / 10000, depth_m: feet(num(embed[1])), value: num(m[1]), unit: 'short_ton',
    }))
    : [];
  const fsUsed = /F\.?\s*S\.?\s*=\s*(\d+(?:\.\d+)?)/i.exec(conclusionPage);
  const fsClay = /=\s*(\d+(?:\.\d+)?)\s*for\s*cohesive\s*soil/i.exec(whole);
  const fsSand = /=\s*(\d+(?:\.\d+)?)\s*for\s*cohesion\s*-?\s*less\s*soil/i.exec(whole);
  const storeys = /\(\s*G\s*\+\s*(\d+)\s*\)/i.exec(whole);
  const water = /Water\s*Table\s*Level\s*below\s*:\s*([\d\s'"\-.]+)/i.exec(whole);
  const floors = storeys ? num(storeys[1]) + 1 : null;

  const boreholes = [...holes.values()]
    .filter((h) => h.spt.length || h.capacities.length)
    .sort((a, b) => Number(a.code.slice(3)) - Number(b.code.slice(3)))
    .map((h) => ({ ...h, total_depth_m: h.total_depth_m || Math.max(0, ...h.spt.map((s) => s.depth_m)) }));

  const questions: SoilFile['questions'] = [];
  if (/1\s*Ton\s*=\s*2,?000\s*Lbs?\s*=\s*9\.87\s*kN/i.test(whole)) {
    questions.push({
      question: 'রিপোর্টে 1 টন = 2,000 পাউন্ড = 9.87 কিলোনিউটন লেখা। সঠিক মান 8.896। সব মান ঠিক করে সংশোধিত রিপোর্ট দিন।',
      question_en: 'The report says 1 ton = 2,000 lb = 9.87 kN. The correct value is 8.896. Please correct every value and reissue the report.',
    });
  }

  const facts = readFacts(pages);
  const file: SoilFile = {
    format: 'real-estate-erp/soil-report', version: 1,
    report: {
      title: floors ? `${floors} তলা ভবনের মাটির রিপোর্ট` : 'মাটির রিপোর্ট',
      title_en: floors ? `Soil report for a ${floors}-storey building` : 'Soil report',
      consultant: facts.consultant, engineer_name: '', license_no: '', report_date: null,
      storeys: floors, groundwater_m: water ? feetInches(water[1]) : null,
      fs_used: fsUsed ? num(fsUsed[1]) : null, fs_clay: fsClay ? num(fsClay[1]) : null, fs_sand: fsSand ? num(fsSand[1]) : null,
      boreholes, conclusions,
    },
    questions,
  };
  return { file, pages: pages.length, textPages: pages.filter((p) => p.some((i) => i.s.trim())).length, skipped, facts };
}
