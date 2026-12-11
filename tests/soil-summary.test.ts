/** The plain-words summary of a soil report: SPT grades, firm ground, loose sand under water and the layer depths. */
import { describe, expect, it } from 'vitest';
import { firmFrom, holeSummary, layerDepths, looseUnderWater, READING_STEPS, sptGrade } from '../src/soil/summary';
import type { Borehole, Spt } from '../src/soil/model';

const spt = (depth_m: number, soil: Spt['soil'], n_field: number): Spt => ({ depth_m, soil, n_field, n60: null, n_corrected: null });
const hole = (readings: Spt[], extra: Partial<Borehole> = {}): Borehole =>
  ({ code: 'BH-1', total_depth_m: 30, groundwater_m: 1.5, layers: [], spt: readings, labs: [], capacities: [], ...extra });

describe('the soil report summary', () => {
  it('grades sand by density and clay by stiffness', () => {
    expect([3, 4, 9, 10, 29, 30, 50].map((n) => sptGrade(n, 'sand').name[1])).toEqual(['very loose', 'loose', 'loose', 'medium dense', 'medium dense', 'dense', 'very dense']);
    expect([1, 2, 4, 8, 15, 31].map((n) => sptGrade(n, 'clay').name[1])).toEqual(['very soft', 'soft', 'medium stiff', 'stiff', 'very stiff', 'hard']);
    expect(sptGrade(9, 'sand').weak).toBe(true);
    expect(sptGrade(8, 'silt').weak).toBe(false);
  });

  it('finds where firm ground starts and stays firm', () => {
    expect(firmFrom([spt(1.5, 'clay', 5), spt(3, 'clay', 12), spt(4.5, 'sand', 14)])).toBe(3);
    // A weak layer lower down moves firm ground below it.
    expect(firmFrom([spt(1.5, 'clay', 9), spt(3, 'sand', 6), spt(4.5, 'sand', 20)])).toBe(4.5);
    expect(firmFrom([spt(1.5, 'clay', 3), spt(3, 'sand', 5)])).toBeNull();
  });

  it('flags loose sand under the water within 15 m, as it can turn to liquid in an earthquake', () => {
    const h = hole([spt(1, 'sand', 5), spt(3, 'sand', 6), spt(9, 'sand', 25), spt(16, 'sand', 4), spt(4, 'clay', 2)]);
    expect(looseUnderWater(h, 1.5).map((s) => s.depth_m)).toEqual([3]);
    expect(looseUnderWater(h, null)).toEqual([]);
    expect(holeSummary(h, null).weakest!.depth_m).toBe(4);
  });

  it('turns layer thicknesses into depths, and uses the report water level when the hole has none', () => {
    const h = hole([], { groundwater_m: null, layers: [{ soil: 'কাদা', thickness_m: 2.4 }, { soil: 'বালি', thickness_m: 4.6 }] });
    expect(layerDepths(h).map((l) => [l.top, l.bottom])).toEqual([[0, 2.4], [2.4, 7]]);
    expect(holeSummary(h, 3).water).toBe(3);
  });

  it('has 8 reading steps, each in both languages', () => {
    expect(READING_STEPS).toHaveLength(8);
    for (const s of READING_STEPS) for (const x of [...s.title, ...s.text]) expect(x.length).toBeGreaterThan(5);
  });
});
