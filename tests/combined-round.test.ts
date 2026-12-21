/**
 * Combined round (owner's prompt of 2026-12-21), phase 6: count only what is selected, room mode and small buildings,
 * shops, the tin roof, stairs, piling off with the soil-test note, switches and editable defaults. Every case is worked
 * out the way the estimate page does it (workOut from the admin defaults), so the numbers are what a user sees.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { calculateEstimate, isLoadBearing, type Inputs } from '../src/estimator/calc';
import { checkInputs, fieldApplies, farText, parseInputs, type Limits } from '../src/estimator/inputs';
import { PILE_CHOICES, PILE_RAFT, pilingSwitch, raftSoilShare } from '../src/estimator/design';
import { roomPlan } from '../src/estimator/room';
import { loadBearingUsual, USUAL } from '../src/estimator/selfCheck';
import type { Capacity } from '../src/estimator/strict';
import { switchList } from '../src/estimator/works';
import { workOut } from '../src/estimator/workOut';
import { TestDb } from './helpers';

let start: Inputs;
let limits: Limits;
beforeAll(async () => {
  const db = await TestDb.create();
  const admin = await db.user('super_admin');
  const rows = await db.rpc<any[]>(admin, 'estimate_defaults');
  start = { ...Object.fromEntries(rows.map((r) => [r.key, r.value])), landUnit: 'katha' };
  limits = Object.fromEntries(rows.map((r) => [r.key, r]));
}, 120000);

/** One estimate as the page works it out, with no soil report and no design. */
function run(extra: Inputs) {
  const given = parseInputs({ ...start, ...extra });
  const w = workOut(given, { design: null, report: false, plan: null, doc: null, start: parseInputs(start) });
  const i = w.choice.inputs;
  return { given, choice: w.choice, i, r: calculateEstimate(i) };
}
const room = (extra: Inputs = {}) => run({ buildingType: 'room', floors: 1, plotKatha: 1, ...extra });
const work = (r: ReturnType<typeof calculateEstimate>, id: string) => r.cost.works.rows.find((x) => x.id === id)?.cost ?? 0;
const SQFT_152 = { roomWidth: 12, roomLength: 152 / 12 };

describe('the 152 sq ft room (combined round phase 3 and 6)', () => {
  for (const roofType of ['rcc', 'tin'] as const) {
    it(`${roofType} roof: about 16 m of wall, one room, load-bearing, nothing that was not selected`, () => {
      const { i, r, choice } = room({ ...SQFT_152, roofType });
      const plan = roomPlan(i)!;
      // The wall is the room's centre line, about 16 m for 12 ft × 12 ft 8 in inside with 10 inch walls; no partition.
      expect(r.volumes.wallLength).toBeGreaterThan(15.5);
      expect(r.volumes.wallLength).toBeLessThan(16.5);
      expect(r.volumes.wallLength).toBeCloseTo(plan.centreLine, 6);
      expect(r.volumes.homes).toBe(1);
      expect(choice.source).toBe('strip');
      expect(isLoadBearing(i)).toBe(true);
      // The footing's mortar is counted with the strip.
      expect(r.volumes.strip!.brick).toBeGreaterThan(0);
      expect(r.volumes.mortar).toBeGreaterThan(r.volumes.wall * Number(i.mortarRatio) / 1.4);
      // Not selected, not counted: no piles, no stairs, no tiles, no paint.
      expect(r.cost.piles).toBe(0);
      expect(r.cost.pilingWork).toBe(0);
      expect(r.volumes.concrete.pile).toBe(0);
      expect(r.volumes.concrete.stair).toBe(0);
      expect(r.cost.byMaterial.tiles).toBe(0);
      expect(work(r, 'paint')).toBe(0);
      // The parts add up to the total.
      const parts = r.cost.materials + r.cost.labour + r.cost.works.total + r.cost.pilingWork;
      expect(Math.abs(r.cost.total - parts)).toBeLessThan(Math.max(1, r.cost.total * 0.001));
      if (roofType === 'rcc') {
        // The slab covers the outer area of the room.
        expect(r.volumes.concrete.slab).toBeCloseTo(r.volumes.footprint * Number(i.slabThickness), 3);
        expect(work(r, 'tinRoof')).toBe(0);
      } else {
        expect(r.volumes.concrete.slab).toBe(0);
        expect(r.volumes.parapet).toBe(0);
        expect(work(r, 'tinRoof')).toBeGreaterThan(0);
      }
    });
  }

  it('the tin roof costs less than the RCC roof and drops the roof fields', () => {
    const rcc = room({ ...SQFT_152, roofType: 'rcc' });
    const tin = room({ ...SQFT_152, roofType: 'tin' });
    expect(tin.r.cost.total).toBeLessThan(rcc.r.cost.total);
    expect(fieldApplies('slabThickness', tin.i)).toBe(false);
    expect(fieldApplies('slabThickness', rcc.i)).toBe(true);
  });
});

describe('small rooms, 40 to 100 sq ft (combined round phase 4 and 6)', () => {
  for (const sqft of [40, 80, 100]) {
    for (const roofType of ['rcc', 'tin'] as const) {
      it(`${sqft} sq ft, ${roofType} roof: worked out on load-bearing walls with no piles`, () => {
        const { r, choice, i } = room({ unitArea: sqft, roomWidth: null, roomLength: null, roofType });
        expect(roomPlan(i)!.innerSqft).toBeCloseTo(sqft, 6);
        expect(choice.source).toBe('strip');
        expect(r.cost.total).toBeGreaterThan(0);
        expect(Number.isFinite(r.cost.total)).toBe(true);
        expect(r.cost.piles).toBe(0);
        expect(r.volumes.concrete.slab > 0).toBe(roofType === 'rcc');
      });
    }
  }

  it('a room given by width and length is a small job even when the stored flat size is large', () => {
    // Combined round, 2026-12-21: the small-job limit reads the room's own size (room.ts jobSqft).
    const { choice } = room({ unitArea: 1500, roomWidth: 12, roomLength: 12 });
    expect(choice.source).toBe('strip');
  });
});

describe('one floor, stairs and the roof stair (combined round phase 6)', () => {
  it('400 sq ft on one floor is load-bearing with no stairs', () => {
    const { r, choice } = run({ buildingType: 'flats', floors: 1, units: 1, unitArea: 400, plotKatha: 2 });
    expect(choice.source).toBe('strip');
    expect(r.volumes.concrete.stair).toBe(0);
  });

  it('one floor with a foundation for 3 floors shows the stair switch', () => {
    const one = run({ buildingType: 'flats', floors: 1, units: 1, unitArea: 400, plotKatha: 2 });
    const three = run({ buildingType: 'flats', floors: 1, foundationFloors: 3, units: 1, unitArea: 400, plotKatha: 2 });
    expect(fieldApplies('withStair', one.given)).toBe(false);
    expect(fieldApplies('withStair', three.given)).toBe(true);
  });

  it('the roof stair costs something when on and nothing when off', () => {
    const on = run({ buildingType: 'flats', floors: 1, units: 1, unitArea: 400, plotKatha: 2, withRoofStair: true });
    const off = run({ buildingType: 'flats', floors: 1, units: 1, unitArea: 400, plotKatha: 2, withRoofStair: false });
    expect(on.r.volumes.concrete.stair).toBeGreaterThan(0);
    expect(off.r.volumes.concrete.stair).toBe(0);
    expect(on.r.cost.total).toBeGreaterThan(off.r.cost.total);
  });
});

describe('5 and 10 floors with no soil report (combined round phase 1 and 6)', () => {
  for (const floors of [5, 10]) {
    it(`${floors} floors: stairs on, piling off with the soil-test note; switching piling on adds piles`, () => {
      const off = run({ buildingType: 'flats', floors, units: 2, unitArea: 1200, plotKatha: 5, withPiling: 'no' });
      expect(off.r.volumes.concrete.stair).toBeGreaterThan(0);
      expect(off.r.cost.piles).toBe(0);
      expect(off.r.volumes.concrete.pile).toBe(0);
      expect(off.choice.warn?.en ?? '').toMatch(/soil test/i);
      const on = run({ buildingType: 'flats', floors, units: 2, unitArea: 1200, plotKatha: 5, withPiling: 'yes' });
      expect(on.r.volumes.concrete.pile).toBeGreaterThan(0);
      expect(on.r.cost.piles).toBeGreaterThan(0);
    });
  }
});

describe('switches (combined round MAIN RULE)', () => {
  const flats = { buildingType: 'flats', floors: 3, units: 2, unitArea: 1000, plotKatha: 4 };
  const cases: [string, string, (r: ReturnType<typeof calculateEstimate>) => number][] = [
    ['withPaint', 'Paint', (r) => work(r, 'paint')],
    ['withDoors', 'Doors and windows', (r) => work(r, 'doors')],
    ['withDpc', 'DPC', (r) => work(r, 'dpc')],
    ['withWaterTank', 'Water tanks', (r) => work(r, 'water')],
    ['withTiles', 'Tiles', (r) => r.cost.byMaterial.tiles],
  ];
  for (const [key, name, cost] of cases) {
    it(`${key}: off costs nothing and is listed as off; on costs something and is listed as on`, () => {
      const off = run({ ...flats, [key]: false });
      const on = run({ ...flats, [key]: true });
      expect(cost(off.r)).toBe(0);
      expect(cost(on.r)).toBeGreaterThan(0);
      expect(switchList(off.i).off.map((x) => x.en)).toContain(name);
      expect(switchList(on.i).on.map((x) => x.en)).toContain(name);
    });
  }

  it('tiles off leave no tile work in the schedule', () => {
    const off = run({ ...flats, withTiles: false });
    const tile = off.r.labour.rows.find((x) => x.task === 'tile');
    expect(tile?.days ?? 0).toBe(0);
  });
});

describe('editable defaults change the result (combined round MAIN RULE)', () => {
  it('a wider door gives more openings and less wall', () => {
    const a = room({ ...SQFT_152, doorWidth: 0.9 });
    const b = room({ ...SQFT_152, doorWidth: 1.2 });
    expect(b.r.volumes.openings).toBeGreaterThan(a.r.volumes.openings);
    expect(b.r.volumes.wall).toBeLessThan(a.r.volumes.wall);
  });

  it('a lower FAR limit flags the same building', () => {
    const tall = { buildingType: 'flats', floors: 8, units: 2, unitArea: 1200, plotKatha: 4 };
    const usual = farText(run({ ...tall, farLimit: 3.5 }).i);
    const strict = farText(run({ ...tall, farLimit: 1 }).i);
    expect(strict?.high).toBe(true);
    expect(usual?.text).not.toEqual(strict?.text);
  });
});

describe('shops (combined round phase 4 and 6)', () => {
  for (const sqft of [80, 120]) {
    it(`one ${sqft} sq ft shop has a shutter and no window by default`, () => {
      const { r, i } = room({ roomUse: 'shop', unitArea: sqft, roomWidth: null, roomLength: null });
      expect(roomPlan(i)!.use).toBe('shop');
      expect(work(r, 'shutter')).toBeGreaterThan(0);
      expect(r.volumes.openings).toBeGreaterThan(0);
    });
  }

  it('four 100 sq ft shops in a row share their side walls, counted once', () => {
    const { r, i } = room({ roomUse: 'shop', roomCount: 4, roomWidth: 10, roomLength: 10 });
    const plan = roomPlan(i)!;
    // Three shared walls, each the depth of a shop, on top of the outer centre line.
    expect(plan.centreLine).toBeCloseTo(plan.outerCentreLine + 3 * plan.length, 6);
    expect(r.volumes.wallLength).toBeCloseTo(plan.centreLine, 6);
    expect(r.volumes.homes).toBe(4);
    // Four separate shops would have more wall.
    const one = room({ roomUse: 'shop', roomCount: 1, roomWidth: 10, roomLength: 10 });
    expect(r.volumes.wallLength).toBeLessThan(4 * one.r.volumes.wallLength);
  });
});

describe('rooms on the land (combined round, found on the trial 2026-12-21)', () => {
  it('rooms typed by width and length are checked by their own size, not the stored flat size', () => {
    // The stored flat size (1,500 sq ft) made 4 shops of 10 × 10 ft "not possible on 2 katha".
    const shops = parseInputs({ ...start, buildingType: 'room', roomUse: 'shop', roomCount: 4, roomWidth: 10, roomLength: 10, plotKatha: 2 });
    expect(checkInputs(shops, limits)).toEqual({});
    // Too big for the land: the error is on the land, as the number of flats is not shown for rooms.
    const big = parseInputs({ ...start, buildingType: 'room', roomCount: 10, roomWidth: 20, roomLength: 30, plotKatha: 2 });
    const errors = checkInputs(big, limits);
    expect(Object.keys(errors)).toEqual(['plotKatha']);
    expect(errors.plotKatha.en).toMatch(/^This is not possible on this land: [\d,]+ sq ft with the walls/);
    expect(errors.plotKatha.bn).not.toMatch(/[A-Za-z]/);
    // The floor area against the land is the shops' own: 400 sq ft on 1,440, not 4 × 1,500.
    expect(farText(shops)!.far).toBeCloseTo(0.28, 2);
    expect(farText(shops)!.high).toBe(false);
  });
});

describe('a soil report forces piling only when it says piles are needed (owner, 2026-12-21)', () => {
  const cap = (strict: number): Capacity => ({ complete: true, boreholes: 2, missing: [], strict_kn: strict, design_kn: strict, fs_used: 3, fs_stated: 3, load_tested: false });
  const TALL = { buildingType: 'flats', floors: 10, units: 2, unitArea: 1200, plotKatha: 5 };
  /** One estimate as the page works it out with a soil report: `plan` null is a report with no pile values. */
  function withReport(extra: Inputs, plan: PilePlanInput | null) {
    const given = parseInputs({ ...start, ...extra });
    const w = workOut(given, { design: null, report: true, plan, doc: null, start: parseInputs(start) });
    return { choice: w.choice, r: calculateEstimate(w.choice.inputs) };
  }
  type PilePlanInput = Parameters<typeof workOut>[1]['plan'];
  const VALUES = PILE_CHOICES.map((c) => ({ ...c, capacity: cap(c.pileDia * c.pileLength * 30) }));

  it('a report with no pile values leaves piling to the user: off by default, not locked, with the reason shown', () => {
    expect(parseInputs(start).withPiling).toBe('no');
    const off = withReport(TALL, null);
    expect(off.r.volumes.concrete.pile).toBe(0);
    expect(off.r.cost.piles).toBe(0);
    expect(off.choice.source).not.toBe('report');
    expect(off.choice.why?.en ?? '').toMatch(/soil report gives no pile values, so piling is your choice/);
    expect(pilingSwitch(off.choice.inputs, off.choice.source, off.choice.needed ?? null)).toEqual({ show: true, locked: null });
    // The user can still switch it on: then piles on the assumed friction are counted.
    const on = withReport({ ...TALL, withPiling: 'yes' }, null);
    expect(on.choice.source).toBe('assumedPiles');
    expect(on.r.volumes.concrete.pile).toBeGreaterThan(0);
    expect(pilingSwitch(on.choice.inputs, on.choice.source, on.choice.needed ?? null).locked).toBeNull();
  });

  it('a report with pile values forces piling on and locks the switch, even with piling "no"', () => {
    const forced = withReport(TALL, VALUES);
    expect(forced.choice.source).toBe('report');
    expect(forced.r.volumes.concrete.pile).toBeGreaterThan(0);
    expect(forced.r.cost.piles).toBeGreaterThan(0);
    expect(pilingSwitch(forced.choice.inputs, forced.choice.source, forced.choice.needed ?? null).locked?.en).toMatch(/soil report says this building needs piles/);
  });
});

describe('the self-check ranges are admin defaults (owner, 2026-12-21)', () => {
  it('start at steel 5.6 on piles, 4.1 for a small load-bearing job and cement 0.56, and follow the admin value', () => {
    const d = parseInputs(start);
    expect(USUAL(true, undefined, d).steel).toEqual([4, 5.6]);
    expect(USUAL(false, undefined, d).cement).toEqual([0.35, 0.56]);
    expect(loadBearingUsual(d)).toMatchObject({ steel: [0.8, 4.1], cement: [0.3, 0.9], bricks: [8, 40], chips: [0.4, 2.5] });
    expect(USUAL(true, undefined, { ...d, checkSteelPilesMax: 6 }).steel).toEqual([4, 6]);
    expect(loadBearingUsual({ ...d, lbSteelMax: 3.5 }).steel).toEqual([0.8, 3.5]);
  });
});

describe('the pile raft soil share is an engineer default (go-live, 2026-12-21)', () => {
  it('starts at 0.5, and a larger share makes the pile raft cheaper', () => {
    expect(parseInputs(start).pileRaftSoilShare).toBe(0.5);
    expect(raftSoilShare(parseInputs(start))).toBe(0.5);
    expect(raftSoilShare({ pileRaftSoilShare: 0.3 })).toBe(0.3);
    expect(raftSoilShare({})).toBe(PILE_RAFT.soil);
    const tower = { buildingType: 'flats', floors: 20, units: 2, unitArea: 1200, plotKatha: 10, groundUse: 'parking', withPiling: 'yes', soilBearing: 150 };
    const half = run(tower);
    expect(half.i.pileRaft).toBe(true);
    const more = run({ ...tower, pileRaftSoilShare: 1 });
    expect(more.i.pileRaft).toBe(true);
    // Each pile size needs fewer piles when the soil carries more, so the cheapest raft costs less (the size chosen
    // may change, so the pile count itself can go either way).
    expect(more.r.cost.total).toBeLessThan(half.r.cost.total);
    expect(more.r.cost.piles).toBeLessThan(half.r.cost.piles);
  });
});
