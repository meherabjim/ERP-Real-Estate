import { beforeAll, describe, expect, it } from 'vitest';
import { CHECKLIST, FORM, REQUIRED_DOCS, TestDb } from './helpers';

let db: TestDb;
let admin: string;
let staff: string;
let owner: string;

beforeAll(async () => {
  db = await TestDb.create();
  await db.longReview(); // these tests use the longer review
  admin = await db.user('super_admin');
  staff = await db.staff();
  owner = await db.user('landowner');
}, 60000);

const app = async (id: string) => (await db.sql('select * from public.land_applications where id = $1', [id]))[0];

describe('reviewing documents with the landowner', () => {
  it('tells the owner about each document, lets them resend only a document with a problem, and keeps the messages', async () => {
    const id = await db.draft(owner);
    await db.act(owner, id, 'submit');
    await db.act(staff, id, 'start_review');
    const file = async (doc: string) => (await db.sql(`select id, review_status from app.latest_documents($1) where doc_type = $2`, [id, doc]))[0];
    const [deed, tax] = [await file('deed'), await file('tax_receipt')];
    await db.rpc(staff, 'review_document', { p_file: deed.id, p_status: 'accepted' });
    await db.rpc(staff, 'review_document', { p_file: tax.id, p_status: 'problem', p_note: 'This is last year’s receipt' });
    const notes = await db.as(owner, `select event, title_en from public.notifications where link like '%' || $1 and event like 'document%' order by created_at`, [id]);
    expect(notes.map((n) => n.event)).toEqual(['document_accepted', 'document_problem']);
    expect(notes[1].title_en).toContain('last year’s receipt');
    // Both also go by SMS (they wait in the outbox until an SMS company is connected).
    const [{ n }] = await db.sql(`select count(*)::int as n from app.outbox where user_id = $1 and event in ('document_accepted','document_problem')`, [owner]);
    expect(n).toBe(2);

    // During the review, only the document with a problem can get a new file.
    await expect(db.upload(owner, 'application_doc', id, 'deed')).rejects.toThrow();
    await db.upload(owner, 'application_doc', id, 'tax_receipt');
    expect((await file('tax_receipt')).review_status).toBe('pending');
    await expect(db.upload(owner, 'application_doc', id, 'tax_receipt')).rejects.toThrow(); // no problem any more
    const told = await db.as(admin, `select event from public.notifications where user_id = $1 and link like '%' || $2`, [admin, id]);
    expect(told.map((x) => x.event)).toContain('document_resent');

    // Messages both ways. A message to the owner is also an SMS.
    await db.rpc(staff, 'send_application_message', { p_app: id, p_body: 'Please also send the page with the seal.', p_doc_type: 'tax_receipt' });
    await db.rpc(owner, 'send_application_message', { p_app: id, p_body: 'Sent it now.' });
    const messages = await db.as(owner, 'select from_company, doc_type, body from public.application_messages where application_id = $1 order by created_at', [id]);
    expect(messages).toEqual([
      { from_company: true, doc_type: 'tax_receipt', body: 'Please also send the page with the seal.' },
      { from_company: false, doc_type: null, body: 'Sent it now.' },
    ]);
    const other = await db.user('landowner');
    await expect(db.rpc(other, 'send_application_message', { p_app: id, p_body: 'Hello' })).rejects.toThrow('access_denied');
    expect(await db.as(other, 'select * from public.application_messages where application_id = $1', [id])).toEqual([]);
    await expect(db.rpc(owner, 'send_application_message', { p_app: id, p_body: '   ' })).rejects.toThrow('invalid_value');

    // The whole application can still be rejected at once.
    expect(await db.act(admin, id, 'reject', 'The land is in a court case')).toBe('rejected');
    await expect(db.upload(owner, 'application_doc', id, 'tax_receipt')).rejects.toThrow();
  });
});

describe('application flow', () => {
  it('submit, return, fix, re-submit, visit, approve: the full history is kept', async () => {
    const id = await db.draft(owner);
    expect(await db.act(owner, id, 'submit')).toBe('submitted');
    await db.act(staff, id, 'start_review');

    const [bad] = await db.sql(`select id from public.files where ref_id = $1 and doc_type = 'tax_receipt'`, [id]);
    await expect(db.rpc(staff, 'review_document', { p_file: bad.id, p_status: 'problem' })).rejects.toThrow('reason_required');
    await db.rpc(staff, 'review_document', { p_file: bad.id, p_status: 'problem', p_note: 'Too old' });
    await expect(db.act(staff, id, 'papers_ok')).rejects.toThrow('documents_not_accepted');
    await expect(db.act(staff, id, 'return')).rejects.toThrow('reason_required');
    await db.act(staff, id, 'return', 'Please upload a new receipt');
    expect(await app(id)).toMatchObject({ stage: 'returned', return_count: 1, status_reason: 'Please upload a new receipt' });

    // It cannot be re-submitted until the marked document is replaced.
    await expect(db.act(owner, id, 'resubmit')).rejects.toThrow('documents_missing');
    await db.upload(owner, 'application_doc', id, 'tax_receipt');
    await db.rpc(owner, 'save_application', { p_id: id, p_owner: owner, p_form: { ...FORM, dag_no: '11' } });
    expect(await db.act(owner, id, 'resubmit')).toBe('document_review');

    await expect(db.rpc(staff, 'review_document', { p_file: bad.id, p_status: 'accepted' })).rejects.toThrow('old_version');
    await db.acceptDocuments(staff, id);
    await expect(db.act(staff, id, 'papers_ok')).rejects.toThrow('fees_unpaid');
    await db.payFee(owner, admin, id);
    await db.act(staff, id, 'papers_ok');
    await db.rpc(staff, 'schedule_visit', { p_id: id, p_at: new Date(Date.now() + 86400000).toISOString() });
    await expect(db.act(admin, id, 'approve')).rejects.toThrow('visit_not_done');
    await db.visit(staff, id, true);
    await expect(db.act(staff, id, 'approve')).rejects.toThrow('action_not_allowed');
    expect(await db.act(admin, id, 'approve')).toBe('approved');

    const events = await db.as(owner, 'select action, reason, snapshot from public.application_events where application_id = $1 order by id', [id]);
    const steps = events.filter((e) => e.action !== 'document_accepted');
    expect(steps.map((e) => e.action)).toEqual([
      'create', 'submit', 'start_review', 'document_problem', 'return', 'resubmit', 'papers_ok', 'visit_scheduled', 'visit_completed', 'approve']);
    expect(steps[3].reason).toContain('Too old');
    expect(steps[4].reason).toBe('Please upload a new receipt');
    // Each submission keeps what was sent that time.
    expect(steps[1].snapshot.form.dag_no).toBe('10');
    expect(steps[5].snapshot.form.dag_no).toBe('11');
    expect(steps[5].snapshot.documents.find((d: any) => d.type === 'tax_receipt').version).toBe(2);

    const notes = await db.as(owner, `select event from public.notifications where link like '%' || $1`, [id]);
    expect(notes.map((n) => n.event)).toEqual(expect.arrayContaining(['application_returned', 'visit_scheduled', 'application_approved']));
    // No more actions once it is final, and no one can rewrite the history.
    expect(await db.rpc(admin, 'available_actions', { p_id: id })).toEqual([]);
    await expect(db.sql('delete from public.application_events where application_id = $1', [id])).rejects.toThrow('append_only');
  });

  it('an incomplete form or missing document blocks submission', async () => {
    const id = await db.rpc<string>(owner, 'save_application', { p_id: null, p_owner: owner, p_form: { area_name: 'X' } });
    await expect(db.act(owner, id, 'submit')).rejects.toThrow('form_incomplete');
    await db.rpc(owner, 'save_application', { p_id: id, p_owner: owner, p_form: FORM });
    await expect(db.act(owner, id, 'submit')).rejects.toThrow('documents_missing');
  });

  it.each([
    ['an unknown field', { hacked: 1 }], ['a negative number', { area_katha: -1 }], ['text as a number', { area_katha: '5' }],
    ['an unknown option', { land_type: 'castle' }], ['an object as text', { area_name: { a: 1 } }],
  ])('rejects %s', async (_name, patch) => {
    await expect(db.rpc(owner, 'save_application', { p_id: null, p_owner: owner, p_form: { ...FORM, ...patch } })).rejects.toThrow('form_invalid');
  });

  it('cannot be edited, or given new files, after it is submitted', async () => {
    const id = await db.draft(owner);
    await db.act(owner, id, 'submit');
    await expect(db.rpc(owner, 'save_application', { p_id: id, p_owner: owner, p_form: FORM })).rejects.toThrow('not_editable');
    await expect(db.upload(owner, 'application_doc', id, 'deed')).rejects.toThrow('row-level security');
  });
});

describe('rejecting', () => {
  it('only an admin can hard reject, and a reason is required', async () => {
    const id = await db.draft(owner);
    await db.act(owner, id, 'submit');
    await expect(db.act(staff, id, 'reject', 'No good')).rejects.toThrow('action_not_allowed');
    await expect(db.act(owner, id, 'reject', 'No good')).rejects.toThrow('action_not_allowed');
    await expect(db.act(admin, id, 'reject', '  ')).rejects.toThrow('reason_required');
    expect(await db.act(admin, id, 'reject', 'The deed is forged')).toBe('rejected');
    expect((await app(id)).status_reason).toBe('The deed is forged');
  });

  it('staff can reject after a failed site visit, with a reason', async () => {
    const id = await db.toVisit(owner, staff, admin);
    await expect(db.act(staff, id, 'reject_unsuitable', 'Too small')).rejects.toThrow('visit_not_done');
    await db.visit(staff, id, false);
    await expect(db.act(admin, id, 'approve')).rejects.toThrow('visit_result_mismatch');
    await expect(db.act(staff, id, 'reject_unsuitable')).rejects.toThrow('reason_required');
    expect(await db.act(staff, id, 'reject_unsuitable', 'High flood risk')).toBe('rejected');
  });
});

describe('site visit', () => {
  it('needs the checklist, GPS, a score, a result and a photo', async () => {
    const id = await db.toVisit(owner, staff, admin);
    const good = { p_id: id, p_checklist: CHECKLIST, p_latitude: 23.8, p_longitude: 90.4, p_score: 70, p_suitable: true, p_notes: '' };
    const save = (patch: object) => db.rpc(staff, 'complete_visit', { ...good, ...patch });
    await expect(save({ p_checklist: { access_road: true } })).rejects.toThrow('checklist_incomplete');
    await expect(save({ p_checklist: { ...CHECKLIST, unknown: 1 } })).rejects.toThrow('checklist_invalid');
    await expect(save({ p_checklist: { ...CHECKLIST, flood_risk: 'no' } })).rejects.toThrow('checklist_invalid');
    await expect(save({ p_latitude: null })).rejects.toThrow('gps_required');
    await expect(save({ p_score: 101 })).rejects.toThrow('invalid_score');
    await expect(save({ p_suitable: null })).rejects.toThrow('result_required');
    await expect(save({})).rejects.toThrow('photo_required');
    await db.upload(staff, 'site_photo', id);
    await save({});
    // The owner cannot see the notes or photos, and a finished visit cannot be changed.
    expect(await db.as(owner, 'select * from public.site_visits where application_id = $1', [id])).toEqual([]);
    expect(await db.as(owner, `select * from public.files where kind = 'site_photo' and ref_id = $1`, [id])).toEqual([]);
    await expect(db.sql('update public.site_visits set suitable = false where application_id = $1', [id])).rejects.toThrow('append_only');
  });
});

describe('staff-assisted application', () => {
  it('links the landowner, and is blocked until consent and a phone number are given', async () => {
    const phone = db.nextPhone();
    await db.service('check_can_create_landowner', { p_staff: staff, p_phone: phone });
    const person = await db.user('landowner', {}, false);
    await db.service('register_staff_created', { p_staff: staff, p_user: person, p_full_name: 'Rahim', p_phone: phone });

    const save = () => db.rpc<string>(staff, 'save_application', { p_id: null, p_owner: person, p_form: FORM });
    await expect(save()).rejects.toThrow('consent_required');

    await db.rpc(staff, 'request_phone_code', { p_user: person });
    const code = await db.latestCode(person);
    await expect(db.rpc(staff, 'verify_phone_code', { p_user: person, p_code: code, p_consent: false })).rejects.toThrow('consent_required');
    const wrong = code === '000000' ? '111111' : '000000';
    expect(await db.rpc(staff, 'verify_phone_code', { p_user: person, p_code: wrong, p_consent: true })).toBe(false);
    expect(await db.rpc(staff, 'verify_phone_code', { p_user: person, p_code: code, p_consent: true })).toBe(true);
    expect(await db.rpc(staff, 'verify_phone_code', { p_user: person, p_code: code, p_consent: true })).toBe(false); // already used

    const id = await save();
    for (const doc of REQUIRED_DOCS) await db.upload(staff, 'application_doc', id, doc);
    // A phone number is enough to submit: nobody has to check the NID by hand first.
    await expect(db.rpc(staff, 'verify_nid', { p_user: person })).rejects.toThrow('nid_missing');
    await db.rpc(staff, 'save_personal_data', { p_user: person, p_full_name: '', p_phone: '', p_nid: '1234567890', p_bank: '' });
    await db.upload(staff, 'nid', person);
    await db.rpc(staff, 'verify_nid', { p_user: person });
    expect(await db.act(staff, id, 'submit')).toBe('submitted');

    expect(await app(id)).toMatchObject({ owner_id: person, created_by: staff });
    const [event] = await db.sql(`select * from public.application_events where application_id = $1 and action = 'submit'`, [id]);
    expect(event).toMatchObject({ actor: staff, on_behalf: true });

    // Staff cannot review an application they sent in themselves. A colleague can.
    await expect(db.act(staff, id, 'start_review')).rejects.toThrow('action_not_allowed');
    await expect(db.rpc(admin, 'assign_application', { p_id: id, p_staff: staff })).rejects.toThrow('cannot_assign');
    expect(await db.act(await db.staff(), id, 'start_review')).toBe('document_review');

    // The owner of the phone claims the account and sees the same application.
    await db.service('request_activation', { p_phone: phone });
    const activation = await db.latestCode(person);
    expect(await db.service('complete_activation', { p_phone: phone, p_code: activation })).toBe(person);
    expect(await db.as(person, 'select id from public.land_applications')).toEqual([{ id }]);
    // After that, staff can no longer change the owner's personal details.
    await expect(db.rpc(staff, 'save_personal_data', { p_user: person, p_full_name: '', p_phone: db.nextPhone(), p_nid: '', p_bank: '' }))
      .rejects.toThrow('access_denied');
  });

  it('cannot take over an existing account or reuse a phone number', async () => {
    const phone = db.nextPhone();
    const person = await db.user('landowner', {}, false);
    await expect(db.service('register_staff_created', { p_staff: staff, p_user: owner, p_full_name: 'Thief', p_phone: phone })).rejects.toThrow('not_found');
    await expect(db.service('register_staff_created', { p_staff: owner, p_user: person, p_full_name: 'Name', p_phone: phone })).rejects.toThrow('access_denied');
    await db.service('register_staff_created', { p_staff: staff, p_user: person, p_full_name: 'Name', p_phone: phone });
    await expect(db.service('check_can_create_landowner', { p_staff: staff, p_phone: `+88${phone}` })).rejects.toThrow('phone_in_use');
  });

  it('limits phone codes: 5 wrong guesses, and 3 codes in 15 minutes', async () => {
    const person = await db.user('landowner');
    await db.rpc(person, 'save_personal_data', { p_user: person, p_full_name: '', p_phone: db.nextPhone(), p_nid: '', p_bank: '' });
    const ask = () => db.rpc(person, 'request_phone_code', { p_user: person });
    const enter = (code: string) => db.rpc(person, 'verify_phone_code', { p_user: person, p_code: code, p_consent: true });
    await ask();
    const code = await db.latestCode(person);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i += 1) expect(await enter(wrong)).toBe(false);
    expect(await enter(code)).toBe(false); // the right code no longer works
    await ask();
    await ask();
    await expect(ask()).rejects.toThrow('too_many_codes');
  });

  it('activation gives the same answer for unknown numbers', async () => {
    expect(await db.service('request_activation', { p_phone: '01999999999' })).toBe(await db.service('request_activation', { p_phone: db.nextPhone() }));
    expect(await db.service('complete_activation', { p_phone: '01999999999', p_code: '123456' })).toBeNull();
  });
});

describe('projects', () => {
  it('an approved application can be linked once, and its project can be published with only a name', async () => {
    const id = await db.toVisit(owner, staff, admin);
    await expect(db.rpc(admin, 'link_application_project', { p_id: id, p_project: null, p_name: 'Early' })).rejects.toThrow('not_approved');
    await db.visit(staff, id, true);
    await db.act(admin, id, 'approve');
    await expect(db.rpc(staff, 'link_application_project', { p_id: id, p_project: null, p_name: 'X1' })).rejects.toThrow('access_denied');
    const project = await db.rpc<string>(admin, 'link_application_project', { p_id: id, p_project: null, p_name: 'Project A' });
    await expect(db.rpc(admin, 'link_application_project', { p_id: id, p_project: project })).rejects.toThrow('already_linked');

    const publish = (user = admin) => db.rpc(user, 'set_project_published', { p_id: project, p_published: true });
    await expect(publish(staff)).rejects.toThrow('access_denied');
    const investor = await db.user('investor');
    const seen = () => db.as(investor, 'select id from public.projects where id = $1', [project]);
    expect(await seen()).toEqual([]);
    // Standing on approved land is enough. The place, text, map and photo can come later.
    await publish();
    expect(await seen()).toHaveLength(1);
    await db.rpc(admin, 'save_project', { p_id: project, p_name: 'Project A', p_location: '', p_description: '', p_latitude: null, p_longitude: null });
    await db.rpc(admin, 'set_project_published', { p_id: project, p_published: false });
    expect(await seen()).toEqual([]);
  });

  it('a project without approved land cannot be published', async () => {
    const lone = await db.rpc<string>(admin, 'save_project', { p_id: null, p_name: 'No land', p_location: '', p_description: '', p_latitude: null, p_longitude: null });
    await expect(db.rpc(admin, 'set_project_published', { p_id: lone, p_published: true })).rejects.toThrow('project_needs_land');
  });
});

describe('config engine', () => {
  it('admins can add a field and a required document, and the rules follow', async () => {
    const other = await TestDb.create();
    const boss = await other.user('super_admin');
    const person = await other.user('landowner');
    const id = await other.draft(person);
    await other.as(boss, `insert into public.form_fields (key, label_bn, label_en, type, required) values ('postcode', 'পোস্টকোড', 'Postcode', 'text', true)`);
    await expect(other.act(person, id, 'submit')).rejects.toThrow('form_incomplete');
    await other.rpc(person, 'save_application', { p_id: id, p_owner: person, p_form: { ...FORM, postcode: '1230' } });
    await other.as(boss, `update public.document_types set required = true where key = 'survey_map'`);
    await expect(other.act(person, id, 'submit')).rejects.toThrow('documents_missing');
    await other.upload(person, 'application_doc', id, 'survey_map');
    expect(await other.act(person, id, 'submit')).toBe('submitted');
    await other.pg.close();
  }, 30000);

  it('a new stage works without code changes, even between the visit and the decision', async () => {
    const other = await TestDb.create();
    await other.longReview();
    const boss = await other.user('super_admin');
    const worker = await other.staff();
    const person = await other.user('landowner');
    await other.as(boss, `insert into public.workflow_stages (code, label_bn, label_en, kind, sort) values ('legal_check', 'আইনি যাচাই', 'Legal check', 'other', 55)`);
    await other.as(boss, `update public.workflow_transitions set from_stage = 'legal_check' where action = 'approve' and from_stage = 'site_visit'`);
    await other.as(boss, `insert into public.workflow_transitions (action, from_stage, to_stage, label_bn, label_en, actors, guards)
      values ('to_legal', 'site_visit', 'legal_check', 'আইনি যাচাইয়ে পাঠান', 'Send to legal', array['super_admin'], array['visit_suitable'])`);
    const id = await other.toVisit(person, worker, boss);
    await other.visit(worker, id, true);
    expect(await other.act(boss, id, 'to_legal')).toBe('legal_check');
    expect(await other.act(boss, id, 'approve')).toBe('approved');
    await other.pg.close();
  }, 30000);

  it.each([
    ['reject without a reason', `update public.workflow_transitions set requires_reason = false where action = 'reject'`, 'config_reason_needed'],
    ['let staff hard reject', `update public.workflow_transitions set actors = array['staff'] where action = 'reject'`, 'config_reject_admin_only'],
    ['let staff approve', `update public.workflow_transitions set actors = array['staff'] where action = 'approve'`, 'config_approve_admin_only'],
    ['submit without consent', `update public.workflow_transitions set guards = '{}' where action = 'submit'`, 'config_submit_guards'],
    ['reopen a final stage', `insert into public.workflow_transitions (action, from_stage, to_stage, label_bn, label_en, actors) values ('reopen','rejected','submitted','x','x',array['super_admin'])`, 'config_final_stage'],
    ['switch off a stage in use', `update public.workflow_stages set active = false where code = 'site_visit'`, 'config_stage_in_use'],
    ['change what a stage means', `update public.workflow_stages set kind = 'other' where code = 'rejected'`, 'config_key_locked'],
    ['edit a published legal text', `update public.legal_documents set body_en = 'changed'`, 'legal_published'],
  ])('not even an admin can %s', async (_name, sql, error) => {
    await expect(db.as(admin, sql)).rejects.toThrow(error);
  });

  it('other roles cannot change the config', async () => {
    for (const user of [staff, owner]) {
      expect(await db.as(user, `update public.payment_items set amount = 1 returning key`)).toEqual([]);
      await expect(db.as(user, `insert into public.form_fields (key, label_bn, label_en, type) values ('abc','x','x','text')`)).rejects.toThrow('row-level security');
    }
  });
});

describe('the land application fee switch', () => {
  it('with the fees switched off, nothing is charged and the papers can be approved without paying', async () => {
    const t = await TestDb.create();
    await t.longReview(); // these tests use the longer review
    const boss = await t.user('super_admin');
    const person = await t.user('landowner', { phone_verified_at: new Date().toISOString(), nid_verified_at: new Date().toISOString() });
    // What the switch in Configuration does: every land fee becomes inactive.
    await t.as(boss, `update public.payment_items set active = false where module = 'land'`);
    const id = await t.draft(person);
    await t.act(person, id, 'submit');
    expect((await t.sql<any>(`select count(*)::int as n from public.payment_dues where application_id = $1`, [id]))[0].n).toBe(0);
    await t.act(boss, id, 'start_review');
    await t.acceptDocuments(boss, id);
    expect(await t.act(boss, id, 'papers_ok')).toBe('site_visit');
  });
});

describe('number limits on the land form', () => {
  it('refuses an owner count that is too big or not whole, and accepts a normal one', async () => {
    const t = await TestDb.create();
    await t.longReview(); // these tests use the longer review
    const person = await t.user('landowner');
    const save = (owners: number) => t.rpc(person, 'save_application', { p_id: null, p_owner: person, p_form: { ...FORM, owners_count: owners } });
    await expect(save(1764305948)).rejects.toThrow();
    await expect(save(2.5)).rejects.toThrow();
    expect(typeof await save(3)).toBe('string');
    // The two fields that are not needed are hidden.
    expect((await t.sql<any>(`select count(*)::int as n from public.form_fields where active and key in ('sub_registry', 'mutation_case')`))[0].n).toBe(0);
  });
});

describe('one-step decision', () => {
  it('the admin looks at the papers and approves or rejects; a phone number is enough to submit', async () => {
    const t = await TestDb.create();
    const boss = await t.user('super_admin');
    const person = await t.user('landowner');
    const id = await t.rpc<string>(person, 'save_application', { p_id: null, p_owner: person, p_form: FORM });
    for (const doc of REQUIRED_DOCS) await t.upload(person, 'application_doc', id, doc);
    await expect(t.act(person, id, 'submit')).rejects.toThrow('phone_missing');
    await t.addPhone(person);
    expect(await t.act(person, id, 'submit')).toBe('submitted');
    const actions = (await t.rpc<{ action: string }[]>(boss, 'available_actions', { p_id: id })).map((a) => a.action).sort();
    expect(actions).toEqual(['approve', 'reject']);
    await expect(t.act(person, id, 'approve')).rejects.toThrow();
    expect(await t.act(boss, id, 'approve')).toBe('approved');

    const other = await t.draft(person);
    await t.act(person, other, 'submit');
    await expect(t.act(boss, other, 'reject')).rejects.toThrow('reason_required');
    expect(await t.act(boss, other, 'reject', 'The papers do not match')).toBe('rejected');
    await t.pg.close();
  }, 60000);
});
