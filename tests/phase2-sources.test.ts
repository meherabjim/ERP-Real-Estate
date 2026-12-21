/**
 * The full round of 21 Dec 2026, phase 2: every foundation source is handled (a switch with a never check), the
 * substation and the fire system say why they are counted, and piles below the sample soil readings (27.4 m) always
 * carry the warning, also in the exported files: the capacity is never extended silently.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { calculateEstimate, type Inputs } from '../src/estimator/calc';
import {
  chooseFoundation, deepPileNote, FOUNDATION_SOURCES, foundationLine, pilingSwitch, SAMPLE_DEPTH, unhandledSource,
} from '../src/estimator/design';
import { parseInputs } from '../src/estimator/inputs';
import { fitSpace } from '../src/estimator/space';
import { costName, resultRows } from '../src/estimator/tables';
import { TestDb } from './helpers';

let base: Inputs;
beforeAll(async () => {
  const db = await TestDb.create();
  const admin = await db.user('super_admin');
  const rows = await db.rpc<any[]>(admin, 'estimate_defaults');
  base = { ...Object.fromEntries(rows.map((r) => [r.key, r.value])), landUnit: 'katha' };
});
function build(more: Inputs) {
  const fitted = fitSpace(parseInputs({ ...base, ...more }), false);
  const choice = chooseFoundation(fitted, { plan: null, soil: null, report: false });
  return { fitted, choice, r: calculateEstimate(choice.inputs) };
}

describe('every foundation source is handled', () => {
  it('has a line, a cost name and a switch state for each source', () => {
    const { fitted, r } = build({ floors: 6, units: 2, unitArea: 1200, plotKatha: 5 });
    for (const s of FOUNDATION_SOURCES) {
      const line = foundationLine(s, 6);
      expect(line.en, s).toMatch(/^Foundation: /);
      expect(line.bn, s).not.toMatch(/[A-Za-z]/);
      expect(costName(r, 'en', s).length, s).toBeGreaterThan(5);
      expect(typeof pilingSwitch(fitted, s).show, s).toBe('boolean');
    }
    expect(costName(r, 'en', 'none')).toContain('Incomplete');
  });

  it('fails loudly on a source that is not handled', () => {
    expect(() => unhandledSource('mystery' as never)).toThrow('Unhandled foundation source: mystery');
  });
});

describe('why the substation and the fire system are counted', () => {
  it('on "Automatic" from 6 floors, and on "Yes"', () => {
    const auto = build({ floors: 8, units: 2, unitArea: 1200, plotKatha: 10, withSubstation: 'auto', withFire: 'auto' });
    const row = (r: ReturnType<typeof calculateEstimate>, id: string) => r.cost.works.rows.find((w) => w.id === id);
    expect(row(auto.r, 'substation')?.basis?.en).toContain('"Electric substation" is on "Automatic": a building of 8 floors');
    expect(row(auto.r, 'fire')?.basis?.en).toContain('"Fire fighting system" is on "Automatic"');
    const yes = build({ floors: 3, units: 2, unitArea: 1200, plotKatha: 5, withSubstation: 'yes', withFire: 'yes' });
    expect(row(yes.r, 'substation')?.basis?.en).toBe('Counted because "Electric substation" is set to "Yes".');
    expect(row(yes.r, 'fire')?.basis?.en).toBe('Counted because "Fire fighting system" is set to "Yes".');
    for (const w of [...auto.r.cost.works.rows, ...yes.r.cost.works.rows]) if (w.basis) expect(w.basis.bn).not.toMatch(/[A-Za-z]/);
  });
});

describe('piles below the sample soil readings', () => {
  it('always carry the warning, on the page, in the PDF and in the exported rows', () => {
    let deep = 0;
    for (const floors of [8, 10, 12, 15, 20, 25]) {
      for (const units of [1, 2]) {
        // Piling on "Automatic" (off by default since the combined round, 2026-12-21).
        const { choice, r } = build({ floors, units, unitArea: 1200, plotKatha: 10, withPiling: 'auto' });
        const i = choice.inputs;
        if (choice.source !== 'assumedPiles' || !(Number(i.pileLength) > SAMPLE_DEPTH + 0.05)) continue;
        deep += 1;
        const note = deepPileNote(i);
        expect(note, `${floors} floors`).not.toBeNull();
        expect(note!.en).toContain('soil report needed below 27.4 m');
        expect(resultRows('x', r, i, 'en', false).flat().join(' ')).toContain('soil report needed below 27.4 m');
      }
    }
    // The grid must have reached piles that deep, or the test proves nothing.
    expect(deep).toBeGreaterThan(0);
  });
});
