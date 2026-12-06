/**
 * Checks the estimator against a second version of the maths, written separately and in a
 * different way. It adds up the parts of each floor one by one instead of using the app's
 * formulas. Both must agree for thousands of random inputs, including the extreme limits.
 */
import { describe, expect, it } from 'vitest';
import { calculateEstimate, type Inputs } from '../src/estimator/calc';
import { FIELDS } from '../src/estimator/fields';

/** A repeatable random number generator, so a failure can be repeated. */
function random(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

function makeInputs(next: () => number): Inputs {
  const out: Inputs = {};
  for (const f of FIELDS) {
    if (f.type === 'number') {
      if (f.optional && next() < 0.3) { out[f.key] = null; continue; }
      const r = next();
      // One in five values is exactly on a limit, where mistakes usually hide.
      const v = r < 0.1 ? f.min : r < 0.2 ? f.max : f.min + next() * (f.max - f.min);
      out[f.key] = f.integer ? Math.round(v) : v;
    } else if (f.type === 'select') {
      const keys = Object.keys(f.options!);
      out[f.key] = keys[Math.floor(next() * keys.length)];
    } else if (f.type === 'checkbox') out[f.key] = next() < 0.5;
    else if (f.type === 'depths') out[f.key] = [next() * 30];
    else out[f.key] = '';
  }
  return out;
}

function separate(i: Inputs) {
  let concrete = 0; let wall = 0; let plaster = 0; let area = 0;
  // Foundation, built once.
  const cross = i.pileShape === 'square' ? i.pileDia * i.pileDia : (Math.PI * i.pileDia * i.pileDia) / 4;
  const pile = cross * i.pileLength * i.pileCount;
  concrete += pile + i.capConcrete;
  let walls = 0;
  if (i.autoWall) {
    for (let unit = 0; unit < i.units; unit += 1) {
      walls += i.bedrooms * i.wallPerBedroom;
      walls += i.washrooms * i.wallPerWashroom;
      walls += i.kitchens * i.wallPerKitchen;
      walls += i.balconies * i.wallPerBalcony;
    }
  } else walls = i.wallLength;
  // Each brick with its joints, in metres.
  const oneBrick = ((i.brickLength + i.brickJoint) / 1000) * ((i.brickWidth + i.brickJoint) / 1000) * ((i.brickHeight + i.brickJoint) / 1000);
  const bricks = i.bricksPerM3 === null ? 1 / oneBrick : i.bricksPerM3;
  for (let floor = 0; floor < i.floors; floor += 1) {
    const size = i.units * i.unitArea * 0.3048 * 0.3048;
    area += size;
    concrete += size * i.slabThickness; // the whole floor, including where beams and columns pass through it
    const clear = i.columnHeight - i.slabThickness; // from the floor up to the underside of the slab
    concrete += i.columnCount * i.columnWidth * i.columnDepth * clear;
    const drop = i.beamDepth - i.slabThickness; // the part of the beam that hangs below the slab
    if (drop > 0) concrete += i.beamLength * i.beamWidth * drop;

    const height = i.wallHeight > clear ? clear : i.wallHeight;
    const face = walls * height;
    // Doors and windows: the value entered, or the owner's sizes for each room (main 1.89, living 4.5, bedroom 1.68 + 1.8,
    // washroom 1.47 + 0.36, kitchen 1.68 + 1.08, balcony 1.89).
    const fromRooms = i.units * (1.89 + 4.5 + i.bedrooms * 3.48 + i.washrooms * 1.83 + i.kitchens * 2.76 + i.balconies * 1.89);
    const holes = Math.min(i.openingArea === null ? fromRooms : i.openingArea, face);
    plaster += (face - holes) * i.plasterFaces;
    // The beam replaces the top of the wall, from the underside of the beam up to the top of the wall.
    const beamBottom = i.columnHeight - i.beamDepth;
    const hidden = height > beamBottom ? height - beamBottom : 0;
    const beamLengthOnWall = Math.min(i.wallUnderBeam === null ? 0 : i.wallUnderBeam, walls, i.beamLength);
    const solid = (face - holes) * i.wallThickness;
    const replaced = beamLengthOnWall * hidden * Math.min(i.beamWidth, i.wallThickness);
    wall += Math.max(0, solid - replaced);
  }
  const mortar = wall * i.mortarRatio / 1.33; // the ratio is dry mortar; cement and sand are per m³ of wet mortar
  const extra = (100 + i.waste) / 100;
  const whole = (x: number) => Math.ceil(x - 1e-9);
  const buy = {
    cement: whole((concrete * i.cementPerM3 + mortar * i.mortarCement + plaster * i.plasterCement) * extra),
    sand: (concrete * i.sandPerM3 + mortar * i.mortarSand + plaster * i.plasterSand) * extra,
    stone: concrete * i.stonePerM3 * extra,
    steel: concrete * i.steelPerM3 * extra,
    bricks: whole(wall * bricks * extra),
    tiles: area * extra,
  };
  const materials = buy.cement * i.rateCement + buy.sand * i.rateSand + buy.stone * i.rateStone
    + buy.steel * i.rateSteel + buy.bricks * i.rateBricks + buy.tiles * i.rateTiles;
  const rate = i.pileType === 'precast' ? i.ratePrecastPile : i.rateBoredPile;
  const pileParts = pile * extra
    * (i.cementPerM3 * i.rateCement + i.sandPerM3 * i.rateSand + i.stonePerM3 * i.rateStone + i.steelPerM3 * i.rateSteel);
  const payPilesTwice = i.pileLabourIncluded && rate !== null && i.pileCount > 0;
  // Each task's own labour rate, if it has one, replaces the general rate for its materials.
  const parts: [number, number | null][] = [
    [(concrete - pile) * extra * (i.cementPerM3 * i.rateCement + i.sandPerM3 * i.rateSand + i.stonePerM3 * i.rateStone + i.steelPerM3 * i.rateSteel), i.labourConcrete],
    [extra * (wall * bricks * i.rateBricks + mortar * i.mortarCement * i.rateCement + mortar * i.mortarSand * i.rateSand), i.labourBrick],
    [extra * plaster * (i.plasterCement * i.rateCement + i.plasterSand * i.rateSand), i.labourPlaster],
    [buy.tiles * i.rateTiles, i.labourTile],
  ];
  let labour = ((materials - (payPilesTwice ? pileParts : 0)) * i.labourPct) / 100;
  for (const [cost, rate2] of parts) if (rate2 !== null) labour += (cost * rate2) / 100 - (cost * i.labourPct) / 100;
  const piling = rate === null ? 0 : rate * i.pileLength * i.pileCount;
  return { concrete, wall, plaster, buy, materials, labour, piling, total: materials + labour + piling };
}

const close = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));

describe('a separate version of the maths', () => {
  it('agrees with the app for 20,000 random and extreme estimates', () => {
    const next = random(20261201);
    const wrong: string[] = [];
    for (let n = 0; n < 20000 && wrong.length < 5; n += 1) {
      const i = makeInputs(next);
      const app = calculateEstimate(i);
      const other = separate(i);
      const pairs: [string, number, number][] = [
        ['concrete', app.volumes.concreteTotal, other.concrete], ['wall', app.volumes.wall, other.wall],
        ['plaster', app.volumes.plasterArea, other.plaster], ['materials', app.cost.materials, other.materials],
        ['labour', app.cost.labour, other.labour], ['piling', app.cost.pilingWork, other.piling], ['total', app.cost.total, other.total],
        ...Object.entries(other.buy).map(([k, v]): [string, number, number] => [k, app.quantities.total[k as 'cement'], v]),
        ['parts add up', app.cost.shell + app.cost.interior, app.cost.total],
      ];
      for (const [name, a, b] of pairs) {
        // Whole bags and bricks can differ by one when the value is almost exactly a whole number.
        const rounding = ['cement', 'bricks'].includes(name) && Math.abs(a - b) <= 1 && a > 1e6;
        if (!close(a, b) && !rounding) wrong.push(`estimate ${n}, ${name}: app ${a}, separate ${b}`);
        if (!Number.isFinite(a) || a < -1e-6) wrong.push(`estimate ${n}, ${name}: ${a} is not possible`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('more of something never makes the building cheaper', () => {
    const next = random(7);
    const grows = ['pileCount', 'pileLength', 'capConcrete', 'columnCount', 'unitArea', 'floors', 'wallLength', 'waste', 'labourPct',
      'cementPerM3', 'steelPerM3', 'rateCement', 'rateSteel', 'rateTiles', 'bricksPerM3', 'beamLength', 'slabThickness'];
    const wrong: string[] = [];
    for (let n = 0; n < 3000 && wrong.length < 5; n += 1) {
      const i = makeInputs(next);
      for (const key of grows) {
        const f = FIELDS.find((x) => x.key === key)!;
        if (i[key] === null || (key === 'wallLength' && i.autoWall)) continue;
        const more = f.integer ? i[key] + 1 : i[key] + (f.max - i[key]) / 2;
        if (more > f.max || more === i[key]) continue;
        // A beam above a wall, or a thicker slab, replaces part of the wall or column, which can cost more than concrete.
        if (['beamLength', 'slabThickness'].includes(key)) continue;
        const before = calculateEstimate(i).cost.total;
        const after = calculateEstimate({ ...i, [key]: more }).cost.total;
        if (after < before - 1e-6 * Math.max(1, before)) wrong.push(`${key} from ${i[key]} to ${more}: ${before} became ${after}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});
