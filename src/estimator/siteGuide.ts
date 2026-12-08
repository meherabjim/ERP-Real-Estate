/**
 * The guide an engineer gives the site: what the soil report means for the piles, and for each part of the frame
 * which bars to use, how many, how thick, and how far apart the rings go. It is worked out from the estimate's own
 * numbers, so it changes with the number of floors and with the soil report.
 *
 * It is for the budget and for planning the work. The engineer's signed drawings decide the real bars.
 *
 * Rules used for beams and slabs [VERIFY with the engineer]:
 * - Bars of grade 500 (B500), columns about 5 m apart (GRID.span), slab panels supported on all four sides.
 * - Loads (BNBC 2020 Part 6): concrete 24 kN/m³, brick wall 18 kN/m³, floor finish 1.5 kN/m², partitions 1 kN/m²,
 *   flats 2 kN/m² live load; factored 1.2 × dead + 1.6 × live.
 * - Slab: bending 0.05 × w × span² per metre (an inner panel of a continuous slab), 20 mm cover, at least 0.18% steel,
 *   10 mm bars no further apart than 2 × the slab thickness or 300 mm; extra top bars over the beams, a quarter of the
 *   span each side.
 * - Beam: the slab on both sides (two thirds of w × span), its own weight and a wall on it; bending w × span² / 10 at
 *   mid-span and over the columns; at least 1.4 / 500 of b × d; 40 mm cover; 10 mm two-leg stirrups at d / 4 (at most
 *   150 mm) for 2 × the depth from each column, and d / 2 (at most 300 mm) between.
 * - Strength: 0.9 × 500 MPa × 0.9 d. Shear and deflection are not checked here.
 */
import type { Inputs, Result } from './calc';
import { DETAIL, GRID } from './piling';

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
const LOAD = { concrete: 24, brick: 18, finish: 1.5, partitions: 1, live: 2 };
const barArea = (mm: number) => (Math.PI * mm * mm) / 4;
const down = (m: number, step = 0.025) => Math.floor(m / step + 1e-9) * step;
const mm = (m: number) => Math.round(m * 1000);
const num = (x: number, d = 1) => String(Number(x.toFixed(d)));

/** The concrete mix in parts by volume (cement : sand : stone), from the cement bags and the sand and stone in 1 m³. */
export function mixRatio(i: Inputs) {
  const cement = (i.cementPerM3 as number) * 0.0347; // a 50 kg bag is about 0.0347 m³
  const half = (x: number) => Math.round((x / cement) * 2) / 2;
  return { sand: half(i.sandPerM3 as number), stone: half(i.stonePerM3 as number) };
}

/** Slab bars: 10 mm bars, spaced for the bending, the least steel and the most spacing allowed. */
export function slabBars(i: Inputs) {
  const t = i.slabThickness as number;
  const d = t - 0.02 - 0.005;
  const w = 1.2 * (LOAD.concrete * t + LOAD.finish + LOAD.partitions) + 1.6 * LOAD.live;
  const moment = 0.05 * w * GRID.span ** 2; // kN·m per metre
  const need = Math.max((moment * 1e6) / (0.9 * FY * 0.9 * d * 1000), 0.0018 * 1000 * t * 1000); // mm² per metre
  const at = Math.max(0.1, down(Math.min((barArea(10) * 1000) / need / 1000, 2 * t, 0.3)));
  return { mm: 10, at, topLength: GRID.span / 4, cover: 0.02, thickness: t };
}

/** Beam bars: the bars at the bottom in the middle and at the top over the columns, and the stirrups. */
export function beamBars(i: Inputs) {
  const b = i.beamWidth as number; const h = i.beamDepth as number; const t = i.slabThickness as number;
  const d = h - 0.04 - 0.01 - 0.008;
  const slab = 1.2 * (LOAD.concrete * t + LOAD.finish + LOAD.partitions) + 1.6 * LOAD.live;
  const wall = LOAD.brick * (i.wallThickness as number) * Math.max(0, (i.wallHeight as number) - h);
  const w = slab * GRID.span * (2 / 3) + 1.2 * (LOAD.concrete * b * Math.max(0, h - t) + wall);
  const moment = (w * GRID.span ** 2) / 10;
  const need = Math.max((moment * 1e6) / (0.9 * FY * 0.9 * d * 1000), (1.4 / FY) * b * d * 1e6);
  const pick = (bar: number) => Math.max(2, Math.ceil(need / barArea(bar) - 1e-9));
  const bar = pick(16) <= 4 ? 16 : 20;
  const count = pick(bar);
  const close = Math.max(0.075, down(Math.min(d / 4, 0.15)));
  const at = Math.max(close, down(Math.min(d / 2, 0.3)));
  return { width: b, depth: h, bar, bottom: count, top: count, stirrup: 10, close, closeLength: 2 * h, at, cover: 0.04 };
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
  if (soil && !hole) {
    soilLines.push([
      `মাটির রিপোর্টে বোরহোলের তথ্য নেই, তাই একটি পাইল ${num(perPileKn ?? 0, 0)} কিলোনিউটন ভার নেবে ধরে হিসাব করা হয়েছে।`,
      `The soil report has no borehole data, so one pile is taken to carry ${num(perPileKn ?? 0, 0)} kN.`,
    ]);
  } else if (!soil || !hole) {
    soilLines.push([
      `মাটির রিপোর্ট নেই, তাই একটি পাইল ${num(perPileKn ?? 0, 0)} কিলোনিউটন ভার নেবে ধরে হিসাব করা হয়েছে। রিপোর্ট দিলে পাইলের মাপ, দৈর্ঘ্য ও সংখ্যা নিজে বদলাবে।`,
      `There is no soil report, so one pile is taken to carry ${num(perPileKn ?? 0, 0)} kN. With a report, the pile size, length and number change by themselves.`,
    ]);
  } else {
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
    const water = hole.groundwater_m ?? soil.groundwater;
    if (water != null) {
      soilLines.push([
        `মাটির নিচে পানি ${num(water)} মিটারে। বোরিংয়ের সময় গর্ত বেন্টোনাইট বা পানি ভরা রেখে খাড়া রাখুন, আর ওপরে ক্যাসিং পাইপ দিন।`,
        `Groundwater is at ${num(water)} m. Keep the bore full of bentonite or water while boring so it does not cave in, with a casing pipe at the top.`,
      ]);
    }
    if (p) {
      const tip = layerAt(hole.layers, p.length);
      if (tip) soilLines.push([`পাইলের তলা ${num(p.length)} মিটারে পড়বে: ${tip.soil}।`, `The pile tip is at ${num(p.length)} m, in ${tip.soil_en || tip.soil}.`]);
    }
    if (fromReport && p && perPileKn) {
      soilLines.push([
        `রিপোর্ট অনুযায়ী ${mm(p.width)} মিমি × ${num(p.length)} মিটার পাইল সবচেয়ে কম খরচে ভার নেয়: একটি পাইল ${num(perPileKn, 0)} কিলোনিউটন। এটি কড়া হিসাবের নিরাপদ ভার: সবচেয়ে দুর্বল বোরহোল, রিপোর্টের সবচেয়ে কড়া নিরাপত্তা গুণক${soil.fs ? ` (${num(soil.fs)})` : ''}, আর পাইল লোড টেস্ট না হলে অর্ধেক।`,
        `By the report, a ${mm(p.width)} mm × ${num(p.length)} m pile carries the load for the least cost: ${num(perPileKn, 0)} kN a pile. This is the strict safe load: the weakest borehole, the report's strictest safety factor${soil.fs ? ` (${num(soil.fs)})` : ''}, and half of it until a pile load test is done.`,
      ]);
    }
  }
  parts.push({ id: 'soil', title: ['মাটি ও পাইল', 'Soil and piles'], lines: soilLines });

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

  if (f.caps) {
    const c = DETAIL.cap;
    // Caps of the same size are one line, wherever their columns are.
    const sizes = new Map<string, { caps: number; piles: number; a: number; b: number; h: number }>();
    for (const g of f.caps.groups) {
      const key = `${g.piles}-${g.a}-${g.b}-${g.h}`;
      const s = sizes.get(key);
      if (s) s.caps += g.caps; else sizes.set(key, { caps: g.caps, piles: g.piles, a: g.a, b: g.b, h: g.h });
    }
    const lines: Line[] = [...sizes.values()].map((g) => [
      `${g.caps}টি ক্যাপ, প্রতিটিতে ${g.piles}টি পাইল: ${num(g.a, 2)} × ${num(g.b, 2)} মিটার, ${num(g.h, 2)} মিটার গভীর।`,
      `${g.caps} ${g.caps === 1 ? 'cap' : 'caps'} of ${g.piles} piles: ${num(g.a, 2)} × ${num(g.b, 2)} m, ${num(g.h, 2)} m deep.`,
    ] as Line);
    lines.push(
      [`নিচে ${c.bottom} মিমি রড দুই দিকেই ${mm(c.bottomAt)} মিমি পরপর, দুই মাথা ওপরে বাঁকানো; ওপরে ${c.top} মিমি রড দুই দিকেই ${mm(c.topAt)} মিমি পরপর।`, `Bottom: ${c.bottom} mm bars ${mm(c.bottomAt)} mm apart both ways, bent up at the ends; top: ${c.top} mm bars ${mm(c.topAt)} mm apart both ways.`],
      [`রডের বাইরে ${mm(c.cover)} মিমি কংক্রিট; নিচে আগে ${mm(c.lean)} মিমি ঢালাই (লিন কংক্রিট) দিন। পাইলের মাথা ক্যাপের ভেতর ৭৫ মিমি ঢুকবে।`, `${mm(c.cover)} mm of concrete outside the bars; first a ${mm(c.lean)} mm layer of lean concrete. Pile heads go 75 mm into the cap.`],
    );
    parts.push({ id: 'caps', title: ['পাইল ক্যাপ', 'Pile caps'], lines });
  }

  if (f.column) {
    const c = f.column;
    const main = c.bars[0];
    parts.push({
      id: 'columns', title: ['কলাম', 'Columns'], lines: [
        [`প্রতি তলায় ${c.count}টি কলাম, ${mm(c.width)} × ${mm(c.depth)} মিমি।`, `${c.count} columns a floor, ${mm(c.width)} × ${mm(c.depth)} mm.`],
        [`মূল রড: ${main.count}টি ${main.mm} মিমি; ক্যাপের ভেতর থেকে শুরু, প্রতি তলায় ${mm((DETAIL.lap * main.mm) / 1000)} মিমি জোড়া, জোড়াগুলো একই জায়গায় নয়।`, `Main bars: ${main.count} of ${main.mm} mm, starting inside the cap, joined at each floor with a ${mm((DETAIL.lap * main.mm) / 1000)} mm overlap, not all at the same level.`],
        [`রিং: ${c.ties.mm} মিমি, প্রতি তলার নিচে ও ওপরে ${mm(c.ties.closeLength)} মিমি জায়গায় ${mm(c.ties.closeAt)} মিমি পরপর, মাঝে ${mm(c.ties.at)} মিমি পরপর; মাথা ১৩৫° বাঁকানো।`, `Ties: ${c.ties.mm} mm, ${mm(c.ties.closeAt)} mm apart for ${mm(c.ties.closeLength)} mm at the bottom and top of each floor, ${mm(c.ties.at)} mm apart between; ends bent 135°.`],
        [`রডের বাইরে ${mm(DETAIL.column.cover)} মিমি কংক্রিট।`, `${mm(DETAIL.column.cover)} mm of concrete outside the bars.`],
      ],
    });
  }

  const beam = beamBars(i);
  parts.push({
    id: 'beams', title: ['বিম', 'Beams'], lines: [
      [`বিম ${mm(beam.width)} × ${mm(beam.depth)} মিমি (স্ল্যাবসহ), কলাম থেকে কলাম প্রায় ${num(GRID.span, 0)} মিটার।`, `Beams ${mm(beam.width)} × ${mm(beam.depth)} mm (with the slab), about ${num(GRID.span, 0)} m from column to column.`],
      [`নিচে ${beam.bottom}টি ${beam.bar} মিমি রড পুরো দৈর্ঘ্যে; ওপরে ${beam.top}টি ${beam.bar} মিমি, কলামের দুই পাশে স্প্যানের এক-চতুর্থাংশ পর্যন্ত বাড়তি রডসহ।`, `Bottom: ${beam.bottom} bars of ${beam.bar} mm, full length; top: ${beam.top} of ${beam.bar} mm, with extra bars a quarter of the span each side of the columns.`],
      [`রিং: ${beam.stirrup} মিমি, কলামের মুখ থেকে ${mm(beam.closeLength)} মিমি পর্যন্ত ${mm(beam.close)} মিমি পরপর, মাঝে ${mm(beam.at)} মিমি পরপর।`, `Stirrups: ${beam.stirrup} mm, ${mm(beam.close)} mm apart for ${mm(beam.closeLength)} mm from each column face, ${mm(beam.at)} mm apart in the middle.`],
      [`রডের বাইরে ${mm(beam.cover)} মিমি কংক্রিট। নিচের রড কলামের ওপর জোড়া দেবেন না, ওপরের রড স্প্যানের মাঝে জোড়া দিন।`, `${mm(beam.cover)} mm of concrete outside the bars. Join bottom bars away from the columns and top bars in the middle of the span.`],
    ],
  });

  const slab = slabBars(i);
  parts.push({
    id: 'slab', title: ['ছাদ (স্ল্যাব)', 'Slab'], lines: [
      [`স্ল্যাব ${mm(slab.thickness)} মিমি পুরু।`, `The slab is ${mm(slab.thickness)} mm thick.`],
      [`নিচে ${slab.mm} মিমি রড দুই দিকেই ${mm(slab.at)} মিমি পরপর।`, `Bottom: ${slab.mm} mm bars ${mm(slab.at)} mm apart both ways.`],
      [`বিমের ওপরে ${slab.mm} মিমি বাড়তি রড ${mm(slab.at)} মিমি পরপর, বিমের দুই পাশে ${num(slab.topLength, 2)} মিটার পর্যন্ত।`, `Over the beams: extra ${slab.mm} mm bars ${mm(slab.at)} mm apart, ${num(slab.topLength, 2)} m each side.`],
      [`রডের নিচে ${mm(slab.cover)} মিমি কভার ব্লক; ওপরের রড চেয়ার দিয়ে ধরে রাখুন।`, `${mm(slab.cover)} mm cover blocks under the bars; hold the top bars up on chairs.`],
    ],
  });

  const mix = mixRatio(i);
  parts.push({
    id: 'general', title: ['সব কাজে', 'For all the work'], lines: [
      ['৫০০ গ্রেডের (B500) রড। রড আগুনে গরম করে বাঁকাবেন না।', 'Grade 500 (B500) bars. Never heat bars to bend them.'],
      [`কংক্রিট ১ : ${num(mix.sand)} : ${num(mix.stone)} (সিমেন্ট : বালু : পাথর), প্রতি ঘনমিটারে ${num(i.cementPerM3 as number)} ব্যাগ সিমেন্ট; পানি যত কম সম্ভব। লিন কংক্রিট ১ : ৩ : ৬।`, `Concrete 1 : ${num(mix.sand)} : ${num(mix.stone)} (cement : sand : stone), ${num(i.cementPerM3 as number)} bags of cement a cubic metre, with as little water as it needs. Lean concrete 1 : 3 : 6.`],
      [`রড জোড়া দিলে অন্তত ${DETAIL.lap} রডের ব্যাস (১৬ মিমি রডে ${mm((DETAIL.lap * 16) / 1000)} মিমি) একটার ওপর আরেকটা রাখুন।`, `Where bars are joined, overlap them by at least ${DETAIL.lap} bar widths (${mm((DETAIL.lap * 16) / 1000)} mm for 16 mm bars).`],
      ['ঢালাইয়ের সময় ভাইব্রেটর দিন। ঢালাইয়ের পর অন্তত ১৪ দিন পানি দিয়ে ভিজিয়ে রাখুন।', 'Use a vibrator while pouring. Keep the concrete wet for at least 14 days after.'],
      ['শাটারিং খোলা: কলাম ও বিমের পাশ ২ দিন পর, স্ল্যাবের নিচ ১৪ দিন পর, বিমের নিচ ২১ দিন পর।', 'Remove the formwork: column and beam sides after 2 days, under the slab after 14 days, under the beams after 21 days.'],
    ],
  });
  return parts;
}
