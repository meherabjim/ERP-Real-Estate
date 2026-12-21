/**
 * The estimate checks itself the way an engineer looks over one: each figure per sq ft of built-up area against the
 * usual planning ranges for Bangladesh, the share of the piles in the cost, and the time to build. A figure outside its
 * range is not wrong by itself, but it is worth a second look, and the check says why it may be so.
 *
 * Ranges [VERIFY with a quantity surveyor]:
 * - steel 3 to 5 kg (4 to 5.5 with piles), cement 0.35 to 0.55 bag, wall bricks 6 to 11, stone or brick chips 0.8 to 1.6 cft:
 *   common thumb rules, and about 4.5 kg of rod and 0.35 bag of cement for a typical apartment building (REHAB 2022,
 *   https://www.sthapatto-angon.com/blog/building-construction-cost-bangladesh).
 * - the whole cost with finishing: 1,800 to 2,400 taka on footings, 2,400 to 3,200 with piles (2026 guides give
 *   1,800 to 2,000 for a medium-quality RCC building on good soil and 2,500 to 3,000 with piles).
 * - piles usually take 15% to 30% of the cost of a building on piles.
 */
import { formatNumber } from '../lib/format';
import { outerWall, type Inputs, type Result } from './calc';
import { earthquakeCheck } from './design';
import { FRAME } from './bars';
import { isHighRise } from './highRise';
import { pileRoom } from './piling';
import { isOn } from './works';
import { FIELD_BY_KEY } from './fields';

export const CFT_PER_M3 = 35.3147;

/**
 * The upper limit for wall bricks a sq ft. The 6 to 11 thumb rule is for 5-inch (127 mm) walls; a 10-inch (250 mm)
 * outer wall takes about twice the bricks of its part, so the limit is 14 there, and in between in proportion.
 * [DECIDE] [VERIFY with a quantity surveyor]
 */
export function brickLimit(outerWall: number): number {
  const t = Math.min(0.25, Math.max(0.127, outerWall));
  return 11 + ((t - 0.127) / (0.25 - 0.127)) * 3;
}

/** The usual ranges. `outerWall` is the outer wall thickness in m (the brick limit follows it); 127 mm if not given. */
/**
 * A range limit: the estimate's own value when set (the admin's default, fields.ts section "checks"), else the field's
 * default (owner, 2026-12-21: steel on piles up to 5.6, a small load-bearing job up to 4.1, cement up to 0.56).
 */
export const limit = (key: string, i?: Inputs): number => {
  const v = Number(i?.[key]);
  return i && i[key] !== null && i[key] !== undefined && i[key] !== '' && Number.isFinite(v) && v >= 0 ? v : Number(FIELD_BY_KEY[key].value);
};
export const USUAL = (piles: boolean, outerWall = 0.127, i?: Inputs) => ({
  steel: (piles ? [4.0, limit('checkSteelPilesMax', i)] : [3.0, limit('checkSteelMax', i)]) as [number, number],
  cement: [0.35, limit('checkCementMax', i)] as [number, number],
  bricks: [6, brickLimit(outerWall)] as [number, number],
  chips: [0.8, 1.6] as [number, number],
  cost: (piles ? [2400, 3200] : [1800, 2400]) as [number, number],
});

/**
 * A small load-bearing job (a room, shops in a row, or one floor up to 400 sq ft on brick walls; combined round, phase 4
 * item 6): the walls and their brick footing are most of the building, so many bricks, and little steel (the band,
 * lintels and roof slab only). These ranges keep its usual figures from being marked high or low; shops in a row share
 * their side walls, so fewer bricks a sq ft [VERIFY with a quantity surveyor].
 */
export const loadBearingUsual = (i?: Inputs) => ({
  steel: [limit('lbSteelMin', i), limit('lbSteelMax', i)] as [number, number],
  cement: [limit('lbCementMin', i), limit('lbCementMax', i)] as [number, number],
  bricks: [limit('lbBricksMin', i), limit('lbBricksMax', i)] as [number, number],
  chips: [limit('lbChipsMin', i), limit('lbChipsMax', i)] as [number, number],
  cost: [1500, 4500] as [number, number],
});
export const LOAD_BEARING_USUAL = loadBearingUsual();

/**
 * Piles are rounded up and the weakest borehole is used, so a little extra load on an edge column is usually carried
 * without more piles [VERIFY with the engineer].
 */
export const QUAKE_HIGH = 0.1;

/** Steel per sq ft above which a high-rise building's estimate is marked for the engineer (2026-12-20) [VERIFY with the engineer]. */
export const CORE_STEEL_VERIFY = 7;

/** Above this share of the cost, the piles are looked at again. */
export const PILE_SHARE_HIGH = 0.3;

/**
 * The cement in the bed under the tiles, about 0.02 bag a sq ft (calc.ts, TILE_BED). The usual cement range counts it,
 * so it is lowered by this much when the tiles are not in the estimate.
 */
export const TILE_BED_CEMENT = 0.02;

export type CheckState = 'ok' | 'low' | 'high';
export interface SelfCheck {
  id: string;
  name: [string, string];
  value: [string, string];
  usual: [string, string];
  state: CheckState;
  /** Why it may be so, and what to look at, when it is outside the range. */
  why?: [string, string];
}

/**
 * Per sq ft of built-up area, as the page and the benchmark test work them out. Bricks are the wall bricks only
 * (outer and inner walls): the 6 to 11 thumb rule is for walls, so the soling and the parapet are shown on their own
 * lines (soling a sq ft is high on a low building, as one ground floor carries few floors).
 */
export function perSqft(r: Result) {
  const sqft = r.volumes.area.sqft;
  const t = r.quantities.total;
  return {
    steel: t.steel / sqft, cement: t.cement / sqft, bricks: r.quantities.brickParts.wall / sqft,
    chips: ((t.stone + t.brick_chips) * CFT_PER_M3) / sqft, cost: r.cost.total / sqft,
  };
}

const fmt = (x: number, digits: number) => formatNumber(Number(x.toFixed(digits)));

export function selfChecks(i: Inputs, r: Result): SelfCheck[] {
  if (!(r.volumes.area.sqft > 0)) return [];
  const piles = Boolean(r.quantities.foundation.pile);
  const usual = r.volumes.strip ? loadBearingUsual(i) : USUAL(piles, outerWall(i), i);
  if (!(r.volumes.tileArea + r.volumes.cementFloorArea > 0)) usual.cement = [usual.cement[0] - TILE_BED_CEMENT, usual.cement[1] - TILE_BED_CEMENT];
  const per = perSqft(r);
  const state = (v: number, [lo, hi]: [number, number]): CheckState => (v < lo ? 'low' : v > hi ? 'high' : 'ok');
  const out: SelfCheck[] = [];
  const add = (id: keyof typeof per, name: [string, string], unit: [string, string], digits: number, why: Partial<Record<CheckState, [string, string]>>) => {
    const v = per[id];
    const [lo, hi] = usual[id];
    const s = state(v, usual[id]);
    out.push({
      id, name, state: s,
      value: [`${fmt(v, digits)} ${unit[0]}`, `${fmt(v, digits)} ${unit[1]}`],
      usual: [`${fmt(lo, digits)} থেকে ${fmt(hi, digits)} ${unit[0]}`, `${fmt(lo, digits)} to ${fmt(hi, digits)} ${unit[1]}`],
      why: why[s],
    });
  };
  const floors = Number(i.floors) || 1;
  // A tall building has no foundation until there is a soil report or a rough piling estimate. Its figures are then for
  // the building above the ground only, and say so.
  const c = r.volumes.concrete;
  // A brick strip footing under load-bearing walls is a foundation too (2026-12-21: a 100 sq ft room was reported as
  // having none).
  const noFoundation = !i.noGround && !(c.cap > 0) && !(c.pile > 0) && !r.volumes.strip;
  const missing: [string, string] = [
    'ভিত (পাইল বা ফুটিং) এখনো হিসাবে নেই, তাই কম আসছে। মাটি পরীক্ষার রিপোর্ট দিন, অথবা মাটি পরীক্ষা ছাড়াই পাইলিংয়ের মোটামুটি খরচ দেখানো চালু করুন।',
    'The foundation (piles or footings) is not in the estimate yet, so this is low. Upload the soil report, or turn on the rough piling cost without a soil test.',
  ];
  if (noFoundation) {
    out.push({
      id: 'foundation', name: ['ভিত (পাইল বা ফুটিং)', 'Foundation (piles or footings)'], state: 'low',
      value: ['হিসাবে নেই', 'Not counted'], usual: ['হিসাবে থাকতে হবে', 'Should be counted'], why: missing,
    });
  }
  const small: [string, string] = ['এক বা দুই তলার ভবনে ভিত, ছাদ আর সিঁড়ির খরচ কম তলায় ভাগ হয়, তাই প্রতি বর্গফুটে বেশি আসে।', 'On one or two floors the foundation, roof and stairs are shared by few floors, so the figure per sq ft is higher.'];
  // Many piles can carry much of the steel and cement. Then the figure without the piles says whether the rest is usual.
  const q = r.quantities;
  const sqft = r.volumes.area.sqft;
  const ratio = (k: 'steel' | 'cement') => (q.net[k] > 0 ? q.total[k] / q.net[k] : 1);
  const pileSteel = piles ? (q.pileSteel * ratio('steel')) : 0;
  const pileCement = piles ? (q.pileMix * i.cementPerM3 * ratio('cement')) : 0;
  const pileHeavy = (part: number, total: number, lo: number, hi: number, unit: [string, string], digits: number): [string, string] | undefined => {
    if (!(part > 0.25 * total)) return undefined;
    const rest = (total - part) / sqft;
    const share = Math.round((part / total) * 100);
    const inRange = rest >= lo && rest <= hi;
    return [
      `এর ${share}% পাইলে। পাইল বাদে প্রতি বর্গফুটে ${fmt(rest, digits)} ${unit[0]}${inRange ? ', যা স্বাভাবিক। পাইল বেশি বলেই বেশি আসছে; পাইলের সংখ্যা নিচে দেখুন।' : '; কাঠামোর নকশাও প্রকৌশলীর সাথে মিলিয়ে নিন।'}`,
      `${share}% of it is in the piles. Without the piles it is ${fmt(rest, digits)} ${unit[1]} per sq ft${inRange ? ', which is usual. It is high because of the many piles; see the piles below.' : '; check the structure with the engineer too.'}`,
    ];
  };
  // A high-rise building's concrete core (highRise.ts) on a small floor: flagged for the engineer above
  // CORE_STEEL_VERIFY (the owner's order of 2026-12-20).
  const coreKg = (r.volumes.concrete.liftWall * FRAME.lift.steelPerM3 * ratio('steel')) / sqft;
  const coreHeavy: [string, string] | undefined = isHighRise(i) && per.steel > CORE_STEEL_VERIFY ? [
    `উঁচু ভবন (৩৩ মিটারের বেশি): প্রতি বর্গফুটে ${fmt(CORE_STEEL_VERIFY, 0)} কেজির বেশি রড, তার ${fmt(coreKg, 2)} কেজি লিফট ও সিঁড়ির কংক্রিট কোরে। ছোট মেঝেতে কোরের ভাগ বেশি পড়ে। প্রকৌশলীর সাথে যাচাই করুন: কোর, কলাম ও ভিতের মাপ।`,
    `A high-rise building (over 33 m): more than ${fmt(CORE_STEEL_VERIFY, 0)} kg of steel per sq ft, ${fmt(coreKg, 2)} kg of it in the concrete core round the lifts and stairs. On a small floor the core is a large share. [VERIFY with the engineer]: the core, columns and foundation sizes.`,
  ] : undefined;
  add('steel', ['প্রতি বর্গফুটে রড', 'Steel per sq ft'], ['কেজি', 'kg'], 2, {
    high: coreHeavy ?? (floors <= 2 ? small : pileHeavy(pileSteel, q.total.steel, ...USUAL(false, undefined, i).steel, ['কেজি', 'kg'], 2) ?? ['কলাম, বিম বা ভিত বেশি ভারী হতে পারে। জমির তুলনায় সরু উঁচু ভবনেও রড বেশি লাগে। কাঠামোর নকশা প্রকৌশলীর সাথে মিলিয়ে নিন।', 'The columns, beams or foundation may be heavy. A slender, tall building on small land also needs more steel. Check the structure with the engineer.']),
    low: noFoundation ? missing : ['রড স্বাভাবিকের চেয়ে কম। কলাম ও বিমের রড, আর ছাদের পুরুত্ব ঠিক আছে কি না দেখুন।', 'Less steel than usual. Check the column and beam bars and the slab thickness.'],
  });
  add('cement', ['প্রতি বর্গফুটে সিমেন্ট', 'Cement per sq ft'], ['ব্যাগ', 'bags'], 2, {
    high: floors <= 2 ? small : pileHeavy(pileCement, q.total.cement, ...usual.cement, ['ব্যাগ', 'bags'], 2) ?? ['কংক্রিট বা প্লাস্টার বেশি হতে পারে; মিশ্রণের অনুপাত আর ভিতের মাপ দেখুন।', 'There may be a lot of concrete or plaster; check the mixes and the foundation size.'],
    low: noFoundation ? missing : ['সিমেন্ট স্বাভাবিকের চেয়ে কম; ঢালাইয়ের মিশ্রণ, প্লাস্টার বা দেয়ালের দৈর্ঘ্য দেখুন।', 'Less cement than usual; check the concrete mix, the plaster and the wall length.'],
  });
  add('bricks', ['প্রতি বর্গফুটে দেয়ালের ইট', 'Wall bricks per sq ft'], ['টি', 'bricks'], 1, {
    high: ['দেয়াল বেশি লম্বা বা পুরু হতে পারে; দেয়ালের দৈর্ঘ্য দেখুন।', 'The walls may be long or thick; check the wall length.'],
    low: i.groundUse === 'parking' ? ['নিচতলায় পার্কিং বলে সেখানে দেয়াল কম, তাই ইট কম আসে।', 'The ground floor is parking with few walls, so fewer bricks.'] : ['ইট স্বাভাবিকের চেয়ে কম; দেয়ালের দৈর্ঘ্য ও দরজা-জানালার আয়তন দেখুন।', 'Fewer bricks than usual; check the wall length and the door and window area.'],
  });
  // The soling and the parapet: shown on their own, not in the wall range.
  const apart = (id: string, name: [string, string], bricks: number) => {
    if (!(bricks > 0)) return;
    const v = bricks / r.volumes.area.sqft;
    out.push({ id, name, state: 'ok', value: [`${fmt(v, 1)} টি`, `${fmt(v, 1)} bricks`], usual: ['দেয়ালের হিসাবের বাইরে, আলাদা দেখানো', 'Shown apart from the walls'] });
  };
  apart('solingBricks', ['প্রতি বর্গফুটে সোলিংয়ের ইট', 'Soling bricks per sq ft'], r.quantities.brickParts.soling);
  apart('parapetBricks', ['প্রতি বর্গফুটে প্যারাপেটের ইট', 'Parapet bricks per sq ft'], r.quantities.brickParts.parapet);
  // The usual cost includes finishing, wiring and plumbing; without them it is not comparable.
  if (isOn(i, 'withPaint') && isOn(i, 'withDoors') && isOn(i, 'withElectrical') && isOn(i, 'withWater')) {
    add('cost', ['প্রতি বর্গফুটে মোট খরচ', 'Whole cost per sq ft'], ['টাকা', 'taka'], 0, {
      high: floors <= 2 ? small : piles ? ['পাইলের খরচ বেশি হতে পারে (নিচে দেখুন), অথবা দর বেশি ধরা আছে।', 'The piles may cost a lot (see below), or the rates are high.'] : ['দর বা কাজের তালিকা দেখুন; লিফট, সাবস্টেশন বা অন্য কাজ যোগ হয়েছে কি না।', 'Check the rates and the list of works: a lift, substation or other work may be added.'],
      low: noFoundation ? missing : ['খরচ স্বাভাবিকের চেয়ে কম; কোনো কাজ বা দর বাদ পড়েছে কি না দেখুন।', 'Less than usual; check whether some work or rate is left out.'],
    });
  }
  if (piles && r.cost.total > 0) {
    const share = r.cost.piles / r.cost.total;
    const high = share > PILE_SHARE_HIGH;
    out.push({
      id: 'piles', name: ['মোট খরচে পাইলের ভাগ', 'Piles in the whole cost'], state: high ? 'high' : 'ok',
      value: [`${Math.round(share * 100)}%`, `${Math.round(share * 100)}%`],
      usual: [`${Math.round(PILE_SHARE_HIGH * 100)}% পর্যন্ত`, `up to ${Math.round(PILE_SHARE_HIGH * 100)}%`],
      why: high ? (i.pileLoadTest === true
        ? ['মাটি নরম বা ভবন ভারী। বড় বা লম্বা পাইল নিয়ে প্রকৌশলীর সাথে কথা বলুন।', 'The soil is soft or the building heavy. Ask the engineer about larger or longer piles.']
        : ['মাটি নরম বা ভবন ভারী। পাইল লোড টেস্ট করলে নিরাপত্তা গুণক 2.0 ধরা যায়, তাতে পাইল কিছু কমে; নইলে বড় বা লম্বা পাইল নিয়ে প্রকৌশলীর সাথে কথা বলুন।', 'The soil is soft or the building heavy. With a pile load test a safety factor of 2.0 can be used, which cuts the piles somewhat; otherwise ask the engineer about larger or longer piles.']) : undefined,
    });
    const count = Number(i.pileCount) || 0;
    const room = pileRoom(i);
    if (count > 0 && room > 0) {
      const over = count > room;
      out.push({
        id: 'pileRoom', name: ['ভবনের নিচে পাইলের জায়গা', 'Room for the piles under the building'], state: over ? 'high' : 'ok',
        value: [`${formatNumber(count)}টি পাইল`, `${formatNumber(count)} piles`],
        usual: [`৩ পাইল-চওড়া দূরে দূরে বড়জোর ${formatNumber(room)}টি`, `at most ${formatNumber(room)} at 3 pile widths apart`],
        why: over ? (i.pileLoadTest === true
          ? ['এত পাইল ভবনের নিচে স্বাভাবিক দূরত্বে ধরে না। বড় বা লম্বা পাইল নিয়ে প্রকৌশলীর সাথে কথা বলুন।', 'So many piles do not fit under the building at the usual spacing. Ask the engineer about larger or longer piles.']
          : ['এত পাইল ভবনের নিচে স্বাভাবিক দূরত্বে ধরে না। পাইল লোড টেস্ট করলে পাইল কমবে; নইলে বড় বা লম্বা পাইল নিয়ে প্রকৌশলীর সাথে কথা বলুন।', 'So many piles do not fit under the building at the usual spacing. A pile load test cuts the piles; otherwise ask the engineer about larger or longer piles.']) : undefined,
      });
    }
    // Earthquake: the push and pull on the outer columns, which the load from the floors alone leaves out.
    const quake = earthquakeCheck(i, r);
    if (quake && floors >= 4) {
      const pct = Math.round(quake.edgeIncrease * 100);
      const added = Number(i.quakePiles) || 0;
      const high = quake.edgeIncrease > QUAKE_HIGH && !quake.included;
      out.push({
        id: 'quake', name: ['ভূমিকম্পে পাশের কলামের বাড়তি ভার', 'Earthquake load on an edge column'], state: high ? 'high' : 'ok',
        value: quake.included
          ? [`প্রায় ${pct}% বেশি; ${formatNumber(added)}টি বাড়তি পাইল ধরা আছে`, `about ${pct}% more; ${formatNumber(added)} more piles are counted`]
          : [`প্রায় ${pct}% বেশি`, `about ${pct}% more`],
        usual: [`${Math.round(QUAKE_HIGH * 100)}% পর্যন্ত বাড়তি পাইল ছাড়া চলে`, `up to ${Math.round(QUAKE_HIGH * 100)}% without more piles`],
        why: high ? [
          `ভূমিকম্পে ভবন দুলে উঠলে পাশের কলামে চাপ বাড়ে (জাতীয় ইমারত নির্মাণ বিধিমালার সহজ পদ্ধতিতে ভূমিকম্পের মোট বল প্রায় ${formatNumber(Math.round(quake.V))} কিলোনিউটন)। এই হিসাবের পাইল শুধু ছাদ ও মেঝের ভারে। পাশের কলামগুলোতে প্রায় ${formatNumber(quake.extraPiles)}টি পাইল বেশি লাগতে পারে; প্রকৌশলীর নকশা থেকে চূড়ান্ত সংখ্যা নিন। এগুলো হিসাবে ধরতে "ভূমিকম্পের বাড়তি পাইল ধরুন" চালু করুন।`,
          `When an earthquake sways the building, the outer columns press harder (by the simple method of the building code the whole earthquake force is about ${formatNumber(Math.round(quake.V))} kN). The piles here carry only the floors' load. The outer columns may need about ${formatNumber(quake.extraPiles)} more piles; take the final number from the engineer's design. To count them, turn on "Add piles for earthquakes".`,
        ] : quake.included ? [
          `ভূমিকম্পের মোট বল প্রায় ${formatNumber(Math.round(quake.V))} কিলোনিউটন (জাতীয় ইমারত নির্মাণ বিধিমালার সহজ পদ্ধতিতে)। পাশের ও কোণের কলামের নিচে এর জন্য বাড়তি পাইল এই হিসাবে ধরা আছে; প্রকৌশলীর নকশা থেকে চূড়ান্ত সংখ্যা নিন।`,
          `The whole earthquake force is about ${formatNumber(Math.round(quake.V))} kN (by the simple method of the building code). The extra piles for it under the edge and corner columns are in this estimate; take the final number from the engineer's design.`,
        ] : undefined,
      });
    }
  }
  // The flat area should hold the stairs, lift and lobby too; the area inside a flat is usually 75% to 85% of it.
  const carpet = Number(i.carpetArea) || 0;
  if (carpet > 0 && Number(i.unitArea) > 0 && floors >= 2) {
    const share = carpet / Number(i.unitArea);
    const high = share > COMMON_LOW;
    out.push({
      id: 'common', name: ['সিঁড়ি, লিফট ও লবির জায়গা', 'Room for the stairs, lift and lobby'], state: high ? 'low' : 'ok',
      value: [`ফ্ল্যাটের ${Math.round((1 - share) * 100)}%`, `${Math.round((1 - share) * 100)}% of a flat`],
      usual: ['১৫% থেকে ২৫%', '15% to 25%'],
      why: high ? ['ফ্ল্যাটের ভেতরের আয়তন প্রায় পুরো ফ্ল্যাটের সমান, তাই সিঁড়ি, লিফট ও লবির জায়গা কম। ফ্ল্যাটের আয়তনে সিঁড়ি, লিফট ও লবির ভাগ ধরা আছে কি না, স্থপতির সাথে মিলিয়ে নিন।', 'The area inside a flat is nearly the whole flat, leaving little room for the stairs, lift and lobby. Check with the architect that the flat area includes its share of them.'] : undefined,
    });
  }
  return out;
}

/** The area inside a flat above this share of the flat leaves too little for the stairs, lift and lobby. */
export const COMMON_LOW = 0.9;
