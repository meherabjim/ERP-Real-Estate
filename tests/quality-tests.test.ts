/** Quality tests on site, and the landowner's expectations on the land form. */
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { TestDb } from './helpers';

let db: TestDb;
let admin: string;
let staff: string;
let other: string;
let project: string;

const GATES = ['papers', 'survey', 'soil_test', 'architect', 'settlement', 'structure', 'rajuk', 'site_ready', 'piling', 'ground_floor'];
const DESIGN = { pile_count: 60, pile_type: 'bored', diameter_m: 0.508, length_m: 19.812, load_test: 'required' };

beforeAll(async () => {
  db = await TestDb.create();
  admin = await db.user('super_admin');
  staff = await db.staff({ modules: ['construction'] });
  other = await db.staff({ modules: ['construction'] });
  project = await db.rpc<string>(admin, 'save_project', {
    p_id: null, p_name: 'ভবন', p_location: '', p_description: '', p_latitude: null, p_longitude: null, p_name_en: 'Building',
  });
  await db.rpc(admin, 'save_build_plan', {
    p_project: project, p_revision: null, p_starts: '2022-01-01', p_ends: '2025-12-31', p_status: 'running', p_budget: {}, p_planned: {},
  });
  await db.rpc(admin, 'set_build_team', { p_project: project, p_users: [staff] });
  for (const gate of GATES) {
    await db.rpc(admin, 'sign_build_gate', {
      p_project: project, p_gate: gate, p_day: '2022-01-01', p_signed_by: 'Engineer A', p_role: 'Structural engineer', p_license: 'L-100', p_note: '', p_design: DESIGN,
    });
  }
}, 60000);

const add = (extra: Record<string, unknown> = {}, user = staff) => db.rpc<string>(user, 'add_build_test', {
  p_project: project, p_day: '2022-03-01', p_kind: 'concrete', p_part: '3rd floor slab', p_age: 28, p_lowest: 25, p_highest: null,
  p_result: 27.5, p_lab: 'Lab A', p_note: '', p_request_key: randomUUID(), ...extra,
});
const row = async (id: string) => (await db.sql<any>('select * from public.build_tests where id = $1', [id]))[0];

describe('quality tests', () => {
  it('check each result against the limit', async () => {
    expect((await row(await add())).passed).toBe(true);
    expect((await row(await add({ p_result: 21 }))).passed).toBe(false);
    expect((await row(await add({ p_kind: 'slump', p_age: null, p_lowest: 75, p_highest: 100, p_result: 90 }))).passed).toBe(true);
    expect((await row(await add({ p_kind: 'slump', p_age: null, p_lowest: 75, p_highest: 100, p_result: 140 }))).passed).toBe(false);
    expect((await row(await add({ p_kind: 'pile_load', p_age: null, p_lowest: null, p_highest: 25, p_result: 12 }))).passed).toBe(true);
    expect((await row(await add({ p_kind: 'rebar', p_age: null, p_lowest: 500, p_result: 480 }))).passed).toBe(false);
  });

  it('refuse a result without what is needed', async () => {
    await expect(add({ p_part: ' ' })).rejects.toThrow('test_part_required');
    await expect(add({ p_lowest: null })).rejects.toThrow('test_limit_required');
    await expect(add({ p_age: null })).rejects.toThrow('test_age_required');
    await expect(add({ p_kind: 'brick', p_age: 7 })).rejects.toThrow('test_age_required');
    await expect(add({ p_kind: 'other' })).rejects.toThrow('invalid_value');
    await expect(add({ p_result: -1 })).rejects.toThrow('invalid_number');
    await expect(add({ p_lowest: 100, p_highest: 50 })).rejects.toThrow('invalid_number');
    await expect(add({ p_day: '2021-12-31' })).rejects.toThrow('invalid_date');
    await expect(add({ p_day: '2999-01-01' })).rejects.toThrow('invalid_date');
  });

  it('save once for the same form, and only for the project team', async () => {
    const key = randomUUID();
    const first = await add({ p_request_key: key });
    expect(await add({ p_request_key: key })).toBe(first);
    await expect(add({}, other)).rejects.toThrow('access_denied');
    expect(await db.as(other, 'select * from public.build_tests where project_id = $1', [project])).toEqual([]);
    expect((await db.as(staff, 'select id from public.build_tests where id = $1', [first]))).toHaveLength(1);
  });

  it('are cancelled by an admin with a reason, and never changed or deleted', async () => {
    const id = await add();
    await expect(db.rpc(staff, 'cancel_build_test', { p_id: id, p_reason: 'Wrong sample' })).rejects.toThrow('access_denied');
    await expect(db.rpc(admin, 'cancel_build_test', { p_id: id, p_reason: '' })).rejects.toThrow('reason_required');
    await db.rpc(admin, 'cancel_build_test', { p_id: id, p_reason: 'Wrong sample' });
    expect((await row(id)).cancel_note).toBe('Wrong sample');
    await expect(db.rpc(admin, 'cancel_build_test', { p_id: id, p_reason: 'Again' })).rejects.toThrow('not_found');
    await expect(db.sql('update public.build_tests set result = 99 where id = $1', [id])).rejects.toThrow('append_only');
    await expect(db.sql('delete from public.build_tests where id = $1', [id])).rejects.toThrow('append_only');
  });
});

describe('the land form', () => {
  it('asks a landowner who wants to build together for their share and signing money', async () => {
    const fields = await db.sql<any>(`select key, required, max_value::float as max from public.form_fields where key in ('owner_share_pct','signing_money') order by key`);
    expect(fields).toEqual([{ key: 'owner_share_pct', required: false, max: 100 }, { key: 'signing_money', required: false, max: 10000000000 }]);
    const items = await db.sql<any>(`select key from public.checklist_items where key in ('below_road','neighbours') order by key`);
    expect(items.map((i) => i.key)).toEqual(['below_road', 'neighbours']);
  });
});
