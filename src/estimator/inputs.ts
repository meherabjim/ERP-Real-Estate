/** Reading and checking estimator inputs. The database repeats every check when saving. */
import { parseNumber } from '../lib/format';
import { CARPET_SHARE, roomFit, type Inputs } from './calc';
import { FIELDS, type InputField, type Source, type Text } from './fields';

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
    if (f.type === 'number') return [f.key, num(v)];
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
      const fit = roomFit(inputs);
      if (!fit.fits) {
        const carpet = Math.round(fit.carpetSqft);
        const assumed = fit.assumedCarpet ? { bn: ` (কার্পেট এরিয়া দেওয়া নেই, তাই আয়তনের ${CARPET_SHARE * 100}% ধরা হয়েছে)`, en: ` (the carpet area is not given, so ${CARPET_SHARE * 100}% of the unit area is used)` } : { bn: '', en: '' };
        errors.bedrooms = {
          bn: `এত ঘর এই ফ্ল্যাটে ধরবে না। ${carpet} বর্গফুট কার্পেট এরিয়ায়${assumed.bn} এই বাথরুম, রান্নাঘর ও বারান্দার সাথে সর্বোচ্চ ${fit.maxBedrooms}টি শোবার ঘর হয়। প্রতিটি শোবার ঘর অন্তত 9.5 বর্গমিটার (102 বর্গফুট, BNBC)। এই ঘরগুলোর জন্য অন্তত ${fit.neededCarpetSqft} বর্গফুট কার্পেট এরিয়া লাগবে।`,
          en: `These rooms do not fit in this flat. ${carpet} sq ft of carpet area${assumed.en} fits at most ${fit.maxBedrooms} bedroom${fit.maxBedrooms === 1 ? '' : 's'} with these washrooms, kitchens and balconies. Each bedroom needs at least 9.5 m² (102 sq ft, BNBC). These rooms need at least ${fit.neededCarpetSqft} sq ft of carpet area.`,
        };
        // The same problem also shows under the area just typed, so a smaller area is not silently ignored.
        const area = fit.assumedCarpet ? 'unitArea' : 'carpetArea';
        const need = fit.assumedCarpet ? Math.ceil(fit.neededCarpetSqft / CARPET_SHARE) : fit.neededCarpetSqft;
        errors[area] = {
          bn: `এই আয়তনে ${inputs.bedrooms}টি শোবার ঘর, ${inputs.washrooms}টি বাথরুম, ${inputs.kitchens}টি রান্নাঘর ও ${inputs.balconies}টি বারান্দা ধরবে না। কমপক্ষে ${need} বর্গফুট দিন, অথবা নিচে ঘরের সংখ্যা কমান।`,
          en: `${inputs.bedrooms} bedrooms, ${inputs.washrooms} washrooms, ${inputs.kitchens} kitchens and ${inputs.balconies} balconies do not fit in this area. Enter at least ${need} sq ft, or enter fewer rooms below.`,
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
