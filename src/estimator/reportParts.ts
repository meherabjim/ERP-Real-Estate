/**
 * Parts of the printed estimate worked out from numbers the estimate already has: the timeline of the work, the money
 * needed at each step, the bill of quantities floor by floor, and the steel by bar size with the other main materials.
 * [VERIFY with the engineer and the contractor: the real schedule and payments follow the contract.]
 */
import { materialsByPart, shareOut, steelBySize, STEEL_SIZES, type PartId } from './boq';
import { MATERIAL_IDS, workingToCalendarDays, type Inputs, type MaterialId, type Result } from './calc';
import type { Text } from './fields';
import type { WorkId } from './works';

const t = (bn: string, en: string): Text => ({ bn, en });

export type PhaseId = 'fees' | 'piling' | 'foundation' | 'frame' | 'brickPlaster' | 'services' | 'finishes';
export const PHASE_NAMES: Record<PhaseId, Text> = {
  fees: t('নকশা, অনুমোদন ও ফি (কাজের আগে)', 'Design, approval and fees (before the work)'),
  piling: t('পাইলিং', 'Piling'),
  foundation: t('ফাউন্ডেশন (ক্যাপ বা ফুটিং, গ্রেড বিম, নিচতলার মেঝে)', 'Foundation (caps or footings, grade beams, ground floor)'),
  frame: t('কাঠামো, তলা ধরে ধরে', 'Frame, floor by floor'),
  brickPlaster: t('ইটের গাঁথনি ও প্লাস্টার', 'Brickwork and plaster'),
  services: t('পানি, স্যানিটারি, বিদ্যুৎ ও লিফট', 'Plumbing, electrical and lift'),
  finishes: t('ফিনিশিং (টাইলস, রং, দরজা-জানালা, ছাদ)', 'Finishes (tiles, paint, doors and windows, roof)'),
};

export interface Phase { id: Exclude<PhaseId, 'fees'>; days: number; months: number }

/** Working days to months, with one weekly day off (calc.ts workingToCalendarDays), to 1 decimal. */
export const monthsOf = (days: number) => Math.round((workingToCalendarDays(days) / 30) * 10) / 10;

/**
 * The time from start to finish (r.labour.elapsedDays) in steps, in working days, adding up to it exactly:
 * - piling: the piling days;
 * - foundation and frame: the concrete days, split by the foundation's share of the concrete (caps and grade beams),
 *   as the floor-by-floor schedule does (calc.ts floorByFloor);
 * - the rest of the time after the frame, split by the days of brickwork with plaster, and of tiles; the plumbing,
 *   electrical and lift work goes on alongside, taken as half the tile days [VERIFY with the contractor].
 */
export function timeline(i: Inputs, r: Result): Phase[] {
  const days = (task: string) => r.labour.rows.find((x) => x.task === task)?.days ?? 0;
  const total = r.labour.elapsedDays;
  const v = r.volumes;
  const concreteM3 = v.concreteTotal - v.concrete.pile;
  const share = concreteM3 > 0 ? Math.min(1, Math.max(0, (v.concrete.cap + v.concrete.gradeBeam) / concreteM3)) : 0;
  const piling = Math.min(total, days('piling'));
  const concrete = Math.min(total - piling, days('concrete'));
  const foundation = Math.round(concrete * share);
  const frame = concrete - foundation;
  const rest = Math.max(0, total - piling - concrete);
  const weights = [days('brick') + days('plaster'), days('tile') / 2, days('tile')];
  const split = weights.some((w) => w > 0) ? shareOut(weights.map((w) => (w / weights.reduce((a, b) => a + b, 0)) * rest), rest, 1) : [rest, 0, 0];
  const out: [Phase['id'], number][] = [
    ...(Number(i.pileCount) > 0 || piling > 0 ? [['piling', piling]] as [Phase['id'], number][] : []),
    ['foundation', foundation], ['frame', frame], ['brickPlaster', split[0]], ['services', split[1]], ['finishes', split[2]],
  ];
  return out.map(([id, d]) => ({ id, days: d, months: monthsOf(d) }));
}

/** Which step each part's materials belong to. */
const PART_PHASE: Record<PartId, PhaseId> = {
  pile: 'piling', cap: 'foundation', strip: 'foundation', gradeBeam: 'foundation', groundSlab: 'foundation',
  column: 'frame', beam: 'frame', slab: 'frame', stair: 'frame', liftWall: 'frame', band: 'frame',
  wall: 'brickPlaster', plaster: 'brickPlaster', tile: 'finishes',
};
/** Which step each other work belongs to. The pile works are inside the pile cost (r.cost.piles). */
const WORK_PHASE: Record<WorkId, PhaseId | null> = {
  fees: 'fees', pileHead: null, integrity: null, loadTest: null, contingency: 'piling',
  earthwork: 'foundation', filling: 'foundation', carting: 'foundation', shuttering: 'frame',
  boundary: 'brickPlaster', septic: 'services', water: 'services', plumbing: 'services', electrical: 'services', lift: 'services',
  generator: 'services', substation: 'services', fire: 'services', paint: 'finishes', doors: 'finishes', roof: 'finishes',
};
/** The labour rate that goes with each part's materials (calc.ts calculateCost). */
const PART_LABOUR: Record<PartId, string> = {
  pile: '', cap: 'labourConcrete', strip: 'labourBrick', gradeBeam: 'labourConcrete', groundSlab: 'labourConcrete',
  column: 'labourConcrete', beam: 'labourConcrete', slab: 'labourConcrete', stair: 'labourConcrete', liftWall: 'labourConcrete', band: 'labourConcrete',
  wall: 'labourBrick', plaster: 'labourPlaster', tile: 'labourTile',
};

export interface Payment { id: PhaseId; materials: number; other: number; total: number; pct: number }

/**
 * The total split by the steps of the work, in the order the money is needed: each step's materials (with waste) and
 * its labour and other work. The piles are r.cost.piles (materials, labour, the piling rate, pile heads and tests).
 * What the parts do not place exactly (rounding, labour already in the piling rate) is spread by each step's share, so
 * the rows add up to the total, to the taka.
 */
export function paymentPlan(i: Inputs, r: Result): Payment[] {
  const order: PhaseId[] = ['fees', 'piling', 'foundation', 'frame', 'brickPlaster', 'services', 'finishes'];
  const mat = Object.fromEntries(order.map((p) => [p, 0])) as Record<PhaseId, number>;
  const other = Object.fromEntries(order.map((p) => [p, 0])) as Record<PhaseId, number>;
  const pct = (key: string) => Number(i[key] ?? i.labourPct ?? 0) || 0;
  for (const part of materialsByPart(i, r)) {
    if (part.id === 'pile') continue;
    const phase = PART_PHASE[part.id];
    mat[phase] += part.cost;
    other[phase] += part.cost * (pct(PART_LABOUR[part.id]) / 100);
  }
  for (const w of r.cost.works.rows) {
    const phase = WORK_PHASE[w.id];
    if (phase) other[phase] += w.cost;
  }
  other.piling += r.cost.piles;
  const raw = order.map((p) => mat[p] + other[p]);
  const sum = raw.reduce((a, b) => a + b, 0);
  const total = r.cost.total;
  const scale = sum > 0 ? total / sum : 0;
  const money = shareOut(raw.map((x) => x * scale), Math.round(total), 1);
  return order.map((id, k) => {
    const m = Math.min(money[k], Math.round(mat[id] * scale));
    return { id, materials: m, other: money[k] - m, total: money[k], pct: total > 0 ? (money[k] / total) * 100 : 0 };
  }).filter((x) => x.total > 0);
}

/** Materials shown in the floor-by-floor bill of quantities. */
export const BOQ_MATERIALS = ['cement', 'sand', 'stone', 'steel', 'bricks'] as const;
export interface BoqRow { id: string; name: Text; amounts: Record<MaterialId, number>; cost: number }

/**
 * The bill of quantities floor by floor, from boq.ts materialsByPart: the foundation (piles, caps or footings, grade
 * beams and the ground floor slab), each floor (the frame, walls, plaster and tiles shared equally between the floors),
 * and the roof (the parapet's share of the walls). Materials with waste and their cost at the estimate's rates; the
 * labour and other work are in the cost section. An equal share a floor is a simplification [VERIFY with the engineer:
 * a parking ground floor has fewer walls and tiles, and the columns get smaller higher up].
 */
export function floorBoq(i: Inputs, r: Result): BoqRow[] {
  const parts = materialsByPart(i, r);
  const floors = Math.max(1, Math.round(Number(i.floors) || 1));
  const zero = () => Object.fromEntries(MATERIAL_IDS.map((k) => [k, 0])) as Record<MaterialId, number>;
  const foundation = zero();
  const floor = zero();
  const roof = zero();
  const v = r.volumes;
  const parapetShare = v.wall + v.parapet > 0 ? v.parapet / (v.wall + v.parapet) : 0;
  const add = (to: Record<MaterialId, number>, from: Record<MaterialId, number>, w: number) => { for (const k of MATERIAL_IDS) to[k] += (from[k] ?? 0) * w; };
  for (const p of parts) {
    if (PART_PHASE[p.id] === 'piling' || PART_PHASE[p.id] === 'foundation') add(foundation, p.amounts, 1);
    else if (p.id === 'wall') { add(roof, p.amounts, parapetShare); add(floor, p.amounts, (1 - parapetShare) / floors); }
    else add(floor, p.amounts, 1 / floors);
  }
  const rates = r.cost.rates;
  const costOf = (a: Record<MaterialId, number>) => MATERIAL_IDS.reduce((s, k) => s + a[k] * rates[k], 0);
  const rows: BoqRow[] = [{ id: 'foundation', name: t('ফাউন্ডেশন', 'Foundation'), amounts: foundation, cost: costOf(foundation) }];
  for (let k = 1; k <= floors; k += 1) {
    rows.push({ id: `floor-${k}`, name: k === 1 ? t('নিচতলা', 'Ground floor') : t(`${k - 1} তলা (নিচতলার ওপরে)`, `Floor ${k - 1} above the ground floor`), amounts: floor, cost: costOf(floor) });
  }
  if (Object.values(roof).some((x) => x > 0)) rows.push({ id: 'roof', name: t('ছাদ (প্যারাপেট)', 'Roof (parapet)'), amounts: roof, cost: costOf(roof) });
  return rows;
}

/** Steel by bar size (8 to 25 mm, and any other) in kg with waste, from boq.ts steelBySize, adding up to the total. */
export function rodByDia(i: Inputs, r: Result): { mm: number | null; kg: number }[] {
  const by = steelBySize(i, r);
  return [...STEEL_SIZES.map((mm) => ({ mm: mm as number | null, kg: by[`steel_${mm}`] ?? 0 })), { mm: null, kg: by.steel ?? 0 }].filter((x) => x.kg > 0);
}
