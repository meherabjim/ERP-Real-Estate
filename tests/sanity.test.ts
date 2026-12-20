/**
 * The sanity grid (npm run verify, SANITY=1): the estimator on tiny rooms, normal buildings and very large towers, on
 * soil of 50, 100, 150 and 200 kN/m², with and without the earthquake piles. Every case must:
 * - get a foundation (a tiny room a footing, not piles);
 * - finish without a crash, a NaN, a negative number, or a zero total;
 * - cost no less with more floors or more area on the same soil;
 * - stay inside the per-sq-ft ranges: typical normal buildings the normal ones (selfCheck.ts USUAL, unchanged), other
 *   normal buildings wide physical bounds, tiny rooms and very large towers their own (sanityRanges.ts);
 * - get no worse when the plot is bigger: a building that fits on a plot fits on a bigger one;
 * - as a tower, cost no less a sq ft than the same floors as a mid-rise building on the same soil;
 * - or, when the floor is bigger than the land, be refused with the clear "not possible on this land" message.
 * Skipped without SANITY=1 (it takes a few minutes). SANITY_OUT gets the failures as a table.
 */
import { writeFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { calculateEstimate, outerWall, type Inputs } from '../src/estimator/calc';
import { chooseFoundation } from '../src/estimator/design';
import { checkInputs, type Limits } from '../src/estimator/inputs';
import { perSqft, USUAL } from '../src/estimator/selfCheck';
import { fitSpace } from '../src/estimator/space';
import { isTypical, MID_RISE_FLOORS, PHYSICAL, SANITY_RANGES } from '../src/estimator/sanityRanges';
import { TestDb } from './helpers';

const ON = process.env.SANITY === '1';
const SOILS = [50, 100, 150, 200];
const SEISMIC = [true, false];

let base: Inputs;
let limits: Limits;

/** 'mid' is the mid-rise twin of a tower (the same floors at MID_RISE_FLOORS), checked against the physical bounds. */
type Group = 'tiny' | 'normal' | 'large' | 'mid';
interface Case { group: Group; name: string; key: string; floors: number; area: number; soil: number; quake: boolean; raw: Inputs }
interface Done { c: Case; total: number; source: string; piles: boolean; per: Record<string, number> | null; refused: string | null; fits?: boolean; usual?: boolean }

const failures: [string, string, string][] = [];
const fail = (c: Case, rule: string, detail: string) => failures.push([c.name, rule, detail]);
/** The cost range a sq ft: reported, never a failure (the owner, 20 Dec 2026: quantities are the main output). */
const warnings: [string, string, string][] = [];

function make(group: Group, floors: number, units: number, unitArea: number, katha: number, soil: number, quake: boolean, more: Inputs = {}): Case {
  const bedrooms = more.buildingType === 'room' ? 0 : unitArea < 900 ? 2 : unitArea < 1800 ? 3 : 4;
  const raw: Inputs = {
    ...base, floors, units, unitArea, bedrooms, washrooms: more.buildingType === 'room' ? 0 : unitArea < 900 ? 1 : 2, groundUse: 'flats', groundUnits: null, landUnit: 'katha', plotKatha: katha,
    soilBearing: soil, withQuakePiles: quake, withLift: floors >= 6 ? 'yes' : 'no',
    withFinishes: true, withTiles: true, withElectrical: true, withWater: true, withBoundary: true,
    // Combined round (2026-12-21, owner's answer): the grid keeps the old piling rule, and the old finishes and water.
    withPiling: 'auto', withPaint: true, withDoors: true, withWaterTank: true, withSeptic: true, ...more,
  };
  const what = more.buildingType === 'room' ? `room ${unitArea} sq ft` : `${units} × ${unitArea}`;
  return { group, name: `${group} ${floors}F ${what} on ${katha} katha, ${soil} kN/m²${quake ? ', seismic' : ''}`, key: `${group}|${units}|${katha}|${soil}|${quake}`, floors, area: units * unitArea, soil, quake, raw };
}

function grid(): Case[] {
  const out: Case[] = [];
  for (const soil of SOILS) for (const quake of SEISMIC) {
    for (const area of [30, 50, 100, 150]) for (const floors of [1, 2]) for (const katha of [1, 5, 10, 20]) {
      out.push(make('tiny', floors, 1, area, katha, soil, quake, { buildingType: 'room', structure: 'auto' }));
    }
    for (let floors = 1; floors <= 20; floors++) for (const units of [1, 2, 3, 4]) for (const area of [600, 1000, 1500, 2000]) for (const katha of [3, 5, 10]) {
      out.push(make('normal', floors, units, area, katha, soil, quake));
    }
    for (const floors of [20, 25, 30, 35, 40]) for (const perFloor of [5000, 10000, 15000, 20000]) for (const katha of [10, 20, 30, 50]) {
      out.push(make('large', floors, 4, perFloor / 4, katha, soil, quake));
    }
  }
  return out;
}

/** Every number in the result: none may be NaN, infinite or negative. */
function badNumbers(x: unknown, path: string, out: string[]) {
  if (typeof x === 'number') {
    if (!Number.isFinite(x)) out.push(`${path} = ${x}`);
    else if (x < -1e-9) out.push(`${path} = ${x}`);
  } else if (Array.isArray(x)) x.forEach((v, k) => badNumbers(v, `${path}[${k}]`, out));
  else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) badNumbers(v, path ? `${path}.${k}` : k, out);
}

function run(c: Case): Done {
  const errors = checkInputs(c.raw, limits);
  const plot = c.raw.plotKatha * 720;
  if (c.area > plot + 1e-9) {
    // Impossible: the floor is bigger than the land. It must be refused, with the message saying so.
    const msg = errors.units?.en ?? '';
    if (!/not possible on this land/.test(msg)) fail(c, 'impossible input', `not refused clearly (${Object.keys(errors).join(', ') || 'no error'})`);
    return { c, total: NaN, source: '', piles: false, per: null, refused: msg };
  }
  if (Object.keys(errors).length) {
    fail(c, 'input refused', Object.entries(errors).map(([k, v]) => `${k}: ${v.en}`).join('; '));
    return { c, total: NaN, source: '', piles: false, per: null, refused: 'refused' };
  }
  let choice; let r;
  try {
    choice = chooseFoundation(fitSpace(c.raw, false), { plan: null, soil: null, report: false });
    r = calculateEstimate(choice.inputs);
  } catch (e) {
    fail(c, 'crash', String((e as Error).message ?? e).slice(0, 120));
    return { c, total: NaN, source: '', piles: false, per: null, refused: null };
  }
  const bad: string[] = [];
  badNumbers({ cost: r.cost, quantities: r.quantities, volumes: r.volumes }, '', bad);
  if (bad.length) fail(c, 'bad number', bad.slice(0, 3).join('; '));
  for (const [k, v] of [['total cost', r.cost.total], ['area', r.volumes.area.sqft], ['steel', r.quantities.total.steel], ['cement', r.quantities.total.cement], ['concrete', r.volumes.concreteTotal]] as [string, number][]) {
    if (!(v > 0)) fail(c, 'zero quantity', `${k} = ${v}`);
  }
  const piles = Boolean(r.quantities.foundation.pile);
  if (choice.source === 'none') fail(c, 'no foundation', choice.warn?.en.slice(0, 120) ?? '');
  if (c.group === 'tiny' && piles) fail(c, 'tiny on piles', choice.source);
  const per = { ...perSqft(r) } as unknown as Record<string, number>;
  // A tiny room's own cost: the boundary wall follows the land, not the room (100 sq ft on 20 katha is mostly wall), so
  // its range leaves the wall out. The wall itself is still checked for bad numbers above.
  if (c.group === 'tiny') per.cost = (r.cost.total - (r.cost.works.rows.find((x: { id: string }) => x.id === 'boundary')?.cost ?? 0)) / r.volumes.area.sqft;
  // Normal buildings in the typical band keep the normal ranges, unchanged; the others only wide physical bounds.
  const typical = c.group === 'normal' && isTypical(c.floors, c.area);
  const loose = c.group === 'normal' || c.group === 'mid';
  const ranges = typical ? USUAL(piles, outerWall(choice.inputs)) : loose ? PHYSICAL : SANITY_RANGES[c.group as 'tiny' | 'large'](piles, outerWall(choice.inputs), { floors: c.floors, floorSqft: c.area, core: r.volumes.concrete.liftWall > 0 });
  const label = !typical && loose ? 'outside physical bounds' : 'out of range';
  for (const k of ['steel', 'cement', 'bricks', 'cost'] as const) {
    const [lo, hi] = ranges[k];
    if (per[k] >= lo && per[k] <= hi) continue;
    if (k === 'cost') warnings.push([c.name, `cost ${label} (warning)`, `${per[k].toFixed(0)} (${lo} to ${hi}), ${choice.source}`]);
    else fail(c, `${k} ${label}`, `${per[k].toFixed(2)} (${lo} to ${hi}), ${choice.source}`);
  }
  // Whether the case is inside the normal ranges, whatever its group: for the typical band's grid (SANITY_DUMP).
  const usual = USUAL(piles, outerWall(choice.inputs));
  const inUsual = (['steel', 'cement', 'bricks', 'cost'] as const).every((k) => per[k] >= usual[k][0] && per[k] <= usual[k][1]);
  return { c, total: r.cost.total, source: choice.source, piles, per, refused: null, fits: choice.source !== 'none' && !choice.closest, usual: inUsual };
}

describe.skipIf(!ON)('sanity grid', () => {
  beforeAll(async () => {
    const db = await TestDb.create();
    const admin = await db.user('super_admin');
    const rows = await db.rpc<any[]>(admin, 'estimate_defaults');
    base = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    limits = Object.fromEntries(rows.map((r) => [r.key, r]));
  });

  it('every case passes every rule', () => {
    const done = grid().map(run);
    // More floors, or more area a floor, never costs less on the same soil, land and flats a floor.
    const by = new Map<string, Done[]>();
    for (const d of done) if (Number.isFinite(d.total)) {
      const k = `${d.c.key}|${d.c.raw.buildingType ?? ''}`;
      by.set(k, [...(by.get(k) ?? []), d]);
    }
    for (const list of by.values()) {
      for (const a of list) for (const b of list) {
        if (b.c.floors >= a.c.floors && b.c.area >= a.c.area && (b.c.floors > a.c.floors || b.c.area > a.c.area) && b.total < a.total - 0.5) {
          fail(b.c, 'cheaper when bigger', `৳${Math.round(b.total)} < ৳${Math.round(a.total)} for ${a.c.floors}F × ${a.c.area} sq ft (${a.source} → ${b.source})`);
        }
      }
    }
    if (process.env.SANITY_DUMP) {
      const head = 'group,floors,units,unitArea,katha,soil,quake,source,piles,total,steel,cement,bricks,chips,cost,usual';
      writeFileSync(process.env.SANITY_DUMP, [head, ...done.filter((d) => d.per).map((d) => [d.c.group, d.c.floors, d.c.raw.units, d.c.raw.unitArea, d.c.raw.plotKatha, d.c.soil, d.c.quake, d.source, d.piles, Math.round(d.total),
        ...['steel', 'cement', 'bricks', 'chips', 'cost'].map((k) => d.per![k].toFixed(3)), d.usual].join(','))].join('\n'));
    }
    // A bigger plot never turns a building that fits into one that does not (the piles' room is the building's, not
    // the land's).
    const plots = new Map<string, Done[]>();
    for (const d of done) if (d.fits !== undefined) {
      const k = `${d.c.group}|${d.c.floors}|${d.c.raw.units}|${d.c.raw.unitArea}|${d.c.soil}|${d.c.quake}|${d.c.raw.buildingType ?? ''}`;
      plots.set(k, [...(plots.get(k) ?? []), d]);
    }
    for (const list of plots.values()) {
      for (const a of list) for (const b of list) {
        if (b.c.raw.plotKatha > a.c.raw.plotKatha && a.fits && !b.fits) fail(b.c, 'bigger plot does not fit', `fits on ${a.c.raw.plotKatha} katha`);
      }
    }
    // A tower costs no less a sq ft than a mid-rise building of the same floors on the same soil and land.
    for (const d of done) if (d.c.group === 'large' && d.per) {
      const mid = run(make('mid', MID_RISE_FLOORS, d.c.raw.units, d.c.raw.unitArea, d.c.raw.plotKatha, d.c.soil, d.c.quake));
      if (mid.per && d.per.cost < mid.per.cost - 0.5) fail(d.c, 'tower cheaper than mid-rise', `৳${Math.round(d.per.cost)} a sq ft against ৳${Math.round(mid.per.cost)} at ${MID_RISE_FLOORS} floors`);
    }
    const rules = new Map<string, number>();
    for (const [, rule] of failures) rules.set(rule, (rules.get(rule) ?? 0) + 1);
    const table = ['| case | rule | detail |', '|---|---|---|', ...failures.map((f) => `| ${f.join(' | ')} |`)].join('\n');
    const summary = `${done.length} cases, ${failures.length} failures${rules.size ? ': ' + [...rules].map(([k, v]) => `${k} ${v}`).join(', ') : ''}`;
    const costNote = `Cost warnings (not failures): ${warnings.length}`;
    const warnTable = ['| case | warning | detail |', '|---|---|---|', ...warnings.map((f) => `| ${f.join(' | ')} |`)].join('\n');
    if (process.env.SANITY_OUT) writeFileSync(process.env.SANITY_OUT, `${summary}\n${costNote}\n\n${table}\n\n${costNote}\n\n${warnTable}\n`);
    console.log(summary);
    if (failures.length) console.log(failures.slice(0, 40).map((f) => f.join(' | ')).join('\n'));
    expect(failures.length, summary).toBe(0);
  }, 1_800_000);
});
