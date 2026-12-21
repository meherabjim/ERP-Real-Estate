/**
 * Parts of the printed estimate worked out from numbers the estimate already has: the timeline of the work, the money
 * needed at each step, the bill of quantities floor by floor, and the steel by bar size with the other main materials.
 * [VERIFY with the engineer and the contractor: the real schedule and payments follow the contract.]
 */
import { materialsByPart, shareOut, steelBySize, STEEL_SIZES, type PartId } from './boq';
import { MATERIAL_IDS, workingToCalendarDays, type Inputs, type MaterialId, type Result, type TaskId } from './calc';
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
/** A small load-bearing job's steps have their own names (combined round): no grade beams, frame or columns. */
const LOAD_BEARING_PHASES: Partial<Record<PhaseId, Text>> = {
  foundation: t('ফাউন্ডেশন (নালা কাটা, ইটের ফুটিং, ডিপিসি, মেঝে)', 'Foundation (trench, brick footing, DPC, floor)'),
  brickPlaster: t('ইটের দেয়াল', 'Brick walls'),
  frame: t('ব্যান্ড, লিন্টেল ও ছাদ ঢালাই, কিউরিংসহ', 'Band, lintels and roof cast, with curing'),
  finishes: t('প্লাস্টার, মেঝে ও ফিনিশিং', 'Plaster, floors and finishes'),
};
export const phaseName = (id: PhaseId, r: Result): Text => (r.volumes.strip ? LOAD_BEARING_PHASES[id] : null) ?? PHASE_NAMES[id];

/**
 * One step of the work: its days of work (the days of its tasks in the work table, so the two tables agree), and the
 * working days from the start on which it starts and ends. The steps overlap floor by floor, so their days add up to
 * more than the time from start to finish. `months` is from its start to its end.
 */
export interface Phase { id: Exclude<PhaseId, 'fees'>; days: number; start: number; end: number; months: number }

/** Working days to months, with one weekly day off (calc.ts workingToCalendarDays), to 1 decimal. */
export const monthsOf = (days: number) => Math.round((workingToCalendarDays(days) / 30) * 10) / 10;

/**
 * The steps of the work from the schedule (calc.ts calculateLabour, floor by floor), 2026-12-21: each step's days are
 * the days of work of its tasks, as in the work table:
 * - piling: the piling days;
 * - foundation and frame: the concrete days, split by the foundation's share of the concrete (caps and grade beams),
 *   as the floor-by-floor schedule does (calc.ts floorByFloor);
 * - brickwork and plaster: the two together; finishes: the tiles;
 * - plumbing, electrical and lift work: alongside the plaster, taken as half the tile days [VERIFY with the contractor].
 * Every step is listed, also with 0 days; the report and the owner guide leave those out.
 */
export function timeline(i: Inputs, r: Result): Phase[] {
  const days = (task: string) => r.labour.rows.find((x) => x.task === task)?.days ?? 0;
  const span = (task: keyof typeof r.labour.spans) => r.labour.spans[task] ?? null;
  // A small load-bearing job goes one step after another (calc.ts loadBearingLabour): the foundation is the digging and
  // the brick footing, the frame is the band and roof with its curing, then the walls' plaster and the floors.
  if (r.volumes.strip) {
    const phase = (id: Phase['id'], tasks: TaskId[]): Phase | null => {
      const s = tasks.map((t) => span(t)).filter((x): x is { start: number; end: number } => Boolean(x));
      if (!s.length) return null;
      const start = Math.min(...s.map((x) => x.start)); const end = Math.max(...s.map((x) => x.end));
      return { id, days: tasks.reduce((a, t) => a + days(t), 0), start, end, months: monthsOf(end - start) };
    };
    return [phase('foundation', ['earth', 'footing']), phase('brickPlaster', ['brick']), phase('frame', ['concrete', 'curing']),
      phase('finishes', ['plaster', 'tile'])].filter((x): x is Phase => x !== null);
  }
  const v = r.volumes;
  const concreteM3 = v.concreteTotal - v.concrete.pile;
  const share = concreteM3 > 0 ? Math.min(1, Math.max(0, (v.concrete.cap + v.concrete.gradeBeam) / concreteM3)) : 0;
  const concrete = days('concrete');
  const foundation = Math.round(concrete * share);
  const frame = concrete - foundation;
  const c = span('concrete');
  const foundationEnd = c ? c.start + foundation : 0;
  const brick = span('brick'); const plaster = span('plaster'); const tile = span('tile');
  const wall = brick || plaster ? { start: Math.min(brick?.start ?? Infinity, plaster?.start ?? Infinity), end: Math.max(brick?.end ?? 0, plaster?.end ?? 0) } : null;
  const services = Math.round(days('tile') / 2);
  const along = plaster ?? brick;
  const out: [Phase['id'], number, { start: number; end: number } | null][] = [
    ...(Number(i.pileCount) > 0 || days('piling') > 0 ? [['piling', days('piling'), span('piling')]] as [Phase['id'], number, { start: number; end: number } | null][] : []),
    ['foundation', foundation, c ? { start: c.start, end: foundationEnd } : null],
    ['frame', frame, c ? { start: foundationEnd, end: c.end } : null],
    ['brickPlaster', days('brick') + days('plaster'), wall],
    ['services', services, along && services > 0 ? { start: along.start, end: Math.min(along.end, along.start + Math.max(services, along.end - along.start)) } : null],
    ['finishes', days('tile'), tile],
  ];
  const day = (x: number) => Math.round(x);
  return out.map(([id, d, s]) => {
    const start = s ? day(s.start) : 0;
    const end = s ? day(s.end) : start + d;
    return { id, days: d, start, end, months: monthsOf(Math.max(0, end - start)) };
  });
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
  boundary: 'brickPlaster', septic: 'services', water: 'services', plumbing: 'services', electrical: 'services', points: 'services', dpc: 'foundation', tinRoof: 'frame', shutter: 'finishes', lift: 'services',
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
    const phase = r.volumes.strip && part.id === 'plaster' ? 'finishes' : PART_PHASE[part.id]; // load-bearing: plaster after the roof's curing
    mat[phase] += part.cost;
    other[phase] += part.cost * (pct(PART_LABOUR[part.id]) / 100);
  }
  for (const w of r.cost.works.rows) {
    const phase = WORK_PHASE[w.id];
    if (phase) other[phase] += w.cost;
  }
  // The piles' concrete and rod are materials (2026-12-21); their labour, the piling work, pile heads and tests are not.
  mat.piling += r.cost.pileMaterials;
  other.piling += r.cost.piles - r.cost.pileMaterials;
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

/**
 * Each floor's share of the column concrete and of the column steel, from that floor's own column size (design round
 * 6.2, 2026-12-20): smaller columns higher up take less of both; the starter bars go to the ground floor. Equal shares
 * when the columns have no bar detail.
 */
export function columnFloorWeights(i: Inputs, r: Result): { concrete: number[]; steel: number[] } {
  const floors = Math.max(1, Math.round(Number(i.floors) || 1));
  const equal = Array.from({ length: floors }, () => 1 / floors);
  const col = r.quantities.foundation.column;
  if (!col || !col.stages.length) return { concrete: equal, steel: equal };
  const concrete: number[] = [];
  const steel: number[] = [];
  for (const s of col.stages) for (let k = 0; k < s.floors; k += 1) { concrete.push(s.width * s.depth); steel.push(s.kgPerFloor); }
  if (concrete.length !== floors) return { concrete: equal, steel: equal };
  steel[0] += col.bars.filter((b) => b.role === 'starter').reduce((a, b) => a + b.kg, 0);
  const norm = (xs: number[]) => { const all = xs.reduce((a, b) => a + b, 0); return all > 0 ? xs.map((x) => x / all) : equal; };
  return { concrete: norm(concrete), steel: norm(steel) };
}

/** A floor's part (k from 1) of the columns' materials: the steel by its steel share, the rest by its concrete share. */
export function columnPart(amounts: Record<MaterialId, number>, w: { concrete: number[]; steel: number[] }, k: number): Record<MaterialId, number> {
  return Object.fromEntries(MATERIAL_IDS.map((m) => [m, (amounts[m] ?? 0) * (m === 'steel' ? w.steel[k - 1] : w.concrete[k - 1])])) as Record<MaterialId, number>;
}

/** Materials shown in the floor-by-floor bill of quantities. */
export const BOQ_MATERIALS = ['cement', 'sand', 'stone', 'steel', 'bricks'] as const;
export interface BoqRow { id: string; name: Text; amounts: Record<MaterialId, number>; cost: number }

/**
 * The bill of quantities floor by floor, from boq.ts materialsByPart: the foundation (piles, caps or footings, grade
 * beams and the ground floor slab), each floor (the columns by that floor's column size, the rest of the frame and tiles
 * shared equally, the walls and plaster by each floor's brickwork),
 * and the roof (the parapet's share of the walls). Materials with waste and their cost at the estimate's rates; the
 * labour and other work are in the cost section. The walls and their plaster are shared by each floor's own brickwork,
 * so a ground floor used differently (parking, a house, other flats) gets its own (2026-12-21). The columns' concrete and
 * steel follow each floor's own column size (columnFloorWeights, design round 6.2); beams, slabs, stairs, core walls and
 * tiles are an equal share a floor.
 */
export function floorBoq(i: Inputs, r: Result): BoqRow[] {
  const parts = materialsByPart(i, r);
  const floors = Math.max(1, Math.round(Number(i.floors) || 1));
  const zero = () => Object.fromEntries(MATERIAL_IDS.map((k) => [k, 0])) as Record<MaterialId, number>;
  const foundation = zero();
  const roof = zero();
  const common = zero();
  let columns: Record<MaterialId, number> | null = null;
  const cw = columnFloorWeights(i, r);
  const walls = zero();
  const v = r.volumes;
  const parapetShare = v.wall + v.parapet > 0 ? v.parapet / (v.wall + v.parapet) : 0;
  const add = (to: Record<MaterialId, number>, from: Record<MaterialId, number>, w: number) => { for (const k of MATERIAL_IDS) to[k] += (from[k] ?? 0) * w; };
  for (const p of parts) {
    if (PART_PHASE[p.id] === 'piling' || PART_PHASE[p.id] === 'foundation') add(foundation, p.amounts, 1);
    else if (p.id === 'wall') { add(roof, p.amounts, parapetShare); add(walls, p.amounts, 1 - parapetShare); }
    else if (p.id === 'plaster') add(walls, p.amounts, 1);
    else if (p.id === 'column') columns = p.amounts;
    else add(common, p.amounts, 1 / floors);
  }
  // Each floor's share of the walls and plaster: by its brickwork (calc.ts storeyWalls).
  const sw = v.storeyWalls;
  const groundOwn = sw.ground !== null && floors >= 1;
  const all = groundOwn ? sw.typical * (floors - 1) + (sw.ground as number) : sw.typical * floors;
  const shareOf = (k: number) => (all > 0 ? (k === 1 && groundOwn ? (sw.ground as number) : sw.typical) / all : 1 / floors);
  const rates = r.cost.rates;
  const costOf = (a: Record<MaterialId, number>) => MATERIAL_IDS.reduce((s, k) => s + a[k] * rates[k], 0);
  const rows: BoqRow[] = [{ id: 'foundation', name: t('ফাউন্ডেশন', 'Foundation'), amounts: foundation, cost: costOf(foundation) }];
  for (let k = 1; k <= floors; k += 1) {
    const floor = zero();
    add(floor, common, 1);
    add(floor, walls, shareOf(k));
    if (columns) add(floor, columnPart(columns, cw, k), 1);
    const parking = k === 1 && v.ground?.use === 'parking';
    const name = k === 1
      ? parking ? t('নিচতলা (পার্কিং)', 'Ground floor (parking)') : t('নিচতলা', 'Ground floor')
      : t(`${k - 1} তলা (নিচতলার ওপরে)`, `Floor ${k - 1} above the ground floor`);
    rows.push({ id: `floor-${k}`, name, amounts: floor, cost: costOf(floor) });
  }
  if (Object.values(roof).some((x) => x > 0)) rows.push({ id: 'roof', name: t('ছাদ (প্যারাপেট)', 'Roof (parapet)'), amounts: roof, cost: costOf(roof) });
  // The rows add up to the totals bought, to the bag, brick and taka (combined round, phase 3 item 9): cement and bricks
  // are bought whole, so their rounding is shared out over the rows (boq.ts shareOut), and so is the money.
  for (const k of MATERIAL_IDS) {
    const step = k === 'cement' || k === 'bricks' ? 1 : 0.01;
    const shared = shareOut(rows.map((x) => x.amounts[k]), r.quantities.total[k], step);
    rows.forEach((x, n) => { x.amounts[k] = shared[n]; });
  }
  const money = shareOut(rows.map((x) => costOf(x.amounts)), MATERIAL_IDS.reduce((s, k) => s + r.cost.byMaterial[k], 0), 1);
  rows.forEach((x, n) => { x.cost = money[n]; });
  return rows;
}

/** Steel by bar size (8 to 25 mm, and any other) in kg with waste, from boq.ts steelBySize, adding up to the total. */
export function rodByDia(i: Inputs, r: Result): { mm: number | null; kg: number }[] {
  const by = steelBySize(i, r);
  return [...STEEL_SIZES.map((mm) => ({ mm: mm as number | null, kg: by[`steel_${mm}`] ?? 0 })), { mm: null, kg: by.steel ?? 0 }].filter((x) => x.kg > 0);
}
