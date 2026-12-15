/** Soil reports that people upload for their own site, without a project. */
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { TestDb } from './helpers';

const MB = 1024 * 1024;
let db: TestDb;
let admin: string;
let staff: string;
let owner: string;
let other: string;

beforeAll(async () => {
  db = await TestDb.create();
  admin = await db.user('super_admin');
  staff = await db.staff({ modules: ['land', 'construction'] });
  owner = await db.user('landowner');
  other = await db.user('contractor');
}, 60000);

const doc = (patch: Record<string, unknown> = {}) => ({
  title: 'মাটির রিপোর্ট', title_en: 'Soil report', project_id: null, site_name: 'Road 5, Mirpur', boreholes: [], conclusions: [], ...patch,
});
const add = (user: string, patch = {}) => db.rpc<string>(user, 'save_soil_report_both', { p_id: null, p_revision: null, p_doc: doc(patch) });
const hole = { code: 'BH-1', total_depth_m: 20, groundwater_m: null, layers: [], spt: [], labs: [],
  capacities: [{ pile_type: 'bored', diameter_m: 0.508, depth_m: 18.3, skin: null, base: null, weight: null, value: 600, unit: 'kN' }] };

async function upload(user: string, report: string, size: number, kind = 'soil_report') {
  const path = `${kind}/${report}/${randomUUID()}.pdf`;
  await db.as(user, `insert into storage.objects (bucket_id, name, owner_id, metadata) values ('documents', $1, $2, $3)`,
    [path, user, { mimetype: 'application/pdf', size }]);
  return db.rpc<string>(user, 'register_file', { p_path: path, p_doc_type: null, p_name: 'report.pdf' });
}

async function estimateInputs(user: string) {
  const rows = await db.rpc<{ key: string; value: unknown }[]>(user, 'estimate_defaults');
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}
const saveEstimate = async (user: string, report: string | null, patch: Record<string, unknown> = {}) => db.rpc<string>(user, 'save_estimate', {
  p_id: null, p_revision: null, p_name: 'My house', p_project: null, p_inputs: await estimateInputs(user), p_confirmed: {}, p_soil_report: report, ...patch,
});

describe('adding your own soil report', () => {
  it.each(['landowner', 'investor', 'contractor', 'tenant', 'staff', 'super_admin'])('%s can add one without a project', async (role) => {
    const user = await db.user(role);
    const id = await add(user);
    expect(await db.as(user, 'select id, site_name, project_id, fs_used, signature_status from public.soil_reports where id = $1', [id]))
      .toEqual([{ id, site_name: 'Road 5, Mirpur', project_id: null, fs_used: null, signature_status: 'unsigned' }]);
    await upload(user, id, 11 * MB);
  });

  it('needs the estimates part of the app and a site address', async () => {
    await expect(add(await db.user('investor', { modules: ['investment'] }))).rejects.toThrow('access_denied');
    for (const site of [undefined, '', '  ', 'ab']) await expect(add(owner, { site_name: site })).rejects.toThrow('site_required');
    await expect(db.sql(`insert into public.soil_reports (title, created_by) values ('x1', $1)`, [owner])).rejects.toThrow('check constraint');
  });

  it('limits how many one customer can add', async () => {
    const person = await db.user('tenant');
    for (let n = 0; n < 20; n += 1) await add(person);
    await expect(add(person)).rejects.toThrow('too_many_reports');
    const [{ id }] = await db.as<{ id: string }>(person, 'select id from public.soil_reports limit 1');
    await db.rpc(person, 'archive_soil_report', { p_id: id });
    await add(person);
  });

  it('never allows pile values without the report’s safety factors', async () => {
    await expect(add(owner, { boreholes: [hole] })).rejects.toThrow('fs_required');
    await expect(add(owner, { boreholes: [hole], fs_used: 2.5, fs_clay: 2.5 })).rejects.toThrow('fs_required');
    await expect(add(owner, { conclusions: [{ pile_type: 'bored', diameter_m: 0.5, depth_m: 18, value: 600, unit: 'kN' }] })).rejects.toThrow('fs_required');
    const id = await add(owner, { boreholes: [hole], fs_used: 2.5, fs_clay: 2.5, fs_sand: 3 });
    const capacity = await db.rpc(owner, 'pile_capacity', { p_report: id, p_pile_type: 'bored', p_diameter: 0.508, p_length: 18.3 });
    expect(capacity).toMatchObject({ complete: true, design_kn: 600, allowable_kn: 600, strict_kn: 500, signed: false }); // 600 × 2.5 / 3, not halved
    const empty = await add(owner);
    expect(await db.rpc(owner, 'pile_capacity', { p_report: empty, p_pile_type: 'bored', p_diameter: 0.508, p_length: 18.3 }))
      .toMatchObject({ complete: false, boreholes: 0 });
  });
});

describe('who can see and change it', () => {
  it('only its owner and admins, including its data and file', async () => {
    const id = await add(owner, { boreholes: [hole], fs_used: 2.5, fs_clay: 2.5, fs_sand: 3 });
    const file = await upload(owner, id, MB);
    for (const user of [other, staff]) {
      for (const [table, column] of [['soil_reports', 'id'], ['boreholes', 'report_id'], ['files', 'ref_id']]) {
        expect(await db.as(user, `select * from public.${table} where ${column} = $1`, [id]), table).toEqual([]);
      }
      expect(await db.as(user, 'select * from public.pile_capacities')).toEqual([]);
      await expect(db.rpc(user, 'open_file', { p_file: file })).rejects.toThrow('not_found');
      await expect(db.rpc(user, 'soil_report_data', { p_report: id })).rejects.toThrow('not_found');
      await expect(db.rpc(user, 'save_soil_report_both', { p_id: id, p_revision: 1, p_doc: doc() })).rejects.toThrow('not_found');
      await expect(db.rpc(user, 'archive_soil_report', { p_id: id })).rejects.toThrow('access_denied');
      await expect(upload(user, id, 10)).rejects.toThrow('row-level security');
      await expect(saveEstimate(user, id)).rejects.toThrow('soil_wrong_project');
    }
    for (const user of [owner, admin]) {
      expect((await db.rpc(user, 'soil_report_data', { p_report: id })).doc).toMatchObject({ project_id: null, site_name: 'Road 5, Mirpur' });
      expect(await db.rpc(user, 'open_file', { p_file: file })).toContain(id);
    }
  });

  it('only an admin can accept it or record a load test, and then it is locked', async () => {
    const id = await add(owner, { boreholes: [hole], fs_used: 2.5, fs_clay: 2.5, fs_sand: 3, engineer_name: 'Engineer', license_no: 'L-1', report_date: '2026-01-01' });
    await upload(owner, id, MB);
    await expect(db.rpc(owner, 'accept_soil_report', { p_id: id, p_revision: 1, p_note: 'mine' })).rejects.toThrow('access_denied');
    await expect(db.rpc(owner, 'add_load_test', {
      p_report: id, p_pile_type: 'bored', p_diameter: 0.5, p_length: 18, p_load_kn: 1200, p_passed: true, p_date: '2026-01-01', p_engineer: 'Me', p_license: 'L1',
    })).rejects.toThrow('access_denied');
    await db.rpc(admin, 'accept_soil_report', { p_id: id, p_revision: 1, p_note: 'Checked the signature' });
    await expect(db.rpc(owner, 'save_soil_report_both', { p_id: id, p_revision: 2, p_doc: doc() })).rejects.toThrow('soil_locked');
    await expect(db.rpc(owner, 'archive_soil_report', { p_id: id })).rejects.toThrow('access_denied');
    await expect(upload(owner, id, 10)).rejects.toThrow('row-level security');
  });

  it('tells admins when a customer uploads a file, but not when staff do', async () => {
    const id = await add(owner);
    const told = () => db.as(admin, `select link from public.notifications where event = 'soil_uploaded' and link = $1`, [`/soil/${id}`]);
    await upload(owner, id, MB);
    expect(await told()).toHaveLength(1);
    const theirs = await add(staff);
    await upload(staff, theirs, MB);
    expect(await db.as(admin, `select link from public.notifications where link = $1`, [`/soil/${theirs}`])).toEqual([]);
  });

  it('a deactivated person loses access', async () => {
    const person = await db.user('investor');
    const id = await add(person);
    await db.sql('update public.profiles set active = false where id = $1', [person]);
    expect(await db.as(person, 'select id from public.soil_reports where id = $1', [id])).toEqual([]);
  });
});

describe('projects and estimates', () => {
  const newProject = async () => {
    const [row] = await db.sql<{ id: string }>(`insert into public.projects (name) values ('Project') returning id`);
    return row.id;
  };

  it('customers cannot put a report in a project, and project reports keep their rules', async () => {
    const project = await newProject();
    await expect(add(owner, { project_id: project })).rejects.toThrow('access_denied');
    const mine = await add(owner);
    await expect(db.rpc(owner, 'save_soil_report_both', { p_id: mine, p_revision: 1, p_doc: doc({ project_id: project }) })).rejects.toThrow('access_denied');
    const id = await add(admin, { project_id: project, site_name: '' });
    expect(await db.as(owner, 'select id from public.soil_reports where id = $1', [id])).toEqual([]);
    await expect(db.rpc(admin, 'save_soil_report_both', { p_id: id, p_revision: 1, p_doc: doc() })).rejects.toThrow('project_required');
  });

  it('can be used only in its owner’s estimates without a project', async () => {
    const project = await newProject();
    const mine = await add(owner);
    const estimate = await saveEstimate(owner, mine);
    await expect(saveEstimate(admin, mine)).rejects.toThrow('soil_wrong_project');
    await expect(saveEstimate(admin, mine, { p_project: project })).rejects.toThrow('soil_wrong_project');
    const inProject = await add(admin, { project_id: project });
    await expect(saveEstimate(admin, inProject)).rejects.toThrow('soil_wrong_project');
    await saveEstimate(admin, inProject, { p_project: project });

    // An admin can edit the owner's estimate, and it keeps the owner's report.
    const inputs = { ...(await estimateInputs(admin)), unitArea: 1400 };
    await db.rpc(admin, 'save_estimate', { p_id: estimate, p_revision: 1, p_name: 'My house', p_project: null, p_inputs: inputs, p_confirmed: {}, p_soil_report: mine });
    // A report in use cannot be removed or moved to another site.
    await expect(db.rpc(owner, 'archive_soil_report', { p_id: mine })).rejects.toThrow('soil_in_use');
    await expect(db.rpc(admin, 'save_soil_report_both', { p_id: mine, p_revision: 1, p_doc: doc({ project_id: project }) })).rejects.toThrow('soil_in_use');
  });

  it('an imported file is added to the chosen site with its questions', async () => {
    const id = await db.rpc<string>(owner, 'import_soil_report', {
      p_project: null, p_doc: doc({ boreholes: [hole], fs_used: 2.5, fs_clay: 2.5, fs_sand: 3 }),
      p_questions: [{ question: 'প্রশ্নটি কী?', question_en: 'What is the question?' }],
    });
    expect(await db.as(owner, 'select question_en from public.soil_questions where report_id = $1', [id])).toEqual([{ question_en: 'What is the question?' }]);
    await expect(db.rpc(owner, 'import_soil_report', { p_project: null, p_doc: doc({ site_name: '' }), p_questions: [] })).rejects.toThrow('site_required');
  });
});

describe('file sizes', () => {
  it('soil reports can be up to 25 MB, and other files still up to 5 MB', async () => {
    const id = await add(owner);
    await upload(owner, id, 25 * MB);
    await expect(upload(owner, id, 25 * MB + 1)).rejects.toThrow('file_size');
    await upload(owner, owner, 5 * MB, 'nid');
    await expect(upload(owner, owner, 5 * MB + 1, 'nid')).rejects.toThrow('file_size');
    expect(await db.sql('select file_size_limit::int as n from storage.buckets')).toEqual([{ n: 25 * MB }]);
  });

  it('one report can have at most 10 files', async () => {
    const id = await add(other);
    for (let n = 0; n < 10; n += 1) await upload(other, id, 10);
    await expect(upload(other, id, 10)).rejects.toThrow('row-level security');
  });
});

describe('one report for one estimate', () => {
  it('a report without a project belongs to the estimate it was saved with, and no other', async () => {
    const person = await db.user('landowner');
    const report = await add(person);
    const first = await saveEstimate(person, report);
    await expect(saveEstimate(person, report, { p_name: 'Another house' })).rejects.toThrow('soil_other_estimate');
    // The same estimate can be saved again with its report.
    const [{ revision }] = await db.sql<{ revision: number }>('select revision from public.estimates where id = $1', [first]);
    await saveEstimate(person, report, { p_id: first, p_revision: revision, p_name: 'My house, again' });
    // Once that estimate is removed from the list, the report is free again.
    await db.rpc(person, 'archive_estimate', { p_id: first });
    await saveEstimate(person, report, { p_name: 'Another house' });
  });

  it('a report uploaded for an estimate that was never saved is taken off the list, and only that one', async () => {
    const person = await db.user('landowner');
    const someone = await db.user('landowner');
    const unsaved = await add(person);
    const used = await add(person);
    await saveEstimate(person, used);
    const theirs = await add(someone);
    expect(await db.rpc(person, 'forget_unsaved_soil_reports', {})).toBe(1);
    const archived = async (id: string) => (await db.sql<{ archived: boolean }>('select archived from public.soil_reports where id = $1', [id]))[0].archived;
    expect([await archived(unsaved), await archived(used), await archived(theirs)]).toEqual([true, false, false]);
  });
});

describe('the engineer’s bars', () => {
  it('replace the usual rules in the bar list', async () => {
    const { pileDetail, columnDetail } = await import('../src/estimator/piling');
    const base = { ...await estimateInputs(owner), pileCount: 10, pileDia: 0.508, pileLength: 18.3, pileType: 'bored', pileShape: 'round' };
    const usual = pileDetail(base)!;
    expect(usual.bars[0]).toMatchObject({ role: 'main', mm: 16 });
    expect(usual.ties).toMatchObject({ mm: 10, closeAt: 0.075, at: 0.15 });
    const own = pileDetail({ ...base, pileBarMm: 20, pileBars: 8, pileTieMm: 12, pileTieCloseAt: 100, pileTieAt: 200, pileCover: 50 })!;
    expect(own.bars[0]).toMatchObject({ role: 'main', mm: 20, count: 8 });
    expect(own).toMatchObject({ cover: 0.05, ties: { mm: 12, closeAt: 0.1, at: 0.2 } });
    const column = columnDetail({ ...base, columnBarMm: 25, columnBars: 12, columnTieAt: 150 }, null)!;
    expect(column.bars[0]).toMatchObject({ role: 'main', mm: 25, count: 12 });
    expect(column.ties.at).toBe(0.15);
  });
});
