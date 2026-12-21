import { readFileSync, readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { callFunction, createLogin, openDatabase, runAs, setUpDatabase, type DbRole, type SqlFiles } from '../src/backend/localDb';

const read = (path: string) => readFileSync(new URL(`../supabase/${path}`, import.meta.url), 'utf8');

export const sqlFiles: SqlFiles = {
  shim: read('demo/local_shim.sql'),
  migrations: readdirSync(new URL('../supabase/migrations', import.meta.url)).sort().map((f) => read(`migrations/${f}`)),
  seed: read('demo/seed_demo.sql'),
};

/**
 * What migration 20260101006600 (combined round, 2026-12-21) writes into a saved estimate with everything ticked: a
 * missing generator or piling choice is "auto" as before, the water and septic tanks follow the water lines, paint and
 * doors are on with the finishes, and no DPC. The checks written before that round keep their scope with it; only the
 * lintels, now always counted (owner's prompt, phase 3), change their numbers.
 */
export const COMBINED_SAVED = { withGenerator: 'auto', withPiling: 'auto', withWaterTank: true, withSeptic: true, withPaint: true,
  withDoors: true, withDpc: false } as const;

/**
 * The scope every estimate had before steps 4 and 5 of the estimate plan, when a missing switch was on: the roof
 * waterproofing and sand filling in, one stair flight a floor, substation and fire system automatic from 6 floors, the
 * outer walls as thick as the others (5 inches) and tiles with the finishes. Migrations 20260101005200 and 5300 write
 * the same into saved estimates; the checks written for "everything ticked" use it too.
 */
export const OLD_SCOPE = { withRoof: true, withFilling: true, withStair: 'yes', withRoofStair: true, withSubstation: 'auto', withFire: 'auto',
  outerWallThickness: 0.127, withTiles: true, ...COMBINED_SAVED } as const;

/**
 * What migration 20260101005200 (step 4) does to a saved estimate's inputs, in the same order: the switches that were
 * on when missing written in as on, filling as the old excavation switch, and the stairs as before. Read from the
 * migration itself, so the two cannot drift apart (scope-switches.test.ts runs the migration on a database too).
 */
export function step4Saved(inputs: Record<string, unknown>): Record<string, unknown> {
  const sql = read('migrations/20260101005200_scope_switches.sql');
  const first = JSON.parse(/inputs = '(\{"withBoundary"[^']*)'::jsonb/.exec(sql)![1]);
  const stairs = JSON.parse(/inputs = '(\{"withStair"[^']*)'::jsonb/.exec(sql)![1]);
  const a = { ...first, ...inputs };
  const b = { withFilling: a.withEarthwork ?? true, ...a };
  return { ...stairs, ...b };
}

export const REQUIRED_DOCS = ['deed', 'bia_deeds', 'khatian', 'mutation', 'dcr', 'tax_receipt', 'land_photos', 'owner_nid'];
export const FORM = {
  area_name: 'Uttara', district: 'Dhaka, Uttara', address: 'Road 1', dag_no: '10', khatian_no: '20', deed_no: '1234/2010', area_katha: 5,
  owners_count: 1, how_acquired: 'bought', land_type: 'vacant', encumbrance: 'no', declaration: true,
};
export const CHECKLIST = { access_road: true, flood_risk: false, boundary_clear: true, in_possession: true, khas_land: false };
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());

/** A real Postgres database, with helpers that act as a chosen user through the normal access rules. */
export class TestDb {
  private phone = 0;

  private constructor(readonly pg: PGlite) {}

  static async create(withDemoData = false, keepFeesOff = false) {
    const pg = await openDatabase();
    await setUpDatabase(pg, sqlFiles, withDemoData);
    // Fees start switched off. The tests switch them on to check the fee rules.
    if (!keepFeesOff) await pg.query('update public.payment_items set active = true');
    return new TestDb(pg);
  }

  /** Runs SQL as the database owner. Only for setting up and checking results. */
  async sql<T = Record<string, any>>(text: string, params: unknown[] = []) {
    return (await this.pg.query<T>(text, params)).rows;
  }

  as<T = Record<string, any>>(user: string | null, text: string, params: unknown[] = [], role: DbRole = user ? 'authenticated' : 'anon') {
    return runAs(this.pg, role, user, async (tx) => (await tx.query<T>(text, params)).rows);
  }

  rpc<T = any>(user: string | null, name: string, args: Record<string, unknown> = {}, role: DbRole = user ? 'authenticated' : 'anon') {
    return runAs(this.pg, role, user, (tx) => callFunction(tx, name, args)) as Promise<T>;
  }

  service<T = any>(name: string, args: Record<string, unknown> = {}) {
    return this.rpc<T>(null, name, args, 'service_role');
  }

  nextPhone() {
    this.phone += 1;
    return `0171${String(this.phone).padStart(7, '0')}`;
  }

  async user(role: string, patch: Record<string, unknown> = {}, consent = true) {
    const id = await createLogin(this.pg, `${randomUUID()}@test.local`, 'changeme', `Test ${role}`);
    const values: Record<string, unknown> = { role, ...(role === 'super_admin' ? { can_see_personal: true } : {}), ...patch };
    const keys = Object.keys(values);
    await this.sql(`update public.profiles set ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} where id = $1`, [id, ...keys.map((k) => values[k])]);
    if (consent) await this.rpc(id, 'accept_legal');
    // A phone number and an uploaded NID are what a "verified" person has now.
    if (patch.phone_verified_at) await this.addPhone(id);
    if (patch.nid_verified_at && consent) {
      await this.upload(id, 'nid', id);
      // A new NID file clears an old check; this person is meant to start with it done.
      await this.sql('update public.profiles set nid_verified_at = $2 where id = $1', [id, patch.nid_verified_at]);
    }
    return id;
  }

  /** Stores a mobile number for someone, as they would in their profile. */
  async addPhone(user: string) {
    const { rows } = await this.pg.query<{ ok: boolean }>(`select exists (select 1 from app.personal_data where user_id = $1 and phone_hash is not null) as ok`, [user]);
    if (!rows[0].ok) await this.pg.query(`select app.store_phone($1, $2)`, [user, this.nextPhone()]);
  }

  staff(patch: Record<string, unknown> = {}) {
    return this.user('staff', { queues: ['new_applications', 'document_review', 'site_visit', 'payment_verification'], ...patch });
  }

  /** The full upload: storage first, then registering the file. Storage rules apply. */
  async upload(user: string, kind: string, ref: string, docType: string | null = null, mime = 'image/png') {
    const path = `${kind}/${ref}/${randomUUID()}.${mime === 'application/pdf' ? 'pdf' : 'png'}`;
    await this.as(user, `insert into storage.objects (bucket_id, name, owner_id, metadata) values ('documents', $1, $2, $3)`,
      [path, user, { mimetype: mime, size: 100 }]);
    const id = await this.rpc<string>(user, 'register_file', { p_path: path, p_doc_type: docType, p_name: 'file.png' });
    return { id, path };
  }

  async draft(owner: string, actor = owner, form: Record<string, unknown> = FORM) {
    await this.addPhone(owner); // a phone number is needed to submit
    const id = await this.rpc<string>(actor, 'save_application', { p_id: null, p_owner: owner, p_form: form });
    for (const doc of REQUIRED_DOCS) await this.upload(actor, 'application_doc', id, doc);
    return id;
  }

  act(user: string, id: string, action: string, reason = '') {
    return this.rpc<string>(user, 'transition_application', { p_id: id, p_action: action, p_reason: reason });
  }

  async acceptDocuments(user: string, id: string) {
    for (const f of await this.sql(`select id from app.latest_documents($1) where review_status = 'pending'`, [id])) {
      await this.rpc(user, 'review_document', { p_file: f.id, p_status: 'accepted' });
    }
  }

  pay(user: string, due: string, method: string, amount: number, extra: Record<string, unknown> = {}) {
    return this.rpc<string>(user, 'create_payment', {
      p_due: due, p_method: method, p_amount: amount, p_paid_on: today(), p_note: '', p_request_key: randomUUID(), ...extra,
    });
  }

  async payFee(owner: string, admin: string, id: string) {
    const [due] = await this.sql(`select id, amount from public.payment_dues where application_id = $1 and item_key = 'application_fee'`, [id]);
    const payment = await this.pay(owner, due.id, 'cash', Number(due.amount));
    await this.rpc(admin, 'verify_cash_payment', { p_id: payment, p_receipt_no: randomUUID() });
  }

  /**
   * Switches on the longer review the company used before (start review, papers OK, return, site visit), which an
   * admin can still turn on in the settings. Without it, the admin approves or rejects a submitted application.
   */
  async longReview() {
    await this.sql(`update public.workflow_transitions set active = true where action in ('start_review','papers_ok','return','reject_unsuitable')`);
    await this.sql(`update public.workflow_transitions set guards = array['visit_suitable'] where action = 'approve' and from_stage = 'site_visit'`);
    await this.sql(`update public.workflow_transitions set active = false where action = 'approve' and from_stage in ('submitted', 'document_review', 'returned')`);
  }

  /** Takes a new application to the site visit stage. */
  async toVisit(owner: string, staff: string, admin: string) {
    await this.longReview();
    const id = await this.draft(owner);
    await this.act(owner, id, 'submit');
    await this.act(staff, id, 'start_review');
    await this.acceptDocuments(staff, id);
    await this.payFee(owner, admin, id);
    await this.act(staff, id, 'papers_ok');
    return id;
  }

  async visit(staff: string, id: string, suitable: boolean, extra: Record<string, unknown> = {}) {
    await this.upload(staff, 'site_photo', id);
    await this.rpc(staff, 'complete_visit', {
      p_id: id, p_checklist: CHECKLIST, p_latitude: 23.8, p_longitude: 90.4, p_score: suitable ? 80 : 20,
      p_suitable: suitable, p_notes: '', ...extra,
    });
  }

  async due(user: string, amount: number, module = 'land') {
    const [row] = await this.sql<{ id: string }>(
      `insert into public.payment_dues (user_id, module, label_bn, label_en, amount, due_date)
       values ($1, $2, 'ফি', 'Fee', $3, current_date) returning id`, [user, module, amount]);
    return row.id;
  }

  async payment(id: string) {
    return (await this.sql(`select * from public.payments where id = $1`, [id]))[0];
  }

  /** Reads the newest one-time code the way the message sender would. */
  async latestCode(user: string) {
    const [row] = await this.sql<{ body: string }>(
      `select app.decrypt(body_enc) as body from app.outbox where user_id = $1 and event = 'phone_code' order by created_at desc limit 1`, [user]);
    return row.body.match(/\d{6}/)![0];
  }
}
