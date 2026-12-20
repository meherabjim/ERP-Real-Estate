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
 *
 * Other labs (step 9 of the estimate plan, section 15.6): the page names, units and soil words come from a lab
 * profile (profiles.ts). The known layout is tried first and kept when it finds any table, so it reads as before;
 * otherwise a generic profile reads depths in metres or feet with decimals, soil codes and descriptions, and the pile
 * unit from the page. A table row that cannot be read is left out and flagged, instead of the whole table, when most
 * of the table reads. A table that goes on over the next page is joined. Every value gets a status (validate.ts).
 */
import { feet, INCH, type Borehole, type Layer, type PileRow, type PileValue } from './model';
import { PROFILES, type DepthUnit, type ReadProfile } from './profiles';
import type { SoilFile } from './transfer';
import { validateRead, type ReadFlag, type ReadValue } from './validate';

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
  /** The lab profile that read the report (profiles.ts). */
  profile: ReadProfile['name'];
  /** Every value looked for, with its page and status, and the flags that explain the ones not ok (validate.ts). */
  values: ReadValue[];
  flags: ReadFlag[];
}

export type LabStatus = 'done' | 'not_done';
export interface ReadFacts {
  consultant: string; site: string; lab_status: Partial<Record<LabKey, LabStatus>>;
  /**
   * The share of the pile capacity to use when no pile load test is done, when the report says so ("If pile load test
   * is not performed then the value of pile capacity should be considered half": 0.5). Null when it says nothing.
   */
  untested_share: number | null;
}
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

interface Grid { rows: { y: number; cells: (number | null)[] ; items: TextItem[] }[]; columns: number; cols: number[]; top: number }

/**
 * Finds the rows of a numeric table: each row starts with a whole number of feet in the leftmost column. Values
 * are given to the column whose right edge they line up with, and to the row nearest in height.
 */
function grid(items: TextItem[], decimals = false): Grid | null {
  const numbers = items.filter((i) => NUM.test(i.s));
  if (numbers.length < 20) return null;
  // The depth column: the leftmost right edge shared by at least five whole numbers (or, for other labs, five
  // numbers that are not below zero, such as 1.5, 3.0, 4.5 m).
  const edges = new Map<number, TextItem[]>();
  for (const i of numbers.filter((n) => (decimals ? /^\d+(?:\.\d+)?$/ : /^\d+$/).test(n.s))) {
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
  return { rows: kept, columns: cols.length, cols, top: anchors[0].y + gap * 0.4 };
}

type SptRow = Borehole['spt'][number];
/** A table's rows, null where a row could not be read, with the depth of each row in metres where it is known. */
interface Rows<T> { rows: (T | null)[]; depths: (number | null)[] }

const words = (r: Grid['rows'][number]) => r.items.filter((i) => !NUM.test(i.s)).map((i) => ({ s: i.s, x: i.x, dy: i.y - r.y }));
const toM = (x: number, unit: DepthUnit) => (unit === 'ft' ? feet(x) : Math.round(x * 1000) / 1000);
/** Two depth columns, feet then metres, as most rows show (the known layout prints both). */
const feetAndMetres = (g: Grid) => g.columns >= 3
  && g.rows.filter((r) => r.cells[0] !== null && r.cells[1] !== null && Math.abs((r.cells[0] as number) * 0.3048 - (r.cells[1] as number)) <= 0.02).length >= g.rows.length * 0.8;

/** The column under a header word, if the page has one above the table. */
function headerColumn(items: TextItem[], g: Grid, rx: RegExp): number | null {
  const head = items.filter((i) => i.y > g.top && !NUM.test(i.s) && rx.test(i.s.trim()));
  if (!head.length) return null;
  const h = head.sort((a, b) => a.y - b.y)[0];
  const k = g.cols.map((c, j) => [j, Math.abs(c - right(h))]).filter(([j]) => j > 0).sort((a, b) => a[1] - b[1])[0];
  return k && k[1] <= 40 ? k[0] : null;
}

function sptTable(items: TextItem[], profile: ReadProfile, unit: DepthUnit): Rows<SptRow> | null {
  const g = grid(items, profile.decimals);
  if (profile.name === 'tables') {
    // ft, m, field N, N60, corrected N, and cu for clay rows.
    if (!g || g.columns < 5 || g.columns > 6) return null;
    const rows = g.rows.map((r) => {
      const [ft, , nField, n60, nCorr] = r.cells;
      const soil = profile.soil(words(r));
      if (ft === null || nField === null || !soil) return null;
      return { depth_m: feet(ft), soil, n_field: nField, n60: n60 ?? null, n_corrected: nCorr ?? null };
    });
    return { rows, depths: g.rows.map((r) => (r.cells[0] === null ? null : feet(r.cells[0]))) };
  }
  // Other labs: the depth, then N; N60 and corrected N only where a header names them.
  if (!g || g.columns < 2) return null;
  const both = feetAndMetres(g);
  const depthOf = (c: (number | null)[]) => (both ? (c[1] === null ? null : Math.round(c[1] * 1000) / 1000) : c[0] === null ? null : toM(c[0], unit));
  const nCol = headerColumn(items, g, /^(N|SPT\s*-?\s*N|N\s*-?\s*values?|Field\s*N|N\s*\(?field\)?|Observed\s*N|Blows?|SPT)$/i) ?? (both ? 2 : 1);
  const n60Col = headerColumn(items, g, /^N\s*-?\s*60$/i);
  const corrCol = headerColumn(items, g, /^(N\s*\(?corr\w*\)?|Corrected\s*N|N1\s*\(?60\)?|N')$/i);
  const rows = g.rows.map((r) => {
    const depth = depthOf(r.cells);
    const n = r.cells[nCol] ?? null;
    const soil = profile.soil(words(r));
    if (depth === null || n === null || !soil) return null;
    return { depth_m: depth, soil, n_field: n, n60: n60Col === null ? null : r.cells[n60Col] ?? null, n_corrected: corrCol === null ? null : r.cells[corrCol] ?? null };
  });
  return { rows, depths: g.rows.map((r) => depthOf(r.cells)) };
}

function pileTable(items: TextItem[], type: 'bored' | 'precast', profile: ReadProfile, unit: DepthUnit): PileRow[] | null {
  const page = text(items);
  // Sizes in inches; other labs may give millimetres ("600 mm dia").
  const inches = type === 'bored'
    ? [...page.matchAll(/(\d+)\s*inch\s*Dia/gi)].map((m) => num(m[1]) * INCH)
    : [...page.matchAll(/(\d+)\s*"\s*x\s*\d+\s*"/gi)].map((m) => num(m[1]) * INCH);
  const mm = profile.name === 'generic' && !inches.length
    ? [...page.matchAll(type === 'bored' ? /(\d{3,4})\s*mm\s*(?:dia\w*|Ø)/gi : /(\d{3})\s*(?:mm)?\s*x\s*\d{3}\s*mm/gi)].map((m) => num(m[1]) / 1000)
    : [];
  const sizes = inches.length ? inches : mm;
  const force = profile.capacityUnit(page).unit;
  const g = grid(items, profile.decimals);
  if (!g || sizes.length < 1) return null;
  // ft and m, then five columns a size; other labs may have one depth column.
  const lead = g.columns === 2 + 5 * sizes.length ? 2 : profile.name === 'generic' && g.columns === 1 + 5 * sizes.length ? 1 : 0;
  if (!lead) return null;
  const both = lead === 2 && profile.name === 'generic' && feetAndMetres(g);
  const out: PileRow[] = [];
  for (const r of g.rows) {
    const ft = r.cells[0];
    if (ft === null) continue;
    const depth = profile.name === 'tables' ? feet(ft) : both && r.cells[1] !== null ? Math.round(r.cells[1] * 1000) / 1000 : toM(ft, unit);
    sizes.forEach((size, k) => {
      const [, cum, base, weight, value] = r.cells.slice(lead + 5 * k, lead + 5 + 5 * k);
      if (cum === null || base === null || value === null) return;
      out.push({
        pile_type: type, diameter_m: Math.round(size * 10000) / 10000, depth_m: depth,
        skin: cum, base, weight: weight ?? null, value, unit: force,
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

/** A depth with its unit as written ("20 m", "65 ft", "4'-6\""), in metres. */
function lengthOf(value: string, written: string | undefined, unit: DepthUnit): number | null {
  if (/'/.test(value)) return feetInches(value);
  const x = Number(value);
  if (!Number.isFinite(x)) return null;
  const u = written ? (/^f/i.test(written) ? 'ft' : 'm') : unit;
  return toM(x, u);
}

/** A boring log of another lab: the total depth and the water level, in the unit written or the page's. */
function genericLog(items: TextItem[], unit: DepthUnit) {
  const page = text(items);
  const total = /\b(?:total|boring|termination|final)\s*depth\s*[=:]\s*(\d+(?:\.\d+)?)\s*(m\b|ft\b|feet|metres?|meters?)?/i.exec(page);
  const dry = /\b(?:water|GWL|GWT)\b[^.]{0,40}\bnot\s*(?:encountered|found|met)\b/i.test(page);
  const gwl = /\b(?:GWL|GWT|W\.\s*T\.|water\s*table(?:\s*level)?|water\s*level|ground\s*water(?:\s*level)?)\s*(?:\(\s*-?\s*\))?\s*(?:at|below|depth)?\s*[=:]?\s*(\d+(?:\.\d+)?\s*'\s*-?\s*\d*\s*"?|\d+(?:\.\d+)?)\s*(m\b|ft\b|feet|metres?|meters?)?/i.exec(page);
  return {
    spt: [] as { depth_m: number; n_field: number }[],
    total: total ? lengthOf(total[1], total[2], unit) : null,
    water: !dry && gwl ? lengthOf(gwl[1].trim(), gwl[2], unit) : null,
    layers: [] as Layer[],
  };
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
  return { consultant, site: location.slice(0, 200), lab_status, untested_share: untestedShare(whole) };
}

/** The report's rule for piles without a load test (design round 4B): half, a third or a quarter of the capacity. */
export function untestedShare(whole: string): number | null {
  const m = /load\s*test\s*(?:is|are)\s*not\s*(?:performed|done|carried\s*out)[^.]{0,120}?\b(half|one[\s-]*third|one[\s-]*fourth|one[\s-]*quarter|50\s*%)/i.exec(whole);
  if (!m) return null;
  const w = m[1].toLowerCase().replace(/[\s-]+/g, ' ');
  return w === 'half' || w.startsWith('50') ? 0.5 : w === 'one third' ? 1 / 3 : 0.25;
}

/** What one profile read: the report, the pages it matched, and its own flags. */
function readWith(profile: ReadProfile, pages: PdfPages) {
  const holes = new Map<string, Borehole>();
  const hole = (code: string) => {
    if (!holes.has(code)) holes.set(code, { code, total_depth_m: 0, groundwater_m: null, layers: [], spt: [], labs: [], capacities: [] });
    return holes.get(code)!;
  };
  const skipped: [number, string][] = [];
  const extra: ReadFlag[] = [];
  const pageOf: Record<string, number> = {};
  const first = (key: string, n: number) => { pageOf[key] ??= n; };
  const logSpt = new Map<string, { depth_m: number; n_field: number }[]>();
  const all: string[] = [];
  let matched = 0;
  pages.forEach((items, index) => {
    const n = index + 1;
    const page = text(items);
    all.push(page);
    const code = profile.holeCode(page);
    const kind = code ? profile.kind(page) : null;
    if (!kind || !code) return;
    matched += 1;
    const depth = profile.depthUnit(page);
    if (!depth.stated && kind !== 'log') {
      extra.push({ key: `${kind === 'spt' ? 'spt' : 'piles'}:${code}`, page: n, status: 'flagged', text: [`${n} নম্বর পাতায় গভীরতার একক লেখা নেই, মিটার ধরা হয়েছে।`, `Page ${n} does not say the depth unit; metres are assumed.`] });
    }
    if (kind === 'spt') {
      const read = sptTable(items, profile, depth.unit);
      const good = (read?.rows ?? []).filter((r): r is SptRow => r !== null);
      // A few rows that cannot be read are left out and flagged; a table that mostly cannot be read is skipped.
      if (!read || good.length < Math.max(3, Math.ceil(read.rows.length / 2))) {
        skipped.push([n, `SPT ${code}`]);
        return;
      }
      read.rows.forEach((r, k) => {
        if (r) return;
        const d = read.depths[k];
        extra.push({ key: `spt:${code}`, page: n, status: 'flagged', text: d === null
          ? [`${n} নম্বর পাতায় ${code}-এর একটি সারি পড়া যায়নি, বাদ রাখা হয়েছে।`, `A row of ${code} on page ${n} could not be read and is left out.`]
          : [`${n} নম্বর পাতায় ${code}-এর ${Number(d.toFixed(2))} মিটারের সারি পড়া যায়নি, বাদ রাখা হয়েছে।`, `The row of ${code} at ${Number(d.toFixed(2))} m on page ${n} could not be read and is left out.`] });
      });
      const h = hole(code);
      // A table that goes on over the next page: the same borehole, the depths carry on.
      const deepest = h.spt.length ? Math.max(...h.spt.map((s) => s.depth_m)) : -Infinity;
      h.spt = h.spt.length && good[0].depth_m > deepest + 0.01 ? [...h.spt, ...good] : good;
      first(`spt:${code}`, n);
    } else if (kind === 'bored' || kind === 'precast') {
      const rows = pileTable(items, kind, profile, depth.unit);
      if (!rows) { skipped.push([n, `${kind} ${code}`]); return; }
      if (!profile.capacityUnit(page).stated) {
        extra.push({ key: `piles:${code}`, page: n, status: 'flagged', text: [`${n} নম্বর পাতায় পাইলের মানের একক লেখা নেই, শর্ট টন ধরা হয়েছে।`, `Page ${n} does not say the unit of the pile values; short tons are assumed.`] });
      }
      hole(code).capacities.push(...rows);
      first(`piles:${code}`, n);
    } else {
      const log = profile.name === 'tables' ? boringLog(items) : genericLog(items, depth.unit);
      const h = hole(code);
      if (log.total) h.total_depth_m = log.total;
      h.groundwater_m = log.water;
      h.layers = log.layers;
      logSpt.set(code, log.spt);
      first(`water:${code}`, n);
      first(`layers:${code}`, n);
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
  const conclusionIndex = all.findIndex((p) => /CONCLUSION/i.test(p) && /Ton\s*for\s*\d+\s*inch/i.test(p));
  const conclusionPage = all[conclusionIndex] ?? '';
  const embed = /embedment\s*length\s*up\s*to\s*(\d+(?:\.\d+)?)\s*ft/i.exec(conclusionPage);
  const conclusions: PileValue[] = embed
    ? [...conclusionPage.matchAll(/(\d+(?:\.\d+)?)\s*Ton\s*for\s*(\d+)\s*inch/gi)].map((m) => ({
      pile_type: 'bored', diameter_m: Math.round(num(m[2]) * INCH * 10000) / 10000, depth_m: feet(num(embed[1])), value: num(m[1]), unit: 'short_ton',
    }))
    : [];
  // Other labs: a precast conclusion too ("40 Ton for 12 inch x 12 inch precast pile").
  if (profile.name === 'generic' && embed) {
    for (const m of conclusionPage.matchAll(/(\d+(?:\.\d+)?)\s*Ton\s*for\s*(\d+)\s*(?:inch|")\s*x\s*\d+\s*(?:inch|")\s*(?:square\s*)?precast/gi)) {
      conclusions.push({ pile_type: 'precast', diameter_m: Math.round(num(m[2]) * INCH * 10000) / 10000, depth_m: feet(num(embed[1])), value: num(m[1]), unit: 'short_ton' });
    }
  }
  if (conclusionIndex >= 0) { pageOf.conclusion = conclusionIndex + 1; pageOf.fs = conclusionIndex + 1; }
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
  const { values, flags } = validateRead(file.report, pageOf, extra);
  return {
    matched,
    result: { file, pages: pages.length, textPages: pages.filter((p) => p.some((i) => i.s.trim())).length, skipped, facts, profile: profile.name, values, flags } as ReadResult,
  };
}

/**
 * Reads every page. `pages` holds each page's text items, with y counted up from the bottom of the page. The lab
 * profiles are tried in order (profiles.ts); the first that finds any of its pages is kept, so a report in the known
 * layout reads exactly as before [DECIDE: the first that finds pages, not the one that reads the most].
 */
export function readSoilPages(pages: PdfPages): ReadResult {
  for (const profile of PROFILES) {
    const read = readWith(profile, pages);
    if (read.matched > 0) return read.result;
  }
  return readWith(PROFILES[0], pages).result;
}
