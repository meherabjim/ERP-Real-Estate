/**
 * Materials for each part of the building: how much cement, sand, stone, steel, bricks and tiles each part needs,
 * and what the work is. It splits the estimate's own quantities, so the parts always add up to the totals
 * (the totals round cement and bricks up to whole bags and bricks).
 */
import { bricksPerM3, type Inputs, type MaterialId, type Result } from './calc';
import type { Text } from './fields';

export type PartId = 'pile' | 'cap' | 'column' | 'beam' | 'slab' | 'wall' | 'plaster' | 'tile';

export interface PartRow {
  id: PartId;
  name: Text;
  /** What the work is, with its size. */
  work: Text;
  /** Materials with waste, before rounding. */
  amounts: Record<MaterialId, number>;
  /** Materials × the estimate's rates. */
  cost: number;
}

const t = (bn: string, en: string): Text => ({ bn, en });
const n = (x: number, digits = 1) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: digits }).format(x);

export function materialsByPart(i: Inputs, r: Result): PartRow[] {
  const v = r.volumes;
  const q = r.quantities;
  const f = q.foundation;
  const w = 1 + i.waste / 100;
  const none = { cement: 0, sand: 0, stone: 0, steel: 0, bricks: 0, tiles: 0 };
  // Concrete, with the steel that goes in it.
  const concrete = (m3: number, steel: number) => ({
    ...none, cement: m3 * i.cementPerM3 * w, sand: m3 * i.sandPerM3 * w, stone: m3 * i.stonePerM3 * w, steel: steel * w,
  });
  const pileSteel = q.pileSteel;
  const capSteel = f.caps ? f.capSteelKg : v.concrete.cap * i.steelPerM3;
  const columnSteel = f.column ? f.column.steelKg : v.concrete.column * i.steelPerM3;
  const capM3 = v.concrete.cap + f.capLeanM3;
  const rows: Omit<PartRow, 'cost'>[] = [
    {
      id: 'pile', name: t('পাইল', 'Piles'),
      work: t(`${i.pileCount}টি পাইল, প্রতিটি ${n(i.pileDia * 1000, 0)} মিমি × ${n(i.pileLength)} মিটার; ঢালাই ${n(q.pileMix, 2)} ঘনমিটার`,
        `${i.pileCount} piles, each ${n(i.pileDia * 1000, 0)} mm × ${n(i.pileLength)} m; ${n(q.pileMix, 2)} m³ poured`),
      amounts: concrete(q.pileMix, pileSteel),
    },
    {
      id: 'cap', name: t('পাইল ক্যাপ', 'Pile caps'),
      work: t(`ক্যাপ ${n(v.concrete.cap, 2)} ঘনমিটার, নিচে লিন কংক্রিট ${n(f.capLeanM3, 2)} ঘনমিটার`, `${n(v.concrete.cap, 2)} m³ of caps and ${n(f.capLeanM3, 2)} m³ of lean concrete under them`),
      amounts: concrete(capM3, capSteel),
    },
    {
      id: 'column', name: t('কলাম', 'Columns'),
      work: t(`প্রতি তলায় ${i.columnCount}টি, ${n(i.columnWidth * 1000, 0)} × ${n(i.columnDepth * 1000, 0)} মিমি; ${n(v.concrete.column, 2)} ঘনমিটার`,
        `${i.columnCount} a floor, ${n(i.columnWidth * 1000, 0)} × ${n(i.columnDepth * 1000, 0)} mm; ${n(v.concrete.column, 2)} m³`),
      amounts: concrete(v.concrete.column, columnSteel),
    },
    {
      id: 'beam', name: t('বিম', 'Beams'),
      work: t(`প্রতি তলায় ${n(i.beamLength)} মিটার, ${n(i.beamWidth * 1000, 0)} × ${n(i.beamDepth * 1000, 0)} মিমি; স্ল্যাবের নিচের অংশ ${n(v.concrete.beam, 2)} ঘনমিটার`,
        `${n(i.beamLength)} m a floor, ${n(i.beamWidth * 1000, 0)} × ${n(i.beamDepth * 1000, 0)} mm; ${n(v.concrete.beam, 2)} m³ below the slab`),
      amounts: concrete(v.concrete.beam, v.concrete.beam * i.steelPerM3),
    },
    {
      id: 'slab', name: t('ছাদ (স্ল্যাব)', 'Slabs'),
      work: t(`${n(v.area.m2)} বর্গমিটার, ${n(i.slabThickness * 1000, 0)} মিমি পুরু; ${n(v.concrete.slab, 2)} ঘনমিটার`,
        `${n(v.area.m2)} m², ${n(i.slabThickness * 1000, 0)} mm thick; ${n(v.concrete.slab, 2)} m³`),
      amounts: concrete(v.concrete.slab, v.concrete.slab * i.steelPerM3),
    },
    {
      id: 'wall', name: t('ইটের দেয়াল', 'Brick walls'),
      work: t(`${n(v.wall, 2)} ঘনমিটার দেয়াল, ${n(v.mortar, 2)} ঘনমিটার মসলা (দরজা-জানালা বাদে)`, `${n(v.wall, 2)} m³ of wall with ${n(v.mortar, 2)} m³ of mortar (openings left out)`),
      amounts: { ...none, bricks: v.wall * bricksPerM3(i) * w, cement: v.mortar * i.mortarCement * w, sand: v.mortar * i.mortarSand * w },
    },
    {
      id: 'plaster', name: t('প্লাস্টার', 'Plaster'),
      work: t(`${n(v.plasterArea)} বর্গমিটার (দেয়ালের ${i.plasterFaces} দিক)`, `${n(v.plasterArea)} m² (${i.plasterFaces} faces of the walls)`),
      amounts: { ...none, cement: v.plasterArea * i.plasterCement * w, sand: v.plasterArea * i.plasterSand * w },
    },
    {
      id: 'tile', name: t('মেঝের টাইলস', 'Floor tiles'),
      work: t(`${n(v.tileArea)} বর্গমিটার মেঝে`, `${n(v.tileArea)} m² of floor`),
      amounts: { ...none, tiles: v.tileArea * w },
    },
  ];
  const rates = r.cost.rates;
  return rows
    .filter((x) => Object.values(x.amounts).some((a) => a > 0))
    .map((x) => ({ ...x, cost: (Object.keys(x.amounts) as MaterialId[]).reduce((a, k) => a + x.amounts[k] * rates[k], 0) }));
}

/** Bar sizes that construction buys and stocks on their own. Other sizes go under steel whose size is not given. */
export const STEEL_SIZES = [8, 10, 12, 16, 20, 25] as const;

/**
 * The estimate's steel by bar size, with waste, in kg: the piles, pile caps and columns from their bar lists. Beams
 * and slabs use the steel per m³, which has no size, so their steel is under 'steel'. The parts add up to the total.
 */
export function steelBySize(i: Inputs, r: Result): Record<string, number> {
  const f = r.quantities.foundation;
  const w = 1 + i.waste / 100;
  const out: Record<string, number> = {};
  const put = (mm: number, kg: number) => {
    const key = (STEEL_SIZES as readonly number[]).includes(mm) ? `steel_${mm}` : 'steel';
    out[key] = (out[key] ?? 0) + kg * w;
  };
  let sized = 0;
  if (f.pile) for (const b of f.pile.bars) { put(b.mm, b.kg * f.pile.count); sized += b.kg * f.pile.count; }
  if (f.caps && f.caps.steelKg > 0) {
    const scale = f.capSteelKg / f.caps.steelKg;
    for (const g of f.caps.groups) for (const b of g.bars) { put(b.mm, b.kg * g.caps * scale); sized += b.kg * g.caps * scale; }
  }
  if (f.column) {
    for (const b of f.column.bars) {
      const kg = b.kg * f.column.count * (b.role === 'starter' ? 1 : f.column.floors);
      put(b.mm, kg); sized += kg;
    }
  }
  const rest = r.quantities.net.steel - sized;
  if (rest > 1e-9) out.steel = (out.steel ?? 0) + rest * w;
  return out;
}
