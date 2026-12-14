import { describe, expect, it } from 'vitest';
import { checkReport, type Borehole, type SoilDoc, type Spt } from '../src/soil/model';
import { sptCapacity, sptComparisons, SPT_CHECK_HIGH } from '../src/soil/sptCheck';

// A made-up log: soft clay to 14 m, then dense sand. One SPT value every 1.5 m.
const spt: Spt[] = Array.from({ length: 20 }, (_, k) => {
  const depth = 1.5 * (k + 1);
  return { depth_m: depth, soil: depth < 14 ? 'clay' : 'sand', n_field: depth < 14 ? 8 : 50, n60: null, n_corrected: null };
});
const hole = (value: number): Borehole => ({
  code: 'BH-1', total_depth_m: 30, groundwater_m: 1.5, layers: [], spt, labs: [],
  capacities: [{ pile_type: 'bored', diameter_m: 0.6, depth_m: 21, value, unit: 'kN', skin: null, base: null, weight: null }],
});

describe('the second opinion on pile capacity from the SPT values', () => {
  it('adds the side friction in each layer and the end bearing at the tip', () => {
    const own = sptCapacity(hole(0), 0.6, 21)!;
    const p = Math.PI * 0.6;
    // Clay: 0.55 × 6 × 8 kPa from 0 to 14.25 m (the middle between 13.5 and 15); sand: 50 kPa from there to 21 m.
    const skin = 0.55 * 6 * 8 * p * 14.25 + 50 * p * (21 - 14.25);
    // The tip in sand 7.5 m below the last clay reading at 13.5 m: 13 × 50 × 7.5/0.6 kPa, at most 130 × 50.
    const base = Math.min(130 * 50, 13 * 50 * (7.5 / 0.6)) * (Math.PI * 0.36) / 4;
    expect(own).toBeCloseTo(skin + base, 3);
    // Longer piles carry more, and there is nothing to compare without SPT values.
    expect(sptCapacity(hole(0), 0.6, 24)!).toBeGreaterThan(own);
    expect(sptCapacity({ ...hole(0), spt: [] }, 0.6, 21)).toBeNull();
  });

  it('flags a report value far above it, and not one near it', () => {
    const own = sptCapacity(hole(0), 0.6, 21)!;
    const doc = (allowed: number): SoilDoc => ({
      project_id: null, site_name: 'Test', title: 'Test', consultant: 'Test', engineer_name: 'E', license_no: 'L', report_date: '2026-01-01',
      storeys: 10, groundwater_m: 1.5, fs_used: 2.5, fs_clay: 2.5, fs_sand: 2.5, boreholes: [hole(allowed)], conclusions: [],
    });
    // The report's ultimate value is its safe value times the safety factor.
    const fine = doc((own * 1.2) / 2.5);
    expect(sptComparisons(fine.boreholes, 2.5)[0].ratio).toBeCloseTo(1.2, 6);
    expect(checkReport(fine).map((f) => f.id)).not.toContain('spt-check');
    const high = checkReport(doc((own * (SPT_CHECK_HIGH + 0.3)) / 2.5)).find((f) => f.id === 'spt-check')!;
    expect(high.level).toBe('check');
    expect(high.text[1]).toContain('BH-1, 0.6 × 21 m');
  });
});
