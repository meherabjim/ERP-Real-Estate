/**
 * The owner's guide printed with the estimate: the order of the work, the checks at each stage, the common mistakes
 * and ways to save. Plain words and no promises; it is filled with what the estimate knows (floors, piles, days).
 * [VERIFY with the engineer: the engineer's and RAJUK's own instructions come first.]
 */
import { BORING_SPACING, LARGE_BUILDING_FLOORS, type Inputs } from './calc';
import type { Text } from './fields';
import { columnGrid } from './piling';
import type { Phase } from './reportParts';

const t = (bn: string, en: string): Text => ({ bn, en });

/**
 * The boreholes a soil test should have: a grid over the building at BNBC 2020's spacing (calc.ts BORING_SPACING, for
 * the building's size and how much the soil varies), at least 2 [VERIFY with the engineer].
 */
export function boreholesFor(i: Inputs): number {
  const spacing = BORING_SPACING[Number(i.floors) >= LARGE_BUILDING_FLOORS ? 'large' : 'small'][String(i.soilVariability ?? 'average')] ?? 30;
  const g = columnGrid(i);
  const along = (m: number) => Math.ceil(Math.max(0, m) / spacing - 1e-9) + 1;
  return Math.max(2, along(g.lengthM) * along(g.widthM));
}

export interface OwnerGuide {
  order: { step: Text; days: number | null }[];
  checks: Text[];
  mistakes: Text[];
  savings: Text[];
}

/** `phases` is the timeline of the printed estimate (reportParts.ts timeline), for the days of each step. */
export function ownerGuide(i: Inputs, phases: Phase[]): OwnerGuide {
  const days = (id: Phase['id']) => phases.find((p) => p.id === id)?.days ?? null;
  // A step of 0 days is left out (owner, 2026-12-21).
  const shown = (step: OwnerGuide['order'][number]) => step.days !== 0;
  const piles = Number(i.pileCount) || 0;
  const floors = Number(i.floors) || 1;
  const holes = boreholesFor(i);
  const order: OwnerGuide['order'] = [
    { step: t(`মাটি পরীক্ষা: অন্তত ${holes}টি বোরহোল, সই করা রিপোর্টসহ।`, `Soil test: at least ${holes} boreholes, with a signed report.`), days: null },
    { step: t('লাইসেন্সপ্রাপ্ত স্থপতি ও কাঠামো প্রকৌশলী দিয়ে নকশা।', 'Architectural and structural design by a licensed architect and structural engineer.'), days: null },
    { step: t('রাজউক বা স্থানীয় কর্তৃপক্ষের অনুমোদন।', 'Approval from RAJUK or the local authority.'), days: null },
    { step: t('জরিপ, সীমানা চিহ্ন ও সাইট তৈরি।', 'Survey, setting out and site set-up.'), days: null },
    ...(piles > 0 ? [
      { step: t(`পাইলিং: ${piles}টি পাইল।`, `Piling: ${piles} piles.`), days: days('piling') },
      { step: t('পাইল ইন্টিগ্রিটি টেস্ট, আর নকশার ভারের ২ গুণ পর্যন্ত স্ট্যাটিক লোড টেস্ট (জাতীয় বিল্ডিং কোড)।', 'Pile integrity tests, and a static load test to twice the design load (BNBC).'), days: null },
      { step: t('পাইল ক্যাপ ও গ্রেড বিম।', 'Pile caps and grade beams.'), days: days('foundation') },
    ] : [
      { step: t('ফুটিং বা র‍্যাফট ও গ্রেড বিম।', 'Footings or raft and grade beams.'), days: days('foundation') },
    ]),
    { step: t(`কাঠামো, তলা ধরে ধরে (${floors} তলা)।`, `The frame, floor by floor (${floors} ${floors === 1 ? 'floor' : 'floors'}).`), days: days('frame') },
    { step: t('ইটের গাঁথনি (প্লাস্টারসহ সময়)।', 'Brickwork (the time includes the plaster).'), days: days('brickPlaster') },
    { step: t('পানি, স্যানিটারি ও বিদ্যুতের লাইন।', 'Plumbing and electrical lines.'), days: days('services') },
    { step: t('প্লাস্টার, গাঁথনির পেছনে পেছনে।', 'Plaster, following the brickwork.'), days: null },
    { step: t('ফিনিশিং: টাইলস, রং, দরজা-জানালা।', 'Finishes: tiles, paint, doors and windows.'), days: days('finishes') },
  ];
  const checks: Text[] = [
    t('মাটির রিপোর্টে প্রকৌশলীর সই আছে কিনা।', 'The soil report is signed by the engineer.'),
    t('কাঠামোর নকশায় লাইসেন্সপ্রাপ্ত প্রকৌশলীর সই আছে কিনা।', 'The structural drawings are signed by a licensed engineer.'),
    ...(piles > 0 ? [t('পাইলের টেস্টের ফল ঠিক না আসা পর্যন্ত পরের কাজ নয়।', 'No further work until the pile tests have passed.')] : []),
    t('প্রতিটি ঢালাইয়ের সিলিন্ডার বা কিউব টেস্ট, ৭ ও ২৮ দিনে।', 'Cylinder or cube tests of every pour, at 7 and 28 days.'),
    t('প্রতি ব্যাচ কংক্রিটের স্লাম্প টেস্ট।', 'A slump test of each batch of concrete.'),
    t('রডের মিল সার্টিফিকেট: গ্রেড 500W (BDS ISO 6935-2)। ওজন মেপে দেখুন: প্রতি মিটারে d²/162 কেজি (d মিলিমিটারে)।', 'The rod mill certificate: grade 500W (BDS ISO 6935-2). Check the weight: d²/162 kg per metre (d in mm).'),
    t('সিমেন্টের ব্র্যান্ড ও তৈরির তারিখ।', 'The cement brand and the date it was made.'),
    t('ইটের শ্রেণি আর পানি শোষণ।', 'The brick class and its water absorption.'),
    t('কিউরিং অন্তত ৭ দিন, ছাদে আরও বেশি।', 'Curing for at least 7 days, longer for slabs.'),
    t('প্রকৌশলী না বলা পর্যন্ত ঠেকনা (প্রপ) সরাবেন না।', 'Keep the props until the engineer allows their removal.'),
  ];
  const mistakes: Text[] = [
    t('একটি বোরহোল, বা মাটি পরীক্ষাই না করা।', 'One borehole, or no soil test at all.'),
    t('অনুমোদন ছাড়া নির্মাণ।', 'Building without approval.'),
    t('পাইলের টেস্ট বাদ দেওয়া।', 'Skipping the pile tests.'),
    t('পরে প্রকৌশলীকে না জানিয়ে তলা বাড়ানো বা কলাম বদলানো।', 'Adding floors or changing columns later without the engineer.'),
    t('লবণাক্ত বা কাদামিশ্রিত বালি।', 'Salty or muddy sand.'),
    t('মরিচা ধরা বা ওজনে কম রড।', 'Rusty or underweight rod.'),
    t('মসলায় বেশি পানি।', 'Too much water in the mix.'),
    t('ঠিকমতো কিউরিং না করা।', 'Poor curing.'),
  ];
  const savings: Text[] = [
    ...(piles > 0 ? [t('পাইল লোড টেস্ট: টেস্টের খরচ লাগে, কিন্তু নিরাপত্তা গুণক কমে বলে পাইল কম লাগতে পারে।', 'A pile load test: the test costs money, but it can save piles, as the safety factor comes down.')] : []),
    ...(piles > 0 ? [t('বড় ব্যাসের কম পাইল, না ছোট ব্যাসের বেশি পাইল: খরচ আর ভবনের নিচে জায়গা দুটোই মিলিয়ে দেখুন।', 'Larger piles or more of them: compare both the cost and the room under the building.')] : []),
    t('রড ও সিমেন্ট একসাথে বেশি কেনা: দাম কম পড়ে, কিন্তু রাখার জায়গা ও টাকা আগে লাগে, আর সিমেন্ট বেশিদিন রাখা যায় না।', 'Buying rod and cement in bulk: a lower price, but it needs storage and money up front, and cement does not keep long.'),
    t('ইটের বদলে ব্লক: দেয়াল হালকা ও দ্রুত হয়, তবে ভালো মিস্ত্রি ও মানসম্মত ব্লক লাগে।', 'Blocks instead of bricks: lighter and faster walls, but they need good masons and good blocks.'),
    t('এখন কম তলা, কিন্তু বেশি তলার মতো ভিত্তি: এখন খরচ বেশি, পরে তলা তোলা সহজ ও নিরাপদ।', 'Fewer floors now on a foundation made for more: it costs more now, and adding floors later is easier and safer.'),
  ];
  return { order: order.filter(shown), checks, mistakes, savings };
}
