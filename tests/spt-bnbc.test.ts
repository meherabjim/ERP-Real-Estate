/**
 * BNBC 2020 Part 6 values for piles in clay and silt from SPT N, the lower of BNBC and the usual method as the design
 * value, and the settlement warning for footings and rafts.
 */
import { describe, expect, it } from 'vitest';
import { assumedCapacityKn, BNBC_SPT, SAMPLE_PROFILES, sptBoth, sptCapacityKn, sptParts, sptPartsBy } from '../src/estimator/assumedSoil';
import { rawSptNote, SETTLEMENT, settlementWarning } from '../src/soil/design';
import type { Borehole, SoilDoc } from '../src/soil/model';
import { sptCapacity, sptCapacityBnbc } from '../src/soil/sptCheck';

type Row = [number, string, number];
const layer = (soil: string, n: number, to = 30): Row[] => Array.from({ length: Math.round(to / 1.5) }, (_, k) => [1.5 * (k + 1), soil, n]);
const area = (d: number) => (Math.PI * d * d) / 4;

describe('pile values from SPT N, BNBC 2020 for clay and silt', () => {
  it('takes clay and silt skin friction as 1.67 N kPa, at most 70', () => {
    for (const [soil, n] of [['clay', 10], ['clay', 50], ['silt', 20]] as const) {
      const p = sptPartsBy(layer(soil, n), 0.5, 12, 0, 'bnbc')!;
      expect(p.clay).toBeCloseTo(Math.min(1.67 * n, 70) * Math.PI * 0.5 * 12, 6);
      expect(p.sand).toBe(0);
    }
    expect(BNBC_SPT).toEqual({ skin: 1.67, skinMax: 70, clayEnd: 45, siltEnd: 40, siltEndMax: 300 });
  });

  it('takes the end bearing in clay as 45 N and in silt as 40 N, at most 300 kPa', () => {
    expect(sptPartsBy(layer('clay', 12), 0.5, 12, 0, 'bnbc')!.base).toBeCloseTo(45 * 12 * area(0.5), 6);
    expect(sptPartsBy(layer('clay', 40), 0.5, 12, 0, 'bnbc')!.base).toBeCloseTo(45 * 40 * area(0.5), 6);
    expect(sptPartsBy(layer('silt', 5), 0.5, 12, 0, 'bnbc')!.base).toBeCloseTo(Math.min(40 * 5, 300) * area(0.5), 6);
    expect(sptPartsBy(layer('silt', 20), 0.5, 12, 0, 'bnbc')!.base).toBeCloseTo(300 * area(0.5), 6);
  });

  it('leaves sand as it was', () => {
    const sand = layer('sand', 30);
    expect(sptPartsBy(sand, 0.5, 18, 0, 'bnbc')).toEqual(sptPartsBy(sand, 0.5, 18, 0, 'usual'));
  });

  it('uses the lower of BNBC and the usual method as the design value', () => {
    const cases: [Row[], number, number][] = [[layer('clay', 8), 0.5, 15], [[...layer('clay', 6, 9), ...layer('sand', 30).filter((x) => x[0] > 9)], 0.6, 21], [layer('silt', 25), 0.4, 12], [layer('sand', 20), 0.5, 18]];
    for (const [spt, d, l] of cases) {
      const both = sptBoth(spt, d, l)!;
      expect(both.design).toBe(Math.min(both.usual, both.bnbc));
      expect(sptCapacityKn(spt, d, l)).toBe(both.design);
      const p = sptParts(spt, d, l)!;
      expect(Math.max(0, (p.clay + p.sand + p.base - p.weight) / 3)).toBeCloseTo(both.design, 9);
    }
    // In clay BNBC is the lower: 1.67 N against 3 N for the skin, 45 N against 54 N at the tip.
    const clay = sptBoth(layer('clay', 8), 0.5, 15)!;
    expect(clay.bnbc).toBeLessThan(clay.usual);
    // The assumed soil gives both of its weakest borehole, and uses the lower.
    const a = assumedCapacityKn(0.508, 18.3, 6)!;
    expect(a.kn).toBe(Math.min(a.usual, a.bnbc));
  });

  it('shows the BNBC value next to the second opinion on a report, lower in clay', () => {
    const hole: Borehole = { code: 'BH-1', total_depth_m: 30, groundwater_m: 2, layers: [], labs: [], capacities: [],
      spt: layer('clay', 8).map(([depth_m, soil, n]) => ({ depth_m, soil: soil as 'clay', n_field: n, n60: null, n_corrected: null })) };
    expect(sptCapacityBnbc(hole, 0.6, 15)!).toBeLessThan(sptCapacity(hole, 0.6, 15)!);
  });
});

/** A report from SPT rows and a water level. */
const doc = (holes: { code: string; spt: Row[] }[], water: number | null): Pick<SoilDoc, 'groundwater_m' | 'boreholes'> => ({
  groundwater_m: water,
  boreholes: holes.map((h) => ({ code: h.code, total_depth_m: 30, groundwater_m: water, layers: [], labs: [], capacities: [],
    spt: h.spt.map(([depth_m, soil, n]) => ({ depth_m, soil: soil as 'clay', n_field: n, n60: null, n_corrected: null })) })),
});

describe('settlement of footings and rafts (BNBC 2020)', () => {
  it('flags the East Kafrul sample (N 1 near the top), and not a sandy site', () => {
    const kafrul = SAMPLE_PROFILES[1];
    expect(kafrul.holes[0].spt[0]).toEqual([1.524, 'clay', 1]);
    const flag = settlementWarning(doc(kafrul.holes, null), 1.5, 1.5)!;
    expect(flag).not.toBeNull();
    expect(flag[1]).toContain('soft clay (N 1)');
    expect(flag[1]).toContain(`${SETTLEMENT.sandMm} mm`);
    expect(flag[1]).toContain(`${SETTLEMENT.clayMm} mm`);
    expect(flag[1]).toContain(`${SETTLEMENT.differentialMm} mm`);
    expect(flag[1]).toContain('consolidation settlement');
    expect(flag[0]).toContain('কনসলিডেশন');
    expect(settlementWarning(doc([{ code: 'BH-1', spt: layer('sand', 20) }], 10), 1.5, 1.5)).toBeNull();
  });

  it('flags water within the width of the base, and soft clay only within twice the width under it', () => {
    expect(settlementWarning(doc([{ code: 'BH-1', spt: layer('sand', 20) }], 2.5), 1.5, 1.5)![1]).toContain('the water level at 2.5 m');
    // Soft clay 6 m down is past 2 × 1.5 m under a base at 1.5 m.
    const deep: Row[] = layer('sand', 20).map((x) => (x[0] === 6 ? [6, 'clay', 2] : x));
    expect(settlementWarning(doc([{ code: 'BH-1', spt: deep }], 10), 1.5, 1.5)).toBeNull();
    expect(settlementWarning(doc([{ code: 'BH-1', spt: deep }], 10), 1.5, 2.5)).not.toBeNull();
  });

  it('asks the engineer to correct a field N to N60', () => {
    const raw = doc([{ code: 'BH-1', spt: layer('sand', 20) }], 10);
    expect(rawSptNote(raw)![1]).toContain('N60');
    const corrected = { boreholes: raw.boreholes.map((h) => ({ ...h, spt: h.spt.map((x) => ({ ...x, n60: x.n_field })) })) };
    expect(rawSptNote(corrected)).toBeNull();
  });
});
