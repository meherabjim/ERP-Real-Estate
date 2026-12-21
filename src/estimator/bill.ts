/**
 * The bill of quantities (phase 5 of the full round): numbered items with a description, unit, quantity, rate and
 * amount, grouped by floor with a subtotal for each and a grand total equal to the estimate's total. Each item has its
 * measurement sheet, the waste included in it, and its split into materials and labour.
 *
 * It only arranges the estimate's own numbers: the materials and their cost come from boq.ts materialsByPart, the floor
 * shares are the ones of reportParts.ts floorBoq, the labour follows calc.ts calculateCost (each task's own percentage),
 * and the other work is calc.ts's own list. The rates are the estimate's; nothing here changes a rate. What the parts do
 * not cover (cement rounded up to whole bags, bricks to whole bricks, and the labour on that) is its own item, so the
 * bill adds up to the estimate's total to the taka.
 */
import { materialsByPart, type PartId, type PartRow } from './boq';
import { columnFloorWeights, columnPart, floorBoq } from './reportParts';
import { columnStages } from './piling';
import { stairFlights, type WorkId } from './works';
import { gradeBeamSize, LINTEL, MATERIAL_IDS, PARAPET, pileVolume, STRIP, wasteOf, type Inputs, type MaterialId, type Result } from './calc';
import type { Text } from './fields';

const t = (bn: string, en: string): Text => ({ bn, en });

/** One line of a measurement sheet: number × length × breadth × depth (the sizes not used are null), and its quantity. */
export interface MeasureLine { text: Text; nos: number | null; l: number | null; b: number | null; d: number | null; qty: number }
/** How an item's quantity was measured: the lines for the whole building, and this item's share of them. */
export interface MeasureSheet { lines: MeasureLine[]; building: number; share: number; shareText: Text | null }

export type BillPart = PartId | WorkId | 'boring' | 'balance';
export interface BillItem {
  /** Item number, such as "2.3": the section, then the item. */
  no: string;
  /** Stays the same between versions of an estimate, for comparing them. */
  key: string;
  part: BillPart;
  description: Text;
  /** What the work is, for the whole building. */
  detail: Text | null;
  unit: string;
  qty: number;
  rate: number;
  amount: number;
  /** Materials and labour; null for work priced as finished work (other work, the piling contractor's boring). */
  material: number | null;
  labour: number | null;
  /** The waste allowance included in the materials, in taka, and as a share of the materials without waste. */
  wastage: number;
  wastePct: number;
  /** The PWD schedule of rates code, once the owner fills in PWD_SOR. */
  sor: string | null;
  measure: MeasureSheet;
}
export interface BillSection { id: string; name: Text; items: BillItem[]; subtotal: number }
export interface Bill { sections: BillSection[]; total: number }

/**
 * The PWD (Public Works Department) schedule of rates code for each kind of item. Empty on purpose: the codes must be
 * taken from the current PWD schedule by the owner or the engineer, not guessed [VERIFY: fill in from the PWD SoR].
 */
export const PWD_SOR: Partial<Record<BillPart, string>> = {};

/** The labour task of each part (calc.ts calculateCost labourByTask). */
const TASK: Record<PartId, 'concrete' | 'brick' | 'plaster' | 'tile'> = {
  pile: 'concrete', cap: 'concrete', strip: 'brick', gradeBeam: 'concrete', groundSlab: 'concrete', column: 'concrete',
  beam: 'concrete', slab: 'concrete', stair: 'concrete', liftWall: 'concrete', band: 'concrete', wall: 'brick',
  plaster: 'plaster', tile: 'tile',
};

const FOUNDATION_PARTS: PartId[] = ['pile', 'cap', 'strip', 'gradeBeam', 'groundSlab'];

const line = (text: Text, nos: number | null, l: number | null, b: number | null, d: number | null, qty?: number): MeasureLine =>
  ({ text, nos, l, b, d, qty: qty ?? [nos, l, b, d].reduce<number>((a, x) => a * (x ?? 1), 1) });

/** The unit and the whole building's quantity of each part, with the measurement lines that add up to it. */
function measureOf(i: Inputs, r: Result, id: PartId): { unit: string; lines: MeasureLine[] } {
  const v = r.volumes;
  const q = r.quantities;
  const c = v.concrete;
  // Lines whose product differs from the quantity (overlaps, extra concrete, openings) get a balancing line.
  const rest = (lines: MeasureLine[], qty: number, why: Text): MeasureLine[] => {
    const sum = lines.reduce((a, x) => a + x.qty, 0);
    return Math.abs(qty - sum) > 1e-6 ? [...lines, line(why, null, null, null, null, qty - sum)] : lines;
  };
  const m3 = (lines: MeasureLine[], qty: number, why: Text) => ({ unit: 'm³', lines: rest(lines, qty, why) });
  switch (id) {
    case 'pile':
      return m3([line(t('পাইল (নকশার মাপে)', 'Piles (design size)'), i.pileCount, i.pileLength, null, null, pileVolume(i.pileCount, i.pileDia, i.pileLength, i.pileShape))],
        q.pileMix, t('বাড়তি ঢালাই (পাইলের মাথা ও গর্তের বাড়তি)', 'Extra concrete (pile head and wider bore)'));
    case 'cap':
      return m3([line(t('ক্যাপ বা ফুটিং, ফাউন্ডেশনের নকশা থেকে', 'Caps or footings, from the foundation design'), null, null, null, null, c.cap)], c.cap, t('', ''));
    case 'strip':
      return m3([line(t('দেয়ালের নিচে ইটের ফুটিং', 'Brick footing under the walls'), 1, v.strip?.length ?? 0, null, null, v.strip?.brick ?? 0)], v.strip?.brick ?? 0, t('', ''));
    case 'gradeBeam': {
      const gb = gradeBeamSize(i);
      return m3([line(t('গ্রেড বিম', 'Grade beams'), 1, gb.length, gb.width, gb.depth)], c.gradeBeam, t('', ''));
    }
    case 'groundSlab':
      return { unit: 'm²', lines: [line(t('নিচতলার মেঝে', 'Ground floor'), 1, null, null, null, v.footprint)] };
    case 'column':
      return m3(columnStages(i).map((s) => line(t(`কলাম ${Math.round(s.width * 1000)} × ${Math.round(s.depth * 1000)} মিমি, ${s.floors} তলা`, `Columns ${Math.round(s.width * 1000)} × ${Math.round(s.depth * 1000)} mm, ${s.floors} floor${s.floors === 1 ? '' : 's'}`),
        i.columnCount * s.floors, s.width, s.depth, i.columnHeight - i.slabThickness)), c.column, t('', ''));
    case 'beam':
      return m3([line(t('বিম, স্ল্যাবের নিচের অংশ', 'Beams, the part below the slab'), i.floors, i.beamLength, i.beamWidth, Math.max(0, i.beamDepth - i.slabThickness))], c.beam, t('', ''));
    case 'slab':
      return m3([line(t('স্ল্যাব: মেঝের আয়তন × পুরুত্ব', 'Slabs: floor area × thickness'), 1, v.area.m2, null, i.slabThickness)], c.slab,
        t('স্ল্যাবের ফাঁক ও কিনারা', 'Slab openings and edges'));
    case 'stair':
      return m3([line(t('সিঁড়ির ধাপ-সারি', 'Stair flights'), stairFlights(i), null, null, null, c.stair)], c.stair, t('', ''));
    case 'liftWall':
      return m3([line(t('লিফট ও কোরের দেয়াল, প্রতি তলায়', 'Lift and core walls, a floor'), i.floors, null, null, null, c.liftWall)], c.liftWall, t('', ''));
    case 'band':
      return m3([
        ...(v.bandLength > 0 ? [line(t('দেয়ালের ওপর ব্যান্ড', 'Band on the walls'), 1, v.bandLength, null, STRIP.band, c.band - v.lintelM3)] : []),
        ...(v.lintelM3 > 0 ? [line(t('দরজা-জানালার ওপর লিন্টেল', 'Lintels over the doors and windows'), 1, v.lintelLength, null, LINTEL.depth, v.lintelM3)] : []),
      ], c.band, t('', ''));
    case 'wall': {
      const perimeter = v.parapet / (PARAPET.height * PARAPET.thickness);
      return m3([
        line(t('ইটের দেয়াল, দরজা-জানালা বাদে', 'Brick walls, openings left out'), 1, null, null, null, v.wall),
        ...(v.parapet > 0 ? [line(t('ছাদের প্যারাপেট', 'Roof parapet'), 1, perimeter, PARAPET.thickness, PARAPET.height)] : []),
      ], v.wall + v.parapet, t('', ''));
    }
    case 'plaster':
      return { unit: 'm²', lines: [
        line(t('দেয়ালের প্লাস্টার', 'Wall plaster'), 1, null, null, null, v.plasterArea),
        line(t('সিলিং', 'Ceilings'), 1, null, null, null, v.ceilingArea),
      ] };
    case 'tile':
      return { unit: 'm²', lines: [
        ...(v.tileArea > 0 ? [line(t('মেঝের টাইলস', 'Floor tiles'), 1, null, null, null, v.tileArea)] : []),
        ...(v.wallTileArea > 0 ? [line(t('ওয়াশরুম ও রান্নাঘরের দেয়ালের টাইলস', 'Washroom and kitchen wall tiles'), 1, null, null, null, v.wallTileArea)] : []),
        ...(v.cementFloorArea > 0 ? [line(t('সিমেন্টের মেঝে', 'Plain cement floor'), 1, null, null, null, v.cementFloorArea)] : []),
      ] };
    default: {
      const never: never = id;
      throw new Error(`No measurement for ${String(never)}`);
    }
  }
}

/** The bill of quantities of an estimate. */
export function billOfQuantities(i: Inputs, r: Result): Bill {
  const parts = materialsByPart(i, r);
  const rates = r.cost.rates;
  const floors = Math.max(1, Math.round(Number(i.floors) || 1));
  const v = r.volumes;
  const pct = (task: string) => r.cost.labourByTask.find((x) => x.task === task)?.pct ?? (i.labourPct as number);
  // The piling rate may already pay the workers on the pile materials (calc.ts skipPiles).
  const skipPiles = Boolean(i.pileLabourIncluded) && !r.cost.pileRateMissing && i.pileCount > 0;
  const labourOf = (p: PartRow) => (p.id === 'pile' && skipPiles ? 0 : p.cost * (pct(TASK[p.id]) / 100));
  const wasteMoney = (a: Record<MaterialId, number>) => MATERIAL_IDS.reduce((s, k) => s + a[k] * rates[k] * (1 - 1 / wasteOf(i, k)), 0);

  // The floor shares of reportParts.ts floorBoq: the walls and plaster by each floor's brickwork, the rest equally.
  const sw = v.storeyWalls;
  const groundOwn = sw.ground !== null;
  const all = groundOwn ? sw.typical * (floors - 1) + (sw.ground as number) : sw.typical * floors;
  const wallShare = (k: number) => (all > 0 ? (k === 1 && groundOwn ? (sw.ground as number) : sw.typical) / all : 1 / floors);
  const parapetShare = v.wall + v.parapet > 0 ? v.parapet / (v.wall + v.parapet) : 0;
  // The columns follow each floor's own column size (design round 6.2): the concrete share for the quantity and the
  // cement, sand and stone, the steel share for the steel.
  const cw = columnFloorWeights(i, r);
  const floorOf = (section: string) => Number(section.replace('floor-', ''));
  const shareIn = (id: PartId, section: string): number => {
    if (FOUNDATION_PARTS.includes(id)) return section === 'foundation' ? 1 : 0;
    if (section === 'foundation') return 0;
    if (section === 'roof') return id === 'wall' ? parapetShare : 0;
    const k = Number(section.replace('floor-', ''));
    if (id === 'wall') return (1 - parapetShare) * wallShare(k);
    if (id === 'plaster') return wallShare(k);
    if (id === 'column') return cw.concrete[k - 1] ?? 1 / floors;
    return 1 / floors;
  };
  const shareText = (id: PartId, section: string, share: number): Text | null => {
    if (share === 1) return null;
    const pctText = `${(share * 100).toFixed(1)}%`;
    if (section === 'roof') return t(`প্যারাপেটের অংশ (${pctText})`, `The parapet's part (${pctText})`);
    if (id === 'wall' || id === 'plaster') return t(`এই তলার ইটের কাজের ভাগ (${pctText})`, `This floor's share by its brickwork (${pctText})`);
    if (id === 'column') return t(`এই তলার কলামের মাপ অনুযায়ী ভাগ (${pctText})`, `This floor's share by its own column size (${pctText})`);
    return t(`সব তলায় সমান ভাগ: ${floors}টির একটি (${pctText})`, `An equal share: 1 of ${floors} floors (${pctText})`);
  };

  const made = (key: string, part: BillPart, description: Text, detail: Text | null, unit: string, qty: number, amount: number,
    material: number | null, labour: number | null, wastage: number, measure: MeasureSheet): Omit<BillItem, 'no'> => {
    const base = material === null ? 0 : material - wastage;
    return {
      key, part, description, detail, unit, qty, rate: qty > 0 ? amount / qty : amount, amount, material, labour, wastage,
      wastePct: base > 0 ? (wastage / base) * 100 : 0, sor: PWD_SOR[part] ?? null, measure,
    };
  };

  const sections: { id: string; name: Text; items: Omit<BillItem, 'no'>[] }[] = floorBoq(i, r).map((s) => ({ id: s.id, name: s.name, items: [] }));
  for (const s of sections) {
    for (const p of parts) {
      const share = shareIn(p.id, s.id);
      if (!(share > 0)) continue;
      const m = measureOf(i, r, p.id);
      const building = m.lines.reduce((a, x) => a + x.qty, 0);
      const own = p.id === 'column' && s.id.startsWith('floor-') ? columnPart(p.amounts, cw, floorOf(s.id)) : null;
      const material = own ? MATERIAL_IDS.reduce((a, k) => a + own[k] * rates[k], 0) : p.cost * share;
      const labour = p.cost > 0 ? labourOf(p) * (material / p.cost) : 0;
      // The ground floor slab is named for what it is, not to be taken for the ground floor's own section.
      const name = p.id === 'groundSlab' ? t('ইটের সোলিংয়ের ওপর নিচতলার মেঝে', 'Ground floor slab on brick soling') : p.name;
      s.items.push(made(`${s.id}/${p.id}`, p.id, name, p.work, m.unit, building * share, material + labour, material, labour,
        own ? wasteMoney(own) : wasteMoney(p.amounts) * share, { lines: m.lines, building, share, shareText: shareText(p.id, s.id, share) }));
    }
    // The boring of the piles, at the piling contractor's rate a metre (calc.ts pilingWork), after the piles.
    if (s.id === 'foundation' && r.cost.pilingWork > 0) {
      const metres = i.pileCount * i.pileLength;
      const at = s.items.findIndex((x) => x.part === 'pile') + 1;
      s.items.splice(at, 0, made('foundation/boring', 'boring', t('পাইলের গর্ত করা (পাইলিং ঠিকাদারের দর)', 'Boring the piles (piling contractor\'s rate)'), null, 'm',
        metres, r.cost.pilingWork, null, null, 0,
        { lines: [line(t('পাইল', 'Piles'), i.pileCount, i.pileLength, null, null)], building: metres, share: 1, shareText: null }));
    }
  }
  // The other work, each as calc.ts priced it, and what the parts above leave out of the materials and labour.
  const others: Omit<BillItem, 'no'>[] = r.cost.works.rows.filter((w) => w.cost !== 0).map((w) => made(`works/${w.id}`, w.id, w.name, w.basis ?? null,
    w.unit, w.quantity, w.cost, null, null, 0,
    { lines: [line(w.name, null, null, null, null, w.quantity)], building: w.quantity, share: 1, shareText: null }));
  const partsMaterial = sections.reduce((a, s) => a + s.items.reduce((b, x) => b + (x.material ?? 0), 0), 0);
  const partsLabour = sections.reduce((a, s) => a + s.items.reduce((b, x) => b + (x.labour ?? 0), 0), 0);
  const material = r.cost.materials - partsMaterial;
  const labour = r.cost.labour - partsLabour;
  if (Math.abs(material + labour) >= 0.005) {
    others.push(made('works/balance', 'balance', t('পুরো ব্যাগ ও পুরো ইট কেনার বাড়তি, ও তার মজুরি', 'Buying whole bags and whole bricks, and the labour on it'), null, 'lump',
      1, material + labour, material, labour, 0,
      { lines: [line(t('মোট উপকরণ ও মজুরি থেকে অংশগুলোর যোগফল বাদে', 'The total materials and labour less the items above'), null, null, null, null, 1)], building: 1, share: 1, shareText: null }));
  }
  if (others.length) sections.push({ id: 'works', name: t('অন্যান্য কাজ', 'Other work'), items: others });

  const numbered: BillSection[] = sections.filter((s) => s.items.length > 0).map((s, n) => {
    const items = s.items.map((x, k) => ({ ...x, no: `${n + 1}.${k + 1}` }));
    return { id: s.id, name: s.name, items, subtotal: items.reduce((a, x) => a + x.amount, 0) };
  });
  return { sections: numbered, total: numbered.reduce((a, s) => a + s.subtotal, 0) };
}

/** One item's change between two versions of an estimate. */
export interface BillChange { key: string; no: string; section: Text; description: Text; unit: string; qtyBefore: number; qtyAfter: number; amountBefore: number; amountAfter: number }

/** The items whose quantity or amount changed between two bills (added and removed items too), and the totals. */
export function compareBills(before: Bill, after: Bill): { changes: BillChange[]; totalBefore: number; totalAfter: number } {
  const flat = (b: Bill) => new Map(b.sections.flatMap((s) => s.items.map((x) => [x.key, { s, x }] as const)));
  const a = flat(before);
  const b = flat(after);
  const keys = [...b.keys(), ...[...a.keys()].filter((k) => !b.has(k))];
  const changes: BillChange[] = [];
  for (const key of keys) {
    const was = a.get(key);
    const now = b.get(key);
    const ref = (now ?? was)!;
    const c: BillChange = {
      key, no: now?.x.no ?? '', section: ref.s.name, description: ref.x.description, unit: ref.x.unit,
      qtyBefore: was?.x.qty ?? 0, qtyAfter: now?.x.qty ?? 0, amountBefore: was?.x.amount ?? 0, amountAfter: now?.x.amount ?? 0,
    };
    if (Math.abs(c.amountAfter - c.amountBefore) >= 0.5 || Math.abs(c.qtyAfter - c.qtyBefore) >= 0.005) changes.push(c);
  }
  return { changes, totalBefore: before.total, totalAfter: after.total };
}

/** A saved version of an estimate, rebuilt from the audit log. */
export interface EstimateVersion { revision: number; at: string; inputs: Inputs }
export interface AuditEntry { id: number; at: string; action: string; old_value: Record<string, unknown> | null; new_value: Record<string, unknown> | null }

/**
 * The saved versions of an estimate from its audit log entries (oldest first): the insert has the whole row, and each
 * update only the fields that changed, so the inputs are carried forward. A new version starts at each new revision.
 */
export function versionsFromAudit(entries: AuditEntry[]): EstimateVersion[] {
  const out: EstimateVersion[] = [];
  let inputs: Inputs | null = null;
  let revision = 0;
  for (const e of [...entries].sort((x, y) => x.id - y.id)) {
    if (e.action === 'DELETE' || !e.new_value) continue;
    const nv = e.new_value;
    if (nv.inputs && typeof nv.inputs === 'object') inputs = nv.inputs as Inputs;
    const rev = typeof nv.revision === 'number' ? nv.revision : e.action === 'INSERT' ? 1 : revision;
    if (!inputs) continue;
    if (rev !== revision || out.length === 0) out.push({ revision: rev, at: e.at, inputs });
    else if (nv.inputs) out[out.length - 1] = { revision: rev, at: e.at, inputs };
    revision = rev;
  }
  return out;
}
