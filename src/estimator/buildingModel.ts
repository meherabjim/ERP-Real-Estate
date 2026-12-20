/**
 * One building model (full round, phase 3): what the building is, each value with where it came from, in the order
 * of trust: an architect's drawing (DXF), then the soil report (its location sketch, its bearing capacity), then what
 * the user entered, then the app's default. Where two sources give different values, the model keeps the trusted one
 * and lists the conflict, so the page can show it. Checked with zod, so a value of the wrong kind cannot slip in.
 *
 * The estimate's numbers do not come from here (they stay as they are); the model feeds the 2D drawing (phase 4) and
 * shows where each value came from. See docs/building-model-plan.md.
 */
import { z } from 'zod';
import { columnGrid } from './piling';
import { same } from './inputs';
import { landSqft } from './land';
import { hasLift, hasStair } from './works';
import type { Inputs, Result } from './calc';
import type { BearingSource } from '../lib/models';
import type { PlotReading } from '../soil/soilSketch';
import type { DrawingReading } from './dxf';

export const SOURCES = ['drawing', 'soilReport', 'user', 'default'] as const;
export type Source = (typeof SOURCES)[number];
const SourceSchema = z.enum(SOURCES);
/** The source names shown on the page. */
export const SOURCE_NAMES: Record<Source, { bn: string; en: string }> = {
  drawing: { bn: 'স্থপতির নকশা', en: 'Architect’s drawing' },
  soilReport: { bn: 'মাটির রিপোর্ট', en: 'Soil report' },
  user: { bn: 'আপনার দেওয়া', en: 'Entered' },
  default: { bn: 'অ্যাপের ধরে নেওয়া', en: 'Default' },
};

const sourced = <T extends z.ZodType>(value: T) => z.object({ value, source: SourceSchema });
const Num = sourced(z.number().finite().nonnegative());
const Conflict = z.object({
  field: z.string(),
  used: z.object({ value: z.union([z.number(), z.boolean()]), source: SourceSchema }),
  other: z.object({ value: z.union([z.number(), z.boolean()]), source: SourceSchema }),
});

export const BuildingModelSchema = z.object({
  plot: z.object({
    areaSqft: Num.nullable(),
    lengthFt: Num.nullable(),
    widthFt: Num.nullable(),
    /** given: both sides entered or read; assumedRectangle: only the area, so a 1.3 : 1 rectangle is assumed. */
    shape: z.enum(['given', 'assumedRectangle', 'unknown']),
    needsConfirmation: z.boolean(),
    /** The outline from the soil report's sketch, in feet, when it was read. */
    outline: z.array(z.object({ x: z.number(), y: z.number() })).nullable(),
    /** The sketch's boreholes and roads in the outline's feet (design round 4C), when it was read. */
    boreholes: z.array(z.object({ code: z.string(), x: z.number(), y: z.number() })).nullable(),
    roads: z.array(z.object({ x: z.number(), y: z.number(), widthFt: z.number().nullable() })).nullable(),
  }),
  floors: sourced(z.number().int().min(1)),
  flatsPerFloor: sourced(z.number().int().min(1)),
  flatAreaSqft: Num,
  floorAreaSqft: Num,
  wallLengthM: Num,
  columns: z.object({ x: z.number().int().min(2), y: z.number().int().min(2), count: z.number().int().min(4), spanM: z.number().positive(), lengthM: z.number().positive(), widthM: z.number().positive() }),
  stairs: sourced(z.number().int().min(0)),
  lift: sourced(z.boolean()),
  bearingKnM2: Num,
  rooms: z.array(z.object({ name: z.string(), areaM2: z.number().nonnegative() })).nullable(),
  conflicts: z.array(Conflict),
});
export type BuildingModel = z.infer<typeof BuildingModelSchema>;

/** The plot's aspect when only its area is known: the same as the building's (piling.ts GRID.aspect). */
export const PLOT_ASPECT = 1.3;
const M2_PER_SQFT = 0.09290304;

type Candidate<T> = { value: T; source: Source } | null | undefined;
/** The trusted value among the candidates, and the conflicts with the others (numbers apart by more than 3%). */
function pick<T extends number | boolean>(field: string, list: Candidate<T>[], conflicts: BuildingModel['conflicts']): { value: T; source: Source } | null {
  const have = list.filter((c): c is { value: T; source: Source } => c != null && (typeof c.value !== 'number' || Number.isFinite(c.value)));
  if (!have.length) return null;
  const order = (s: Source) => SOURCES.indexOf(s);
  have.sort((a, b) => order(a.source) - order(b.source));
  const [used, ...rest] = have;
  for (const o of rest) {
    const differ = typeof used.value === 'number' && typeof o.value === 'number'
      ? Math.abs(used.value - o.value) > 0.03 * Math.max(Math.abs(used.value), Math.abs(o.value), 1e-9)
      : used.value !== o.value;
    if (differ && o.source !== 'default') conflicts.push({ field, used, other: o });
  }
  return used;
}

export interface ModelSources {
  /** The values as entered (parsed), and the values a new estimate starts from. */
  entered: Inputs;
  start: Inputs;
  /** The inputs the result was worked out from, and the result. */
  inputs: Inputs;
  result: Result;
  bearingSource: BearingSource;
  plotSketch?: PlotReading | null;
  drawing?: DrawingReading | null;
}

export function buildingModel(s: ModelSources): BuildingModel {
  const conflicts: BuildingModel['conflicts'] = [];
  const own = (key: string): Source => (same(s.entered[key], s.start[key]) ? 'default' : 'user');
  const entered = <T extends number | boolean>(key: string, value: T): Candidate<T> => ({ value, source: own(key) });
  const i = s.inputs;
  const r = s.result;
  const floors = Math.max(1, Math.round(Number(i.floors) || 1));
  const sketch = s.plotSketch ?? null;
  const drawing = s.drawing && s.drawing.ok ? s.drawing : null;

  // The plot: the sketch's area and sides, then the user's.
  const land = landSqft(s.entered);
  const userLength = Number(s.entered.plotLength) > 0 ? Number(s.entered.plotLength) : null;
  const userWidth = Number(s.entered.plotWidth) > 0 ? Number(s.entered.plotWidth) : null;
  const sides = sketch && sketch.sides.length === 4 ? [(sketch.sides[0].feet + sketch.sides[2].feet) / 2, (sketch.sides[1].feet + sketch.sides[3].feet) / 2].sort((a, b) => b - a) : null;
  const area = pick('plot.areaSqft', [
    sketch ? { value: sketch.areaSqft, source: 'soilReport' } : null,
    land !== null ? { value: land, source: 'user' } : null,
    userLength && userWidth ? { value: userLength * userWidth, source: 'user' } : null,
  ], conflicts);
  let length = pick('plot.lengthFt', [sides ? { value: sides[0], source: 'soilReport' } : null, userLength ? { value: userLength, source: 'user' } : null], conflicts);
  let width = pick('plot.widthFt', [sides ? { value: sides[1], source: 'soilReport' } : null, userWidth ? { value: userWidth, source: 'user' } : null], conflicts);
  let shape: BuildingModel['plot']['shape'] = length && width ? 'given' : 'unknown';
  if (!(length && width) && area) {
    // Only the area: a rectangle of the usual aspect is assumed.
    const l = Math.sqrt(area.value * PLOT_ASPECT);
    length = { value: l, source: 'default' };
    width = { value: area.value / l, source: 'default' };
    shape = 'assumedRectangle';
  }

  // The floor: the drawing's outline, then the flats entered.
  const flatsPerFloor = pick('flatsPerFloor', [entered('units', Math.max(1, Math.round(Number(i.units) || 1)))], conflicts)!;
  const flatArea = pick('flatAreaSqft', [entered('unitArea', Number(i.unitArea) || 0)], conflicts)!;
  const floorArea = pick('floorAreaSqft', [
    drawing ? { value: drawing.floorAreaM2 / M2_PER_SQFT, source: 'drawing' } : null,
    { value: r.volumes.area.sqft / floors, source: own('unitArea') === 'user' || own('units') === 'user' ? 'user' : 'default' },
  ], conflicts)!;
  const wallLength = pick('wallLengthM', [
    drawing && drawing.wallLengthM > 0 ? { value: drawing.wallLengthM, source: 'drawing' } : null,
    { value: r.volumes.wallLength, source: own('wallLength') },
  ], conflicts)!;
  const grid = columnGrid(i);
  const stairCount = hasStair(i) ? Math.max(0, Math.round(Number(i.stairCount ?? 1) || 0)) : 0;
  const model: BuildingModel = {
    plot: { areaSqft: area, lengthFt: length, widthFt: width, shape, needsConfirmation: Boolean(sketch?.needsConfirmation), outline: sketch ? sketch.outline : null,
      boreholes: sketch?.boreholes ?? null, roads: sketch?.roads ?? null },
    floors: { value: floors, source: own('floors') },
    flatsPerFloor,
    flatAreaSqft: flatArea,
    floorAreaSqft: floorArea,
    wallLengthM: wallLength,
    columns: { x: grid.columnsX, y: grid.columnsY, count: grid.columns, spanM: Math.max(grid.lengthM / (grid.columnsX - 1), grid.widthM / (grid.columnsY - 1)), lengthM: grid.lengthM, widthM: grid.widthM },
    stairs: { value: stairCount, source: own('stairCount') },
    lift: { value: hasLift(i), source: own('withLift') },
    bearingKnM2: { value: Number(i.soilBearing) || 0, source: s.bearingSource === 'report' ? 'soilReport' : s.bearingSource },
    rooms: drawing ? drawing.rooms : null,
    conflicts,
  };
  return BuildingModelSchema.parse(model);
}

/** A conflict in words, for the page. */
export function conflictText(c: BuildingModel['conflicts'][number], lang: 'bn' | 'en'): string {
  const v = (x: number | boolean) => (typeof x === 'boolean' ? (x ? (lang === 'bn' ? 'হ্যাঁ' : 'yes') : (lang === 'bn' ? 'না' : 'no')) : String(Math.round(x * 100) / 100));
  const name = FIELD_NAMES[c.field] ?? { bn: 'মান', en: 'A value' };
  return lang === 'bn'
    ? `${name.bn}: ${SOURCE_NAMES[c.used.source].bn} অনুযায়ী ${v(c.used.value)} ধরা হয়েছে, কিন্তু ${SOURCE_NAMES[c.other.source].bn} অনুযায়ী ${v(c.other.value)}।`
    : `${name.en}: ${v(c.used.value)} from the ${SOURCE_NAMES[c.used.source].en.toLowerCase()} is used, but the ${SOURCE_NAMES[c.other.source].en.toLowerCase()} gives ${v(c.other.value)}.`;
}
export const FIELD_NAMES: Record<string, { bn: string; en: string }> = {
  'plot.areaSqft': { bn: 'জমির আয়তন (বর্গফুট)', en: 'Plot area (sq ft)' },
  'plot.lengthFt': { bn: 'জমির দৈর্ঘ্য (ফুট)', en: 'Plot length (ft)' },
  'plot.widthFt': { bn: 'জমির প্রস্থ (ফুট)', en: 'Plot width (ft)' },
  flatsPerFloor: { bn: 'প্রতি তলায় ফ্ল্যাট', en: 'Flats per floor' },
  flatAreaSqft: { bn: 'ফ্ল্যাটের আয়তন (বর্গফুট)', en: 'Flat area (sq ft)' },
  floorAreaSqft: { bn: 'তলার আয়তন (বর্গফুট)', en: 'Floor area (sq ft)' },
  wallLengthM: { bn: 'প্রতি তলায় দেয়াল (মিটার)', en: 'Walls on each floor (m)' },
};
