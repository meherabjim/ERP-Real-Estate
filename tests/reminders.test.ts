import { beforeAll, describe, expect, it } from 'vitest';
import { TestDb } from './helpers';

let db: TestDb;
let admin: string;

beforeAll(async () => {
  db = await TestDb.create();
  admin = await db.user('super_admin');
}, 60000);

describe('daily jobs', () => {
  it('remind each person once about a late payment, and only the service can run them', async () => {
    const person = await db.user('landowner');
    await db.sql(`insert into public.payment_dues (user_id, module, label_bn, label_en, amount, due_date)
      values ($1, 'property', 'কিস্তি', 'Instalment', 1000, current_date - 2)`, [person]);
    expect(await db.service('run_daily_jobs')).toEqual({ reminders: 1 });
    expect(await db.service('run_daily_jobs')).toEqual({ reminders: 0 });
    const events = (await db.as(person, 'select event from public.notifications')).map((n) => n.event);
    expect(events.filter((e) => e === 'payment_overdue')).toHaveLength(1);
    await expect(db.rpc(admin, 'run_daily_jobs')).rejects.toThrow('permission denied');
  });
});

it('land and shares are gone: no offers, bookings or their files', async () => {
  for (const table of ['offers', 'offer_bookings', 'ownership_ledger']) {
    expect((await db.sql(`select to_regclass('public.${table}') as t`))[0].t).toBeNull();
  }
  await expect(db.upload(admin, 'offer_photo', admin)).rejects.toThrow();
  expect((await db.sql(`select count(*)::int as n from public.site_content where link like '/market%' or link = '/portfolio'`))[0].n).toBe(0);
});

it('admins are not asked to check an uploaded NID: nobody checks it by hand now', async () => {
  const person = await db.user('investor');
  const count = async () => (await db.sql(`select 1 from public.notifications where user_id = $1 and event = 'identity_review'`, [admin])).length;
  const before = await count();
  await db.upload(person, 'nid', person);
  expect(await count()).toBe(before);
});
