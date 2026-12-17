/**
 * One load table (src/estimator/loads.ts, BNBC 2020 Part 6) used by every check: the own weight, the foundation load,
 * the strip footing pressure, the slab and beam guide, and the defaults; and the column sized for 1.2 D + 1.6 L.
 */
import { describe, expect, it } from 'vitest';
import { calculateEstimate, STRIP, type Inputs } from '../src/estimator/calc';
import { carriedWeight, DESIGN, preliminaryDesign, stripPressure, tankLoad } from '../src/estimator/design';
import { FIELDS } from '../src/estimator/fields';
import { COMBINATIONS, factoredLoad, LOADS } from '../src/estimator/loads';
import { columnGrid } from '../src/estimator/piling';
import { slabLoad } from '../src/estimator/siteGuide';
import { finishWeight, floorLoad, liveWeight, ownWeight } from '../src/estimator/strict';
import { OLD_SCOPE } from './helpers';

const base: Inputs = { ...Object.fromEntries(FIELDS.map((f) => [f.key, f.value])), rateBoredPile: 1800, ...OLD_SCOPE };
const building = (more: Inputs = {}): Inputs => ({ ...base, floors: 6, units: 2, unitArea: 1200, plotKatha: 5, ...more });

describe('one load table, BNBC 2020 Part 6', () => {
  it('has the BNBC values, and the new estimate starts with them', () => {
    expect(LOADS).toEqual({ concrete: 24, brick: 19, finish: 1.5, live: 2.0, liveStair: 4.8, liveRoof: 1.5 });
    expect(FIELDS.find((f) => f.key === 'finishLoad')!.value).toBe(LOADS.finish);
    expect(FIELDS.find((f) => f.key === 'liveLoad')!.value).toBe(LOADS.live);
    expect(COMBINATIONS.gravity).toEqual({ dead: 1.2, live: 1.6 });
    expect(COMBINATIONS.quake).toEqual({ dead: 1.2, live: 1.0, quake: 1.0 });
    expect(COMBINATIONS.quakeUplift).toEqual({ dead: 0.9, quake: 1.0 });
  });

  it('strict.ts weighs the concrete and walls with LOADS, and adds the finishes, the floors’ and the roof’s live load', () => {
    const i = building();
    const r = calculateEstimate(i);
    const v = r.volumes;
    expect(ownWeight(r)).toBeCloseTo((v.concreteTotal - v.concrete.pile - v.concrete.groundSlab) * LOADS.concrete + (v.wall + v.parapet) * LOADS.brick, 6);
    expect(finishWeight(i, r)).toBeCloseTo(LOADS.finish * v.area.m2, 6);
    expect(liveWeight(i, r)).toBeCloseTo(LOADS.live * v.area.m2 + LOADS.liveRoof * v.footprint, 6);
    expect(floorLoad(i, r)).toBeCloseTo(finishWeight(i, r) + liveWeight(i, r), 6);
  });

  it('design.ts takes the footings and the walls over the beams out with LOADS, and the strip footing uses LOADS.brick', () => {
    const i = building({ pileCount: 0, capConcrete: 12, footingLoad: 500 });
    const r = calculateEstimate(i);
    expect(carriedWeight(i, r)).toBeCloseTo(ownWeight(r) - r.volumes.concrete.cap * LOADS.concrete - (r.volumes.wallInBeams ?? 0) * LOADS.brick, 6);
    // A small house on load-bearing walls has a brick strip footing.
    const house: Inputs = { ...base, floors: 1, units: 1, unitArea: 380, plotKatha: 2, structure: 'loadBearing' };
    const rh = calculateEstimate(house);
    const strip = rh.volumes.strip!;
    expect(strip.brick).toBeGreaterThan(0);
    expect(stripPressure(house, rh)).toBeCloseTo((ownWeight(rh) + strip.brick * LOADS.brick + floorLoad(house, rh)) / (strip.brick / STRIP.brickHeight), 6);
  });

  it('siteGuide.ts loads the slab with LOADS: 1.2 × (own weight, finish, partitions) + 1.6 × live', () => {
    const i = building();
    expect(slabLoad(i)).toBeCloseTo(1.2 * (LOADS.concrete * i.slabThickness + LOADS.finish + 1) + 1.6 * LOADS.live, 9);
  });

  it('sizes the column for 1.2 D + 1.6 L, dead and live kept apart', () => {
    const i = building({ floors: 10, units: 4, unitArea: 1200, plotKatha: 10 });
    const r = calculateEstimate(i);
    const d = preliminaryDesign(i, r, null, 0.508);
    // Dead: the carried weight, the finishes and the roof tank; live: the floors and the roof.
    expect(d.dead).toBeCloseTo(carriedWeight(i, r) + finishWeight(i, r) + tankLoad(i), 6);
    expect(d.live).toBeCloseTo(liveWeight(i, r), 6);
    expect(d.dead + d.live).toBeCloseTo(d.load, 6);
    const { corners, edges, inner } = columnGrid(i);
    const share = (inner > 0 ? 4 : edges > 0 ? 2 : 1) / (corners + 2 * edges + 4 * inner);
    expect(d.factoredColumnLoad).toBeCloseTo(1.2 * d.dead * share + 1.6 * d.live * share, 6);
    expect(d.factoredColumnLoad).toBeCloseTo(factoredLoad(d.dead * share, d.live * share), 9);
    // The column's side follows from that load and a tied column's strength, in 50 mm steps, at least 300 mm.
    const strength = 0.65 * 0.8 * (0.85 * DESIGN.fc * (1 - DESIGN.steel) + DESIGN.fy * DESIGN.steel);
    expect(d.columnSide).toBeCloseTo(Math.max(0.3, Math.ceil(Math.sqrt((d.factoredColumnLoad * 1000) / strength) / 50) * 0.05), 9);
    // Less than the old 1.4 × (D + L) when the dead load is the larger part.
    expect(d.dead).toBeGreaterThan(d.live);
    expect(d.factoredColumnLoad).toBeLessThan(1.4 * d.columnLoad);
    // The engineer's higher total keeps the same split.
    const more = preliminaryDesign({ ...i, buildingLoad: 2 * d.load }, r, null, 0.508);
    expect(more.dead / more.live).toBeCloseTo(d.dead / d.live, 9);
    expect(more.factoredColumnLoad).toBeCloseTo(2 * d.factoredColumnLoad, 6);
  });
});
