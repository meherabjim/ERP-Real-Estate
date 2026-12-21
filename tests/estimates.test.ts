import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { bricksFromSize, calculateEstimate, canCompareCost, crewsFor, longAfterDays, homeArea, homeCount, MATERIAL_IDS, openingsFromRooms, partEstimate, scheduleWarnings, slabVolume, soilGuidance, syncDepths, wasteOf, type Inputs } from '../src/estimator/calc';
import { capDetail, capSize, columnDetail, foundation, pileDetail, pileGroups } from '../src/estimator/piling';
import { preliminaryDesign, quakeForces } from '../src/estimator/design';
import { autoPlan, smallestFlat } from '../src/estimator/autoplan';
import { FIELDS } from '../src/estimator/fields';
import { checkInputs, coverageText, groundFlat, landText, parseInputs, plotMisfitText, type Limits } from '../src/estimator/inputs';
import { fitRooms, fitSpace, roomPlanText, sizedLengths, withRoomsFitted } from '../src/estimator/space';
import { costName, NOT_INCLUDED, notIncluded, resultRows, wholeCost } from '../src/estimator/tables';
import { OLD_SCOPE, TestDb } from './helpers';

let db: TestDb;
let admin: string;
let contractor: string;
let base: Inputs;
/** The values that the older hand calculations used. */
let old: Inputs;
let limits: Limits;

beforeAll(async () => {
  db = await TestDb.create();
  admin = await db.user('super_admin');
  contractor = await db.user('contractor');
  const rows = await db.rpc<any[]>(admin, 'estimate_defaults');
  // The hand calculations below are for solid walls, so they enter no doors or windows. Left empty, the area is assumed from the rooms.
  // The hand calculations were made without a piling work rate, so it is left empty here. The default is checked below.
  base = { ...Object.fromEntries(rows.map((r) => [r.key, r.value])), openingArea: 0, rateBoredPile: null, // everything ticked, as these checks were written
    withElectrical: true, withWater: true, withFinishes: true, withBoundary: true,
    withCarting: true, withIntegrity: true, withFees: true, ...OLD_SCOPE };
  // The older hand calculations are for the frame above the ground only: no grade beams, ground floor, parapet or stairs.
  // They were made before the contingency on the piles, as saved estimates are, which get 0% (migration 4700).
  old = { ...base, pileCount: 16, bricksPerM3: 500, noGround: true, stairCount: 0, foundationContingencyPct: 0 };
  limits = Object.fromEntries(rows.map((r) => [r.key, r]));
});

const save = (user: string, inputs: Inputs = base, extra: Record<string, unknown> = {}) => db.rpc<string>(user, 'save_estimate', {
  p_id: null, p_revision: null, p_name: 'Test estimate', p_project: null, p_inputs: inputs, p_confirmed: {}, ...extra,
});

describe('calculations', () => {
  it('a 1 m x 1 m x 0.1 m slab is 0.1 m3 before waste', () => {
    expect(slabVolume(1, 0.1)).toBeCloseTo(0.1, 10);
    const r = calculateEstimate({
      ...old, floors: 1, units: 1, unitArea: 1 / 0.09290304, slabThickness: 0.1, pileCount: 0, beamLength: 0,
      columnCount: 0, capConcrete: 0, wallLength: 0, waste: 0,
    });
    expect(r.volumes.concreteTotal).toBeCloseTo(0.1, 10);
  });
  // These numbers come from a separate hand calculation, not from this code.
  it('matches a hand calculation for one floor', () => {
    const r = calculateEstimate(old);
    expect(r.volumes.concrete).toMatchObject({ cap: 12 });
    expect(r.volumes.concrete.pile).toBeCloseTo(59.346, 3);
    expect(r.volumes.concrete.column).toBeCloseTo(6.21, 6);
    expect(r.volumes.concrete.beam).toBeCloseTo(14.95, 6);
    expect(r.volumes.concreteTotal).toBeCloseTo(127.344, 3);
    expect(r.volumes.wall).toBeCloseTo(54.76875, 6);
    // Step 5: 120 m² of tiled walls (2 flats × (3 washrooms × 18 + 1 kitchen × 6)) get tiles instead of plaster: 862.5 before, 742.5 now (−120 m²).
    expect(r.volumes.plasterArea).toBeCloseTo(862.5 - 120, 6);
    // Mortar is 0.3 dry ÷ 1.33 = 0.2256 m³ wet per m³ of wall, so 30 fewer bags than when 0.3 was used as wet mortar.
    // Piles are poured with 0.6 m extra at the head and 10% extra for the hole, and 75 mm of lean concrete goes under the caps.
    // Concrete 1:1.5:3 (8 bags), lean concrete 1:3:6, plaster 0.09 bags a m² with the ceilings at half. It was 1,250 bags
    // with 6.5 bags a m³ and 0.25 bags a m² of plaster.
    // The bed under the tiles: 25 mm of 1:4 mortar under the floors and 12 mm behind the wall tiles, at 7.3 bags and
    // 1.02 m³ of sand a m³, and 0.01 bag a m² of slurry. It was 1,329 bags before the bed was counted.
    const bedM3 = r.volumes.tileArea * 0.025 + r.volumes.wallTileArea * 0.012;
    expect(r.quantities.bed.m3).toBeCloseTo(bedM3, 9);
    expect(r.quantities.bed.cement).toBeCloseTo(bedM3 * 7.3 + (r.volumes.tileArea + r.volumes.wallTileArea) * 0.01, 9);
    // Step 5, no plaster on the 120 m² of tiled walls: 120 × 0.09 × 1.05 = 11.34 bags, 11 whole bags fewer (1,398 → 1,387).
    expect([r.quantities.total.cement, r.quantities.total.bricks]).toEqual([1387, 28754]);
    // Step 5: 3,696,903 → 3,690,093 (−6,810): cement 11 bags × 500 = 5,500 and local sand 120 × 0.013 × 1.05 × 800 =
    // 1,310. At 11.34 bags the cement would be 5,670: the 170 taka gap is whole cement bags.
    expect(Math.round(r.cost.materials)).toBe(3690093); // 3,655,200 before the tile bed; 3,092,340 with stone at 3,200 and beam and slab steel at 100 kg a m³
    // Step 5: 6,008,460 → 5,969,947 (−38,513) = plaster materials 6,810 + plaster labour 25% of it 1,702.5 + paint on
    // the tiled walls 120 m² × 250 = 30,000 (38,512.5, rounded).
    expect(Math.round(r.cost.total)).toBe(5969947); // with 25% labour and the work priced as finished work
    // Step 5: 116 → 112 days: the plaster takes 30 days instead of 34 without the 120 m² of tiled walls.
    expect(r.labour.totalDays).toBe(112); // 103 before the ceilings were plastered
    expect(r.cost.shell + r.cost.interior).toBeCloseTo(r.cost.total, 6);
    expect(scheduleWarnings(r.labour)).toEqual([]);
  });
  it('works out the pile bars as an engineer does', () => {
    // 16 bored piles, 508 mm, 18.3 m. Main bars: 0.5% of 0.2027 m² = 1,013 mm², so 6 bars of 16 mm, each
    // 18.3 - 0.075 + 40 x 0.016 = 18.865 m plus one 0.8 m joint. Spiral: 10 mm on a 0.348 m circle, 40 turns at 75 mm
    // in the top 3 m and 102 at 150 mm below, 156.4 m plus 13 joints of 0.5 m. Rings: 12 mm, one every 2 m, 10 of them.
    const p = pileDetail(old)!;
    expect(p.bars.map((b) => [b.role, b.mm, b.count, Number(b.length.toFixed(3))])).toEqual([['main', 16, 6, 19.665], ['spiral', 10, 1, 162.892], ['rings', 12, 10, 1.312]]);
    expect(p.bars.map((b) => Number(b.kg.toFixed(2)))).toEqual([186.45, 100.55, 11.66]);
    expect(p.steelKg).toBeCloseTo(16 * 298.663, 2);
    expect(p.pouredM3).toBeCloseTo((59.346 + 16 * 0.20268 * 0.6) * 1.1, 2);
    expect(p.ties).toMatchObject({ kind: 'spiral', closeAt: 0.075, closeLength: 3, at: 0.15 });
    // A 24 inch pile gets 20 mm bars; a precast 16 inch square pile 1.25% steel, 4 bars on each side, and 8 mm ties.
    expect(pileDetail({ ...old, pileDia: 0.6096 })!.bars[0]).toMatchObject({ mm: 20, count: 6 });
    const pre = pileDetail({ ...old, pileType: 'precast', pileShape: 'square', pileDia: 0.4064 })!;
    expect(pre.bars[0]).toMatchObject({ mm: 20, count: 8 });
    expect(pre.bars[1]).toMatchObject({ role: 'ties', mm: 8 });
    // A 4-pile cap for 508 mm piles: 3 x 0.508 + 0.508 + 2 x 0.15 = 2.332 m square, 1.016 m deep.
    const cap = capSize(4, 0.508);
    expect([cap.a, cap.b, cap.h].map((x) => Number(x.toFixed(3)))).toEqual([2.332, 2.332, 1.016]);
    expect(capDetail({ ...old, pileCount: 0 })).toBeNull();
    // Columns: 300 x 300 mm, 1.5% steel = 1,350 mm², so 8 bars of 16 mm (even); ties at 100 mm over 0.5 m at each end.
    const col = columnDetail(old, 1)!;
    expect(col.bars[0]).toMatchObject({ role: 'main', mm: 16, count: 8 });
    expect(col.ties).toMatchObject({ closeAt: 0.1, closeLength: 0.5, at: 0.25 });
  });
  it('uses the same pile caps as the preliminary design', () => {
    for (const [units, unitArea, floors, perPile] of [[4, 1200, 10, 400], [2, 1520, 6, 600], [6, 900, 14, 350], [1, 800, 3, 500]]) {
      // The floors' load only: the earthquake piles are checked below.
      const i: Inputs = { ...old, units, unitArea, floors, withQuakePiles: false };
      const d = preliminaryDesign(i, calculateEstimate(i), perPile, i.pileDia);
      const used = { ...i, columnCount: d.columns, pileCount: d.piles!.total, capConcrete: d.piles!.capConcrete };
      const groups = pileGroups(used)!;
      for (const kind of ['corner', 'edge', 'inner'] as const) {
        for (const g of groups.filter((x) => x.kind === kind)) expect(g.piles).toBe(d.piles!.perColumn[kind]);
      }
      const caps = capDetail(used)!;
      // Caps that would cover most of the ground are one pile raft instead (the 10-floor building of 4 × 1,200 sq ft).
      if (caps.raft) expect(caps.groups).toHaveLength(1);
      else expect(caps.m3).toBeCloseTo(d.piles!.capConcrete, 6);
      expect(foundation({ ...used, capConcrete: caps.m3 }).capSteelKg).toBeCloseTo(caps.steelKg, 6);
      // One more pile goes to an inner column.
      const more = pileGroups({ ...used, pileCount: used.pileCount + 1 })!;
      expect(more.reduce((a, g) => a + g.piles * g.caps, 0)).toBe(used.pileCount + 1);
    }
  });
  it('adds piles under the edge and corner columns for earthquakes, from 4 floors, unless turned off', () => {
    // 2026-12-18: with no soil layers known the piles are now taken as in clay (group efficiency on all friction), and
    // the edge column's 4 piles then carry the sway too. This test checks the extra piles on sand-like friction, so
    // its soil is set to sand (pileClayShare 0); the clay case is the next test.
    const i: Inputs = { ...old, units: 4, unitArea: 1200, floors: 10, pileClayShare: 0 };
    const r = calculateEstimate(i);
    const off = preliminaryDesign({ ...i, withQuakePiles: false }, r, 400, i.pileDia).piles!;
    const on = preliminaryDesign(i, r, 400, i.pileDia).piles!;
    expect(off.quake).toBe(0);
    expect(on.perColumn.inner).toBe(off.perColumn.inner);
    expect(on.perColumn.edge).toBeGreaterThanOrEqual(off.perColumn.edge);
    expect(on.perColumn.corner).toBeGreaterThanOrEqual(off.perColumn.corner);
    expect(on.total).toBeGreaterThan(off.total);
    expect(on.total - off.total).toBe(on.quake);
    // The push on an edge column is the earthquake's share, added to its two parts of the floors' load.
    const d = preliminaryDesign(i, r, 400, i.pileDia);
    const push = quakeForces(i, r).added;
    expect(on.perColumn.edge).toBe(Math.max(off.perColumn.edge, Math.ceil((2 * d.onePart + push) / 400 - 1e-9)));
    // The extra piles go to the edge and corner caps.
    const groups = pileGroups({ ...i, columnCount: d.columns, pileCount: on.total, quakePiles: on.quake })!;
    const of = (kind: string) => groups.filter((g) => g.kind === kind).reduce((a, g) => a + g.piles * g.caps, 0);
    expect(of('inner')).toBe(off.perColumn.inner * (d.columnsX - 2) * (d.columnsY - 2));
    // A low building is left as it was.
    const low: Inputs = { ...i, floors: 3 };
    expect(preliminaryDesign(low, calculateEstimate(low), 400, i.pileDia).piles!.quake).toBe(0);
  });
  it('with no soil layers known (taken as clay), the 4 piles of an edge column already carry the earthquake push (2026-12-18)', () => {
    const i: Inputs = { ...old, units: 4, unitArea: 1200, floors: 10 };
    expect(i.pileClayShare ?? '').toBe('');
    const r = calculateEstimate(i);
    const off = preliminaryDesign({ ...i, withQuakePiles: false }, r, 400, i.pileDia).piles!;
    const on = preliminaryDesign(i, r, 400, i.pileDia).piles!;
    // The group of 4 loses a fifth on clay, so the edge needs 4 piles for its gravity load alone, and the push fits too.
    // 2026-12-18 BNBC loads: the 4 piles still carry the gravity load, but no longer the push as well: the heavier
    // building (finishes, the roof's live load) sways with more force, so each edge column takes a 5th pile.
    expect(off.perColumn.edge).toBe(4);
    expect(on.perColumn.edge).toBe(5);
    // 2026-12-18 BNBC loads: the corners take a 3rd pile for the push too.
    expect([off.perColumn.corner, on.perColumn.corner]).toEqual([2, 3]);
    expect(on.quake).toBeGreaterThan(0);
    expect(on.total).toBe(off.total + on.quake);
    // The same building on sand needs earthquake piles: clay asks for more piles before the push.
    const sand = preliminaryDesign({ ...i, pileClayShare: 0, withQuakePiles: false }, r, 400, i.pileDia).piles!;
    expect(off.total).toBeGreaterThan(sand.total);
  });

  it('a square pile has its full area', () => {
    const pile = (shape: string) => calculateEstimate({ ...old, pileType: 'precast', pileDia: 0.4064, pileShape: shape }).volumes.concrete.pile;
    expect(pile('square')).toBeCloseTo(16 * 0.4064 ** 2 * 18.3, 8);
    expect(pile('round') / pile('square')).toBeCloseTo(Math.PI / 4, 8); // a round pile has 21% less
    expect(canCompareCost(old, { ...old, pileShape: 'square' })).toBe(false);
  });
  it('counts shared volumes once', () => {
    // With the old pile size, the old formulas gave 3,074,212. Removing the overlaps leaves 2,925,529.
    const r = calculateEstimate({ ...old, pileDia: 0.4, pileLength: 15 });
    // Step 5: 5,369,988 → 5,331,475 (−38,513) = plaster materials 6,810 (11 whole cement bags 5,500 + local sand 1,310;
    // 170 taka less than 11.34 bags, from whole bags) + plaster labour 1,702.5 + paint 120 m² × 250 = 30,000.
    expect(Math.round(r.cost.total)).toBe(5331475); // 5,369,988 before tiled walls lost their plaster and paint; 5,318,484 before the tile bed; 3,140,511 before the beam and slab bar lists, two sands and finished work
    expect(r.volumes.concreteTotal).toBeCloseTo(98.158, 3);
    expect(r.volumes.removed.beam).toBeCloseTo(5.75, 6);
    expect(r.volumes.removed.column).toBeCloseTo(0.27, 6);
    expect(r.volumes.removed.wall).toBeCloseTo(2.38125, 6);
    // A beam no deeper than the slab is already part of the slab.
    const flat = { ...old, beamDepth: 0.2, slabThickness: 0.2 };
    expect(calculateEstimate(flat).volumes.concrete.beam).toBe(0);
    // Every part from its bar list. It was 12,724.5 kg with beams and slabs at 100 kg/m³.
    expect(calculateEstimate({ ...old, waste: 0, wasteSteel: 0 }).quantities.total.steel).toBeCloseTo(14322.8, 1); // columns: 24 x (8 x 16 mm x 3.8 m + 19 ties + starters) = 1,814.7 kg
  });
  it('takes openings and beams off the walls, but never more than the wall', () => {
    const r = calculateEstimate({ ...old, openingArea: 40, wallUnderBeam: 100 });
    // Combined round (2026-12-21): lintels are always counted, 40 / 1.5 × 1.25 = 33.33 m of 150 mm deep, 5 m² of face.
    expect(r.volumes.wall).toBeCloseTo(44.92625, 6); // (431.25 - 40 - 100 x 0.325 - 5) x 0.127
    // Step 5: 782.5 → 662.5 m², the 120 m² of tiled walls (2 flats × (3 washrooms × 18 + 1 kitchen × 6)) get tiles instead of plaster.
    expect(r.volumes.plasterArea).toBeCloseTo(782.5 - 120, 6);
    // Step 5: 6,098,520 → 6,060,007 (−38,513) = plaster materials 6,811 (11 whole cement bags 5,500 + local sand 1,311;
    // the 170 taka below 11.34 bags is whole bags) + plaster labour 1,702.5 + paint 120 m² × 250 = 30,000 (rounded).
    // Combined round (2026-12-21): 6,060,007 → 6,083,670 (+23,663) for the lintels over the 40 m² of openings: 33.33 m,
    // 0.635 m³ of concrete in place of brickwork, 143 kg of bars and their forms.
    expect(Math.round(r.cost.total)).toBe(6083670); // 6,098,520 before tiled walls lost their plaster and paint; 6,046,390 before the tile bed; 3,460,546 before the beam and slab bar lists, two sands and finished work
    const none = calculateEstimate({ ...old, openingArea: 5000, wallUnderBeam: 5000 });
    expect([none.volumes.wall, none.volumes.plasterArea, none.quantities.total.bricks]).toEqual([0, 0, 0]);
    // A 0.23 m beam fills only part of a 0.4 m wall.
    const thick = { ...old, wallThickness: 0.4 };
    expect(calculateEstimate(thick).volumes.wall - calculateEstimate({ ...thick, wallUnderBeam: 100 }).volumes.wall).toBeCloseTo(100 * 0.325 * 0.23, 6);
  });
  it('does not add piling labour twice', () => {
    const r = calculateEstimate({ ...old, rateBoredPile: 1000 });
    expect(r.cost.pilingWork).toBeCloseTo(292800, 6);
    expect(r.cost.labourNotRepeated).toBeCloseTo(317024.18, 2); // 25% of the pile materials, with stone at 7,800
    // Step 5: 5,984,235 → 5,945,722 (−38,513) = plaster materials 6,810 (11 whole cement bags 5,500 + local sand 1,310;
    // 170 taka below 11.34 bags, from whole bags) + plaster labour 1,702.5 + paint 120 m² × 250 = 30,000 (rounded).
    expect(Math.round(r.cost.total)).toBe(5945722); // 5,984,235 before tiled walls lost their plaster and paint; 5,932,106 before the tile bed
    const separate = calculateEstimate({ ...old, rateBoredPile: 1000, pileLabourIncluded: false });
    expect(separate.cost.total - r.cost.total).toBeCloseTo(317024.18, 2);
    expect(calculateEstimate(old).cost.labourNotRepeated).toBe(0); // no rate, so nothing else pays for it
  });
  it('more floors multiply the frame, walls and floors, but not the foundation', () => {
    const one = calculateEstimate(old);
    const two = calculateEstimate({ ...old, floors: 2 });
    for (const part of ['slab', 'beam', 'column'] as const) {
      expect(two.volumes.concrete[part]).toBeCloseTo(one.volumes.concrete[part] * 2, 8);
    }
    expect(two.volumes.concrete.pile).toBe(one.volumes.concrete.pile);
    expect(two.volumes.concrete.cap).toBe(one.volumes.concrete.cap);
    // Step 5: plaster 1,725 → 1,485 m²: 2 floors × 120 m² of tiled walls get tiles instead of plaster.
    expect([two.volumes.wall, two.volumes.plasterArea, two.volumes.area.sqft]).toEqual([one.volumes.wall * 2, 1725 - 240, 6000]);
    // The building covers the same amount of land however many floors it has.
    expect(soilGuidance({ ...old, floors: 2, plotKatha: 5 }).coverage).toBe(soilGuidance({ ...old, plotKatha: 5 }).coverage);
  });
  it('does not compare costs while a piling rate is missing', () => {
    expect(canCompareCost(old, { ...old, pileType: 'precast' })).toBe(false);
    expect(canCompareCost(old, { ...old, bedrooms: 2 })).toBe(true);
    expect(canCompareCost(old, { ...old, pileDia: 0.61 })).toBe(false); // the unknown piling cost would differ
    expect(syncDepths([20, 25], 3)).toEqual([20, 25, 25]);
  });
});

describe('corrected rules', () => {
  it('the 10-floor wall of 547.69 m3 needs about 231,000 bricks with 5% waste', () => {
    // 1 / (0.251 x 0.124 x 0.080) = 401.62 bricks in each m3
    expect(bricksFromSize(base)).toBeCloseTo(401.62, 2);
    const r = calculateEstimate({ ...base, floors: 10, noGround: true }); // without the parapet and the brick soling
    expect(r.volumes.wall).toBeCloseTo(547.6875, 4);
    expect(r.quantities.total.bricks).toBe(230960);
    // With them: a 1 m parapet round the 19.04 x 14.64 m roof (8.56 m³) and 32 bricks a m² under the 278.7 m² ground floor.
    expect(calculateEstimate({ ...base, floors: 10 }).quantities.total.bricks).toBe(243932);
    expect(Math.abs(r.quantities.total.bricks - 231000)).toBeLessThan(100);
    expect(calculateEstimate({ ...base, noGround: true, bricksPerM3: 350 }).quantities.net.bricks).toBeCloseTo(54.76875 * 350, 6);
    const thin = { ...base, brickJoint: 6 };
    expect(bricksFromSize(thin)).toBeGreaterThan(bricksFromSize(base)); // thinner joints leave room for more bricks
  });

  it('walls come either from the rooms or from the total, never both', () => {
    // Each unit: 3 x 8 + 3 x 5 + 1 x 5 + 2 x 3 = 50 m, and there are 2 units.
    const rooms = { ...base, autoWall: true };
    expect(calculateEstimate(rooms).volumes.wallLength).toBe(100);
    expect(calculateEstimate({ ...rooms, wallLength: 999 }).volumes.wallLength).toBe(100);
    expect(calculateEstimate({ ...rooms, bedrooms: 2 }).volumes.wallLength).toBe(84);
    const total = { ...base, autoWall: false };
    expect(calculateEstimate(total).volumes.wallLength).toBe(150);
    expect(calculateEstimate({ ...total, bedrooms: 9 }).volumes.wallLength).toBe(150);
  });

  it('no concrete is counted twice: 60.2 m3 of the beams and columns is inside the slab', () => {
    const r = calculateEstimate({ ...base, floors: 10 });
    // The whole beams are 10 x 200 x 0.23 x 0.45 = 207 m3, and the whole columns 10 x 24 x 0.3 x 0.3 x 3 = 64.8 m3.
    expect(r.volumes.concrete.beam).toBeCloseTo(149.5, 6);
    expect(r.volumes.concrete.column).toBeCloseTo(62.1, 6);
    expect(r.volumes.removed.beam + r.volumes.removed.column).toBeCloseTo(60.2, 6);
    expect(r.volumes.concrete.beam + r.volumes.removed.beam).toBeCloseTo(207, 6);
    expect(r.volumes.concrete.column + r.volumes.removed.column).toBeCloseTo(64.8, 6);
    expect(r.volumes.concrete.slab).toBeCloseTo(3000 * 0.09290304 * 10 * 0.125, 6); // the full slab, so that part is already in it
  });

  it('never calls the cost a total, and says when the piling rate is missing', () => {
    const missing = calculateEstimate(base);
    expect(missing.cost.pileRateMissing).toBe(true);
    expect(costName(missing, 'en')).toBe('Incomplete – piling rate missing: subtotal');
    const priced = calculateEstimate({ ...base, rateBoredPile: 1000 });
    expect(costName(priced, 'en')).toBe('Estimated building cost');
    for (const [r, inputs] of [[missing, base], [priced, { ...base, rateBoredPile: 1000 }]] as const) {
      for (const lang of ['bn', 'en'] as const) {
        const text = resultRows('Test', r, inputs, lang, true).map((x) => x.join(' ')).join('\n');
        expect(text).not.toMatch(/Estimated total cost|আনুমানিক মোট খরচ|^Total \d|Number of boreholes|Depth of each borehole/m);
      }
    }
    for (const word of ['Land', 'RAJUK and design fees', 'VAT', 'utility connection fees', 'substation', 'fire system', 'kitchen cabinets', 'profit']) {
      expect(NOT_INCLUDED.en).toContain(word);
    }
    // The work that used to be left out is now in the cost.
    const ids = priced.cost.works.rows.map((w) => w.id);
    // (The base estimate has solid walls, so no doors or windows.)
    for (const id of ['earthwork', 'filling', 'shuttering', 'roof', 'paint', 'plumbing', 'electrical', 'water', 'septic']) expect(ids).toContain(id);
    expect(priced.volumes.concrete.gradeBeam * priced.volumes.concrete.groundSlab * priced.volumes.concrete.stair).toBeGreaterThan(0);
  });

  it('without a soil report leaves the piles and pile caps out of the cost, and says so', () => {
    const r = calculateEstimate({ ...base, pileCount: 0, capConcrete: 0 });
    expect(r.cost.piles).toBe(0);
    expect(r.cost.pileRateMissing).toBe(false);
    expect(r.quantities.foundation.pile).toBeNull();
    expect(r.labour.rows.map((x) => x.task)).not.toContain('piling');
    expect(costName(r, 'en')).toBe('Incomplete – no foundation: subtotal');
    expect(notIncluded(r, 'en')).toMatch(/^The foundation \(piles or footings\): even assumed piles do not fit under the building, so a soil report and an engineer’s design are needed, boundary wall \(added once the plot area is entered\), land, RAJUK/);
    expect(notIncluded(calculateEstimate({ ...base, rateBoredPile: 1000, plotKatha: 5 }), 'en')).toBe(NOT_INCLUDED.en);
  });

  it('shows the cost per sq ft separately for built-up and carpet area', () => {
    expect(calculateEstimate(base).cost.perCarpetSqft).toBeNull(); // not guessed
    const r = calculateEstimate({ ...base, floors: 4, carpetArea: 1200 });
    expect(r.cost.perSqft).toBeCloseTo(r.cost.total / 12000, 8);
    expect(r.cost.perCarpetSqft).toBeCloseTo(r.cost.total / 9600, 8);
  });

  it('a task’s own labour rate changes only that task', () => {
    const normal = calculateEstimate(base);
    const pct = base.labourPct;
    const same = calculateEstimate({ ...base, labourConcrete: pct, labourBrick: pct, labourPlaster: pct, labourTile: pct });
    expect(same.cost.total).toBeCloseTo(normal.cost.total, 6);
    const tiles = calculateEstimate({ ...base, labourTile: pct + 10 });
    // The tile task is the tiles and the cement and local sand in the bed under them, with waste.
    const bed = (normal.quantities.bed.cement * normal.cost.rates.cement + normal.quantities.bed.sand * normal.cost.rates.local_sand) * (1 + base.waste / 100);
    expect(tiles.cost.labour - normal.cost.labour).toBeCloseTo((normal.cost.byMaterial.tiles + bed) * 0.1, 6);
    expect(tiles.cost.shell + tiles.cost.interior).toBeCloseTo(tiles.cost.total, 6);
    expect(tiles.cost.shell).toBeCloseTo(normal.cost.shell, 6);
    const none = calculateEstimate({ ...base, noGround: true, labourPct: 0, labourBrick: 10 });
    // Brickwork only: bricks, and the cement and local sand in the mortar, with waste.
    const brickwork = (54.76875 * bricksFromSize(base) * 12 + (16.430625 / 1.33) * (7 * 500 + 0.9 * 800)) * 1.05; // wet mortar
    expect(none.cost.labour).toBeCloseTo(brickwork * 0.1, 4);
  });

  it('tasks can overlap, but nothing overlaps with piling, and a long job still gets its warning', () => {
    const days = (overlapPct: number, more: Inputs = {}) => calculateEstimate({ ...base, pileCount: 16, floors: 10, ...more, overlapPct }).labour;
    const one = days(0);
    expect(one.elapsedDays).toBe(one.totalDays);
    const half = days(50);
    expect(half.totalDays).toBe(one.totalDays); // the amount of work is the same
    // Floor by floor, more overlap never takes longer, and piling still comes first.
    expect(half.elapsedDays).toBeLessThan(one.elapsedDays);
    expect(days(80).elapsedDays).toBeLessThanOrEqual(half.elapsedDays);
    const d = Object.fromEntries(half.rows.map((r) => [r.task, r.days]));
    expect(half.elapsedDays).toBeGreaterThanOrEqual(d.piling + d.concrete);
    // One floor: each task overlaps the next by a share of the shorter one, as before.
    const low = days(50, { floors: 1 });
    const l = Object.fromEntries(low.rows.map((r) => [r.task, r.days]));
    expect(low.totalDays - low.elapsedDays).toBe(Math.floor(Math.min(l.concrete, l.brick) / 2)
      + Math.floor(Math.min(l.brick, l.plaster) / 2) + Math.floor(Math.min(l.plaster, l.tile) / 2));
    expect(one.totalDays).toBeGreaterThan(400);
    // Long means from start to finish, and a taller building may take longer.
    expect(longAfterDays(10)).toBe(565);
    expect(longAfterDays(3)).toBe(365);
    expect(scheduleWarnings(days(80), 10).map((w) => w.code)).not.toContain('tooLong');
    expect(scheduleWarnings({ ...days(80), elapsedDays: 566 }, 10).map((w) => w.code)).toContain('tooLong');
    expect(scheduleWarnings({ ...days(80), elapsedDays: 566 }, 20).map((w) => w.code)).not.toContain('tooLong');
  });

  it('a bigger building has two teams side by side, with the same daily output each', () => {
    const big = calculateEstimate({ ...base, pileCount: 300, floors: 10, units: 6, unitArea: 1200 });
    const g = crewsFor({ ...base, pileCount: 300, floors: 10 }, big.volumes.footprint);
    // Combined round (2026-12-21): the load-bearing job's own steps (earth, footing, curing) are in the list too.
    expect(g).toMatchObject({ piling: 2, concrete: 2, brick: 2, plaster: 2, tile: 2 });
    const row = big.labour.rows.find((r) => r.task === 'concrete')!;
    expect(row.crew).toBe(base.crewConcrete * 2);
    expect(row.days).toBe(Math.ceil(row.quantity / (base.outConcrete * 2) - 1e-9));
    expect(crewsFor({ ...base, pileCount: 40, floors: 3 }, 100)).toMatchObject({ piling: 1, concrete: 1, brick: 1, plaster: 1, tile: 1 });
  });

  it('the building size for boring comes from the floors, and no borehole is made up', () => {
    expect([soilGuidance({ ...base, floors: 1 }).size, soilGuidance({ ...base, floors: 10 }).size]).toEqual(['small', 'large']);
    expect(soilGuidance({ ...base, boreDepths: [5, 5] }).warnings).not.toContain('shallowBoring'); // no report, so no depths
    expect(soilGuidance(base, [30, 18.3]).warnings).toContain('shallowBoring');
    expect(soilGuidance(base, [30.48, 28.956]).warnings).not.toContain('shallowBoring');
    // footingDepth (after step 9) is worked out by the app, like footingLoad.
    // Combined round (2026-12-21): the old finishes switch is hidden; paint, doors and tiles have their own.
    expect(FIELDS.filter((f) => f.hidden).map((f) => f.key)).toEqual(['withFinishes', 'boreholes', 'boreDepths', 'buildingSize', 'footingLoad', 'footingDepth', 'pileWithoutTest']);
  });

  it('starts with 60 piles, and accepts every pile size in the brief', async () => {
    expect(base.pileCount).toBe(60);
    for (const [pileDia, pileLength] of [[0.457, 18.3], [0.508, 19.8], [0.61, 18.288], [0.61, 22.5], [0.75, 19.812]]) {
      const inputs = { ...base, pileDia, pileLength };
      expect(checkInputs({ ...inputs, plotKatha: 20 }, limits)).toEqual({});
      expect(await save(admin, inputs)).toBeTruthy();
    }
    expect([60 * 0.3048, 65 * 0.3048, 10 * 0.3048].map((x) => Number(x.toFixed(3)))).toEqual([18.288, 19.812, 3.048]);
  });
});

describe('inputs', () => {
  it('the form and the database have the same inputs, limits and defaults', async () => {
    const rows = await db.sql('select * from public.estimator_inputs order by sort');
    expect(rows.map((r) => r.key)).toEqual(FIELDS.map((f) => f.key));
    for (const f of FIELDS) {
      const row = rows.find((r) => r.key === f.key)!;
      // The hand calculations set openingArea to 0, leave the piling rate empty and tick every switch, so those defaults
      // are read from the database row itself. (2026-12-18: the form's piling rate is now 1800 too, as in the database.)
      expect(['openingArea', 'rateBoredPile', 'withElectrical', 'withWater', 'withFinishes', 'withBoundary', 'withCarting', 'withIntegrity', 'withFees', ...Object.keys(OLD_SCOPE)].includes(f.key) ? row.default_value : base[f.key], f.key).toEqual(f.value);
      expect(row.optional, f.key).toBe(Boolean(f.optional));
      if (f.type === 'select') expect([...row.choices].sort(), f.key).toEqual(Object.keys(f.options!).sort());
      if (f.type === 'number' || f.type === 'depths') expect([row.min_value, row.max_value], f.key).toEqual([f.min, f.max]);
    }
    expect(checkInputs({ ...base, plotKatha: 20 }, limits)).toEqual({});
  });

  it.each([
    ['slabThickness', 0.21], ['pileDia', 0.2], ['pileCount', 2.5], ['wallLength', -1], ['units', null],
    ['rateSteel', 'abc'], ['pileType', 'gold'], ['boreDepths', [20]], ['boreDepths', [20, 2]],
  ])('%s = %j is refused by the form and by the database', async (key, value) => {
    const bad = { ...base, [key]: value };
    expect(checkInputs(parseInputs(bad), limits)).toHaveProperty(key);
    await expect(save(admin, bad)).rejects.toMatchObject({ message: 'estimate_invalid', detail: key });
  });

  it('unknown or missing inputs are refused', async () => {
    await expect(save(admin, { ...base, hacked: 1 })).rejects.toThrow('estimate_invalid');
    const { units, ...rest } = base;
    expect(units).toBe(2);
    await expect(save(admin, rest)).rejects.toThrow('estimate_invalid');
    await expect(save(admin, base, { p_confirmed: { hacked: 1 } })).rejects.toThrow('invalid_value');
  });

  it('Bangla digits work in the form', () => {
    expect(parseInputs({ ...base, pileCount: '১৮', boreDepths: ['২০', '25'] })).toMatchObject({ pileCount: 18, boreDepths: [20, 25] });
  });
});

describe('defaults from the configuration', () => {
  it('new estimates use new rates, crews and defaults, but saved ones do not change', async () => {
    const other = await TestDb.create();
    const boss = await other.user('super_admin');
    const read = async () => Object.fromEntries((await other.rpc<any[]>(boss, 'estimate_defaults')).map((r) => [r.key, r]));
    const start = Object.fromEntries(Object.entries(await read()).map(([k, r]: [string, any]) => [k, r.value]));
    const id = await other.rpc(boss, 'save_estimate', { p_id: null, p_revision: null, p_name: 'Saved', p_project: null, p_inputs: start, p_confirmed: {} });

    await other.as(boss, `update public.rates set value = 530, source_bn = 'দোকান', status = 'confirmed', price_date = current_date - 1 where key = 'cement'`);
    await other.as(boss, `update public.crew_templates set helpers = 10 where key = 'piling'`);
    await other.rpc(boss, 'set_estimate_default', { p_key: 'pileCount', p_change: { value: 20 } });
    const now = await read();
    expect(now.rateCement).toMatchObject({ value: 530, source_bn: 'দোকান', status: 'confirmed', editable: false });
    expect([now.crewPiling.value, now.pileCount.value]).toEqual([12, 20]);
    const [saved] = await other.as(boss, 'select inputs from public.estimates where id = $1', [id]);
    expect([saved.inputs.rateCement, saved.inputs.pileCount]).toEqual([500, 60]);
    await other.pg.close();
  });

  it('a default must be within its limits, and only admins can change it', async () => {
    const set = (user: string, key: string, value: unknown) =>
      db.rpc(user, 'set_estimate_default', { p_key: key, p_change: { value } });
    await expect(set(admin, 'slabThickness', 0.5)).rejects.toThrow('estimate_invalid');
    await expect(set(admin, 'slabThickness', null)).rejects.toThrow('estimate_invalid');
    await expect(set(admin, 'rateCement', 1)).rejects.toThrow('not_found'); // this one is set under rates
    await expect(set(contractor, 'slabThickness', 0.15)).rejects.toThrow('access_denied');
    await expect(db.as(admin, 'update public.estimator_inputs set max_value = 5')).rejects.toThrow('permission denied');
    // Every kind of value can be saved and cleared.
    for (const [key, value] of [['plotKatha', 5], ['plotKatha', null], ['pileType', 'precast'], ['pileType', 'bored'],
      ['soilSummary', 'Clay'], ['soilSummary', ''], ['autoWall', false], ['autoWall', true], ['boreDepths', [20, 20]]] as const) {
      await set(admin, key, value);
      expect((await db.sql('select default_value from public.estimator_inputs where key = $1', [key]))[0].default_value).toEqual(value);
    }
  });

  it('a price the admin saves becomes the market price from today', async () => {
    const other = await TestDb.create();
    const boss = await other.user('super_admin');
    const worker = await other.user('contractor');
    const read = async () => Object.fromEntries((await other.rpc<any[]>(boss, 'estimate_defaults')).map((r) => [r.key, r]));
    await other.rpc(boss, 'set_market_rate', { p_key: 'rateCement', p_value: 560 });
    await other.rpc(boss, 'set_market_rate', { p_key: 'rateLift', p_value: 4000000 });
    const now = await read();
    expect(now.rateCement).toMatchObject({ value: 560, status: 'confirmed', source_en: 'Market price entered by the admin' });
    expect(now.rateCement.price_date).toBeTruthy();
    expect(now.rateLift.value).toBe(4000000);
    await expect(other.rpc(worker, 'set_market_rate', { p_key: 'rateCement', p_value: 1 })).rejects.toThrow('access_denied');
    await expect(other.rpc(boss, 'set_market_rate', { p_key: 'rateCement', p_value: 0 })).rejects.toThrow();
    await expect(other.rpc(boss, 'set_market_rate', { p_key: 'slabThickness', p_value: 0.15 })).rejects.toThrow('not_found');
    await expect(other.rpc(boss, 'set_market_rate', { p_key: 'rateLift', p_value: -5 })).rejects.toThrow();
    await other.pg.close();
  });

  it.each([
    ['self_submit_needs_phone', '"yes"'],
    ['external_channels', '[]'], ['external_channels', '{"payment_due":["fax"]}'], ['external_channels', '{"payment_due":"sms"}'],
  ])('the setting %s cannot be %s', async (key, value) => {
    await expect(db.as(admin, 'update public.app_settings set value = $1::jsonb where key = $2', [value, key])).rejects.toThrow('invalid_value');
  });
});

describe('who can use estimates', () => {
  it('people see only their own estimates, and admins see all of them', async () => {
    const id = await save(contractor);
    const other = await db.user('contractor');
    const seen = async (user: string) => (await db.as(user, 'select id from public.estimates where id = $1', [id])).length;
    expect([await seen(contractor), await seen(other), await seen(admin)]).toEqual([1, 0, 1]);
    const edit = (user: string, revision = 1) => save(user, base, { p_id: id, p_revision: revision, p_name: 'Changed' });
    await expect(edit(other)).rejects.toThrow('not_found');
    await expect(db.rpc(other, 'archive_estimate', { p_id: id })).rejects.toThrow('not_found');
    await edit(contractor);
    await expect(edit(admin)).rejects.toThrow('changed_elsewhere'); // the admin opened the older version
    await edit(admin, 2);
    await db.rpc(contractor, 'archive_estimate', { p_id: id });
    await expect(edit(contractor, 3)).rejects.toThrow('not_found');
  });

  it('needs the construction module, and writes only through the function', async () => {
    const owner = await db.user('landowner', { modules: ['land'] });
    await expect(save(owner)).rejects.toThrow('access_denied');
    expect(await db.as(owner, 'select id from public.estimates')).toEqual([]);
    expect(await save(await db.staff())).toBeTruthy();
    await expect(save(await db.user('staff', { modules: ['land'] }))).rejects.toThrow('access_denied');
    await expect(db.as(admin, `update public.estimates set name = 'x1'`)).rejects.toThrow('permission denied');
    await expect(db.as(null, 'select * from public.estimator_inputs')).rejects.toThrow('permission denied');
  });

  it('cannot be linked to a project the user cannot see', async () => {
    const project = await db.rpc<string>(admin, 'save_project', {
      p_id: null, p_name: 'Private', p_location: '', p_description: '', p_latitude: null, p_longitude: null,
    });
    await expect(save(contractor, base, { p_project: project })).rejects.toThrow('not_found');
    await expect(save(contractor, base, { p_project: randomUUID() })).rejects.toThrow('not_found');
    expect(await save(admin, base, { p_project: project })).toBeTruthy();
  });
});

describe('the amounts shown', () => {
  it('always add up exactly, as in the printed 10-floor estimate', () => {
    const ten = calculateEstimate({ ...base, floors: 10, withLift: 'yes', pileCount: 60, pileDia: 0.508, pileLength: 18.3 });
    const c = wholeCost(ten);
    // It used to print 2,47,56,523 (one taka short), then 2,47,56,524. With wet mortar it is 2.52 lakh less.
    // 2,45,04,276 with 100 kg of steel in each m³ of pile and cap.
    // 2,52,35,936 before the grade beams, ground floor, stairs, beam and slab bar lists and the work priced as finished work.
    // 5,84,87,204 before the site costs: pile heads 90,000, integrity tests 60,000, carting soil 1,94,985, a substation
    // 30,00,000 and a fire system 30,00,000.
    // 6,48,32,189 before the grade beams ran only along the column lines (the floor beams also have secondary beams).
    // 6,45,96,715 before the sand under the ground floor left out the slab, lean concrete, soling and grade beams on it.
    // 6,45,59,285 before the bed under the tiles.
    // 6,50,78,081 before the 10% contingency on the piles (6,09,420 of 60,94,200), its own line among the other work.
    // 6,56,87,501 before step 5, when the 1,200 m² of tiled walls (10 floors × 120) were also plastered and painted:
    // - materials 30,704,657 → 30,635,053 (−69,604): cement 113 whole bags × 500 = 56,500 (1,200 × 0.09 × 1.05 = 113.4
    //   bags, so 200 taka less from whole bags) and local sand 1,200 × 0.013 × 1.05 × 800 = 13,104;
    // - labour 7,676,164 → 7,658,763 (−17,401): 25% of the plaster materials;
    // - other work 27,306,680 → 27,006,680 (−300,000): paint, 1,200 m² × 250;
    // - total 65,687,501 → 65,300,496 (−387,005 = 69,604 + 17,401 + 300,000).
    // 6,53,00,496 before 2026-12-20 (the owner's order: the core walls replace brick walls), when the lift's 8.7 m of
    // wall a floor was also counted as inner brick wall: its bricks, mortar, plaster and paint are gone, and the lighter
    // building has slightly smaller columns (less shuttering). Materials −2,21,619, labour −55,405, other work
    // −1,25,062. Also from 2026-12-20 the parts are shared out to the exact total rounded (tables.ts wholeCost), so the
    // total is 64,898,410 (exact 64,898,409.71), not one taka off from rounding each part on its own.
    expect([c.materials, c.labour, c.works.total, c.total]).toEqual([30413434, 7603358, 26881618, 64898410]);
    expect(Math.abs(c.total - ten.cost.total)).toBeLessThanOrEqual(0.5);
    expect(c.works.rows.find((w) => w.id === 'contingency')?.cost).toBe(Math.round(c.piles * 0.1));
    for (let n = 0; n < 200; n += 1) {
      const r = calculateEstimate({ ...base, floors: 1 + (n % 12), unitArea: 700 + n * 7.3, rateSteel: 90 + n / 7, waste: n % 9, rateBoredPile: n % 3 ? 900.35 + n : null });
      const w = wholeCost(r);
      expect(Object.values(w.byMaterial).reduce((a, x) => a + x, 0)).toBe(w.materials);
      expect(w.materials + w.labour + w.pilingWork + w.works.total).toBe(w.total);
      expect(w.shell + w.interior).toBe(w.total);
      expect(Object.values(w.byMaterial).every(Number.isInteger) && Number.isInteger(w.total)).toBe(true);
      expect(Math.abs(w.total - r.cost.total)).toBeLessThan(5);
    }
  });
});

describe('the cost of the piles', () => {
  it('is shown on its own, and is why a 1-floor estimate with 60 piles costs much more than with 16', () => {
    const one = { ...base, floors: 1, units: 2, unitArea: 1520 };
    const now = calculateEstimate(one);
    const old = calculateEstimate({ ...one, pileCount: 16, pileDia: 0.4064 });
    const none = calculateEstimate({ ...one, pileCount: 0 });
    // Without the caps, everything else is the same, apart from rounding cement up to whole bags. (With piles, the
    // cap steel comes from the cap bar list instead of the steel per m³.)
    const noCaps = { ...one, capConcrete: 0, columnCount: 0 }; // columns start in the caps, so they are left out too
    // The piles bring their 10% contingency with them, as its own line.
    expect(Math.abs(calculateEstimate(noCaps).cost.total - calculateEstimate(noCaps).cost.piles * 1.1 - calculateEstimate({ ...noCaps, pileCount: 0 }).cost.total)).toBeLessThan(600);
    expect(none.cost.total).toBeGreaterThan(0);
    // Step 5: 45% → 46%. The piles cost the same; the total is 38,513 lower (13,416,439 → 13,377,926: plaster
    // materials 6,810 with 11 whole cement bags, plaster labour 1,702.5, paint 120 m² × 250 = 30,000).
    expect(Math.round(now.cost.piles / now.cost.total * 100)).toBe(46); // 45% before tiled walls lost their plaster and paint; 48% before the 10% contingency on the piles was its own line, 64% before the ground floor and the finished work were priced, 47% before the grade beams ran only along the column lines
    expect(Math.round(old.cost.piles / old.cost.total * 100)).toBe(15);
    expect(wholeCost(now).piles).toBeLessThanOrEqual(wholeCost(now).total);
    const priced = calculateEstimate({ ...one, rateBoredPile: 1500 });
    expect(priced.cost.piles - now.cost.piles).toBeCloseTo(60 * 18.3 * 1500 - (now.cost.labour - priced.cost.labour), 2);
  });
});

describe('doors and windows, assumed from the rooms', () => {
  it('takes about 58 m² a floor off the walls for 2 flats with 3 bedrooms, and the architect’s value replaces it', () => {
    const empty = { ...base, openingArea: null, noGround: true }; // no parapet
    // Each flat: main 1.89 + living 4.5 + 3 bedrooms × (1.68 + 1.8) + 3 washrooms × (1.47 + 0.36) + kitchen (1.68 + 1.08) + 2 balconies × 1.89 = 28.86 m²
    expect(openingsFromRooms(empty)).toBeCloseTo(57.72, 6);
    expect(openingsFromRooms({ ...empty, bedrooms: 4 })).toBeCloseTo(57.72 + 2 * 3.48, 6);
    const ten = calculateEstimate({ ...empty, floors: 10 });
    // Combined round (2026-12-21): the lintels, 57.72 / 1.5 × 1.25 × 0.15 = 7.215 m² of face a floor, are concrete.
    expect(ten.volumes.wall).toBeCloseTo((150 * 2.875 - 57.72 - 7.215) * 0.127 * 10, 6); // 465.22 m³, not the solid 547.69
    // Step 5: less the 1,200 m² of tiled walls (10 floors × 120), which get tiles instead of plaster: 7,470.6 → 6,270.6.
    expect(ten.volumes.plasterArea).toBeCloseTo((150 * 2.875 - 57.72) * 2 * 10 - 1200, 6);
    expect(calculateEstimate({ ...empty, floors: 10, openingArea: 58 }).volumes.wall).toBeCloseTo((431.25 - 58 - 58 / 1.5 * 1.25 * 0.15) * 0.127 * 10, 6);
    expect(calculateEstimate({ ...empty, openingArea: 0 }).volumes.wall).toBeCloseTo(54.76875, 6); // solid walls when the architect says so
  });
});


describe('the cost of one part of the building', () => {
  const ten = (): Inputs => ({ ...base, floors: 10, rateBoredPile: 1000 });
  it('one floor is the whole building shared between its floors, so it costs as much as its flats together', () => {
    for (const i of [ten(), { ...ten(), floors: 1 }]) {
      const floor = partEstimate(i, 'floor');
      const flat = partEstimate(i, 'flat');
      const all = calculateEstimate(i);
      expect(floor.total * i.floors).toBeCloseTo(all.cost.total, 4);
      expect(floor.total).toBeCloseTo(flat.total * i.units, 4);
      expect(floor.sqft).toBe(i.units * i.unitArea);
      // Building just that floor, without the piles and foundation, costs less.
      const noFoundation = calculateEstimate({ ...i, floors: 1, pileCount: 0, capConcrete: 0, noGround: true, buildingFloors: i.floors, firstFloor: 0 });
      expect(floor.bare).toBeCloseTo(noFoundation.cost.total, 6);
      expect(floor.bare!).toBeLessThan(floor.total);
    }
  });
  it('one flat is the whole building, piles included, shared between all flats', () => {
    const i = ten();
    const flat = partEstimate(i, 'flat');
    const all = calculateEstimate(i);
    expect(flat.total * i.units * 10).toBeCloseTo(all.cost.total, 4);
    expect(flat.pilingWork * i.units * 10).toBeCloseTo(all.cost.pilingWork, 4);
    expect(flat.quantities.steel * i.units * 10).toBeCloseTo(all.quantities.total.steel, 6);
  });
  it('adding floors prices only the new floors, without piles or pile caps', () => {
    const one = partEstimate({ ...base, floors: 2 }, 'addFloors', 1);
    expect(one.floors).toBe(1);
    // The new floor, and the roof moved up: its waterproofing over one floor, and the roof tank (1 day of water for
    // every flat of the finished building, 5 people, 135 litres each) built again on the new roof.
    const roof = base.withRoof === false ? 0 : base.units * base.unitArea * 0.09290304 * base.rateRoof;
    const tank = base.withWater === false ? 0 : ((homeCount({ ...base, floors: 2 }) * 5 * 135) / 1000) * base.rateWaterTank;
    expect([one.add!.roof, one.add!.tank]).toEqual([roof, tank]);
    expect(one.total).toBeCloseTo(calculateEstimate({ ...base, floors: 1, pileCount: 0, capConcrete: 0, noGround: true, buildingFloors: 2, firstFloor: 1 }).cost.total + roof + tank, 6);
    const three = partEstimate({ ...base, floors: 5 }, 'addFloors', 2);
    expect(three.floors).toBe(3);
    // The added floors start on the third floor: a stair flight up to each of them (step 4).
    expect(three.total).toBeCloseTo(calculateEstimate({ ...base, floors: 3, pileCount: 0, capConcrete: 0, noGround: true, buildingFloors: 5, firstFloor: 2 }).cost.total + three.add!.roof + three.add!.tank, 6);
    expect(three.total).toBeLessThan(calculateEstimate({ ...base, floors: 3 }).cost.total);
  });  it('one floor: the building without its foundation shared between its floors, the foundation between the floors it is for', () => {
    const i = ten();
    const all = calculateEstimate(i).cost.total;
    const noFoundation = calculateEstimate({ ...i, pileCount: 0, capConcrete: 0 }).cost.total;
    const foundation = all - noFoundation;
    expect(foundation).toBeGreaterThan(0);
    const same = partEstimate(i, 'floor');
    expect(same.foundation!).toBeCloseTo(foundation / 10, 4);
    expect(same.total).toBeCloseTo(all / 10, 4);
    // A foundation made for 15 floors: each floor carries a fifteenth of it, so the floors built now pay less of it.
    const later = partEstimate({ ...i, foundationFloors: 15 }, 'floor');
    expect(later.foundation!).toBeCloseTo(foundation / 15, 4);
    expect(later.total).toBeCloseTo(noFoundation / 10 + foundation / 15, 4);
    // The two numbers side by side: the share and the floor on its own.
    expect(later.bare).toBe(same.bare);
    expect(later.bare!).toBeLessThan(later.total);
  });

  it('one flat: its own floor work, its share of the foundation and of the common parts add up to its share', () => {
    for (const i of [ten(), { ...ten(), groundUse: 'parking' }, { ...ten(), floors: 3 }]) {
      const flat = partEstimate(i, 'flat');
      const all = calculateEstimate(i);
      const flats = homeArea(i) / i.unitArea;
      // The flat's share times the number of flats is the whole building, foundation included.
      expect(flat.total * flats).toBeCloseTo(all.cost.total, 4);
      const { ownWork, foundationShare, commonShare } = flat.flat!;
      expect(ownWork + foundationShare + commonShare).toBeCloseTo(flat.total, 6);
      expect(foundationShare).toBeCloseTo((all.cost.total - calculateEstimate({ ...i, pileCount: 0, capConcrete: 0 }).cost.total) / flats, 4);
      for (const x of [ownWork, foundationShare, commonShare]) expect(x).toBeGreaterThan(0);
    }
  });

  it('adding floors: the new roof, the roof tank moved, a part floor, and an engineer’s check beyond the design', () => {
    const on = { ...base, withRoof: true, withWater: true, rateRoof: 600, rateWaterTank: 15000, units: 2, unitArea: 1500 };
    // 5 built, designed for 6, 1 added: within the design.
    const fits = partEstimate({ ...on, floors: 6 }, 'addFloors', 5, { designedFloors: 6 });
    expect(fits.floors).toBe(1);
    expect(fits.add!.needsEngineer).toBe(false);
    // 6 built, designed for 6, 1 added: beyond it. Not known: also checked. Still priced.
    const over = partEstimate({ ...on, floors: 7 }, 'addFloors', 6, { designedFloors: 6 });
    expect(over.add!.needsEngineer).toBe(true);
    expect(over.total).toBeGreaterThan(0);
    expect(partEstimate({ ...on, floors: 7 }, 'addFloors', 6).add).toMatchObject({ needsEngineer: true, designedFloors: null });
    // The new roof's waterproofing over 2 × 1500 sq ft, and the roof tank for a day of the finished building's water.
    expect(fits.add!.roof).toBeCloseTo(3000 * 0.09290304 * 600, 6);
    expect(fits.add!.tank).toBeCloseTo(((homeCount({ ...on, floors: 6 }) * 5 * 135) / 1000) * 15000, 6);
    // The new stair flight is part of the new floor.
    expect(fits.add!.stair).toBeGreaterThan(0);
    const floorOnly = calculateEstimate({ ...on, floors: 1, pileCount: 0, capConcrete: 0, noGround: true, buildingFloors: 6, firstFloor: 5 }).cost.total;
    expect(fits.total).toBeCloseTo(floorOnly + fits.add!.roof + fits.add!.tank, 6);
    // One flat of the two on the new floor: only its area is built and roofed, on the whole floor's columns.
    const half = partEstimate({ ...on, floors: 6 }, 'addFloors', 5, { designedFloors: 6, lastUnits: 1 });
    expect([half.add!.lastUnits, half.sqft]).toEqual([1, 1500]);
    expect(half.add!.roof).toBeCloseTo(fits.add!.roof / 2, 6);
    expect(half.total).toBeLessThan(fits.total);
    expect(half.total).toBeGreaterThan(fits.total / 2);
  });

});

describe('rooms must fit in the flat', () => {
  it('1500 sq ft fits 3 bedrooms; balconies and the living room may go, but a flat missing a room is not possible', () => {
    expect(fitRooms(base).cut).toBe(false);
    expect(roomPlanText(fitRooms(base), base)).toBeNull();
    // 800 sq ft, carpet taken as 80%: 640 sq ft = 59.46 m2, 85% for rooms = 50.54 m2. Living 9.5 + 3 bedrooms 28.5 +
    // 3 washrooms 8.4 + kitchen 4 = 50.4 m2 fits once the 2 balconies (3 m2) go.
    const small = { ...base, unitArea: 800, carpetArea: null, bedrooms: 3, washrooms: 3, kitchens: 1, balconies: 2 };
    expect(fitRooms(small)).toMatchObject({ possible: true, counts: { bedrooms: 3, washrooms: 3, kitchens: 1, balconies: 0 } });
    expect(checkInputs({ ...small, plotKatha: 20 }, limits)).toEqual({});
    expect(roomPlanText(fitRooms(small), small)![1]).toMatch(/^Not all the rooms fit in 800 sq ft\. .* There is no room for a balcony\.$/);
    // 200 sq ft cannot hold 3 bedrooms: it is refused, saying what fits (136 sq ft for rooms = 12.63 m2: one bedroom
    // that is also the living room, 9.5, and one washroom, 2.8) and the area the rooms need (50.4 m2 → 799 sq ft).
    const tiny = { ...small, unitArea: 200 };
    const plan = fitRooms(tiny);
    expect(plan).toMatchObject({ possible: false, fits: true, counts: { bedrooms: 1, washrooms: 1, kitchens: 0, balconies: 0 } });
    expect(roomPlanText(plan, tiny)).toBeNull();
    expect(checkInputs(tiny, limits).unitArea?.en).toBe('3 bedrooms, 3 washrooms, 1 kitchen are not possible in 200 sq ft. At most 1 bedroom, 1 washroom fit here. These rooms need at least 799 sq ft, or ask for fewer rooms.');
    expect(checkInputs(tiny, limits).unitArea?.bn).toBe('200 বর্গফুটে 3টি শোবার ঘর, 3টি বাথরুম, 1টি রান্নাঘর সম্ভব নয়। এখানে সর্বোচ্চ ধরে: 1টি শোবার ঘর, 1টি বাথরুম। এই ঘরগুলোর জন্য কমপক্ষে 799 বর্গফুট লাগবে, অথবা ঘর কমান।');
    // 200 or 300 sq ft with 1 bedroom and 1 washroom is possible: the bedroom is also the living room.
    const one = { ...small, unitArea: 300, bedrooms: 1, washrooms: 1, kitchens: 0, balconies: 0 };
    expect(fitRooms(one)).toMatchObject({ possible: true, livingDropped: true, counts: { bedrooms: 1, washrooms: 1, kitchens: 0, balconies: 0 } });
    expect(checkInputs({ ...one, plotKatha: 20 }, limits)).toEqual({});
    expect(roomPlanText(fitRooms(one), one)![1]).toBe('Not all the rooms fit in 300 sq ft. The estimate uses 1 bedroom that is also the living room (about 158 sq ft), 1 washroom (about 46 sq ft).');
    const one200 = { ...one, unitArea: 200 };
    expect(roomPlanText(fitRooms(one200), one200)![1]).toBe('Not all the rooms fit in 200 sq ft. The estimate uses 1 bedroom that is also the living room (about 105 sq ft), 1 washroom (about 31 sq ft).');
    // Too small for even one room.
    expect(checkInputs({ ...tiny, unitArea: 150 }, limits).unitArea?.en).toContain('No room fits here. These rooms need at least 799 sq ft');
    expect(checkInputs({ ...one, unitArea: 150 }, limits).unitArea?.en).toBe('1 bedroom, 1 washroom are not possible in 150 sq ft. No room fits here. These rooms need at least 195 sq ft, or ask for fewer rooms.');
    // What fits drops a second kitchen before any bedroom.
    expect(fitRooms({ ...small, kitchens: 2, balconies: 1 })).toMatchObject({ possible: false, counts: { bedrooms: 3, washrooms: 3, kitchens: 1, balconies: 0 } });
    // A carpet area far below the unit area, as 333 typed for 3333, is pointed out, and the rooms are refused there.
    const typo = { ...small, unitArea: 3000, carpetArea: 333, bedrooms: 6, washrooms: 6, kitchens: 2, balconies: 4 };
    expect(roomPlanText(fitRooms(typo), typo)![1]).toBe('The carpet area is only 11% of the unit area. It is usually 70–85%, so check the number.');
    expect(checkInputs(typo, limits).carpetArea?.en).toMatch(/^6 bedrooms, 6 washrooms, 2 kitchens are not possible in 333 sq ft of carpet area\. At most .* These rooms need at least \d+ sq ft of carpet area, or ask for fewer rooms\.$/);
    expect(roomPlanText(fitRooms({ ...base, carpetArea: 1200 }), { ...base, carpetArea: 1200 })).toBeNull();
  });

  it('a room left empty means none, and a flat can have no rooms at all or only a washroom', () => {
    const raw = { ...base, kitchens: '', balconies: ' ', bedrooms: 2, washrooms: 0 };
    const parsed = parseInputs(raw);
    expect([parsed.kitchens, parsed.balconies]).toEqual([0, 0]);
    expect(checkInputs({ ...parsed, plotKatha: 20 }, limits)).toEqual({});
    // No bedrooms asked for: no living room either. 100 sq ft holds one washroom; with nothing asked for, anything fits.
    const washOnly = { ...base, unitArea: 100, carpetArea: null, bedrooms: 0, washrooms: 1, kitchens: 0, balconies: 0 };
    expect(fitRooms(washOnly)).toMatchObject({ fits: true, cut: false, living: false, counts: { bedrooms: 0, washrooms: 1, kitchens: 0, balconies: 0 } });
    expect(checkInputs({ ...washOnly, plotKatha: 20 }, limits)).toEqual({});
    const open = { ...washOnly, washrooms: 0 };
    expect(fitRooms(open).fits).toBe(true);
    expect(calculateEstimate(fitSpace(open, false)).cost.total).toBeGreaterThan(0);
  });

  it('wall and beam lengths follow the size: the starting values for 2 flats of 1500 sq ft, less for a small one', () => {
    const start = Object.fromEntries(FIELDS.map((f) => [f.key, f.value])) as Inputs;
    expect(sizedLengths(start)).toEqual({ beamLength: start.beamLength, wallLength: start.wallLength });
    const tiny = fitSpace({ ...start, unitArea: 200 }, false);
    expect(tiny.beamLength).toBeLessThan(start.beamLength / 3);
    expect(tiny.wallLength).toBeLessThan(start.wallLength / 3);
    expect(tiny.autoWall).toBe(false);
    // A signed design keeps its own lengths; the rooms still fit.
    const kept = fitSpace({ ...start, unitArea: 200, beamLength: 77 }, true); // what fits is still used for the cost
    expect(kept.beamLength).toBe(77);
    expect(kept.bedrooms).toBe(1);
    // An estimate keeps the rooms asked for; the cost uses the ones that fit.
    expect(withRoomsFitted({ ...start, unitArea: 200 }).washrooms).toBe(1);
  });
  it('a carpet area larger than the flat is refused', () => {
    expect(checkInputs({ ...base, carpetArea: 1600 }, limits).carpetArea?.en).toContain('cannot be more');
  });
});

describe('the flats must fit on the land', () => {
  it('the land area comes first and the form asks for it', () => {
    expect(checkInputs({ ...base, plotKatha: null }, limits).plotKatha?.en).toBe('This value is needed.');
    expect(FIELDS[0].key).toBe('plotKatha');
  });

  it('a floor larger than the whole land is refused, saying what fits and the land it needs', () => {
    // 4 flats of 1500 sq ft = 6000 sq ft a floor; 5 katha = 3600 sq ft holds 2 such flats, or 4 flats of 900 sq ft.
    const big = { ...base, floors: 1, units: 4, unitArea: 1500, plotKatha: 5 };
    expect(checkInputs(big, limits).units?.en).toBe('This is not possible on this land. One floor is 4 flats × 1500 sq ft = 6000 sq ft, but the whole land is 5 katha (3,600 sq ft). At most 2 flats of 1500 sq ft fit on this land, or with 4 flats, each can be at most 900 sq ft. This building needs at least 8.4 katha of land, and in fact more, as RAJUK rules leave open space round the building.');
    expect(checkInputs(big, limits).units?.bn).toMatch(/^এই জমিতে এটি সম্ভব নয়। .* সর্বোচ্চ 2টি ফ্ল্যাট ধরে, .* কমপক্ষে 8.4 কাঠা জমি লাগবে/);
    expect(plotMisfitText({ ...big, plotKatha: 1 })![1]).toContain('Not even one flat of 1500 sq ft fits on this land');
    // Exactly the land, or more, is not refused.
    expect(checkInputs({ ...big, plotKatha: 6000 / 720 }, limits)).toEqual({});
  });

  it('the land can be in katha, sq ft or decimal, each with its own range', () => {
    const land = (plotKatha: number, landUnit: string) => ({ ...base, units: 2, unitArea: 1500, plotKatha, landUnit });
    expect(landText(land(5, 'katha'))).toEqual(['5 কাঠা (3,600 বর্গফুট)', '5 katha (3,600 sq ft)']);
    expect(landText(land(3600, 'sqft'))![1]).toBe('3,600 sq ft (5 katha)');
    expect(landText(land(10, 'decimal'))![1]).toBe('10 decimal (4,356 sq ft)');
    expect(checkInputs(land(3600, 'sqft'), limits)).toEqual({});
    // 3600 means katha only when katha is chosen: then it is out of range.
    expect(checkInputs(land(3600, 'katha'), limits).plotKatha?.en).toBe('Must be between 0.5 and 100.');
    expect(checkInputs(land(200, 'sqft'), limits).plotKatha?.en).toBe('Must be between 360 and 72000.');
    // 2 flats of 1500 sq ft need 3000 sq ft: 4,356 sq ft of decimal land holds them, 2,500 sq ft does not.
    expect(checkInputs(land(10, 'decimal'), limits)).toEqual({});
    expect(checkInputs(land(2500, 'sqft'), limits).units?.en).toContain('but the whole land is 2,500 sq ft (3.47 katha)');
  });

  it('how much of the land a floor covers, with a warning above the usual limit', () => {
    expect(coverageText({ ...base, units: 2, unitArea: 1500, plotKatha: 10, landUnit: 'katha' })).toMatchObject({ pct: 41.7, high: false });
    const full = coverageText({ ...base, units: 2, unitArea: 1800, plotKatha: 5, landUnit: 'katha' })!;
    expect(full).toMatchObject({ pct: 100, high: true });
    expect(full.text[1]).toBe('On 5 katha (3,600 sq ft) of land, a building of 3,600 sq ft a floor, 100% of the land. RAJUK usually allows about 62.5% to be covered (it depends on the plot size and the road), so check with the architect.');
  });
});

describe('the automatic plan from the land', () => {
  const at = (katha: number, rooms: Partial<Inputs> = {}) => ({ ...base, plotKatha: katha, landUnit: 'katha', bedrooms: 3, washrooms: 3, kitchens: 1, balconies: 2, ...rooms });

  it('needs the land', () => {
    expect(autoPlan({ ...base, plotKatha: null })).toBeNull();
  });

  it('keeps to the usual coverage and recommends the most flats that are still comfortable', () => {
    const plan = autoPlan(at(5))!;
    expect(plan.buildable).toBe(2250);
    expect(plan.options.length).toBeGreaterThan(0);
    for (const o of plan.options) {
      expect(o.floorArea).toBeLessThanOrEqual(plan.buildable);
      expect(fitRooms({ ...at(5), unitArea: o.unitArea, carpetArea: null }).possible).toBe(true);
    }
    const best = plan.options.filter((o) => o.best);
    expect(best).toHaveLength(1);
    expect(best[0].unitArea).toBeGreaterThanOrEqual(plan.smallest * 1.15);
    expect(plan.options.find((o) => o.units === best[0].units + 1)?.roomy ?? false).toBe(false);
    // Every recommended plan passes the land checks.
    expect(plotMisfitText({ ...at(5), units: best[0].units, unitArea: best[0].unitArea })).toBeNull();
    expect(coverageText({ ...at(5), units: best[0].units, unitArea: best[0].unitArea })!.high).toBe(false);
  });

  it('gives more flats on more land, and fewer when the flats have more rooms', () => {
    const best = (katha: number, rooms?: Partial<Inputs>) => autoPlan(at(katha, rooms))!.options.find((o) => o.best)!.units;
    expect(best(10)).toBeGreaterThan(best(5));
    expect(best(10, { bedrooms: 1, washrooms: 1 })).toBeGreaterThan(best(10));
  });

  it('says when not even one flat fits', () => {
    expect(autoPlan(at(0.5, { bedrooms: 4, washrooms: 4 }))!.options).toEqual([]);
    expect(smallestFlat(at(5))).toBeGreaterThan(smallestFlat(at(5, { bedrooms: 1, washrooms: 1 })));
  });
});

describe('the ground floor', () => {
  // Changed 2026-12-17 (the owner's decision): until then a 1-floor building always had the flats per floor and the
  // ground floor's own number was ignored, which let a second floor make the building cheaper (estimate-random, see
  // one-floor-ground-flats.test.ts). Now one floor uses the ground floor's number too; left empty, the flats per floor.
  it('with one floor, the ground floor is the only floor, and it has the ground floor\'s own number of flats', () => {
    const one = { ...base, floors: 1, units: 2, unitArea: 1800, groundUse: 'flats', groundUnits: 5, plotKatha: 10, landUnit: 'katha' };
    // 5 flats share the 2 × 1800 sq ft floor: 720 sq ft each, too small for 3 bedrooms and 3 washrooms.
    expect(groundFlat(one)!.unitArea).toBe(720);
    expect(checkInputs(one, limits).groundUnits?.en).toMatch(/^Each ground-floor flat is about 720 sq ft\./);
    expect(calculateEstimate(one).volumes.homes).toBe(5);
    expect(calculateEstimate({ ...one, groundUnits: null }).volumes.homes).toBe(2);
    expect(calculateEstimate(one).cost.total).not.toBe(calculateEstimate({ ...one, groundUnits: null }).cost.total);
    expect(groundFlat({ ...one, groundUnits: null })).toBeNull();
  });

  it('more flats on the ground floor are smaller, and their rooms must fit', () => {
    // 2 flats of 1800 sq ft a floor: 5 on the ground floor are 720 sq ft each, too small for 3 bedrooms and 3 washrooms.
    const many = { ...base, floors: 10, units: 2, unitArea: 1800, groundUse: 'flats', groundUnits: 5, plotKatha: 10, landUnit: 'katha' };
    expect(groundFlat(many)!.unitArea).toBe(720);
    expect(checkInputs(many, limits).groundUnits?.en).toMatch(/^Each ground-floor flat is about 720 sq ft\. 3 bedrooms, 3 washrooms, 1 kitchen are not possible in 720 sq ft\./);
    expect(checkInputs({ ...many, groundUnits: 3 }, limits)).toEqual({});
  });
});

describe('the piling work rate', () => {
  it('starts at an example of 1,800 taka a metre, so every estimate has a piling cost', async () => {
    const rows = await db.rpc<any[]>(admin, 'estimate_defaults');
    expect(rows.find((r) => r.key === 'rateBoredPile')?.value).toBe(1800);
  });
});


describe('the preliminary design', () => {
  it('puts columns about 5 m apart, carries the whole load, and never gives a column too few piles', async () => {
    const { preliminaryDesign } = await import('../src/estimator/design');
    const i: Inputs = { ...base, floors: 10, units: 2, unitArea: 1500 };
    const r = calculateEstimate(i);
    const d = preliminaryDesign(i, r, 300, 0.508);
    // 3,000 sq ft = 278.7 m2, about 19.0 x 14.6 m: 5 x 4 columns.
    expect([d.columnsX, d.columnsY, d.columns]).toEqual([5, 4, 20]);
    expect(d.columnSide).toBeGreaterThanOrEqual(0.3);
    expect(d.piles).not.toBeNull();
    // The piles together carry at least the whole load, and every column has at least 2.
    expect(d.piles!.total * 300).toBeGreaterThanOrEqual(d.load);
    expect(Math.min(d.piles!.perColumn.corner, d.piles!.perColumn.edge, d.piles!.perColumn.inner)).toBeGreaterThanOrEqual(2);
    expect(d.piles!.capConcrete).toBeGreaterThan(0);
    // The engineer's load is used when it is higher.
    expect(preliminaryDesign({ ...i, buildingLoad: d.load * 2 }, r, 300, 0.508).load).toBeCloseTo(d.load * 2, 6);
    // Without a soil report there is no pile count.
    expect(preliminaryDesign(i, r, null, 0.508).piles).toBeNull();
  });
});

describe('materials for each part of the building', () => {
  it('adds up to the estimate, for any building', async () => {
    const { materialsByPart } = await import('../src/estimator/boq');
    for (const i of [base, old, { ...base, floors: 6, units: 2, pileCount: 40, capConcrete: 30 }, { ...base, pileCount: 0, capConcrete: 0 }] as Inputs[]) {
      const r = calculateEstimate(i);
      const rows = materialsByPart(i, r);
      for (const k of MATERIAL_IDS) {
        const sum = rows.reduce((a, x) => a + x.amounts[k], 0);
        expect(sum, k).toBeCloseTo(r.quantities.net[k] * wasteOf(i, k), 6);
      }
      expect(rows.reduce((a, x) => a + x.cost, 0)).toBeCloseTo(
        MATERIAL_IDS.reduce((a, k) => a + r.quantities.net[k] * wasteOf(i, k) * r.cost.rates[k], 0), 4);
      expect(rows.some((x) => x.id === 'pile')).toBe(i.pileCount > 0);
    }
  });
});

describe('the foundation taken from the soil report', () => {
  const cap = (strict: number) => ({ complete: true, boreholes: 3, missing: [], strict_kn: strict, design_kn: strict * 2, signed: true, load_tested: false });
  it('chooses the lowest-cost pile size, with enough piles, and never uses a size the report does not cover', async () => {
    const { planFromReport } = await import('../src/estimator/design');
    const { pileCheck } = await import('../src/estimator/strict');
    const i: Inputs = { ...base, floors: 6, units: 2, rateBoredPile: 1800 };
    const choices = [
      { pileDia: 0.457, pileLength: 18.3, capacity: cap(300) },
      { pileDia: 0.508, pileLength: 18.3, capacity: cap(380) },
      { pileDia: 0.61, pileLength: 19.8, capacity: { complete: false, boreholes: 3, missing: ['BH-2'] } },
    ];
    const plan = planFromReport(i, choices)!;
    expect(plan).not.toBeNull();
    const next = { ...i, ...plan.patch };
    const r = calculateEstimate(next);
    expect(r.cost.total).toBeCloseTo(plan.total, 6);
    // Every size the report covers was tried, and none was cheaper.
    for (const c of choices.slice(0, 2)) {
      const other = planFromReport(i, [c])!;
      expect(other.total).toBeGreaterThanOrEqual(plan.total - 1e-6);
    }
    expect(plan.patch.pileDia).not.toBe(0.61);
    const capacity = choices.find((c) => c.pileDia === plan.patch.pileDia)!.capacity as any;
    expect(pileCheck(next, r, capacity).tooFew).toBe(false);
    expect(planFromReport(i, [choices[2]])).toBeNull();
  });
});

describe('steel by bar size', () => {
  it('adds up to the estimate’s steel, with the piles, caps and columns by size', async () => {
    const { steelBySize } = await import('../src/estimator/boq');
    for (const i of [base, { ...base, floors: 6, units: 2, pileCount: 40, capConcrete: 30 }, { ...base, pileCount: 0, capConcrete: 0 }, { ...base, pileBarMm: 14 }] as Inputs[]) {
      const r = calculateEstimate(i);
      const bySize = steelBySize(i, r);
      expect(Object.values(bySize).reduce((a, b) => a + b, 0)).toBeCloseTo(r.quantities.total.steel, 6);
      if (i.pileCount > 0 && !i.pileBarMm) expect(bySize.steel_10).toBeGreaterThan(0); // the spiral
    }
  });
});
