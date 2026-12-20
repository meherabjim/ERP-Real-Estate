/**
 * The printed estimate (EstimateReport) holds every part, in Bangla and in English: a 2-floor building on footings with
 * a soil report, a 10-floor building on piles from a soil report, and a building with no soil report. The payment rows
 * add up to the total, and the timeline to the working days.
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import type { Backend } from '../src/backend/types';
import EstimateReport from '../src/components/EstimateReport';
import { AppProvider } from '../src/context/App';
import { calculateEstimate, type Inputs } from '../src/estimator/calc';
import { chooseFoundation, forFoundation, PILE_CHOICES, planFromReport } from '../src/estimator/design';
import { FIELDS } from '../src/estimator/fields';
import { paymentPlan, timeline } from '../src/estimator/reportParts';
import { fitSpace } from '../src/estimator/space';
import type { Capacity } from '../src/estimator/strict';
import { OLD_SCOPE } from './helpers';

const SECTIONS = ['summary', 'soil', 'design-basis', 'foundation', 'structure', 'quantities', 'rod-by-dia', 'boq', 'cost',
  'timeline', 'payment', 'owner-guide', 'checks', 'values', 'disclaimer', 'signatures'];

const base: Inputs = {
  ...Object.fromEntries(FIELDS.map((f) => [f.key, f.value])), rateBoredPile: 1800, ...OLD_SCOPE,
  withFinishes: true, withTiles: true, withElectrical: true, withWater: true, withBoundary: true, landUnit: 'katha',
};
const cap = (strict: number): Capacity => ({ complete: true, boreholes: 3, missing: [], strict_kn: strict, design_kn: strict, fs_used: 3, fs_stated: 3, load_tested: false,
  from_spt: true, spt_usual_kn: strict * 1.1, spt_bnbc_kn: strict, lowest_borehole: 'BH-2' });

/** The estimate as the page makes it: rooms fitted, then the foundation. */
function build(floors: number, units: number, unitArea: number, plotKatha: number, report: boolean) {
  const fitted = fitSpace({ ...base, floors, units, unitArea, plotKatha, withLift: floors >= 6 ? 'yes' : 'no' }, false);
  const plan = report && floors > 5 ? planFromReport(forFoundation(fitted), PILE_CHOICES.map((c) => ({ ...c, capacity: cap(c.pileDia * c.pileLength * 22) }))) : null;
  const choice = chooseFoundation(fitted, { plan, soil: null, report });
  return { choice, inputs: choice.inputs, r: calculateEstimate(choice.inputs) };
}

const backend = { mode: 'demo', viewing: false } as unknown as Backend;
function render(lang: 'bn' | 'en', b: ReturnType<typeof build>, report: boolean) {
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => (k === 'erp:lang' ? lang : null), setItem: () => {} };
  return renderToStaticMarkup(
    <MemoryRouter>
      <AppProvider backend={backend}>
        <EstimateReport
          title="Test" refNo="E-1" project="" valid inputs={b.inputs} result={b.r}
          soil={report ? 'Soil report R-1' : ''} capacity={report && b.inputs.pileCount > 0 ? cap(400) : null}
          soilInfo={report ? { boreholes: 3, water: 2.1, bearingTop: 15.2, weakest: 'BH-2' } : null}
          why={[b.choice.why.bn, b.choice.why.en]} warn={b.choice.warn ? [b.choice.warn.bn, b.choice.warn.en] : null} address="Test road"
          rates={[{ key: 'rateCement', name: 'Cement', unit: '৳/bag', date: '2026-12-01' }]}
          guide={{ perPileKn: b.choice.plan?.perPileKn ?? null, fromReport: report, soil: null }}
        />
      </AppProvider>
    </MemoryRouter>,
  );
}
afterEach(() => { delete (globalThis as { localStorage?: unknown }).localStorage; });

const numbers = (html: string, attr: string) => [...html.matchAll(new RegExp(`${attr}="(-?[0-9.]+)"`, 'g'))].map((m) => Number(m[1]));

describe('the printed estimate', () => {
  const cases = [
    { name: '2 floors on footings, with a soil report', b: build(2, 2, 1100, 4, true), report: true, kind: ['footing', 'raft'] },
    { name: '10 floors on piles from a soil report', b: build(10, 2, 1500, 5, true), report: true, kind: ['report'] },
    { name: 'no soil report', b: build(10, 2, 1500, 5, false), report: false, kind: ['assumedPiles'] },
  ];
  for (const c of cases) {
    it(`has every section, in Bangla and English: ${c.name}`, () => {
      expect(c.kind).toContain(c.b.choice.source);
      const en = render('en', c.b, c.report);
      const bn = render('bn', c.b, c.report);
      for (const id of SECTIONS) {
        expect(en, id).toContain(`data-section="${id}"`);
        expect(bn, id).toContain(`data-section="${id}"`);
      }
      // English and Bangla both render.
      expect(en).toContain('Payment schedule');
      expect(en).toContain('Owner’s guide');
      expect(en).toContain('BNBC 2020 Part 6');
      expect(bn).toContain('কখন কত টাকা লাগবে');
      expect(bn).toContain('মালিকের জন্য নির্দেশিকা');
      expect(bn).not.toContain('Payment schedule');
      // The payment rows add up to the total, within 1 taka; the phases to the working days.
      const total = numbers(en, 'data-payment-total')[0];
      expect(Math.abs(numbers(en, 'data-payment').reduce((a, b) => a + b, 0) - c.b.r.cost.total)).toBeLessThanOrEqual(1);
      expect(Math.abs(total - c.b.r.cost.total)).toBeLessThanOrEqual(1);
      // Owner, 21 Dec 2026 (full round, item 7): each step shows its own days of work, as in the work-days table (the
      // steps overlap, so they add up to more than start to finish); the plumbing and electrical step is half the tiles.
      const work = c.b.r.labour.rows.reduce((a, x) => a + x.days, 0) + Math.round((c.b.r.labour.rows.find((x) => x.task === 'tile')?.days ?? 0) / 2);
      expect(numbers(en, 'data-days').reduce((a, b) => a + b, 0)).toBe(work);
      // 2026-12-20: the building-only cost per sq ft, and the foundation's warning as the page shows it.
      expect(en).toContain('Building only, per sq ft');
      if (c.b.choice.warn) expect(en).toContain('data-foundation-warn');
      if (!c.report) expect(en).toContain('assumed soil, not for construction');
      else expect(en).toContain('Soil report R-1');
    });
  }

  it('splits the money and the time the same way outside the page', () => {
    for (const c of cases) {
      const pay = paymentPlan(c.b.inputs, c.b.r);
      expect(Math.abs(pay.reduce((a, x) => a + x.total, 0) - c.b.r.cost.total)).toBeLessThanOrEqual(1);
      for (const x of pay) expect(x.materials + x.other).toBe(x.total);
      expect(pay[0].id === 'fees' || pay[0].id === 'piling' || pay[0].id === 'foundation').toBe(true);
      // 21 Dec 2026 (item 7): the last step ends at start to finish, give or take the rounding of a day.
      expect(Math.abs(Math.max(...timeline(c.b.inputs, c.b.r).map((x) => x.end)) - c.b.r.labour.elapsedDays)).toBeLessThanOrEqual(1);
    }
  });
});
