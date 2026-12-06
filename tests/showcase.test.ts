/** The made-up data used for showing the website, and the command that adds another admin. */
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addAdmin, PHONE_DOMAIN } from '../server/app';
import { openServerDatabase } from '../server/database';
import { fillShowcase } from '../server/showcase';
import { addMore, needsMore } from '../server/showcase-more';
import { createEngine, type Engine } from '../src/backend/engine';

const PHOTOS = fileURLToPath(new URL('../server/showcase-photos', import.meta.url));
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
const dir = mkdtempSync(join(tmpdir(), 'erp-showcase-'));
let db: PGlite;
let engine: Engine;
let admin: string;
let before: any[];

beforeAll(async () => {
  db = await openServerDatabase(dir, { env: {} }) // never this computer's real key;
  engine = createEngine(db, PHONE_DOMAIN);
  await fillShowcase(db, engine, PHOTOS, TODAY);
  before = await rows('select * from public.build_costs order by id');
  expect(await needsMore(db)).toBe(true);
  await addMore(db, engine, TODAY, PHOTOS);
  admin = (await db.query<{ id: string }>(`select id from public.profiles where role = 'super_admin'`)).rows[0].id;
}, 240000);
afterAll(async () => {
  await db.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});
const rows = async (sql: string) => (await db.query<any>(sql)).rows;

describe('showcase data', () => {
  it('has applications at every stage, projects, offers and fees', async () => {
    const stages = (await rows('select stage, count(*)::int as n from public.land_applications group by stage')).map((r) => r.stage).sort();
    expect(stages).toEqual(['approved', 'document_review', 'draft', 'returned', 'site_visit', 'submitted']);
    expect(await rows('select count(*)::int as n from public.projects where published')).toEqual([{ n: 3 }]);
    expect(await rows(`select distinct status from public.offers`)).toEqual([{ status: 'upcoming' }]); // nothing is on sale
    expect((await rows(`select count(*)::int as n from public.payments where status in ('verified','paid')`))[0].n).toBeGreaterThan(3);
  });

  it('has a finished four-year project whose monthly reports add up to its final report', async () => {
    const [plan] = await rows(`select project_id, starts_on::text as starts, ends_on::text as ends, closed_through::text as closed from public.build_plans where status = 'finished'`);
    expect(plan.closed).toBe(plan.ends);
    const report = (from: string, to: string) => engine.rpc<any>(admin, 'build_report', { p_project: plan.project_id, p_from: from, p_to: to });
    const final = await report('2000-01-01', TODAY);
    expect(final.totals.progress).toBe(100);
    expect(final.months).toHaveLength(48);
    expect(final.totals.paid).toBeCloseTo(final.totals.spent, 2);
    for (const s of final.suppliers) expect(s.balance, s.name_en).toBeCloseTo(0, 2);
    for (const i of final.items.filter((x: any) => x.category === 'material')) {
      expect(i.closing, i.key).toBeGreaterThanOrEqual(0);
      expect(i.bought - i.used, i.key).toBeCloseTo(i.closing, 3);
      expect(i.used, i.key).toBeGreaterThan(i.planned * 0.9); // the whole building really was built
    }
    let spent = 0;
    for (const { month } of final.months) {
      const end = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
      spent += (await report(month, end)).totals.spent;
    }
    expect(spent).toBeCloseTo(final.totals.spent, 2);
  });

  it('has a project being built, and one that cannot start because steps are missing', async () => {
    const progress = await engine.rpc<any[]>(admin, 'project_progress');
    const values = progress.map((p) => p.progress).sort((a, b) => a - b);
    expect(values[0]).toBe(0);
    expect(values[1]).toBeGreaterThan(20);
    expect(values[1]).toBeLessThan(80);
    expect(values[2]).toBe(100);
    expect(await rows('select count(*)::int as n from public.build_costs where reverses is not null')).toEqual([{ n: 2 }]);
  });

  it('gets newer examples once, and keeps everything that was already there', async () => {
    expect(await needsMore(db)).toBe(false);
    const counts = async () => rows(`select (select count(*)::int from public.profiles) as people, (select count(*)::int from public.build_costs) as costs,
      (select count(*)::int from public.payment_dues) as dues`);
    const first = await counts();
    await addMore(db, engine, TODAY, PHOTOS);
    expect(await counts()).toEqual(first);
    const now = new Map((await rows('select * from public.build_costs')).map((c) => [c.id, c]));
    expect(before.length).toBeGreaterThan(500);
    for (const c of before) expect(now.get(c.id)).toEqual(c);

    expect((await rows(`select status from public.build_requests`)).map((r) => r.status).sort()).toEqual(['approved', 'rejected', 'requested']);
    expect((await rows(`select status from public.build_bills`)).map((r) => r.status).sort()).toEqual(['approved', 'certified']);
    // One admin does all the work: there are no staff and no project teams.
    expect(await rows(`select distinct duty from public.build_team`)).toEqual([]);
    expect(await rows(`select count(*)::int as n from public.profiles where role = 'staff' or (role = 'super_admin' and active)`)).toEqual([{ n: 1 }]);
    expect(await rows(`select kind, status from public.property_agreements order by kind`)).toEqual([{ kind: 'rent', status: 'active' }, { kind: 'sale', status: 'draft' }]);
    expect(await rows(`select status, project_id is not null as has_project from public.offers where kind = 'invest'`)).toEqual([{ status: 'upcoming', has_project: true }]);
    expect(await rows(`select kind, status from public.flat_requests`)).toEqual([{ kind: 'rent', status: 'requested' }]);
    expect(await rows(`select count(*)::int as n from public.property_units where published`)).toEqual([{ n: 2 }]);
    expect(await rows(`select distinct role from public.profiles where role not in ('super_admin','staff')`)).toEqual([{ role: 'landowner' }]);
    expect(await rows(`select count(*)::int as n from public.profiles where can_see_personal`)).toEqual([{ n: 0 }]);
    expect(await rows(`select sum((x ->> 'amount')::numeric)::float8 as total from public.property_agreements, jsonb_array_elements(installments) x`)).toEqual([{ total: 9500000 }]);
  });

  it('says that people and companies are made up, and uses no real contact details', async () => {
    for (const p of await rows(`select full_name, full_name_en from public.profiles where role <> 'super_admin'`)) {
      expect(p.full_name).toContain('কাল্পনিক');
      expect(p.full_name_en).toContain('made');
    }
    for (const { name } of await rows('select name from public.suppliers union all select name from public.projects union all select name_bn from public.property_units union all select title_bn from public.build_contracts')) expect(name).toContain('কাল্পনিক');
    for (const { email } of await rows('select email from auth.users')) expect(email).toMatch(/\.invalid$/);
    for (const { phone } of await rows('select app.decrypt(phone_enc) as phone from app.personal_data')) expect(phone).toMatch(/^88010000000\d\d$/);
    expect(await rows('select count(*)::int as n from public.soil_reports')).toEqual([{ n: 0 }]); // these would be real test results
    for (const g of await rows('select license_no, note from public.build_gate_signs')) expect(`${g.license_no} ${g.note}`).toMatch(/SHOWCASE.*আসল সই নয়/);
    const code = ['showcase', 'showcase-more'].map((f) => readFileSync(new URL(`../server/${f}.ts`, import.meta.url), 'utf8')).join('');
    expect(code).not.toMatch(/01[3-9]\d{8}|@gmail|\b\d{13}\b|\b\d{17}\b/); // phone numbers, emails and NIDs of real people
  });

  it('uses only photos whose source, author and CC0 licence are listed', () => {
    const credits = JSON.parse(readFileSync(join(PHOTOS, 'credits.json'), 'utf8')) as { file: string; source: string; author: string; licence: string }[];
    expect(credits.map((c) => c.file).sort()).toEqual(readdirSync(PHOTOS).filter((f) => f.endsWith('.jpg')).sort());
    for (const c of credits) {
      expect(c.licence).toBe('CC0');
      expect(c.source).toMatch(/^https:\/\/wordpress\.org\/photos\/photo\//);
      expect(c.author.length).toBeGreaterThan(2);
    }
  });

  it('can only be added to an empty database', async () => {
    await expect(fillShowcase(db, engine, PHOTOS, TODAY)).rejects.toThrow('empty database');
  });
});

describe('adding another admin', () => {
  it('creates an admin nobody can log in as until they choose a password, and logs it', async () => {
    const id = await addAdmin(db, ' New.Admin@Example.com ', 'নতুন অ্যাডমিন', 'New Admin');
    expect(await rows(`select u.email, p.role, p.active, p.full_name_en from auth.users u join public.profiles p on p.id = u.id where u.id = '${id}'`))
      .toEqual([{ email: 'new.admin@example.com', role: 'super_admin', active: true, full_name_en: 'New Admin' }]);
    expect((await engine.rpc<any>(id, 'my_profile')).has_consent).toBe(false); // they must agree to the terms themselves
    for (const guess of ['', 'changeme', 'password', 'New Admin']) await expect(engine.checkLogin('new.admin@example.com', guess)).rejects.toThrow('wrong_login');
    expect(await rows(`select 1 from public.audit_log where table_name = 'profiles' and row_id = '${id}' and new_value ->> 'role' = 'super_admin'`)).toHaveLength(1);
    await expect(addAdmin(db, 'new.admin@example.com', 'নতুন', 'New')).rejects.toThrow();
    await expect(addAdmin(db, 'bad', 'নতুন', 'New')).rejects.toThrow('invalid_email');
    await expect(addAdmin(db, 'a@phone.invalid', 'নতুন', 'New')).rejects.toThrow('invalid_email');
    await expect(addAdmin(db, 'a@example.com', 'নতুন', 'নতুন')).rejects.toThrow('english_name');
  });
});
