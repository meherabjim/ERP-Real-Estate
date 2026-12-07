/** The admin deletes users: completely when nothing refers to them, otherwise only the person, keeping the records. */
import { beforeAll, describe, expect, it } from 'vitest';
import { TestDb } from './helpers';

let db: TestDb;
let admin: string;

beforeAll(async () => {
  db = await TestDb.create();
  admin = await db.user('super_admin');
}, 60000);

const remove = (user: string, who: string) => db.rpc<string>(user, 'admin_delete_user', { p_user: who });

describe('deleting a user', () => {
  it('deletes someone with nothing recorded completely', async () => {
    const person = await db.user('landowner', {}, false);
    await db.sql(`insert into app.personal_data (user_id, phone_hash) values ($1, 'test-hash-1')`, [person]);
    expect(await remove(admin, person)).toBe('deleted');
    expect(await db.sql('select id from public.profiles where id = $1', [person])).toEqual([]);
    expect(await db.sql('select id from auth.users where id = $1', [person])).toEqual([]);
    expect(await db.sql('select user_id from app.personal_data where user_id = $1', [person])).toEqual([]);
  });

  it('keeps the records of someone who has some, and deletes only the person', async () => {
    const person = await db.user('landowner');
    const application = await db.draft(person);
    await db.sql(`insert into app.personal_data (user_id, phone_hash, nid_hash) values ($1, 'test-hash-2', 'test-hash-3') on conflict (user_id) do update set phone_hash = excluded.phone_hash, nid_hash = excluded.nid_hash`, [person]);
    expect(await remove(admin, person)).toBe('erased');
    const [p] = await db.sql('select full_name, full_name_en, active, deleted_at is not null as deleted from public.profiles where id = $1', [person]);
    expect(p).toEqual({ full_name: '', full_name_en: '', active: false, deleted: true });
    const [u] = await db.sql('select email, encrypted_password from auth.users where id = $1', [person]);
    expect(u).toEqual({ email: `deleted-${person}@deleted.invalid`, encrypted_password: null });
    expect(await db.sql('select user_id from app.personal_data where user_id = $1', [person])).toEqual([]);
    expect(await db.sql('select id from public.land_applications where id = $1', [application])).toHaveLength(1);
    // They can do nothing any more, and the same phone and NID can open a new account.
    expect(await db.rpc(person, 'my_profile')).toBeNull();
    const fresh = await db.user('landowner');
    await db.sql(`insert into app.personal_data (user_id, phone_hash, nid_hash) values ($1, 'test-hash-2', 'test-hash-3') on conflict (user_id) do update set phone_hash = excluded.phone_hash, nid_hash = excluded.nid_hash`, [fresh]);
    await expect(remove(admin, person)).rejects.toThrow('not_found');
  });

  it('only the admin can delete, and never themselves or an admin', async () => {
    const person = await db.user('landowner');
    const other = await db.user('landowner');
    await expect(remove(other, person)).rejects.toThrow();
    await expect(remove(admin, admin)).rejects.toThrow('own_account');
    const old = await db.user('super_admin', { active: false }, false);
    await expect(remove(admin, old)).rejects.toThrow('admin_account');
    expect(await db.sql('select active from public.profiles where id = $1', [person])).toEqual([{ active: true }]);
  });
});
