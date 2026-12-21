/**
 * Checks the estimator against a second version of the maths, written separately and in a
 * different way. It adds up the parts of each floor one by one instead of using the app's
 * formulas, with the grade beams, ground floor, stairs, lift walls, parapet, beam and slab bars,
 * two sands, stone or brick chips, and the work priced as finished work. Both must agree for thousands of random inputs, including the extreme limits.
 */
import { describe, expect, it } from 'vitest';
import { calculateEstimate, STONE_FROM_FLOORS, type Inputs } from '../src/estimator/calc';
import { FIELDS } from '../src/estimator/fields';

/** The labour for a cubic metre of brick wall, bricks and mortar, at the brick work's rate. */
function brickLabourM3(i: Inputs) {
  const oneBrick = ((i.brickLength + i.brickJoint) / 1000) * ((i.brickWidth + i.brickJoint) / 1000) * ((i.brickHeight + i.brickJoint) / 1000);
  const bricks = i.bricksPerM3 === null ? 1 / oneBrick : i.bricksPerM3;
  const mortar = (i.mortarRatio / 1.33) * (i.mortarCement * i.rateCement + i.mortarSand * i.rateLocalSand);
  return (bricks * i.rateBricks + mortar) * ((i.labourBrick ?? i.labourPct) / 100);
}
/** The labour for a cubic metre of column, the mix and 1.5% steel, at the concrete work's rate. */
function concreteLabourM3(i: Inputs) {
  const stone = i.aggregate === 'stone' || (i.aggregate !== 'brick' && i.floors >= STONE_FROM_FLOORS);
  const mix = i.cementPerM3 * i.rateCement + i.sandPerM3 * i.rateSand + i.stonePerM3 * (stone ? i.rateStone : i.rateBrickChips);
  return (mix + 0.015 * 7850 * i.rateSteel) * ((i.labourConcrete ?? i.labourPct) / 100);
}

/** One flat's floor in m². One room is typed as its inside: its outer walls go round it, as a square room. */
function unitM2(i: Inputs) {
  const a = i.unitArea * 0.3048 * 0.3048;
  if (i.buildingType !== 'room') return a;
  const side = Math.sqrt(a) + 2 * (i.outerWallThickness ?? i.wallThickness);
  return side * side;
}
/** How deep footings sit: 1.5 m, or deeper when the app chose so for the soil. */
const footDepth = (i: Inputs) => Math.max(1.5, Number(i.footingDepth) || 0);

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
  // Combined round (2026-12-21): rooms in a row, shops and the tin roof have their own exact checks
  // (tests/combined-round.test.ts, tests/small-room.test.ts); this separate version covers flats and houses.
  out.buildingType = 'flats';
  out.roofType = 'rcc';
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
  const floorM2 = i.units * unitM2(i);
  const long = Math.sqrt(floorM2 * 1.3);
  // The engineer's longest span (2026-12-20); 5 m when empty.
  const span = Number(i.maxColumnSpan) > 0 ? Number(i.maxColumnSpan) : 5;
  const nx = Math.max(2, Math.ceil(long / span) + 1); const ny = Math.max(2, Math.ceil(floorM2 / long / span) + 1);
  const shares: number[] = [];
  for (let x = 0; x < nx; x += 1) for (let y = 0; y < ny; y += 1) shares.push((x === 0 || x === nx - 1 ? 1 : 2) * (y === 0 || y === ny - 1 ? 1 : 2));
  let under: number[] = [];
  if (shares.length === i.columnCount && i.pileCount >= 2 * shares.length) {
    // Since the third round (2026-12-18) a group of n piles carries n × its Converse-Labarre efficiency (3 widths
    // apart, piles in a square-ish grid), all of it, as no clay share is given (all the friction taken as clay). The
    // piles a column needs are the fewest that carry its parts; the load for one part is raised step by step.
    const efficiency = (n: number) => {
      if (n <= 1) return 1;
      const cols = Math.ceil(Math.sqrt(n)); const rows = Math.ceil(n / cols);
      const theta = Math.atan(1 / 3) * 180 / Math.PI;
      return 1 - theta * ((cols - 1) * rows + (rows - 1) * cols) / (90 * rows * cols);
    };
    const pilesFor = (need: number) => { let n = Math.max(1, Math.ceil(need - 1e-9)); while (n * efficiency(n) < need - 1e-9) n += 1; return n; };
    const loads = [...new Set(Array.from({ length: i.pileCount }, (_, m) => (m + 1) * efficiency(m + 1)).flatMap((k) => [k, k / 2, k / 4]))].sort((a, b) => a - b);
    let best = shares.map(() => 2);
    for (const r of loads) {
      const tryIt = shares.map((w) => Math.max(2, pilesFor(r * w)));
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
  let capM3 = 0; let capKg = 0; let lean = 0; let plan = 0;
  const h = Math.max(0.75, 2 * D);
  const mesh = (span: number, across: number, mm: number, at: number, legs: number) =>
    (Math.floor((across - 0.15) / at + 1e-9) + 1) * (span - 0.15 + legs) * kg(mm);
  const capOf = (a: number, b: number) => ({
    m3: a * b * h, lean: (a + 0.15) * (b + 0.15) * 0.075,
    kg: mesh(a, b, 20, 0.15, 2 * (h - 0.15)) + mesh(b, a, 20, 0.15, 2 * (h - 0.15)) + mesh(a, b, 12, 0.2, 0) + mesh(b, a, 12, 0.2, 0),
  });
  for (const n of under) {
    const cols = Math.ceil(Math.sqrt(n)); const rows = Math.ceil(n / cols);
    const a = (cols - 1) * 3 * D + D + 0.3; const b = (rows - 1) * 3 * D + D + 0.3;
    const c = capOf(a, b);
    capM3 += c.m3; lean += c.lean; capKg += c.kg; plan += a * b;
  }
  // Caps covering more than 60% of the ground under the building become one pile raft, D/2 + 0.15 m past the outer piles.
  let raft: { a: number; b: number; h: number } | null = null;
  if (plan > 0.6 * floorM2) {
    const a = Math.round((long + D + 0.3) * 100) / 100; const b = Math.round((floorM2 / long + D + 0.3) * 100) / 100;
    const c = capOf(a, b);
    capM3 = c.m3; lean = c.lean; capKg = c.kg; raft = { a, b, h };
  }
  const scale = i.capConcrete / capM3;
  return { pileKg: perPile * i.pileCount, poured, capKg: capKg * scale, lean: lean * scale, raft };
}

/**
 * Footings without piles, worked out on their own: corner, edge and inner columns carry 1, 2 and 4 parts of the load,
 * each footing square on the assumed bearing (plus 10%), at least 1 m, depth 0.15 m + a fifth of the width, a 12 mm
 * mesh (16 mm from 2.5 m) at 150 mm, and the column carried on to 1.5 m below the ground. If one is too wide, or they cover more than half the ground, a raft:
 * the footprint plus 0.5 m all round, 0.25 m + 0.05 m a floor thick (0.3 to 1 m), 16 mm bars below and 12 mm above at
 * 150 mm both ways; none if even the raft presses the ground harder than its bearing.
 */
function footings(i: Inputs) {
  if (i.pileCount > 0 || !(i.footingLoad > 0) || !(i.soilBearing > 0)) return null;
  const g = grid(i);
  if (i.foundationType === 'mat') return raft(i, g); // a raft the user chose
  const counts: [number, number][] = [[4, 1], [2 * (g.nx - 2) + 2 * (g.ny - 2), 2], [(g.nx - 2) * (g.ny - 2), 4]];
  const kg = (mm: number) => (mm * mm) / 162;
  let m3 = 0; let steel = 0; let lean = 0; let pits = 0; let deepest = 0; let columns = 0;
  const sized: [number, number, number][] = [];
  for (const [n, parts] of counts) {
    if (!n) continue;
    let b = 1; while (b * b < (i.footingLoad * parts * 1.1) / i.soilBearing - 1e-9) b = Math.round((b + 0.05) * 100) / 100;
    let h = 0.3; while (h < 0.15 + b / 5 - 1e-9) h = Math.round((h + 0.05) * 100) / 100;
    // 1.2 m clear to the next column, at the real spacing the shorter way (since 2026-12-17; before, a 5 m span).
    if (b > Math.min(g.long / (g.nx - 1), g.short / (g.ny - 1)) - 1.2) return cheaperOf(combined(i, g), raft(i, g));
    sized.push([n, b, h]);
  }
  // Footings covering more than half the ground become a raft too.
  if (sized.reduce((a, [n, b]) => a + n * b * b, 0) / g.floorM2 > 0.5) return cheaperOf(combined(i, g), raft(i, g));
  for (const [n, b, h] of sized) {
    const mm = b >= 2.5 ? 16 : 12;
    const bars = Math.floor((b - 0.15) / 0.15 + 1e-9) + 1;
    m3 += n * b * b * h;
    steel += n * 2 * bars * (b - 0.15 + 0.2) * kg(mm);
    lean += n * (b + 0.15) * (b + 0.15) * 0.075;
    pits += n * (b + 0.6) * (b + 0.6) * (footDepth(i) + 0.15);
    deepest = Math.max(deepest, h);
    columns += n;
  }
  m3 += columns * i.columnWidth * i.columnDepth * Math.max(0, footDepth(i) - deepest);
  const scale = i.capConcrete / m3;
  return { capKg: steel * scale, lean: lean * scale, pits, deepest, raft: null as { a: number; b: number; h: number } | null, forms: null as number | null };
}

/**
 * Combined footings (added 2026-12-17), tried before the raft: one long footing under each line of columns, the lines
 * along the long side or along the short side, whichever has less concrete (without the columns below ground), as long
 * as two lines leave at least 1.2 m clear and they cover at most 75% of the ground. A footing is the line plus 0.5 m at
 * each end; as wide as the line's load plus 10% needs on the bearing, in 50 mm steps, at least 1 m; 0.15 m + a fifth of
 * its width or an eighth of the span between its columns deep, at least 0.3 m, in 50 mm steps. Bars 150 mm apart:
 * across and along at the bottom (12 mm, 16 mm from 2.5 m wide) and 12 mm along at the top.
 */
function combined(i: Inputs, g: ReturnType<typeof grid>) {
  if (footDepth(i) > 1.5) return null; // not under deep footings (2026-12-17)
  const kg = (mm: number) => (mm * mm) / 162;
  const step = (x: number) => Math.round((x + 0.05) * 100) / 100;
  let best: { m3: number; sized: [number, number, number][]; len: number } | null = null;
  for (const [along, across, inLine, lines] of [[g.long, g.short, g.nx, g.ny], [g.short, g.long, g.ny, g.nx]]) {
    const len = Math.round((along + 1) * 100) / 100;
    const span = along / (inLine - 1);
    const spacing = across / (lines - 1);
    // Outer lines: 2 corners (1 part) and edge columns (2); inner lines: 2 edge columns (2) and inner ones (4).
    const sized: [number, number, number][] = [];
    for (const [n, parts] of [[2, 2 * (inLine - 1)], [lines - 2, 4 * (inLine - 1)]]) {
      if (n <= 0) continue;
      let w = 1; while (w * len < (i.footingLoad * parts * 1.1) / i.soilBearing - 1e-9) w = step(w);
      let h = 0.3; while (h < Math.max(0.15 + w / 5, span / 8) - 1e-9) h = step(h);
      sized.push([n, w, h]);
    }
    const outer = sized[0][1]; const inner = sized[1]?.[1] ?? outer;
    const clear = lines > 2 ? spacing - Math.max((outer + inner) / 2, inner) : spacing - outer;
    const area = sized.reduce((a, [n, w]) => a + n * len * w, 0);
    if (clear < 1.2 || area / g.floorM2 > 0.75) continue;
    const m3 = sized.reduce((a, [n, w, h]) => a + n * len * w * h, 0);
    if (!best || m3 < best.m3) best = { m3, sized, len };
  }
  if (!best) return null;
  const { len } = best;
  let m3 = 0; let steel = 0; let lean = 0; let pits = 0; let deepest = 0; let forms = 0;
  for (const [n, w, h] of best.sized) {
    const mm = w >= 2.5 ? 16 : 12;
    const across = Math.floor((len - 0.15) / 0.15 + 1e-9) + 1;
    const alongBars = Math.floor((w - 0.15) / 0.15 + 1e-9) + 1;
    m3 += n * len * w * h;
    steel += n * (across * (w - 0.15 + 0.2) * kg(mm) + alongBars * (len - 0.15 + 0.2) * (kg(mm) + kg(12)));
    lean += n * (len + 0.15) * (w + 0.15) * 0.075;
    pits += n * (len + 0.6) * (w + 0.6) * (footDepth(i) + 0.15);
    forms += n * 2 * (len + w) * h;
    deepest = Math.max(deepest, h);
  }
  m3 += g.nx * g.ny * i.columnWidth * i.columnDepth * Math.max(0, footDepth(i) - deepest);
  const scale = i.capConcrete / m3;
  return { capKg: steel * scale, lean: lean * scale, pits, deepest, raft: null as { a: number; b: number; h: number } | null, forms: forms as number | null, m3, kg: steel };
}

function raft(i: Inputs, g: ReturnType<typeof grid>) {
  const a = Math.round((g.long + 1) * 100) / 100; const b = Math.round((g.short + 1) * 100) / 100;
  const edges = 2 * (g.nx - 2) + 2 * (g.ny - 2); const inner = (g.nx - 2) * (g.ny - 2);
  const floors = i.buildingFloors ?? i.floors;
  let h = 0.3; while (h < Math.min(1, 0.25 + 0.05 * floors) - 1e-9) h = Math.round((h + 0.05) * 100) / 100;
  // Since 2026-12-17: the raft's own weight (24 kN/m³) on the soil, in place of the 10%.
  if ((i.footingLoad * (4 + 2 * edges + 4 * inner) + a * b * h * 24) / (a * b) > i.soilBearing) return null;
  const kg = (mm: number) => (mm * mm) / 162;
  const both = (mm: number) => ((Math.floor((b - 0.15) / 0.15 + 1e-9) + 1) * (a - 0.15 + 0.2) + (Math.floor((a - 0.15) / 0.15 + 1e-9) + 1) * (b - 0.15 + 0.2)) * kg(mm);
  const m3 = a * b * h + g.nx * g.ny * i.columnWidth * i.columnDepth * Math.max(0, footDepth(i) - h);
  const scale = i.capConcrete / m3;
  return { capKg: (both(16) + both(12)) * scale, lean: (a + 0.15) * (b + 0.15) * 0.075 * scale, pits: (a + 0.6) * (b + 0.6) * (footDepth(i) + 0.15), deepest: h, raft: { a, b, h } as { a: number; b: number; h: number } | null, forms: null as number | null,
    m3, kg: both(16) + both(12) };
}

/** Combined footings or the raft, whichever has less concrete plus steel (100 kg taken as 1 m³), before scaling. */
function cheaperOf<T extends { m3: number; kg: number }>(c: T | null, r: T | null): T | null {
  if (!c || !r) return c ?? r;
  return c.m3 + c.kg / 100 <= r.m3 + r.kg / 100 ? c : r;
}

/** The column grid of the preliminary design, worked out on its own: rows of columns at most maxColumnSpan (5 m) apart. */
function grid(i: Inputs) {
  const floorM2 = i.units * unitM2(i);
  const long = Math.sqrt(floorM2 * 1.3);
  const short = floorM2 / long;
  const span = Number(i.maxColumnSpan) > 0 ? Number(i.maxColumnSpan) : 5; // the engineer's longest span (2026-12-20)
  const nx = Math.max(2, Math.ceil(long / span) + 1); const ny = Math.max(2, Math.ceil(short / span) + 1);
  return { floorM2, long, short, nx, ny };
}

/** One run of beam, bar by bar: bottom and top bars with laps, extra top bars near the columns, and the rings in each span. */
function beamKg(i: Inputs, b: number, h: number, length: number, symmetric: boolean) {
  if (!(b > 0) || !(h > 0) || !(length > 0)) return 0;
  const kg = (mm: number) => (mm * mm) / 162;
  const main = i.beamBarMm ?? (h >= 0.5 ? 20 : 16);
  const ring = i.beamStirrupMm ?? (main >= 16 ? 10 : 8);
  const d = h - 0.04 - ring / 1000 - main / 2000;
  const one = (Math.PI * main * main) / 4;
  let bottom = 2; while (bottom * one < 0.008 * b * d * 1e6 - 1e-6) bottom += 1;
  let topNeeded = 2; while (topNeeded * one < 0.006 * b * d * 1e6 - 1e-6) topNeeded += 1;
  const top = symmetric ? bottom : 2;
  const extra = symmetric ? 0 : topNeeded - 2;
  const g = grid(i);
  const span = (g.long / (g.nx - 1) + g.short / (g.ny - 1)) / 2;
  const clear = Math.max(0.5, span - (i.columnWidth ?? 0.3));
  const tidy = (m: number) => Math.max(0.075, Math.floor(m * 100 + 1e-7) / 100);
  const near = i.beamStirrupCloseAt ? i.beamStirrupCloseAt / 1000 : tidy(Math.min(d / 4, 0.008 * main, 0.024 * ring, 0.3));
  const mid = i.beamStirrupAt ? i.beamStirrupAt / 1000 : tidy(Math.min(d / 2, 0.3));
  const zone = Math.min(2 * h, clear / 2);
  const perSpan = 2 * Math.ceil(zone / near - 1e-9) + Math.max(0, Math.ceil((clear - 2 * zone) / mid - 1e-9)) + 1;
  const rings = Math.ceil(perSpan * (length / span) - 1e-9);
  const withLaps = length * (1 + (0.05 * main) / 12);
  return (bottom + top) * withLaps * kg(main) + extra * (length * 2 / 3) * kg(main)
    + rings * (2 * (b - 0.08) + 2 * (h - 0.08) + 0.25) * kg(ring);
}

/**
 * Column sides on one floor (0 = ground): above 3 floors, unless turned off, every 3 floors the column is sized for the
 * floors above it, each side by the square root of that share, rounded up to 50 mm, at least 300 mm, never larger.
 */
function sides(i: Inputs, floor: number): [number, number] {
  if (i.columnTaper === false || i.floors <= 3) return [i.columnWidth, i.columnDepth];
  const share = (i.floors - 3 * Math.floor(floor / 3)) / i.floors;
  const one = (x: number) => Math.min(x, Math.max(Math.min(x, 0.3), Math.round(Math.ceil(x * Math.sqrt(share) / 0.05 - 1e-9) * 0.05 * 100) / 100));
  return [one(i.columnWidth), one(i.columnDepth)];
}

function separate(given: Inputs) {
  // Step 6: load-bearing brick walls (chosen, or on automatic up to 2 floors and 400 sq ft with no foundation type
  // chosen) have no columns, beams, caps or piles; a brick strip footing under the walls and an RCC band on them.
  const lb = given.structure === 'loadBearing'
    || (given.structure !== 'frame' && (given.foundationType ?? 'auto') === 'auto' && given.floors <= 2 && given.units * given.unitArea <= 400
      // 2026-12-20, the piling switch: "yes" on 2 floors makes a small job a frame on piles.
      && !(given.floors === 2 && given.withPiling === 'yes'));
  const i: Inputs = lb ? { ...given, columnCount: 0, beamLength: 0, capConcrete: 0, pileCount: 0, wallUnderBeam: null } : given;
  let bandM3 = 0; let bandLen = 0; let stripLen = 0; let stripSolid = 0;
  let concrete = 0; let columnConcrete = 0; let wall = 0; let plaster = 0; let area = 0; let openings = 0; let beamKgAll = 0; let slabKg = 0;
  let stairs = 0; let lift = 0; let forms = 0; let lintelAll = 0; let lintelM3 = 0; let dpcM2 = 0;
  // Foundation, built once.
  const cross = i.pileShape === 'square' ? i.pileDia * i.pileDia : (Math.PI * i.pileDia * i.pileDia) / 4;
  const pile = cross * i.pileLength * i.pileCount;
  concrete += pile + i.capConcrete;
  const g = grid(i);
  const footprint = g.floorM2;
  // Grade beams, at least 250 x 450 mm, and the ground-floor slab, 125 mm on the ground.
  // They run only along the column lines: ny lines along the length and nx across, never longer than the floor beams.
  const gbW = Math.max(0.25, i.beamWidth); const gbD = Math.max(0.45, i.beamDepth);
  const gbL = Math.min(i.beamLength, g.ny * g.long + g.nx * g.short);
  // Load-bearing walls: 75 mm of plain concrete on the soling, no lean concrete and no bars (after step 9).
  concrete += gbL * gbW * gbD + footprint * (lb ? 0.075 : 0.125);
  let lean = lb ? 0 : (gbW + 0.15) * 0.075 * gbL + footprint * 0.075;
  const perimeter = 2 * (g.long + g.short);
  const parapet = perimeter * 1 * 0.127;
  // The brick outer wall: the perimeter less the edge columns standing in it (corners and edges of the grid, in
  // proportion when the column count differs), each its side averaged over the floors.
  const gridColumns = g.nx * g.ny;
  const edgeColumns = gridColumns > 0 ? i.columnCount * (gridColumns - Math.max(0, g.nx - 2) * Math.max(0, g.ny - 2)) / gridColumns : 0;
  let sideSum = 0;
  for (let floor = 0; floor < i.floors; floor += 1) { const [cw, cd] = sides(i, floor); sideSum += (cw + cd) / 2; }
  const outerWallM = Math.max(0, perimeter - edgeColumns * (i.floors > 0 ? sideSum / i.floors : 0));
  let walls = 0;
  if (i.autoWall) {
    for (let unit = 0; unit < i.units; unit += 1) {
      walls += i.bedrooms * i.wallPerBedroom;
      walls += i.washrooms * i.wallPerWashroom;
      walls += i.kitchens * i.wallPerKitchen;
      walls += i.balconies * i.wallPerBalcony;
    }
  } else walls = i.wallLength;
  // The ground floor: parking (a guard room and a toilet: 20 m of wall, 4 m² of openings), one house (built like a
  // floor of flats), or flats, maybe another number of them (the room walls change, the outer walls stay).
  const use = i.groundUse === 'parking' || i.groundUse === 'house' ? i.groundUse : 'flats';
  // With one floor the ground floor is the only floor: it has the flats per floor.
  // Since 2026-12-17 (the owner's decision) a 1-floor building uses the ground floor's own number of flats too.
  const groundFlats = use === 'flats' ? Math.max(1, Math.round(i.groundUnits ?? i.units)) : use === 'house' ? i.units : 0;
  const roomWalls = (u: number) => u * (i.bedrooms * i.wallPerBedroom + i.washrooms * i.wallPerWashroom + i.kitchens * i.wallPerKitchen + i.balconies * i.wallPerBalcony);
  const homes = i.units * (i.floors - 1) + (use === 'parking' ? 0 : use === 'house' ? 1 : groundFlats);
  // Each brick with its joints, in metres.
  const oneBrick = ((i.brickLength + i.brickJoint) / 1000) * ((i.brickWidth + i.brickJoint) / 1000) * ((i.brickHeight + i.brickJoint) / 1000);
  const bricks = i.bricksPerM3 === null ? 1 / oneBrick : i.bricksPerM3;
  // Slab bars: 10 mm unless the engineer says otherwise, never sparser than 0.18% or 3 times the thickness or 450 mm.
  const slabMm = i.slabBarMm ?? 10;
  const sparsest = Math.min(3 * i.slabThickness, 0.45, ((Math.PI * slabMm * slabMm) / 4) / (0.0018 * i.slabThickness * 1e6));
  const across = Math.min(i.slabBarAt ? i.slabBarAt / 1000 : 0.15, sparsest);
  const along = Math.min(across + 0.05, sparsest);
  const slabKgPerM2 = (1 / across + 2 / along) * (slabMm * slabMm / 162) * 1.1;
  // A stair between two floors: two flights of steps with a 150 mm waist, and two landings. From step 4 of the plan,
  // one below every floor but the ground floor when the building has stairs ("auto" from 2 floors), and one more up to
  // the roof when that is ticked.
  const risers = Math.max(2, Math.round(i.columnHeight / 0.15));
  const going = (Math.ceil(risers / 2) - 1) * 0.25;
  const oneStair = 2 * Math.hypot(going, i.columnHeight / 2) * 1.2 * 0.15 + 0.5 * i.columnHeight * 0.25 * 1.2 + 2 * 2.5 * 1.2 * 0.15;
  // The switches: lift and generator automatic, yes or no; the rest on unless turned off.
  const hasLift = i.withLift === 'yes' || (i.withLift !== 'no' && i.floors >= 6);
  const hasGenerator = i.withGenerator === 'yes' || (i.withGenerator !== 'no' && hasLift);
  const stairsHere = i.withStair === 'yes' || (i.withStair !== 'no' && i.floors >= 2);
  const flightsBelow = (floor: number) => (floor > 0 && stairsHere ? 1 : 0) + (floor === i.floors - 1 && i.withRoofStair === true ? 1 : 0);
  // A high-rise building (over 33 m, since 2026-12-18): concrete core walls 250 mm thick up to 60 m, 300 mm up to
  // 90 m, 350 mm above, round every lift and every stair; at least two lifts; the fire system always in. Lifts: one for
  // every 40 homes and every 7,500 m² of floor.
  const tall = i.floors * i.columnHeight > 33 + 1e-9;
  // The engineer may enter the wall thickness and which shafts are concrete (2026-12-20); empty keeps the rule above.
  const coreT = Number(i.coreWallMm) > 0 ? Number(i.coreWallMm) / 1000
    : !tall ? 0.2 : i.floors * i.columnHeight <= 60 + 1e-9 ? 0.25 : i.floors * i.columnHeight <= 90 + 1e-9 ? 0.3 : 0.35;
  const lifts = hasLift ? Math.max(1, Math.ceil(homes / 40 - 1e-9), Math.ceil(i.floors * i.units * unitM2(i) / 7500 - 1e-9), tall ? 2 : 1) : 0;
  // One shared core (2026-12-20): the lifts in one bank share the walls between them; each stair (at most two) shares
  // one lift-side wall with the bank. The core's walls stand where inner brick walls would be.
  const coreStairs = i.coreStairWalls === 'yes' || (i.coreStairWalls !== 'no' && tall) ? i.stairCount : 0;
  const coreLifts = i.coreLiftWalls === 'no' ? 0 : lifts;
  const liftRun = coreLifts > 0 ? lifts * 2 * (2.1 + coreT + 2.4 + coreT) - (lifts - 1) * (2.4 + coreT) - lifts * 1.1 : 0;
  const stairRun = coreStairs * (2 * (2.5 + coreT + going + 2.4 + coreT) - 1.1);
  const coreRun = liftRun + stairRun - (coreLifts > 0 ? Math.min(coreStairs, 2) * (2.4 + coreT) : 0);
  for (let floor = 0; floor < i.floors; floor += 1) {
    const [cw, cd] = sides(i, floor);
    const size = i.units * unitM2(i);
    area += size;
    concrete += size * i.slabThickness; // the whole floor, including where beams and columns pass through it
    slabKg += size * slabKgPerM2;
    const clear = i.columnHeight - i.slabThickness; // from the floor up to the underside of the slab
    concrete += i.columnCount * cw * cd * clear;
    columnConcrete += i.columnCount * cw * cd * clear;
    const drop = i.beamDepth - i.slabThickness; // the part of the beam that hangs below the slab
    if (drop > 0) concrete += i.beamLength * i.beamWidth * drop;
    concrete += oneStair * i.stairCount * flightsBelow(floor);
    stairs += oneStair * i.stairCount * flightsBelow(floor);
    if (coreRun > 0) {
      const liftFloor = coreRun * coreT * i.columnHeight + liftRun * coreT * 1.5 / i.floors;
      concrete += liftFloor;
      lift += liftFloor;
    }
    forms += 2 * (cw + cd) * clear * i.columnCount + (2 * Math.max(0, drop) + i.beamWidth) * i.beamLength
      + i.stairCount * flightsBelow(floor) * 12 * oneStair / 2.3;

    const height = i.wallHeight > clear ? clear : i.wallHeight;
    const flatsHere = floor === 0 ? groundFlats : i.units;
    const parkingHere = floor === 0 && use === 'parking';
    const allWallsHere = parkingHere ? 20 : flatsHere === i.units ? walls
      : i.autoWall ? roomWalls(flatsHere) : i.wallLength * (perimeter + roomWalls(flatsHere)) / (perimeter + roomWalls(i.units));
    const outerHere = parkingHere ? 0 : Math.min(outerWallM, allWallsHere);
    const wallsHere = allWallsHere - Math.min(coreRun, allWallsHere - outerHere);
    const face = wallsHere * height;
    // Doors and windows: the value entered, or the owner's sizes for each room (main 1.89, living 4.5, bedroom 1.68 + 1.8,
    // washroom 1.47 + 0.36, kitchen 1.68 + 1.08, balcony 1.89).
    // One room (step 6): a door of 1.89 and a window of 1.8, both in its outer walls.
    const fromRooms = i.buildingType === 'room' ? flatsHere * (1.89 + 1.8)
      : flatsHere * (1.89 + 4.5 + i.bedrooms * 3.48 + i.washrooms * 1.83 + i.kitchens * 2.76 + i.balconies * 1.89);
    const holes = Math.min(parkingHere ? 4 : i.openingArea === null ? fromRooms : i.openingArea * flatsHere / i.units, face);
    openings += holes;
    plaster += (face - holes) * i.plasterFaces;
    // The beam replaces the top of the wall, from the underside of the beam up to the top of the wall.
    const beamBottom = i.columnHeight - i.beamDepth;
    const hidden = height > beamBottom ? height - beamBottom : 0;
    const beamLengthOnWall = Math.min(i.wallUnderBeam === null ? 0 : i.wallUnderBeam, wallsHere, i.beamLength);
    // Step 5: the outer walls (at most all the walls; none on a parking floor) at the outer thickness, the rest at the
    // inner one. Windows, ventilators and balcony doors are in the outer walls (or, with the architect's total, a share
    // by length); what does not fit in one wall goes in the other.
    const innerHere = wallsHere - outerHere;
    const outerT = i.outerWallThickness ?? i.wallThickness;
    const outerWish = parkingHere || wallsHere <= 0 ? 0
      : i.openingArea === null ? (i.buildingType === 'room' ? flatsHere * (1.89 + 1.8) : flatsHere * (4.5 + i.bedrooms * 1.8 + i.washrooms * 0.36 + i.kitchens * 1.08 + i.balconies * 1.89))
      : holes * outerHere / wallsHere;
    const innerHoles = Math.min(holes - Math.min(outerWish, outerHere * height, holes), innerHere * height);
    const outerHoles = holes - innerHoles;
    const outerFace = Math.max(0, outerHere * height - outerHoles);
    const innerFace = Math.max(0, innerHere * height - innerHoles);
    const thick = outerFace + innerFace > 1e-9 ? (outerFace * outerT + innerFace * i.wallThickness) / (outerFace + innerFace)
      : wallsHere > 0 ? (outerHere * outerT + innerHere * i.wallThickness) / wallsHere : i.wallThickness;
    const solid = outerFace * outerT + innerFace * i.wallThickness;
    const replaced = beamLengthOnWall * hidden * Math.min(i.beamWidth, thick);
    // Combined round (2026-12-21): a lintel over the openings, 150 mm deep, as long as the openings' area over 1.5 m
    // high plus a quarter for the ends, in place of brickwork that is left (never more), at the wall's thickness.
    const lintelLen = holes > 0 ? (holes / 1.5) * 1.25 : 0;
    const underBeams = Math.min(replaced / Math.max(1e-12, thick), Math.max(0, face - holes));
    const lintelFace = Math.min(lintelLen * 0.15, Math.max(0, face - holes - underBeams));
    lintelAll += lintelFace / 0.15; lintelM3 += lintelFace * thick; // only the lintel that fits
    const brickHere = Math.max(0, solid - replaced) - lintelFace * thick;
    if (!lb) wall += brickHere;
    if (lb) {
      // The band: 150 mm of the wall's thickness on every floor; the strip footing under the ground floor's walls.
      // It takes the place of its own floor's brickwork only, never more (2026-12-21).
      const perMetre = outerHere * outerT + innerHere * i.wallThickness;
      bandM3 += perMetre * 0.15; bandLen += wallsHere;
      wall += Math.max(0, brickHere - perMetre * 0.15);
      if (floor === 0) { stripLen = wallsHere; stripSolid = perMetre; }
    }
    // The damp-proof course: the ground floor's walls, length × thickness (combined round).
    if (floor === 0) dpcM2 = outerHere * (i.outerWallThickness ?? i.wallThickness) + (wallsHere - outerHere) * i.wallThickness;
  }
  concrete += bandM3 + lintelM3;
  const stripBrick = lb ? 2 * stripSolid * 0.6 : 0;
  if (lb) lean += (2 * stripSolid + 0.15 * stripLen) * 0.075;
  const trench = lb ? (2 * stripSolid + 0.3 * stripLen) * 0.9 : 0;
  beamKgAll = beamKg(i, i.beamWidth, i.beamDepth, i.beamLength * i.floors, false);
  const groundKg = lb ? 0 : footprint * (2 / 0.2) * (100 / 162) * 1.1;
  const frameKg = beamKgAll + beamKg(i, gbW, gbD, gbL, true) + slabKg + groundKg + stairs * 80 + lift * 100 + bandLen * 4.3 + lintelAll * 4.3;
  plaster += 2 * perimeter; // the parapet, both faces
  forms += Math.max(0, area - i.beamWidth * i.beamLength * i.floors) + (lift > 0 ? 2 * lift / coreT : 0) + 2 * gbD * gbL + 2 * 0.15 * bandLen
    + lintelM3 / 0.15 + 2 * 0.15 * lintelAll; // the lintels' soffit and sides
  // Piles and caps use the bar list; footings without one use the steel per m³.
  const found = foundationSteel(i);
  const feet = footings(i);
  const capDepth = found ? Math.max(0.75, 2 * i.pileDia) : feet ? feet.deepest : 0;
  const raft = feet?.raft ?? found?.raft;
  if (raft && i.capConcrete > 0) forms += 2 * (raft.a + raft.b) * raft.h;
  else if (feet?.forms != null && i.capConcrete > 0) forms += feet.forms; // combined footings: each one's own edge
  else if ((found || feet) && i.capConcrete > 0) {
    const caps = Math.max(1, i.columnCount);
    forms += caps * 4 * Math.sqrt(i.capConcrete / capDepth / caps) * capDepth;
  }
  const pileMix = found ? found.poured : pile;
  const mixed = concrete - pile + pileMix;
  const leanAll = lean + (found ? found.lean : feet ? feet.lean : 0);
  // Columns: bars by the column rules, floor by floor, with starter bars in the caps.
  let columnKg = 0;
  if (i.columnCount > 0) {
    const h = i.columnHeight;
    const barsOf = (b: number, d: number) => {
      const bar = i.columnBarMm ?? (Math.min(b, d) >= 0.4 ? 20 : 16);
      let bars = 4;
      while (bars * Math.PI * bar * bar / 4 < 0.015 * b * d * 1e6 - 1e-6 || bars % 2) bars += 1;
      if (i.columnBars) bars = i.columnBars;
      return { bar, bars };
    };
    let one = 0;
    for (let floor = 0; floor < i.floors; floor += 1) {
      const [b, d] = sides(i, floor);
      const { bar, bars } = barsOf(b, d);
      const end = Math.max(b, d, h / 6, 0.45);
      const gap = i.columnTieAt ? i.columnTieAt / 1000 : Math.floor(Math.min(0.016 * bar, 0.48, b, d, 0.3) / 0.025 + 1e-9) * 0.025;
      const ties = 2 * Math.ceil(end / 0.1 - 1e-9) + Math.max(0, Math.ceil((h - 2 * end) / gap - 1e-9)) + 1;
      one += bars * (h + 0.05 * bar) * bar * bar / 162 + ties * (2 * (b + d - 0.16) + 0.25) * 100 / 162;
    }
    // Starter bars: those of the ground-floor column.
    const { bar, bars } = barsOf(i.columnWidth, i.columnDepth);
    if (found) one += bars * (capDepth - 0.075 + 0.012 * bar) * bar * bar / 162;
    if (feet) one += bars * (footDepth(i) - 0.075 + 0.012 * bar) * bar * bar / 162;
    columnKg = one * i.columnCount;
  }
  void columnConcrete;
  const steelNet = frameKg + columnKg + (found ? found.pileKg + found.capKg : feet ? feet.capKg : (pile + i.capConcrete) * i.steelPerM3);
  const pileSteel = found ? found.pileKg : pile * i.steelPerM3;
  // Step 5: tiles are their own tick; tiled washroom and kitchen walls get no plaster (nor paint); floors without
  // tiles get a plain cement floor on the same 25 mm bed.
  const tiled = i.withTiles === true;
  const builtFlats = i.units * (i.floors - 1) + groundFlats;
  const wallTiles = tiled ? builtFlats * (i.washrooms * 18 + i.kitchens * 6) + (use === 'parking' ? 18 : 0) : 0;
  plaster = Math.max(0, plaster - wallTiles);
  const mortar = (wall + parapet + stripBrick) * i.mortarRatio / 1.33; // the ratio is dry mortar; cement and sand are per m³ of wet mortar
  const plasterAll = plaster + area * 0.5; // ceilings take half the plaster of a wall
  const extra = (100 + i.waste) / 100;
  const extraSteel = (100 + i.wasteSteel) / 100;
  const whole = (x: number) => Math.ceil(x - 1e-9);
  const stoneFrame = i.aggregate === 'stone' || (i.aggregate !== 'brick' && i.floors >= 5);
  const frameMix = mixed - pileMix;
  const floorTiles = tiled ? area - (use === 'parking' ? footprint : 0) : 0;
  // The bed under the tiles (and a parking floor's cement floor): 25 mm under floors, 12 mm behind walls, of wet 1:4
  // mortar at 7.3 bags and 1.02 m3 of sand a m3, and 0.01 bag a m2 of slurry.
  const bedFloor = floorTiles + (!tiled ? area : use === 'parking' ? footprint : 0);
  const bedM3 = bedFloor * 0.025 + wallTiles * 0.012;
  const bedCement = bedM3 * 7.3 + (bedFloor + wallTiles) * 0.01;
  const bedSand = bedM3 * 1.02;
  const buy = {
    cement: whole((mixed * i.cementPerM3 + leanAll * 4.4 + mortar * i.mortarCement + plasterAll * i.plasterCement + bedCement) * extra),
    sand: mixed * i.sandPerM3 * extra,
    local_sand: (leanAll * 0.46 + mortar * i.mortarSand + plasterAll * i.plasterSand + bedSand) * extra,
    stone: (pileMix + (stoneFrame ? frameMix : 0)) * i.stonePerM3 * extra,
    brick_chips: (leanAll * 0.92 + (stoneFrame ? 0 : frameMix * i.stonePerM3)) * extra,
    steel: steelNet * extraSteel,
    bricks: whole(((wall + parapet + stripBrick) * bricks + footprint * 32) * extra),
    tiles: (floorTiles + wallTiles) * extra,
  };
  const materials = buy.cement * i.rateCement + buy.sand * i.rateSand + buy.local_sand * i.rateLocalSand + buy.stone * i.rateStone
    + buy.brick_chips * i.rateBrickChips + buy.steel * i.rateSteel + buy.bricks * i.rateBricks + buy.tiles * i.rateTiles;
  const rate = i.pileType === 'precast' ? i.ratePrecastPile : i.rateBoredPile;
  const mixWith = (coarse: number) => i.cementPerM3 * i.rateCement + i.sandPerM3 * i.rateSand + i.stonePerM3 * coarse;
  const leanRate = 4.4 * i.rateCement + 0.46 * i.rateLocalSand + 0.92 * i.rateBrickChips;
  const pileParts = pileMix * mixWith(i.rateStone) * extra + pileSteel * i.rateSteel * extraSteel;
  const payPilesTwice = i.pileLabourIncluded && rate !== null && i.pileCount > 0;
  // Each task's own labour rate, if it has one, replaces the general rate for its materials.
  const parts: [number, number | null][] = [
    [(frameMix * mixWith(stoneFrame ? i.rateStone : i.rateBrickChips) + leanAll * leanRate) * extra + (steelNet - pileSteel) * i.rateSteel * extraSteel, i.labourConcrete],
    [extra * (((wall + parapet + stripBrick) * bricks + footprint * 32) * i.rateBricks + mortar * i.mortarCement * i.rateCement + mortar * i.mortarSand * i.rateLocalSand), i.labourBrick],
    [extra * plasterAll * (i.plasterCement * i.rateCement + i.plasterSand * i.rateLocalSand), i.labourPlaster],
    [buy.tiles * i.rateTiles + extra * (bedCement * i.rateCement + bedSand * i.rateLocalSand), i.labourTile],
  ];
  let labour = ((materials - (payPilesTwice ? pileParts : 0)) * i.labourPct) / 100;
  for (const [cost, rate2] of parts) if (rate2 !== null) labour += (cost * rate2) / 100 - (cost * i.labourPct) / 100;
  // The bored rate is for a 508 mm pile, and goes with the width.
  const piling = rate === null ? 0 : rate * i.pileLength * i.pileCount * (i.pileType === 'precast' || !(i.pileDia > 0) ? 1 : i.pileDia / 0.508);
  // Work priced as finished work.
  const flats = homes;
  const people = flats * 5;
  // The land is entered in katha (720 sq ft), sq ft or decimal (435.6 sq ft).
  const side = i.plotKatha ? Math.sqrt(i.plotKatha * ({ katha: 720, sqft: 1, decimal: 435.6 } as Record<string, number>)[i.landUnit]) * 0.3048 : 0;
  const pileRaft = !feet && found?.raft && i.capConcrete > 0 ? found.raft : null;
  // Load-bearing walls: the strip footing's trench.
  // Combined round: only the trench along the walls.
  const dug = lb ? trench : feet && i.capConcrete > 0 ? Math.max(footprint, feet.pits + footprint * 0.45)
    // A pile raft's pit is the raft and 300 mm all round, when that is more than the building.
    : Math.max(footprint, pileRaft ? (pileRaft.a + 0.6) * (pileRaft.b + 0.6) : 0) * (Math.max(found && i.capConcrete > 0 ? capDepth : 0, 0.85) + 0.15);
  const on = (k: string) => i[k] !== false;
  const yes = (k: string) => i[k] === true;
  // Sand under the ground floor: the raised height less the slab (0.125), lean (0.075) and soling (0.075) on it, less the grade beams below them.
  // Load-bearing walls: less the plain concrete (0.075) and the soling (0.075).
  const layers = lb ? 0.15 : 0.275;
  const sandFill = i.fillDepth > layers ? Math.max(0, footprint * (i.fillDepth - layers) - gbW * gbL * Math.max(0, Math.min(gbD, i.fillDepth) - layers)) : 0;
  const pileSite = i.pileCount * ((on('withPileHead') ? i.ratePileHead : 0) + (on('withIntegrity') ? i.rateIntegrity : 0))
    + (i.pileLoadTest === true && i.pileCount > 0 ? Math.ceil(i.pileCount / 100) * i.rateLoadTest : 0);
  // Excavation and sand filling each have their own switch (step 4).
  const otherWork = (on('withEarthwork') ? dug * i.rateEarthwork : 0) + (on('withFilling') ? sandFill * i.rateFilling : 0)
    + (on('withShuttering') ? forms * i.rateShuttering : 0)
    + (on('withRoof') ? footprint * i.rateRoof : 0)
    // Combined round (2026-12-21): each item has its own switch, on only when ticked; the finishes switch no longer
    // hides paint and doors, and the tanks no longer follow the water lines. The DPC is a work of its own.
    + (yes('withPaint') ? (plaster + area) * i.ratePaint : 0) + (yes('withDoors') ? openings * i.rateDoors : 0)
    + (yes('withWater') ? (builtFlats * (i.washrooms + i.kitchens) + (use === 'parking' ? 1 : 0)) * i.ratePlumbing : 0)
    + (yes('withWaterTank') ? people * 0.27 * i.rateWaterTank : 0) + (yes('withSeptic') ? people * i.rateSeptic : 0)
    + (yes('withDpc') && i.noGround !== true ? dpcM2 * i.rateDpc : 0)
    + (yes('withElectrical') ? area / (0.3048 * 0.3048) * i.rateElectrical : 0)
    + lifts * i.rateLift + (hasGenerator ? i.rateGenerator : 0)
    + (i.withBoundary !== false ? Math.max(0, 4 * side - 4) * i.rateBoundary : 0)
    // Site costs: every pile head broken and tested, 1 load test in 100 piles when planned, all dug soil carted away,
    // a substation and fire system from 6 floors (or as chosen), and the fees as one amount.
    + pileSite
    + (on('withCarting') ? dug * i.rateCarting : 0)
    + (i.withSubstation === 'yes' || (i.withSubstation !== 'no' && i.floors >= 6) ? i.rateSubstation : 0)
    + (tall || i.withFire === 'yes' || (i.withFire !== 'no' && i.floors >= 6) ? area / (0.3048 * 0.3048) * i.rateFire : 0)
    + (on('withFees') ? i.feesAmount : 0);
  // The contingency on the piles: a share of everything the piles cost, as its own line of work.
  const pileCost = pileParts * (payPilesTwice ? 1 : 1 + i.labourPct / 100) + piling + pileSite;
  const works = otherWork + (i.pileCount > 0 && pileCost > 0 ? (pileCost * (i.foundationContingencyPct || 0)) / 100 : 0);
  return { concrete, wall, plaster, buy, materials, labour, piling, works, total: materials + labour + piling + works };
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
        ['labour', app.cost.labour, other.labour], ['piling', app.cost.pilingWork, other.piling], ['works', app.cost.works.total, other.works],
        ['total', app.cost.total, other.total],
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
        // One more column takes the place of some wall. When the random rates make the brick work's labour for a cubic metre
        // dearer than the concrete work's, the labour saved on the wall can be more than the column adds, the same as for
        // the beam above. Only then. The column's bars are taken as 1.5% steel (piling.ts), its ties left out.
        if (key === 'columnCount' && brickLabourM3(i) > concreteLabourM3(i)) continue;
        // With the wall length fixed, a larger floor has a longer outside wall, so more of that fixed length is outside
        // wall. Only when the inside walls are thicker than the outside walls can that make the walls smaller.
        if (key === 'unitArea' && i.wallThickness > (i.outerWallThickness ?? i.wallThickness)) continue;
        // From 5 floors the frame changes from brick chips to stone. With random rates, stone can be the cheaper one.
        if (key === 'floors' && i.aggregate === 'auto' && i.floors < STONE_FROM_FLOORS && more >= STONE_FROM_FLOORS) continue;
        // A bigger building moves its columns, so a fixed number of piles is shared out differently under the caps,
        // and with the cap concrete fixed the cap steel can drop a little (the same as for the pile count).
        if (key === 'unitArea' && i.pileCount > 0) continue;
        // One more column shares the piles out under more caps; caps that then cover less of the ground can stop being a
        // pile raft. With the cap concrete fixed, the cap steel can drop.
        if (key === 'columnCount' && i.pileCount > 0) continue;
        // With the wall length entered for a typical floor, a ground floor with other flats gets its walls in proportion
        // to the outside wall plus the room walls. A larger floor has a longer outside wall, so that share of the room
        // walls shrinks, and with many more flats on the ground floor (such as 15 against 2) its walls can drop a little.
        // Since 2026-12-17 a 1-floor building uses the ground floor's own number of flats too, so this holds from 1 floor
        // (found 2026-12-21, when the new fields moved the random values).
        if (key === 'unitArea' && !i.autoWall && i.groundUse === 'flats' && i.floors >= 1 && i.groundUnits !== null && i.groundUnits !== i.units) continue;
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
