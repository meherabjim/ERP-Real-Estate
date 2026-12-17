/**
 * What a soil report should tell the design (section 15 of the estimate plan): the water level to design with, the
 * bearing capacity at a depth, the layer the piles must reach, the pile lengths worth trying, and the points to warn
 * about. Pure functions on the report's data, so they can be tested without the database.
 *
 * Rules [VERIFY all with the engineer]:
 * - Water: the shallowest level of all the boreholes and the report's summary page.
 * - Bearing at a depth: the weakest borehole, from the readings from that depth to 1.5 m below it (or the first one
 *   below). Sand 10 × N kN/m², clay and silt the clay factor × N (6 unless the engineer changes it), the same rules
 *   as footings use (estimator/design.ts SHALLOW). Where a strength test (UCS) of clay is near the reading, its value
 *   is worked out too: the clay's strength is half of qu, the soil carries 5.14 times that, with a safety factor of 3.
 *   The lower of the two is used [DECIDE: the safer one].
 * - Bearing layer: the shallowest depth from which every reading stays at N 30 or more, in every borehole; the
 *   weakest borehole decides. The pile tip goes 1.5 m into it (the owner's decision after step 9), and the report's
 *   own recommended length is always tried too.
 * - Deeper footings: from the readings below 1.5 m down to firm ground (the deepest borehole's firmFrom), each depth
 *   with its bearing (bearingAt) and whether soft ground (N below 4) is within 3 m under it.
 * - N is the N60 where the report gives it, else the field N, as for footings.
 */
import { extraPileChoices, PILE_CHOICES, SHALLOW, type PileChoice } from '../estimator/design';
import { clayShareOfHoles } from '../estimator/assumedSoil';
import { FOOTING } from '../estimator/piling';
import type { Borehole, Pair, SoilDoc, Spt } from './model';
import { firmFrom, looseUnderWater } from './summary';

const e = 1e-9;
const nOf = (s: Spt) => s.n60 ?? s.n_field;
const m = (x: number) => String(Number(x.toFixed(2)));

/** How deep below a depth the readings count for the bearing there, in metres. */
export const BEARING_BELOW = 1.5;
/** How near a strength test (UCS) must be to a reading to be used with it, in metres. */
export const UCS_NEAR = 0.75;
/** qu → the soil's allowed pressure: half of qu is the clay's strength, × 5.14, ÷ a safety factor of 3. */
export const UCS_FACTOR = 5.14 / 2 / 3;
/** The pile bearing layer: N at least this, and the tip this far into it. */
export const BEARING_LAYER = { minN: 30, into: 1.5 };
/** A summary water level this far from the shallowest log is pointed out. */
export const WATER_GAP = 0.5;
/** Boreholes whose bearing layers start this far apart are pointed out. */
export const SPREAD = 3;

/** The water level to design with: the shallowest of all the boreholes and the summary page. */
export interface DesignWater {
  depth: number;
  /** The borehole it comes from, or null when it is the summary page's. */
  borehole: string | null;
  /** The shallowest and deepest levels in the logs, and the summary page's level. */
  logs: [number, number] | null; stated: number | null;
  /** True when the summary page and the shallowest log differ by more than WATER_GAP. */
  differs: boolean;
}

export function designWater(doc: Pick<SoilDoc, 'groundwater_m' | 'boreholes'>): DesignWater | null {
  const logs = doc.boreholes.filter((h) => h.groundwater_m !== null && Number.isFinite(h.groundwater_m)).map((h) => ({ code: h.code, depth: h.groundwater_m as number }));
  const stated = doc.groundwater_m !== null && Number.isFinite(doc.groundwater_m) ? doc.groundwater_m : null;
  if (!logs.length && stated === null) return null;
  const low = logs.length ? logs.reduce((a, b) => (b.depth < a.depth ? b : a)) : null;
  const range: [number, number] | null = logs.length ? [low!.depth, Math.max(...logs.map((l) => l.depth))] : null;
  const fromLog = low !== null && (stated === null || low.depth <= stated);
  return {
    depth: fromLog ? low!.depth : stated!, borehole: fromLog ? low!.code : null, logs: range, stated,
    differs: low !== null && stated !== null && Math.abs(stated - low.depth) > WATER_GAP + e,
  };
}

/** The bearing capacity at a depth, from the weakest borehole, and how it was worked out. */
export interface Bearing {
  bearing: number; borehole: string; depth: number; soil: string; n: number;
  /** 'spt': factor × N; 'ucs': from a strength test of the clay. */
  method: 'spt' | 'ucs'; factor: number; qu: number | null;
}

function holeBearing(h: Borehole, depth: number, clay: number): Bearing | null {
  const below = h.spt.filter((s) => s.depth_m >= depth - e).sort((a, b) => a.depth_m - b.depth_m);
  const near = below.filter((s) => s.depth_m <= depth + BEARING_BELOW + e);
  let low: Bearing | null = null;
  for (const s of near.length ? near : below.slice(0, 1)) {
    const n = nOf(s);
    const factor = s.soil === 'sand' ? SHALLOW.sand : clay;
    let b: Bearing = { bearing: factor * n, borehole: h.code, depth: s.depth_m, soil: s.soil, n, method: 'spt', factor, qu: null };
    if (s.soil !== 'sand') {
      const tests = (h.labs ?? []).filter((l) => l.test_type === 'ucs' && Number(l.results.qu_kpa) > 0 && Math.abs(l.depth_m - s.depth_m) <= UCS_NEAR + e);
      for (const t of tests) {
        const qu = Number(t.results.qu_kpa);
        if (qu * UCS_FACTOR < b.bearing) b = { ...b, bearing: qu * UCS_FACTOR, method: 'ucs', qu };
      }
    }
    if (!low || b.bearing < low.bearing) low = b;
  }
  return low;
}

/** The bearing capacity at `depth` metres, kN/m², from the weakest borehole. Null without readings there or below. */
export function bearingAt(doc: Pick<SoilDoc, 'boreholes'>, depth: number, clay = SHALLOW.clay): Bearing | null {
  let low: Bearing | null = null;
  for (const h of doc.boreholes) {
    const b = holeBearing(h, depth, clay);
    if (b && (!low || b.bearing < low.bearing)) low = b;
  }
  return low ? { ...low, bearing: Math.floor(low.bearing + e) } : null;
}

/** Where every reading below stays at N `minN` or more, for one borehole. Null if it never does. */
function layerTop(h: Borehole, minN: number): number | null {
  const sorted = [...h.spt].sort((a, b) => a.depth_m - b.depth_m);
  let top: number | null = null;
  for (const s of sorted) {
    if (nOf(s) < minN) top = null;
    else if (top === null) top = s.depth_m;
  }
  return top;
}

/** The pile bearing layer: where it starts in each borehole, the deepest start (the weakest hole), and the pile tip. */
export interface BearingLayer {
  top: number; tip: number; borehole: string;
  /** Each borehole with SPT readings, and where its layer starts (null if it never reaches one). */
  holes: { code: string; top: number | null }[];
}

/** Null when a borehole never reaches the layer, or no borehole has readings. */
export function bearingLayer(doc: Pick<SoilDoc, 'boreholes'>, minN = BEARING_LAYER.minN, into = BEARING_LAYER.into): BearingLayer | null {
  const holes = doc.boreholes.filter((h) => h.spt.length).map((h) => ({ code: h.code, top: layerTop(h, minN) }));
  if (!holes.length || holes.some((h) => h.top === null)) return null;
  const deepest = holes.reduce((a, b) => ((b.top as number) > (a.top as number) ? b : a));
  const top = deepest.top as number;
  return { top, tip: Math.round((top + into) * 100) / 100, borehole: deepest.code, holes };
}

/** The bored pile lengths the report's conclusion recommends, in metres. */
export const recommendedLengths = (doc: Partial<Pick<SoilDoc, 'conclusions'>>) =>
  [...new Set((doc.conclusions ?? []).filter((c) => c.pile_type === 'bored' && c.depth_m > 0).map((c) => Math.round(c.depth_m * 100) / 100))];

/**
 * The pile sizes worth asking the report for: the usual ones (PILE_CHOICES) that reach the pile tip, and every usual
 * width at the length the report's conclusion recommends (a usual length within 5 cm counts as that length). With no
 * bearing layer in the report, or one deeper than every length, all the usual sizes are kept and `reach` says why.
 */
export function pileChoicesFrom(doc: Pick<SoilDoc, 'boreholes'> & Partial<Pick<SoilDoc, 'conclusions'>>, choices: { pileDia: number; pileLength: number }[] = PILE_CHOICES) {
  const layer = bearingLayer(doc);
  const dias = [...new Set(choices.map((c) => c.pileDia))];
  const lengths = [...new Set(choices.map((c) => c.pileLength))];
  const own = recommendedLengths(doc).filter((l) => !lengths.some((x) => Math.abs(x - l) <= 0.05));
  const keep = (base: { pileDia: number; pileLength: number }[]) => [...base, ...dias.flatMap((pileDia) => own.map((pileLength) => ({ pileDia, pileLength })))]
    .sort((a, b) => a.pileDia - b.pileDia || a.pileLength - b.pileLength);
  const near = (c: { pileLength: number }) => recommendedLengths(doc).some((l) => Math.abs(c.pileLength - l) <= 0.05);
  if (!layer) return { choices: keep(choices), layer, reach: 'noLayer' as const };
  const long = choices.filter((c) => c.pileLength >= layer.tip - 0.05 || near(c));
  return long.length ? { choices: keep(long), layer, reach: 'ok' as const } : { choices: keep(choices), layer, reach: 'tooDeep' as const };
}

/**
 * The pile sizes to ask the report for, in the order they are tried (design.ts planFromReport): the usual ones
 * (pileChoicesFrom, stage 0), then 762 mm piles and longer piles down to the deepest reading every borehole reaches
 * (stages 1 and 2), each with the share of its load from clay and silt friction in the report's weakest borehole, the
 * part the group efficiency reduces (1 when it cannot be worked out, the safe side). [VERIFY with the engineer.]
 */
export function reportPileChoices(doc: Pick<SoilDoc, 'boreholes'> & Partial<Pick<SoilDoc, 'conclusions'>>): (Omit<PileChoice, 'capacity'> & { stage: number })[] {
  const holes = doc.boreholes.filter((h) => h.spt.length).map((h) => h.spt.map((x) => [x.depth_m, x.soil, nOf(x)] as [number, string, number]));
  const deepest = holes.length ? Math.min(...holes.map((h) => Math.max(...h.map((x) => x[0])))) : 0;
  const share = (pileDia: number, pileLength: number) => clayShareOfHoles(holes, pileDia, pileLength) ?? 1;
  return [
    ...pileChoicesFrom(doc).choices.map((c) => ({ ...c, stage: 0 })),
    ...extraPileChoices(deepest).map(({ pileDia, pileLength, stage }) => ({ pileDia, pileLength, stage })),
  ].map((c) => ({ ...c, clayShare: share(c.pileDia, c.pileLength) }));
}

/** The pile lengths, in metres, worth asking the report for. */
export const pileLengthsFrom = (doc: Pick<SoilDoc, 'boreholes'> & Partial<Pick<SoilDoc, 'conclusions'>>) =>
  [...new Set(pileChoicesFrom(doc).choices.map((c) => c.pileLength))].sort((a, b) => a - b);

/** One depth to try a footing at: its bearing, and whether soft ground is within 3 m under it. */
export interface FootingDepth { depth: number; bearing: number; borehole: string; soft: boolean }

/**
 * Depths below 1.5 m to try footings at, down to firm ground: the depths of the readings, in order. Empty when the
 * footing depth is already in firm ground, when a borehole never reaches firm ground, or without readings.
 */
export function footingDepths(doc: Pick<SoilDoc, 'boreholes'>, clay = SHALLOW.clay, from = FOOTING.depth): FootingDepth[] {
  const holes = doc.boreholes.filter((h) => h.spt.length);
  const firm = holes.map((h) => firmFrom(h.spt));
  if (!holes.length || firm.some((f) => f === null)) return [];
  const to = Math.max(...(firm as number[]));
  const depths = [...new Set(holes.flatMap((h) => h.spt.map((s) => Math.round(s.depth_m * 100) / 100)))]
    .filter((d) => d > from + e && d <= to + e).sort((a, b) => a - b);
  const below = SHALLOW.softTo - SHALLOW.from;
  return depths.flatMap((depth) => {
    const b = bearingAt(doc, depth, clay);
    if (!b) return [];
    const soft = holes.some((h) => h.spt.some((s) => s.depth_m >= depth - e && s.depth_m <= depth + below + e && nOf(s) < SHALLOW.softN));
    return [{ depth, bearing: b.bearing, borehole: b.borehole, soft }];
  });
}

export interface SoilFlag { id: 'water' | 'waterMismatch' | 'softTop' | 'neverFirm' | 'loose' | 'spread' | 'noLayer' | 'tooDeep' | 'notChecked'; level: 'serious' | 'check'; text: Pair }

/**
 * What the estimate should warn about from the report: high water, soft top soil, loose sand under water, boreholes
 * that differ, no pile bearing layer, and the work the app cannot find in the report (liquefaction, settlement).
 */
export function soilFlags(doc: SoilDoc, footingDepth = FOOTING.depth): SoilFlag[] {
  const flags: SoilFlag[] = [];
  const water = designWater(doc);
  if (water && water.depth <= footingDepth + e) {
    const at = water.borehole ? [`${water.borehole}-এ`, ` in ${water.borehole}`] : ['রিপোর্টের সারাংশে', ' on the summary page'];
    flags.push({ id: 'water', level: 'check', text: [`পানির স্তর ${at[0]} ${m(water.depth)} মিটারে, ফুটিংয়ের গভীরতা ${m(footingDepth)} মিটারের ওপরে। খোঁড়ার সময় পানি সেচতে হবে।`,
      `The water level is at ${m(water.depth)} m${at[1]}, above the footing depth of ${m(footingDepth)} m. The digging needs pumping out.`] });
  }
  if (water?.differs && water.logs && water.stated !== null) {
    flags.push({ id: 'waterMismatch', level: 'check', text: [`রিপোর্টের সারাংশে পানির স্তর ${m(water.stated)} মিটার, কিন্তু বোরহোলের লগে ${m(water.logs[0])} থেকে ${m(water.logs[1])} মিটার। নকশায় সবচেয়ে ওপরেরটা, ${m(water.depth)} মিটার, ধরা হয়েছে।`,
      `The summary page gives the water level at ${m(water.stated)} m, but the borehole logs give ${m(water.logs[0])} to ${m(water.logs[1])} m. The design uses the shallowest, ${m(water.depth)} m.`] });
  }
  const holes = doc.boreholes.filter((h) => h.spt.length);
  const firm = holes.map((h) => ({ code: h.code, from: firmFrom(h.spt) }));
  const never = firm.filter((f) => f.from === null);
  if (never.length) {
    const codes = never.map((f) => f.code).join(', ');
    flags.push({ id: 'neverFirm', level: 'serious', text: [`${codes}-এ কোনো গভীরতায় শক্ত মাটি পাওয়া যায়নি। প্রকৌশলীর সাথে কথা বলুন।`, `No firm ground is found at any depth in ${codes}. Talk to the engineer.`] });
  } else if (firm.length) {
    const worst = firm.reduce((a, b) => ((b.from as number) > (a.from as number) ? b : a));
    if ((worst.from as number) > footingDepth + e) {
      flags.push({ id: 'softTop', level: 'serious', text: [`ওপরের মাটি নরম, ${worst.code}-এ ${m(worst.from as number)} মিটার পর্যন্ত। ${m(footingDepth)} মিটারে ফুটিং বা দেয়ালের ফুটিং প্রকৌশলীকে দিয়ে যাচাই করুন: আরও গভীরে, আরও চওড়া, নরম মাটি সরিয়ে বালি দিয়ে, বা ছোট পাইল।`,
        `The top soil is soft, down to ${m(worst.from as number)} m in ${worst.code}. Have the engineer check footings or wall footings at ${m(footingDepth)} m: deeper, wider, the soft soil replaced with compacted sand, or short piles.`] });
    }
  }
  const loose = holes.flatMap((h) => looseUnderWater(h, water?.depth ?? h.groundwater_m ?? doc.groundwater_m).map((s) => ({ code: h.code, depth: s.depth_m, n: s.n_field })));
  if (loose.length) {
    const first = loose[0];
    flags.push({ id: 'loose', level: 'serious', text: [`পানির নিচে আলগা বালি আছে (যেমন ${first.code}-এ ${m(first.depth)} মিটারে, N = ${first.n}), ভূমিকম্পে তরল হয়ে যেতে পারে। প্রকৌশলীর সাথে মিলিয়ে নিন।`,
      `There is loose sand under the water (such as in ${first.code} at ${m(first.depth)} m, N = ${first.n}); it can turn to liquid in an earthquake. Check with the engineer.`] });
  }
  const layer = bearingLayer(doc);
  if (holes.length && !layer) {
    flags.push({ id: 'noLayer', level: 'serious', text: [`অন্তত একটি বোরহোলে নিচ পর্যন্ত N ${BEARING_LAYER.minN} বা বেশি স্তর নেই, তাই পাইলের দৈর্ঘ্য মাটি থেকে ঠিক করা যায়নি।`,
      `At least one borehole has no layer with N ${BEARING_LAYER.minN} or more down to its bottom, so the pile length could not be set from the soil.`] });
  } else if (layer) {
    const tops = layer.holes.map((h) => h.top as number);
    const high = layer.holes.reduce((a, b) => ((b.top as number) < (a.top as number) ? b : a));
    if (Math.max(...tops) - Math.min(...tops) >= SPREAD - e) {
      flags.push({ id: 'spread', level: 'check', text: [`বোরহোলগুলো আলাদা: N ${BEARING_LAYER.minN} বা বেশি স্তর ${high.code}-এ ${m(high.top as number)} মিটার থেকে, কিন্তু ${layer.borehole}-এ ${m(layer.top)} মিটার থেকে। নকশা সবচেয়ে দুর্বলটা ধরে।`,
        `The boreholes differ: the layer with N ${BEARING_LAYER.minN} or more starts at ${m(high.top as number)} m in ${high.code} but at ${m(layer.top)} m in ${layer.borehole}. The design follows the weakest.`] });
    }
    if (pileChoicesFrom(doc).reach === 'tooDeep') {
      flags.push({ id: 'tooDeep', level: 'serious', text: [`পাইলের মাথা ${m(layer.tip)} মিটারে পৌঁছাতে হবে, যা অ্যাপের দেখা সব দৈর্ঘ্যের চেয়ে বেশি। প্রকৌশলীর সাথে কথা বলুন।`,
        `The pile tip must reach ${m(layer.tip)} m, deeper than every length the app tries. Talk to the engineer.`] });
    }
  }
  const settlement = doc.boreholes.some((h) => (h.labs ?? []).some((l) => l.test_type === 'consolidation'));
  flags.push({ id: 'notChecked', level: 'check', text: settlement
    ? ['অ্যাপ রিপোর্টে ভূমিকম্পে মাটি তরল হওয়ার হিসাব খুঁজে পায় না। রিপোর্টে আছে কিনা প্রকৌশলীকে জিজ্ঞেস করুন।', 'The app cannot find a liquefaction check in the report. Ask the engineer whether the report has one.']
    : ['অ্যাপ রিপোর্টে ভূমিকম্পে মাটি তরল হওয়ার হিসাব ও বসে যাওয়ার হিসাব খুঁজে পায় না। রিপোর্টে আছে কিনা প্রকৌশলীকে জিজ্ঞেস করুন।', 'The app cannot find a liquefaction check or a settlement check in the report. Ask the engineer whether the report has them.'] });
  return flags;
}

/**
 * Settlement of footings and rafts (BNBC 2020 Part 6, Chapter 3, allowable settlement of shallow foundations)
 * [VERIFY with the engineer]: total 25 mm on sand, 40 mm on clay, and 20 mm between two columns. A warning only: the
 * app cannot work out consolidation settlement, so the engineer must.
 */
export const SETTLEMENT = { sandMm: 25, clayMm: 40, differentialMm: 20, softN: 4, depthTimesWidth: 2 };

/**
 * Why a footing or raft at `baseDepth` (m) and `width` B (m) may settle too much: soft clay (N below 4) within 2B under
 * its base in any borehole, or the water level (designWater) within B of the base. Null when neither.
 */
export function settlementWarning(doc: Pick<SoilDoc, 'groundwater_m' | 'boreholes'>, baseDepth: number, width: number): Pair | null {
  if (!(width > 0)) return null;
  const s = SETTLEMENT;
  const soft = doc.boreholes.flatMap((h) => h.spt.filter((x) => (x.soil === 'clay' || x.soil === 'silt') && nOf(x) < s.softN
    && x.depth_m >= baseDepth - e && x.depth_m <= baseDepth + s.depthTimesWidth * width + e).map((x) => ({ code: h.code, x })));
  const water = designWater(doc);
  const wet = water !== null && water.depth <= baseDepth + width + e;
  if (!soft.length && !wet) return null;
  const first = soft[0];
  const why: [string, string][] = [
    ...(first ? [[`${first.code}-এ ${m(first.x.depth_m)} মিটারে নরম কাদামাটি (N ${nOf(first.x)}), ভিত্তির তলা থেকে ${m(s.depthTimesWidth * width)} মিটারের (চওড়ার দ্বিগুণ) মধ্যে`,
      `soft clay (N ${nOf(first.x)}) at ${m(first.x.depth_m)} m in ${first.code}, within ${m(s.depthTimesWidth * width)} m (twice the width) under the base`]] as [string, string][] : []),
    ...(wet ? [[`পানির স্তর ${m(water!.depth)} মিটারে, ভিত্তির তলার ${m(width)} মিটারের (চওড়ার) মধ্যে`, `the water level at ${m(water!.depth)} m, within ${m(width)} m (the width) of the base`]] as [string, string][] : []),
  ];
  return [
    `ভিত্তি বসে যেতে পারে: ${why.map((w) => w[0]).join('; আর ')}। জাতীয় বিল্ডিং কোড (২০২০) অনুযায়ী মোট বসে যাওয়া বালিতে ${s.sandMm} মিমি, কাদামাটিতে ${s.clayMm} মিমি আর দুই কলামের মাঝে ${s.differentialMm} মিমির বেশি নয়। কাদামাটি কতটা চেপে বসবে (কনসলিডেশন), তা প্রকৌশলীকে হিসাব করতে হবে।`,
    `The foundation may settle: ${why.map((w) => w[1]).join('; and ')}. BNBC 2020 allows at most ${s.sandMm} mm in all on sand, ${s.clayMm} mm on clay, and ${s.differentialMm} mm between two columns. The engineer must work out the consolidation settlement of the clay.`,
  ];
}

/**
 * When the report gives only the field N (no N60 or corrected N), the engineer should correct it to N60 (energy, rod
 * length, borehole size and sampler; BNBC 2020 Part 6, Chapter 3) [VERIFY with the engineer]. Null otherwise.
 */
export function rawSptNote(doc: Pick<SoilDoc, 'boreholes'>): Pair | null {
  const spt = doc.boreholes.flatMap((h) => h.spt);
  if (!spt.length || spt.some((x) => x.n60 !== null || x.n_corrected !== null)) return null;
  return [
    'রিপোর্টে শুধু মাঠে পাওয়া SPT N দেওয়া আছে, সংশোধিত N60 নেই। প্রকৌশলীকে N60-এ সংশোধন করে নিতে বলুন; এখানে মাঠের N ধরা হয়েছে।',
    'The report gives only the field SPT N, not the corrected N60. Ask the engineer to correct it to N60; the field N is used here.',
  ];
}
