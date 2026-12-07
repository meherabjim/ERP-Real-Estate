/** Users see the soil report of a published project, unless the admin keeps it private. */
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { TestDb } from './helpers';

let db: TestDb;
let admin: string;
let user: string;

beforeAll(async () => {
  db = await TestDb.create();
  admin = await db.user('super_admin');
  user = await db.user('landowner', { modules: ['land'] });
}, 60000);

async function projectWithReport(published: boolean) {
  const [{ id: project }] = await db.sql(`insert into public.projects (name, published) values ('Test project', $1) returning id`, [published]);
  const [{ id: report }] = await db.sql(`insert into public.soil_reports (title, project_id, created_by) values ('Test report', $1, $2) returning id`, [project, admin]);
  const path = `soil_report/${report}/${randomUUID()}.pdf`;
  await db.sql(`insert into public.files (kind, ref_id, path, name, mime, size, uploaded_by) values ('soil_report', $1, $2, 'report.pdf', 'application/pdf', 100, $3)`, [report, path, admin]);
  return { project, report };
}
const sees = async (who: string, report: string) => ({
  report: (await db.as(who, 'select id from public.soil_reports where id = $1', [report])).length === 1,
  pdf: (await db.as(who, `select id from public.files where kind = 'soil_report' and ref_id = $1`, [report])).length === 1,
});

describe('the soil report of a project', () => {
  it('is private until the admin shows it, and then users see it with its PDF', async () => {
    const { report } = await projectWithReport(true);
    expect(await sees(user, report)).toEqual({ report: false, pdf: false });
    await expect(db.rpc(user, 'set_soil_report_shown', { p_id: report, p_shown: true })).rejects.toThrow();
    await db.rpc(admin, 'set_soil_report_shown', { p_id: report, p_shown: true });
    expect(await sees(user, report)).toEqual({ report: true, pdf: true });
    await db.rpc(admin, 'set_soil_report_shown', { p_id: report, p_shown: false });
    expect(await sees(user, report)).toEqual({ report: false, pdf: false });
  });

  it('users do not see it when the project is not published, even if shown', async () => {
    const { report } = await projectWithReport(false);
    await db.rpc(admin, 'set_soil_report_shown', { p_id: report, p_shown: true });
    expect(await sees(user, report)).toEqual({ report: false, pdf: false });
    expect(await sees(admin, report)).toEqual({ report: true, pdf: true });
  });

  it('showing it lets users read it, not use it in their own estimate', async () => {
    const { project, report } = await projectWithReport(true);
    await db.rpc(admin, 'set_soil_report_shown', { p_id: report, p_shown: true });
    const builder = await db.user('landowner');
    const inputs = Object.fromEntries((await db.rpc<{ key: string; value: unknown }[]>(builder, 'estimate_defaults')).map((r) => [r.key, r.value]));
    await expect(db.rpc(builder, 'save_estimate', { p_id: null, p_revision: null, p_name: 'My house', p_project: project, p_inputs: inputs, p_confirmed: {}, p_soil_report: report }))
      .rejects.toThrow();
  });

  it('a report without a project stays with the person who added it', async () => {
    const other = await db.user('landowner');
    const id = await db.rpc<string>(other, 'save_soil_report_both', { p_id: null, p_revision: null, p_doc: {
      title: 'মাটির রিপোর্ট', title_en: 'Soil report', project_id: null, site_name: 'Road 5, Mirpur', boreholes: [], conclusions: [] } });
    expect((await sees(user, id)).report).toBe(false);
    await expect(db.rpc(admin, 'set_soil_report_shown', { p_id: id, p_shown: true })).rejects.toThrow('not_found');
  });
});
