// Tries an update on copies that have no encryption key, and saves only counts. It deletes nothing.
// Skipped unless COPIES is the path of an update-trial-<date> folder holding real/database.
// 3100: the audit log records logins; the old audit records, personal data access records and unsent messages are cleared once,
// and nothing else changes. Since 3100 is applied on live (20 Dec 2026), no table may lose rows any more.
// 3000: a phone number and an NID photo are enough, and the admin approves or rejects an application in one step
// (only the workflow buttons change). This version also checks migrations 2700 to 2900 (2900: users can read a published project's soil report that the admin shows): a soil report without a project belongs to one estimate, a landowner can add a soil report,
// the engineer's bars in an estimate, steel by bar size in construction, and deleting users (nobody is deleted by the update). Only the estimate fields, document types, construction items
// and the audit log may change, nothing is lost, everyone keeps the same role and permissions, and estimates stay as they were.
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';
import { migrations } from '../../server/database';
import { calculateEstimate } from '../../src/estimator/calc';
import { openDatabase, updateDatabase } from '../../src/backend/localDb';
import shim from '../../supabase/demo/local_shim.sql?raw';

const base = resolve(process.env.COPIES ?? '');
if (process.env.COPIES && !/update-trial-\d+$/.test(base)) throw new Error('Only for the trial copies.');
type Shape = Record<string, { cols: string[]; n: number; hash: string }>;
async function read(db: PGlite, old?: Shape): Promise<Shape> {
  const { rows } = await db.query<{ t: string; cols: string[] }>(`select table_schema || '.' || table_name as t, array_agg(column_name::text order by ordinal_position) as cols
    from information_schema.columns join pg_tables on schemaname = table_schema and tablename = table_name
    where table_schema in ('public','app','storage','auth') and table_name <> 'local_migrations' group by 1 order by 1`);
  const out: Shape = {};
  for (const { t, cols } of rows) {
    const use = old?.[t]?.cols ?? cols;
    const { rows: [r] } = await db.query<{ n: number; hash: string }>(`select count(*)::int as n, coalesce(md5(string_agg(x, '|' order by x)), '') as hash
      from (select md5(jsonb_build_array(${use.map((c) => `"${c}"`).join(',')})::text) as x from ${t}) y`);
    out[t] = { cols: use, ...r };
  }
  return out;
}
for (const name of ['real']) {
  it.skipIf(!process.env.COPIES)(name, async () => {
    const db = await openDatabase(join(base, name, 'database'));
    const walls = async () => (await db.query<{ id: string; inputs: any }>('select id, inputs from public.estimates order by id')).rows;
    const oldWall = (i: any) => Math.max(0, i.wallLength + (i.autoWall ? i.units * ((i.bedrooms - 3) * i.wallPerBedroom + (i.washrooms - 3) * i.wallPerWashroom
      + (i.kitchens - 1) * i.wallPerKitchen + (i.balconies - 2) * i.wallPerBalcony) : 0));
    const rights = async () => JSON.stringify((await db.query<any>(`select p.id, x.can_pay_online, x.can_pay_cash, x.approval_threshold, x.can_verify_cash,
      (select array_agg(m order by m) from unnest(x.modules) m) as modules from public.profiles p cross join lateral app.permissions(p.id) x order by p.id`)).rows);
    const rightsBefore = await rights();
    // Everyone except the admins and the admin-button account. Their role and permissions must not change at all.
    const kept = (await db.query<{ id: string }>(`select p.id from public.profiles p join auth.users u on u.id = p.id
      where p.role <> 'super_admin' and u.email <> 'admin@button.invalid'`)).rows.map((r) => r.id);
    const keptRights = async () => JSON.stringify((await db.query<any>(`select p.id, p.role, x.can_pay_online, x.can_pay_cash, x.approval_threshold, x.can_verify_cash,
      (select array_agg(m order by m) from unnest(x.modules) m) as modules from public.profiles p cross join lateral app.permissions(p.id) x
      where p.id = any($1::uuid[]) order by p.id`, [kept])).rows);
    const keptBefore = await keptRights();
    const deletedBefore = (await db.query<any>('select count(*)::int as n from public.profiles where deleted_at is not null')).rows[0].n;
    const before = await read(db);
    const loginBefore = (await db.query<any>('select count(*)::int as n from public.login_log')).rows[0].n;
    const estimates = (await walls()).map((e) => oldWall(e.inputs));
    const audit = (await db.query<{ x: string }>('select md5(a::text) as x from public.audit_log a')).rows.map((r) => r.x);
    await updateDatabase(db, shim, migrations);
    const after = await read(db, before);
    const now = new Set((await db.query<{ x: string }>('select md5(a::text) as x from public.audit_log a')).rows.map((r) => r.x));
    const changed = Object.keys(before).filter((t) => before[t].hash !== after[t]?.hash).map((t) => `${t} ${before[t].n}->${after[t]?.n}`);
    const fewer = Object.keys(before).filter((t) => (after[t]?.n ?? 0) < before[t].n);
    const same = (await walls()).map((e) => calculateEstimate(e.inputs).volumes.wallLength);
    writeFileSync(join(base, `${name}-result.json`), JSON.stringify({ tables: Object.keys(before).length, changed, fewer, auditLost: audit.filter((x) => !now.has(x)).length,
      permissionsSame: rightsBefore === await rights(), oldRoles: (await db.query<any>(`select count(*)::int as n from public.profiles where role in ('investor','contractor','tenant')`)).rows[0].n, estimates: estimates.length, wallsSame: JSON.stringify(same) === JSON.stringify(estimates) }));
    // 20 Dec 2026 (owner): the "audit log and login log are empty" checks belonged to migration 3100, which cleared them once
    // and is already applied on live. Now no table may lose rows, no old audit row may disappear, and the login log may only grow.
    expect(fewer).toEqual([]);
    expect(audit.filter((x) => !now.has(x))).toEqual([]);
    expect((await db.query<any>('select count(*)::int as n from public.login_log')).rows[0].n).toBeGreaterThanOrEqual(loginBefore);
    expect(await keptRights()).toBe(keptBefore);
    expect(changed.filter((c) => !/^(public\.(estimator_inputs|document_types|build_items|audit_log|pii_access_log|workflow_transitions)|app\.outbox) /.test(c))).toEqual([]);
    const keys = async (t: string, k: string[]) => (await db.query<{ key: string }>(`select key from public.${t} where key = any($1::text[]) order by key`, [k])).rows.map((r) => r.key);
    expect(await keys('build_items', ['steel_8', 'steel_10', 'steel_12', 'steel_16', 'steel_20', 'steel_25'])).toHaveLength(6);
    expect(await keys('document_types', ['soil_test'])).toEqual(['soil_test']);
    expect(await keys('estimator_inputs', ['pileBarMm', 'columnTieAt'])).toEqual(['columnTieAt', 'pileBarMm']);
    expect((await db.query<any>('select count(*)::int as n from public.profiles where deleted_at is not null')).rows[0].n).toBe(deletedBefore);
    // 3000: one step from a submitted application, and the longer review switched off.
    const steps = (await db.query<{ action: string; active: boolean }>(`select action, active from public.workflow_transitions where from_stage = 'submitted' order by action`)).rows;
    expect(steps.filter((r) => r.active).map((r) => r.action)).toEqual(['approve', 'reject']);
    // 2900: every soil report stays private until the admin shows it.
    expect((await db.query<any>('select count(*)::int as n from public.soil_reports where shown')).rows[0].n).toBe(0);
    expect(same).toEqual(estimates);
    await db.close();
  }, 120000);
}
