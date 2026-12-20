import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { openDatabase, setUpDatabase } from '../src/backend/localDb';
import { calculateEstimate, type Inputs } from '../src/estimator/calc';
import type { DefaultRow } from '../src/estimator/inputs';
import { brickCheck, floorLoad, ownWeight, pileCheck, type Capacity } from '../src/estimator/strict';
import { chooseFoundation, forFoundation, PILE_CHOICES, planFromReport, shallowSoil } from '../src/estimator/design';
import { assumedCapacityKn, SAMPLE_PROFILES, sptCapacityKn } from '../src/estimator/assumedSoil';
import { checkReport, type SoilDoc } from '../src/soil/model';
import { sptComparisons } from '../src/soil/sptCheck';
import { detailFindings, type Details } from '../src/components/SoilDetails';
import { layerLines, mergePiles, parseLayers, parsePiles, parseSpt, sptLines } from '../src/soil/parse';
import { sqlFiles, TestDb, today } from './helpers';

let db: TestDb;
let admin: string;
let staff: string;
let contractor: string;
let project: string;
let defaults: Record<string, DefaultRow>;
let base: Inputs;
let sample: SoilDoc; // the demo report, with the paper's real test values
let sampleId: string;
let secondId: string; // the demo report for the other site

beforeAll(async () => {
  db = await TestDb.create(true);
  const ids = Object.fromEntries((await db.sql('select email, id from auth.users')).map((u) => [u.email.split('@')[0], u.id]));
  [admin, staff, contractor] = [ids.admin, ids.staff, ids.contractor];
  const [report] = await db.sql(`select id, project_id from public.soil_reports where title like '%ক (নমুনা)'`);
  [sampleId, project] = [report.id, report.project_id];
  sample = (await read(admin, sampleId)).doc;
  [{ id: secondId }] = await db.sql(`select id from public.soil_reports where title like '%খ (নমুনা)'`);
  defaults = Object.fromEntries((await db.rpc<DefaultRow[]>(admin, 'estimate_defaults')).map((r) => [r.key, r]));
  base = Object.fromEntries(Object.values(defaults).map((r) => [r.key, r.value]));
}, 60000);

const read = (user: string, id: string) => db.rpc<{ doc: SoilDoc; sizes: any[] }>(user, 'soil_report_data', { p_report: id });
const saveDoc = (user: string, doc: unknown, id: string | null = null, revision: number | null = null) =>
  db.rpc<string>(user, 'save_soil_report', { p_id: id, p_revision: revision, p_doc: doc });
const copy = (): SoilDoc => structuredClone(sample);
const capacity = (id: string, diameter = 0.508, length = 18.3, type = 'bored', user = admin) =>
  db.rpc<Capacity>(user, 'pile_capacity', { p_report: id, p_pile_type: type, p_diameter: diameter, p_length: length });
const loadTest = (id: string, kn: number, passed = true, extra: Record<string, unknown> = {}) => db.rpc(admin, 'add_load_test', {
  p_report: id, p_pile_type: 'bored', p_diameter: 0.508, p_length: 18.3, p_load_kn: kn, p_passed: passed,
  p_date: today(), p_engineer: 'Test Engineer', p_license: 'L-1', ...extra,
});

describe('pile capacity', () => {
  it.each([
    // 1 short ton = 8.896443 kN. Strict = lowest of borehole, conclusion and borehole × 2.5 / 3, with one safety factor
    // only: it is no longer halved without a load test (it was 222.7, 261.5 and 350.5).
    [0.457, 534.5, 534.5, 445.4], [0.508, 627.6, 627.6, 523], [0.61, 841.3, 841.3, 701.1],
  ])('a %s m pile uses the lowest borehole, as it is without a load test', async (diameter, design, allowable, strict) => {
    expect(await capacity(sampleId, diameter)).toMatchObject({
      complete: true, boreholes: 6, lowest_borehole: 'BH-6', design_kn: design, allowable_kn: allowable, strict_kn: strict,
      load_tested: false, fs_used: 2.5, fs_stated: 3, conclusion_above: false, signed: false, storeys: 10,
    });
  });

  it('a 65 ft pile uses its own row, and a size not in the table is worked out from the SPT values', async () => {
    expect(await capacity(sampleId, 0.508, 19.8)).toMatchObject({ design_kn: 659.5, conclusion_kn: null, from_spt: false });
    expect(await capacity(sampleId, 0.508, 19)).toMatchObject({ complete: true, from_spt: true, fs_used: 3 });
    expect(await capacity(sampleId, 0.5)).toMatchObject({ complete: true, from_spt: true });
    // Precast piles are never worked out, only read from the report.
    expect((await capacity(sampleId, 0.508, 18.3, 'precast')).complete).toBe(false);
  });

  it('one borehole without a value or SPT readings makes the result incomplete', async () => {
    const doc = copy();
    doc.boreholes[5].capacities = [];
    doc.boreholes[5].spt = doc.boreholes[5].spt.filter((x) => x.depth_m < 10);
    const result = await capacity(await saveDoc(admin, doc));
    expect(result).toEqual({ complete: false, boreholes: 6, missing: ['BH-6'] });
  });

  it('flags a conclusion above the lowest borehole', async () => {
    const doc = copy();
    doc.conclusions = doc.conclusions.map((c) => ({ ...c, value: c.value + 1 }));
    const id = await saveDoc(admin, doc);
    expect((await capacity(id)).conclusion_above).toBe(true); // 71 against 70.55
    expect(checkReport(doc).map((f) => f.id)).toContain('conclusion-bored-0.508-18.288');
  });

  it('refuses "ton", and tells a short ton from a metric tonne', async () => {
    for (const unit of ['ton', 'Ton', '', null]) {
      const doc: any = copy();
      doc.boreholes[0].capacities[0].unit = unit;
      await expect(saveDoc(admin, doc)).rejects.toThrow('unit_unclear');
      const other: any = copy();
      other.conclusions[0].unit = unit;
      await expect(saveDoc(admin, other)).rejects.toThrow('unit_unclear');
    }
    const doc = copy();
    for (const h of doc.boreholes) for (const c of h.capacities) c.unit = 'metric_tonne';
    expect((await capacity(await saveDoc(admin, doc))).design_kn).toBe(692); // 70.55 × 9.81 = 692.0955
  });

  it('a lower safety factor needs a matching passed load test at twice the value used, with no failed test', async () => {
    const id = await saveDoc(admin, copy());
    const tested = async () => (await capacity(id)).load_tested;
    await loadTest(id, 1255); // 2 × 627.64 = 1,255.29 kN
    expect(await tested()).toBe(false);
    await loadTest(id, 2000, true, { p_diameter: 0.61 });
    expect(await tested()).toBe(false);
    // A test just over twice the report's value only allows the value it proved; the factor comes down from 3 towards
    // 2.0 as far as the test load allows, never further.
    await loadTest(id, 1256);
    expect(await capacity(id)).toMatchObject({ load_tested: true, allowable_kn: 627.9, strict_kn: 523.3 });
    await loadTest(id, 1600);
    expect(await capacity(id)).toMatchObject({ load_tested: true, allowable_kn: 800, strict_kn: 666.6 });
    await loadTest(id, 1883); // FS 3 → 2.0 is 1.5 times: 627.64 × 1.5 = 941.46, and 523.03 × 1.5 = 784.55
    expect(await capacity(id)).toMatchObject({ load_tested: true, allowable_kn: 941.4, strict_kn: 784.5 });
    await loadTest(id, 5000);
    expect(await capacity(id)).toMatchObject({ load_tested: true, allowable_kn: 941.4, strict_kn: 784.5 });
    await loadTest(id, 900, false);
    expect(await capacity(id)).toMatchObject({ load_tested: false, allowable_kn: 627.6, strict_kn: 523 });
    await expect(db.sql('delete from public.load_tests')).rejects.toThrow('append_only');
    await expect(loadTest(id, 1, true, { p_license: '' })).rejects.toThrow('soil_signature_missing');
    await expect(loadTest(id, 1, true, { p_date: '2999-01-01' })).rejects.toThrow('invalid_date');
    await expect(db.rpc(staff, 'add_load_test', {
      p_report: id, p_pile_type: 'bored', p_diameter: 0.5, p_length: 18, p_load_kn: 1, p_passed: true, p_date: today(), p_engineer: 'AB', p_license: 'CD',
    })).rejects.toThrow('access_denied');
  });
});

describe('saving and accepting a report', () => {
  it('reading a report returns everything that was saved, and every pile size', async () => {
    const id = await saveDoc(admin, copy());
    const { doc, sizes } = await read(admin, id);
    expect(doc).toEqual(sample);
    expect(doc.boreholes.flatMap((h) => h.spt)).toHaveLength(119);
    expect(doc.boreholes.flatMap((h) => h.capacities)).toHaveLength(714);
    expect(sizes).toHaveLength(120); // six sizes at 20 depths
    expect(sizes.find((x) => x.diameter_m === 0.508 && x.depth_m === 18.288).capacity).toEqual(await capacity(id));
  });

  it('saving without changes keeps the same rows, and an old copy cannot overwrite a newer one', async () => {
    const id = await saveDoc(admin, copy());
    const ids = () => db.sql(`select c.id from public.pile_capacities c join public.boreholes b on b.id = c.borehole_id where b.report_id = $1 order by 1`, [id]);
    const before = await ids();
    expect(before).toHaveLength(714);
    await saveDoc(staff, copy(), id, 1);
    expect(await ids()).toEqual(before);
    await expect(saveDoc(admin, copy(), id, 1)).rejects.toThrow('changed_elsewhere');
    const fewer = copy();
    fewer.boreholes.pop();
    await saveDoc(admin, fewer, id, 2);
    expect(await ids()).toHaveLength(594); // BH-6 has six sizes at 20 depths
  });

  it('refuses bad lab results, depths below the hole, repeated boreholes and future dates', async () => {
    const attempt = (change: (d: any) => void) => { const d = copy(); change(d); return saveDoc(admin, d); };
    await expect(attempt((d) => { d.boreholes[0].labs[0].results = { hacked: 1 }; })).rejects.toThrow('lab_invalid');
    await expect(attempt((d) => { d.boreholes[0].labs[0].results = {}; })).rejects.toThrow('lab_invalid');
    await expect(attempt((d) => { d.boreholes[0].labs[0].results = { sand_pct: '<b>' }; })).rejects.toThrow('lab_invalid');
    await expect(attempt((d) => { d.boreholes[1].spt[0].depth_m = 60; })).rejects.toMatchObject({ message: 'depth_too_deep', detail: 'BH-2' });
    await expect(attempt((d) => { d.boreholes[1].code = 'BH-1'; })).rejects.toThrow('already_exists');
    await expect(attempt((d) => { d.report_date = '2999-01-01'; })).rejects.toThrow('invalid_date');
  });

  it('acceptance needs the signature details, the file and every answer, and then locks the report', async () => {
    const id = await saveDoc(admin, copy());
    const accept = (revision: number, user = admin) =>
      db.rpc(user, 'accept_soil_report', { p_id: id, p_revision: revision, p_note: 'Checked the signature' });
    await expect(accept(1, staff)).rejects.toThrow('access_denied');
    await expect(accept(1)).rejects.toThrow('soil_signature_missing');
    const signed = { ...copy(), engineer_name: 'Test Engineer', license_no: 'L-1', report_date: '2026-08-01' };
    await saveDoc(admin, signed, id, 1);
    await expect(accept(2)).rejects.toThrow('soil_file_missing');
    await expect(db.upload(contractor, 'soil_report', id, null, 'application/pdf')).rejects.toThrow();
    const file = await db.upload(staff, 'soil_report', id, null, 'application/pdf');
    await db.rpc(staff, 'add_soil_question', { p_report: id, p_question: 'Which safety factor?' });
    await expect(accept(2)).rejects.toThrow('questions_open');
    const [question] = await db.sql('select id from public.soil_questions where report_id = $1', [id]);
    const answer = (user: string) => db.rpc(user, 'answer_soil_question', { p_id: question.id, p_answer: 'Use 3.0' });
    await expect(answer(staff)).rejects.toThrow('access_denied');
    await answer(admin);
    await expect(answer(admin)).rejects.toThrow('append_only');
    await expect(accept(1)).rejects.toThrow('changed_elsewhere');
    await accept(2);
    expect((await capacity(id)).signed).toBe(true);

    await expect(saveDoc(admin, signed, id, 3)).rejects.toThrow('soil_locked');
    await expect(db.rpc(admin, 'add_soil_question', { p_report: id, p_question: 'Too late now?' })).rejects.toThrow('soil_locked');
    await expect(db.upload(admin, 'soil_report', id, null, 'application/pdf')).rejects.toThrow();
    // Contractors see the test data, but not the file, which can hold names and addresses.
    expect(await db.as(contractor, 'select id from public.files where id = $1', [file.id])).toEqual([]);
    await expect(db.rpc(contractor, 'open_file', { p_file: file.id })).rejects.toThrow('not_found');
  });
});

describe('what the engineer must also record', () => {
  const details = (id: string, revision: number, d: Record<string, unknown>) => db.rpc(admin, 'save_soil_details', { p_id: id, p_revision: revision, p_details: d });
  const fresh = async () => {
    const id = await saveDoc(admin, copy());
    return { id, revision: (await db.sql<any>('select revision from public.soil_reports where id = $1', [id]))[0].revision as number };
  };

  it('saves boring dates, seasons and lab test status, and refuses wrong values', async () => {
    const { id, revision } = await fresh();
    await expect(details(id, revision, { lab_status: { ucs: 'perhaps' } })).rejects.toThrow('invalid_value');
    await expect(details(id, revision, { lab_status: { magic: 'done' } })).rejects.toThrow('invalid_value');
    await expect(details(id, revision, { boreholes: [{ code: 'BH-1', drilled_on: '2999-01-01', season: 'dry' }] })).rejects.toThrow('invalid_date');
    await expect(details(id, revision, { boreholes: [{ code: 'BH-1', drilled_on: null, season: 'winter' }] })).rejects.toThrow('invalid_value');
    await expect(details(id, revision, { boreholes: [{ code: 'BH-99', drilled_on: null, season: 'dry' }] })).rejects.toThrow('not_found');
    await expect(details(id, revision - 1, {})).rejects.toThrow('changed_elsewhere');
    await details(id, revision, { lab_status: { ucs: 'done', atterberg: 'not_done' }, boreholes: [{ code: 'BH-1', drilled_on: '2025-07-10', season: 'monsoon' }] });
    const [r] = await db.sql<any>('select lab_status, revision from public.soil_reports where id = $1', [id]);
    expect(r).toEqual({ lab_status: { ucs: 'done', atterberg: 'not_done' }, revision: revision + 1 });
    expect(await db.sql('select code, drilled_on::text as d, season from public.boreholes where report_id = $1 and drilled_on is not null', [id]))
      .toEqual([{ code: 'BH-1', d: '2025-07-10', season: 'monsoon' }]);
    // Saving the main data again keeps them.
    await saveDoc(admin, copy(), id, revision + 1);
    expect((await db.sql('select season from public.boreholes where report_id = $1 and code = $2', [id, 'BH-1']))[0]).toEqual({ season: 'monsoon' });
  });

  it('an engineer’s groundwater level or safety factor needs a written reason, and the exception is used and shown', async () => {
    const { id, revision } = await fresh();
    await expect(details(id, revision, { design_groundwater_m: 2 })).rejects.toThrow('reason_required');
    await expect(details(id, revision, { fs_exception: 2.5, fs_exception_reason: 'Tip in dense sand, load test planned' })).rejects.toThrow('engineer_required');
    await expect(details(id, revision, { fs_exception: 9, fs_exception_reason: 'x'.repeat(10), fs_exception_by: 'Test Engineer L-1' })).rejects.toThrow('reason_required');
    expect(await capacity(id)).toMatchObject({ fs_stated: 3, strict_kn: 523, fs_exception: false });
    await details(id, revision, {
      design_groundwater_m: 1.5, groundwater_reason: 'Monsoon level from the engineer', fs_exception: 2.5,
      fs_exception_reason: 'Tip in dense sand, load test planned', fs_exception_by: 'Test Engineer L-1',
    });
    // With FS 2.5 instead of 3.0, the lowest of the three values is now the report's conclusion of 70 short tons
    // (622.7 kN), not 627.6 x 2.5 / 3, and it is used as it is: 622.7 kN instead of 523.
    expect(await capacity(id)).toMatchObject({ fs_stated: 2.5, strict_kn: 622.7, fs_exception: true });
    expect(await capacity(sampleId)).toMatchObject({ fs_stated: 3, fs_exception: false }); // other reports are not affected
    await details(id, revision + 1, {});
    expect(await capacity(id)).toMatchObject({ fs_stated: 3, fs_exception: false });
  });

  it('only people who can edit the report can save these', async () => {
    const { id, revision } = await fresh();
    const customer = await db.user('landowner');
    await expect(db.rpc(customer, 'save_soil_details', { p_id: id, p_revision: revision, p_details: {} })).rejects.toThrow(/not_found|access_denied/);
  });
});

describe('who can see soil reports', () => {
  const TABLES = ['soil_reports', 'boreholes', 'spt_readings', 'soil_lab_tests', 'pile_capacities', 'pile_conclusions', 'load_tests', 'soil_questions'];

  it('only admins, construction staff and contractors on the project, unless the admin shows it', async () => {
    const outside = await db.user('contractor');
    const noModule = await db.user('staff', { modules: ['land'] });
    const owner = await db.user('landowner');
    // A report of a published project that the admin shows can be read by every user. Not these, still private.
    for (const table of TABLES) {
      expect((await db.as(contractor, `select * from public.${table}`)).length, table).toBeGreaterThan(0);
      for (const user of [outside, noModule, owner]) expect(await db.as(user, `select * from public.${table}`), table).toEqual([]);
      await expect(db.as(admin, `delete from public.${table}`), table).rejects.toThrow('permission denied');
    }
    for (const user of [outside, noModule, owner]) {
      await expect(capacity(sampleId, 0.508, 18.3, 'bored', user)).rejects.toThrow('not_found');
      await expect(read(user, sampleId)).rejects.toThrow('not_found');
    }
    expect((await read(contractor, sampleId)).doc.boreholes).toHaveLength(6);
    expect((await capacity(sampleId, 0.508, 18.3, 'bored', contractor)).complete).toBe(true);
    await expect(saveDoc(contractor, copy())).rejects.toThrow('access_denied');
    await expect(saveDoc(contractor, copy(), sampleId, 1)).rejects.toThrow('access_denied');
    await expect(saveDoc(outside, copy(), sampleId, 1)).rejects.toThrow();
  }, 60000); // many logins and checks; slow when every test file runs at once

  it('staff cannot use a project they cannot see', async () => {
    const hidden = await db.rpc<string>(admin, 'save_project', {
      p_id: null, p_name: 'Hidden', p_location: '', p_description: '', p_latitude: null, p_longitude: null,
    });
    const id = await saveDoc(admin, { ...copy(), project_id: hidden });
    expect(await db.as(staff, 'select id from public.soil_reports where id = $1', [id])).toEqual([]);
    await expect(saveDoc(staff, { ...copy(), project_id: hidden })).rejects.toThrow('access_denied');
    await expect(saveDoc(staff, copy(), id, 1)).rejects.toThrow('not_found');
    await expect(db.rpc(staff, 'add_soil_question', { p_report: id, p_question: 'Can I see this?' })).rejects.toThrow('not_found');
  });
});

describe('automatic report checks', () => {
  it('finds the problems that are really in the paper', () => {
    const found = checkReport(sample);
    const ids = found.map((f) => f.id);
    for (const id of ['signature', 'fs', 'layers', 'water', 'overburden', 'energy', 'refusal', 'copied', 'soil-BH-4-7.62',
      'sample-BH-4-direct_shear-22.86', 'sample-BH-6-direct_shear-22.86', 'twin-BH-1-atterberg-3.048', 'twin-BH-3-ucs-2.438',
      'twin-BH-6-ucs-2.438', 'twin-BH-6-atterberg-1.524']) expect(ids, id).toContain(id);
    expect(found).toHaveLength(15); // and nothing else, so no false alarms
    // The second opinion from the SPT values agrees with the paper's long piles to within about 10%.
    const second = sptComparisons(sample.boreholes, sample.fs_used);
    expect(second.length).toBeGreaterThan(50);
    for (const x of second) expect(x.ratio, `${x.code} ${x.diameterM} ${x.depthM}`).toBeGreaterThan(0.85);
    for (const x of second) expect(x.ratio).toBeLessThan(1.15);
    expect(found.find((f) => f.id === 'copied')!.text[1]).toContain('BH-3, BH-6');
    expect(found.find((f) => f.id === 'layers')!.text[1]).toContain('BH-1, BH-2, BH-3, BH-4, BH-5, BH-6');
  });

  it('finds the more serious problems in the second report', async () => {
    const found = checkReport((await read(admin, secondId)).doc);
    const ids = found.map((f) => f.id);
    for (const id of ['conclusion-bored-0.508-19.812', 'deep-BH-5-30.48', 'deep-BH-4-28.956', 'raised', 'mixed-n60', 'no-n60', 'grain-BH-4-10.668',
      'grain-BH-5-6.096', 'no-strength-BH-4-2.438', 'twin-BH-4-grain_size-10.668', 'layers', 'water', 'fs']) expect(ids, id).toContain(id);
    expect(ids).not.toContain('conclusion-bored-0.6096-19.812'); // 85 is just below the printed 85.28
    expect(ids).not.toContain('copied');
    expect(ids).not.toContain('capacity-sum');
    for (const { text: [bn, en] } of found) {
      expect(bn.replace(/\b(SPT|UCS|BH-\d|D-\d+)/g, ''), bn).not.toMatch(/[A-Za-z]{2,}/);
      expect(en).not.toMatch(/[ঀ-৿]/);
    }
    expect(await capacity(secondId, 0.508, 19.8)).toMatchObject({
      lowest_borehole: 'BH-3', design_kn: 567.4, conclusion_kn: 578.2, conclusion_above: true, allowable_kn: 567.4, strict_kn: 472.8,
    });
    expect(await capacity(secondId, 0.61, 19.8)).toMatchObject({ lowest_borehole: 'BH-3', design_kn: 758.6, conclusion_above: false, strict_kn: 632.2 });
    expect(await capacity(secondId)).toMatchObject({ lowest_borehole: 'BH-3', design_kn: 508.2, strict_kn: 423.5 });
    expect(await capacity(secondId, 0.4064, 19.8, 'precast')).toMatchObject({ lowest_borehole: 'BH-3', design_kn: 487 });
  });

  it('the two sites stay apart', async () => {
    const [{ project_id: other }] = await db.sql('select project_id from public.soil_reports where id = $1', [secondId]);
    expect(other).not.toBe(project);
    await expect(db.rpc(admin, 'save_estimate', {
      p_id: null, p_revision: null, p_name: 'Wrong site', p_project: project, p_inputs: { ...base, pileCount: 60 }, p_confirmed: {}, p_soil_report: secondId,
    })).rejects.toThrow('soil_wrong_project');
    expect(await db.as(contractor, 'select id from public.soil_reports where id = $1', [secondId])).toEqual([]);
  });

  it('finds a wrong sum in the capacity tables', () => {
    const doc = copy();
    doc.boreholes[2].capacities[0].skin! += 1;
    expect(checkReport(doc).find((f) => f.id === 'capacity-sum')!.text[1]).toContain('BH-3');
  });

  it('every message is in one language', () => {
    const doc = copy();
    doc.conclusions[0].value = 99;
    doc.boreholes[0].capacities[0].value += 1;
    const texts = [...checkReport(doc), ...checkReport({ ...doc, boreholes: [] })].map((f) => f.text);
    for (const [bn, en] of texts) {
      expect(bn.replace(/\b(SPT|UCS|BH-\d|D-\d+)/g, ''), bn).not.toMatch(/[A-Za-z]{2,}/);
      expect(en).not.toMatch(/[ঀ-৿]/);
    }
  });
});

describe('typing in soil data', () => {
  it('reads lines in feet or metres, in Bangla or English', () => {
    expect(parseSpt('5, কাদা, 4, 4, 4\n\n১০\tsand\t12', 'imperial')).toEqual([
      { depth_m: 1.524, soil: 'clay', n_field: 4, n60: 4, n_corrected: 4 },
      { depth_m: 3.048, soil: 'sand', n_field: 12, n60: null, n_corrected: null },
    ]);
    expect(parseLayers('18, silt, some sand', 'imperial')).toEqual([{ soil: 'silt, some sand', thickness_m: 5.486 }]);
    const both = parseLayers('3, পলি, কিছু বালি | silt, some sand', 'metric');
    expect(both).toEqual([{ soil: 'পলি, কিছু বালি', soil_en: 'silt, some sand', thickness_m: 3 }]);
    expect(parseLayers(layerLines(both), 'metric')).toEqual(both);
    expect(parsePiles('20, 60, 70.55, 77.88, 108.23, 9.74', 'imperial', 'short_ton', 'bored')).toEqual([
      { pile_type: 'bored', diameter_m: 0.508, depth_m: 18.288, value: 70.55, unit: 'short_ton', skin: 77.88, base: 108.23, weight: 9.74 },
    ]);
    expect(parseSpt(sptLines(sample.boreholes[0].spt, (s) => s), 'metric')).toEqual(sample.boreholes[0].spt);
  });

  it('names the line that is wrong', () => {
    for (const line of ['5, rock, 4', '5, clay', 'x, clay, 4', '5, clay, 4, x', '5, clay, 4, 4, 4, 4', '5, constructor, 4']) {
      expect(() => parseSpt(`5, clay, 4\n${line}`, 'metric'), line).toThrow(expect.objectContaining({ code: 'line_invalid', detail: '2' }));
    }
    for (const line of ['20, 60', '20, 60, 70, 77', '0, 60, 70', '20, 60, 70, 77, x, 9']) {
      expect(() => parsePiles(line, 'metric', 'kN', 'bored'), line).toThrow('line_invalid');
    }
  });

  it('a new value replaces the old one for the same pile', () => {
    const [old] = parsePiles('0.5, 18, 100', 'metric', 'kN', 'bored');
    const [next] = parsePiles('0.5, 18, 90', 'metric', 'kN', 'bored');
    expect(mergePiles([old], [next])).toEqual([next]);
  });
});

describe('every pile size in one call', () => {
  it('gives the same values as one call for each size, in the order asked', async () => {
    const { PILE_CHOICES } = await import('../src/estimator/design');
    const sizes = JSON.stringify(PILE_CHOICES.map((s) => ({ diameter: s.pileDia, length: s.pileLength })));
    const all = await db.rpc<Capacity[]>(admin, 'pile_capacities', { p_report: sampleId, p_pile_type: 'bored', p_sizes: sizes });
    expect(all).toHaveLength(PILE_CHOICES.length);
    for (const [n, s] of PILE_CHOICES.entries()) expect(all[n]).toEqual(await capacity(sampleId, s.pileDia, s.pileLength));
    expect(all.some((c) => c.complete)).toBe(true);
    const many = JSON.stringify(Array.from({ length: 51 }, () => ({ diameter: 0.5, length: 18 })));
    await expect(db.rpc(admin, 'pile_capacities', { p_report: sampleId, p_pile_type: 'bored', p_sizes: many })).rejects.toThrow('too_many_sizes');
    await expect(db.rpc(admin, 'pile_capacities', { p_report: sampleId, p_pile_type: 'bored', p_sizes: '{}' })).rejects.toThrow('invalid_sizes');
  });
});

describe('load and brick checks', () => {
  it('16 piles cannot carry even the concrete and walls of 10 floors', async () => {
    const cap = await capacity(sampleId);
    const sixteen = { pileCount: 16 };
    // The hand calculation assumes 5-inch walls everywhere; this checks the pile maths, not the wall default (step 5
    // made new outer walls 250 mm), so the outer walls are 0.127 m here.
    const ten = { ...base, ...sixteen, floors: 10, withLift: 'yes', openingArea: 0, noGround: true, stairCount: 0, outerWallThickness: 0.127 }; // solid walls and no stairs, as in the hand calculation
    const r = calculateEstimate(ten);
    // Hand calculation, 23,586 kN, with the lift walls a 10-floor building has: 8.7 m x 0.2 m x (3 m + 0.15 m of the pit) a floor.
    // 2026-12-18 BNBC loads: brickwork at 19 kN/m³ (BNBC 2020 Part 6, Section 2.2), not 18: 1 kN more for every m³ of
    // wall and parapet.
    // 2026-12-20 (the owner's order: the core walls replace brick walls): the lift's 8.7 m of wall a floor is no longer
    // also counted as 127 mm brick, 2.875 m high (3 m less the slab), at the hand calculation's 18 kN/m³.
    expect(ownWeight(r)).toBeCloseTo(23586 + 10 * 8.7 * 0.2 * 3.15 * 24 - 10 * 8.7 * 2.875 * 0.127 * 18 + (r.volumes.wall + r.volumes.parapet) * (19 - 18), 0);
    // 2026-12-18 BNBC loads: 50 piles, not 48: the brickwork at 19 kN/m³ and the roof's live load (not set to 0 here).
    // 2026-12-20: 49, as the lift walls take the place of that much brick wall (the owner's order).
    expect(pileCheck({ ...ten, liveLoad: 0, finishLoad: 0 }, r, cap)).toMatchObject({ tooFew: true, atLeast: 49 }); // 46 without the lift walls; 96 when the pile value was halved
    // 3,000 sq ft x 10 floors is 2,787.09 m2. With 2 kN/m2 for people and 1 for finishes, that adds 8,361 kN.
    // 2026-12-18 BNBC loads: finishes 1.5 kN/m², not 1, and 1.5 kN/m² of roof live load over the 278.7 m² footprint:
    // 2,787.09 × 3.5 + 278.709 × 1.5 = 10,172.88 kN.
    expect(floorLoad(ten, r)).toBeCloseTo(10172.88, 1);
    // 2026-12-18 BNBC loads: 69 piles, not 64: (25,449 + 10,173) / 523 with the heavier bricks, finishes and roof.
    // 2026-12-20: 67, (24,846 + 10,173) / 523, as the lift walls take the place of that much brick wall (the owner's order).
    expect(pileCheck(ten, r, cap)).toMatchObject({ tooFew: true, atLeast: 67 }); // was 33,263 / 523 (128 when the pile value was halved)
    // A larger load from the engineer is used instead, and one below the building's own weight is pointed out.
    expect(pileCheck({ ...ten, buildingLoad: 1e6 }, r, cap).load).toBe(1e6);
    expect(pileCheck({ ...ten, buildingLoad: 100 }, r, cap).loadTooLow).toBe(true);
    expect(pileCheck(ten, r, null)).toMatchObject({ total: null, tooFew: false, atLeast: null });
  });

  it('finds a brick count that cannot fit in the wall', () => {
    // 401.62 bricks x 0.00192318 m3 = 0.7724, and 0.30 m3 of dry mortar is 0.2256 m3 wet. Together: 0.998 m3.
    const good = brickCheck(base);
    expect([good.bricks, good.mortar, good.filled].map((x) => Number(x.toFixed(4)))).toEqual([0.7724, 0.2256, 0.998]);
    expect(good.possible).toBe(true);
    expect(good.filled).toBeLessThanOrEqual(1);
    // The old 500 bricks fill more than the whole wall.
    expect(brickCheck({ ...base, bricksPerM3: 500 })).toMatchObject({ possible: false });
  });
});

describe('real values from the two reports', () => {
  const DIR = new URL('../../soil-report-data/', import.meta.url);
  interface Row { pile_type: string; diameter_m: number; depth_m: number; skin: number; base: number; weight: number; value: number; unit: string }
  const read = (file: string) => (JSON.parse(readFileSync(new URL(file, DIR), 'utf8')) as {
    report: { boreholes: { code: string; capacities: Row[] }[]; conclusions: Row[]; fs_used: number };
  }).report;
  const at = (file: string, diameter: number, feet: number) => Object.fromEntries(read(file).boreholes.map((b) => [b.code,
    b.capacities.find((c) => c.pile_type === 'bored' && Math.abs(c.diameter_m - diameter * 0.0254) < 0.001 && Math.abs(c.depth_m - feet * 0.3048) < 0.001)!]));

  // These files hold only technical values, and are not part of the app. Without them, this is skipped.
  const A = 'report-A-ibrahimpur.json';
  const B = 'report-B-east-kafrul.json';
  it.skipIf(!existsSync(new URL(A, DIR)))('gives the same allowable values, at safety factors of 2.5 and 3', () => {
    const first = at(A, 18, 60)['BH-1'];
    const ultimate = first.skin + first.base - first.weight;
    expect([first.value, Number((ultimate / 2.5).toFixed(2)), Number((ultimate / 3).toFixed(2))]).toEqual([62.22, 62.22, 51.85]);
    expect(at(A, 20, 60)['BH-6'].value).toBe(70.55);
    expect(Math.min(...Object.values(at(A, 20, 60)).map((c) => c.value))).toBe(70.55); // BH-6 really is the lowest
    const second = at(B, 20, 65);
    expect(second['BH-1'].value).toBe(70.62);
    // BH-1 is not the lowest. The lowest is below the 65 in the conclusion, so the app shows a red warning.
    expect(Math.min(...Object.values(second).map((c) => c.value))).toBe(second['BH-3'].value);
    expect(second['BH-3'].value).toBe(63.78);
    expect(read(B).conclusions.find((c) => Math.abs(c.diameter_m - 0.508) < 0.001 && Math.abs(c.depth_m - 19.812) < 0.001)!.value).toBe(65);
  });
  it.skipIf(!existsSync(new URL(A, DIR)))('every value follows from its skin, base and weight, and "ton" alone is never used', () => {
    let count = 0;
    for (const file of [A, B]) {
      const { boreholes, fs_used: fs } = read(file);
      for (const c of boreholes.flatMap((b) => b.capacities)) {
        count += 1;
        expect(Math.abs((c.skin + c.base - c.weight) / fs - c.value), JSON.stringify(c)).toBeLessThanOrEqual(0.0101);
        expect(c.unit).toBe('short_ton');
      }
    }
    expect(count).toBe(1272);
  });
});

describe('estimates', () => {
  const save = (user: string, inputs: Inputs, extra: Record<string, unknown> = {}) => db.rpc<string>(user, 'save_estimate', {
    p_id: null, p_revision: null, p_name: 'Strict test', p_project: project, p_inputs: inputs, p_confirmed: {}, p_soil_report: sampleId, ...extra,
  });

  it('an exact copy is refused, but a changed version is allowed', async () => {
    const first = { ...base, pileCount: 40 };
    const id = await save(admin, first);
    const [{ ref_no }] = await db.sql('select ref_no from public.estimates where id = $1', [id]);
    await expect(save(admin, first, { p_name: 'Another name' })).rejects.toMatchObject({ message: 'estimate_duplicate', detail: ref_no });
    const other = await save(admin, { ...base, pileCount: 41 });
    await expect(save(admin, first, { p_id: other, p_revision: 1 })).rejects.toThrow('estimate_duplicate');
    await save(admin, first, { p_id: id, p_revision: 1, p_name: 'New name' }); // the same estimate can be saved again
    expect(await save(contractor, first)).toBeTruthy(); // another person's estimate
    await db.rpc(admin, 'archive_estimate', { p_id: id });
    expect(await save(admin, first)).toBeTruthy();
  });

  it('can use only a soil report for the same project that the user can see', async () => {
    const other = await db.rpc<string>(admin, 'save_project', {
      p_id: null, p_name: 'Other site', p_location: '', p_description: '', p_latitude: null, p_longitude: null,
    });
    const inputs = { ...base, pileCount: 50 };
    await expect(save(admin, inputs, { p_project: other })).rejects.toThrow('soil_wrong_project');
    await expect(save(admin, inputs, { p_project: null })).rejects.toThrow('soil_wrong_project');
    const stranger = await db.user('contractor');
    await expect(save(stranger, inputs)).rejects.toThrow('soil_wrong_project');
    await save(admin, inputs);
    await expect(db.rpc(admin, 'archive_soil_report', { p_id: sampleId })).rejects.toThrow('soil_in_use');
    const [{ revision }] = await db.sql('select revision from public.soil_reports where id = $1', [sampleId]);
    await expect(saveDoc(admin, { ...copy(), project_id: other }, sampleId, revision)).rejects.toThrow('soil_in_use');
    const unused = await saveDoc(admin, copy());
    await db.rpc(admin, 'archive_soil_report', { p_id: unused });
    await expect(save(admin, { ...base, pileCount: 51 }, { p_soil_report: unused })).rejects.toThrow('soil_wrong_project');
  });

  it('a confirmed rate needs a source and a price date that is not in the future', async () => {
    const update = (set: string) => db.as(admin, `update public.rates set ${set} where key = 'steel'`);
    // Every rate starts confirmed with today's date; without a date it cannot stay confirmed.
    await expect(update(`price_date = null`)).rejects.toThrow('price_date_required');
    await update(`status = 'example', price_date = null`);
    await expect(update(`status = 'confirmed'`)).rejects.toThrow('price_date_required');
    await expect(update(`status = 'confirmed', price_date = current_date - 1, source_en = ' '`)).rejects.toThrow('price_date_required');
    await expect(update(`price_date = current_date + 5`)).rejects.toThrow('invalid_date');
    await update(`status = 'confirmed', price_date = current_date - 1`);
    const rows = await db.rpc<DefaultRow[]>(admin, 'estimate_defaults');
    expect(rows.find((r) => r.key === 'rateSteel')!.price_date).toBeTruthy();
    await update(`status = 'example', price_date = null`);
  });

  it('estimates saved before this update keep their values and get the new ones', async () => {
    const names = readdirSync(new URL('../supabase/migrations', import.meta.url)).sort();
    const split = names.findIndex((n) => n.includes('000700'));
    const pg = await openDatabase();
    await setUpDatabase(pg, { ...sqlFiles, migrations: sqlFiles.migrations.slice(0, split) }, false);
    await pg.exec(`insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-4000-8000-000000000001', 'old@x.local', '{}')`);
    await pg.exec(`insert into public.estimates (name, inputs, created_by)
      select 'Old estimate', jsonb_object_agg(key, coalesce(default_value, '1'::jsonb)), '00000000-0000-4000-8000-000000000001' from public.estimator_inputs`);
    await pg.exec(readFileSync(new URL(`../supabase/migrations/${names[split]}`, import.meta.url), 'utf8'));
    const { rows } = await pg.query<{ inputs: Inputs; missing: number }>(`select inputs,
      (select count(*)::int from public.estimator_inputs i where not e.inputs ? i.key) as missing from public.estimates e`);
    expect(rows[0].missing).toBe(0);
    expect(rows[0].inputs).toMatchObject({ pileDia: 0.4, pileLength: 15, brickLength: 241, openingArea: null, pileLabourIncluded: true, pileShape: 'round' });
    expect(Number.isFinite(calculateEstimate(rows[0].inputs).cost.total)).toBe(true);
    await pg.close();
  }, 30000);

  it('updating keeps every saved wall length, and replaces only unconfirmed default bricks', async () => {
    const names = readdirSync(new URL('../supabase/migrations', import.meta.url)).sort();
    const split = names.findIndex((n) => n.includes('001500'));
    const pg = await openDatabase();
    await setUpDatabase(pg, { ...sqlFiles, migrations: sqlFiles.migrations.slice(0, split) }, false);
    await pg.exec(`insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-4000-8000-000000000001', 'test01@example.com', '{}')`);
    const add = (name: string, change: object, confirmed: object) => pg.query(`insert into public.estimates (name, inputs, confirmed, created_by)
      select $1, jsonb_object_agg(i.key, coalesce(to_jsonb(r.value), case when i.crew_part is not null then '5'::jsonb end, i.default_value)) || $2::jsonb, $3::jsonb,
        '00000000-0000-4000-8000-000000000001' from public.estimator_inputs i left join public.rates r on r.key = i.rate_key`,
    [name, JSON.stringify(change), JSON.stringify(confirmed)]);
    await add('1 same rooms', { autoWall: true }, {});
    await add('2 fewer rooms', { autoWall: true, bedrooms: 2, balconies: 1 }, { bricksPerM3: 500 });
    await add('3 no adjustment', { autoWall: false, wallLength: 222, bedrooms: 1, bricksPerM3: 410 }, {});
    await add('4 never below zero', { autoWall: true, wallLength: 10, bedrooms: 0 }, {});
    await pg.exec(readFileSync(new URL(`../supabase/migrations/${names[split]}`, import.meta.url), 'utf8'));
    const { rows } = await pg.query<{ inputs: Inputs; missing: number }>(`select inputs,
      (select count(*)::int from public.estimator_inputs i where not e.inputs ? i.key) as missing from public.estimates e order by name`);
    // 150; 150 - 2 x (8 + 3); 222; and 10 - 2 x 24, which was counted as 0.
    expect(rows.map((r) => calculateEstimate(r.inputs).volumes.wallLength)).toEqual([150, 128, 222, 0]);
    expect(rows.map((r) => r.inputs.bricksPerM3)).toEqual([null, 500, 410, null]);
    expect(rows.every((r) => r.missing === 0 && r.inputs.autoWall === false)).toBe(true);
    await pg.close();
  }, 30000);
});

describe('checks on what the engineer recorded', () => {
  const report = (change: Partial<Details> = {}): Details => ({
    id: 'x', revision: 1, lab_status: {}, groundwater_m: 3.048, design_groundwater_m: null, groundwater_reason: '', fs_exception: null,
    fs_exception_reason: '', fs_exception_by: '', fs_sand: 3, fs_clay: 2.5, ...change,
  });
  const holes = [{ code: 'BH-1', groundwater_m: 1.1, drilled_on: '2025-01-01', season: 'dry' }, { code: 'BH-2', groundwater_m: 2.3, drilled_on: null, season: null }];
  const ids = (r: Details, labs: string[] = []) => detailFindings(r, holes, labs).map((f) => `${f.id}:${f.level}`);

  it('finds a test marked "not done" that has results, and dates or statuses that are missing', () => {
    const found = ids(report({ lab_status: { atterberg: 'not_done', ucs: 'done', consolidation: 'done', direct_shear: 'not_done', grain_size: 'done', specific_gravity: 'missing' } }), ['atterberg', 'ucs', 'grain_size']);
    expect(found).toEqual(['hole-dates:check', 'lab-consolidation:check', 'lab-atterberg:serious', 'lab-specific_gravity:check']);
  });

  it('shows an engineer’s exceptions with their reasons, and a design water level below the highest reading', () => {
    const f = detailFindings(report({ design_groundwater_m: 2, groundwater_reason: 'Dry season only', fs_exception: 2.5, fs_exception_reason: 'Dense sand', fs_exception_by: 'Engineer L-1' }), holes, []);
    expect(f.find((x) => x.id === 'water-override')?.text[1]).toContain('below the highest measured level (1.1 m). Reason: Dry season only');
    expect(f.find((x) => x.id === 'fs-exception')?.text[1]).toContain('2.5 is used for sand (Engineer L-1). Reason: Dense sand');
    expect(ids(report({ design_groundwater_m: 1, groundwater_reason: 'Higher than measured' }))).not.toContain('water-override:check');
  });
});

describe('the foundation chosen from the report', () => {
  const choose = async (id: string, floors: number, extra: Inputs = {}) => {
    const { doc } = await read(admin, id);
    const soil = shallowSoil(doc.boreholes);
    const sizes = JSON.stringify(PILE_CHOICES.map((x) => ({ diameter: x.pileDia, length: x.pileLength })));
    const caps = await db.rpc<Capacity[]>(admin, 'pile_capacities', { p_report: id, p_pile_type: 'bored', p_sizes: sizes });
    const i = { ...base, floors, units: 2, unitArea: 1500, plotKatha: 5, soilBearing: soil!.bearing, ...extra };
    return { soil, c: chooseFoundation(i, { plan: planFromReport(forFoundation(i), PILE_CHOICES.map((x, n) => ({ ...x, capacity: caps[n] }))), soil, report: true }) };
  };

  it('the first report: clay of N 4 at 1.5 m carries 6 × 4 = 24 kN/m²: 1 floor on a raft, 2 floors and more on piles', async () => {
    // The counts below were worked out with 5-inch walls everywhere; this checks the foundation choice, not the wall
    // default (step 5 made new outer walls 250 mm), so the outer walls are 0.127 m here.
    const five = { outerWallThickness: 0.127 };
    const one = await choose(sampleId, 1, five);
    expect(one.soil).toEqual({ bearing: 24, borehole: 'BH-2', depth: 1.524, soil: 'clay', n: 4, factor: 6, soft: null });
    // Changed 2026-12-17: it was a raft. Combined footings (one long footing under each line of columns) are now tried
    // before the raft and kept when cheaper (more concrete, much less steel than the raft's two meshes); the load no
    // longer counts the foundation's own weight twice either.
    expect(one.c).toMatchObject({ kind: 'footing', source: 'footing', warn: null, why: { en: 'Combined footings (one long footing under each line of columns): the soil carries 24 kN/m², enough for 1 floor.' } });
    // 2026-12-18 BNBC loads: 142.3 m³, not 109.7: wider combined footings for the heavier load (finishes, the roof's live load).
    expect([one.c.inputs.pileCount, one.c.inputs.capConcrete]).toEqual([0, 142.3]); // the raft had 96.2 m³
    // The whole 2-floor building over the raft presses the ground harder than 24 kN/m².
    expect((await choose(sampleId, 2, five)).c).toMatchObject({ kind: 'pile', source: 'report', inputs: { pileCount: 40, pileWithoutTest: false }, why: { en: 'Piles, because the soil (24 kN/m²) cannot carry this load, not even on a raft.' } });
    expect((await choose(sampleId, 10, five)).c).toMatchObject({ kind: 'pile', source: 'report', why: { en: 'Piles, because 10 floors are too heavy for footings.' } });
  });

  it('the second report: soft clay (N 1) at 1.5 m means piles', async () => {
    const { soil, c } = await choose(secondId, 2);
    expect(soil!.soft).toEqual({ borehole: 'BH-1', depth: 1.524, n: 1 });
    expect([c.kind, c.source]).toEqual(['pile', 'report']);
    expect(c.why.en).toBe('Piles, because the ground is soft in BH-1 at 1.5 m (N = 1).');
  });
});

describe('pile capacity from the SPT values', () => {
  it('without a capacity table, it is worked out from the SPT readings, a little below the consultant’s own value', async () => {
    const doc = copy() as any;
    for (const b of doc.boreholes) b.capacities = [];
    doc.conclusions = [];
    doc.title = 'SPT only'; doc.title_en = 'SPT only';
    const id = await saveDoc(admin, { ...doc, project_id: project });
    const c = await capacity(id, 0.508, 18.288);
    expect(c).toMatchObject({ complete: true, boreholes: 6, from_spt: true, fs_used: 3, load_tested: false });
    // The consultant's value for this size is 627.6 kN (BH-6). The app's own value stays below it, but in the same range.
    expect(c.design_kn!).toBeLessThan(627.6);
    expect(c.design_kn!).toBeGreaterThan(450);
    expect(c.strict_kn).toBe(c.design_kn); // FS 3 already, and not halved
    // Deeper than the deepest reading, nothing is worked out.
    expect((await capacity(id, 0.508, 60)).complete).toBe(false);
  });
});

describe('the assumed soil for piles without a report', () => {
  it('holds the two sample reports’ SPT readings as they are in the database, kept apart', async () => {
    // The two sample reports as seeded (the tests above add copies of them).
    const reports = [{ id: sampleId }, { id: secondId }];
    for (const [k, r] of reports.entries()) {
      const holes = await db.sql(`select id, code from public.boreholes where report_id = '${r.id}' order by code`);
      expect(SAMPLE_PROFILES[k].holes.map((h) => h.code)).toEqual(holes.map((h) => h.code));
      for (const [n, h] of holes.entries()) {
        const spt = await db.sql(`select depth_m, soil, coalesce(n_corrected, n60, n_field) as n from public.spt_readings where borehole_id = '${h.id}' order by depth_m`);
        expect(SAMPLE_PROFILES[k].holes[n].spt).toEqual(spt.map((x) => [Number(x.depth_m), x.soil, Number(x.n)]));
      }
    }
  });

  it('works out each borehole the same way as the database does for a report without a table', async () => {
    const reports = [{ id: sampleId }, { id: secondId }];
    for (const [k, r] of reports.entries()) {
      const holes = await db.sql(`select id, code from public.boreholes where report_id = '${r.id}' order by code`);
      for (const [n, h] of holes.entries()) {
        for (const [dia, length] of [[0.406, 12.2], [0.508, 18.3], [0.61, 24.4], [0.457, 30]]) {
          const [{ kn }] = await db.sql(`select app.spt_capacity_kn('${h.id}', ${dia}, ${length}) as kn`);
          const mine = sptCapacityKn(SAMPLE_PROFILES[k].holes[n].spt, dia, length);
          if (kn === null) expect(mine, `${h.code} ${dia} ${length}`).toBeNull();
          else expect(mine!, `${h.code} ${dia} ${length}`).toBeCloseTo(Number(kn), 6);
        }
      }
    }
  });

  it('uses the weakest borehole of each report and the lower report, with the friction only a floor for soft layers', () => {
    const each = SAMPLE_PROFILES.map((r) => Math.min(...r.holes.map((h) => sptCapacityKn(h.spt, 0.508, 18.3, 18)!)));
    expect(assumedCapacityKn(0.508, 18.3, 6)!.kn).toBe(Math.trunc(Math.min(...each) * 10) / 10);
    expect(each[0]).not.toBe(each[1]);
    // The floor only lifts soft layers: a 6 kPa floor changes little, a high one a lot.
    const none = assumedCapacityKn(0.508, 18.3, 0)!.kn;
    expect(assumedCapacityKn(0.508, 18.3, 6)!.kn).toBeGreaterThanOrEqual(none);
    // 2026-12-18 BNBC loads: within 6%, not 5%: the capacity is now the lower of the usual and BNBC SPT methods, and
    // with BNBC's lower friction the 6 kPa floor lifts a little more (452.6 kN against 428 kN without it).
    expect(assumedCapacityKn(0.508, 18.3, 6)!.kn).toBeLessThan(none * 1.06);
    expect(assumedCapacityKn(0.508, 18.3, 40)!.kn).toBeGreaterThan(none * 1.2);
    // Changed 2026-12-20 (the owner's order: piles longer than 27.4 m on the assumed soil): longer than a borehole's
    // readings, its last reading is taken to go on, every 1.524 m, and the same method gives the value. A real
    // report's borehole is never extended: past its readings, no value.
    const goOn = (spt: [number, string, number][], to: number) => {
      const out = [...spt]; const last = spt[spt.length - 1];
      while (out[out.length - 1][0] < to - 0.05) out.push([out[out.length - 1][0] + 1.524, last[1], last[2]]);
      return out;
    };
    const deep = SAMPLE_PROFILES.map((r) => Math.min(...r.holes.map((h) => sptCapacityKn(goOn(h.spt, 35), 0.508, 35, 18)!)));
    expect(assumedCapacityKn(0.508, 35, 6)!.kn).toBeCloseTo(Math.trunc(Math.min(...deep) * 10) / 10, 0);
    expect(assumedCapacityKn(0.508, 35, 6)!.kn).toBeGreaterThan(assumedCapacityKn(0.508, 27.4, 6)!.kn);
    expect(sptCapacityKn(SAMPLE_PROFILES[1].holes[2].spt, 0.508, 35, 18)).toBeNull();
  });
});
