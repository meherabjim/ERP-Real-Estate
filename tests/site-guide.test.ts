import { beforeAll, describe, expect, it } from 'vitest';
import { calculateEstimate, type Inputs } from '../src/estimator/calc';
import { chooseFoundation, frameOnly, PILE_CHOICES, planFromReport } from '../src/estimator/design';
import { beamDetail, slabDetail, spanOf } from '../src/estimator/bars';
import { beamBars, beamNeed, mixRatio, siteGuide, slabBars, slabNeed } from '../src/estimator/siteGuide';
import { TestDb } from './helpers';

let base: Inputs;

beforeAll(async () => {
  const db = await TestDb.create();
  const admin = await db.user('super_admin');
  const rows = await db.rpc<any[]>(admin, 'estimate_defaults');
  base = Object.fromEntries(rows.map((r) => [r.key, r.value])) as Inputs;
}, 120000);

/** Piles from a made-up report where every pile size carries 300 kN. */
const auto = (floors: number): Inputs => {
  const i = { ...base, floors };
  const plan = planFromReport(i, PILE_CHOICES.map((c) => ({ ...c, capacity: { complete: true, boreholes: 1, missing: [], strict_kn: 300 } })));
  return { ...i, ...plan!.patch };
};
/** No soil report: no piles or pile caps; footings up to 5 floors. `footings` false is a report with no pile capacity. */
const bare = (floors: number, footings = true): Inputs => {
  const i = { ...base, floors };
  return { ...i, ...frameOnly(i, footings) };
};

describe('the guide for the site', () => {
  it('works out slab bars a mason can use, the same ones the steel is counted with', () => {
    const i = { ...base, slabThickness: 0.125 };
    const s = slabBars(i);
    expect(s.mm).toBe(10);
    expect(s.at).toBe(slabDetail(i, 1, 0.125)!.at);
    expect(s.at).toBe(0.15);
    expect(s.longAt).toBe(0.2);
    expect(s.enough).toBe(true);
    expect((Math.PI * 25 * 1000) / (s.at * 1000)).toBeGreaterThanOrEqual(slabNeed(i));
  });

  it('works out beam bars and stirrups, closer near the columns, the same ones the steel is counted with', () => {
    const i = { ...base, beamWidth: 0.25, beamDepth: 0.45 };
    const b = beamBars(i);
    const d = beamDetail(i, 0.25, 0.45, spanOf(i))!;
    expect([b.bar, b.bottom, b.top, b.topExtra, b.stirrup, b.close, b.at]).toEqual([d.main, d.bottom, d.top, d.topExtra, d.rings.mm, d.rings.closeAt, d.rings.at]);
    expect([16, 20]).toContain(b.bar);
    expect(b.bottom).toBeGreaterThanOrEqual(2);
    expect(b.close).toBeLessThan(b.at);
    expect(b.close).toBeLessThanOrEqual(0.15);
    expect(b.at).toBeLessThanOrEqual(0.3);
    expect(b.enough).toBe(true);
  });

  it('carries the load with the default sizes, from 1 to 15 floors', () => {
    for (const floors of [1, 6, 10, 15]) {
      const i = bare(floors);
      expect(beamBars(i).enough, `${floors} floors beam`).toBe(true);
      expect(slabBars(i).enough, `${floors} floors slab`).toBe(true);
      expect(beamBars(i).bottom * Math.PI * (beamBars(i).bar / 2) ** 2).toBeGreaterThanOrEqual(beamNeed(i));
    }
  });

  it('reads the mix from the cement, sand and stone in a cubic metre', () => {
    expect(mixRatio({ ...base, cementPerM3: 6.5, sandPerM3: 0.45, stonePerM3: 0.9 })).toEqual({ sand: 2, stone: 4 });
  });

  it('changes with the number of floors', () => {
    const one = auto(1); const ten = auto(10);
    const text = (i: Inputs) => siteGuide(i, calculateEstimate(i), 300, true, null).map((p) => p.lines.map((l) => l[1]).join(' ')).join(' ');
    expect(text(ten)).not.toBe(text(one));
    expect(text(ten)).toMatch(/Main bars: \d+ of \d+ mm/);
  });

  it('puts a small building on footings without a soil report, and says to test the soil', () => {
    const i = bare(1);
    expect(i.pileCount).toBe(0);
    expect(i.capConcrete).toBeGreaterThan(0);
    const r = calculateEstimate(i);
    expect(r.quantities.foundation.caps?.footing).toBe(true);
    const parts = siteGuide(i, r, null, false, null);
    expect(parts[0].lines[0][1]).toContain('There is no soil report, so for a small building each column gets a footing');
    expect(parts[0].lines[1][1]).toContain('soil test');
    expect(parts.map((p) => p.id)).not.toContain('piles');
    expect(parts.find((p) => p.id === 'caps')?.title[1]).toBe('Footings');
  });

  it('says the total is incomplete when no foundation could be counted', () => {
    // Piling on "Automatic" (off by default since the combined round, 2026-12-21).
    const i: Inputs = { ...bare(10), withPiling: 'auto' };
    expect([i.pileCount, i.capConcrete, i.footingLoad]).toEqual([0, 0, null]);
    const parts = siteGuide(i, calculateEstimate(i), null, false, null);
    expect(parts[0].lines[0][1]).toContain('No foundation could be counted: even assumed piles do not fit under the building');
    expect(parts.map((p) => p.id)).not.toContain('caps');
  });

  it('uses the weakest borehole, its water and the layer at the pile tip', () => {
    const i = auto(5);
    const soil = {
      boreholes: [{ code: 'BH-2', groundwater_m: 2.5, layers: [{ soil: 'Soft clay', thickness_m: 6 }, { soil: 'Dense sand', thickness_m: 30 }] }],
      groundwater: 3, lowestBorehole: 'BH-2', fs: 2.5,
    };
    const parts = siteGuide({ ...i, pileLength: 18 }, calculateEstimate({ ...i, pileLength: 18 }), 600, true, soil);
    const lines = parts[0].lines.map((l) => l[1]).join(' ');
    expect(lines).toContain('weakest, BH-2');
    expect(lines).toContain('0–6 m: Soft clay');
    expect(lines).toContain('Groundwater is at 2.5 m');
    expect(lines).toContain('in Dense sand');
    expect(lines).toContain("the report's strictest safety factor (2.5)");
  });

  it('takes the highest water of all the boreholes, and asks for dewatering when the pit is below it', () => {
    const i = { ...auto(5), pileLength: 18 };
    const soil = (levels: number[]) => ({
      boreholes: levels.map((w, n) => ({ code: `BH-${n + 1}`, groundwater_m: w, layers: [{ soil: 'Dense sand', thickness_m: 30 }] })),
      groundwater: 3, lowestBorehole: 'BH-1', fs: 2.5,
    });
    const text = (levels: number[]) => siteGuide(i, calculateEstimate(i), 600, true, soil(levels))[0].lines.map((l) => l[1]).join(' ');
    const wet = text([1.8, 0.5]);
    expect(wet).toContain('Groundwater is at 0.5 m (the highest of the boreholes; 0.5–3 m in all)');
    expect(wet).toContain('dewatering');
    expect(text([6, 6])).not.toContain('dewatering');
  });

  it('says so when the report gives no pile capacity, and the piles are on the assumed friction', () => {
    // Piling on "Automatic" (off by default since the combined round, 2026-12-21).
    const c = chooseFoundation({ ...base, floors: 6, units: 4, unitArea: 1200, plotKatha: 10, withPiling: 'auto' }, { plan: null, soil: null, report: true });
    expect(c.source).toBe('assumedPiles');
    const parts = siteGuide(c.inputs, calculateEstimate(c.inputs), c.plan!.perPileKn, false, { boreholes: [], groundwater: null });
    expect(parts[0].lines[0][1]).toContain('The soil report has no pile values, so the piles are worked out on an assumed soil: the SPT readings of the app\'s two sample soil reports, the lower of the two. Approximate, soil report needed');
    // Footings from a report's SPT are not said to be without a report.
    const f = bare(1);
    const withReport = siteGuide(f, calculateEstimate(f), null, false, { boreholes: [], groundwater: null });
    expect(withReport[0].lines[0][1]).toContain("on the bearing capacity from the soil report's SPT");
  });
});
