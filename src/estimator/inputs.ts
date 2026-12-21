/** Reading and checking estimator inputs. The database repeats every check when saving. */
import { parseNumber } from '../lib/format';
import { groundUse, isSimple, type Inputs } from './calc';
import { FIELDS, FLAT_ONLY, NOT_ROOM, NOT_SIMPLE, ROOM_ONLY, SHOP_ONLY, SIMPLE_ONLY, TIN_ONLY, type InputField, type Text } from './fields';
import { LAND_UNIT_SQFT, landSqft, SQFT_PER_KATHA } from './land';
import { fitRooms, notPossibleText } from './space';
import { jobSqft, roomCount, roomPlan } from './room';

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
  return roomOnly(Object.fromEntries(FIELDS.map((f) => {
    const v = raw[f.key];
    if (f.type === 'number') return [f.key, f.emptyIsZero ? num(v) ?? 0 : num(v)];
    if (f.type === 'depths') return [f.key, Array.isArray(v) ? v.map(num) : []];
    if (f.type === 'checkbox') return [f.key, f.byMode && (v === null || v === undefined || v === '') ? modeDefault(raw) : v === true];
    return [f.key, String(v ?? '').trim()];
  })));
}

/**
 * The starting value of a switch that follows the kind of building (fields.ts byMode, owner's rule of 2026-12-21): on
 * for a building of flats of 2 floors or more, off for one room or one floor.
 */
/** A switch that follows the kind of building and was left empty (shown ticked or not by modeDefault). */
export function byModeEmpty(f: { key: string; byMode?: boolean }, raw: Inputs): boolean {
  const v = raw[f.key];
  return f.byMode === true && (v === null || v === undefined || v === '');
}

export function modeDefault(raw: Inputs): boolean {
  return raw.buildingType !== 'room' && (parseNumber(raw.floors) ?? 1) >= 2;
}

/**
 * One room (a shop, store or guard room) is always one room on each floor: the flats per floor and the ground floor's
 * use do not apply (owner, 2026-12-21), whatever the form still holds. The page hides those fields (fields.ts FLAT_ONLY).
 */
export function roomOnly(i: Inputs): Inputs {
  return i.buildingType === 'room' ? { ...i, units: roomCount(i), groundUse: 'flats', groundUnits: null } : i;
}

/**
 * The smallest flat or house, sq ft. The field itself goes down to 25 sq ft (migration 005800) for one small room
 * such as a guard booth; a flat or a house still needs 100.
 */
export const FLAT_MIN_SQFT = 100;

function checkNumber(n: number | null, f: InputField, limits: Limits, atLeast = -Infinity): Text | null {
  if (n === null) return f.optional && !f.askedFirst ? null : empty;
  if (!Number.isFinite(n)) return bad;
  if (f.integer && !Number.isInteger(n)) return whole;
  const min = Math.max(atLeast, limits[f.key]?.min_value ?? f.min);
  const max = limits[f.key]?.max_value ?? f.max;
  if (n < min || n > max) return { bn: `${min} থেকে ${max}-এর মধ্যে দিন।`, en: `Must be between ${min} and ${max}.` };
  return null;
}

export function checkInputs(inputs: Inputs, limits: Limits): Record<string, Text> {
  const errors: Record<string, Text> = {};
  for (const f of FIELDS) {
    const v = inputs[f.key];
    let error: Text | null = null;
    if (f.type === 'number') error = checkNumber(v, f, limits, f.key === 'unitArea' && inputs.buildingType !== 'room' ? FLAT_MIN_SQFT : -Infinity);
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
      // Balconies and a separate living room may be left out (space.ts); a bedroom, washroom or kitchen that does not
      // fit makes the flat impossible, and the area says what fits and what the rooms need.
      const plan = fitRooms(inputs);
      if (!plan.possible) {
        const [bn, en] = notPossibleText(plan, inputs);
        errors[plan.assumedCarpet ? 'unitArea' : 'carpetArea'] = { bn, en };
      }
    }
  }
  // The land's range depends on its unit: 0.5 to 100 katha.
  if (!errors.plotKatha && typeof inputs.plotKatha === 'number') {
    const unit = LAND_UNIT_SQFT[inputs.landUnit] ? inputs.landUnit : 'katha';
    const [min, max] = LAND_RANGE[unit];
    if (inputs.plotKatha < min || inputs.plotKatha > max) errors.plotKatha = { bn: `${min} থেকে ${max}-এর মধ্যে দিন।`, en: `Must be between ${min} and ${max}.` };
  }
  // A building of one floor is never all parking (owner, 2026-12-21): its only floor has the flats or the house.
  if (!errors.floors && !errors.groundUse && inputs.floors === 1 && inputs.groundUse === 'parking' && inputs.buildingType !== 'room') {
    errors.groundUse = { bn: 'এক তলার ভবনের পুরোটা পার্কিং হতে পারে না: নিচতলায় ফ্ল্যাট বা নিজের বাড়ি বেছে নিন।', en: 'A 1-floor building cannot be all parking: choose flats or a house for the ground floor.' };
  }
  if (!errors.units && !errors.unitArea && !errors.plotKatha) {
    const misfit = plotMisfitText(inputs);
    // In room mode the number of flats is not shown: the land is what is too small (combined round, 2026-12-21).
    if (misfit) errors[roomPlan(inputs) ? 'plotKatha' : 'units'] = { bn: misfit[0], en: misfit[1] };
  }
  // Fewer flats on the ground floor are larger; more are smaller, and their rooms must fit too.
  if (rooms.every((k) => !errors[k]) && !errors.groundUnits && !errors.units && !errors.floors) {
    const ground = groundFlat(inputs);
    if (ground) {
      const plan = fitRooms(ground);
      if (!plan.possible) {
        const [bn, en] = notPossibleText(plan, ground);
        errors.groundUnits = { bn: `নিচতলার প্রতিটি ফ্ল্যাট হবে প্রায় ${Math.round(ground.unitArea)} বর্গফুট। ${bn}`, en: `Each ground-floor flat is about ${Math.round(ground.unitArea)} sq ft. ${en}` };
      }
    }
  }
  return errors;
}

/** The land area allowed for each unit: 0.5 to 100 katha, the same in sq ft and decimal. */
const LAND_RANGE: Record<string, [number, number]> = { katha: [0.5, 100], sqft: [360, 72000], decimal: [1, 165] };

/**
 * A ground-floor flat when the ground floor has another number of flats than the floors above: the whole floor is
 * shared between them. Null when its flats are like the ones above. With one floor it is that floor's own number
 * (since 2026-12-17).
 */
export function groundFlat(i: Inputs): Inputs | null {
  if (groundUse(i) !== 'flats' || !(i.floors >= 1) || i.groundUnits === null || i.groundUnits === undefined || i.groundUnits === i.units) return null;
  const share = i.units / i.groundUnits;
  return { ...i, unitArea: i.unitArea * share, carpetArea: i.carpetArea === null || i.carpetArea === undefined ? null : i.carpetArea * share };
}

/** The land in words: its value and unit, and in sq ft, such as "5 katha (3,600 sq ft)". */
export function landText(i: Inputs): [string, string] | null {
  const sqft = landSqft(i);
  if (sqft === null) return null;
  const unit = LAND_UNIT_SQFT[i.landUnit] ? i.landUnit : 'katha';
  const v = +Number(i.plotKatha).toFixed(3);
  const n = (x: number) => Math.round(x).toLocaleString('en-IN');
  const name: Record<string, [string, string]> = { katha: ['কাঠা', 'katha'], sqft: ['বর্গফুট', 'sq ft'], decimal: ['শতাংশ', 'decimal'] };
  if (unit === 'sqft') return [`${n(sqft)} বর্গফুট (${+(sqft / SQFT_PER_KATHA).toFixed(2)} কাঠা)`, `${n(sqft)} sq ft (${+(sqft / SQFT_PER_KATHA).toFixed(2)} katha)`];
  return [`${v} ${name[unit][0]} (${n(sqft)} বর্গফুট)`, `${v} ${name[unit][1]} (${n(sqft)} sq ft)`];
}

/**
 * Why one floor cannot stand on the land: its flats together are larger than the whole land. Null when the land area is
 * not given or the floor fits. The land is only the outer limit: RAJUK's ground coverage and setbacks allow less.
 */
export function plotMisfitText(i: Inputs): [string, string] | null {
  const plot = landSqft(i);
  // Rooms and shops (combined round, 2026-12-21): their own size, from the width and length when typed, never the
  // stored flat size; the built area with the walls is what must fit.
  const room = roomPlan(i);
  if (room) {
    if (plot === null || room.builtSqft <= plot + 1e-9) return null;
    const land = landText(i)!;
    const built = Math.round(room.builtSqft).toLocaleString('en-IN');
    const need = Math.ceil((room.builtSqft / SQFT_PER_KATHA) * 10 - 1e-9) / 10;
    return [
      `এই জমিতে এটি সম্ভব নয়: দেয়ালসহ ${built} বর্গফুট, কিন্তু পুরো জমিই ${land[0]}। কমপক্ষে ${need} কাঠা জমি লাগবে।`,
      `This is not possible on this land: ${built} sq ft with the walls, but the whole land is ${land[1]}. It needs at least ${need} katha of land.`,
    ];
  }
  if (plot === null || !(i.unitArea > 0) || !(i.units > 0)) return null;
  const floor = i.units * i.unitArea;
  if (floor <= plot + 1e-9) return null;
  const r = (n: number) => Math.round(n);
  const most = Math.floor(plot / i.unitArea + 1e-9);
  const largest = r(plot / i.units);
  const need = Math.ceil((floor / SQFT_PER_KATHA) * 10 - 1e-9) / 10;
  const land = landText(i)!;
  const flats = (n: number) => `${n} ${n === 1 ? 'flat' : 'flats'}`;
  return [
    `এই জমিতে এটি সম্ভব নয়। এক তলায় ${i.units}টি ফ্ল্যাট × ${r(i.unitArea)} বর্গফুট = ${r(floor)} বর্গফুট, কিন্তু পুরো জমিই ${land[0]}। ${most > 0 ? `এই জমিতে ${r(i.unitArea)} বর্গফুটের সর্বোচ্চ ${most}টি ফ্ল্যাট ধরে` : `এই জমিতে ${r(i.unitArea)} বর্গফুটের একটি ফ্ল্যাটও ধরে না`}, অথবা ${i.units}টি ফ্ল্যাট হলে প্রতিটি সর্বোচ্চ ${largest} বর্গফুট। এই ভবনের জন্য কমপক্ষে ${need} কাঠা জমি লাগবে, আর রাজউকের নিয়মে চারপাশে জায়গা ছাড়তে হয় বলে আসলে আরও বেশি।`,
    `This is not possible on this land. One floor is ${flats(i.units)} × ${r(i.unitArea)} sq ft = ${r(floor)} sq ft, but the whole land is ${land[1]}. ${most > 0 ? `At most ${flats(most)} of ${r(i.unitArea)} sq ft fit on this land` : `Not even one flat of ${r(i.unitArea)} sq ft fits on this land`}, or with ${flats(i.units)}, each can be at most ${largest} sq ft. This building needs at least ${need} katha of land, and in fact more, as RAJUK rules leave open space round the building.`,
  ];
}

/**
 * The share of the land one floor covers, and a warning above a usual RAJUK limit. 62.5% is the limit given for a 4 to
 * 5 katha plot on a 6 m road (Dhaka Imarat Nirman Bidhimala 2008, Table 3, from a secondary source) [VERIFY with the
 * architect: the limit depends on the plot size, the road and the area plan].
 */
export const USUAL_COVERAGE = 62.5;

/**
 * The floor area ratio (FAR): all floors together over the land. 3.5 is the value given for a 4 to 5 katha plot on a
 * 6 m road (Dhaka Imarat Nirman Bidhimala 2008, from secondary sources) [VERIFY with the architect: it depends on the
 * plot size, the road and the area plan]. A parking ground floor is not counted.
 */
export const USUAL_FAR = 3.5;
/**
 * The limits in use (combined round, 2026-12-21: editable on the form and as the admin's defaults, farLimit and
 * coverageLimit), or the usual values above for an estimate saved without them.
 */
export const farLimit = (i: Inputs): number => (Number(i.farLimit) > 0 ? Number(i.farLimit) : USUAL_FAR);
export const coverageLimit = (i: Inputs): number => (Number(i.coverageLimit) > 0 ? Number(i.coverageLimit) : USUAL_COVERAGE);
/** The warning shown next to the total when the floors go past the usual FAR (2026-12-21), or null. */
export function farTotalText(i: Inputs): [string, string] | null {
  const f = farText(i);
  if (!f?.high) return null;
  return [`সতর্কতা: রাজউকের সীমার চেয়ে বেশি মেঝে। ${f.text[0]}`, `Warning: more floor area than RAJUK usually allows. ${f.text[1]}`];
}

export function farText(i: Inputs): { far: number; high: boolean; floors: number; text: [string, string] } | null {
  const plot = landSqft(i);
  const limit = farLimit(i);
  // Rooms and shops count their own inside area, never the stored flat size (combined round, 2026-12-21).
  const floorArea = jobSqft(i);
  if (plot === null || !(floorArea > 0) || !(i.floors > 0)) return null;
  const counted = i.floors - (groundUse(i) === 'parking' ? 1 : 0);
  const far = Math.round(((counted * floorArea) / plot) * 100) / 100;
  if (far <= limit + 1e-9) return { far, high: false, floors: counted, text: ['', ''] };
  const most = Math.max(1, Math.floor((limit * plot) / floorArea + 1e-9));
  const parking = groundUse(i) === 'parking';
  return {
    far, high: true, floors: counted,
    text: [
      `সব তলা মিলে মেঝে জমির ${far} গুণ${parking ? ' (নিচের পার্কিং বাদে)' : ''}। রাজউক সাধারণত প্রায় ${limit} গুণ পর্যন্ত দেয় (জমির মাপ ও রাস্তা অনুযায়ী বদলায়), তাতে এই মাপের তলা প্রায় ${most}টি${parking ? ', নিচের পার্কিং ছাড়া' : ''}। স্থপতির সাথে যাচাই করুন।`,
      `All the floors together are ${far} times the land${parking ? ' (not counting the parking below)' : ''}. RAJUK usually allows about ${limit} times (it depends on the plot size and the road), which is about ${most} ${most === 1 ? 'floor' : 'floors'} of this size${parking ? ', besides the parking' : ''}. Check with the architect.`,
    ],
  };
}
export function coverageText(i: Inputs): { pct: number; text: [string, string]; high: boolean } | null {
  const plot = landSqft(i);
  if (plot === null || !(i.unitArea > 0) || !(i.units > 0)) return null;
  // Rooms: the built area, walls included (room.ts), not the inside area.
  const room = roomPlan(i);
  const floor = room ? room.builtSqft : i.units * i.unitArea;
  const limit = coverageLimit(i);
  const pct = Math.round((floor / plot) * 1000) / 10;
  const land = landText(i)!;
  const high = pct > limit;
  return {
    pct, high,
    text: [
      `${land[0]} জমিতে প্রতি তলায় ${Math.round(floor).toLocaleString('en-IN')} বর্গফুটের ভবন, জমির ${pct}%।${high ? ` রাজউক সাধারণত জমির প্রায় ${limit}% পর্যন্ত ঢাকতে দেয় (জমির মাপ ও রাস্তা অনুযায়ী বদলায়), তাই স্থপতির সাথে যাচাই করুন।` : ''}`,
      `On ${land[1]} of land, a building of ${Math.round(floor).toLocaleString('en-IN')} sq ft a floor, ${pct}% of the land.${high ? ` RAJUK usually allows about ${limit}% to be covered (it depends on the plot size and the road), so check with the architect.` : ''}`,
    ],
  };
}

/**
 * Whether a field applies to these inputs (combined round, phase 4): the flat fields only for flats, a room's own
 * fields only for rooms (a shop's for a shop), the roof choice only in the simple mode, and none of the big-building
 * fields (piles, frame sizes, lift and services) in the simple mode. The stairs between floors show in the simple mode
 * only when the foundation is for more floors than are built now. The page and the report show only these.
 */
export function fieldApplies(key: string, i: Inputs): boolean {
  const room = i.buildingType === 'room';
  const simple = isSimple(i);
  const tin = simple && i.roofType === 'tin';
  if (room && (FLAT_ONLY.includes(key) || NOT_ROOM.includes(key))) return false;
  if (!room && ROOM_ONLY.includes(key)) return false;
  if (SHOP_ONLY.includes(key)) return room && i.roomUse === 'shop';
  if (SIMPLE_ONLY.includes(key)) return simple;
  if (TIN_ONLY.includes(key)) return tin;
  if (simple && NOT_SIMPLE.includes(key)) return false;
  if (simple && (key === 'withStair')) return (Number(i.foundationFloors) || 0) > (Number(i.floors) || 0);
  if (tin && (key === 'withRoof' || key === 'withRoofStair' || key === 'rateRoof' || key === 'slabThickness' || key === 'slabBarMm' || key === 'slabBarAt')) return false;
  return true;
}
