/**
 * Checks the estimator against a second version of the maths, written separately and in a
 * different way. It adds up the parts of each floor one by one instead of using the app's
 * formulas. Both must agree for thousands of random inputs, including the extreme limits.
 */
import { describe, expect, it } from 'vitest';
import { calculateEstimate, type Inputs } from '../src/estimator/calc';
import { FIELDS } from '../src/estimator/fields';

/** A repeatable random number generator, so a failure can be repeated. */
function random(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

function makeInputs(next: () => number): Inputs {
  const out: Inputs = {};
  for (const f of FIELDS) {
    if (f.type === 'number') {
      if (f.optional && next() < 0.3) { out[f.key] = null; continue; }
      const r = next();
      // One in five values is exactly on a limit, where mistakes usually hide.
      const v = r < 0.1 ? f.min : r < 0.2 ? f.max : f.min + next() * (f.max - f.min);
      out[f.key] = f.integer ? Math.round(v) : v;
    } else if (f.type === 'select') {
      const keys = Object.keys(f.options!);
      out[f.key] = keys[Math.floor(next() * keys.length)];
    } else if (f.type === 'checkbox') out[f.key] = next() < 0.5;
    else if (f.type === 'depths') out[f.key] = [next() * 30];
    else out[f.key] = '';
  }
  return out;
}

/** The foundation bar list, worked out bar by bar and cap by cap (the app uses formulas for the same rules). */
function foundationSteel(i: Inputs) {
  if (!(i.pileCount > 0)) return null;
  const D = i.pileDia; const L = i.pileLength; const bored = i.pileType !== 'precast'; const square = i.pileShape === 'square';
  const kg = (mm: number) => (mm * mm) / 162;
  const joined = (len: number, mm: number) => { let joints = 0; while ((joints + 1) * 12 < len - 1e-9) joints += 1; return len + joints * 0.05 * mm; };
  const cross = square ? D * D : (Math.PI * D * D) / 4;
  // The engineer's bars from the "Bar design" inputs, where given.
  const bar = i.pileBarMm ?? (bored ? (D <= 0.55 ? 16 : 20) : (D <= 0.35 ? 16 : 20));
  let count = bored ? 6 : 4;
  while (count * (Math.PI * bar * bar) / 4 < (bored ? 0.005 : 0.0125) * cross * 1e6 - 1e-6) count += 1;
  if (square) while (count % 4) count += 1;
  if (i.pileBars) count = i.pileBars;
  const cover = i.pileCover ? i.pileCover / 1000 : bored ? 0.075 : 0.04;
  const tie = i.pileTieMm ?? (bored ? 10 : 8);
  const close = i.pileTieCloseAt ? i.pileTieCloseAt / 1000 : 0.075;
  const gap = i.pileTieAt ? i.pileTieAt / 1000 : 0.15;
  let perPile = count * joined(L - cover + 0.04 * bar, bar) * kg(bar);
  if (bored) {
    const ring = Math.PI * (D - 2 * cover - tie / 1000);
    const top = Math.min(3, L);
    const spiral = (top / close) * Math.hypot(ring, close) + ((L - top) / gap) * Math.hypot(ring, gap);
    perPile += joined(spiral, tie) * kg(tie);
    perPile += (Math.floor(L / 2) + 1) * (Math.PI * (D - 2 * cover - (2 * tie + bar) / 1000) + 0.3) * kg(12);
  } else {
    const end = Math.min(3 * D, L / 2);
    const ties = 2 * Math.ceil(end / close - 1e-9) + Math.ceil((L - 2 * end) / gap - 1e-9) + 1;
    perPile += ties * ((square ? 4 * (D - 2 * cover) : Math.PI * (D - 2 * cover)) + 0.2) * kg(tie);
  }
  const head = bored ? i.pileCount * cross * 0.6 : 0;
  const poured = bored ? (i.pileCount * cross * L + head) * 1.1 : i.pileCount * cross * L;
  // Caps: one under each column. On the design's grid, each column takes 1, 2 or 4 parts (corner, edge, inner) with at
  // least 2 piles, and piles left over go to inner columns first. Otherwise the piles are shared out one by one.
  const floorM2 = i.units * i.unitArea * 0.3048 * 0.3048;
  const long = Math.sqrt(floorM2 * 1.3);
  const nx = Math.max(2, Math.ceil(long / 5) + 1); const ny = Math.max(2, Math.ceil(floorM2 / long / 5) + 1);
  const shares: number[] = [];
  for (let x = 0; x < nx; x += 1) for (let y = 0; y < ny; y += 1) shares.push((x === 0 || x === nx - 1 ? 1 : 2) * (y === 0 || y === ny - 1 ? 1 : 2));
  let under: number[] = [];
  if (shares.length === i.columnCount && i.pileCount >= 2 * shares.length) {
    let best = shares.map(() => 2);
    for (let m = 1; m <= 4 * i.pileCount; m += 1) {
      const tryIt = shares.map((w) => Math.max(2, Math.ceil((m / 4) * w - 1e-9)));
      if (tryIt.reduce((a, b) => a + b, 0) > i.pileCount) break;
      best = tryIt;
    }
    let left = i.pileCount - best.reduce((a, b) => a + b, 0);
    for (const w of [4, 2, 1]) shares.forEach((sh, k) => { if (sh === w && left > 0) { best[k] += 1; left -= 1; } });
    if (left === 0) under = best;
  }
  if (!under.length) {
    const caps = Math.max(1, Math.min(i.columnCount || 1, i.pileCount));
    under = Array(caps).fill(0);
    for (let p = 0; p < i.pileCount; p += 1) under[p % caps] += 1;
  }
  let capM3 = 0; let capKg = 0; let lean = 0;
  for (const n of under) {
    const cols = Math.ceil(Math.sqrt(n)); const rows = Math.ceil(n / cols);
    const a = (cols - 1) * 3 * D + D + 0.3; const b = (rows - 1) * 3 * D + D + 0.3; const h = Math.max(0.75, 2 * D);
    capM3 += a * b * h;
    lean += (a + 0.15) * (b + 0.15) * 0.075;
    const mesh = (span: number, across: number, mm: number, at: number, legs: number) =>
      (Math.floor((across - 0.15) / at + 1e-9) + 1) * (span - 0.15 + legs) * kg(mm);
    capKg += mesh(a, b, 20, 0.15, 2 * (h - 0.15)) + mesh(b, a, 20, 0.15, 2 * (h - 0.15)) + mesh(a, b, 12, 0.2, 0) + mesh(b, a, 12, 0.2, 0);
  }
  const scale = i.capConcrete / capM3;
  return { pileKg: perPile * i.pileCount, poured, capKg: capKg * scale, lean: lean * scale };
}

function separate(i: Inputs) {
  let concrete = 0; let columnConcrete = 0; let wall = 0; let plaster = 0; let area = 0;
  // Foundation, built once.
  const cross = i.pileShape === 'square' ? i.pileDia * i.pileDia : (Math.PI * i.pileDia * i.pileDia) / 4;
  const pile = cross * i.pileLength * i.pileCount;
  concrete += pile + i.capConcrete;
  let walls = 0;
  if (i.autoWall) {
    for (let unit = 0; unit < i.units; unit += 1) {
      walls += i.bedrooms * i.wallPerBedroom;
      walls += i.washrooms * i.wallPerWashroom;
      walls += i.kitchens * i.wallPerKitchen;
      walls += i.balconies * i.wallPerBalcony;
    }
  } else walls = i.wallLength;
  // Each brick with its joints, in metres.
  const oneBrick = ((i.brickLength + i.brickJoint) / 1000) * ((i.brickWidth + i.brickJoint) / 1000) * ((i.brickHeight + i.brickJoint) / 1000);
  const bricks = i.bricksPerM3 === null ? 1 / oneBrick : i.bricksPerM3;
  for (let floor = 0; floor < i.floors; floor += 1) {
    const size = i.units * i.unitArea * 0.3048 * 0.3048;
    area += size;
    concrete += size * i.slabThickness; // the whole floor, including where beams and columns pass through it
    const clear = i.columnHeight - i.slabThickness; // from the floor up to the underside of the slab
    concrete += i.columnCount * i.columnWidth * i.columnDepth * clear;
    columnConcrete += i.columnCount * i.columnWidth * i.columnDepth * clear;
    const drop = i.beamDepth - i.slabThickness; // the part of the beam that hangs below the slab
    if (drop > 0) concrete += i.beamLength * i.beamWidth * drop;

    const height = i.wallHeight > clear ? clear : i.wallHeight;
    const face = walls * height;
    // Doors and windows: the value entered, or the owner's sizes for each room (main 1.89, living 4.5, bedroom 1.68 + 1.8,
    // washroom 1.47 + 0.36, kitchen 1.68 + 1.08, balcony 1.89).
    const fromRooms = i.units * (1.89 + 4.5 + i.bedrooms * 3.48 + i.washrooms * 1.83 + i.kitchens * 2.76 + i.balconies * 1.89);
    const holes = Math.min(i.openingArea === null ? fromRooms : i.openingArea, face);
    plaster += (face - holes) * i.plasterFaces;
    // The beam replaces the top of the wall, from the underside of the beam up to the top of the wall.
    const beamBottom = i.columnHeight - i.beamDepth;
    const hidden = height > beamBottom ? height - beamBottom : 0;
    const beamLengthOnWall = Math.min(i.wallUnderBeam === null ? 0 : i.wallUnderBeam, walls, i.beamLength);
    const solid = (face - holes) * i.wallThickness;
    const replaced = beamLengthOnWall * hidden * Math.min(i.beamWidth, i.wallThickness);
    wall += Math.max(0, solid - replaced);
  }
  // Piles and caps use the bar list; everything else uses the steel per m³.
  const found = foundationSteel(i);
  const mixed = found ? concrete - pile + found.poured + found.lean : concrete;
  // Columns: bars by the column rules, floor by floor, with starter bars in the caps.
  let columnKg = 0;
  if (i.columnCount > 0) {
    const b = i.columnWidth; const d = i.columnDepth; const h = i.columnHeight;
    const bar = i.columnBarMm ?? (Math.min(b, d) >= 0.4 ? 20 : 16);
    let bars = 4;
    while (bars * Math.PI * bar * bar / 4 < 0.015 * b * d * 1e6 - 1e-6 || bars % 2) bars += 1;
    if (i.columnBars) bars = i.columnBars;
    const end = Math.max(b, d, h / 6, 0.45);
    const gap = i.columnTieAt ? i.columnTieAt / 1000 : Math.floor(Math.min(0.016 * bar, 0.48, b, d, 0.3) / 0.025 + 1e-9) * 0.025;
    const ties = 2 * Math.ceil(end / 0.1 - 1e-9) + Math.max(0, Math.ceil((h - 2 * end) / gap - 1e-9)) + 1;
    let one = 0;
    for (let floor = 0; floor < i.floors; floor += 1) one += bars * (h + 0.05 * bar) * bar * bar / 162 + ties * (2 * (b + d - 0.16) + 0.25) * 100 / 162;
    if (found) one += bars * (Math.max(0.75, 2 * i.pileDia) - 0.075 + 0.012 * bar) * bar * bar / 162;
    columnKg = one * i.columnCount;
  }
  const beamsAndSlabs = concrete - pile - i.capConcrete - columnConcrete;
  const steelNet = beamsAndSlabs * i.steelPerM3 + columnKg + (found ? found.pileKg + found.capKg : (pile + i.capConcrete) * i.steelPerM3);
  const pileMix = found ? found.poured : pile;
  const pileSteel = found ? found.pileKg : pile * i.steelPerM3;
  const mortar = wall * i.mortarRatio / 1.33; // the ratio is dry mortar; cement and sand are per m³ of wet mortar
  const extra = (100 + i.waste) / 100;
  const whole = (x: number) => Math.ceil(x - 1e-9);
  const buy = {
    cement: whole((mixed * i.cementPerM3 + mortar * i.mortarCement + plaster * i.plasterCement) * extra),
    sand: (mixed * i.sandPerM3 + mortar * i.mortarSand + plaster * i.plasterSand) * extra,
    stone: mixed * i.stonePerM3 * extra,
    steel: steelNet * extra,
    bricks: whole(wall * bricks * extra),
    tiles: area * extra,
  };
  const materials = buy.cement * i.rateCement + buy.sand * i.rateSand + buy.stone * i.rateStone
    + buy.steel * i.rateSteel + buy.bricks * i.rateBricks + buy.tiles * i.rateTiles;
  const rate = i.pileType === 'precast' ? i.ratePrecastPile : i.rateBoredPile;
  const mixRate = i.cementPerM3 * i.rateCement + i.sandPerM3 * i.rateSand + i.stonePerM3 * i.rateStone;
  const pileParts = (pileMix * mixRate + pileSteel * i.rateSteel) * extra;
  const payPilesTwice = i.pileLabourIncluded && rate !== null && i.pileCount > 0;
  // Each task's own labour rate, if it has one, replaces the general rate for its materials.
  const parts: [number, number | null][] = [
    [((mixed - pileMix) * mixRate + (steelNet - pileSteel) * i.rateSteel) * extra, i.labourConcrete],
    [extra * (wall * bricks * i.rateBricks + mortar * i.mortarCement * i.rateCement + mortar * i.mortarSand * i.rateSand), i.labourBrick],
    [extra * plaster * (i.plasterCement * i.rateCement + i.plasterSand * i.rateSand), i.labourPlaster],
    [buy.tiles * i.rateTiles, i.labourTile],
  ];
  let labour = ((materials - (payPilesTwice ? pileParts : 0)) * i.labourPct) / 100;
  for (const [cost, rate2] of parts) if (rate2 !== null) labour += (cost * rate2) / 100 - (cost * i.labourPct) / 100;
  const piling = rate === null ? 0 : rate * i.pileLength * i.pileCount;
  return { concrete, wall, plaster, buy, materials, labour, piling, total: materials + labour + piling };
}

const close = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));

describe('a separate version of the maths', () => {
  it('agrees with the app for 20,000 random and extreme estimates', () => {
    const next = random(20261201);
    const wrong: string[] = [];
    for (let n = 0; n < 20000 && wrong.length < 5; n += 1) {
      const i = makeInputs(next);
      const app = calculateEstimate(i);
      const other = separate(i);
      const pairs: [string, number, number][] = [
        ['concrete', app.volumes.concreteTotal, other.concrete], ['wall', app.volumes.wall, other.wall],
        ['plaster', app.volumes.plasterArea, other.plaster], ['materials', app.cost.materials, other.materials],
        ['labour', app.cost.labour, other.labour], ['piling', app.cost.pilingWork, other.piling], ['total', app.cost.total, other.total],
        ...Object.entries(other.buy).map(([k, v]): [string, number, number] => [k, app.quantities.total[k as 'cement'], v]),
        ['parts add up', app.cost.shell + app.cost.interior, app.cost.total],
      ];
      for (const [name, a, b] of pairs) {
        // Whole bags and bricks can differ by one when the value is almost exactly a whole number.
        const rounding = ['cement', 'bricks'].includes(name) && Math.abs(a - b) <= 1 && a > 1e6;
        if (!close(a, b) && !rounding) wrong.push(`estimate ${n}, ${name}: app ${a}, separate ${b}`);
        if (!Number.isFinite(a) || a < -1e-6) wrong.push(`estimate ${n}, ${name}: ${a} is not possible`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('more of something never makes the building cheaper', () => {
    const next = random(7);
    const grows = ['pileCount', 'pileLength', 'capConcrete', 'columnCount', 'unitArea', 'floors', 'wallLength', 'waste', 'labourPct',
      'cementPerM3', 'steelPerM3', 'rateCement', 'rateSteel', 'rateTiles', 'bricksPerM3', 'beamLength', 'slabThickness'];
    const wrong: string[] = [];
    for (let n = 0; n < 3000 && wrong.length < 5; n += 1) {
      const i = makeInputs(next);
      for (const key of grows) {
        const f = FIELDS.find((x) => x.key === key)!;
        if (i[key] === null || (key === 'wallLength' && i.autoWall)) continue;
        const more = f.integer ? i[key] + 1 : i[key] + (f.max - i[key]) / 2;
        if (more > f.max || more === i[key]) continue;
        // A beam above a wall, or a thicker slab, replaces part of the wall or column, which can cost more than concrete.
        if (['beamLength', 'slabThickness'].includes(key)) continue;
        // One more pile can share the piles out differently under the caps. With the cap concrete fixed, the cap
        // steel can then drop a little, so for the pile count the piles' own cost is checked.
        const pick = (r: ReturnType<typeof calculateEstimate>) => (key === 'pileCount' ? r.cost.piles : r.cost.total);
        const before = pick(calculateEstimate(i));
        const after = pick(calculateEstimate({ ...i, [key]: more }));
        if (after < before - 1e-6 * Math.max(1, before)) wrong.push(`${key} from ${i[key]} to ${more}: ${before} became ${after}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});
