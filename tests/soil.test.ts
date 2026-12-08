import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { openDatabase, setUpDatabase } from '../src/backend/localDb';
import { calculateEstimate, type Inputs } from '../src/estimator/calc';
import { requiredInfo, type DefaultRow } from '../src/estimator/inputs';
import { FIELD_BY_KEY, FIELDS } from '../src/estimator/fields';
import { HELP, WHO } from '../src/estimator/help';
import { brickCheck, floorLoad, ownWeight, pileCheck, strictIssues, type Capacity } from '../src/estimator/strict';
import { checkReport, type SoilDoc } from '../src/soil/model';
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
    // 1 short ton = 8.896443 kN. Strict = lowest of borehole, conclusion and borehole × 2.5 / 3, then halved.
    [0.457, 534.5, 267.2, 222.7], [0.508, 627.6, 313.8, 261.5], [0.61, 841.3, 420.6, 350.5],
  ])('a %s m pile uses the lowest borehole, and half of it without a load test', async (diameter, design, allowable, strict) => {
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

  it('full capacity needs a matching passed load test at twice the design load, with no failed test', async () => {
    const id = await saveDoc(admin, copy());
    const tested = async () => (await capacity(id)).load_tested;
    await loadTest(id, 1255); // 2 × 627.64 = 1,255.29 kN
    expect(await tested()).toBe(false);
    await loadTest(id, 2000, true, { p_diameter: 0.61 });
    expect(await tested()).toBe(false);
    await loadTest(id, 1256);
    expect(await capacity(id)).toMatchObject({ load_tested: true, allowable_kn: 627.6, strict_kn: 523 });
    await loadTest(id, 900, false);
    expect(await capacity(id)).toMatchObject({ load_tested: false, allowable_kn: 313.8 });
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
    expect(await capacity(id)).toMatchObject({ fs_stated: 3, strict_kn: 261.5, fs_exception: false });
    await details(id, revision, {
      design_groundwater_m: 1.5, groundwater_reason: 'Monsoon level from the engineer', fs_exception: 2.5,
      fs_exception_reason: 'Tip in dense sand, load test planned', fs_exception_by: 'Test Engineer L-1',
    });
    // With FS 2.5 instead of 3.0, the lowest of the three values is now the report's conclusion of 70 short tons
    // (622.7 kN), not 627.6 x 2.5 / 3. Without a load test, half of it is used: 311.3 kN instead of 261.5.
    expect(await capacity(id)).toMatchObject({ fs_stated: 2.5, strict_kn: 311.3, fs_exception: true });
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
      lowest_borehole: 'BH-3', design_kn: 567.4, conclusion_kn: 578.2, conclusion_above: true, allowable_kn: 283.7, strict_kn: 236.4,
    });
    expect(await capacity(secondId, 0.61, 19.8)).toMatchObject({ lowest_borehole: 'BH-3', design_kn: 758.6, conclusion_above: false, strict_kn: 316.1 });
    expect(await capacity(secondId)).toMatchObject({ lowest_borehole: 'BH-3', design_kn: 508.2, strict_kn: 211.7 });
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

describe('strict estimate checks', () => {
  const issues = (change: Inputs, cap: Capacity | null, hasReport = true) => {
    const inputs = { ...base, ...change };
    return strictIssues({
      inputs, result: calculateEstimate(inputs), capacity: cap, hasReport, info: requiredInfo(inputs, {}, defaults), defaults, today: today(),
    });
  };
  const ids = (change: Inputs, cap: Capacity | null, hasReport = true) => issues(change, cap, hasReport).map((x) => x.id);

  it('16 piles cannot carry even the concrete and walls of 10 floors', async () => {
    const cap = await capacity(sampleId);
    const sixteen = { pileCount: 16 };
    const ten = { ...base, ...sixteen, floors: 10, openingArea: 0 }; // solid walls, as in the hand calculation
    const r = calculateEstimate(ten);
    expect(ownWeight(r)).toBeCloseTo(23586, 0); // hand calculation
    expect(pileCheck({ ...ten, liveLoad: 0, finishLoad: 0 }, r, cap)).toMatchObject({ tooFew: true, atLeast: 91 });
    // 3,000 sq ft x 10 floors is 2,787.09 m2. With 2 kN/m2 for people and 1 for finishes, that adds 8,361 kN.
    expect(floorLoad(ten, r)).toBeCloseTo(8361.27, 1);
    expect(pileCheck(ten, r, cap)).toMatchObject({ tooFew: true, atLeast: 123 }); // 31,947 / 261.5
    expect(ids({ floors: 10 }, cap)).toContain('too-few-piles'); // the starting 60 are not enough either
    expect(ids({ floors: 10 }, cap)).not.toContain('storeys');
    expect(ids(sixteen, cap)).not.toContain('too-few-piles');
    // A larger load from the engineer is used instead.
    expect(ids({ ...sixteen, buildingLoad: 4185 }, cap)).toContain('too-few-piles');
    expect(ids({ ...sixteen, buildingLoad: 4184 }, cap)).not.toContain('too-few-piles');
    expect(ids({ buildingLoad: 1e6 }, cap)).toContain('too-few-piles');
  });

  it('lists what is missing, and never treats an unchecked report as checked', async () => {
    const cap = await capacity(sampleId);
    expect(ids({}, cap)).toEqual(expect.arrayContaining(['no-load', 'unsigned', 'safety-factor', 'load-test', 'storeys', 'sand-rate', 'undated', 'info']));
    expect(ids({ rateBoredPile: null }, cap)).toContain('pile-rate');
    expect(ids({}, null)).toContain('not-checked');
    expect(ids({}, null, false)).toContain('no-report');
    expect(ids({}, { complete: false, boreholes: 6, missing: ['BH-6'] })).toContain('no-capacity');
    expect(ids({ buildingLoad: 100 }, cap)).toContain('load-too-low');
    expect(ids({ rateSteel: 90 }, cap)).toContain('own-rates');
    expect(ids({}, { ...cap, conclusion_above: true })).toContain('conclusion');
    expect(ids({ pileCount: 0 }, null, false)).not.toContain('no-report');
    expect(ids({ pileType: 'precast' }, null)).toContain('pile-shape');
    expect(ids({ pileShape: 'square' }, null)).toContain('pile-shape');
    expect(ids({ pileType: 'precast', pileShape: 'square' }, null)).not.toContain('pile-shape');
    const levels = issues({ floors: 10 }, cap).map((x) => x.level);
    expect(levels.lastIndexOf('stop')).toBeLessThan(levels.indexOf('fix'));
  });

  it('finds a brick count that cannot fit in the wall', () => {
    // 401.62 bricks x 0.00192318 m3 = 0.7724, and 0.30 m3 of dry mortar is 0.2256 m3 wet. Together: 0.998 m3.
    const good = brickCheck(base);
    expect([good.bricks, good.mortar, good.filled].map((x) => Number(x.toFixed(4)))).toEqual([0.7724, 0.2256, 0.998]);
    expect(good.possible).toBe(true);
    expect(good.filled).toBeLessThanOrEqual(1);
    // The old 500 bricks fill more than the whole wall.
    expect(brickCheck({ ...base, bricksPerM3: 500 })).toMatchObject({ possible: false });
    expect(ids({ bricksPerM3: 500 }, null)).toContain('bricks');
    expect(ids({}, null)).not.toContain('bricks');
  });

  it('asks for the sand rate to be checked, but never changes it', () => {
    expect(base.rateSand).toBe(1800);
    expect(ids({}, null)).toContain('sand-rate');
    expect(ids({ rateSand: 900 }, null)).not.toContain('sand-rate');
    // A checked Sylhet price stops the warning. A price that was not checked, or is above both ranges, does not.
    const sand = (rateSand: number, confirmed: Inputs, rows = defaults) => {
      const inputs = { ...base, rateSand };
      return strictIssues({ inputs, result: calculateEstimate(inputs), capacity: null, hasReport: false, info: [], defaults: rows, today: today(), confirmed })
        .some((x) => x.id === 'sand-rate');
    };
    expect([sand(1800, {}), sand(1800, { rateSand: 1800 }), sand(1800, { rateSand: 1500 }), sand(2500, { rateSand: 2500 })]).toEqual([true, false, true, true]);
    const row = (change: object) => ({ ...defaults, rateSand: { ...defaults.rateSand, value: 1800, ...change } });
    expect(sand(1800, {}, row({ status: 'confirmed', price_date: today() }))).toBe(false);
    expect(sand(1800, {}, row({ status: 'example', price_date: today() }))).toBe(true);
    expect(calculateEstimate(base).cost.rates.sand).toBe(1800);
  });

  it('every check has a title, who must act, what to do, and a place that exists', () => {
    const code = readFileSync(new URL('../src/estimator/strict.ts', import.meta.url), 'utf8');
    const used = [...new Set([...code.matchAll(/add\('([a-z-]+)'/g)].map((m) => m[1]))].sort();
    expect(used.length).toBeGreaterThan(15);
    expect(Object.keys(HELP).sort()).toEqual(used);
    for (const [id, help] of Object.entries(HELP)) {
      expect(WHO).toHaveProperty(help.who);
      for (const text of [help.title, help.action, WHO[help.who]]) {
        expect(text.bn.replace(/\bNID\b/g, ''), id).not.toMatch(/[A-Za-z]{2,}/);
        expect(text.en, id).not.toMatch(/[ঀ-৿]/);
      }
      if (help.field && help.field !== 'pile-rate') expect(FIELD_BY_KEY[help.field]?.hidden, id).toBeUndefined();
      if (help.field && help.field !== 'pile-rate') expect(FIELD_BY_KEY, id).toHaveProperty(help.field);
    }
  });

  it('shows old prices, and every message is in one language', async () => {
    const cap = await capacity(sampleId);
    const dated = Object.fromEntries(Object.entries(defaults).map(([k, d]) => [k, { ...d, price_date: '2020-01-01' }]));
    const old = strictIssues({ inputs: base, result: calculateEstimate(base), capacity: cap, hasReport: true, info: [], defaults: dated, today: today() });
    expect(old.map((x) => x.id)).toContain('old-prices');
    const all = [...old, ...issues({ floors: 10, buildingLoad: 100, rateSteel: 90 }, { ...cap, conclusion_above: true }),
      ...issues({}, null), ...issues({}, null, false), ...issues({}, { complete: false, boreholes: 0, missing: [] }),
      ...issues({}, { complete: false, boreholes: 6, missing: ['BH-6'] })];
    for (const { text } of all) {
      expect(text.bn.replace(/BH-\d/g, ''), text.bn).not.toMatch(/[A-Za-z]{2,}/);
      expect(text.en).not.toMatch(/[ঀ-৿]/);
    }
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

describe('what missing wall details change', () => {
  // The app's own starting values, as in a new estimate, with 10 floors.
  const ten = { ...Object.fromEntries(FIELDS.map((f) => [f.key, f.value])), floors: 10 } as Inputs;
  const run = (change: Inputs, info: any[] = []) => strictIssues({ inputs: { ...ten, ...change }, result: calculateEstimate({ ...ten, ...change }), capacity: null, hasReport: false, info, defaults, today: today() });
  const text = (change: Inputs, id: string, info: any[] = []) => run(change, info).find((x) => x.id === id)?.text.en ?? '';

  it('says what doors, windows and walls under beams would save, and goes once they are entered', () => {
    expect(text({ openingArea: null }, 'no-openings')).toContain('assumed from the rooms: 57.72 m² per floor');
    expect(text({ openingArea: 40 }, 'no-openings')).toBe('');
    expect(text({ wallUnderBeam: null }, 'beam-walls')).toContain('up to 62 m³ of wall');
    expect(text({ wallUnderBeam: 100 }, 'beam-walls')).toBe('');
  });

  it('asks for the bar schedule while the steel is still an average', () => {
    const steel = [{ field: FIELD_BY_KEY.steelPerM3, state: 'default', source: 'engineer' }];
    expect(text({}, 'steel-default', steel)).toContain('Steel is 34% of the cost, but 100 kg/m³ for beams and slabs');
    expect(text({}, 'steel-default', [])).toBe('');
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
    expect(c.strict_kn).toBe(Math.trunc(c.design_kn! * 0.5 * 10) / 10);
    // Deeper than the deepest reading, nothing is worked out.
    expect((await capacity(id, 0.508, 60)).complete).toBe(false);
  });
});
