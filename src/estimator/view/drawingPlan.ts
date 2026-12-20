/**
 * The architect's DXF floor plan as a view (design round 4E): its walls as read (dxf.ts, millimetres, y up), turned to
 * metres with y down, and the rooms it names. When a drawing is read, the floor plan tab shows it and the estimate
 * takes its wall length (planWallLength).
 */
import type { DrawingReading } from '../dxf';
import { boundsOf, feetText, num, type Lang, type Pair, type View, type VItem } from './scene';

const W = (bn: string, en: string): Pair => [bn, en];

export function drawingView(d: DrawingReading, lang: Lang): View | null {
  if (!d.ok || !d.walls.length) return null;
  const items: VItem[] = [];
  const m = (p: { x: number; y: number }) => ({ x: p.x / 1000, y: -p.y / 1000 });
  for (const w of d.walls) items.push({ kind: 'line', a: m(w.line.a), b: m(w.line.b), tone: 'wall', w: Math.max(2, Math.min(6, w.thicknessMm / 50)) });
  const b = boundsOf(items);
  items.push({ kind: 'dim', a: { x: b.minX, y: b.maxY }, b: { x: b.maxX, y: b.maxY }, text: feetText(lang, b.maxX - b.minX), offset: 30 });
  items.push({ kind: 'dim', a: { x: b.maxX, y: b.maxY }, b: { x: b.maxX, y: b.minY }, text: feetText(lang, b.maxY - b.minY), offset: 30 });
  const notes: View['notes'] = [{ text: W(
    `স্থপতির নকশা থেকে: প্রতি তলায় দেয়াল ${num('bn', d.wallLengthM, 1)} মি, মেঝে ${num('bn', d.floorAreaM2, 1)} বর্গমিটার।`,
    `From the architect's drawing: ${Math.round(d.wallLengthM * 10) / 10} m of walls a floor, ${Math.round(d.floorAreaM2 * 10) / 10} m² of floor.`) }];
  if (d.rooms.length) notes.push({ text: W(
    // The names are the file's own words, often English: in Bangla only how many.
    `নকশায় ${num('bn', d.rooms.length)}টি ঘরের নাম ও আয়তন আছে।`,
    `Rooms: ${d.rooms.map((r) => `${r.name} ${Math.round(r.areaM2 * 10) / 10} m²`).join(', ')}`) });
  return { id: 'plan', title: W('স্থপতির নকশা', "Architect's drawing"), items, bounds: boundsOf(items, 2.5),
    legend: [{ tone: 'wall', label: W('দেয়াল', 'Wall') }], north: 0, notes };
}
