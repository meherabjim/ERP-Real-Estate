/**
 * Design round, phase 4 (2026-12-20): the soil report on the building view. 4A: a report that states one safety factor
 * is added without being refused, and a missing factor is asked for instead of refusing the upload.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { completeSafety, needsSafety, safetyValue } from '../src/soil/safety';
import { TestDb } from './helpers';

let db: TestDb;
let admin: string;
beforeAll(async () => {
  db = await TestDb.create();
  admin = await db.user('super_admin');
});
const hole = { code: 'BH-1', total_depth_m: 20, groundwater_m: null, layers: [], spt: [], labs: [],
  capacities: [{ pile_type: 'bored', diameter_m: 0.508, depth_m: 18.3, skin: null, base: null, weight: null, value: 690, unit: 'kN' }] };
const doc = (fs: Record<string, number | null>) => ({
  title: 'মাটির রিপোর্ট', title_en: 'Soil report', project_id: null, site_name: 'Trial site, Kafrul', boreholes: [hole], conclusions: [],
  fs_used: null, fs_clay: null, fs_sand: null, ...fs,
});

describe('4A: the safety factors', () => {
  it('one stated factor is used for all three', () => {
    expect(completeSafety({ fs_used: 2.5, fs_clay: null, fs_sand: null })).toEqual({ report: { fs_used: 2.5, fs_clay: 2.5, fs_sand: 2.5 }, filled: ['fs_clay', 'fs_sand'], missing: [] });
    expect(completeSafety({ fs_used: null, fs_clay: 2.5, fs_sand: 2.5 }).report.fs_used).toBe(2.5);
    // The method page's own values are kept.
    expect(completeSafety({ fs_used: 2.5, fs_clay: 2.5, fs_sand: 3 })).toEqual({ report: { fs_used: 2.5, fs_clay: 2.5, fs_sand: 3 }, filled: [], missing: [] });
  });
  it('what cannot be known is asked for, never guessed', () => {
    expect(completeSafety({ fs_used: null, fs_clay: 2.5, fs_sand: 3 }).missing).toEqual(['fs_used']);
    expect(completeSafety({ fs_used: null, fs_clay: null, fs_sand: null }).missing).toEqual(['fs_used', 'fs_clay', 'fs_sand']);
    expect([safetyValue('2.5'), safetyValue('2,5'), safetyValue(''), safetyValue('0.5'), safetyValue('abc')]).toEqual([2.5, 2.5, null, null, null]);
    expect(needsSafety({ conclusions: [], boreholes: [hole] })).toBe(true);
    expect(needsSafety({ conclusions: [], boreholes: [{ ...hole, capacities: [] }] })).toBe(false);
  });
  it('a one-factor report is added once completed; the server still refuses pile values without them', async () => {
    await expect(db.rpc(admin, 'import_soil_report', { p_project: null, p_doc: doc({ fs_used: 2.5 }), p_questions: [] })).rejects.toThrow('fs_required');
    const done = completeSafety(doc({ fs_used: 2.5 })).report;
    const id = await db.rpc<string>(admin, 'import_soil_report', { p_project: null, p_doc: done, p_questions: [] });
    expect(await db.as(admin, 'select fs_used, fs_clay, fs_sand from public.soil_reports where id = $1', [id]))
      .toEqual([{ fs_used: 2.5, fs_clay: 2.5, fs_sand: 2.5 }]);
  });
});
