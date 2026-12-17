/**
 * The soil report reader on made-up pages (the real PDFs are tested in soil-pdf.test.ts when they are on the machine).
 * The first part pins what the reader gives for the known layout, so the step-9 changes cannot change it.
 */
import { describe, expect, it } from 'vitest';
import type { Borehole, SoilDoc } from '../src/soil/model';
import { soilOf } from '../src/soil/profiles';
import { readSoilPages } from '../src/soil/readPdf';
import { validateRead } from '../src/soil/validate';
import { knownReport, metricLogPage, metricPilePage, metricSptPage } from './soil-read-pages';

const ft = (x: number) => Math.round(x * 0.3048 * 1000) / 1000;

describe('the known layout reads as before', () => {
  it('reads the SPT tables, the pile table, the logs and the conclusion', () => {
    const got = readSoilPages(knownReport());
    expect(got.skipped).toEqual([]);
    const r = got.file.report;
    expect([r.storeys, r.groundwater_m, r.fs_used]).toEqual([10, ft(5), 2.5]);
    expect(r.conclusions).toEqual([{ pile_type: 'bored', diameter_m: 0.508, depth_m: ft(65), value: 65, unit: 'short_ton' }]);
    expect(r.boreholes.map((b) => b.code)).toEqual(['BH-1', 'BH-2']);
    const [a, b] = r.boreholes;
    expect(a.spt).toHaveLength(10);
    expect(a.spt[0]).toEqual({ depth_m: ft(5), soil: 'clay', n_field: 2, n60: 1.8, n_corrected: 2.2 });
    expect(a.spt[9]).toEqual({ depth_m: ft(50), soil: 'sand', n_field: 31, n60: 27.9, n_corrected: 34.1 });
    expect(b.spt.map((s) => s.n_field)).toEqual([3, 4, 6, 9, 13, 16, 20, 24, 28, 33]);
    expect(b.spt.map((s) => s.soil)).toEqual(['clay', 'clay', 'silt', 'silt', 'sand', 'sand', 'sand', 'sand', 'sand', 'sand']);
    expect([a.total_depth_m, a.groundwater_m, b.groundwater_m]).toEqual([ft(50), ft(4.5), ft(5)]);
    expect(a.layers.map((l) => [l.thickness_m, l.soil_en])).toEqual([[ft(8), 'Soft clayey silt'], [ft(42), 'Medium dense fine sand']]);
    expect(a.capacities).toHaveLength(10);
    expect(a.capacities[0]).toEqual({ pile_type: 'bored', diameter_m: 0.508, depth_m: ft(20), skin: 10, base: 5, weight: 2, value: 6, unit: 'short_ton' });
    expect(b.capacities).toEqual([]);
  });
});

describe('another lab, in metres', () => {
  const soils = ['Soft clayey SILT', 'ML', 'ML', 'Silty SAND', 'SM', 'SM', 'SM', 'SP', 'SP', 'SP'];
  const rows = (from: number, ns: (number | null)[], s: string[]) => ns.map((n, k) => ({ m: from + 1.5 * k, n, n60: (n ?? 10) * 0.9, soil: s[k] }));

  it('reads decimals, N under its header, soil codes and descriptions, the log and kN pile values', () => {
    const got = readSoilPages([
      metricSptPage(1, rows(1.5, [2, 3, 5, 9, 12, 15, 18, 22, 27, 31], soils)),
      metricLogPage(1, '16.5 m', '1.2 m'),
      metricPilePage(1),
    ]);
    expect(got.profile).toBe('generic');
    expect(got.skipped).toEqual([]);
    const [h] = got.file.report.boreholes;
    expect(h.spt.map((s) => s.depth_m)).toEqual([1.5, 3, 4.5, 6, 7.5, 9, 10.5, 12, 13.5, 15]);
    expect(h.spt.map((s) => s.n_field)).toEqual([2, 3, 5, 9, 12, 15, 18, 22, 27, 31]);
    expect(h.spt.map((s) => s.soil)).toEqual(['silt', 'silt', 'silt', 'sand', 'sand', 'sand', 'sand', 'sand', 'sand', 'sand']);
    expect(h.spt[0]).toEqual({ depth_m: 1.5, soil: 'silt', n_field: 2, n60: 1.8, n_corrected: null });
    expect([h.total_depth_m, h.groundwater_m]).toEqual([16.5, 1.2]);
    expect(h.capacities).toHaveLength(8);
    // Five columns a size, as in the known layout: skin friction of the step, cumulative skin, base, weight, value. The cumulative one is kept.
    expect(h.capacities[0]).toEqual({ pile_type: 'bored', diameter_m: 0.6, depth_m: 12, skin: 300, base: 200, weight: 60, value: 180, unit: 'kN' });
    expect(got.values.find((v) => v.key === 'spt:BH-1')).toEqual({ key: 'spt:BH-1', page: 1, status: 'ok' });
    expect(got.values.find((v) => v.key === 'water:BH-1')).toEqual({ key: 'water:BH-1', page: 2, status: 'ok' });
    expect(got.values.find((v) => v.key === 'layers:BH-1')?.status).toBe('missing');
  });

  it('leaves out a row it cannot read and flags it, instead of the whole table', () => {
    const s = [...soils];
    s[4] = '';
    const got = readSoilPages([metricSptPage(1, rows(1.5, [2, 3, 5, 9, 12, 15, 18, 22, 27, 31], s))]);
    const [h] = got.file.report.boreholes;
    expect(h.spt.map((x) => x.depth_m)).toEqual([1.5, 3, 4.5, 6, 9, 10.5, 12, 13.5, 15]);
    expect(got.skipped).toEqual([]);
    const f = got.flags.filter((x) => x.key === 'spt:BH-1');
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ page: 1, status: 'flagged' });
    expect(f[0].text[1]).toContain('at 7.5 m on page 1');
    expect(got.values.find((v) => v.key === 'spt:BH-1')?.status).toBe('flagged');
  });

  it('still skips a table that mostly cannot be read', () => {
    const got = readSoilPages([metricSptPage(1, rows(1.5, [2, 3, 5, 9, 12, 15, 18, 22, 27, 31], soils.map((x, k) => (k < 6 ? '' : x))))]);
    expect(got.skipped).toEqual([[1, 'SPT BH-1']]);
  });

  it('joins a table that goes on over the next page', () => {
    const got = readSoilPages([
      metricSptPage(1, rows(1.5, [2, 3, 5, 9, 12, 15, 18, 22, 27, 31], soils)),
      metricSptPage(1, rows(16.5, [33, 35, 38, 40, 41, 43, 44, 46, 48, 50], Array(10).fill('SP')), '(continued)'),
    ]);
    const [h] = got.file.report.boreholes;
    expect(h.spt).toHaveLength(20);
    expect(h.spt[10]).toMatchObject({ depth_m: 16.5, n_field: 33 });
    expect(got.values.find((v) => v.key === 'spt:BH-1')).toMatchObject({ page: 1, status: 'ok' });
  });

  it('knows soil codes and the main word of a description', () => {
    expect(['CL', 'CH', 'ML', 'MH', 'SM', 'SP-SM', 'GW'].map((c) => soilOf([c]))).toEqual(['clay', 'clay', 'silt', 'silt', 'sand', 'sand', 'sand']);
    expect(soilOf(['Silty', 'SAND'])).toBe('sand');
    expect(soilOf(['clayey', 'silt'])).toBe('silt');
    expect(soilOf(['sandy clay'])).toBe('clay');
    expect(soilOf(['Fill'])).toBeNull();
  });
});

describe('the status of each value', () => {
  const hole = (code: string, spt: [number, number][], extra: Partial<Borehole> = {}): Borehole => ({
    code, total_depth_m: 20, groundwater_m: 2, labs: [], capacities: [], layers: [{ soil: '', thickness_m: 20 }],
    spt: spt.map(([d, n]) => ({ depth_m: d, soil: 'sand', n_field: n, n60: null, n_corrected: null })), ...extra,
  });
  const doc = (boreholes: Borehole[], more: Partial<SoilDoc> = {}) => ({ boreholes, conclusions: [{ pile_type: 'bored' as const, diameter_m: 0.5, depth_m: 20, value: 60, unit: 'short_ton' as const }], fs_used: 2.5, ...more });
  const keysOf = (r: ReturnType<typeof validateRead>) => r.flags.map((f) => `${f.key} ${f.status}`);

  it('is ok when every check passes', () => {
    const r = validateRead(doc([hole('BH-1', [[1.5, 5], [3, 8]])]), { 'spt:BH-1': 4 });
    expect(r.flags).toEqual([]);
    expect(r.values).toContainEqual({ key: 'spt:BH-1', page: 4, status: 'ok' });
    expect(r.values.every((v) => v.status === 'ok')).toBe(true);
  });

  it('flags depths that do not go down, N above 50, water below the bottom, layers that do not add up, and a pile value that drops', () => {
    const piles = [20, 25].map((d, k) => ({ pile_type: 'bored' as const, diameter_m: 0.5, depth_m: d, value: [60, 50][k], unit: 'short_ton' as const, skin: null, base: null, weight: null }));
    const r = validateRead(doc([hole('BH-1', [[3, 5], [3, 8], [4.5, 60]], { groundwater_m: 25, layers: [{ soil: '', thickness_m: 15 }], capacities: piles })]), { 'spt:BH-1': 3, 'piles:BH-1': 9 });
    expect(keysOf(r)).toEqual(['spt:BH-1 flagged', 'spt:BH-1 flagged', 'water:BH-1 flagged', 'layers:BH-1 flagged', 'piles:BH-1 flagged']);
    expect(r.flags[0].page).toBe(3);
    expect(r.flags[4].page).toBe(9);
    for (const f of r.flags) expect(f.text[0].replace(/BH-\d+/g, '').replace(/\bN\b/g, '')).not.toMatch(/[A-Za-z]/);
  });

  it('flags a reading far from the other boreholes at the same depth', () => {
    const r = validateRead(doc([hole('BH-1', [[3, 6]]), hole('BH-2', [[3, 7]]), hole('BH-3', [[3.1, 30]])]), {});
    expect(keysOf(r)).toEqual(['spt:BH-3 flagged']);
    expect(r.flags[0].text[1]).toContain('about 6.5');
  });

  it('marks what is missing, and pile values in more than one unit', () => {
    const kn = [{ pile_type: 'bored' as const, diameter_m: 0.5, depth_m: 20, value: 600, unit: 'kN' as const, skin: null, base: null, weight: null }];
    const r = validateRead(doc([hole('BH-1', [], { groundwater_m: null, layers: [], capacities: kn })], { conclusions: [], fs_used: null }), {});
    expect(keysOf(r)).toEqual(['spt:BH-1 missing', 'water:BH-1 missing', 'layers:BH-1 missing', 'conclusion missing', 'fs missing']);
    const mixed = validateRead(doc([hole('BH-1', [[1.5, 5]], { capacities: kn })]), {});
    expect(keysOf(mixed)).toEqual(['units flagged']);
    expect(mixed.values.find((v) => v.key === 'units')?.status).toBe('flagged');
  });
});
