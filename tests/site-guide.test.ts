import { beforeAll, describe, expect, it } from 'vitest';
import { calculateEstimate, type Inputs } from '../src/estimator/calc';
import { frameOnly, PILE_CHOICES, planFromReport } from '../src/estimator/design';
import { beamBars, mixRatio, siteGuide, slabBars } from '../src/estimator/siteGuide';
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
/** No soil report: only the columns, no piles or pile caps. */
const bare = (floors: number): Inputs => {
  const i = { ...base, floors };
  return { ...i, ...frameOnly(i) };
};

describe('the guide for the site', () => {
  it('works out slab bars a mason can use', () => {
    const s = slabBars({ ...base, slabThickness: 0.125 });
    // 0.05 × (1.2 × (3 + 1.5 + 1) + 3.2) × 25 = 12.25 kN·m a metre needs 10 mm bars about 250 mm apart, limited to 2 × 125 mm.
    expect(s.mm).toBe(10);
    expect(s.at).toBe(0.25);
  });

  it('works out beam bars and stirrups, closer near the columns', () => {
    const b = beamBars({ ...base, beamWidth: 0.25, beamDepth: 0.45 });
    expect([16, 20]).toContain(b.bar);
    expect(b.bottom).toBeGreaterThanOrEqual(2);
    expect(b.close).toBeLessThan(b.at);
    expect(b.close).toBeLessThanOrEqual(0.15);
    expect(b.at).toBeLessThanOrEqual(0.3);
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

  it('leaves the piles and pile caps out without a soil report', () => {
    const i = bare(1);
    expect(i.pileCount).toBe(0);
    expect(i.capConcrete).toBe(0);
    const parts = siteGuide(i, calculateEstimate(i), null, false, null);
    expect(parts[0].lines[0][1]).toContain('There is no soil report, so the piles and pile caps are not in this estimate');
    expect(parts.map((p) => p.id)).not.toContain('piles');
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

  it('says so when the report gives no pile capacity', () => {
    const i = bare(2);
    const parts = siteGuide(i, calculateEstimate(i), null, false, { boreholes: [], groundwater: null });
    expect(parts[0].lines[0][1]).toContain('The soil report gives no pile capacity');
  });
});
