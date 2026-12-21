/**
 * The guide an engineer gives the site: what the soil report means for the piles, and for each part of the frame
 * which bars to use, how many, how thick, and how far apart the rings go. It is worked out from the estimate's own
 * numbers, so it changes with the number of floors and with the soil report.
 *
 * It is for the budget and for planning the work. The engineer's signed drawings decide the real bars.
 *
 * Beams and slabs use the same bars the steel is counted with (bars.ts), so the guide and the quantities agree.
 * Those bars are then checked against the load [VERIFY with the engineer]:
 * - Bars of grade 500 (B500), the estimate's own column spacing, slab panels supported on all four sides.
 * - Loads from loads.ts (BNBC 2020 Part 6, Sections 2.2 and 2.3): concrete 24 kN/m³, brick wall 19 kN/m³, floor
 *   finish 1.5 kN/m², flats 2 kN/m² live load; partitions 1 kN/m²; factored 1.2 × dead + 1.6 × live (Section 2.7).
 * - Slab: bending 0.05 × w × span² per metre (an inner panel of a continuous slab), at least 0.18% steel.
 * - Beam: the slab on both sides (two thirds of w × span), its own weight and a wall on it; bending w × span² / 10;
 *   at least 1.4 / 500 of b × d.
 * - Strength: 0.9 × 500 MPa × 0.9 d. Shear and deflection are not checked here.
 */
import { aggregates, STRIP, type Inputs, type Result } from './calc';
import { steelBySize } from './boq';
import { beamDetail, slabDetail, spanOf } from './bars';
import { DETAIL, FOOTING, footingDepthOf, RAFT } from './piling';
import { factoredLoad, LOADS } from './loads';

export type Line = [string, string];
export interface GuidePart { id: string; title: Line; lines: Line[] }

export interface SoilFacts {
  /** The report's boreholes, with their layers from the top. */
  boreholes: { code: string; groundwater_m: number | null; layers: { soil: string; soil_en?: string; thickness_m: number }[] }[];
  groundwater: number | null;
  lowestBorehole?: string;
  fs?: number | null;
}

const FY = 500;
/** Movable partitions on a floor, kN/m² (BNBC 2020 Part 6, Section 2.3) [VERIFY with the engineer]. */
const PARTITIONS = 1;

/** The factored load on 1 m² of slab, kN/m²: 1.2 × (its own weight, finish, partitions) + 1.6 × live (loads.ts). */
export const slabLoad = (i: Inputs) => factoredLoad(LOADS.concrete * (i.slabThickness as number) + LOADS.finish + PARTITIONS, LOADS.live);
const barArea = (mm: number) => (Math.PI * mm * mm) / 4;
const mm = (m: number) => Math.round(m * 1000);
const num = (x: number, d = 1) => String(Number(x.toFixed(d)));

/** The concrete mix in parts by volume (cement : sand : stone), from the cement bags and the sand and stone in 1 m³. */
export function mixRatio(i: Inputs) {
  const cement = (i.cementPerM3 as number) * 0.0347; // a 50 kg bag is about 0.0347 m³
  const half = (x: number) => Math.round((x / cement) * 2) / 2;
  return { sand: half(i.sandPerM3 as number), stone: half(i.stonePerM3 as number) };
}

/**
 * The steel a slab needs for its load, in mm² a metre: bending 0.05 × w × span² (an inner panel of a continuous slab)
 * and at least 0.18%. Used to check the slab bars below are enough.
 */
export function slabNeed(i: Inputs) {
  const t = i.slabThickness as number;
  const d = t - 0.02 - 0.005;
  const w = slabLoad(i);
  const moment = 0.05 * w * spanOf(i) ** 2; // kN·m per metre
  return Math.max((moment * 1e6) / (0.9 * FY * 0.9 * d * 1000), 0.0018 * 1000 * t * 1000);
}

/** The steel a beam needs for its load, in mm²: bending w × span² / 10 and at least 1.4 / 500 of b × d. */
export function beamNeed(i: Inputs) {
  const b = i.beamWidth as number; const h = i.beamDepth as number; const t = i.slabThickness as number;
  const d = h - 0.04 - 0.01 - 0.008;
  const span = spanOf(i);
  const slab = slabLoad(i);
  const wall = LOADS.brick * (i.wallThickness as number) * Math.max(0, (i.wallHeight as number) - h);
  const w = slab * span * (2 / 3) + factoredLoad(LOADS.concrete * b * Math.max(0, h - t) + wall, 0);
  return Math.max((w * span ** 2 / 10 * 1e6) / (0.9 * FY * 0.9 * d * 1000), (1.4 / FY) * b * d * 1e6);
}

/**
 * Slab bars, the same ones the steel is counted with (bars.ts), so the guide and the quantities always agree.
 * `enough` says whether they also carry the load worked out above.
 */
export function slabBars(i: Inputs) {
  const t = i.slabThickness as number;
  const s = slabDetail(i, 1, t)!;
  return {
    mm: s.mm, at: s.at, longAt: s.longAt, topAt: s.topAt, topLength: spanOf(i) / 4, cover: 0.02, thickness: t,
    enough: (barArea(s.mm) * 1000) / (s.at * 1000) >= slabNeed(i) - 1e-6,
  };
}

/** Beam bars, the same ones the steel is counted with (bars.ts): bottom bars, top bars, extra top bars over the columns, and the rings. */
export function beamBars(i: Inputs) {
  const b = i.beamWidth as number; const h = i.beamDepth as number;
  const x = beamDetail(i, b, h, spanOf(i))!;
  return {
    width: b, depth: h, bar: x.main, bottom: x.bottom, top: x.top, topExtra: x.topExtra, stirrup: x.rings.mm, close: x.rings.closeAt,
    closeLength: x.rings.closeLength, at: x.rings.at, cover: x.cover, span: x.span, enough: x.bottom * barArea(x.main) >= beamNeed(i) - 1e-6,
  };
}

/** Which layer is at a depth, in the borehole's own words. */
function layerAt(layers: SoilFacts['boreholes'][number]['layers'], depth: number) {
  let top = 0;
  for (const l of layers) {
    if (depth <= top + l.thickness_m + 1e-9) return l;
    top += l.thickness_m;
  }
  return layers.at(-1) ?? null;
}

/** The whole guide, part by part. `perPileKn` is the load one pile carries; `fromReport` says where it came from. */
export function siteGuide(i: Inputs, r: Result, perPileKn: number | null, fromReport: boolean, soil: SoilFacts | null): GuidePart[] {
  const f = r.quantities.foundation;
  const parts: GuidePart[] = [];
  const p = f.pile;

  // What the soil report says, and what it means for the work.
  const soilLines: Line[] = [];
  const hole = soil?.boreholes.find((b) => b.code === soil.lowestBorehole) ?? soil?.boreholes[0];
  const strip = r.volumes.strip;
  if (strip) {
    // Load-bearing walls on a stepped brick footing (step 6).
    soilLines.push([
      `ভারবাহী ইটের দেয়াল: দেয়ালের নিচে ${num(strip.length, 1)} মিটার ইটের ধাপ ফুটিং, ${num(STRIP.dig, 1)} মিটার গভীর, নিচে লিন কংক্রিট। ফুটিং শক্ত, প্রাকৃতিক মাটিতে বসাতে হবে, ভরাট মাটিতে নয়; মাপ প্রকৌশলীর সাথে মিলিয়ে নিন।`,
      `Load-bearing brick walls: ${num(strip.length, 1)} m of stepped brick footing under the walls, ${num(STRIP.dig, 1)} m deep, on lean concrete. It must sit on firm, natural ground, never on fill; check its size with an engineer.`,
    ]);
  } else if (!p && f.caps?.footing) {
    const raft = Boolean(f.caps.raft);
    const q = num(i.soilBearing as number, 0);
    const tons = num((i.soilBearing as number) / 107, 1);
    soilLines.push(soil ? [
      raft ? `মাটির রিপোর্টের SPT থেকে ভারবহন ক্ষমতা ধরে পুরো ভবনের নিচে র‍্যাফট ধরা হয়েছে: ${q} কিলোনিউটন/বর্গমিটার (প্রায় ${tons} টন প্রতি বর্গফুট)।`
        : `মাটির রিপোর্টের SPT থেকে ভারবহন ক্ষমতা ধরে প্রতি কলামের নিচে ফুটিং ধরা হয়েছে: ${q} কিলোনিউটন/বর্গমিটার (প্রায় ${tons} টন প্রতি বর্গফুট)।`,
      raft ? `A raft under the whole building is counted, on the bearing capacity from the soil report's SPT: ${q} kN/m² (about ${tons} ton a sq ft).`
        : `Each column gets a footing, on the bearing capacity from the soil report's SPT: ${q} kN/m² (about ${tons} ton a sq ft).`,
    ] : [
      raft ? `মাটির রিপোর্ট নেই, তাই পুরো ভবনের নিচে র‍্যাফট ধরা হয়েছে, মাটির ভারবহন ক্ষমতা ${q} কিলোনিউটন/বর্গমিটার ধরে (প্রায় ${tons} টন প্রতি বর্গফুট)।`
        : `মাটির রিপোর্ট নেই, তাই ছোট ভবনের জন্য প্রতি কলামের নিচে ফুটিং ধরা হয়েছে, মাটির ভারবহন ক্ষমতা ${q} কিলোনিউটন/বর্গমিটার ধরে (প্রায় ${tons} টন প্রতি বর্গফুট)।`,
      raft ? `There is no soil report, so a raft under the whole building is counted, assuming the ground carries ${q} kN/m² (about ${tons} ton a sq ft).`
        : `There is no soil report, so for a small building each column gets a footing, assuming the ground carries ${q} kN/m² (about ${tons} ton a sq ft).`,
    ]);
    if (!soil) {
      soilLines.push([
        `ভরাট, নরম কাদা বা জলাভূমির মাটিতে এই মান কম হতে পারে। কাজ শুরুর আগে অন্তত একটি বোরিং করে মাটি পরীক্ষা করান; ${raft ? 'র‍্যাফটের' : 'ফুটিংয়ের'} তলা অবশ্যই শক্ত, না-ভরাট মাটিতে বসবে।`,
        `Filled ground, soft clay or marshland may carry less. Have at least one boring and soil test done before work starts; ${raft ? 'the raft' : 'footings'} must sit on firm, natural ground, never on fill.`,
      ]);
    }
  } else if (!p) {
    soilLines.push(i.withPiling === 'no' ? [
      'ফাউন্ডেশন ধরা হয়নি: "পাইলিংয়ের খরচ ধরুন" বন্ধ। মোট খরচ অসম্পূর্ণ; মাটির রিপোর্ট ও প্রকৌশলীর নকশা লাগবে।',
      'Foundation not included: "Include piling cost" is off. The total is incomplete; a soil report and an engineer’s design are needed.',
    ] : [
      'কোনো ফাউন্ডেশন ধরা যায়নি: ধরে নেওয়া পাইলও ভবনের নিচে ধরে না, আর মাটিতে ফুটিং বা র‍্যাফটও ধরে না। মোট খরচ অসম্পূর্ণ; মাটির রিপোর্ট ও প্রকৌশলীর নকশা লাগবে।',
      'No foundation could be counted: even assumed piles do not fit under the building, and the soil will not take footings or a raft. The total is incomplete; a soil report and an engineer’s design are needed.',
    ]);
  } else if (!fromReport && i.pileWithoutTest === true) {
    soilLines.push([
      `${soil ? 'মাটির রিপোর্টে পাইলের মান নেই' : 'মাটির রিপোর্ট নেই'}, তাই পাইল ধরে নেওয়া মাটিতে হিসাব করা: অ্যাপের দুটি নমুনা মাটির রিপোর্টের SPT, যেটায় কম আসে। আনুমানিক, মাটির রিপোর্ট লাগবে; মাটি পরীক্ষার পরে পাইলের সংখ্যা ও দৈর্ঘ্য বদলাবে।`,
      `${soil ? 'The soil report has no pile values' : 'There is no soil report'}, so the piles are worked out on an assumed soil: the SPT readings of the app's two sample soil reports, the lower of the two. Approximate, soil report needed; their number and length will change after a soil test.`,
    ]);
  }
  if (soil && hole) {
    let top = 0;
    const layers = hole.layers.map((l) => {
      const from = top; top += l.thickness_m;
      return [`${num(from)}–${num(top)} মিটার: ${l.soil}`, `${num(from)}–${num(top)} m: ${l.soil_en || l.soil}`] as Line;
    });
    soilLines.push([
      `রিপোর্টে ${soil.boreholes.length}টি বোরহোল। সবচেয়ে দুর্বল ${hole.code} ধরে হিসাব করা হয়েছে।`,
      `The report has ${soil.boreholes.length} ${soil.boreholes.length === 1 ? 'borehole' : 'boreholes'}. The weakest, ${hole.code}, is used.`,
    ]);
    if (layers.length) soilLines.push([`${hole.code}-এর মাটি: ${layers.map((l) => l[0]).join('; ')}।`, `Soil at ${hole.code}: ${layers.map((l) => l[1]).join('; ')}.`]);
    // The highest water of all the boreholes, as the whole site must be dug and kept dry.
    const levels = [...soil.boreholes.map((b) => b.groundwater_m), soil.groundwater].filter((x): x is number => x != null && x >= 0);
    const water = levels.length ? Math.min(...levels) : null;
    if (water != null) {
      const high = levels.length > 1 && Math.max(...levels) - water > 0.05
        ? [` (বোরহোলগুলোর মধ্যে সবচেয়ে ওপরে; সব মিলে ${num(water)}–${num(Math.max(...levels))} মিটার)`, ` (the highest of the boreholes; ${num(water)}–${num(Math.max(...levels))} m in all)`]
        : ['', ''];
      soilLines.push([
        `মাটির নিচে পানি ${num(water)} মিটারে${high[0]}। বোরিংয়ের সময় গর্ত বেন্টোনাইট বা পানি ভরা রেখে খাড়া রাখুন, আর ওপরে ক্যাসিং পাইপ দিন।`,
        `Groundwater is at ${num(water)} m${high[1]}. Keep the bore full of bentonite or water while boring so it does not cave in, with a casing pipe at the top.`,
      ]);
      // The pit for the caps, raft or footings, with the lean concrete under them.
      const pit = f.caps ? (f.caps.footing ? footingDepthOf(i) : Math.max(...f.caps.groups.map((g) => g.h))) + DETAIL.cap.lean + 0.075 : 0;
      if (pit > water) {
        soilLines.push([
          `ভিতের গর্ত প্রায় ${num(pit)} মিটার গভীর, পানির স্তরের নিচে। ঢালাই শেষ না হওয়া পর্যন্ত পাম্প দিয়ে পানি সরিয়ে গর্ত শুকনো রাখতে হবে (ডিওয়াটারিং); এর খরচ ঠিকাদারের সাথে ঠিক করুন।`,
          `The foundation pit is about ${num(pit)} m deep, below the groundwater. Pump the water out and keep the pit dry until the concrete is cast (dewatering); agree its cost with the contractor.`,
        ]);
      }
    }
    if (p) {
      const tip = layerAt(hole.layers, p.length);
      if (tip) soilLines.push([`পাইলের তলা ${num(p.length)} মিটারে পড়বে: ${tip.soil}।`, `The pile tip is at ${num(p.length)} m, in ${tip.soil_en || tip.soil}.`]);
    }
    if (fromReport && p && perPileKn) {
      soilLines.push([
        `রিপোর্ট অনুযায়ী ${mm(p.width)} মিমি × ${num(p.length)} মিটার পাইল সবচেয়ে কম খরচে ভার নেয়: একটি পাইল ${num(perPileKn, 0)} কিলোনিউটন। এটি কড়া হিসাবের নিরাপদ ভার: সবচেয়ে দুর্বল বোরহোল, রিপোর্টের সবচেয়ে কড়া নিরাপত্তা গুণক${soil.fs ? ` (${num(soil.fs)})` : ''}, একবারই (লোড টেস্ট করা হলে গুণক 2.0)।`,
        `By the report, a ${mm(p.width)} mm × ${num(p.length)} m pile carries the load for the least cost: ${num(perPileKn, 0)} kN a pile. This is the strict safe load: the weakest borehole, the report's strictest safety factor${soil.fs ? ` (${num(soil.fs)})` : ''}, applied once (2.0 with a pile load test).`,
      ]);
    }
  }
  if (soilLines.length) parts.push({ id: 'soil', title: ['মাটি ও পাইল', 'Soil and piles'], lines: soilLines });

  if (p) {
    const main = p.bars[0];
    const lines: Line[] = [
      [`${p.count}টি পাইল, প্রতিটি ${mm(p.width)} মিমি ${p.shape === 'square' ? 'চারকোনা' : 'ব্যাস'}, ${num(p.length)} মিটার লম্বা।`, `${p.count} piles, each ${mm(p.width)} mm ${p.shape === 'square' ? 'square' : 'across'}, ${num(p.length)} m long.`],
      [`মূল রড: ${main.count}টি ${main.mm} মিমি, পুরো দৈর্ঘ্যে, ওপরে ক্যাপের ভেতর ${mm((DETAIL.anchor * main.mm) / 1000)} মিমি ঢুকবে।`, `Main bars: ${main.count} of ${main.mm} mm, full length, going ${mm((DETAIL.anchor * main.mm) / 1000)} mm into the cap.`],
      p.ties.kind === 'spiral'
        ? [`স্পাইরাল রিং: ${p.ties.mm} মিমি, ওপরের ${num(p.ties.closeLength)} মিটারে ${mm(p.ties.closeAt)} মিমি পরপর, নিচে ${mm(p.ties.at)} মিমি পরপর।`, `Spiral: ${p.ties.mm} mm, ${mm(p.ties.closeAt)} mm apart in the top ${num(p.ties.closeLength)} m and ${mm(p.ties.at)} mm apart below.`]
        : [`রিং: ${p.ties.mm} মিমি, দুই মাথায় ${num(p.ties.closeLength)} মিটারে ${mm(p.ties.closeAt)} মিমি পরপর, মাঝে ${mm(p.ties.at)} মিমি পরপর।`, `Ties: ${p.ties.mm} mm, ${mm(p.ties.closeAt)} mm apart for ${num(p.ties.closeLength)} m at each end and ${mm(p.ties.at)} mm apart between.`],
      [`ঢালাইয়ের পর রডের বাইরে ${mm(p.cover)} মিমি কংক্রিট থাকবে; খাঁচায় কভার ব্লক বাঁধুন।`, `There must be ${mm(p.cover)} mm of concrete outside the bars; tie cover blocks to the cage.`],
    ];
    if (p.type === 'bored') {
      lines.push(
        [`খাঁচা শক্ত রাখতে প্রতি ${num(DETAIL.bored.ringEvery, 0)} মিটারে ${DETAIL.bored.ring} মিমি রিং ভেতরে ঝালাই বা বাঁধাই করুন।`, `Fix a ${DETAIL.bored.ring} mm ring inside the cage every ${num(DETAIL.bored.ringEvery, 0)} m to keep it stiff.`],
        ['ট্রেমি পাইপ দিয়ে নিচ থেকে একটানা ঢালাই করুন; পাইপের মুখ সবসময় কংক্রিটের ভেতরে রাখুন, মাঝপথে থামবেন না।', 'Pour through a tremie pipe from the bottom without stopping; keep the pipe end inside the concrete all the time.'],
        [`মাথায় ${mm(DETAIL.bored.head)} মিমি বেশি ঢালাই করুন; পরে ভেঙে ভালো কংক্রিট পর্যন্ত নামাবেন।`, `Pour ${mm(DETAIL.bored.head)} mm extra at the head; break it off later down to sound concrete.`],
      );
    }
    parts.push({ id: 'piles', title: ['পাইল', 'Piles'], lines });
  }

  if (f.caps?.footing) {
    const c = FOOTING;
    const sizes = new Map<string, { caps: number; a: number; b: number; h: number; mm: number }>();
    for (const g of f.caps.groups) {
      const key = `${g.a}-${g.b}-${g.h}`;
      const s = sizes.get(key);
      if (s) s.caps += g.caps; else sizes.set(key, { caps: g.caps, a: g.a, b: g.b, h: g.h, mm: g.bars[0].mm });
    }
    const lines: Line[] = [...sizes.values()].map((g) => (f.caps!.combined ? [
      `${g.caps}টি লম্বা ফুটিং, প্রতিটি কলামের এক সারির নিচে: ${num(g.a, 2)} × ${num(g.b, 2)} মিটার, ${num(g.h, 2)} মিটার পুরু; নিচে ${g.mm} মিমি রড দুই দিকেই, ওপরে ${RAFT.top} মিমি রড লম্বালম্বি, ${mm(c.at)} মিমি পরপর।`,
      `${g.caps} long ${g.caps === 1 ? 'footing' : 'footings'}, each under a line of columns: ${num(g.a, 2)} × ${num(g.b, 2)} m, ${num(g.h, 2)} m thick; ${g.mm} mm bars both ways at the bottom and ${RAFT.top} mm bars along the top, ${mm(c.at)} mm apart.`,
    ] : [
      `${g.caps}টি ফুটিং: ${num(g.a, 2)} × ${num(g.b, 2)} মিটার, ${num(g.h, 2)} মিটার পুরু; নিচে ${g.mm} মিমি রড দুই দিকেই ${mm(c.at)} মিমি পরপর।`,
      `${g.caps} ${g.caps === 1 ? 'footing' : 'footings'} of ${num(g.a, 2)} × ${num(g.b, 2)} m, ${num(g.h, 2)} m thick; ${g.mm} mm bars ${mm(c.at)} mm apart both ways at the bottom.`,
    ]) as Line);
    lines.push(
      [`ফুটিংয়ের তলা মাটির ${num(footingDepthOf(i), 1)} মিটার নিচে; নিচে আগে ${mm(DETAIL.cap.lean)} মিমি লিন কংক্রিট, রডের বাইরে ${mm(c.cover)} মিমি কংক্রিট।`, `The bottom of each footing is ${num(footingDepthOf(i), 1)} m below the ground; first ${mm(DETAIL.cap.lean)} mm of lean concrete, and ${mm(c.cover)} mm of concrete outside the bars.`],
      ['কলামের রড ফুটিংয়ের নিচের জাল পর্যন্ত নেমে বাঁকানো থাকবে; মাটির নিচের কলাম গ্রেড বিম পর্যন্ত একই মাপে উঠবে।', 'Column bars go down to the footing mesh and are bent there; the column continues at the same size up to the grade beams.'],
    );
    parts.push({ id: 'caps', title: f.caps.combined ? ['কম্বাইন্ড ফুটিং', 'Combined footings'] : ['ফুটিং', 'Footings'], lines });
  } else if (f.caps) {
    const c = DETAIL.cap;
    // Caps of the same size are one line, wherever their columns are.
    const sizes = new Map<string, { caps: number; piles: number; a: number; b: number; h: number }>();
    for (const g of f.caps.groups) {
      const key = `${g.piles}-${g.a}-${g.b}-${g.h}`;
      const s = sizes.get(key);
      if (s) s.caps += g.caps; else sizes.set(key, { caps: g.caps, piles: g.piles, a: g.a, b: g.b, h: g.h });
    }
    const lines: Line[] = [...sizes.values()].map((g) => (f.caps!.raft ? [
      `পুরো ভবনের নিচে একটাই পাইল র‍্যাফট, ${g.piles}টি পাইলের ওপর: ${num(g.a, 2)} × ${num(g.b, 2)} মিটার, ${num(g.h, 2)} মিটার গভীর। আলাদা ক্যাপ দিলে ক্যাপগুলো প্রায় গায়ে গায়ে লেগে যেত।`,
      `One pile raft under the whole building, on ${g.piles} piles: ${num(g.a, 2)} × ${num(g.b, 2)} m, ${num(g.h, 2)} m deep. Separate caps would almost touch.`,
    ] : [
      `${g.caps}টি ক্যাপ, প্রতিটিতে ${g.piles}টি পাইল: ${num(g.a, 2)} × ${num(g.b, 2)} মিটার, ${num(g.h, 2)} মিটার গভীর।`,
      `${g.caps} ${g.caps === 1 ? 'cap' : 'caps'} of ${g.piles} piles: ${num(g.a, 2)} × ${num(g.b, 2)} m, ${num(g.h, 2)} m deep.`,
    ]) as Line);
    lines.push(
      [`নিচে ${c.bottom} মিমি রড দুই দিকেই ${mm(c.bottomAt)} মিমি পরপর, দুই মাথা ওপরে বাঁকানো; ওপরে ${c.top} মিমি রড দুই দিকেই ${mm(c.topAt)} মিমি পরপর।`, `Bottom: ${c.bottom} mm bars ${mm(c.bottomAt)} mm apart both ways, bent up at the ends; top: ${c.top} mm bars ${mm(c.topAt)} mm apart both ways.`],
      [`রডের বাইরে ${mm(c.cover)} মিমি কংক্রিট; নিচে আগে ${mm(c.lean)} মিমি ঢালাই (লিন কংক্রিট) দিন। পাইলের মাথা ক্যাপের ভেতর ৭৫ মিমি ঢুকবে।`, `${mm(c.cover)} mm of concrete outside the bars; first a ${mm(c.lean)} mm layer of lean concrete. Pile heads go 75 mm into the cap.`],
    );
    parts.push({ id: 'caps', title: f.caps.raft ? ['পাইল র‍্যাফট', 'Pile raft'] : ['পাইল ক্যাপ', 'Pile caps'], lines });
  }

  if (f.column) {
    const c = f.column;
    const span = (st: { first: number; floors: number }) => (st.floors > 1 ? `${st.first + 1}–${st.first + st.floors}` : `${st.first + 1}`);
    const main = c.bars[0];
    parts.push({
      id: 'columns', title: ['কলাম', 'Columns'], lines: [
        [`প্রতি তলায় ${c.count}টি কলাম, ${mm(c.width)} × ${mm(c.depth)} মিমি।`, `${c.count} columns a floor, ${mm(c.width)} × ${mm(c.depth)} mm.`],
        [`মূল রড: ${main.count}টি ${main.mm} মিমি; ক্যাপের ভেতর থেকে শুরু, প্রতি তলায় ${mm((DETAIL.lap * main.mm) / 1000)} মিমি জোড়া, জোড়াগুলো একই জায়গায় নয়।`, `Main bars: ${main.count} of ${main.mm} mm, starting inside the cap, joined at each floor with a ${mm((DETAIL.lap * main.mm) / 1000)} mm overlap, not all at the same level.`],
        [`রিং: ${c.ties.mm} মিমি, প্রতি তলার নিচে ও ওপরে ${mm(c.ties.closeLength)} মিমি জায়গায় ${mm(c.ties.closeAt)} মিমি পরপর, মাঝে ${mm(c.ties.at)} মিমি পরপর; মাথা ১৩৫° বাঁকানো।`, `Ties: ${c.ties.mm} mm, ${mm(c.ties.closeAt)} mm apart for ${mm(c.ties.closeLength)} mm at the bottom and top of each floor, ${mm(c.ties.at)} mm apart between; ends bent 135°.`],
        [`রডের বাইরে ${mm(DETAIL.column.cover)} মিমি কংক্রিট।`, `${mm(DETAIL.column.cover)} mm of concrete outside the bars.`],
        ...(c.stages.length > 1 ? [[
          `ওপরে কলাম ছোট হবে: ${c.stages.map((st) => `নিচ থেকে ${span(st)} নম্বর তলায় ${mm(st.width)} × ${mm(st.depth)} মিমি, ${st.bars[0].count}টি ${st.bars[0].mm} মিমি রড`).join('; ')}। মাপ বদলানোর তলায় নিচের রড ওপরের কলামে বাঁকিয়ে ঢুকিয়ে জোড়া দিন।`,
          `Columns get smaller higher up: ${c.stages.map((st) => `${st.floors > 1 ? 'floors' : 'floor'} ${span(st)} from the ground ${mm(st.width)} × ${mm(st.depth)} mm with ${st.bars[0].count} × ${st.bars[0].mm} mm bars`).join('; ')}. Where the size changes, bend the bars from below into the smaller column and lap them.`,
        ] as [string, string]] : []),
      ],
    });
  }

  // Load-bearing walls have no beams: no beam part, and the slab's top bars go over the walls (PDF check, 2026-12-20).
  const noBeams = !(Number(i.beamLength) > 0);
  const beam = beamBars(i);
  if (!noBeams) parts.push({
    id: 'beams', title: ['বিম', 'Beams'], lines: [
      [`বিম ${mm(beam.width)} × ${mm(beam.depth)} মিমি (স্ল্যাবসহ), কলাম থেকে কলাম প্রায় ${num(beam.span)} মিটার।`, `Beams ${mm(beam.width)} × ${mm(beam.depth)} mm (with the slab), about ${num(beam.span)} m from column to column.`],
      beam.topExtra > 0
        ? [`নিচে ${beam.bottom}টি ${beam.bar} মিমি রড পুরো দৈর্ঘ্যে; ওপরে ${beam.top}টি পুরো দৈর্ঘ্যে, আর কলামের ওপরে বাড়তি ${beam.topExtra}টি, দুই পাশে স্প্যানের এক-তৃতীয়াংশ পর্যন্ত।`, `Bottom: ${beam.bottom} bars of ${beam.bar} mm, full length; top: ${beam.top} full length, plus ${beam.topExtra} extra over the columns, a third of the span each side.`]
        : [`নিচে ${beam.bottom}টি ${beam.bar} মিমি রড পুরো দৈর্ঘ্যে; ওপরে ${beam.top}টি ${beam.bar} মিমি পুরো দৈর্ঘ্যে।`, `Bottom: ${beam.bottom} bars of ${beam.bar} mm, full length; top: ${beam.top} of ${beam.bar} mm, full length.`],
      [`রিং: ${beam.stirrup} মিমি, কলামের মুখ থেকে ${mm(beam.closeLength)} মিমি পর্যন্ত ${mm(beam.close)} মিমি পরপর, মাঝে ${mm(beam.at)} মিমি পরপর; মাথা ১৩৫° বাঁকানো।`, `Stirrups: ${beam.stirrup} mm, ${mm(beam.close)} mm apart for ${mm(beam.closeLength)} mm from each column face, ${mm(beam.at)} mm apart in the middle; ends bent 135°.`],
      ...(beam.enough ? [] : [[`এই মাপের বিমে ভারের জন্য আরও রড লাগতে পারে; বিম গভীর করুন বা প্রকৌশলীকে দেখান।`, `This beam may need more steel for its load; make it deeper or ask the engineer.`] as Line]),
      [`রডের বাইরে ${mm(beam.cover)} মিমি কংক্রিট। নিচের রড কলামের ওপর জোড়া দেবেন না, ওপরের রড স্প্যানের মাঝে জোড়া দিন।`, `${mm(beam.cover)} mm of concrete outside the bars. Join bottom bars away from the columns and top bars in the middle of the span.`],
    ],
  });

  const slab = slabBars(i);
  parts.push({
    id: 'slab', title: ['ছাদ (স্ল্যাব)', 'Slab'], lines: [
      [`স্ল্যাব ${mm(slab.thickness)} মিমি পুরু।`, `The slab is ${mm(slab.thickness)} mm thick.`],
      [`নিচে ${slab.mm} মিমি রড: ছোট দিকে ${mm(slab.at)} মিমি পরপর, লম্বা দিকে ${mm(slab.longAt)} মিমি পরপর।`, `Bottom: ${slab.mm} mm bars, ${mm(slab.at)} mm apart across the short span and ${mm(slab.longAt)} mm apart along the long span.`],
      noBeams
        ? [`দেয়ালের ওপরে ${slab.mm} মিমি বাড়তি রড ${mm(slab.topAt)} মিমি পরপর, দেয়ালের দুই পাশে ${num(slab.topLength, 2)} মিটার পর্যন্ত।`, `Over the walls: extra ${slab.mm} mm bars ${mm(slab.topAt)} mm apart, ${num(slab.topLength, 2)} m each side.`]
        : [`বিমের ওপরে ${slab.mm} মিমি বাড়তি রড ${mm(slab.topAt)} মিমি পরপর, বিমের দুই পাশে ${num(slab.topLength, 2)} মিটার পর্যন্ত।`, `Over the beams: extra ${slab.mm} mm bars ${mm(slab.topAt)} mm apart, ${num(slab.topLength, 2)} m each side.`],
      [`রডের নিচে ${mm(slab.cover)} মিমি কভার ব্লক; ওপরের রড চেয়ার দিয়ে ধরে রাখুন।`, `${mm(slab.cover)} mm cover blocks under the bars; hold the top bars up on chairs.`],
      ...(slab.enough ? [] : [[`এই পুরুত্বে ভারের জন্য রড আরও কাছে লাগতে পারে; স্ল্যাব পুরু করুন বা প্রকৌশলীকে দেখান।`, `This slab may need closer bars for its load; make it thicker or ask the engineer.`] as Line]),
    ],
  });

  const mix = mixRatio(i);
  // Name the coarse aggregate actually used, and the overlap for the largest bar actually used (combined round, 2026-12-21).
  const khoa = aggregates(i).frame === 'brick';
  const coarse: [string, string] = khoa ? ['খোয়া', 'brick chips'] : ['পাথর', 'stone'];
  const sizes = Object.entries(steelBySize(i, r)).filter(([k, kg]) => k.startsWith('steel_') && kg > 0).map(([k]) => Number(k.slice(6)));
  const lapBar = sizes.length ? Math.max(...sizes) : 16;
  parts.push({
    id: 'general', title: ['সব কাজে', 'For all the work'], lines: [
      ['৫০০ গ্রেডের (B500) রড। রড আগুনে গরম করে বাঁকাবেন না।', 'Grade 500 (B500) bars. Never heat bars to bend them.'],
      [`কংক্রিট ১ : ${num(mix.sand)} : ${num(mix.stone)} (সিমেন্ট : বালু : ${coarse[0]}), প্রতি ঘনমিটারে ${num(i.cementPerM3 as number)} ব্যাগ সিমেন্ট; পানি যত কম সম্ভব। লিন কংক্রিট ১ : ৩ : ৬।`, `Concrete 1 : ${num(mix.sand)} : ${num(mix.stone)} (cement : sand : ${coarse[1]}), ${num(i.cementPerM3 as number)} bags of cement a cubic metre, with as little water as it needs. Lean concrete 1 : 3 : 6.`],
      [`রড জোড়া দিলে অন্তত ${DETAIL.lap} রডের ব্যাস (${lapBar} মিমি রডে ${mm((DETAIL.lap * lapBar) / 1000)} মিমি) একটার ওপর আরেকটা রাখুন।`, `Where bars are joined, overlap them by at least ${DETAIL.lap} bar widths (${mm((DETAIL.lap * lapBar) / 1000)} mm for ${lapBar} mm bars).`],
      ['ঢালাইয়ের সময় ভাইব্রেটর দিন। ঢালাইয়ের পর অন্তত ১৪ দিন পানি দিয়ে ভিজিয়ে রাখুন।', 'Use a vibrator while pouring. Keep the concrete wet for at least 14 days after.'],
      noBeams
        ? ['শাটারিং খোলা: ব্যান্ডের পাশ ২ দিন পর, স্ল্যাবের নিচ ১৪ দিন পর।', 'Remove the formwork: band sides after 2 days, under the slab after 14 days.']
        : ['শাটারিং খোলা: কলাম ও বিমের পাশ ২ দিন পর, স্ল্যাবের নিচ ১৪ দিন পর, বিমের নিচ ২১ দিন পর।', 'Remove the formwork: column and beam sides after 2 days, under the slab after 14 days, under the beams after 21 days.'],
    ],
  });
  return parts;
}
