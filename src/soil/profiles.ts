/**
 * Lab profiles for the soil report reader (section 15.6 of the estimate plan): how a lab names its pages, its
 * boreholes and its units. The reader (readPdf.ts) tries the profiles in order and keeps the first that finds any
 * table, so a report in the known layout reads exactly as before.
 *
 * - `tables`: the layout of both reports we have ("TABLE – 2.x" SPT, "TABLE – 3.x … Bored Pile", "TABLE – 4.x …
 *   Precast Pile", "Total Depth =", "Bore Hole No. N"), depths in whole feet, the soil as the word clay, silt or sand,
 *   pile values in short tons.
 * - `generic`: other labs, by alias words (SPT / N-value / blows, GWT / W.T. / water table, pile capacity / safe load,
 *   BH / borehole / boring), depths in metres or feet with decimals, soil as a word, a description or a USCS code,
 *   and the pile unit from the page (kN, tonne or ton).
 */
import type { ForceUnit, SoilType } from './model';

export type PageKind = 'spt' | 'bored' | 'precast' | 'log';
export interface RowWord { s: string; x: number; dy: number }
export type DepthUnit = 'ft' | 'm';

export interface ReadProfile {
  name: 'tables' | 'generic';
  /** What a page is, from its text. Null when it is none of the pages read. */
  kind(page: string): PageKind | null;
  /** The borehole a page is for, as "BH-n". */
  holeCode(page: string): string | null;
  /** The depth column may hold decimals (not only whole feet). */
  decimals: boolean;
  /** The depth unit of a page, and whether the page says so. */
  depthUnit(page: string): { unit: DepthUnit; stated: boolean };
  /** The soil of one table row, from the words near it: `dy` is the height from the row's line. */
  soil(row: RowWord[]): SoilType | null;
  /** The unit of the pile values on a page, and whether the page says so. */
  capacityUnit(page: string): { unit: ForceUnit; stated: boolean };
}

const TABLES: ReadProfile = {
  name: 'tables',
  kind(page) {
    if (/TABLE\s*[-–]\s*2\.\d/i.test(page)) return 'spt';
    if (/TABLE\s*[-–]\s*3\.\d/i.test(page) && /Bored Pile/i.test(page)) return 'bored';
    if (/TABLE\s*[-–]\s*4\.\d/i.test(page) && /Precast Pile/i.test(page)) return 'precast';
    if (/Total\s*Depth\s*=/i.test(page)) return 'log';
    return null;
  },
  holeCode(page) {
    const m = /Bore\s*Hole\s*(?:No\.?)?\s*-?\s*0*(\d+)/i.exec(page);
    return m ? `BH-${Number(m[1])}` : null;
  },
  decimals: false,
  depthUnit: () => ({ unit: 'ft', stated: true }),
  // One item that is the word itself, as the known layout prints it; the nearest to the row's line.
  soil(row) {
    const word = row.filter((w) => /^(clay|silt|sand)$/i.test(w.s)).sort((p, q) => Math.abs(p.dy) - Math.abs(q.dy))[0];
    return word ? (word.s.toLowerCase() as SoilType) : null;
  },
  capacityUnit: () => ({ unit: 'short_ton', stated: true }),
};

/** USCS group symbols: CL, CH, OL, OH are clays; ML, MH silts; S and G groups sands (gravel is counted as sand). */
const USCS: [RegExp, SoilType][] = [[/^(CL|CH|OL|OH|CL-ML)$/, 'clay'], [/^(ML|MH)$/, 'silt'], [/^(S[MPWC]|S[PW]-S[MC]|G[MPWC]|G[PW]-G[MC])$/, 'sand']];

/**
 * The soil of a row: a USCS code, or the main word of a description, which is its last soil noun ("silty sand" is
 * sand, "clayey silt" is silt, "sandy clay" is clay). Words such as "silty" and "clayey" describe, they do not name.
 */
export function soilOf(words: string[]): SoilType | null {
  for (const w of words) {
    const code = w.trim().toUpperCase();
    const hit = USCS.find(([rx]) => rx.test(code));
    if (hit) return hit[1];
  }
  const nouns = [...words.join(' ').toLowerCase().matchAll(/\b(clay|silt|sand|gravel)\b(?![a-z])/g)].map((m) => m[1]);
  const last = nouns[nouns.length - 1];
  return last === 'gravel' ? 'sand' : (last as SoilType | undefined) ?? null;
}

const GENERIC: ReadProfile = {
  name: 'generic',
  kind(page) {
    if (/\b(bore\s*log|boring\s*log|borehole\s*log|log\s*of\s*bor\w*)\b/i.test(page) || /\b(total|boring|termination|final)\s*depth\s*[=:]/i.test(page)) return 'log';
    if (/\bpiles?\b/i.test(page) && /\b(capacity|capacities|safe\s*load|allowable\s*load)\b/i.test(page)) {
      if (/\b(precast|pre-cast|driven)\b/i.test(page)) return 'precast';
      if (/\b(bored|cast[-\s]*in[-\s]*situ|cast[-\s]*in[-\s]*place)\b/i.test(page)) return 'bored';
      return null;
    }
    if (/\b(S\.?\s*P\.?\s*T\.?|N[-\s]?values?|blow\s*counts?|blows|standard\s*penetration)\b/i.test(page)) return 'spt';
    return null;
  },
  holeCode(page) {
    const m = /\b(?:Bore\s*Hole|Borehole|Boring|B\.?\s*H\.?)\s*(?:No\.?)?\s*[-:#]?\s*0*(\d+)/i.exec(page);
    return m ? `BH-${Number(m[1])}` : null;
  },
  decimals: true,
  depthUnit(page) {
    const m = /\bdepth\s*\(\s*m\s*\)|\(\s*m\s*\)|\bmetres?\b|\bmeters?\b/i.test(page);
    const f = /\bdepth\s*\(\s*ft\s*\)|\(\s*ft\s*\)|\bfeet\b/i.test(page);
    if (m && !f) return { unit: 'm', stated: true };
    if (f && !m) return { unit: 'ft', stated: true };
    // Both or neither: metres, and the reader flags it.
    return { unit: 'm', stated: false };
  },
  // The words on the row's own line, left to right.
  soil: (row) => soilOf(row.filter((w) => Math.abs(w.dy) <= 3).sort((p, q) => p.x - q.x).map((w) => w.s)),
  capacityUnit(page) {
    if (/\bkN\b/.test(page)) return { unit: 'kN', stated: true };
    if (/\b(tonnes?|metric\s*tons?|MT)\b/i.test(page)) return { unit: 'metric_tonne', stated: true };
    if (/\btons?\b/i.test(page)) return { unit: 'short_ton', stated: true };
    return { unit: 'short_ton', stated: false };
  },
};

/** The profiles in the order they are tried. The known layout first. */
export const PROFILES: ReadProfile[] = [TABLES, GENERIC];
