/** Reads soil data typed or pasted as simple lines. An error names the line that is wrong. */
import { BackendError } from '../backend/types';
import { parseNumber } from '../lib/format';
import { feet, INCH, type ForceUnit, type Layer, type PileRow, type SoilType, type Spt } from './model';

/** Metric: metres. Imperial: feet for depths and inches for pile diameters. */
export type LengthUnit = 'metric' | 'imperial';

const SOIL_WORDS: Record<string, SoilType> = {
  clay: 'clay', silt: 'silt', sand: 'sand', কাদা: 'clay', পলি: 'silt', বালি: 'sand',
};

export function toMetres(value: number, unit: LengthUnit) {
  return unit === 'imperial' ? feet(value) : value;
}

/** Splits text into lines and cells. Cells are separated by commas or tabs, so a spreadsheet can be pasted. */
function readLines<T>(text: string, read: (cells: string[]) => T | null): T[] {
  const out: T[] = [];
  text.split(/\r?\n/).forEach((line, n) => {
    if (!line.trim()) return;
    const row = read(line.split(/[,\t]/).map((c) => c.trim()));
    if (row === null) throw new BackendError('line_invalid', String(n + 1));
    out.push(row);
  });
  return out;
}

/** An empty cell is null. Text that is not a number makes the whole line invalid (NaN). */
const optional = (cell: string | undefined) => (cell ? parseNumber(cell) ?? NaN : null);
const bad = (...values: (number | null)[]) => values.some((v) => Number.isNaN(v));

/** depth, soil, field N, N60, corrected N. The last two can be left out. */
export function parseSpt(text: string, unit: LengthUnit): Spt[] {
  return readLines(text, (cells) => {
    const [depth, n] = [parseNumber(cells[0]), parseNumber(cells[2])];
    const soil = Object.hasOwn(SOIL_WORDS, (cells[1] ?? '').toLowerCase()) ? SOIL_WORDS[cells[1].toLowerCase()] : null;
    const [n60, corrected] = [optional(cells[3]), optional(cells[4])];
    if (depth === null || depth <= 0 || n === null || n < 0 || !soil || cells.length > 5 || bad(n60, corrected)) return null;
    return { depth_m: toMetres(depth, unit), soil, n_field: n, n60, n_corrected: corrected };
  });
}

/** thickness, description | English description. The English part can be left out, and both can contain commas. */
export function parseLayers(text: string, unit: LengthUnit): Layer[] {
  return readLines(text, ([first, ...rest]) => {
    const thickness = parseNumber(first);
    const [soil, english = ''] = rest.join(', ').split('|').map((x) => x.trim());
    return thickness === null || thickness <= 0 || !soil ? null
      : { soil, ...(english && { soil_en: english }), thickness_m: toMetres(thickness, unit) };
  });
}

/** diameter, depth, allowable capacity, skin, base, weight. The last three go together and can be left out. */
export function parsePiles(text: string, unit: LengthUnit, force: ForceUnit, pileType: PileRow['pile_type']): PileRow[] {
  return readLines(text, (cells) => {
    const [diameter, depth, value] = cells.slice(0, 3).map(parseNumber);
    const [skin, base, weight] = [optional(cells[3]), optional(cells[4]), optional(cells[5])];
    const parts = [skin, base, weight].filter((x) => x !== null).length;
    if (!diameter || diameter < 0 || !depth || depth < 0 || !value || value < 0) return null;
    if (cells.length > 6 || (parts !== 0 && parts !== 3) || bad(skin, base, weight)) return null;
    return {
      pile_type: pileType, diameter_m: unit === 'imperial' ? Math.round(diameter * INCH * 10000) / 10000 : diameter,
      depth_m: toMetres(depth, unit), value, unit: force, skin, base, weight,
    };
  });
}

/** Adds new pile rows. A new row replaces the old one for the same pile. */
export function mergePiles<T extends { pile_type: string; diameter_m: number; depth_m: number }>(old: T[], added: T[]): T[] {
  const key = (x: T) => `${x.pile_type}|${x.diameter_m}|${x.depth_m}`;
  const keys = new Set(added.map(key));
  return [...old.filter((x) => !keys.has(key(x))), ...added];
}

/** Saved rows as lines in metres, ready to edit. */
export const sptLines = (rows: Spt[], soilName: (s: SoilType) => string) =>
  rows.map((s) => [s.depth_m, soilName(s.soil), s.n_field, s.n60 ?? '', s.n_corrected ?? ''].join(', ')).join('\n');
export const layerLines = (rows: Layer[]) => rows.map((l) => `${l.thickness_m}, ${l.soil}${l.soil_en ? ` | ${l.soil_en}` : ''}`).join('\n');
