// Names the one active admin "admin" (অ্যাডমিন in Bangla), as the owner asked on 2026-12-03. Nothing else changes, nothing is deleted.
// Skipped unless DB is the path of a database folder. Stop the server first and back the folder up. Prints counts only.
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { openDatabase } from '../../src/backend/localDb';

it.skipIf(!process.env.DB)('rename the admin', async () => {
  const db = await openDatabase(resolve(process.env.DB!));
  const count = async (sql: string) => (await db.query<{ n: number }>(sql)).rows[0].n;
  const profiles = await count('select count(*)::int as n from public.profiles');
  const audit = await count('select count(*)::int as n from public.audit_log');
  expect(await count(`select count(*)::int as n from public.profiles where role = 'super_admin' and active`)).toBe(1);
  const { affectedRows } = await db.query(`update public.profiles set full_name = 'অ্যাডমিন', full_name_en = 'admin' where role = 'super_admin' and active`);
  expect(affectedRows).toBe(1);
  expect(await count('select count(*)::int as n from public.profiles')).toBe(profiles);
  expect(await count(`select count(*)::int as n from public.profiles where role = 'super_admin' and active and full_name_en = 'admin'`)).toBe(1);
  console.log(JSON.stringify({ profiles, renamed: affectedRows, auditBefore: audit, auditAfter: await count('select count(*)::int as n from public.audit_log') }));
  await db.close();
});
