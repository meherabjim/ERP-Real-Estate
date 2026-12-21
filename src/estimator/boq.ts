/**
 * Materials for each part of the building: how much cement, sand, stone or brick chips, steel, bricks and tiles each
 * part needs, and what the work is. It splits the estimate's own quantities, so the parts always add up to the totals
 * (the totals round cement and bricks up to whole bags and bricks).
 */
import { concreteLiftWalls, concreteStairs, isHighRise } from './highRise';
import { FRAME } from './bars';
import { stairFlights } from './works';
import {
  BAND_BARS, bandMainKgPerM, bricksPerM3, CC_FLOOR, gradeBeamSize, LEAN, MATERIAL_IDS, SOLING_BRICKS, STRIP, wasteOf,
  type Inputs, type MaterialId, type Result,
} from './calc';
import type { Text } from './fields';

export type PartId = 'pile' | 'cap' | 'strip' | 'gradeBeam' | 'groundSlab' | 'column' | 'beam' | 'slab' | 'stair' | 'liftWall' | 'band' | 'wall' | 'plaster' | 'tile';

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
  const fr = q.frame;
  const w = (k: MaterialId) => wasteOf(i, k);
  // Smaller columns higher up: the size on the top floor.
  const sizes = f.column?.stages ?? [];
  const top = sizes.at(-1) ?? { width: i.columnWidth, depth: i.columnDepth };
  const tapered = sizes.length > 1;
  const none = Object.fromEntries(MATERIAL_IDS.map((k) => [k, 0])) as Record<MaterialId, number>;
  // Structural concrete with the steel in it, and lean concrete under it.
  const concrete = (m3: number, steel: number, stone: boolean, lean = 0) => ({
    ...none,
    cement: (m3 * i.cementPerM3 + lean * LEAN.cement) * w('cement'),
    sand: m3 * i.sandPerM3 * w('sand'),
    local_sand: lean * LEAN.sand * w('local_sand'),
    stone: stone ? m3 * i.stonePerM3 * w('stone') : 0,
    brick_chips: ((stone ? 0 : m3 * i.stonePerM3) + lean * LEAN.coarse) * w('brick_chips'),
    steel: steel * w('steel'),
  });
  const frameStone = q.aggregates.frame === 'stone';
  const capSteel = f.caps ? f.capSteelKg : v.concrete.cap * i.steelPerM3;
  const columnSteel = f.column ? f.column.steelKg : v.concrete.column * i.steelPerM3;
  const gb = gradeBeamSize(i);
  const gbLean = v.concrete.gradeBeam > 0 ? (gb.width + 0.15) * LEAN.thickness * i.beamLength : 0;
  const stripLean = v.strip?.lean ?? 0;
  const groundLean = v.lean - gbLean - stripLean;
  const ground = concrete(v.concrete.groundSlab, fr.ground?.steelKg ?? 0, frameStone, groundLean);
  ground.bricks = v.soling * SOLING_BRICKS * w('bricks');
  const rows: Omit<PartRow, 'cost'>[] = [
    {
      id: 'pile', name: t('পাইল', 'Piles'),
      work: t(`${i.pileCount}টি পাইল, প্রতিটি ${n(i.pileDia * 1000, 0)} মিমি × ${n(i.pileLength)} মিটার; ঢালাই ${n(q.pileMix, 2)} ঘনমিটার, পাথর দিয়ে`,
        `${i.pileCount} piles, each ${n(i.pileDia * 1000, 0)} mm × ${n(i.pileLength)} m; ${n(q.pileMix, 2)} m³ poured, with stone chips`),
      amounts: concrete(q.pileMix, q.pileSteel, true),
    },
    {
      id: 'cap', name: f.caps?.raft ? (f.caps.footing ? t('র‍্যাফট ফাউন্ডেশন', 'Raft foundation') : t('পাইল র‍্যাফট', 'Pile raft')) : f.caps?.footing ? (f.caps.combined ? t('কম্বাইন্ড ফুটিং', 'Combined footings') : t('ফুটিং', 'Footings')) : t('পাইল ক্যাপ', 'Pile caps'),
      work: f.caps?.footing
        ? t(`${f.caps.caps}টি ফুটিং ও মাটির নিচের কলাম ${n(v.concrete.cap, 2)} ঘনমিটার, নিচে লিন কংক্রিট ${n(f.capLeanM3, 2)} ঘনমিটার`,
          `${f.caps.caps} footings and the columns below ground, ${n(v.concrete.cap, 2)} m³, with ${n(f.capLeanM3, 2)} m³ of lean concrete under them`)
        : t(`ক্যাপ ${n(v.concrete.cap, 2)} ঘনমিটার, নিচে লিন কংক্রিট ${n(f.capLeanM3, 2)} ঘনমিটার`, `${n(v.concrete.cap, 2)} m³ of caps and ${n(f.capLeanM3, 2)} m³ of lean concrete under them`),
      amounts: concrete(v.concrete.cap, capSteel, frameStone, f.capLeanM3),
    },
    {
      id: 'strip', name: t('দেয়ালের নিচে ইটের ধাপ ফুটিং', 'Stepped brick strip footing'),
      // The footing's own mortar (combined round, phase 3 item 2), not only the lean concrete's cement.
      work: t(`দেয়ালের নিচে ${n(v.strip?.length ?? 0, 1)} মিটার: ইট ${n(v.strip?.brick ?? 0, 2)} ঘনমিটার, মসলা ${n(v.stripMortar, 2)} ঘনমিটার, নিচে লিন কংক্রিট ${n(stripLean, 2)} ঘনমিটার`,
        `${n(v.strip?.length ?? 0, 1)} m under the walls: ${n(v.strip?.brick ?? 0, 2)} m³ of brickwork with ${n(v.stripMortar, 2)} m³ of mortar, on ${n(stripLean, 2)} m³ of lean concrete`),
      amounts: (() => {
        const lean = concrete(0, 0, false, stripLean);
        return { ...lean, bricks: (v.strip?.brick ?? 0) * bricksPerM3(i) * w('bricks'),
          cement: lean.cement + v.stripMortar * i.mortarCement * w('cement'), local_sand: lean.local_sand + v.stripMortar * i.mortarSand * w('local_sand') };
      })(),
    },
    {
      id: 'gradeBeam', name: t('গ্রেড বিম', 'Grade beams'),
      work: t(`${n(gb.length, 1)} মিটার, ${n(gb.width * 1000, 0)} × ${n(gb.depth * 1000, 0)} মিমি; ${n(v.concrete.gradeBeam, 2)} ঘনমিটার, নিচে লিন ${n(gbLean, 2)} ঘনমিটার`,
        `${n(gb.length, 1)} m, ${n(gb.width * 1000, 0)} × ${n(gb.depth * 1000, 0)} mm; ${n(v.concrete.gradeBeam, 2)} m³ with ${n(gbLean, 2)} m³ of lean concrete under`),
      amounts: concrete(v.concrete.gradeBeam, fr.gradeBeam?.steelKg ?? 0, frameStone, gbLean),
    },
    {
      id: 'groundSlab', name: t('নিচতলার মেঝে', 'Ground floor'),
      // Load-bearing walls: plain cement concrete on the soling, no bars (calc.ts CC_FLOOR).
      work: v.strip
        ? t(`${n(v.footprint)} বর্গমিটার: ইটের সোলিং ও ${n(CC_FLOOR * 1000, 0)} মিমি সাধারণ কংক্রিট, রড ছাড়া`, `${n(v.footprint)} m²: brick soling and ${n(CC_FLOOR * 1000, 0)} mm of plain cement concrete, without bars`)
        : t(`${n(v.footprint)} বর্গমিটার: ইটের সোলিং, ${n(LEAN.thickness * 1000, 0)} মিমি লিন কংক্রিট ও ${n(FRAME.groundSlab.thickness * 1000, 0)} মিমি স্ল্যাব`,
          `${n(v.footprint)} m²: brick soling, ${n(LEAN.thickness * 1000, 0)} mm of lean concrete and a ${n(FRAME.groundSlab.thickness * 1000, 0)} mm slab`),
      amounts: ground,
    },
    {
      id: 'column', name: t('কলাম', 'Columns'),
      work: t(`প্রতি তলায় ${i.columnCount}টি, ${n(i.columnWidth * 1000, 0)} × ${n(i.columnDepth * 1000, 0)} মিমি${tapered ? `, ওপরে ছোট হয়ে ${n(top.width * 1000, 0)} × ${n(top.depth * 1000, 0)} মিমি` : ''}; ${n(v.concrete.column, 2)} ঘনমিটার`,
        `${i.columnCount} a floor, ${n(i.columnWidth * 1000, 0)} × ${n(i.columnDepth * 1000, 0)} mm${tapered ? `, down to ${n(top.width * 1000, 0)} × ${n(top.depth * 1000, 0)} mm at the top` : ''}; ${n(v.concrete.column, 2)} m³`),
      amounts: concrete(v.concrete.column, columnSteel, frameStone),
    },
    {
      id: 'beam', name: t('বিম', 'Beams'),
      work: t(`প্রতি তলায় ${n(i.beamLength)} মিটার, ${n(i.beamWidth * 1000, 0)} × ${n(i.beamDepth * 1000, 0)} মিমি; স্ল্যাবের নিচের অংশ ${n(v.concrete.beam, 2)} ঘনমিটার`,
        `${n(i.beamLength)} m a floor, ${n(i.beamWidth * 1000, 0)} × ${n(i.beamDepth * 1000, 0)} mm; ${n(v.concrete.beam, 2)} m³ below the slab`),
      amounts: concrete(v.concrete.beam, fr.beam?.steelKg ?? 0, frameStone),
    },
    {
      id: 'slab', name: t('ছাদ (স্ল্যাব)', 'Slabs'),
      work: t(`${n(v.area.m2)} বর্গমিটার, ${n(i.slabThickness * 1000, 0)} মিমি পুরু; ${n(v.concrete.slab, 2)} ঘনমিটার`,
        `${n(v.area.m2)} m², ${n(i.slabThickness * 1000, 0)} mm thick; ${n(v.concrete.slab, 2)} m³`),
      amounts: concrete(v.concrete.slab, fr.slab?.steelKg ?? 0, frameStone),
    },
    {
      id: 'stair', name: t('সিঁড়ি', 'Stairs'),
      work: t(`${stairFlights(i)}টি সিঁড়ির ধাপ-সারি (দুই তলার মাঝে একটি করে), ${n(FRAME.stair.width * 1000, 0)} মিমি চওড়া; ${n(v.concrete.stair, 2)} ঘনমিটার`,
        `${stairFlights(i)} flight${stairFlights(i) === 1 ? '' : 's'} (one between each two floors), ${n(FRAME.stair.width * 1000, 0)} mm wide; ${n(v.concrete.stair, 2)} m³`),
      amounts: concrete(v.concrete.stair, fr.stairKg, frameStone),
    },
    {
      id: 'liftWall', name: t('লিফট ও কোরের দেয়াল', 'Lift and core walls'),
      // What the core walls go round follows the engineer's fields (highRise.ts concreteLiftWalls, concreteStairs).
      work: (() => {
        const lifts = concreteLiftWalls(i) ? v.lifts : 0;
        const stairs = concreteStairs(i);
        const mm = n(v.coreWall * 1000, 0); const m3 = n(v.concrete.liftWall, 2);
        const high = isHighRise(i) ? t('উঁচু ভবন: ', 'High-rise: ') : t('', '');
        const roundBn = [lifts > 0 ? `${lifts}টি লিফট` : '', stairs > 0 ? `${stairs}টি সিঁড়ি` : ''].filter(Boolean).join(' ও ');
        const roundEn = [lifts > 0 ? `${lifts} lift${lifts === 1 ? '' : 's'}` : '', stairs > 0 ? `${stairs} stair${stairs === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ');
        return t(`${high.bn}${roundBn || 'কোনো লিফট বা সিঁড়ি নয়'}-এর চারপাশে ${mm} মিমি কংক্রিটের দেয়াল; ${m3} ঘনমিটার`,
          `${high.en}${mm} mm concrete walls round ${roundEn || 'no lift or stair'}; ${m3} m³`);
      })(),
      amounts: concrete(v.concrete.liftWall, fr.liftKg, frameStone),
    },
    {
      id: 'band', name: v.bandLength > 0 ? t('দেয়ালের ওপর আরসিসি ব্যান্ড ও লিন্টেল', 'RCC band on the walls and lintels') : t('দরজা-জানালার ওপর লিন্টেল', 'Lintels over the doors and windows'),
      work: t(`${v.bandLength > 0 ? `ব্যান্ড ${n(v.bandLength, 1)} মিটার, ` : ''}লিন্টেল ${n(v.lintelLength, 1)} মিটার, ${n(STRIP.band * 1000, 0)} মিমি গভীর; ${n(v.concrete.band, 2)} ঘনমিটার; রড ${BAND_BARS.mainBars}টি ${BAND_BARS.mainMm} মিমি, রিং ${BAND_BARS.ringMm} মিমি ${n(BAND_BARS.ringAt * 1000, 0)} মিমি পরপর`,
        `${v.bandLength > 0 ? `band ${n(v.bandLength, 1)} m, ` : ''}lintels ${n(v.lintelLength, 1)} m, ${n(STRIP.band * 1000, 0)} mm deep; ${n(v.concrete.band, 2)} m³; ${BAND_BARS.mainBars} bars of ${BAND_BARS.mainMm} mm, ${BAND_BARS.ringMm} mm rings ${n(BAND_BARS.ringAt * 1000, 0)} mm apart`),
      amounts: concrete(v.concrete.band, fr.bandKg, frameStone),
    },
    {
      id: 'wall', name: t('ইটের দেয়াল', 'Brick walls'),
      work: t(`${n(v.wall + v.parapet, 2)} ঘনমিটার দেয়াল (ছাদের প্যারাপেট ${n(v.parapet, 2)} সহ), ${n(v.mortar - v.stripMortar, 2)} ঘনমিটার মসলা (দরজা-জানালা বাদে)`,
        `${n(v.wall + v.parapet, 2)} m³ of wall (with ${n(v.parapet, 2)} of roof parapet) and ${n(v.mortar - v.stripMortar, 2)} m³ of mortar (openings left out)`),
      amounts: {
        ...none, bricks: (v.wall + v.parapet) * bricksPerM3(i) * w('bricks'),
        cement: (v.mortar - v.stripMortar) * i.mortarCement * w('cement'), local_sand: (v.mortar - v.stripMortar) * i.mortarSand * w('local_sand'),
      },
    },
    {
      id: 'plaster', name: t('প্লাস্টার', 'Plaster'),
      work: t(`দেয়াল ${n(v.plasterArea)} বর্গমিটার (${i.plasterFaces} দিক) ও সিলিং ${n(v.ceilingArea)} বর্গমিটার`,
        `${n(v.plasterArea)} m² of walls (${i.plasterFaces} faces) and ${n(v.ceilingArea)} m² of ceilings`),
      amounts: { ...none, cement: q.plaster * i.plasterCement * w('cement'), local_sand: q.plaster * i.plasterSand * w('local_sand') },
    },
    {
      // Without tiles every floor is plain cement; with them only a parking floor is (2026-12-21).
      id: 'tile', name: v.tileArea + v.wallTileArea > 0 ? t('টাইলস', 'Tiles') : t('সিমেন্টের মেঝে (নেট ফিনিশ)', 'Plain cement floors (net finish)'),
      work: v.tileArea + v.wallTileArea > 0
        ? t(`মেঝে ${n(v.tileArea)} বর্গমিটার, ওয়াশরুম ও রান্নাঘরের দেয়াল ${n(v.wallTileArea)} বর্গমিটার${v.cementFloorArea > 0 ? `, পার্কিংয়ের সিমেন্টের মেঝে ${n(v.cementFloorArea)} বর্গমিটার` : ''}; নিচের মসলা ${n(q.bed.m3, 2)} ঘনমিটার`,
          `${n(v.tileArea)} m² of floors and ${n(v.wallTileArea)} m² of washroom and kitchen walls${v.cementFloorArea > 0 ? `, and ${n(v.cementFloorArea)} m² of plain cement parking floor` : ''}; ${n(q.bed.m3, 2)} m³ of bedding mortar`)
        : t(`সব মেঝে সিমেন্টের, টাইলস নেই: ${n(v.cementFloorArea)} বর্গমিটার; মসলা ${n(q.bed.m3, 2)} ঘনমিটার`,
          `Every floor in plain cement, no tiles: ${n(v.cementFloorArea)} m²; ${n(q.bed.m3, 2)} m³ of mortar`),
      amounts: { ...none, tiles: (v.tileArea + v.wallTileArea) * w('tiles'), cement: q.bed.cement * w('cement'), local_sand: q.bed.sand * w('local_sand') },
    },
  ];
  const rates = r.cost.rates;
  return rows
    .filter((x) => Object.values(x.amounts).some((a) => a > 0))
    .map((x) => ({ ...x, cost: MATERIAL_IDS.reduce((a, k) => a + x.amounts[k] * rates[k], 0) }));
}

/** Bar sizes that construction buys and stocks on their own. Other sizes go under steel whose size is not given. */
export const STEEL_SIZES = [8, 10, 12, 16, 20, 25] as const;

/**
 * The estimate's steel by bar size, with waste, in kg, from the bar lists of every part. Steel with no size (footings
 * entered without a bar list) is under 'steel'. The parts add up to the total.
 */
export function steelBySize(i: Inputs, r: Result): Record<string, number> {
  const f = r.quantities.foundation;
  const fr = r.quantities.frame;
  const w = wasteOf(i, 'steel');
  const out: Record<string, number> = {};
  let sized = 0;
  const put = (mm: number, kg: number) => {
    if (!(kg > 0)) return;
    const key = (STEEL_SIZES as readonly number[]).includes(mm) ? `steel_${mm}` : 'steel';
    out[key] = (out[key] ?? 0) + kg * w;
    sized += kg;
  };
  if (f.pile) for (const b of f.pile.bars) put(b.mm, b.kg * f.pile.count);
  if (f.caps && f.caps.steelKg > 0) {
    const scale = f.capSteelKg / f.caps.steelKg;
    for (const g of f.caps.groups) for (const b of g.bars) put(b.mm, b.kg * g.caps * scale);
  }
  if (f.column) {
    for (const st of f.column.stages) for (const b of st.bars) put(b.mm, b.kg * f.column.count * st.floors);
    for (const b of f.column.bars) if (b.role === 'starter') put(b.mm, b.kg * f.column.count);
  }
  for (const d of [fr.beam, fr.gradeBeam]) if (d) for (const b of d.bars) put(b.mm, b.kg);
  if (fr.slab) put(fr.slab.mm, fr.slab.steelKg);
  if (fr.ground) put(fr.ground.mm, fr.ground.steelKg);
  // Stairs: main bars carry about two thirds of the weight, the bars across one third.
  put(FRAME.stair.mainMm, (fr.stairKg * 2) / 3);
  put(FRAME.stair.crossMm, fr.stairKg / 3);
  put(FRAME.lift.mm, fr.liftKg);
  // The band and lintels: 4 bars of 10 mm a metre, the rest 8 mm rings (calc.ts BAND_BARS).
  const bandM = fr.bandKg / STRIP.bandKgPerM;
  put(BAND_BARS.mainMm, Math.min(fr.bandKg, bandM * bandMainKgPerM));
  put(BAND_BARS.ringMm, Math.max(0, fr.bandKg - bandM * bandMainKgPerM));
  const rest = r.quantities.net.steel - sized;
  if (rest > 1e-9) out.steel = (out.steel ?? 0) + rest * w;
  return out;
}

/**
 * Rounds each part to the step (1 or 0.01) so that the parts add up exactly to the total shown below them: each is
 * rounded down, and the steps left over go to the parts that lost the most.
 */
export function shareOut(values: number[], total: number, step: number): number[] {
  const units = values.map((v) => Math.max(0, v) / step);
  const down = units.map((u) => Math.floor(u + 1e-9));
  let left = Math.round(total / step) - down.reduce((a, b) => a + b, 0);
  const order = units.map((u, k) => [u - down[k], k] as const).filter(([, k]) => values[k] > 0).sort((a, b) => b[0] - a[0]);
  for (let n = 0; left > 0 && order.length > 0; n = (n + 1) % order.length, left -= 1) down[order[n][1]] += 1;
  // A total below the parts (it should not happen) takes the steps back from the parts that gained the least.
  for (let n = order.length - 1; left < 0 && order.some(([, k]) => down[k] > 0); n = (n - 1 + order.length) % order.length) {
    if (down[order[n][1]] > 0) { down[order[n][1]] -= 1; left += 1; }
  }
  return down.map((d) => Math.round(d * step * 100) / 100);
}
