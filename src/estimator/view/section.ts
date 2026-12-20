/**
 * The section through the building (design round, 2026-12-20, phase 2e), to scale: the floors at the floor-to-floor
 * height, each slab with its beams, the columns, the parapet, the foundation at its depth, the piles at their length,
 * and the water table from the soil report when it gives one. Across the building's width (the column grid's short
 * side), the road side on the right.
 */
import { columnGrid } from '../piling';
import { groundUse, isLoadBearing, type Inputs } from '../calc';
import { hasLift } from '../works';
import { boundsOf, feetText, num, rect, FT, type Lang, type Pair, type View, type VItem } from './scene';

const W = (bn: string, en: string): Pair => [bn, en];
const PARAPET = 1.0;
const HEADROOM = 3.0;
const CAP_DEPTH = 1.0;

/** A floor's name: the ground floor, then 2nd, 3rd ... in the language's words. */
export function floorName(lang: Lang, k: number, parking: boolean): string {
  if (k === 0) return lang === 'bn' ? (parking ? 'নিচতলা: পার্কিং' : 'নিচতলা') : (parking ? 'Ground floor: parking' : 'Ground floor');
  if (lang === 'bn') return `${num('bn', k + 1)} নম্বর তলা`;
  const n = k + 1; const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${s} floor`;
}

export function sectionView(i: Inputs, lang: Lang, waterTableM: number | null): View {
  const items: VItem[] = [];
  const grid = columnGrid(i);
  const D = grid.widthM;
  const floors = Math.max(1, Math.round(Number(i.floors) || 1));
  const h = Number(i.columnHeight) || 3;
  const slab = Number(i.slabThickness) || 0.125;
  const beam = Math.max(slab, Number(i.beamDepth) || 0.45);
  const beamW = Number(i.beamWidth) || 0.25;
  const colW = Number(i.columnDepth) || 0.3;
  const parking = groundUse(i) === 'parking';
  const framed = !isLoadBearing(i);
  const piles = Number(i.pileCount) > 0 && Number(i.pileLength) > 0;
  const pileL = piles ? Number(i.pileLength) : 0;
  const pileD = Number(i.pileDia) || 0.5;
  const fd = Math.max(CAP_DEPTH, Number(i.footingDepth) || 1.5);
  const top = floors * h;
  const xs = Array.from({ length: grid.columnsY }, (_, k) => Math.min(D - colW / 2, Math.max(colW / 2, (D * k) / (grid.columnsY - 1))));
  const m = lang === 'bn' ? 'মি' : 'm';

  // The ground and the soil under it, down past the piles.
  const deep = fd + pileL + 2;
  items.push({ kind: 'poly', pts: rect(-6, 0, D + 12, deep), tone: 'soil', fill: true, closed: true });
  items.push({ kind: 'line', a: { x: -6, y: 0 }, b: { x: D + 6, y: 0 }, tone: 'ground', w: 2.5 });
  if (waterTableM !== null && waterTableM > 0 && waterTableM < deep) {
    items.push({ kind: 'line', a: { x: -6, y: waterTableM }, b: { x: D + 6, y: waterTableM }, tone: 'water', dash: true, w: 1.5 });
    // Beside the building with the floor names, just above its line.
    items.push({ kind: 'text', at: { x: D + 1.2, y: waterTableM }, dy: -4, px: 11, tone: 'text', text: lang === 'bn' ? `পানির স্তর, ${feetText(lang, waterTableM)} নিচে` : `Water table, ${feetText(lang, waterTableM)} down` });
  }
  // The foundation: a pile cap (or a footing) under each column, the piles below it.
  for (const x of xs) {
    if (!framed) break;
    if (piles) {
      items.push({ kind: 'poly', pts: rect(x - 0.9, fd - CAP_DEPTH, 1.8, CAP_DEPTH), tone: 'slab', fill: true, closed: true });
      for (const dx of [-0.55, 0.55]) items.push({ kind: 'poly', pts: rect(x + dx - pileD / 2, fd, pileD, pileL), tone: 'pile', fill: true, closed: true });
    } else {
      items.push({ kind: 'poly', pts: rect(x - 1, fd - 0.45, 2, 0.45), tone: 'slab', fill: true, closed: true });
    }
    items.push({ kind: 'poly', pts: rect(x - colW / 2, 0, colW, fd - (piles ? CAP_DEPTH : 0.45)), tone: 'column', fill: true, closed: true });
  }
  if (!framed) items.push({ kind: 'poly', pts: rect(-0.3, 0, D + 0.6, 0.6), tone: 'slab', fill: true, closed: true });
  // The floors: the slab at each level with beams under it at the column lines; columns between.
  for (let k = 0; k <= floors; k += 1) {
    const y = -k * h;
    items.push({ kind: 'poly', pts: rect(-0.15, y, D + 0.3, slab), tone: 'slab', fill: true, closed: true });
    if (k > 0 && framed) for (const x of xs) items.push({ kind: 'poly', pts: rect(x - beamW / 2, y + slab, beamW, beam - slab), tone: 'slab', fill: true, closed: true });
    if (k < floors) {
      if (framed) for (const x of xs) items.push({ kind: 'poly', pts: rect(x - colW / 2, y - h + beam, colW, h - beam), tone: 'column', fill: true, closed: true });
      else for (const x of [0, D - 0.25]) items.push({ kind: 'poly', pts: rect(x, y - h + slab, 0.25, h - slab), tone: 'wall', fill: true, closed: true });
      // The outer walls' line on the floors above a parking floor, glass shown as a gap.
      const label = floors <= 12 || k === 0 || k === floors - 1 || (k + 1) % 5 === 0;
      if (label) items.push({ kind: 'text', at: { x: D + 1.2, y: y - h / 2 }, dy: 4, px: 11, tone: 'text', text: floorName(lang, k, parking && k === 0) });
    }
  }
  // The parapet and, with a lift, the machine room and stair head on the roof.
  items.push({ kind: 'poly', pts: rect(-0.15, -top - PARAPET, 0.15, PARAPET), tone: 'wall', fill: true, closed: true });
  items.push({ kind: 'poly', pts: rect(D, -top - PARAPET, 0.15, PARAPET), tone: 'wall', fill: true, closed: true });
  if (floors > 1) {
    const cw = Math.min(D / 3, 5.5);
    items.push({ kind: 'poly', pts: rect((D - cw) / 2, -top - HEADROOM, cw, HEADROOM), tone: 'core', fill: true, closed: true });
    items.push({ kind: 'text', at: { x: D / 2, y: -top - HEADROOM / 2 }, dy: 4, px: 10, tone: 'note', anchor: 'middle', text: hasLift(i) ? (lang === 'bn' ? 'সিঁড়িঘর, লিফট' : 'Stair, lift') : (lang === 'bn' ? 'সিঁড়িঘর' : 'Stair head') });
  }
  // The sizes: one floor, the whole height, the foundation's depth, the piles.
  // One floor's height at the top floor, clear of the sizes below the ground.
  items.push({ kind: 'dim', a: { x: -0.5, y: -top + h }, b: { x: -0.5, y: -top }, text: `${num(lang, h / FT, 1)} ${lang === 'bn' ? 'ফুট' : 'ft'} (${num(lang, h, 2)} ${m})`, offset: -18 });
  items.push({ kind: 'dim', a: { x: -0.5, y: 0 }, b: { x: -0.5, y: -top }, text: feetText(lang, top), offset: -70 });
  // Below the ground the sizes go on the left, where the floors' names are not.
  // The foundation is short: its size in metres only, so the text stays near its span.
  items.push({ kind: 'dim', a: { x: -0.5, y: fd }, b: { x: -0.5, y: 0 }, text: `${num(lang, fd, 1)} ${m}`, offset: -18 });
  if (piles) items.push({ kind: 'dim', a: { x: -0.5, y: fd + pileL }, b: { x: -0.5, y: fd }, text: lang === 'bn' ? `পাইল ${feetText(lang, pileL)}` : `Piles ${feetText(lang, pileL)}`, offset: -45 });
  items.push({ kind: 'dim', a: { x: 0, y: fd + pileL + 0.6 }, b: { x: D, y: fd + pileL + 0.6 }, text: feetText(lang, D), offset: 14 });

  const notes: View['notes'] = [
    { text: W(`${num('bn', floors)} তলা, প্রতি তলা ${num('bn', h, 2)} মি; স্ল্যাব ${num('bn', slab * 1000)} মিমি, বিম ${num('bn', beam * 1000)} মিমি গভীর।`,
      `${floors} ${floors === 1 ? 'floor' : 'floors'}, ${h} m each; slab ${Math.round(slab * 1000)} mm, beams ${Math.round(beam * 1000)} mm deep.`) },
    { text: piles
      ? W(`${num('bn', Number(i.pileCount))}টি পাইল, প্রতিটি ${num('bn', pileL, 1)} মি লম্বা, ${num('bn', pileD * 1000)} মিমি ব্যাস (এখানে প্রতি কলামে দুটি দেখানো)।`,
        `${i.pileCount} piles, each ${pileL} m long and ${Math.round(pileD * 1000)} mm across (two drawn under each column).`)
      : W(`ফাউন্ডেশন মাটির ${num('bn', fd, 1)} মি নিচে, পাইল নেই।`, `The foundation is ${fd} m down, with no piles.`) },
  ];
  if (waterTableM === null) notes.push({ text: W('মাটির রিপোর্ট না থাকায় পানির স্তর দেখানো হয়নি।', 'The water table is not shown: there is no soil report.') });
  return {
    id: 'section', title: W('সেকশন (ভবনের প্রস্থ বরাবর)', 'Section (across the building)'), items, bounds: boundsOf(items, 1.5),
    legend: [{ tone: 'slab', label: W('স্ল্যাব, বিম, পাইল ক্যাপ', 'Slab, beam, pile cap') }, { tone: 'column', label: W('কলাম', 'Column') }, { tone: 'pile', label: W('পাইল', 'Pile') },
      { tone: 'soil', label: W('মাটি', 'Soil') }, ...(waterTableM !== null ? [{ tone: 'water' as const, label: W('পানির স্তর', 'Water table') }] : [])],
    north: null, notes,
  };
}
