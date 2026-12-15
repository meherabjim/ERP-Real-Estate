/**
 * A soil report in plain words: what each borehole shows, what the SPT numbers mean, where firm ground starts, and
 * the steps for reading any soil report. Used for the printed summary of a report.
 *
 * SPT grades (the usual tables of Terzaghi and Peck, used in BNBC and in Bangladesh reports) [VERIFY with the engineer]:
 * - sand: 0–4 very loose, 4–10 loose, 10–30 medium dense, 30–50 dense, over 50 very dense
 * - clay and silt: 0–2 very soft, 2–4 soft, 4–8 medium stiff, 8–15 stiff, 15–30 very stiff, over 30 hard
 * Firm ground is medium dense sand (10 or more) or stiff clay (8 or more), and everything below it.
 * Loose sand under the water level, within 15 m of the ground, can turn to liquid in an earthquake.
 */
import type { Borehole, Pair, SoilType, Spt } from './model';

export interface Grade { name: Pair; weak: boolean }

const SAND: [number, Pair][] = [
  [4, ['খুব আলগা', 'very loose']], [10, ['আলগা', 'loose']], [30, ['মাঝারি ঘন', 'medium dense']], [50, ['ঘন', 'dense']], [Infinity, ['খুব ঘন', 'very dense']],
];
const CLAY: [number, Pair][] = [
  [2, ['খুব নরম', 'very soft']], [4, ['নরম', 'soft']], [8, ['মাঝারি শক্ত', 'medium stiff']], [15, ['শক্ত', 'stiff']], [30, ['খুব শক্ত', 'very stiff']], [Infinity, ['অত্যন্ত শক্ত', 'hard']],
];

/** The grade of one SPT reading. Sand by its density, clay and silt by their stiffness. */
export function sptGrade(n: number, soil: SoilType): Grade {
  const table = soil === 'sand' ? SAND : CLAY;
  const name = table.find(([top]) => n < top)![1];
  return { name, weak: soil === 'sand' ? n < 10 : n < 8 };
}

/** The depth from which every reading is firm, or null if the borehole never reaches firm ground. */
export function firmFrom(spt: Spt[]): number | null {
  const sorted = [...spt].sort((a, b) => a.depth_m - b.depth_m);
  let from: number | null = null;
  for (const s of sorted) {
    if (sptGrade(s.n_field, s.soil).weak) from = null;
    else if (from === null) from = s.depth_m;
  }
  return from;
}

/** Each layer with its top and bottom depth, from the thicknesses in the log. */
export const layerDepths = (h: Borehole) => {
  let top = 0;
  return h.layers.map((l) => {
    const out = { ...l, top, bottom: Math.round((top + l.thickness_m) * 100) / 100 };
    top = out.bottom;
    return out;
  });
};

/** Loose sand under the water level, within 15 m: it can turn to liquid in an earthquake. */
export function looseUnderWater(h: Borehole, water: number | null): Spt[] {
  if (water === null) return [];
  return h.spt.filter((s) => s.soil === 'sand' && s.depth_m >= water && s.depth_m <= 15 && s.n_field < 10);
}

/** What one borehole shows, in a few lines. */
export function holeSummary(h: Borehole, reportWater: number | null) {
  const water = h.groundwater_m ?? reportWater;
  const readings = [...h.spt].sort((a, b) => a.depth_m - b.depth_m);
  const weakest = readings.length ? readings.reduce((a, b) => (b.n_field < a.n_field ? b : a)) : null;
  return {
    code: h.code, depth: h.total_depth_m, water, firm: firmFrom(h.spt), weakest,
    softTop: readings.filter((s) => sptGrade(s.n_field, s.soil).weak).map((s) => s.depth_m).reduce((a, d) => Math.max(a, d), 0),
    loose: looseUnderWater(h, water),
    layers: layerDepths(h),
  };
}

/** The steps for reading any soil report, in plain words. */
export const READING_STEPS: { title: Pair; text: Pair }[] = [
  {
    title: ['১. সই ও লাইসেন্স', '1. Signature and licence'],
    text: ['রিপোর্টে প্রকৌশলীর নাম, সই ও লাইসেন্স নম্বর আছে কি না দেখুন। সই না থাকলে রিপোর্টের দায় কেউ নেয় না; নকশার কাজে ব্যবহারের আগে সই করা কপি নিন।',
      'Check that the engineer’s name, signature and licence number are there. Without a signature nobody answers for the report; get a signed copy before it is used for the design.'],
  },
  {
    title: ['২. বোরহোল কয়টি ও কত গভীর', '2. How many boreholes, how deep'],
    text: ['প্রতিটি বোরহোল জমির একটি জায়গার মাটি দেখায়। জমির কোণ ও মাঝখান মিলিয়ে কয়েকটি হওয়া উচিত। প্রতিটি বোরহোল পাইলের তলার অন্তত কয়েক মিটার নিচ পর্যন্ত যাওয়া দরকার, নইলে পাইলের নিচের মাটি জানা যায় না।',
      'Each borehole shows the soil at one spot. There should be several, at the corners and the middle of the plot. Each should go at least a few metres below the pile tip, or the soil under the piles is not known.'],
  },
  {
    title: ['৩. মাটির স্তর (বোরিং লগ)', '3. The soil layers (boring log)'],
    text: ['ওপর থেকে নিচে কোন মাটি কত মিটার আছে, তা লেখা থাকে। ওপরের ভরাট মাটি বা নরম কাদা ভার নিতে পারে না। পাইলের তলা ঘন বালি বা শক্ত কাদায় বসা ভালো।',
      'It lists each soil from the top down and how thick it is. Filled ground and soft clay near the top cannot carry the building. Pile tips are best in dense sand or stiff clay.'],
  },
  {
    title: ['৪. SPT মান (N)', '4. The SPT value (N)'],
    text: ['একটি ভারী হাতুড়ি ফেলে নমুনা নেওয়ার নল মাটিতে 300 মিমি ঢোকাতে কয় ঘা লাগে, সেটাই N। বেশি মানে মাটি শক্ত। বালিতে 10-এর কম আলগা, 30-এর বেশি ঘন; কাদায় 4-এর কম নরম, 8-এর বেশি শক্ত।',
      'N is how many blows of a heavy hammer drive the sampling tube 300 mm into the ground. Higher means firmer. In sand, under 10 is loose and over 30 is dense; in clay, under 4 is soft and over 8 is stiff.'],
  },
  {
    title: ['৫. পানির স্তর', '5. The water level'],
    text: ['মাটির কত নিচে পানি পাওয়া গেছে। পানি ওপরে থাকলে পাইলের গর্ত ধসে যেতে পারে, তাই বেন্টোনাইট বা পানি দিয়ে গর্ত ভরে রাখতে হয়। পানির নিচে আলগা বালি ভূমিকম্পে তরল হয়ে যেতে পারে।',
      'How far down water was found. High water can make the pile hole cave in, so the hole is kept full of bentonite or water. Loose sand under water can turn to liquid in an earthquake.'],
  },
  {
    title: ['৬. ল্যাব পরীক্ষা', '6. Lab tests'],
    text: ['চাপশক্তি (UCS) কাদার শক্তি দেখায়; কনসলিডেশন দেখায় কাদা কতটা ও কত ধীরে বসে যাবে; ডাইরেক্ট শিয়ার বালির ঘর্ষণ কোণ দেয়; দানার আকার বলে কতটা বালি, পলি ও কাদা; অ্যাটারবার্গ সীমা বলে কাদা কতটা ফোলে ও কুঁচকায়।',
      'Unconfined compression (UCS) gives the strength of clay; consolidation shows how much and how slowly clay settles; direct shear gives the friction angle of sand; grain size tells how much sand, silt and clay; Atterberg limits tell how much a clay swells and shrinks.'],
  },
  {
    title: ['৭. পাইলের ক্ষমতার টেবিল', '7. The pile capacity tables'],
    text: ['প্রতিটি মাপের পাইল কত ভার নিতে পারে: গায়ের ঘর্ষণ যোগ তলার ভার, বিয়োগ পাইলের ওজন, তারপর নিরাপত্তা গুণক (সাধারণত 2.5 থেকে 3) দিয়ে ভাগ। সবচেয়ে দুর্বল বোরহোলের মান ধরুন। অ্যাপ এই মান যেমন আছে তেমন ধরে; লোড টেস্ট করা হলে নিরাপত্তা গুণক 2.0-তে নামে।',
      'How much load each pile size can carry: skin friction plus end bearing, less the pile’s own weight, divided by a safety factor (usually 2.5 to 3). Use the weakest borehole’s value. The app uses it as it is; with a planned load test the safety factor comes down to 2.0.'],
  },
  {
    title: ['৮. সিদ্ধান্ত ও প্রশ্ন', '8. Conclusion and questions'],
    text: ['শেষে রিপোর্ট কোন পাইল, কত গভীর ও কত ভার সুপারিশ করে তা দেখুন। টেবিলের সাথে না মিললে, বা কোনো তথ্য না থাকলে, প্রকৌশলীকে লিখিত প্রশ্ন করুন। এই অ্যাপের যাচাই সেই প্রশ্নগুলো খুঁজে দেয়।',
      'At the end, see which pile, how deep and what load the report recommends. If it does not match the tables, or something is missing, ask the engineer in writing. The checks in this app find those questions.'],
  },
];
