/**
 * A made-up soil report for the tests. Its numbers follow the estimate plan's worked example (15.1): water 1.07–2.29 m
 * in the logs but 3.05 m on the summary page; soft clayey silt on top (N 1–5 at 1.5 m); firm from 4.6–6.1 m; sand from
 * 7.6 m; N 30 or more from 13.7 m, but only from 18.3 m in the weakest borehole. No real report or name is in here.
 */
import type { Borehole, SoilDoc, SoilType } from '../src/soil/model';

export const DEPTHS = [1.5, 3.0, 4.6, 6.1, 7.6, 9.1, 10.7, 12.2, 13.7, 15.2, 16.8, 18.3, 19.8, 21.3];
const soilAt = (n: number): SoilType => (n === 0 ? 'clay' : n < 4 ? 'silt' : 'sand');
export const hole = (code: string, water: number | null, ns: number[], labs: Borehole['labs'] = []): Borehole => ({
  code, total_depth_m: 21.5, groundwater_m: water, layers: [], labs, capacities: [],
  spt: ns.map((n, k) => ({ depth_m: DEPTHS[k], soil: soilAt(k), n_field: n, n60: null, n_corrected: null })),
});
export const report = (boreholes: Borehole[], water: number | null = 3.05): SoilDoc => ({
  project_id: null, site_name: 'Test site', title: 'Test report', consultant: '', engineer_name: '', license_no: '', report_date: null,
  storeys: null, groundwater_m: water, fs_used: 3, fs_clay: null, fs_sand: null, boreholes, conclusions: [],
});
export const DOC = report([
  hole('BH-1', 1.52, [2, 4, 8, 10, 17, 20, 22, 26, 31, 34, 36, 40, 42, 45]),
  hole('BH-2', 2.29, [5, 7, 9, 11, 18, 21, 24, 27, 32, 35, 38, 41, 44, 47]),
  hole('BH-3', 1.68, [1, 3, 6, 9, 17, 19, 21, 24, 27, 28, 29, 41, 43, 46]),
  hole('BH-4', 1.07, [3, 3, 8, 10, 18, 20, 23, 25, 30, 33, 35, 38, 40, 44]),
  hole('BH-5', 1.98, [4, 6, 8, 12, 19, 22, 25, 28, 31, 34, 37, 40, 43, 46]),
]);

/** The report's own recommendation in the example: 65 ft (19.8 m) bored piles. */
export const DOC_WITH_CONCLUSION: SoilDoc = { ...DOC, conclusions: [{ pile_type: 'bored', diameter_m: 0.508, depth_m: 19.812, value: 65, unit: 'short_ton' }] };
