import { sptTooHigh } from './sptCheck';

/** Soil report data, unit conversions and automatic checks. Lengths are in metres. */
export type Pair = [string, string];
export type ForceUnit = 'kN' | 'metric_tonne' | 'short_ton';
export type SoilType = 'clay' | 'silt' | 'sand';
export type LabType = 'ucs' | 'consolidation' | 'direct_shear' | 'grain_size' | 'atterberg';

/** kN in one unit. "ton" alone is not a unit here, because it can mean either of the last two. */
export const KN: Record<ForceUnit, number> = { kN: 1, metric_tonne: 9.81, short_ton: 8.896443 };
export const FEET = 0.3048;
export const INCH = 0.0254;
export const PSI_TO_KPA = 6.894757;
/** Converts feet to metres, to the nearest millimetre. */
export const feet = (ft: number) => Math.round(ft * FEET * 1000) / 1000;

export interface Layer { soil: string; soil_en?: string; thickness_m: number }
export interface Spt { depth_m: number; soil: SoilType; n_field: number; n60: number | null; n_corrected: number | null }
export interface Lab { test_type: LabType; source: 'sheet' | 'summary'; sample_no: string; depth_m: number; results: Record<string, number> }
export interface PileValue { pile_type: 'bored' | 'precast'; diameter_m: number; depth_m: number; value: number; unit: ForceUnit }
export interface PileRow extends PileValue { skin: number | null; base: number | null; weight: number | null }
export interface Borehole {
  code: string; total_depth_m: number; groundwater_m: number | null; layers: Layer[]; spt: Spt[]; labs: Lab[]; capacities: PileRow[];
}
export interface SoilDoc {
  project_id: string | null; site_name: string; title: string; consultant: string; engineer_name: string; license_no: string; report_date: string | null;
  storeys: number | null; groundwater_m: number | null; fs_used: number | null; fs_clay: number | null; fs_sand: number | null;
  boreholes: Borehole[]; conclusions: PileValue[];
}
export interface SoilReport extends Omit<SoilDoc, 'boreholes' | 'conclusions'> {
  id: string; ref_no: string; title_en: string; created_by: string; signature_status: 'unsigned' | 'signed'; checked_at: string | null; check_note: string;
  revision: number; archived: boolean; updated_at: string;
  /** False when the admin keeps a project's report private. Users see a report only when it is shown and its project is published. */
  shown?: boolean;
  /** The plot read from the report's location sketch when it was added (soilSketch.ts); null if none. */
  plot_sketch?: import('./soilSketch').PlotReading | null;
  /** The share of the pile capacity to use without a pile load test, when the report says so (design round 4B). */
  untested_share?: number | null;
}
export interface LoadTest {
  id: string; report_id: string; pile_type: 'bored' | 'precast'; diameter_m: number; length_m: number; test_load_kn: number;
  passed: boolean; test_date: string; engineer_name: string; license_no: string;
}
export interface Question { id: string; question: string; question_en: string; answer: string | null; answer_en: string; answered_at: string | null }

export interface Finding { id: string; level: 'serious' | 'check'; text: Pair }

const near = (a: number, b: number, tolerance: number) => Math.abs(a - b) <= tolerance;

/**
 * Looks for missing details and values that disagree. It finds problems to ask the engineer
 * about. A report with no findings can still be wrong.
 */
export function checkReport(doc: SoilDoc): Finding[] {
  const out: Finding[] = [];
  // The same problem can appear on the test sheet and the summary, but it is listed once.
  const add = (id: string, level: Finding['level'], bn: string, en: string) => {
    if (!out.some((f) => f.id === id)) out.push({ id, level, text: [bn, en] });
  };
  const holes = doc.boreholes;
  const list = (codes: string[]) => [...new Set(codes)].join(', ');
  const m = (x: number) => Number(x.toFixed(2));

  if (!doc.engineer_name || !doc.license_no || !doc.report_date) {
    add('signature', 'serious', 'প্রকৌশলীর নাম, লাইসেন্স নম্বর বা রিপোর্টের পুরো তারিখ নেই।', 'The engineer’s name, licence number or the full report date is missing.');
  }
  if (!holes.length) add('no-holes', 'serious', 'কোনো বোরহোলের তথ্য নেই।', 'There is no borehole data.');
  if (doc.fs_used === null || doc.fs_clay === null || doc.fs_sand === null) {
    add('fs-missing', 'serious', 'নিরাপত্তা গুণক দেওয়া হয়নি।', 'The safety factors are missing.');
  } else if (Math.max(doc.fs_sand, doc.fs_clay) > doc.fs_used) {
    add('fs', 'serious',
      `রিপোর্টে নিরাপত্তা গুণক কাদায় ${doc.fs_clay} ও বালিতে ${doc.fs_sand} লেখা, কিন্তু টেবিলে ${doc.fs_used} ধরা হয়েছে।`,
      `The report states safety factors of ${doc.fs_clay} for clay and ${doc.fs_sand} for sand, but the tables use ${doc.fs_used}.`);
  }

  // Borehole logs
  const badLayers = holes.filter((h) => h.layers.length && !near(h.layers.reduce((a, l) => a + l.thickness_m, 0), h.total_depth_m, 0.15));
  if (badLayers.length) {
    add('layers', 'check',
      `মাটির স্তরের পুরুত্বের যোগফল বোরিংয়ের গভীরতার সাথে মেলে না: ${list(badLayers.map((h) => h.code))}।`,
      `The layer thicknesses do not add up to the boring depth: ${list(badLayers.map((h) => h.code))}.`);
  }
  const water = holes.filter((h) => doc.groundwater_m !== null && h.groundwater_m !== null && !near(h.groundwater_m, doc.groundwater_m, 0.1));
  if (water.length) {
    add('water', 'check',
      `সারাংশে পানির স্তর ${m(doc.groundwater_m!)} মিটার, কিন্তু লগে আলাদা: ${water.map((h) => `${h.code} (${m(h.groundwater_m!)})`).join(', ')}।`,
      `The summary gives the water level as ${m(doc.groundwater_m!)} m, but the logs differ: ${water.map((h) => `${h.code} (${m(h.groundwater_m!)})`).join(', ')}.`);
  }
  const corrected = holes.flatMap((h) => h.spt).filter((s) => s.n60 !== null && s.n_corrected !== null);
  if (corrected.length >= 10 && corrected.every((s) => s.n60 === s.n_corrected)) {
    add('overburden', 'serious',
      'সব গভীরতায় সংশোধিত SPT মান আগের মানের সমান। মাটির চাপের জন্য সংশোধন করা হয়েছে কি না, প্রকৌশলীকে জিজ্ঞেস করুন।',
      'The corrected SPT value is the same as the uncorrected one at every depth. Ask the engineer if the overburden correction was made.');
  }
  // The same field value should always get the same energy correction at a similar depth.
  const uneven = corrected.some((a) => a.n_field > 0 && a.n60 === a.n_field)
    && corrected.some((a) => a.n_field > 0 && a.n60! < a.n_field * 0.8);
  if (uneven) {
    add('energy', 'check',
      'ছোট SPT মান কমানো হয়নি, কিন্তু বড় মান প্রায় 25% কমানো হয়েছে। হাতুড়ির শক্তির সংশোধন কীভাবে করা হয়েছে, জেনে নিন।',
      'Small SPT values were not reduced, but larger ones were reduced by about 25%. Ask how the hammer energy correction was made.');
  }
  const raised = holes.flatMap((h) => h.spt.filter((s) => s.n60 !== null && s.n60 > s.n_field)
    .map((s) => `${h.code}, ${m(s.depth_m)}: ${s.n_field} → ${s.n60}`));
  if (raised.length) {
    add('raised', 'serious',
      `সংশোধিত SPT মান মাঠের মানের চেয়ে বেশি (বোরহোল, মিটার: মাঠের মান → সংশোধিত): ${raised.join('; ')}। এতে পাইলের ক্ষমতা বেশি দেখাতে পারে।`,
      `The corrected SPT value is higher than the field value (borehole, m: field → corrected): ${raised.join('; ')}. This can overstate pile capacity.`);
  }
  const corrections = new Map<number, Set<number>>();
  for (const s of corrected) corrections.set(s.n_field, (corrections.get(s.n_field) ?? new Set()).add(s.n60!));
  const mixed = [...corrections].filter(([, v]) => v.size > 1).map(([n, v]) => `${n} → ${[...v].sort((a, b) => a - b).join(' / ')}`);
  if (mixed.length) {
    add('mixed-n60', 'check',
      `একই মাঠের SPT মান থেকে আলাদা সংশোধিত মান এসেছে: ${mixed.join('; ')}। কারণ জেনে নিন।`,
      `The same field SPT value gives different corrected values: ${mixed.join('; ')}. Ask why.`);
  }
  const noN60 = holes.flatMap((h) => (h.spt.some((s) => s.n60 !== null) ? h.spt.filter((s) => s.n60 === null).map((s) => `${h.code} (${m(s.depth_m)})`) : []));
  if (noN60.length) {
    add('no-n60', 'check',
      `লগে SPT মান আছে, কিন্তু হিসাবের টেবিলে নেই (মিটার): ${noN60.join(', ')}।`,
      `The log has an SPT value that the calculation table leaves out (m): ${noN60.join(', ')}.`);
  }
  const capped = holes.filter((h) => h.spt.filter((s) => s.n_field === 50).length >= 5);
  if (capped.length) {
    add('refusal', 'check',
      `অনেক গভীরতায় SPT মান ঠিক 50। কত আঘাতে কতটুকু ঢুকেছে, সেই রেকর্ড চাইতে হবে: ${list(capped.map((h) => h.code))}।`,
      `The SPT value is exactly 50 at many depths. Ask for the recorded blows and penetration: ${list(capped.map((h) => h.code))}.`);
  }

  // Laboratory tests
  for (const h of holes) {
    for (const lab of h.labs) {
      if (lab.depth_m > h.total_depth_m + 0.1) {
        add(`deep-${h.code}-${lab.depth_m}`, 'serious',
          `${h.code} মাত্র ${m(h.total_depth_m)} মিটার গভীর, কিন্তু ${m(lab.depth_m)} মিটারের নমুনার পরীক্ষার ফল আছে। এটি সম্ভব নয়।`,
          `${h.code} is only ${m(h.total_depth_m)} m deep, but there are results for a sample from ${m(lab.depth_m)} m. This is not possible.`);
      }
      if (lab.test_type === 'ucs' && lab.results.qu_kpa === undefined) {
        add(`no-strength-${h.code}-${lab.depth_m}`, 'check',
          `${h.code}, ${m(lab.depth_m)} মিটার: চাপশক্তি পরীক্ষার (UCS) নমুনা আছে, কিন্তু চাপশক্তির ফল নেই।`,
          `${h.code}, ${m(lab.depth_m)} m: there is an unconfined compression (UCS) sample, but no strength result.`);
      }
      if (lab.test_type === 'grain_size') {
        const { sand_pct: sand = 0, silt_pct: silt = 0, clay_pct: clay = 0 } = lab.results;
        if (!near(sand + silt + clay, 100, 0.5)) {
          add(`grain-${h.code}-${lab.depth_m}`, Math.abs(sand + silt + clay - 100) > 2 ? 'serious' : 'check',
            `${h.code}, ${m(lab.depth_m)} মিটার: বালি, পলি ও কাদার যোগফল 100% নয়, ${m(sand + silt + clay)}%।`,
            `${h.code}, ${m(lab.depth_m)} m: sand, silt and clay add up to ${m(sand + silt + clay)}%, not 100%.`);
        }
        const spt = h.spt.find((s) => near(s.depth_m, lab.depth_m, 0.1));
        if (spt?.soil === 'sand' && silt + clay > 50) {
          add(`soil-${h.code}-${lab.depth_m}`, 'serious',
            `${h.code}, ${m(lab.depth_m)} মিটার: পাইলের হিসাবে বালি ধরা হয়েছে, কিন্তু ল্যাবে পলি ও কাদা মিলে ${silt + clay}%, বালি ${sand}%।`,
            `${h.code}, ${m(lab.depth_m)} m: the pile calculation uses sand, but the lab found ${silt + clay}% silt and clay and ${sand}% sand.`);
        }
      }
      // Samples are numbered by depth: D-1 at 5 ft, D-2 at 10 ft, and so on.
      const number = /^D-(\d+)$/.exec(lab.sample_no)?.[1];
      if (number) {
        const rank = [...h.spt].sort((a, b) => a.depth_m - b.depth_m).findIndex((s) => near(s.depth_m, lab.depth_m, 0.1)) + 1;
        if (rank > 0 && rank !== Number(number)) {
          add(`sample-${h.code}-${lab.test_type}-${lab.depth_m}`, 'check',
            `${h.code}, ${m(lab.depth_m)} মিটার: নমুনার নম্বর ${lab.sample_no} লেখা, কিন্তু লগ অনুযায়ী D-${rank} হওয়ার কথা।`,
            `${h.code}, ${m(lab.depth_m)} m: the sample is marked ${lab.sample_no}, but by the log it should be D-${rank}.`);
        }
      }
      if (lab.source !== 'sheet') continue;
      const twin = h.labs.find((x) => x.source === 'summary' && x.test_type === lab.test_type && near(x.depth_m, lab.depth_m, 0.05));
      const different = twin ? Object.keys(lab.results).filter((k) => twin.results[k] !== undefined && !near(lab.results[k], twin.results[k], 0.05)) : [];
      if (twin && different.length) {
        const show = (r: Record<string, number>) => different.map((k) => m(r[k])).join(', ');
        const [bnName, enName] = LAB_TYPES[lab.test_type].name;
        const strength = different.includes('qu_kpa');
        add(`twin-${h.code}-${lab.test_type}-${lab.depth_m}`, strength ? 'serious' : 'check',
          `${h.code}, ${bnName}, ${m(lab.depth_m)} মিটার: দুই জায়গায় দুই রকম ফল (${different.map((k) => LAB_FIELDS[k].name[0]).join(', ')}): পরীক্ষার পাতায় ${show(lab.results)}, সারাংশে ${show(twin.results)}।`,
          `${h.code}, ${enName}, ${m(lab.depth_m)} m: two different results (${different.map((k) => LAB_FIELDS[k].name[1]).join(', ')}): ${show(lab.results)} on the test sheet, ${show(twin.results)} in the summary.`);
      }
    }
  }
  // Two samples from different boreholes should not give exactly the same numbers.
  const strengths = holes.flatMap((h) => h.labs.filter((l) => l.test_type === 'ucs' && l.source === 'sheet').map((l) => ({ code: h.code, key: JSON.stringify(Object.entries(l.results).sort()) })));
  const copied = strengths.filter((a) => strengths.some((b) => b.code !== a.code && b.key === a.key));
  if (copied.length) {
    add('copied', 'serious',
      `আলাদা বোরহোলের চাপশক্তি পরীক্ষার (UCS) ফল হুবহু এক। ভুল করে কপি হয়েছে কি না দেখুন: ${list(copied.map((x) => x.code))}।`,
      `Unconfined compression (UCS) results from different boreholes are exactly the same. They may have been copied by mistake: ${list(copied.map((x) => x.code))}.`);
  }

  // Pile capacity tables
  const wrong: string[] = [];
  for (const h of holes) {
    for (const c of h.capacities) {
      if (c.skin === null || c.base === null || c.weight === null || doc.fs_used === null) continue;
      if (!near((c.skin + c.base - c.weight) / doc.fs_used, c.value, 0.02)) wrong.push(h.code);
    }
  }
  if (wrong.length) {
    add('capacity-sum', 'serious',
      `পাইলের ক্ষমতার টেবিলে যোগ-বিয়োগ মেলে না: ${list(wrong)}।`, `The pile capacity tables do not add up: ${list(wrong)}.`);
  }
  // A second opinion from the SPT values (sptCheck.ts): a value far above it is worth asking about.
  const high = sptTooHigh(holes, doc.fs_used);
  if (high.length) {
    const show = (unit: string) => high.slice(0, 3).map((x) => `${x.code}, ${m(x.diameterM)} × ${m(x.depthM)} ${unit}: ${Math.round(x.reportKn)} / ${Math.round(x.ownKn)}`).join('; ');
    add('spt-check', 'check',
      `SPT মান থেকে আলাদা করে হিসাব করলে কিছু পাইলের চূড়ান্ত ক্ষমতা রিপোর্টের চেয়ে অনেক কম আসে (বোরহোল, পাইলের ব্যাস × গভীরতা: রিপোর্ট / আলাদা হিসাব, কিলোনিউটন): ${show('মিটার')}। কোন পদ্ধতিতে হিসাব হয়েছে, প্রকৌশলীকে জিজ্ঞেস করুন।`,
      `Worked out again from the SPT values, some piles carry much less than the report says (borehole, pile width × depth: report / second opinion, kN): ${show('m')}. Ask the engineer which method was used.`);
  }
  for (const c of doc.conclusions) {
    const same = (x: PileValue) => x.pile_type === c.pile_type && near(x.diameter_m, c.diameter_m, 0.005) && near(x.depth_m, c.depth_m, 0.05);
    const values = holes.flatMap((h) => h.capacities.filter(same).map((x) => ({ code: h.code, kn: x.value * KN[x.unit] })));
    const lowest = values.sort((a, b) => a.kn - b.kn)[0];
    const kn = c.value * KN[c.unit];
    if (lowest && kn > lowest.kn) {
      add(`conclusion-${c.pile_type}-${c.diameter_m}-${c.depth_m}`, 'serious',
        `${c.diameter_m} মিটার পাইল: রিপোর্টের সিদ্ধান্ত (${m(kn)} কিলোনিউটন) সবচেয়ে কম বোরহোল ${lowest.code}-এর মানের (${m(lowest.kn)}) চেয়ে বেশি।`,
        `${c.diameter_m} m pile: the conclusion (${m(kn)} kN) is above the lowest borehole, ${lowest.code} (${m(lowest.kn)}).`);
    }
  }
  return out.sort((a, b) => Number(a.level === 'check') - Number(b.level === 'check'));
}

/* Names and units used on screen ------------------------------------------------------------ */

export const UNIT_NAMES: Record<ForceUnit, Pair> = {
  kN: ['কিলোনিউটন', 'kN'],
  metric_tonne: ['মেট্রিক টন (1,000 কেজি = 9.81 কিলোনিউটন)', 'Metric tonne (1,000 kg = 9.81 kN)'],
  short_ton: ['শর্ট টন (2,000 পাউন্ড = 8.896 কিলোনিউটন)', 'Short ton (2,000 lb = 8.896 kN)'],
};
export const SOIL_NAMES: Record<SoilType, Pair> = { clay: ['কাদা', 'Clay'], silt: ['পলি', 'Silt'], sand: ['বালি', 'Sand'] };
export const PILE_NAMES: Record<'bored' | 'precast', Pair> = { bored: ['বোরড', 'Bored'], precast: ['প্রিকাস্ট', 'Precast'] };
export const SOURCE_NAMES: Record<'sheet' | 'summary', Pair> = { sheet: ['পরীক্ষার পাতা', 'Test sheet'], summary: ['সারাংশের পাতা', 'Summary page'] };

/** `unit` is the unit results are stored in. */
export const LAB_FIELDS: Record<string, { name: Pair; unit: Pair }> = {
  qu_kpa: { name: ['চাপশক্তি', 'Strength'], unit: ['কিলোপ্যাসকেল', 'kPa'] },
  strain_pct: { name: ['ভাঙার সময় সংকোচন', 'Strain at failure'], unit: ['%', '%'] },
  moisture_pct: { name: ['আর্দ্রতা', 'Moisture'], unit: ['%', '%'] },
  dry_unit_weight: { name: ['শুকনো একক ওজন', 'Dry unit weight'], unit: ['কিলোনিউটন/ঘনমিটার', 'kN/m³'] },
  cc: { name: ['সংকোচন সূচক', 'Compression index'], unit: ['', ''] },
  e0: { name: ['শুরুর ফাঁকার অনুপাত', 'Initial void ratio'], unit: ['', ''] },
  phi_deg: { name: ['ঘর্ষণ কোণ', 'Friction angle'], unit: ['°', '°'] },
  cohesion_kpa: { name: ['আসঞ্জন', 'Cohesion'], unit: ['কিলোপ্যাসকেল', 'kPa'] },
  sand_pct: { name: ['বালি', 'Sand'], unit: ['%', '%'] },
  silt_pct: { name: ['পলি', 'Silt'], unit: ['%', '%'] },
  clay_pct: { name: ['কাদা', 'Clay'], unit: ['%', '%'] },
  ll_pct: { name: ['তরল সীমা', 'Liquid limit'], unit: ['%', '%'] },
  pi_pct: { name: ['নমনীয়তা সূচক', 'Plasticity index'], unit: ['%', '%'] },
};
export const LAB_TYPES: Record<LabType, { name: Pair; fields: string[] }> = {
  ucs: { name: ['চাপশক্তি পরীক্ষা (UCS)', 'Unconfined compression (UCS)'], fields: ['qu_kpa', 'strain_pct', 'moisture_pct', 'dry_unit_weight'] },
  consolidation: { name: ['কনসোলিডেশন', 'Consolidation'], fields: ['cc', 'e0', 'moisture_pct'] },
  direct_shear: { name: ['ডাইরেক্ট শিয়ার', 'Direct shear'], fields: ['phi_deg', 'cohesion_kpa'] },
  grain_size: { name: ['কণার আকার', 'Grain size'], fields: ['sand_pct', 'silt_pct', 'clay_pct'] },
  atterberg: { name: ['অ্যাটারবার্গ সীমা', 'Atterberg limits'], fields: ['ll_pct', 'pi_pct', 'moisture_pct'] },
};
