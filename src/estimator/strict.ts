/**
 * Strict checks on an estimate. They can show that an estimate is unsafe or incomplete, but
 * never that a design is safe. Only a licensed structural engineer can decide that.
 */
import type { Backend } from '../backend/types';
import { daysBetween } from '../lib/format';
import { bricksPerM3, calculateEstimate, DRY_MORTAR, openingsFromRooms, type Inputs, type Result } from './calc';
import type { Text } from './fields';
import { same, type DefaultRow, type InfoItem } from './inputs';

/** What the database function pile_capacity() returns. Forces are in kN. */
export interface Capacity {
  /** True when at least one borehole's value was worked out from its SPT readings. */
  from_spt?: boolean;
  complete: boolean;
  boreholes: number;
  missing: string[];
  lowest_borehole?: string;
  design_kn?: number;
  conclusion_kn?: number | null;
  conclusion_above?: boolean;
  fs_used?: number;
  fs_stated?: number;
  fs_adjusted_kn?: number;
  load_tested?: boolean;
  allowable_kn?: number;
  strict_kn?: number;
  signed?: boolean;
  storeys?: number | null;
}

/** Asks the database for the capacity of one pile in this estimate. */
export const loadCapacity = (b: Backend, report: string, i: Inputs) => b.rpc<Capacity>('pile_capacity', {
  p_report: report, p_pile_type: i.pileType, p_diameter: i.pileDia, p_length: i.pileLength,
});

/** Unit weights in kN/m3, used only for a lower limit on the building's own weight. Assumed values. */
const CONCRETE = 24;
const BRICKWORK = 18;
export const OLD_PRICE_DAYS = 30; // assumed
/** Sand prices the owner found, in taka per m3: from the cheapest local sand to the dearest Sylhet sand [VERIFY]. */
export const SAND_RANGE = { local: [600, 950], sylhet: [1300, 1840] } as const;

/**
 * Weight of only the concrete and brickwork in this estimate, without piles. The real load is
 * higher, because people, furniture, finishes, water and wind or earthquake forces are not included.
 */
export const ownWeight = (r: Result) =>
  (r.volumes.concreteTotal - r.volumes.concrete.pile) * CONCRETE + r.volumes.wall * BRICKWORK;

/**
 * Assumed load from people, furniture and finishes, on every floor. The real load is still higher,
 * because water tanks, stairs, lifts, wind and earthquakes are not included.
 */
export const floorLoad = (i: Inputs, r: Result) => ((i.liveLoad ?? 0) + (i.finishLoad ?? 0)) * r.volumes.area.m2;

/**
 * Bricks and mortar in 1 m3 of wall cannot fill more than 1 m3. The mortar ratio is for dry mortar,
 * which shrinks when wet: the gaps around 241 x 114 x 70 mm bricks with 10 mm joints need 0.228 m3
 * of wet mortar, or 0.30 m3 dry.
 */
export function brickCheck(i: Inputs) {
  const brick = (i.brickLength * i.brickWidth * i.brickHeight) / 1e9;
  const count = bricksPerM3(i);
  const bricks = count * brick;
  const mortar = i.mortarRatio / DRY_MORTAR;
  return { count, bricks, mortar, filled: bricks + mortar, possible: bricks + mortar <= 1 + 1e-9 };
}

export function pileCheck(i: Inputs, r: Result, capacity: Capacity | null) {
  const own = ownWeight(r);
  const assumed = own + floorLoad(i, r);
  const load = Math.max(assumed, i.buildingLoad ?? 0);
  const perPile = capacity?.complete ? capacity.strict_kn ?? null : null;
  return {
    own,
    assumed,
    load,
    loadTooLow: i.buildingLoad !== null && i.buildingLoad < own,
    total: perPile === null ? null : perPile * i.pileCount,
    tooFew: perPile !== null && perPile * i.pileCount < load,
    /** Lowest count that could carry this load evenly. The real design normally needs more. */
    atLeast: perPile ? Math.ceil(load / perPile) : null,
  };
}

/**
 * stop: the estimate must not be used until it is solved. fix: something in the estimate to check or correct.
 * note: a value only the engineer can give. The estimate already uses the safe side until then (its own load, half the
 * pile capacity without a load test, the stricter safety factor, doors and windows from the rooms, beam and slab steel
 * by the average), so it is listed for the engineer and not counted as a problem.
 */
export interface Issue { id: string; level: 'stop' | 'fix' | 'note'; text: Text }

/** Everything that stops this estimate from being relied on, most serious first. */
export function strictIssues({ inputs: i, result, capacity, hasReport, info, defaults, today, confirmed = {} }: {
  inputs: Inputs; result: Result; capacity: Capacity | null; hasReport: boolean;
  info: InfoItem[]; defaults: Record<string, DefaultRow>; today: string;
  /** The values that someone has confirmed in this estimate. */
  confirmed?: Inputs;
}): Issue[] {
  const out: Issue[] = [];
  const add = (id: string, level: Issue['level'], bn: string, en: string) => out.push({ id, level, text: { bn, en } });
  const n = (x: number) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(x);

  if (i.pileCount > 0) {
    const piles = pileCheck(i, result, capacity);
    if (i.pileType === 'bored' && i.pileShape === 'square') {
      add('pile-shape', 'stop', 'বোরড পাইল গোল হয়, কিন্তু এখানে চারকোনা দেওয়া আছে।', 'Bored piles are round, but the shape is set to square.');
    } else if (i.pileType === 'precast' && i.pileShape !== 'square') {
      add('pile-shape', 'stop',
        'প্রিকাস্ট পাইল গোল ধরা হয়েছে। রিপোর্টে বা নকশায় চারকোনা হলে আকৃতি বদলান, নইলে কংক্রিট প্রায় 21% কম আসবে।',
        'The precast piles are set to round. If the report or design shows square piles, change the shape, or about 21% of the concrete is left out.');
    }
    if (piles.tooFew && capacity) {
      add('too-few-piles', 'stop',
        `${i.pileCount}টি পাইল যথেষ্ট নয়: যাচাইয়ের জন্য ধরা লোড ${n(piles.load)} কিলোনিউটন, কিন্তু কড়া হিসাবে পাইলগুলোর মোট ক্ষমতা ${n(piles.total!)} কিলোনিউটন। শুধু ভাগ করলেই কমপক্ষে ${piles.atLeast}টি লাগে; নকশায় আরও বেশি লাগতে পারে। এই সংখ্যায় পাইলিং করবেন না।`,
        `${i.pileCount} piles are not enough: the load used for this check is ${n(piles.load)} kN, but the strict total capacity is ${n(piles.total!)} kN. Simple division gives at least ${piles.atLeast}, and the design may need more. Do not start piling with this number.`);
    }
    if (i.buildingLoad === null) {
      // Until the engineer gives the load, the app uses its own: concrete, walls, people, furniture and finishes.
      add('no-load', 'note',
        `প্রকৌশলীর দেওয়া ভবনের মোট লোড নেই। আপাতত অ্যাপের হিসাব করা লোড ${n(piles.assumed)} কিলোনিউটন ধরা হয়েছে।`,
        `The engineer's building load is not entered yet. The app's own estimate of ${n(piles.assumed)} kN is used until then.`);
    }
    if (piles.loadTooLow) {
      add('load-too-low', 'stop',
        `দেওয়া ভবনের লোড এই এস্টিমেটের শুধু কংক্রিট ও দেয়ালের ওজনের (${n(piles.own)} কিলোনিউটন) চেয়েও কম। প্রকৌশলীর সাথে মিলিয়ে দেখুন।`,
        `The building load entered is less than the weight of only the concrete and walls in this estimate (${n(piles.own)} kN). Check it with the engineer.`);
    }
    if (!hasReport) {
      add('no-report', 'stop', 'মাটির রিপোর্ট বেছে নেওয়া হয়নি, তাই পাইল যাচাই করা যায়নি।', 'No soil report is selected, so the piles could not be checked.');
    } else if (!capacity) {
      add('not-checked', 'stop', 'মাটির রিপোর্ট থেকে পাইলের ক্ষমতা এখনো যাচাই হয়নি।', 'The pile capacity has not been checked against the soil report yet.');
    } else if (!capacity.complete) {
      add('no-capacity', 'stop',
        capacity.boreholes === 0 ? 'মাটির রিপোর্টে কোনো বোরহোল নেই।' : `পাইলের এই মাপ ও গভীরতায় সব বোরহোলের মান নেই (${capacity.missing.join(', ')})। আন্দাজে মান ধরা হয় না।`,
        capacity.boreholes === 0 ? 'The soil report has no boreholes.' : `Not every borehole has a value for this pile size and depth (${capacity.missing.join(', ')}). Values are never guessed.`);
    } else {
      if (capacity.conclusion_above) {
        add('conclusion', 'stop', 'রিপোর্টের সিদ্ধান্তে পাইলের ক্ষমতা সবচেয়ে কম বোরহোলের মানের চেয়ে বেশি ধরা হয়েছে।', 'The report’s conclusion gives a higher pile capacity than the lowest borehole.');
      }
      if (!capacity.signed) add('unsigned', 'note', 'মাটির রিপোর্টটি সই করা রিপোর্ট হিসেবে গ্রহণ করা হয়নি।', 'The soil report has not been accepted as signed.');
      if ((capacity.fs_stated ?? 0) > (capacity.fs_used ?? 0)) {
        add('safety-factor', 'note',
          `রিপোর্টে নিরাপত্তা গুণক ${capacity.fs_stated} লেখা, কিন্তু হিসাবে ${capacity.fs_used} ধরা হয়েছে। কোনটি ঠিক, প্রকৌশলীকে জিজ্ঞেস করুন।`,
          `The report states a safety factor of ${capacity.fs_stated}, but its tables use ${capacity.fs_used}. Ask the engineer which one is correct.`);
      }
      if (!capacity.load_tested) add('load-test', 'note', 'উপযুক্ত পাইল লোড টেস্ট নেই, তাই ক্ষমতা 50% ধরা হয়েছে।', 'There is no suitable pile load test, so 50% of the capacity is used.');
      if (capacity.storeys && capacity.storeys !== i.floors) {
        add('storeys', 'stop',
          `মাটির রিপোর্ট ${capacity.storeys} তলার, কিন্তু এই এস্টিমেট ${i.floors} তলার। শুধু এক তলা এখন বানালেও পাইল পুরো ভবনের জন্য নকশা করতে হবে।`,
          `The soil report is for ${capacity.storeys} storeys, but this estimate has ${i.floors}. Even if you build only one floor now, the piles must be designed for the whole building.`);
      }
    }
    if (result.cost.pileRateMissing) {
      add('pile-rate', 'fix', 'পাইলিং কাজের দর নেই, তাই মোট খরচ আসলের চেয়ে কম।', 'The piling work rate is missing, so the total is too low.');
    }
  }

  // Piles can be most of the cost of a low building. Their number is a starting value until the engineer's design sets it.
  const share = result.cost.total > 0 ? result.cost.piles / result.cost.total : 0;
  if (i.pileCount > 0 && share > 0.5 && info.some((x) => x.field.key === 'pileCount')) {
    const pct = Math.round(share * 100);
    add('pile-share', 'fix',
      `পাইলের খরচ মোট খরচের ${pct}%। ${i.pileCount}টি পাইল শুরুর একটি মান মাত্র, ${i.floors} তলার জন্য আসল সংখ্যা অনেক কম বা বেশি হতে পারে। প্রকৌশলীর নকশা থেকে পাইলের সংখ্যা, ব্যাস ও দৈর্ঘ্য নিন।`,
      `The piles are ${pct}% of the cost. ${i.pileCount} piles is only a starting value, and ${i.floors === 1 ? 'one floor' : `${i.floors} floors`} may need far fewer or more. Get the number, width and length of the piles from the engineer’s design.`);
  }
  // What a missing value can change, worked out with the app's own formulas. Nothing is filled in for the user.
  const n0 = (x: number) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(Math.round(x));
  const gross = result.volumes.wallLength * Math.min(i.wallHeight, i.columnHeight - i.slabThickness);
  if ((i.openingArea ?? null) === null && gross > 0) {
    const assumed = Math.round(openingsFromRooms(i) * 100) / 100;
    add('no-openings', 'note',
      `দরজা-জানালার আয়তন ঘরের সংখ্যা থেকে অনুমান করা হয়েছে: প্রতি তলায় ${assumed} বর্গমিটার (প্রতি ইউনিটে মূল দরজা, ঘরের দরজা ও জানালা, ভেন্টিলেটর)। এটা দেয়াল, ইট, মসলা ও প্লাস্টার থেকে বাদ গেছে। স্থপতির নকশা থেকে আসল আয়তন দিন।`,
      `The door and window area is assumed from the rooms: ${assumed} m² per floor (each flat's main door, room doors and windows, and ventilators). It is taken off the walls, bricks, mortar and plaster. Enter the real area from the architect's drawings.`);
  }
  if ((i.wallUnderBeam ?? null) === null && i.beamLength > 0 && i.beamDepth > i.slabThickness) {
    const all = calculateEstimate({ ...i, wallUnderBeam: Math.min(result.volumes.wallLength, i.beamLength) });
    const extra = result.volumes.wall - all.volumes.wall;
    if (extra > 0.01) {
      add('beam-walls', 'note',
        `বিমের নিচের দেয়ালের দৈর্ঘ্য দেওয়া হয়নি, তাই বিমের জায়গায়ও ইট ধরা হয়েছে। সব বিম দেয়ালের ওপর হলে সর্বোচ্চ ${n0(extra)} ঘনমিটার দেয়াল (${n0(result.cost.total - all.cost.total)} টাকা) দুবার ধরা হচ্ছে।`,
        `The length of wall under beams is missing, so bricks are also counted where the beams are. If every beam sits on a wall, up to ${n0(extra)} m³ of wall (BDT ${n0(result.cost.total - all.cost.total)}) is counted twice.`);
    }
  }
  const steelShare = result.cost.total > 0 ? result.cost.byMaterial.steel / result.cost.total : 0;
  if (info.some((x) => x.field.key === 'steelPerM3') && steelShare > 0.2) {
    add('steel-default', 'note',
      `রড মোট খরচের ${Math.round(steelShare * 100)}%, কিন্তু বিম ও স্ল্যাবের ${i.steelPerM3} কেজি/ঘনমিটার শুধু একটি গড় মান, আর পাইল ও কলামের রড প্রচলিত নিয়মে আন্দাজ করা। প্রকৌশলীর রডের তালিকা থেকে পরিমাণ নিন।`,
      `Steel is ${Math.round(steelShare * 100)}% of the cost, but ${i.steelPerM3} kg/m³ for beams and slabs is only an average, and the pile and column bars follow common rules. Get the quantity from the engineer’s bar schedule.`);
  }
  const brick = brickCheck(i);
  // A price above the local range can be right for Sylhet sand, once someone has checked it. Above both ranges, it always warns.
  const sand = defaults.rateSand;
  const sandChecked = same(confirmed.rateSand, i.rateSand)
    || (sand?.status === 'confirmed' && Boolean(sand.price_date) && same(sand.value, i.rateSand));
  if (i.rateSand > SAND_RANGE.local[1] && (i.rateSand > SAND_RANGE.sylhet[1] || !sandChecked)) {
    add('sand-rate', 'fix',
      `বালির দর ${n(i.rateSand)} টাকা। মেলানোর জন্য: স্থানীয় বালি প্রায় 600–950 এবং সিলেটের বালি প্রায় 1,300–1,840 টাকা প্রতি ঘনমিটার (যাচাই বাকি)। কোন বালি নেবেন ঠিক করে দর মিলিয়ে নিন; অ্যাপ নিজে দর বদলায়নি।`,
      `The sand rate is BDT ${n(i.rateSand)} per m³. Reference prices are about BDT 600–950 for local sand and BDT 1,300–1,840 for Sylhet sand (not verified). Check which sand you will use. The app has not changed the rate.`);
  }
  if (!brick.possible) {
    add('bricks', 'fix',
      `ইট ও মসলা মিলে 1 ঘনমিটার দেয়ালে ${brick.filled.toFixed(2)} ঘনমিটার হচ্ছে, যা সম্ভব নয়। ইটের সংখ্যা, মাপ, জোড় ও মসলার অনুপাত ঠিকাদারের সাথে মিলিয়ে নিন।`,
      `Bricks and mortar fill ${brick.filled.toFixed(2)} m³ in 1 m³ of wall, which is not possible. Check the number and size of the bricks, the joint and the mortar ratio with the contractor.`);
  }

  const rates = Object.values(defaults).filter((d) => /^rate/.test(d.key) && !d.editable);
  const own = rates.filter((d) => !same(i[d.key], d.value)).length;
  if (own) add('own-rates', 'fix', `এই এস্টিমেটের ${own}টি দর সেটিংসের সাথে মেলে না, তাই এগুলোর উৎস ও তারিখ জানা নেই।`, `${own} rates in this estimate differ from Settings, so their source and date are not known.`);
  const used = rates.filter((d) => same(i[d.key], d.value));
  const undated = used.filter((d) => !d.price_date).length;
  const old = used.filter((d) => d.price_date && daysBetween(d.price_date, today) > OLD_PRICE_DAYS).length;
  if (undated) add('undated', 'fix', `সেটিংসে ${undated}টি মালামালের দরের তারিখ নেই।`, `${undated} material rates in Settings have no price date.`);
  if (old) add('old-prices', 'fix', `সেটিংসে ${old}টি দর ${OLD_PRICE_DAYS} দিনের বেশি পুরোনো।`, `${old} rates in Settings are more than ${OLD_PRICE_DAYS} days old.`);
  if (info.length) add('info', 'fix', `${info.length}টি তথ্য নেই বা এখনো নিশ্চিত করা হয়নি।`, `${info.length} values are missing or not confirmed yet.`);

  const order = { stop: 0, fix: 1, note: 2 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}
