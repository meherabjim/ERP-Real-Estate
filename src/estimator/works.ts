/**
 * Work that is priced as finished work, not as cement, sand and steel: earthwork, shuttering, paint, doors and
 * windows, plumbing, electrical work, the lift, water tanks and the boundary wall. Each has its own rate, which
 * includes the labour, so the labour percentage is not added to it. A rate of 0 leaves the work out.
 *
 * Quantities [VERIFY with the engineer and the contractor]:
 * - excavation over the footprint, as deep as the pile caps plus 150 mm (1 m without caps); sand filling under the
 *   ground floor to raise the floor as much as entered, less the slab, lean concrete, soling and grade beams on it
 * - shuttering on every concrete face that is cast against a form
 * - paint on every plastered wall face and every ceiling
 * - a lift only when the user chooses one (a building of 6 floors or more is warned that BNBC asks for one), a
 *   lift for every 40 homes and every 7,500 m², at least two in a high-rise building (highRise.ts), and a generator
 *   with the lift
 * - switches leave out electrical work, water and sanitary work, finishes (paint, doors, windows and tiles) and the
 *   boundary wall, for an estimate of only what the user wants
 * - water: 5 people a flat, 135 litres a person a day, tanks for 2 days in all (underground and on the roof)
 * - septic tank by the number of people
 * - boundary wall round the plot, less 4 m for the gate, only when the plot size is known
 * - with piles: breaking every pile head down to the cap, an integrity test on every pile, and a load test (when the
 *   user plans one) on 1 pile in 100, at least 1
 * - all the dug soil carted away (the ground floor is filled with sand)
 * - a substation and a fire fighting system from 6 floors (Bangladesh fire rules and the power companies ask for them
 *   in taller buildings), or as the user chooses
 * - RAJUK, design and other fees as one amount the user enters
 */
import { isHighRise } from './highRise';
import type { Inputs, Volumes } from './calc';
import type { Text } from './fields';
import { landSqft } from './land';
import { isSimple, roomPlan } from './room';

export type WorkId = 'earthwork' | 'filling' | 'shuttering' | 'roof' | 'paint' | 'doors' | 'plumbing' | 'electrical'
  | 'lift' | 'generator' | 'water' | 'septic' | 'boundary' | 'pileHead' | 'integrity' | 'loadTest' | 'carting'
  | 'substation' | 'fire' | 'fees' | 'contingency' | 'points' | 'dpc' | 'tinRoof' | 'shutter';

export interface WorkRow {
  id: WorkId; name: Text; quantity: number; unit: string; rate: number; cost: number; interior: boolean;
  /** How the quantity was worked out, where it is not plain. */
  basis?: Text;
}

const t = (bn: string, en: string): Text => ({ bn, en });
export const WORKS: Record<WorkId, { name: Text; unit: string; rate: string; interior: boolean }> = {
  earthwork: { name: t('মাটি কাটা', 'Excavation'), unit: 'm³', rate: 'rateEarthwork', interior: false },
  filling: { name: t('বালি ভরাট (নিচতলার মেঝের নিচে)', 'Sand filling under the ground floor'), unit: 'm³', rate: 'rateFilling', interior: false },
  shuttering: { name: t('শাটারিং', 'Shuttering'), unit: 'm²', rate: 'rateShuttering', interior: false },
  roof: { name: t('ছাদের পানিরোধী কাজ', 'Roof waterproofing'), unit: 'm²', rate: 'rateRoof', interior: false },
  paint: { name: t('রং (ভেতরে ও বাইরে)', 'Paint (inside and outside)'), unit: 'm²', rate: 'ratePaint', interior: true },
  doors: { name: t('দরজা ও জানালা', 'Doors and windows'), unit: 'm²', rate: 'rateDoors', interior: true },
  plumbing: { name: t('স্যানিটারি ও পানির লাইন', 'Sanitary fittings and plumbing'), unit: 'rooms', rate: 'ratePlumbing', interior: true },
  electrical: { name: t('বিদ্যুতের কাজ (গড় দর)', 'Electrical work (average rate)'), unit: 'sq ft', rate: 'rateElectrical', interior: true },
  // Electric points entered one by one (a room or a shop: lights, fans, sockets), instead of the average rate on the floor area.
  dpc: { name: t('ডিপিসি (দেয়ালের নিচে পানিরোধী ঢালাই)', 'DPC (damp-proof course under the walls)'), unit: 'm²', rate: 'rateDpc', interior: false },
  tinRoof: { name: t('টিনের ছাদ (কাঠামোসহ)', 'Tin roof (with its frame)'), unit: 'm²', rate: 'rateTinMs', interior: false },
  shutter: { name: t('রোলিং শাটার', 'Rolling shutter'), unit: 'sq ft', rate: 'rateShutter', interior: false },
  points: { name: t('বিদ্যুতের পয়েন্ট (বাতি, পাখা, সকেট)', 'Electric points (lights, fans, sockets)'), unit: 'pcs', rate: 'ratePoint', interior: true },
  lift: { name: t('লিফট', 'Lift'), unit: 'pcs', rate: 'rateLift', interior: false },
  generator: { name: t('জেনারেটর', 'Generator'), unit: 'pcs', rate: 'rateGenerator', interior: false },
  water: { name: t('পানির ট্যাংক (মাটির নিচে ও ছাদে)', 'Water tanks (underground and roof)'), unit: 'm³', rate: 'rateWaterTank', interior: false },
  septic: { name: t('সেপটিক ট্যাংক', 'Septic tank'), unit: 'people', rate: 'rateSeptic', interior: false },
  boundary: { name: t('সীমানা দেয়াল ও গেট', 'Boundary wall and gate'), unit: 'm', rate: 'rateBoundary', interior: false },
  pileHead: { name: t('পাইলের মাথা ভাঙা', 'Breaking pile heads'), unit: 'pcs', rate: 'ratePileHead', interior: false },
  integrity: { name: t('পাইল ইন্টিগ্রিটি টেস্ট', 'Pile integrity tests'), unit: 'pcs', rate: 'rateIntegrity', interior: false },
  loadTest: { name: t('পাইল লোড টেস্ট', 'Pile load tests'), unit: 'pcs', rate: 'rateLoadTest', interior: false },
  carting: { name: t('কাটা মাটি সরানো', 'Carting away dug soil'), unit: 'm³', rate: 'rateCarting', interior: false },
  substation: { name: t('বিদ্যুৎ সাবস্টেশন', 'Electric substation'), unit: 'pcs', rate: 'rateSubstation', interior: false },
  fire: { name: t('অগ্নিনির্বাপণ ব্যবস্থা', 'Fire fighting system'), unit: 'sq ft', rate: 'rateFire', interior: false },
  fees: { name: t('রাজউক, নকশা ও অন্যান্য ফি', 'RAJUK, design and other fees'), unit: 'lump', rate: 'feesAmount', interior: false },
  // A share of the pile cost, added in calc.ts once the pile cost is known (contingencyRow), not here.
  contingency: { name: t('পাইলের সম্ভাব্য বাড়তি খরচ', 'Contingency on the piles'), unit: 'lump', rate: 'foundationContingencyPct', interior: false },
};
export const workIds = Object.keys(WORKS) as WorkId[];

/** Floors from which the building gets a lift. [VERIFY] with BNBC 2020 and RAJUK. */
export const LIFT_FLOORS = 6;
export const PEOPLE_PER_FLAT = 5;
export const LITRES_PER_PERSON = 135;
export const WATER_DAYS = 2;
const GATE = 4;
/** Above this floor height (plinth), m, the left-out sand filling gets a note (combined round, 2026-12-21). */
export const FILL_NOTE_M = 0.15;
const FT = 0.3048;
const SQFT_M2 = FT * FT;

/**
 * A switch that is on only when it was turned on (step 4 of the estimate plan): a missing switch is off, so nothing is
 * added without the user choosing it. Saved estimates got their switches written once by a migration
 * (20260101005200_scope_switches.sql), so their totals did not change.
 */
export const isOn = (i: Inputs, key: string) => i[key] === true;

/** Floors from which a building gets stairs on "auto": a 1-floor building has none unless the user asks. */
export const STAIR_FLOORS = 2;

/** Whether the building has stairs between its floors: "auto" from 2 floors, or as the user chose. */
export function hasStair(i: Inputs) {
  const c = i.withStair ?? 'auto';
  return c === 'yes' || (c === 'auto' && (i.buildingFloors ?? i.floors) >= STAIR_FLOORS);
}

/**
 * Stair flights in this part of the building, for each stair: one between each floor and the one below it (none below
 * the ground floor), and one more up to the roof (the mumty) when "stair to the roof" is ticked and this part reaches
 * the top. A part that starts above the ground (floors added) has a flight up to each of its floors.
 */
export function stairFlights(i: Inputs): number {
  const floors = Math.max(0, Number(i.floors) || 0);
  const first = Math.max(0, Number(i.firstFloor) || 0);
  const top = first + floors >= (i.buildingFloors ?? floors);
  const between = hasStair(i) ? Math.max(0, floors - (first > 0 ? 0 : 1)) : 0;
  const roof = isOn(i, 'withRoofStair') && top && floors > 0 ? 1 : 0;
  return (i.stairCount ?? 1) * (between + roof);
}

/**
 * Whether the building has a lift. "auto" follows the rule (from 6 floors of the whole building); the user can also
 * ask for one in a smaller building, or leave it out.
 */
export function hasLift(i: Inputs) {
  // A missing choice is "auto": a lift from 6 floors, none below (the owner's decision after step 9). A new estimate
  // still starts on "no" (the field's default), so a lift is counted only when chosen there.
  const c = i.withLift ?? 'auto';
  return c === 'yes' || (c === 'auto' && (i.buildingFloors ?? i.floors) >= LIFT_FLOORS);
}

/** Floors from which a substation and a fire fighting system are counted on "auto". [VERIFY] with the fire service and the power company. */
export const SERVICES_FLOORS = 6;
// A missing choice is "no": a new estimate is the structure only (step 4); saved estimates got "auto" written in.
const auto = (i: Inputs, key: string) => { const c = i[key] ?? 'no'; return c === 'yes' || (c === 'auto' && (i.buildingFloors ?? i.floors) >= SERVICES_FLOORS); };
export const hasSubstation = (i: Inputs) => auto(i, 'withSubstation');
/**
 * A high-rise building (over 33 m, highRise.ts) always has its fire fighting system counted: BNBC 2020 Part 4 asks it
 * for sprinklers, wet risers with fire pumps and a fire lift, so it cannot be left out of its cost.
 */
export const hasFire = (i: Inputs) => isHighRise(i) || auto(i, 'withFire');
/**
 * Why a work is counted although its switch says "No" (owner, 2026-12-21: a forced item always says so). Only the fire
 * fighting system is forced, in a high-rise building (hasFire). Null when nothing is forced.
 */
export function forcedNote(id: WorkId | 'lift', i: Inputs): Text | null {
  if (id === 'fire' && i.withFire === 'no' && hasFire(i)) {
    return t('"অগ্নিনির্বাপণ ব্যবস্থা" ঘরে "না" দেওয়া, তবু ধরা হয়েছে: ভবনটি উঁচু (৩৩ মিটারের বেশি), তাই বিএনবিসি অনুযায়ী এটি বাদ দেওয়া যায় না।',
      '"Fire fighting system" is set to "No" but it is counted: added because the building is a high-rise (over 33 m), which BNBC does not allow without one.');
  }
  return null;
}

/** Load tests when the user plans them: 1 in 100 piles, at least 1 [VERIFY with BNBC and the engineer]. */
export const loadTests = (i: Inputs) => (i.pileLoadTest === true && i.pileCount > 0 ? Math.max(1, Math.ceil(i.pileCount / 100)) : 0);

/** Whether there is a generator: with a lift on "auto", or as the user asked. */
export function hasGenerator(i: Inputs) {
  const c = i.withGenerator ?? 'auto';
  return c === 'yes' || (c === 'auto' && hasLift(i));
}

/**
 * Warnings when a building of 6 floors or more leaves out a fire fighting system (the fire service asks for one). The
 * cost can still leave it out, for an estimate of only part of the work. A lift is the user's choice in an estimate,
 * so leaving it out is not warned about; it is only listed with what the cost leaves out.
 */
export function serviceWarnings(i: Inputs): Text[] {
  if ((i.buildingFloors ?? i.floors) < LIFT_FLOORS || i.noGround) return [];
  return [
    ...(!hasFire(i) ? [t(`${SERVICES_FLOORS} তলা বা বেশি ভবনে ফায়ার সার্ভিসের ছাড়পত্র ও অগ্নিনির্বাপণ ব্যবস্থা লাগে। এই এস্টিমেটে সেটি ধরা হয়নি।`, `A building of ${SERVICES_FLOORS} floors or more needs a fire service clearance and a fire fighting system. This estimate leaves it out.`)] : []),
  ];
}

/**
 * Strong warnings for a tall building (owner, 2026-12-21), shown in red on the page and in the report: no lift where the
 * rule asks for one (LIFT_FLOORS; the lift is then also suggested in the automatic choices), and fewer than two stairs
 * in a high-rise building (over 33 m), which needs two as fire exits (BNBC 2020 Part 4). [VERIFY with the architect]
 */
export function highRiseWarnings(i: Inputs): Text[] {
  const floors = i.buildingFloors ?? i.floors;
  if (i.noGround) return [];
  const stairs = hasStair(i) ? Math.max(0, Number(i.stairCount ?? 1) || 0) : 0;
  return [
    ...(!hasLift(i) && floors >= LIFT_FLOORS ? [t(
      `${floors} তলা ভবনে লিফট লাগে (নিয়ম অনুযায়ী ${LIFT_FLOORS} তলা থেকে), কিন্তু "লিফট" ঘরে "না" দেওয়া। লিফটের খরচ মোট খরচে নেই; "লিফট" ঘরে "হ্যাঁ" বা "নিজে থেকে" দিন।`,
      `A ${floors}-floor building needs a lift (the rule asks for one from ${LIFT_FLOORS} floors), but "Lift" is set to "No". The lift is not in the total; set "Lift" to "Yes" or "Automatic".`)] : []),
    ...(isHighRise(i) && stairs < 2 ? [t(
      `উঁচু ভবনে (৩৩ মিটারের বেশি) আগুন লাগলে বের হওয়ার জন্য অন্তত দুটি সিঁড়ি লাগে, কিন্তু ${stairs === 0 ? 'কোনো সিঁড়ি' : 'একটি সিঁড়ি'} ধরা আছে। "সিঁড়ির সংখ্যা" ঘরে ২ দিন।`,
      `A high-rise building (over 33 m) needs at least two stairs as fire exits, but ${stairs === 0 ? 'no stair is' : 'only one stair is'} counted. Set "Number of stairs" to 2.`)] : []),
  ];
}

/**
 * A warning when the inner walls are thicker than the outer walls. It is allowed (the user may mean it), but outer
 * walls are usually the thicker ones, so the two sizes may have been swapped.
 */
export function wallWarnings(i: Inputs): Text[] {
  const outer = i.outerWallThickness ?? i.wallThickness;
  if (!(i.wallThickness > outer + 1e-9)) return [];
  return [t('ভেতরের দেয়াল বাইরের দেয়ালের চেয়ে পুরু দেওয়া হয়েছে। সাধারণত বাইরের দেয়ালই বেশি পুরু হয়, তাই দুটি মাপ আবার দেখে নিন।',
    'The inner walls are thicker than the outer walls. Outer walls are usually the thicker ones, so check the two sizes.')];
}

/** The quantity of each work. Zero when it is not needed, or when its switch is off. */
export function workQuantities(i: Inputs, v: Volumes): Record<WorkId, number> {
  const ground = !i.noGround;
  // Homes: flats, or a house on the ground floor. A parking floor has none.
  const flats = v.homes;
  const people = flats * PEOPLE_PER_FLAT;
  // One for every 40 homes and every 7,500 m², two in a high-rise building (highRise.ts liftCount).
  const lifts = v.lifts ?? 0;
  // Each item has its own switch (owner's rule of 2026-12-21): the old "finishes" switch no longer hides paint and doors,
  // and the water tanks and the septic tank are no longer tied to the water lines. Saved estimates got the old
  // effect written in (20260101006600_combined_round.sql).
  const water = isOn(i, 'withWater');
  const paint = isOn(i, 'withPaint');
  const doors = isOn(i, 'withDoors');
  // Electric points are a room-mode value (fields.ts ROOM_ONLY): one left over after switching to flats is not used.
  const points = isOn(i, 'withElectrical') && roomPlan(i) ? Math.max(0, Math.round(Number(i.electricPoints) || 0)) : 0;
  const land = landSqft(i);
  const plot = land ? 4 * Math.sqrt(land) * FT - GATE : 0;
  return {
    earthwork: ground && isOn(i, 'withEarthwork') ? v.excavation : 0,
    filling: ground && isOn(i, 'withFilling') ? v.fill : 0,
    shuttering: isOn(i, 'withShuttering') ? v.formwork : 0,
    roof: ground && isOn(i, 'withRoof') && !(v.tinRoofArea > 0) ? v.footprint : 0,
    paint: paint ? v.plasterArea + v.ceilingArea : 0,
    // A shop's shutters are a work of their own, not doors.
    doors: doors ? Math.max(0, v.doorArea - (v.shutterSqft ?? 0) * SQFT_M2) : 0,
    dpc: v.dpcArea ?? 0,
    tinRoof: v.tinRoofArea ?? 0,
    shutter: v.shutterSqft ?? 0,
    plumbing: water ? v.wetRooms : 0,
    electrical: isOn(i, 'withElectrical') && !points ? v.area.sqft : 0,
    points,
    lift: ground ? lifts : 0,
    generator: ground && hasGenerator(i) ? 1 : 0,
    water: ground && isOn(i, 'withWaterTank') ? (people * LITRES_PER_PERSON * WATER_DAYS) / 1000 : 0,
    septic: ground && isOn(i, 'withSeptic') ? people : 0,
    boundary: ground && isOn(i, 'withBoundary') ? Math.max(0, plot) : 0,
    pileHead: ground && isOn(i, 'withPileHead') ? i.pileCount : 0,
    integrity: ground && isOn(i, 'withIntegrity') ? i.pileCount : 0,
    loadTest: ground ? loadTests(i) : 0,
    carting: ground && isOn(i, 'withCarting') ? v.excavation : 0,
    substation: ground && hasSubstation(i) ? 1 : 0,
    fire: ground && hasFire(i) ? v.area.sqft : 0,
    fees: ground && isOn(i, 'withFees') ? 1 : 0,
    contingency: 0,
  };
}

/**
 * The contingency on the piles: a share of the pile cost (foundationContingencyPct) shown as its own line, so the
 * safety margin is money in plain sight instead of extra piles. Null without piles or with 0%.
 */
export function contingencyRow(i: Inputs, pileCost: number): WorkRow | null {
  const pct = Number(i.foundationContingencyPct) || 0;
  if (!(i.pileCount > 0) || !(pct > 0) || !(pileCost > 0)) return null;
  const cost = (pileCost * pct) / 100;
  return { id: 'contingency', name: WORKS.contingency.name, quantity: 1, unit: 'lump', rate: cost, cost, interior: false,
    basis: t(`পাইলের খরচের ${pct}%`, `${pct}% of the pile cost`) };
}

/** How the earthwork, sand filling and roof quantities come about, shown under their names. */
function basisOf(id: WorkId, i: Inputs, v: Volumes, quantity: number): Text | null {
  const forced = forcedNote(id, i);
  if (forced) return forced;
  // Why the substation and the fire system are counted (phase 2): the user's "Yes", or the rule on "Automatic".
  if (id === 'substation' || id === 'fire') {
    const key = id === 'substation' ? 'withSubstation' : 'withFire';
    const floors = i.buildingFloors ?? i.floors;
    const name = id === 'substation' ? t('বিদ্যুৎ সাবস্টেশন', 'Electric substation') : t('অগ্নিনির্বাপণ ব্যবস্থা', 'Fire fighting system');
    return i[key] === 'yes'
      ? t(`"${name.bn}" ঘরে "হ্যাঁ" দেওয়া, তাই ধরা হয়েছে।`, `Counted because "${name.en}" is set to "Yes".`)
      : t(`"${name.bn}" ঘরে "নিজে থেকে" দেওয়া: ${floors} তলা ভবনে (${SERVICES_FLOORS} তলা থেকে) সাধারণত লাগে, তাই ধরা হয়েছে।`,
        `"${name.en}" is on "Automatic": a building of ${floors} floors (from ${SERVICES_FLOORS} floors) usually needs one, so it is counted.`);
  }
  if (id !== 'earthwork' && id !== 'filling' && id !== 'roof') return null;
  const n = (x: number, d = 2) => String(Number(x.toFixed(d)));
  const area = n(v.footprint, 1);
  // Load-bearing walls: only a trench along the walls, no grade beams (combined round).
  if (id === 'earthwork' && v.strip) {
    return t(`দেয়ালের নিচে ${n(v.strip.length, 1)} মিটার লম্বা নালা, ফুটিংয়ের গভীরতা পর্যন্ত (লিন কংক্রিটসহ)।`,
      `A trench ${n(v.strip.length, 1)} m long under the walls, down to the footing's depth (with the lean concrete).`);
  }
  if (id === 'earthwork' && v.footprint > 0) {
    return t(`ভবনের নিচে ${area} বর্গমিটার, গড়ে ${n(quantity / v.footprint)} মিটার গভীর: ভিত, গ্রেড বিম ও মেঝের নিচের স্তরের জন্য।`,
      `${area} m² under the building, on average ${n(quantity / v.footprint)} m deep: for the foundation, the grade beams and the layers under the floor.`);
  }
  if (id === 'filling' && v.footprint > 0) {
    return t(`মেঝে ${n(Number(i.fillDepth))} মিটার উঁচু; স্ল্যাব, লিন কংক্রিট ও সোলিং বাদে প্রায় ${n(quantity / v.footprint)} মিটার বালি, ${area} বর্গমিটারে। জমি আগেই উঁচু হলে লাগে না।`,
      `The floor is raised ${n(Number(i.fillDepth))} m; less the slab, lean concrete and soling, about ${n(quantity / v.footprint)} m of sand over ${area} m². Not needed if the land is already high enough.`);
  }
  if (id === 'roof') {
    return t(`ছাদের আয়তন, এক তলার সমান (${area} বর্গমিটার)। বৃষ্টির পানি চুঁইয়ে পড়া ঠেকাতে সাধারণত করা হয়; পরে তলা বাড়ানোর পরিকল্পনা থাকলে বাদ দেওয়া যায়।`,
      `The roof area, the same as one floor (${area} m²). Usually done so rain does not leak through; it can be left out if more floors will be added later.`);
  }
  return null;
}

/**
 * The switches as they were for this estimate, on and off, so the printed estimate says what is and is not counted
 * (combined round, phase 5 item 6, 2026-12-21). `i` is the estimate's worked-out inputs; a simple job leaves out the
 * big-building services it never has.
 */
export function switchList(i: Inputs): { on: Text[]; off: Text[] } {
  const simple = isSimple(i);
  const rows: [Text, boolean, boolean?][] = [
    [t('পাইলিং', 'Piling'), Number(i.pileCount) > 0],
    [t('সিঁড়ি', 'Stairs'), stairFlights(i) > 0],
    [t('ছাদে ওঠার সিঁড়ি', 'Stair to the roof'), isOn(i, 'withRoofStair')],
    [t('মাটি কাটা', 'Excavation'), isOn(i, 'withEarthwork')],
    [t('বালি ভরাট', 'Sand filling'), isOn(i, 'withFilling')],
    [t('ডিপিসি', 'DPC'), isOn(i, 'withDpc')],
    [t('শাটারিং', 'Shuttering'), isOn(i, 'withShuttering')],
    [t('দরজা-জানালা', 'Doors and windows'), isOn(i, 'withDoors')],
    [t('টাইলস', 'Tiles'), isOn(i, 'withTiles')],
    [t('রং', 'Paint'), isOn(i, 'withPaint')],
    [t('বিদ্যুতের কাজ', 'Electrical work'), isOn(i, 'withElectrical')],
    [t('পানি ও স্যানিটারি', 'Water and sanitary'), isOn(i, 'withWater')],
    [t('ছাদের পানিরোধী কাজ', 'Roof waterproofing'), isOn(i, 'withRoof')],
    [t('পানির ট্যাংক', 'Water tanks'), isOn(i, 'withWaterTank'), simple],
    [t('সেপটিক ট্যাংক', 'Septic tank'), isOn(i, 'withSeptic'), simple],
    [t('সীমানা দেয়াল', 'Boundary wall'), isOn(i, 'withBoundary')],
    [t('কাটা মাটি সরানো', 'Carting away soil'), isOn(i, 'withCarting')],
    [t('লিফট', 'Lift'), hasLift(i), simple],
    [t('জেনারেটর', 'Generator'), hasGenerator(i), simple],
    [t('বিদ্যুৎ সাবস্টেশন', 'Substation'), hasSubstation(i), simple],
    [t('অগ্নিনির্বাপণ', 'Fire fighting'), hasFire(i), simple],
  ];
  const shown = rows.filter(([, on, hide]) => on || !hide);
  return { on: shown.filter(([, on]) => on).map(([x]) => x), off: shown.filter(([, on]) => !on).map(([x]) => x) };
}

export function otherWorks(i: Inputs, v: Volumes) {
  const q = workQuantities(i, v);
  const rows: WorkRow[] = workIds.map((id) => {
    const w = WORKS[id];
    // A tin roof on a wood frame has its own rate.
    const rate = Number(i[id === 'tinRoof' && i.tinFrame === 'wood' ? 'rateTinWood' : w.rate] ?? 0) || 0;
    const basis = q[id] > 0 && rate > 0 ? basisOf(id, i, v, q[id]) : null;
    return { id, name: w.name, quantity: q[id], unit: w.unit, rate, cost: q[id] * rate, interior: w.interior, ...(basis ? { basis } : {}) };
  }).filter((r) => r.quantity > 0 && r.rate > 0);
  const total = rows.reduce((a, r) => a + r.cost, 0);
  const simple = isSimple(i);
  // What the user switched off, for the list of what the cost leaves out.
  const off: Text[] = [
    // A lift is only listed as left out where the rules ask for one.
    ...(!hasLift(i) && (i.buildingFloors ?? i.floors) >= LIFT_FLOORS ? [t('লিফট', 'Lift')] : []),
    // A small simple job does not list the big-building services it never has (phase 4).
    ...(i.withGenerator === 'no' && !simple ? [t('জেনারেটর', 'Generator')] : []),
    ...(!isOn(i, 'withElectrical') ? [t('বিদ্যুতের কাজ', 'Electrical work')] : []),
    ...(!isOn(i, 'withWater') ? [t('পানি ও স্যানিটারি লাইন (পাইপ, ফিটিংস)', 'Water and sanitary lines (pipes, fittings)')] : []),
    ...(!isOn(i, 'withWaterTank') && !simple ? [t('পানির ট্যাংক', 'Water tanks')] : []),
    ...(!isOn(i, 'withSeptic') && !simple ? [t('সেপটিক ট্যাংক', 'Septic tank')] : []),
    ...(!isOn(i, 'withPaint') ? [t('রং', 'Paint')] : []),
    ...(!isOn(i, 'withDoors') ? [t('দরজা-জানালা', 'Doors and windows')] : []),
    ...(!isOn(i, 'withTiles') ? [t('টাইলস (মেঝে সাধারণ সিমেন্টের ধরা হয়েছে)', 'Tiles (the floors are priced as plain cement)')] : []),
    ...(!isOn(i, 'withBoundary') ? [t('সীমানা দেয়াল', 'Boundary wall')] : []),
    ...(!isOn(i, 'withEarthwork') ? [t('ভিতের মাটি কাটা', 'Excavation for the foundation')] : []),
    // With the floor raised more than 0.15 m, the note says how much (combined round: sand filling is off by default).
    ...(!isOn(i, 'withFilling') ? [Number(i.fillDepth) > FILL_NOTE_M
      ? t(`নিচতলার মেঝের নিচে বালি ভরাট (মেঝে ${Number(i.fillDepth)} মিটার উঁচু ধরা; জমি নিচু হলে "বালি ভরাট" চালু করুন)`, `Sand filling under the ground floor (the floor is raised ${Number(i.fillDepth)} m; switch on "Sand filling" if the land is low)`)
      : t('নিচতলার মেঝের নিচে বালি ভরাট', 'Sand filling under the ground floor')] : []),
    ...(i.withStair === 'no' && (i.buildingFloors ?? i.floors) >= STAIR_FLOORS ? [t('সিঁড়ি', 'Stairs')] : []),
    ...(!isOn(i, 'withRoofStair') ? [t('ছাদে ওঠার সিঁড়ি', 'Stair to the roof')] : []),
    ...(!hasSubstation(i) && (i.buildingFloors ?? i.floors) >= SERVICES_FLOORS ? [t('বিদ্যুৎ সাবস্টেশন', 'Electric substation')] : []),
    ...(!isOn(i, 'withShuttering') ? [t('শাটারিং', 'Shuttering')] : []),
    ...(!isOn(i, 'withRoof') ? [t('ছাদের পানিরোধী কাজ', 'Roof waterproofing')] : []),
    ...(!isOn(i, 'withCarting') ? [t('কাটা মাটি সরানো', 'Carting away dug soil')] : []),
    ...(i.pileCount > 0 && !isOn(i, 'withPileHead') ? [t('পাইলের মাথা ভাঙা', 'Breaking the pile heads')] : []),
    ...(i.pileCount > 0 && !isOn(i, 'withIntegrity') ? [t('পাইল ইন্টিগ্রিটি টেস্ট', 'Pile integrity tests')] : []),
  ];
  const has = (id: WorkId) => rows.some((r) => r.id === id);
  return { rows, total, off, simple, interior: rows.filter((r) => r.interior).reduce((a, r) => a + r.cost, 0),
    /** Boundary wall is left out because the plot size is not known. */
    noPlot: !i.noGround && landSqft(i) === null && isOn(i, 'withBoundary') && (Number(i.rateBoundary) || 0) > 0,
    /** Which of the usual left-out items are priced here, so the list of what is not included can drop them. */
    has: { substation: has('substation'), fire: has('fire'), fees: has('fees') } };
}
