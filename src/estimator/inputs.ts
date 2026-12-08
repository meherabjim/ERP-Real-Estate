/** Reading and checking estimator inputs. The database repeats every check when saving. */
import { parseNumber } from '../lib/format';
import { type Inputs } from './calc';
import { FIELDS, type InputField, type Source, type Text } from './fields';
import { fitRooms, neededArea } from './space';

export interface DefaultRow {
  key: string;
  min_value: number | null;
  max_value: number | null;
  value: Inputs[string];
  /** FALSE when the value comes from the rates or crews. */
  editable: boolean;
  status: 'default' | 'example' | 'assumed' | 'confirmed';
  source_bn: string;
  source_en: string;
  /** The date of a material price, if it is known. */
  price_date: string | null;
  updated_at: string;
}
export type Limits = Record<string, Pick<DefaultRow, 'min_value' | 'max_value'>>;

const bad = { bn: 'সঠিক মান দিন।', en: 'Enter a valid value.' };
const empty = { bn: 'এই মানটি দিন।', en: 'This value is needed.' };
const whole = { bn: 'পূর্ণ সংখ্যা দিন।', en: 'Enter a whole number.' };
const isEmpty = (v: unknown) => v === null || v === undefined || v === '';
export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Turns form text into values. Text that is not a number becomes NaN, so the check reports it. */
export function parseInputs(raw: Inputs): Inputs {
  const num = (v: unknown) => (isEmpty(v) || String(v).trim() === '' ? null : parseNumber(v) ?? NaN);
  return Object.fromEntries(FIELDS.map((f) => {
    const v = raw[f.key];
    if (f.type === 'number') return [f.key, f.emptyIsZero ? num(v) ?? 0 : num(v)];
    if (f.type === 'depths') return [f.key, Array.isArray(v) ? v.map(num) : []];
    if (f.type === 'checkbox') return [f.key, v === true];
    return [f.key, String(v ?? '').trim()];
  }));
}

function checkNumber(n: number | null, f: InputField, limits: Limits): Text | null {
  if (n === null) return f.optional ? null : empty;
  if (!Number.isFinite(n)) return bad;
  if (f.integer && !Number.isInteger(n)) return whole;
  const min = limits[f.key]?.min_value ?? f.min;
  const max = limits[f.key]?.max_value ?? f.max;
  if (n < min || n > max) return { bn: `${min} থেকে ${max}-এর মধ্যে দিন।`, en: `Must be between ${min} and ${max}.` };
  return null;
}

export function checkInputs(inputs: Inputs, limits: Limits): Record<string, Text> {
  const errors: Record<string, Text> = {};
  for (const f of FIELDS) {
    const v = inputs[f.key];
    let error: Text | null = null;
    if (f.type === 'number') error = checkNumber(v, f, limits);
    else if (f.type === 'select') error = isEmpty(v) ? (f.optional ? null : empty) : Object.hasOwn(f.options!, v) ? null : bad;
    else if (f.type === 'text') error = v.length > f.max ? bad : null;
    else if (f.type === 'depths') {
      error = v.length !== inputs.boreholes ? { bn: 'প্রতিটি বোরহোলের গভীরতা দিন।', en: 'Enter a depth for each borehole.' }
        : v.map((d: number | null) => checkNumber(d, f, limits)).find(Boolean) ?? null;
    }
    if (error) errors[f.key] = error;
  }
  const rooms = ['unitArea', 'carpetArea', 'bedrooms', 'washrooms', 'kitchens', 'balconies'];
  if (rooms.every((k) => !errors[k])) {
    if (inputs.carpetArea !== null && inputs.carpetArea > inputs.unitArea) {
      errors.carpetArea = { bn: 'কার্পেট এরিয়া ইউনিটের আয়তনের চেয়ে বেশি হতে পারে না।', en: 'The carpet area cannot be more than the area of the unit.' };
    } else {
      // Rooms that do not fit are left out by themselves (space.ts). Only an area too small for even one room is refused.
      const plan = fitRooms(inputs);
      if (!plan.fits) {
        const need = neededArea(plan);
        errors[plan.assumedCarpet ? 'unitArea' : 'carpetArea'] = {
          bn: `এত ছোট জায়গায় একটি ঘরও ধরে না। কমপক্ষে ${need} বর্গফুট দিন।`,
          en: `Not even one room fits in this area. Enter at least ${need} sq ft.`,
        };
      }
    }
  }
  return errors;
}

export interface InfoItem { field: InputField & { section: string }; state: 'missing' | 'default'; source: Source }

/** Values still missing, or still on a default that nobody has confirmed. */
export function requiredInfo(inputs: Inputs, confirmed: Inputs, defaults: Record<string, DefaultRow>): InfoItem[] {
  return FIELDS.flatMap((field): InfoItem[] => {
    const { key, source } = field;
    const value = inputs[key];
    // A choice does not need confirming, and neither does the rate for the pile type not used.
    if (field.noConfirm || field.hidden) return [];
    if (!inputs.autoWall && /^wallPer/.test(key)) return []; // not used
    if (inputs.autoWall && key === 'wallLength') return [];
    if (key === (inputs.pileType === 'precast' ? 'rateBoredPile' : 'ratePrecastPile')) return [];
    if (isEmpty(value)) return [{ field, state: 'missing', source }];
    if (Object.hasOwn(confirmed, key) && same(confirmed[key], value)) return [];
    const base = defaults[key];
    if (!base || base.status === 'confirmed' || !same(base.value, value)) return [];
    return [{ field, state: 'default', source }];
  });
}
