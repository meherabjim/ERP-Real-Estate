/**
 * Every foundation case saves through the real server (over HTTP, the server's own database code) and opens again with
 * the same total (owner, 20 Dec 2026, after a 6-floor estimate on assumed piles could not be saved: the estimator's
 * working value pileRaft was sent with the fields, and save_estimate refuses any value that is not a field).
 * The values are worked out the way the estimate page does it (workOut.ts), sent the way it sends them (valuesToSave)
 * and read back the way it opens a saved estimate: the defaults, then the saved values on top. Also run on its own by
 * npm run verify.
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer, request as httpRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join, resolve } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import { openServerDatabase } from '../server/database';
import { calculateEstimate, type Inputs } from '../src/estimator/calc';
import { PILE_CHOICES } from '../src/estimator/design';
import { FIELD_BY_KEY } from '../src/estimator/fields';
import { checkInputs, parseInputs, type DefaultRow } from '../src/estimator/inputs';
import { footingDetail } from '../src/estimator/piling';
import type { Capacity } from '../src/estimator/strict';
import { reopen, savedInputs, startValues, totalChange, totalsSnapshot, valuesToSave, workOut, type WorkContext } from '../src/estimator/workOut';
import type { EstimateTotals } from '../src/lib/models';
import { hole, report } from './soil-example';

const temp = resolve(process.env.ERP_TEST_TEMP ?? join(__dirname, '..', '..', '..', 'erp-test-temp'));
mkdirSync(temp, { recursive: true });
const folder = mkdtempSync(join(temp, 'erp-save-'));

/** The working values the estimator adds to the inputs, which are never saved (found 20 Dec 2026, every case below). */
const WORKING = ['pileClayShare', 'pileRaft', 'quakePiles'];

const cap = (strict: number): Capacity => ({ complete: true, boreholes: 2, missing: [], strict_kn: strict, design_kn: strict, fs_used: 3, fs_stated: 3, load_tested: false });
// Soft clay and silt to 3 m, then firm silt at 4.6 m (soil-design.test.ts): footings go down to 4.6 m.
const SOFT_TOP = report([hole('BH-1', 2, [2, 2, 20, 22, 25]), hole('BH-2', 2, [3, 2, 18, 24, 26])]);
type Context = Omit<WorkContext, 'start'>;
const NO_REPORT: Context = { design: null, report: false, plan: null, doc: null };
const REPORT_PILES: Context = { ...NO_REPORT, report: true, plan: PILE_CHOICES.map((c) => ({ ...c, capacity: cap(c.pileDia * c.pileLength * 30) })) };

interface Case {
  name: string; values: Inputs; context?: Context;
  expect: { kind: string; source: string; combined?: boolean; footingDepth?: number; pileRaft?: boolean; closest?: boolean };
}
const CASES: Case[] = [
  { name: 'separate footings', values: { floors: 1, units: 2, unitArea: 1000, plotKatha: 5 }, expect: { kind: 'footing', source: 'footing', combined: false } },
  { name: 'deeper footings (4.6 m, from the soil report)', values: { floors: 2, units: 1, unitArea: 1200, bedrooms: 3, washrooms: 2, plotKatha: 3, groundUse: 'house' },
    context: { ...NO_REPORT, report: true, doc: SOFT_TOP }, expect: { kind: 'footing', source: 'footing', footingDepth: 4.6 } },
  { name: 'combined footings', values: { floors: 2, units: 2, unitArea: 1500, plotKatha: 5, soilBearing: 60 }, expect: { kind: 'footing', source: 'footing', combined: true } },
  { name: 'raft', values: { floors: 3, units: 2, unitArea: 1500, plotKatha: 5, soilBearing: 60 }, expect: { kind: 'mat', source: 'raft' } },
  // Piling on "Automatic" for piles on the assumed soil (off by default since the combined round, 2026-12-21).
  { name: 'assumed piles (6 floors, 2 × 1200 sq ft)', values: { floors: 6, units: 2, unitArea: 1200, plotKatha: 5, withPiling: 'auto' }, expect: { kind: 'pile', source: 'assumedPiles', pileRaft: false } },
  { name: 'pile raft on assumed piles', values: { floors: 8, units: 2, unitArea: 1200, plotKatha: 5, withPiling: 'auto' }, expect: { kind: 'pile', source: 'assumedPiles', pileRaft: true, closest: false } },
  { name: 'closest pile raft', values: { floors: 20, units: 1, unitArea: 1200, plotKatha: 5, soilBearing: 100, withPiling: 'auto' }, expect: { kind: 'pile', source: 'assumedPiles', pileRaft: true, closest: true } },
  // The pile sizes and capacities stand in for a soil report's; the server part is the saving and reading back.
  { name: 'piles from the soil report', values: { floors: 6, units: 2, unitArea: 1200, plotKatha: 5 }, context: REPORT_PILES, expect: { kind: 'pile', source: 'report' } },
  // Owner, 21 Dec 2026 (full round, item 1): "No" never drops the foundation. Combined round (owner's answer the same
  // day): 6 floors that need piles get a raft on the assumed soil, flagged for a soil test (it was assumed piles);
  // a 2-floor building that does not need them falls back to footings.
  { name: 'piling switch "No" where piles are needed', values: { floors: 6, units: 2, unitArea: 1200, plotKatha: 5, withPiling: 'no' }, expect: { kind: 'mat', source: 'raft' } },
  { name: 'piling switch "No" where piles are not needed', values: { floors: 2, units: 2, unitArea: 1200, plotKatha: 5, withPiling: 'no' }, expect: { kind: 'footing', source: 'footing' } },
  { name: 'a 100 sq ft room', values: { buildingType: 'room', floors: 1, unitArea: 100, plotKatha: 1 }, expect: { kind: 'strip', source: 'strip' } },
  { name: 'a 2-floor small room', values: { buildingType: 'room', floors: 2, unitArea: 100, plotKatha: 1 }, expect: { kind: 'strip', source: 'strip' } },
];

describe('saving and opening an estimate through the server', () => {
  let db: PGlite;
  let server: Server;
  let cookie = '';
  let defaults: Record<string, DefaultRow> = {};
  const post = (action: string, body: unknown) => new Promise<any>((done, fail) => {
    const { port } = server.address() as AddressInfo;
    const req = httpRequest({ host: '127.0.0.1', port, path: `/api/${action}`, method: 'POST', headers: {
      Host: `localhost:${port}`, 'X-ERP': '1', 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}),
    } }, (res) => {
      const parts: Buffer[] = [];
      res.on('data', (p) => parts.push(p));
      res.on('end', () => {
        const set = res.headers['set-cookie']?.[0];
        if (set) cookie = set.split(';')[0];
        done(JSON.parse(Buffer.concat(parts).toString()));
      });
    });
    req.on('error', fail);
    req.end(JSON.stringify(body));
  });
  const rpc = async <T>(name: string, args: Record<string, unknown> = {}): Promise<T> => {
    const reply = await post('rpc', { name, args });
    if (reply.error) throw new Error(`${name}: ${reply.error} ${reply.detail ?? ''}`);
    return reply.data as T;
  };

  beforeAll(async () => {
    db = await openServerDatabase(folder);
    server = createServer(createApp(db, { hosts: ['localhost', '127.0.0.1'], https: false, proxy: false, adminButton: false, sms: false }));
    await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done); });
    expect((await post('setup', { name: 'অ্যাডমিন', name_en: 'Owner', email: 'owner@example.com', password: 'owner-pass-1' })).data).toBeTruthy();
    await rpc('accept_legal');
    defaults = Object.fromEntries((await rpc<DefaultRow[]>('estimate_defaults')).map((d) => [d.key, d]));
  });
  afterAll(async () => {
    await new Promise<void>((done) => { server.close(() => done()); server.closeAllConnections(); });
    await db.close();
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
  });

  /** As the page: the defaults, then the saved values (or the values typed) on top, read and checked. */
  const open = (on: Inputs, context: Context) => {
    const standard = startValues(defaults);
    const parsed = parseInputs({ ...standard, ...on });
    expect(checkInputs(parsed, defaults)).toEqual({});
    return { entered: parsed, ...workOut(parsed, { ...context, start: standard }) };
  };

  for (const c of CASES) {
    it(`saves and reopens with the same total: ${c.name}`, async () => {
      const context = c.context ?? NO_REPORT;
      const before = open(c.values, context);
      const i = before.choice.inputs;
      const total = calculateEstimate(i).cost.total;
      // It is the case it says it is.
      expect([before.choice.kind, before.choice.source]).toEqual([c.expect.kind, c.expect.source]);
      if (c.expect.combined !== undefined) expect(Boolean(footingDetail(i)?.combined)).toBe(c.expect.combined);
      if (c.expect.footingDepth !== undefined) expect(i.footingDepth).toBe(c.expect.footingDepth);
      if (c.expect.pileRaft !== undefined) expect(i.pileRaft).toBe(c.expect.pileRaft);
      if (c.expect.closest !== undefined) expect(Boolean(before.choice.closest)).toBe(c.expect.closest);
      expect(total).toBeGreaterThan(0);

      // Only fields are sent; the working values are the only ones left out.
      const sent = valuesToSave(i, before.entered);
      expect(Object.keys(sent).filter((k) => !FIELD_BY_KEY[k])).toEqual([]);
      expect(savedInputs(i).dropped.filter((k) => !WORKING.includes(k))).toEqual([]);
      const id = await rpc<string>('save_estimate', { p_id: null, p_revision: null, p_name: `Save check: ${c.name}`, p_project: null,
        p_inputs: sent, p_confirmed: {}, p_soil_report: null });

      // The result as saved goes with it (full round, item 13), with where the bearing capacity came from (item 14).
      await rpc('set_estimate_totals', { p_id: id, p_revision: 1,
        p_totals: totalsSnapshot(calculateEstimate(i), i, before.choice.source, before.bearingSource, '2026-12-21') });

      // Opened again: the same foundation, the working values worked out again, and the same total.
      const [row] = (await post('select', { table: 'estimates', query: { eq: { id } } })).data as { id: string; inputs: Inputs; revision: number; totals: EstimateTotals }[];
      expect(row.revision).toBe(1);
      expect(row.totals.total).toBe(Math.round(total));
      expect(row.totals.bearingSource).toBe(before.bearingSource);
      expect(row?.id).toBe(id);
      // As the page opens it, and as the list of estimates works it out (Estimates.tsx uses reopen too).
      const after = reopen(row.inputs, context, startValues(defaults));
      expect(checkInputs(parseInputs({ ...startValues(defaults), ...row.inputs }), defaults)).toEqual({});
      const again = after.choice.inputs;
      expect([after.choice.kind, after.choice.source]).toEqual([c.expect.kind, c.expect.source]);
      for (const k of WORKING) expect(again[k], k).toEqual(i[k]);
      expect(calculateEstimate(again).cost.total).toBe(total);
      // Nothing changed, so no old and new total is shown.
      expect(totalChange(row.totals, calculateEstimate(again))).toBeNull();
    });
  }

  it('keeps the totals only for the revision just saved, and shows old and new totals when they differ', async () => {
    // 6 katha (2026-12-21): with piling off by default, 5 katha would be the same values as a case above, a duplicate.
    const before = open({ floors: 2, units: 2, unitArea: 1200, plotKatha: 6 }, NO_REPORT);
    const i = before.choice.inputs;
    const r = calculateEstimate(i);
    const id = await rpc<string>('save_estimate', { p_id: null, p_revision: null, p_name: 'Totals check', p_project: null,
      p_inputs: valuesToSave(i, before.entered), p_confirmed: {}, p_soil_report: null });
    const stale = await post('rpc', { name: 'set_estimate_totals', args: { p_id: id, p_revision: 2, p_totals: { total: 1 } } });
    expect(stale.error).toBe('changed_elsewhere');
    const bad = await post('rpc', { name: 'set_estimate_totals', args: { p_id: id, p_revision: 1, p_totals: { total: 'x' } } });
    expect(bad.error).toBe('invalid_value');
    const snap = totalsSnapshot(r, i, before.choice.source, before.bearingSource, '2026-12-21');
    expect(snap.bearingSource).toBe('default');
    await rpc('set_estimate_totals', { p_id: id, p_revision: 1, p_totals: { ...snap, total: snap.total - 5000 } });
    const [row] = (await post('select', { table: 'estimates', query: { eq: { id } } })).data as { totals: EstimateTotals; revision: number }[];
    expect(row.revision).toBe(1);
    expect(totalChange(row.totals, r)).toEqual({ before: snap.total - 5000, after: Math.round(r.cost.total) });
  });

  it('is refused by the server when a working value is sent, with the value named only for the log', async () => {
    // The page never sends one now (valuesToSave); if it did, it shows a plain message and logs the name (EstimatePage).
    const i = open({ floors: 8, units: 2, unitArea: 1200, plotKatha: 5 }, NO_REPORT).choice.inputs;
    const reply = await post('rpc', { name: 'save_estimate', args: { p_id: null, p_revision: null, p_name: 'Refused', p_project: null,
      p_inputs: { ...savedInputs(i).values, pileRaft: true }, p_confirmed: {}, p_soil_report: null } });
    expect([reply.error, reply.detail]).toEqual(['estimate_invalid', 'pileRaft']);
  });

  it('found every working value that is left out', () => {
    const left = new Set(CASES.flatMap((c) => savedInputs(open(c.values, c.context ?? NO_REPORT).choice.inputs).dropped));
    expect([...left].sort()).toEqual(WORKING);
  });
});
