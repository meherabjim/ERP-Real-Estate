/** Every customer can do the same things, admins can change the website, and fees start off. */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { ICONS, LINKS } from '../src/lib/site';
import { FORM, TestDb } from './helpers';

const CUSTOMERS = ['landowner', 'investor', 'contractor', 'tenant'];
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
let db: TestDb;
let admin: string;
let staff: string;

beforeAll(async () => {
  db = await TestDb.create();
  await db.longReview(); // these tests use the longer review
  admin = await db.user('super_admin');
  staff = await db.staff();
}, 60000);

describe('customers', () => {
  it.each(CUSTOMERS)('%s can offer land, use estimates and pay', async (role) => {
    const person = await db.user(role);
    const me = await db.rpc(person, 'my_profile');
    expect(me.modules).toEqual(expect.arrayContaining(['land', 'investment', 'construction']));
    expect(me.can_pay_cash).toBe(true);
    const id = await db.draft(person);
    await db.act(person, id, 'submit');
    expect(await db.as(person, 'select id from public.land_applications')).toEqual([{ id }]);
    expect((await db.rpc<any[]>(person, 'estimate_defaults')).length).toBeGreaterThan(0);
  });

  it('a contractor’s payment still needs approval', async () => {
    const person = await db.user('contractor');
    const payment = await db.pay(person, await db.due(person, 500), 'cash', 500);
    expect((await db.payment(payment)).status).toBe('awaiting_approval');
  });

  it('they still cannot see each other’s land, or offer land for someone else', async () => {
    const one = await db.user('investor');
    const two = await db.user('tenant');
    const id = await db.draft(one);
    expect(await db.as(two, 'select id from public.land_applications where id = $1', [id])).toEqual([]);
    await expect(db.rpc(two, 'save_application', { p_id: null, p_owner: one, p_form: FORM })).rejects.toThrow('access_denied');
  });

  it('settings an admin made for one person still win', async () => {
    const person = await db.user('investor', { modules: ['investment'] });
    expect((await db.rpc(person, 'my_profile')).modules).toEqual(['investment']);
    await expect(db.rpc(person, 'save_application', { p_id: null, p_owner: person, p_form: FORM })).rejects.toThrow('access_denied');
  });

  it('staff and admins cannot offer land as themselves', async () => {
    for (const user of [staff, admin]) {
      await expect(db.rpc(user, 'save_application', { p_id: null, p_owner: user, p_form: FORM })).rejects.toThrow('access_denied');
    }
  });
});

describe('staff conflicts of interest', () => {
  it('someone who joins the staff cannot process their own application', async () => {
    const person = await db.user('landowner');
    const other = await db.staff();
    const id = await db.draft(person);
    await db.act(person, id, 'submit');
    await db.sql(`update public.profiles set role = 'staff', queues = '{new_applications,document_review}' where id = $1`, [person]);
    expect(await db.as(person, 'select id from public.land_applications where id = $1', [id])).toEqual([]);
    await expect(db.act(person, id, 'start_review')).rejects.toThrow('not_found');
    await db.act(other, id, 'start_review');
  });

  it('nor can they if a colleague wrote it for them', async () => {
    const creator = await db.staff();
    const person = await db.user('landowner', { created_by: creator });
    const id = await db.rpc<string>(creator, 'save_application', { p_id: null, p_owner: person, p_form: FORM });
    await db.sql(`update public.land_applications set stage = 'submitted' where id = $1`, [id]);
    await db.sql(`update public.profiles set role = 'staff', queues = '{new_applications}' where id = $1`, [person]);
    await expect(db.act(person, id, 'start_review')).rejects.toThrow('not_found');
    // The creator is still not independent, even after the person’s role changed.
    await expect(db.act(creator, id, 'start_review')).rejects.toThrow('not_found');
  });
});

describe('fees', () => {
  it('are off until the company sets them, so nobody is charged a made-up amount', async () => {
    const fresh = await TestDb.create(false, true);
    await fresh.longReview(); // these tests use the longer review
    expect(await fresh.sql('select key from public.payment_items where active')).toEqual([]);
    const person = await fresh.user('landowner');
    const worker = await fresh.staff();
    const id = await fresh.draft(person);
    await fresh.act(person, id, 'submit');
    expect(await fresh.sql('select id from public.payment_dues')).toEqual([]);
    // The steps must not wait for a fee that nobody can pay.
    await fresh.act(worker, id, 'start_review');
    await fresh.acceptDocuments(worker, id);
    expect(await fresh.act(worker, id, 'papers_ok')).toBeTruthy();
    await fresh.pg.close();
  }, 60000);
});

describe('the website’s words', () => {
  const row = (patch: Record<string, unknown> = {}) => ({
    key: `faq_${crypto.randomUUID().slice(0, 8)}`, section: 'faq', title_bn: 'প্রশ্ন', title_en: 'Question', body_bn: 'উত্তর', body_en: 'Answer', ...patch,
  });
  const insert = (user: string | null, values: Record<string, unknown>) => {
    const keys = Object.keys(values);
    return db.as(user, `insert into public.site_content (${keys.join(', ')}) values (${keys.map((_, n) => `$${n + 1}`).join(', ')})`, Object.values(values));
  };

  it('start complete in both languages, with known icons and pages', async () => {
    const rows = await db.sql('select * from public.site_content');
    expect(rows.length).toBeGreaterThan(25);
    for (const r of rows) {
      expect(r.title_bn, r.key).toMatch(/[ঀ-৿]/);
      if (r.icon) expect(Object.keys(ICONS), r.key).toContain(r.icon);
      if (r.link) expect(Object.keys(LINKS), r.key).toContain(r.link);
    }
    // Every heading the pages ask for exists, so no page can show an empty heading.
    const code = ['pages/CustomerHome.tsx', 'components/AuthFrame.tsx'].map((f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')).join('');
    const used = new Set([...code.matchAll(/\.text\('([a-z_]+)'\)/g)].map((m) => m[1]));
    // The land and shares offers are not on the user dashboard now (the owner's decision, 2026-12-03). Their headings stay, unused, for later.
    const notShownNow = ['no_offers', 'offers'];
    expect([...used, ...notShownNow].sort()).toEqual(rows.filter((r) => r.section === 'page_text').map((r) => r.key).sort());
  });

  it('only admins can change them, and every change is logged', async () => {
    const customer = await db.user('investor');
    for (const user of [customer, staff]) {
      await expect(insert(user, row())).rejects.toThrow('row-level security');
      expect(await db.as(user, `update public.site_content set title_en = 'x' where key = 'hero' returning key`)).toEqual([]);
    }
    await expect(insert(null, row())).rejects.toThrow('permission denied');
    await db.as(admin, `update public.site_content set title_en = 'New heading' where key = 'hero'`);
    expect((await db.as(null, `select title_en from public.site_content where key = 'hero'`))[0].title_en).toBe('New heading');
    const [log] = await db.as(admin, `select * from public.audit_log where table_name = 'site_content' order by id desc limit 1`);
    expect(log).toMatchObject({ actor: admin, row_id: 'hero', new_value: { title_en: 'New heading' } });
    await expect(db.as(admin, `delete from public.site_content where key = 'hero'`)).rejects.toThrow('permission denied');
  });

  it('hidden items are not sent to visitors or customers', async () => {
    await insert(admin, row({ key: 'faq_hidden', active: false }));
    const customer = await db.user('tenant');
    for (const user of [null, customer, staff]) expect(await db.as(user, `select key from public.site_content where key = 'faq_hidden'`)).toEqual([]);
    expect(await db.as(admin, `select key from public.site_content where key = 'faq_hidden'`)).toHaveLength(1);
  });

  it('refuses unsafe links, missing translations, mixed languages and moved headings', async () => {
    for (const link of ['javascript:alert(1)', 'https://evil.example', '//evil.example', '/\\evil.example', '/a b', '/%2f', '/a"onclick']) {
      await expect(insert(admin, row({ link })), link).rejects.toThrow('check constraint');
    }
    for (const patch of [{ title_en: 'বাংলা' }, { body_en: 'উত্তর' }, { body_en: '' }, { title_bn: ' ' }, { section: 'other' }, { icon: '<b>' }]) {
      await expect(insert(admin, row(patch)), JSON.stringify(patch)).rejects.toThrow('check constraint');
    }
    await insert(admin, row({ title_en: 'A fee of ৳500' })); // the taka sign is used in both languages
    for (const link of Object.keys(LINKS)) await insert(admin, row({ link }));
    await expect(insert(admin, row({ section: 'page_text' }))).rejects.toThrow('access_denied');
    await expect(db.as(admin, `update public.site_content set section = 'faq' where key = 'hero'`)).rejects.toThrow('access_denied');
    await expect(db.as(admin, `update public.site_content set active = false where key = 'hero'`)).rejects.toThrow('check constraint');
  });
});

describe('the website’s pictures', () => {
  const set = (user: string | null, image: string | null, key = 'logo') => db.rpc(user, 'set_site_image', { p_key: key, p_image: image });

  it('only admins can change them, and everyone can see them', async () => {
    await expect(set(await db.user('investor'), PNG)).rejects.toThrow('access_denied');
    await expect(set(staff, PNG)).rejects.toThrow('access_denied');
    await expect(set(null, PNG)).rejects.toThrow('permission denied');
    await set(admin, PNG);
    const [first] = await db.as(null, 'select * from public.site_images');
    expect((await db.as(null, 'select * from public.site_image_data'))[0]).toEqual({ key: 'logo', version: first.version, image: PNG });
    await set(admin, PNG);
    expect((await db.as(null, 'select version from public.site_images'))[0].version).not.toBe(first.version);
    await expect(db.as(admin, `update public.site_image_data set image = 'x'`)).rejects.toThrow('permission denied');
    // The picture itself would fill up the log.
    const logs = await db.sql(`select new_value::text as v from public.audit_log where table_name like 'site_image%'`);
    expect(logs.length).toBe(2);
    expect(logs.some((l) => l.v.includes('base64'))).toBe(false);
    await set(admin, null);
    expect(await db.sql('select key from public.site_image_data')).toEqual([]);
  });

  it('refuses anything that is not a real JPG, PNG or WebP, or is too large', async () => {
    for (const image of [
      'data:image/svg+xml;base64,PHN2Zz4=', 'data:text/html;base64,PHNjcmlwdD4=', 'https://evil.example/a.png', '',
      'data:image/png;base64,PHNjcmlwdD4=', `${PNG}"><script>`, 'javascript:alert(1)',
    ]) await expect(set(admin, image), image).rejects.toThrow('image_required');
    await expect(set(admin, `data:image/png;base64,iVBORw0KGgo${'A'.repeat(1400000)}`)).rejects.toThrow('picture_size');
    await expect(set(admin, PNG, 'other')).rejects.toThrow('check constraint');
  });
});

describe('wording', () => {
  it('a new website has no demo, sample, placeholder or phase wording in its saved text', async () => {
    const tables = await db.sql<{ t: string }>(`select tablename as t from pg_tables where schemaname = 'public'
      and tablename not in ('audit_log', 'profiles', 'files', 'land_applications', 'application_events')`);
    for (const { t } of tables) {
      for (const { text } of await db.sql<{ text: string }>(`select (to_jsonb(x) - 'is_placeholder' - 'status')::text as text from public.${t} x`)) {
        expect(text, t).not.toMatch(/\b(demo|sample|placeholder|dummy|phase \d|example)\b|ডেমো|নমুনা|উদাহরণ|পর্ব \d/i);
      }
    }
  });
});
