import { beforeAll, describe, expect, it } from 'vitest';
import { openDatabase, updateDatabase, type Migration } from '../src/backend/localDb';
import type { Question, SoilDoc } from '../src/soil/model';
import { readSoilFile, toSoilFile } from '../src/soil/transfer';
import { sqlFiles, TestDb } from './helpers';

let db: TestDb;
let admin: string;

beforeAll(async () => {
  db = await TestDb.create();
  admin = await db.user('super_admin');
}, 60000);

describe('company details', () => {
  const update = (user: string | null, set: string) => db.as(user, `update public.company_profile set ${set} returning name_en`);

  it('start empty, anyone can read them, and only admins can change them', async () => {
    const [row] = await db.as(null, 'select * from public.company_profile');
    expect([row.name_bn, row.name_en, row.phone, row.email, row.address_bn]).toEqual(['', '', '', '', '']); // nothing is made up
    const person = await db.user('landowner');
    expect(await update(person, `name_en = 'Hacked'`)).toEqual([]);
    expect(await update(await db.staff(), `name_en = 'Hacked'`)).toEqual([]);
    await expect(update(null, `name_en = 'Hacked'`)).rejects.toThrow('permission denied');
    expect(await update(admin, `name_en = 'My Company'`)).toEqual([{ name_en: 'My Company' }]);
    await expect(db.as(admin, `insert into public.company_profile (key) values ('main')`)).rejects.toThrow('permission denied');
    await expect(db.as(admin, 'delete from public.company_profile')).rejects.toThrow('permission denied');
  });

  it.each([
    `facebook_url = 'javascript:alert(1)'`, `facebook_url = 'http://example.com'`, `facebook_url = 'https://x.com/"><script>'`,
    `email = 'not-an-email'`, `email = 'a@b.com"><script>'`, `phone = 'call me'`,
  ])('refuses %s', async (set) => {
    await expect(update(admin, set)).rejects.toThrow('check constraint');
  });

  it('accepts a normal phone number, email and link', async () => {
    expect(await update(admin, `phone = '+880 1711-000000', email = 'info@company.com.bd', facebook_url = 'https://facebook.com/company'`)).toHaveLength(1);
  });
});

describe('names in both languages', () => {
  const save = (actor: string, user: string, bn: string, en: string) => db.rpc(actor, 'save_my_details', {
    p_user: user, p_full_name: bn, p_full_name_en: en, p_phone: '', p_nid: '', p_bank: '',
  });
  const person = async (id: string) => (await db.sql('select full_name, full_name_en, nid_verified_at from public.profiles where id = $1', [id]))[0];

  it('signing up saves both names', async () => {
    const [{ id }] = await db.sql<{ id: string }>(
      `insert into auth.users (email, raw_user_meta_data) values ('both@x.local', '{"full_name":"করিম","full_name_en":"Karim"}') returning id`);
    expect(await person(id)).toMatchObject({ full_name: 'করিম', full_name_en: 'Karim' });
  });

  it('empty boxes keep the saved names, and the English box refuses Bangla letters', async () => {
    const id = await db.user('landowner');
    await save(id, id, 'রহিম', 'Rahim');
    await save(id, id, '', '');
    expect(await person(id)).toMatchObject({ full_name: 'রহিম', full_name_en: 'Rahim' });
    await expect(save(id, id, 'নতুন নাম', 'রহিম')).rejects.toThrow('english_name');
    expect((await person(id)).full_name).toBe('রহিম'); // nothing is saved if any part is refused
    await expect(save(await db.user('landowner'), id, 'চোর', 'Thief')).rejects.toThrow('access_denied');
  });

  it.each([['Bangla', 'অন্য নাম', ''], ['English', '', 'Other name']])('changing the %s name means the NID must be checked again', async (_, bn, en) => {
    const id = await db.user('investor', { full_name: 'রহিম', full_name_en: 'Rahim', nid_verified_at: '2026-01-01' });
    await save(id, id, 'রহিম', 'Rahim');
    expect((await person(id)).nid_verified_at).not.toBeNull(); // saving the same names changes nothing
    await save(id, id, bn, en);
    expect((await person(id)).nid_verified_at).toBeNull();
    expect((await db.sql(`select 1 from public.notifications where user_id = $1 and event = 'identity_review'`, [admin])).length).toBeGreaterThan(0);
  });
});

describe('soil report files', () => {
  let report: SoilDoc;
  let project: string;
  const questions = [{ question: 'নিরাপত্তা গুণক কত?', question_en: 'Which safety factor?' }] as Question[];

  beforeAll(async () => {
    project = await db.rpc(admin, 'save_project', { p_id: null, p_name: 'Site', p_location: '', p_description: '', p_latitude: null, p_longitude: null });
    report = {
      site_name: '', project_id: project, title: 'রিপোর্ট', consultant: '', engineer_name: '', license_no: '', report_date: null, storeys: 10,
      groundwater_m: null, fs_used: 2.5, fs_clay: 2.5, fs_sand: 3, conclusions: [],
      boreholes: [{ code: 'BH-1', total_depth_m: 30, groundwater_m: null, layers: [], labs: [], capacities: [], spt: [] }],
    };
  });
  const add = (user: string, file: { report: unknown; questions: unknown }) =>
    db.rpc<string>(user, 'import_soil_report', { p_project: project, p_doc: file.report, p_questions: file.questions });

  it('a saved file can be added again, unsigned, with its questions in both languages', async () => {
    const file = readSoilFile(JSON.stringify(toSoilFile(report, 'Report', questions)));
    expect(file.report).not.toHaveProperty('project_id');
    const id = await add(admin, file);
    const [saved] = await db.sql('select * from public.soil_reports where id = $1', [id]);
    expect(saved).toMatchObject({ project_id: project, title: 'রিপোর্ট', title_en: 'Report', signature_status: 'unsigned' });
    expect(await db.sql('select question, question_en, answer from public.soil_questions where report_id = $1', [id])).toEqual([{ ...questions[0], answer: null }]);
    expect((await db.rpc(admin, 'soil_report_data', { p_report: id })).doc.boreholes).toHaveLength(1);
  });

  it('saves nothing if any part is wrong, and only allowed people can add a report', async () => {
    const count = async () => (await db.sql('select 1 from public.soil_reports')).length;
    const before = await count();
    await expect(add(admin, { report, questions: [questions[0], { question: 'x' }] })).rejects.toThrow('question_required');
    await expect(add(admin, { report, questions: { bad: true } })).rejects.toThrow('soil_file_wrong');
    await expect(add(await db.user('contractor'), { report, questions })).rejects.toThrow('access_denied');
    expect(await count()).toBe(before);
  });

  it('refuses other files', () => {
    for (const text of ['', 'not json', '[]', 'null', '{"format":"other"}', JSON.stringify({ ...toSoilFile(report, '', []), questions: null })]) {
      expect(() => readSoilFile(text), text).toThrow('soil_file_wrong');
    }
  });
});

describe('the user’s own data on this computer', () => {
  const names = sqlFiles.migrations.map((sql, n): Migration => ({ name: `${String(n).padStart(3, '0')}.sql`, sql }));

  it('starts empty, and is kept when the app is updated', async () => {
    const pg = await openDatabase();
    const count = async (table: string) => (await pg.query<{ n: number }>(`select count(*)::int as n from ${table}`)).rows[0].n;
    await updateDatabase(pg, sqlFiles.shim, names.slice(0, -1));
    expect([await count('auth.users'), await count('public.projects'), await count('public.offers')]).toEqual([0, 0, 0]); // no sample data
    await pg.exec(`insert into auth.users (email, raw_user_meta_data) values ('me@x.local', '{"full_name":"আমি"}')`);
    await pg.exec(`insert into public.projects (name) values ('আমার প্রকল্প')`);

    // A new version of the app adds one more migration. Line endings do not matter.
    const updated = names.map((m) => ({ ...m, sql: m.sql.replace(/\r?\n/g, '\r\n') }));
    await updateDatabase(pg, sqlFiles.shim, updated);
    await updateDatabase(pg, sqlFiles.shim, updated); // doing it again changes nothing
    expect((await pg.query('select name, name_en from public.projects')).rows).toEqual([{ name: 'আমার প্রকল্প', name_en: '' }]);
    expect((await pg.query('select full_name from public.profiles')).rows).toEqual([{ full_name: 'আমি' }]);
    expect(await count('storage.local_migrations')).toBe(names.length);

    // If an old migration changes or is missing, the update stops and nothing is deleted.
    const changed = names.map((m, n) => (n === 2 ? { ...m, sql: `${m.sql}\n-- changed` } : m));
    await expect(updateDatabase(pg, sqlFiles.shim, changed)).rejects.toMatchObject({ code: 'local_changed' });
    await expect(updateDatabase(pg, sqlFiles.shim, names.slice(1))).rejects.toMatchObject({ code: 'local_changed' });
    // A migration with an error is undone completely.
    await expect(updateDatabase(pg, sqlFiles.shim, [...names, { name: '999.sql', sql: 'delete from public.projects; select broken_function();' }])).rejects.toThrow();
    expect([await count('public.projects'), await count('storage.local_migrations')]).toEqual([1, names.length]);
    await pg.close();
  }, 60000);
});
