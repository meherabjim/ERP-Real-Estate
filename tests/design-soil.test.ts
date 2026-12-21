/**
 * Design round, phase 4 (2026-12-20): the soil report on the building view. 4A: a report that states one safety factor
 * is added without being refused, and a missing factor is asked for instead of refusing the upload.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { completeSafety, needsSafety, safetyValue } from '../src/soil/safety';
import { TestDb } from './helpers';

let db: TestDb;
let admin: string;
beforeAll(async () => {
  db = await TestDb.create();
  admin = await db.user('super_admin');
});
const hole = { code: 'BH-1', total_depth_m: 20, groundwater_m: null, layers: [], spt: [], labs: [],
  capacities: [{ pile_type: 'bored', diameter_m: 0.508, depth_m: 18.3, skin: null, base: null, weight: null, value: 690, unit: 'kN' }] };
const doc = (fs: Record<string, number | null>) => ({
  title: 'মাটির রিপোর্ট', title_en: 'Soil report', project_id: null, site_name: 'Trial site, Kafrul', boreholes: [hole], conclusions: [],
  fs_used: null, fs_clay: null, fs_sand: null, ...fs,
});

describe('4A: the safety factors', () => {
  it('one stated factor is used for all three', () => {
    expect(completeSafety({ fs_used: 2.5, fs_clay: null, fs_sand: null })).toEqual({ report: { fs_used: 2.5, fs_clay: 2.5, fs_sand: 2.5 }, filled: ['fs_clay', 'fs_sand'], missing: [] });
    expect(completeSafety({ fs_used: null, fs_clay: 2.5, fs_sand: 2.5 }).report.fs_used).toBe(2.5);
    // The method page's own values are kept.
    expect(completeSafety({ fs_used: 2.5, fs_clay: 2.5, fs_sand: 3 })).toEqual({ report: { fs_used: 2.5, fs_clay: 2.5, fs_sand: 3 }, filled: [], missing: [] });
  });
  it('what cannot be known is asked for, never guessed', () => {
    expect(completeSafety({ fs_used: null, fs_clay: 2.5, fs_sand: 3 }).missing).toEqual(['fs_used']);
    expect(completeSafety({ fs_used: null, fs_clay: null, fs_sand: null }).missing).toEqual(['fs_used', 'fs_clay', 'fs_sand']);
    expect([safetyValue('2.5'), safetyValue('2,5'), safetyValue(''), safetyValue('0.5'), safetyValue('abc')]).toEqual([2.5, 2.5, null, null, null]);
    expect(needsSafety({ conclusions: [], boreholes: [hole] })).toBe(true);
    expect(needsSafety({ conclusions: [], boreholes: [{ ...hole, capacities: [] }] })).toBe(false);
  });
  it('a one-factor report is added once completed; the server still refuses pile values without them', async () => {
    await expect(db.rpc(admin, 'import_soil_report', { p_project: null, p_doc: doc({ fs_used: 2.5 }), p_questions: [] })).rejects.toThrow('fs_required');
    const done = completeSafety(doc({ fs_used: 2.5 })).report;
    const id = await db.rpc<string>(admin, 'import_soil_report', { p_project: null, p_doc: done, p_questions: [] });
    expect(await db.as(admin, 'select fs_used, fs_clay, fs_sand from public.soil_reports where id = $1', [id]))
      .toEqual([{ fs_used: 2.5, fs_clay: 2.5, fs_sand: 2.5 }]);
  });
});

import { existsSync, readFileSync } from 'node:fs';
import { calculateEstimate, type Inputs } from '../src/estimator/calc';
import { planFromReport, type PileChoice } from '../src/estimator/design';
import { parseInputs } from '../src/estimator/inputs';
import { fitSpace } from '../src/estimator/space';
import { pileValueKn, type Capacity } from '../src/estimator/strict';
import { readSoilPages, untestedShare } from '../src/soil/readPdf';
import { toItems } from '../src/soil/pdfText';
import { storeysWarning } from '../src/soil/safety';

// A 20" pile of 70 ton in the report: about 690 kN with the report's safety factor of 2.5 already in it.
const cap: Capacity = { complete: true, boreholes: 6, missing: [], strict_kn: 690, fs_used: 2.5, from_spt: false, load_tested: false };

describe('4B: half the capacity without a pile load test', () => {
  it('reads the rule', () => {
    expect(untestedShare('d. Pile load test should be performed. If Pile load test is not performed then the value of pile capacity should be considered half.')).toBe(0.5);
    expect(untestedShare('If load test is not done, take one-third of the value.')).toBeCloseTo(1 / 3, 9);
    expect(untestedShare('Pile load test should be performed.')).toBeNull();
  });
  it('uses half without a test, the report value with one', () => {
    expect(pileValueKn(cap, { pileUntestedShare: 0.5 })).toBeCloseTo(345, 6);
    // A planned load test lifts the report's rule and nothing more (combined round, 2026-12-21, owner: the test is credited
    // once; before, the factor also came down to 2.0, giving 690 × 2.5 / 2).
    expect(pileValueKn(cap, { pileUntestedShare: 0.5, pileLoadTest: true })).toBeCloseTo(690, 6);
    // A report without the rule: the test lowers the factor to 2.0, or to the estimate's own tested factor.
    expect(pileValueKn(cap, { pileLoadTest: true })).toBeCloseTo(690 * 2.5 / 2, 6);
    expect(pileValueKn(cap, { pileLoadTest: true, loadTestSafetyFactor: 2.25 })).toBeCloseTo(690 * 2.5 / 2.25, 6);
    expect(pileValueKn({ ...cap, load_tested: true }, { pileUntestedShare: 0.5 })).toBe(690);
    // A report without the rule: unchanged.
    expect(pileValueKn(cap, {})).toBe(690);
  });
  it('more piles when the capacity is halved', async () => {
    const rows = await db.rpc<any[]>(admin, 'estimate_defaults');
    const start: Inputs = { ...Object.fromEntries(rows.map((r) => [r.key, r.value])), landUnit: 'katha' };
    const i = fitSpace(parseInputs({ ...start, floors: 20, units: 2, unitArea: 1200, plotKatha: 10 }), false);
    const choices: PileChoice[] = [{ pileDia: 0.508, pileLength: 18.3, capacity: cap, clayShare: 1 }];
    const full = planFromReport(i, choices)!;
    const half = planFromReport({ ...i, pileUntestedShare: 0.5 }, choices)!;
    expect(full.perPileKn).toBeCloseTo(690, 6);
    expect(half.perPileKn).toBeCloseTo(345, 6);
    expect(half.patch.pileCount as number).toBeGreaterThan(1.6 * (full.patch.pileCount as number));
    expect(calculateEstimate({ ...i, ...half.patch }).cost.total).toBeGreaterThan(calculateEstimate({ ...i, ...full.patch }).cost.total);
  });
});

describe('4C: the report against the estimate', () => {
  it('warns when the floors differ from the report\'s storeys', () => {
    expect(storeysWarning(10, 20)?.[1]).toBe('The soil report was made for a 10-storey building, but the estimate\'s foundation is for 20 floors. More floors put more load on each pile. Ask the soil consultant whether the report\'s advice holds for this building.');
    expect(storeysWarning(10, 10)).toBeNull();
    expect(storeysWarning(null, 20)).toBeNull();
  });
});

// The two real reports, as anonymised copies outside the repository (tests/soil-pdf.test.ts reads the same files).
const DIR = process.env.SOIL_PDFS ?? 'F:/erp-test-temp/soil-pdfs';
describe.skipIf(!existsSync(`${DIR}/8b1f94d1.pdf`))('4C, 4D: the real reports', () => {
  for (const [file, holes, pages] of [['8b1f94d1.pdf', 6, 49], ['d4fedb23.pdf', 5, 0]] as const) {
    it(`reads ${file} page by page: every borehole, storeys, pile length, the no-test rule`, async () => {
      const data = readFileSync(`${DIR}/${file}`);
      const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const doc = await pdfjs.getDocument({ data: new Uint8Array(data), verbosity: 0 }).promise;
      if (pages) { expect(doc.numPages).toBe(pages); expect(data.length).toBeGreaterThan(10_000_000); }
      const read: ReturnType<typeof toItems>[] = [];
      const t0 = Date.now();
      let longest = 0;
      for (let n = 1; n <= doc.numPages; n++) {
        const t = Date.now();
        read.push(toItems(await (await doc.getPage(n)).getTextContent()));
        longest = Math.max(longest, Date.now() - t);
      }
      await doc.destroy();
      // One page at a time: no single step long enough to freeze the screen.
      expect(longest).toBeLessThan(3000);
      const r = readSoilPages(read);
      expect(r.file.report.boreholes.map((b) => b.code)).toEqual(Array.from({ length: holes }, (_, k) => `BH-${k + 1}`));
      expect(r.file.report.storeys).toBe(10);
      expect(new Set(r.file.report.conclusions.map((c) => c.depth_m)).size).toBe(1);
      expect(r.file.report.conclusions[0].depth_m).toBeCloseTo(file === '8b1f94d1.pdf' ? 18.288 : 19.812, 3);
      expect(r.facts.untested_share).toBe(0.5);
      expect(storeysWarning(r.file.report.storeys, 20)).not.toBeNull();
      expect(Date.now() - t0).toBeLessThan(60_000);
    }, 120_000);
  }
});

// Combined round, phase 1 (2026-12-21): report A, 20 floors, with and without a pile load test. The checked data of
// report A (../soil-report-data, outside the repository) is imported into a test database.
import { pileWorking } from '../src/estimator/design';
import { loadWorkContext } from '../src/estimator/workContext';
import { workOut } from '../src/estimator/workOut';
const REPORT_A = '../soil-report-data/report-A-ibrahimpur.json';
describe.skipIf(!existsSync(REPORT_A))('report A, 20 floors: piles with and without a load test', () => {
  it('a test halves nothing twice; with or without one nothing fits, the closest is counted and needs review', async () => {
    const file = JSON.parse(readFileSync(REPORT_A, 'utf8'));
    const id = await db.rpc<string>(admin, 'import_soil_report', { p_project: null, p_doc: { ...file.report, site_name: 'Trial site' }, p_questions: file.questions ?? [] });
    await db.rpc(admin, 'set_soil_untested_share', { p_id: id, p_share: 0.5 });
    const b = { rpc: (n: string, a: Record<string, unknown>) => db.rpc(admin, n, a), select: async () => [] } as never;
    const ctx = await loadWorkContext(b, null, id);
    const rows = await db.rpc<any[]>(admin, 'estimate_defaults');
    const start: Inputs = { ...Object.fromEntries(rows.map((r) => [r.key, r.value])), landUnit: 'katha' };
    const run = (pileLoadTest: boolean) => workOut(parseInputs({ ...start, floors: 20, units: 2, unitArea: 1200, plotKatha: 10, groundUse: 'parking', pileLoadTest }),
      { ...ctx, start: parseInputs(start), untestedShare: 0.5 });
    // Every size: without a test exactly half the value with one.
    for (const c of ctx.plan!) {
      const without = pileValueKn(c.capacity, { pileUntestedShare: 0.5 });
      if (without) expect(pileValueKn(c.capacity, { pileUntestedShare: 0.5, pileLoadTest: true })! / without).toBeCloseTo(2, 9);
    }
    const tested = run(true); const untested = run(false);
    // 2026-12-21 (owner's decision 3): the piles are planned on the report's bearing at footing level (24 kN/m², soft
    // top soil), not the default 100. Under the pile raft the soil carries 0.5 × 244.7 m² × 24 = 2,937 kN, not 12,237,
    // so with a test 145 piles for the load and 28 for the earthquake: 173, where 154 fit. It was 154 (just fitting).
    expect(tested.ground.soilBearing).toBe(24);
    expect(tested.choice.closest).toBe(true);
    expect(tested.choice.inputs.pileCount).toBe(173);
    // On the default bearing (the old bug) the same building came out at the 154 that just fit.
    const onDefault = planFromReport({ ...forFoundationOf(tested.fitted), soilBearing: 100 }, ctx.plan!)!;
    expect(onDefault.closest).toBeUndefined();
    expect(onDefault.patch.pileCount).toBe(154);
    // Without a test: no size fits; the closest pile raft is counted, with the options, never the 398 that cannot fit.
    expect(untested.choice.closest).toBe(true);
    expect(untested.choice.warn?.en).toMatch(/needs the engineer's review. Options: wider or longer piles, a pile load test/);
    expect(untested.choice.inputs.pileRaft).toBe(true);
    expect(untested.choice.inputs.pileCount).toBe(332);
    const w = pileWorking(forFoundationOf(untested.ground), ctx.plan!);
    expect(w.map((x) => [x.loadTest, x.fits])).toEqual([[false, false], [true, false]]);
    expect(w.map((x) => x.piles)).toEqual([332, 173]);
    expect(w[0].share).toBe(0.5);
    expect(w[1].share).toBe(1);
    // For one pile size, half the value needs about twice the piles.
    const one = ctx.plan!.filter((c) => c.pileDia === 0.508 && c.pileLength === 18.3);
    const f = forFoundationOf(tested.ground);
    const a = planFromReport({ ...f, pileUntestedShare: 0.5, pileLoadTest: true }, one)!;
    const z = planFromReport({ ...f, pileUntestedShare: 0.5, pileLoadTest: false }, one)!;
    const ratio = Number((z.closest?.patch ?? z.patch).pileCount) / Number((a.closest?.patch ?? a.patch).pileCount);
    expect(ratio).toBeGreaterThan(1.6);
    expect(ratio).toBeLessThan(2.4);
  }, 300_000);
});
import { forFoundation as forFoundationOf } from '../src/estimator/design';
