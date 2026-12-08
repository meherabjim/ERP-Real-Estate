/**
 * Labels, units and help text for every estimator input, grouped for the form.
 * Default values and limits come from the database (estimator_inputs, rates and
 * crew_templates), so an admin can change the defaults. The values here only fill
 * gaps and are checked against the database by a test.
 *
 * tag: 'example' = example market rate, 'assumed' = no verified source
 */
export type Text = { bn: string; en: string };
export type InputValue = number | string | boolean | number[] | null;
export type Source = 'engineer' | 'architect' | 'soilCompany' | 'contractor' | 'admin';
export interface InputField {
  key: string;
  value: InputValue;
  min: number;
  max: number;
  unit: string;
  source: Source;
  label: Text;
  why: Text;
  type: 'number' | 'select' | 'text' | 'checkbox' | 'depths';
  integer?: boolean;
  optional?: boolean;
  /** Left empty, it counts as 0: a room nobody wants is simply left empty. */
  emptyIsZero?: boolean;
  noConfirm?: boolean;
  /** Kept so older estimates still open, but not shown: the value now comes from somewhere else. */
  hidden?: boolean;
  /** Part of the foundation design, which must come from the structural engineer. */
  design?: boolean;
  tag?: 'example' | 'assumed';
  options?: Record<string, Text>;
}
export interface Section { id: string; name: Text; note?: Text; fields: InputField[] }

const f = (
  key: string, value: InputValue, min: number, max: number, unit: string, source: Source,
  label: [string, string], why: [string, string], extra: Partial<InputField> = {},
): InputField => ({
  key, value, min, max, unit, source,
  label: { bn: label[0], en: label[1] },
  why: { bn: why[0], en: why[1] },
  type: 'number',
  ...extra,
});
const INT: Partial<InputField> = { integer: true };
/** A number of rooms: whole, and empty means none. */
const ROOMS: Partial<InputField> = { integer: true, emptyIsZero: true };
const ASSUMED: Partial<InputField> = { tag: 'assumed' };
const EXAMPLE: Partial<InputField> = { tag: 'example' };
const DESIGN: Partial<InputField> = { design: true };

const LABOUR_TASKS: [string, number, number, string, number, string, string][] = [
  // key, crew, output per day, unit, highest allowed output, Bangla, English
  ['Piling', 8, 1, 'piles/day', 20, 'পাইলিং', 'Piling'],
  ['Concrete', 12, 4, 'm³/day', 200, 'কংক্রিট', 'Concrete'],
  ['Brick', 6, 2.5, 'm³/day', 100, 'ইটের গাঁথনি', 'Brickwork'],
  ['Plaster', 6, 30, 'm²/day', 1000, 'প্লাস্টার', 'Plaster'],
  ['Tile', 4, 15, 'm²/day', 500, 'টাইলস', 'Tiling'],
];

export const SECTIONS: Section[] = [
  {
    id: 'layout', name: { bn: 'লেআউট', en: 'Layout' },
    fields: [
      f('floors', 1, 1, 20, '', 'architect', ['কত তলা', 'Number of floors'],
        ['অনুমোদিত নকশা অনুযায়ী তলার সংখ্যা। বিম, কলাম, স্ল্যাব, দেয়াল, প্লাস্টার ও টাইলস এই সংখ্যা দিয়ে গুণ হয়, কিন্তু পাইল ও পাইল ক্যাপ হয় না। ভুল হলে পুরো হিসাব ভুল হবে।', 'Number of floors in the approved drawing. Beams, columns, slabs, walls, plaster and tiles are multiplied by it, but piles and pile caps are not. If wrong, the whole estimate is wrong.'], INT),
      f('units', 2, 1, 20, '', 'architect', ['প্রতি তলায় ইউনিট', 'Units per floor'],
        ['প্রতি তলায় পাশাপাশি কয়টি ইউনিট আছে। ভুল হলে মেঝে, স্ল্যাব ও টাইলসের হিসাব সরাসরি ভুল হবে।', 'How many units sit side by side on each floor. If wrong, floor, slab and tile quantities are all wrong.'], INT),
      f('unitArea', 1500, 100, 10000, 'sq ft', 'architect', ['প্রতি ইউনিটের আয়তন', 'Area per unit'],
        ['একটি ইউনিটের মোট আয়তন। ভুল হলে স্ল্যাব, টাইলস ও প্রতি বর্গফুট খরচ ভুল হবে।', 'Total area of one unit. If wrong, slab, tiles and cost per sq ft are wrong.']),
      f('carpetArea', null, 50, 10000, 'sq ft', 'architect', ['প্রতি ইউনিটের কার্পেট এরিয়া', 'Carpet area per unit'],
        ['ইউনিটের ভেতরের ব্যবহারযোগ্য মেঝে। শুধু প্রতি বর্গফুটের আলাদা খরচ দেখাতে লাগে।', 'The usable floor inside one unit. Only used to show a separate cost per sq ft.'], { optional: true }),
      f('bedrooms', 3, 0, 10, '', 'architect', ['বেডরুম (প্রতি ইউনিট)', 'Bedrooms (per unit)'],
        ['প্রতি ইউনিটে বেডরুমের সংখ্যা। সমন্বয় চালু থাকলে এটি দেয়ালের দৈর্ঘ্য বদলায়; ভুল হলে ইটের হিসাব ভুল হবে।', 'Bedrooms in each unit. With adjustment on, this changes the wall length; if wrong, bricks are wrong.'], ROOMS),
      f('washrooms', 3, 0, 10, '', 'architect', ['ওয়াশরুম (প্রতি ইউনিট)', 'Washrooms (per unit)'],
        ['প্রতি ইউনিটে ওয়াশরুমের সংখ্যা। ভুল হলে দেয়ালের হিসাব ভুল হতে পারে; স্যানিটারি ফিটিংস এই হিসাবে নেই।', 'Washrooms in each unit. If wrong, wall quantities may be wrong; sanitary fittings are not in this estimate.'], ROOMS),
      f('kitchens', 1, 0, 5, '', 'architect', ['রান্নাঘর (প্রতি ইউনিট)', 'Kitchens (per unit)'],
        ['প্রতি ইউনিটে রান্নাঘরের সংখ্যা। ভুল হলে দেয়ালের হিসাব ভুল হতে পারে; কেবিনেট এই হিসাবে নেই।', 'Kitchens in each unit. If wrong, wall quantities may be wrong; cabinets are not in this estimate.'], ROOMS),
      f('balconies', 2, 0, 10, '', 'architect', ['বারান্দা (প্রতি ইউনিট)', 'Balconies (per unit)'],
        ['প্রতি ইউনিটে বারান্দার সংখ্যা। ভুল হলে দেয়ালের হিসাব ভুল হতে পারে; রেলিং এই হিসাবে নেই।', 'Balconies in each unit. If wrong, wall quantities may be wrong; railings are not in this estimate.'], ROOMS),
    ],
  },
  {
    id: 'soil', name: { bn: 'মাটি', en: 'Soil' },
    fields: [
      f('plotKatha', null, 0.5, 100, 'katha', 'admin', ['প্লটের আয়তন', 'Plot area'],
        ['দলিল ও জরিপ থেকে নিন (1 কাঠা = 720 বর্গফুট)। না থাকলে প্লট ছোট কি না এবং ভবনটি জমিতে ধরবে কি না ঠিকভাবে বোঝা যাবে না।', 'Take it from the deed and survey (1 katha = 720 sq ft). Without it, the app cannot properly tell if the plot is small or if the building fits.'], { optional: true }),
      f('boreholes', 2, 1, 20, '', 'soilCompany', ['বোরহোলের সংখ্যা', 'Number of boreholes'],
        ['কয়টি স্থানে মাটি পরীক্ষা হবে। কম হলে দুর্বল মাটির স্তর ধরা না-ও পড়তে পারে।', 'How many points are bored. Too few may miss a weak soil layer.'], { ...INT, hidden: true }),
      f('boreDepths', [20, 20], 5, 60, 'm', 'soilCompany', ['প্রতিটি বোরহোলের গভীরতা', 'Depth of each borehole'],
        ['প্রতিটি বোরহোল কত গভীর। পাইলের তলার নিচ পর্যন্ত তথ্য না থাকলে পাইলের নকশা অনিরাপদ হতে পারে।', 'How deep each borehole goes. Without data below the pile tip, the pile design may be unsafe.'], { type: 'depths', hidden: true }),
      f('soilVariability', '', 0, 0, '', 'soilCompany', ['মাটির স্তর কতটা একরকম', 'Soil uniformity'],
        ['এটি বোরহোলের দূরত্ব ঠিক করতে লাগে। ভুল হলে বোরিং কম হতে পারে।', 'Used to set borehole spacing. If wrong, there may be too few borings.'],
        { type: 'select', optional: true, options: { uniform: { bn: 'একরকম', en: 'Uniform' }, average: { bn: 'মাঝারি', en: 'Average' }, erratic: { bn: 'অনিয়মিত', en: 'Erratic' } } }),
      f('buildingSize', 'small', 0, 0, '', 'engineer', ['ভবনের আকার (বোরিং নির্দেশনার জন্য)', 'Building size (for boring guidance)'],
        ['ছোট বা বড় ভবনের জন্য বোরিংয়ের দূরত্ব আলাদা। ভুল হলে ভুল নির্দেশনা দেখাবে।', 'Boring spacing differs for small and large buildings. If wrong, the wrong guidance is shown.'],
        { type: 'select', options: { small: { bn: 'ছোট', en: 'Small' }, large: { bn: 'বড়', en: 'Large' } }, hidden: true }),
      f('soilSummary', '', 0, 500, '', 'soilCompany', ['মাটির ধরনের সারসংক্ষেপ', 'Soil type summary'],
        ['রিপোর্টের মূল কথা: মাটির স্তর, SPT মান ও পানির স্তর। ভুল হলে ফাউন্ডেশন সম্পর্কে ভুল ধারণা হবে।', 'Key points of the report: layers, SPT values and water table. If wrong, it gives a false picture of the ground.'], { type: 'text', optional: true }),
    ],
  },
  {
    id: 'piling', name: { bn: 'পাইলিং', en: 'Piling' },
    fields: [
      f('pileCount', 60, 0, 500, '', 'engineer', ['পাইলের সংখ্যা', 'Pile count'],
        ['এটি শুধু প্রাথমিক মান; প্রকৌশলীর নকশা দিয়ে বদলান। ভুল হলে খরচ ও নিরাপত্তা দুটোই ঝুঁকিতে পড়ে।', 'Only a starting value only; replace it with the engineer’s design. If wrong, both cost and safety are at risk.'], { ...INT, ...DESIGN }),
      f('pileDia', 0.508, 0.25, 1.5, 'm', 'engineer', ['পাইলের ব্যাস বা প্রস্থ', 'Pile diameter or width'],
        ['গোল পাইলের ব্যাস, বা চারকোনা পাইলের এক পাশের মাপ। আয়তন ব্যাসের বর্গের সাথে বাড়ে, তাই ছোট ভুলেও হিসাব অনেক বদলায়।', 'The diameter of a round pile, or one side of a square pile. Volume grows with its square, so a small error matters a lot.'], DESIGN),
      f('pileLength', 18.3, 3, 40, 'm', 'engineer', ['পাইলের দৈর্ঘ্য', 'Pile length'],
        ['মাটি পরীক্ষার ভিত্তিতে প্রকৌশলী ঠিক করেন। কম হলে ভবন বসে যাওয়ার ঝুঁকি থাকে।', 'Set by the engineer from the soil test. If too short, the building may settle.'], DESIGN),
      f('pileType', 'bored', 0, 0, '', 'engineer', ['পাইলের ধরন', 'Pile type'],
        ['বোরড পাইল সাইটে ঢালাই হয়, প্রিকাস্ট আগে তৈরি হয়। ধরন বদলালে পাইলিং কাজের দর বদলায়। পাইলের আকৃতি নিচে আলাদা করে দিন; ভুল হলে খরচ ভুল হবে।', 'Bored piles are cast on site; precast piles are made beforehand. The type changes the piling work rate. Set the shape separately below; if wrong, the cost is wrong.'],
        { ...DESIGN, type: 'select', options: { bored: { bn: 'বোরড (কাস্ট-ইন-সিটু)', en: 'Bored (cast in place)' }, precast: { bn: 'প্রিকাস্ট', en: 'Precast' } } }),
      f('pileShape', 'round', 0, 0, '', 'engineer', ['পাইলের আকৃতি', 'Pile shape'],
        ['বোরড পাইল গোল হয়, প্রিকাস্ট পাইল অনেক সময় চারকোনা হয়। চারকোনা পাইলকে গোল ধরলে কংক্রিট প্রায় 21% কম আসে।', 'Bored piles are round, and precast piles are often square. Treating a square pile as round leaves out about 21% of its concrete.'],
        { ...DESIGN, type: 'select', options: { round: { bn: 'গোল', en: 'Round' }, square: { bn: 'চারকোনা', en: 'Square' } } }),
      f('buildingLoad', null, 1, 1000000, 'kN', 'engineer', ['পাইলের ওপর ভবনের মোট লোড', 'Total building load on the piles'],
        ['কাঠামো প্রকৌশলীর হিসাব করা মোট লোড (সব তলা, মানুষ, আসবাব ও ফিনিশিংসহ)। না থাকলে পাইলের সংখ্যা ঠিকভাবে যাচাই করা যায় না।', 'The total load calculated by the structural engineer, with all floors, people, furniture and finishes. Without it, the number of piles cannot be checked properly.'], { optional: true, design: true }),
      f('pileLabourIncluded', true, 0, 0, '', 'contractor', ['পাইলিংয়ের দরে শ্রমিকের মজুরি ধরা আছে', 'The piling rate includes labour'],
        ['টিক থাকলে এবং পাইলিংয়ের দর দেওয়া থাকলে, পাইলের মালামালের ওপর আলাদা শ্রমিক খরচ যোগ হয় না। ভুল হলে মজুরি দুইবার গোনা হবে বা বাদ পড়বে।', 'When ticked and a piling rate is entered, no extra labour is added to the pile materials. If wrong, labour is counted twice or left out.'], { type: 'checkbox' }),
    ],
  },
  {
    id: 'structure', name: { bn: 'কাঠামো', en: 'Structure' },
    fields: [
      f('slabThickness', 0.125, 0.1, 0.2, 'm', 'engineer', ['স্ল্যাবের পুরুত্ব', 'Slab thickness'],
        ['ছাদের ঢালাইয়ের পুরুত্ব। কম হলে ফাটল বা দেবে যাওয়ার ঝুঁকি, বেশি হলে খরচ ও ভার বাড়ে।', 'Thickness of the slab. Too thin risks cracks and sagging; too thick adds cost and load.']),
      f('beamLength', 200, 0, 5000, 'm', 'engineer', ['প্রতি তলায় বিমের মোট দৈর্ঘ্য', 'Total beam length per floor'],
        ['এক কলামের মুখ থেকে পরের কলামের মুখ পর্যন্ত মাপুন, নইলে কলামের অংশ দুইবার গোনা হবে। এক তলার সব বিমের যোগফল দিন। ভুল হলে কংক্রিট ও রডের হিসাব ভুল হবে।', 'Measure from the face of one column to the face of the next, or the part inside the columns is counted twice. Add up all the beams on one floor. If wrong, concrete and steel are wrong.']),
      f('beamWidth', 0.23, 0.15, 0.6, 'm', 'engineer', ['বিমের প্রস্থ', 'Beam width'],
        ['বিমের চওড়া দিক। ভুল হলে বিমের শক্তি ও কংক্রিটের পরিমাণে প্রভাব পড়ে।', 'Width of the beam. If wrong, beam strength and concrete volume are affected.']),
      f('beamDepth', 0.45, 0.2, 1, 'm', 'engineer', ['বিমের গভীরতা', 'Beam depth'],
        ['স্ল্যাবসহ পুরো গভীরতা দিন। স্ল্যাবের ভেতরের অংশ অ্যাপ নিজে বাদ দেয়, তাই দুইবার গোনা হয় না। ভুল হলে শক্তি ও খরচে প্রভাব পড়ে।', 'Enter the full depth, including the slab. The app leaves out the part inside the slab, so it is not counted twice. If wrong, strength and cost are affected.']),
      f('columnCount', 24, 0, 200, '', 'engineer', ['প্রতি তলায় কলামের সংখ্যা', 'Columns per floor'],
        ['এক তলার মোট কলাম। ভুল হলে কংক্রিট, রড ও কাঠামোর নিরাপত্তায় প্রভাব পড়ে।', 'Columns on one floor. If wrong, concrete, steel and structural safety are affected.'], INT),
      f('columnWidth', 0.3, 0.2, 1, 'm', 'engineer', ['কলামের প্রস্থ', 'Column width'],
        ['কলামের এক পাশের মাপ। ভবিষ্যৎ তলার ভার ধরে নকশা না হলে বিপজ্জনক হতে পারে।', 'One side of the column. Can be dangerous if not designed for future floors.']),
      f('columnDepth', 0.3, 0.2, 1, 'm', 'engineer', ['কলামের অন্য পাশ', 'Column depth'],
        ['কলামের অন্য পাশের মাপ। ভুল হলে কলামের শক্তি ও কংক্রিটের হিসাব ভুল হবে।', 'The other side of the column. If wrong, column strength and concrete are wrong.']),
      f('columnHeight', 3, 2, 6, 'm', 'architect', ['এক তলার উচ্চতা', 'Floor-to-floor height'],
        ['এক তলার মেঝে থেকে পরের তলার মেঝে পর্যন্ত। কলাম থেকে স্ল্যাবের পুরুত্ব অ্যাপ নিজে বাদ দেয়। ভুল হলে কলামের কংক্রিট ও রডের হিসাব ভুল হবে।', 'From the top of one floor to the top of the next. The app takes the slab thickness off the columns. If wrong, column concrete and steel are wrong.']),
      f('capConcrete', 12, 0, 1000, 'm³', 'engineer', ['পাইল ক্যাপ / ফুটিং কংক্রিট', 'Pile cap / footing concrete'],
        ['সব পাইল ক্যাপ বা ফুটিংয়ের মোট আয়তন। ভুল হলে ফাউন্ডেশনের খরচ ভুল হবে।', 'Total volume of all pile caps or footings. If wrong, foundation cost is wrong.'], DESIGN),
      f('liveLoad', 2, 0, 20, 'kN/m²', 'engineer', ['মানুষ ও আসবাবের লোড', 'Live load'],
        ['প্রতি বর্গমিটার মেঝেতে মানুষ ও আসবাবের ভার। আবাসিক ভবনের জন্য 2 ধরা হয়েছে (অনুমান), প্রকৌশলীর সাথে মিলিয়ে নিন।', 'People and furniture on each m² of floor. 2 is assumed for homes, so check it with the engineer.'], ASSUMED),
      f('finishLoad', 1, 0, 10, 'kN/m²', 'engineer', ['ফিনিশিংয়ের লোড', 'Finishes load'],
        ['টাইলস ও মেঝের ফিনিশিংয়ের ভার। 1 ধরা হয়েছে (অনুমান), প্রকৌশলীর সাথে মিলিয়ে নিন।', 'Weight of tiles and floor finishes. 1 is assumed, so check it with the engineer.'], ASSUMED),
    ],
  },
  {
    id: 'walls', name: { bn: 'দেয়াল', en: 'Walls' },
    fields: [
      f('wallLength', 150, 0, 5000, 'm', 'architect', ['প্রতি তলায় দেয়ালের মোট দৈর্ঘ্য', 'Total wall length per floor'],
        ['এক তলার সব দেয়ালের দৈর্ঘ্যের যোগফল; কলামের ভেতরের অংশ ধরবেন না। ভুল হলে ইট ও প্লাস্টারের হিসাব ভুল হবে।', 'Sum of all wall lengths on one floor; leave out the parts inside columns. If wrong, bricks and plaster are wrong.']),
      f('wallHeight', 3, 2, 6, 'm', 'architect', ['দেয়ালের উচ্চতা', 'Wall height'],
        ['গাঁথনির উচ্চতা। অ্যাপ স্ল্যাবের নিচ পর্যন্তই ধরে। বেশি ধরলে ইট ও প্লাস্টার বেশি আসবে।', 'Height of the brickwork on one floor. The app stops at the underside of the slab. If too high, bricks and plaster come out too high.']),
      f('wallThickness', 0.127, 0.075, 0.4, 'm', 'architect', ['দেয়ালের পুরুত্ব', 'Wall thickness'],
        ['0.127 মি. = 5 ইঞ্চি দেয়াল। বাইরের দেয়াল 10 ইঞ্চি হলে সেখানে ইট প্রায় দ্বিগুণ লাগবে।', '0.127 m is a 5-inch wall. A 10-inch outer wall needs about twice the bricks.']),
      f('openingArea', null, 0, 5000, 'm²', 'architect', ['প্রতি তলায় দরজা-জানালার মোট আয়তন', 'Door and window area per floor'],
        ['এই জায়গা ইট ও প্লাস্টার থেকে বাদ যায়। ফাঁকা থাকলে ঘরের সংখ্যা থেকে অনুমান করা হয় (2 ইউনিট, 3টি শোবার ঘরে প্রতি তলায় প্রায় 58 বর্গমিটার)। স্থপতির আসল মান দিন।', 'This area is taken off the bricks and plaster. While it is empty, it is assumed from the rooms (about 58 m² a floor for 2 flats with 3 bedrooms). Enter the architect’s real value.'], { optional: true }),
      f('wallUnderBeam', null, 0, 5000, 'm', 'architect', ['প্রতি তলায় বিমের নিচের দেয়াল', 'Length of wall under beams per floor'],
        ['যেসব দেয়াল সরাসরি বিমের নিচে, সেগুলোর মোট দৈর্ঘ্য। ফাঁকা থাকলে বিমের জায়গায় ইটও গোনা হয়।', 'Total length of walls directly under a beam. While it is empty, bricks are also counted where the beam is.'], { optional: true }),
      f('bricksPerM3', null, 300, 700, 'pcs/m³', 'contractor', ['প্রতি ঘনমিটারে ইট (নিজে দিতে চাইলে)', 'Bricks per m³ (to enter your own)'],
        ['ফাঁকা রাখলে ইটের মাপ ও জোড় থেকে হিসাব হবে, এটাই ভালো। ঠিকাদার মেপে অন্য সংখ্যা দিলে তবেই এখানে লিখুন।', 'Leave this empty to work it out from the brick size and the joint. Enter a number only if the contractor has measured it.'], { optional: true, noConfirm: true }),
      f('brickLength', 241, 150, 350, 'mm', 'contractor', ['ইটের দৈর্ঘ্য', 'Brick length'],
        ['ইট ও মসলা মিলে 1 ঘনমিটারের বেশি হচ্ছে কি না, তা যাচাই করতে লাগে। ভুল হলে ইটের যাচাইও ভুল হবে।', 'Used to check that bricks and mortar together do not exceed 1 m³. If wrong, the brick check is wrong.'], ASSUMED),
      f('brickWidth', 114, 70, 200, 'mm', 'contractor', ['ইটের প্রস্থ', 'Brick width'],
        ['সরবরাহকারীর ইট মেপে দিন। ভুল হলে ইটের যাচাইও ভুল হবে।', 'Measure the bricks from your supplier. If wrong, the brick check is wrong.'], ASSUMED),
      f('brickHeight', 70, 40, 150, 'mm', 'contractor', ['ইটের উচ্চতা', 'Brick height'],
        ['সরবরাহকারীর ইট মেপে দিন। ভুল হলে ইটের যাচাইও ভুল হবে।', 'Measure the bricks from your supplier. If wrong, the brick check is wrong.'], ASSUMED),
      f('brickJoint', 10, 0, 25, 'mm', 'contractor', ['মসলার জোড়ের পুরুত্ব', 'Mortar joint'],
        ['দুই ইটের মাঝের মসলা। ইটের সংখ্যা এখান থেকে হিসাব হয়, সাধারণত 10 মিলিমিটার।', 'The mortar between two bricks. The number of bricks depends on it. It is usually 10 mm.'], ASSUMED),
      f('mortarRatio', 0.3, 0.1, 0.5, 'm³/m³', 'engineer', ['মসলার অনুপাত (শুকনো)', 'Mortar ratio (dry)'],
        ['প্রতি ঘনমিটার দেয়ালে কত ঘনমিটার শুকনো মসলা। ভেজা মসলা এর প্রায় 1.33 ভাগের 1 ভাগ, আর সিমেন্ট ও বালি ভেজা মসলার ওপর ধরা হয়। ভুল হলে সিমেন্ট ও বালির হিসাব ভুল হবে।', 'Dry mortar in each m³ of wall. Wet mortar is about this divided by 1.33, and cement and sand are worked out on the wet mortar. If wrong, cement and sand are wrong.']),
      f('plasterFaces', 2, 0, 2, '', 'architect', ['দেয়ালের কয় পাশে প্লাস্টার', 'Plastered wall faces'],
        ['দুই পাশে প্লাস্টার হলে 2। সিলিংয়ের প্লাস্টার এতে নেই। ভুল হলে প্লাস্টার অর্ধেক বা দ্বিগুণ হতে পারে।', 'Use 2 for both sides. Ceiling plaster is not included. If wrong, plaster can be halved or doubled.'], INT),
      f('autoWall', false, 0, 0, '', 'architect', ['রুম থেকে দেয়াল হিসাব করুন', 'Work out walls from the rooms'],
        ['চালু থাকলে শুধু রুমের হিসাব ধরা হয়, বন্ধ থাকলে শুধু ওপরে দেওয়া মোট দৈর্ঘ্য। রুমের হিসাবে বাইরের সব দেয়াল না-ও থাকতে পারে, তাই নকশা থাকলে মোট দৈর্ঘ্য দিন।', 'When on, only the rooms are used. When off, only the total entered above is used. The rooms may not include every outer wall, so enter the total if you have the drawings.'], { type: 'checkbox', noConfirm: true }),
      f('wallPerBedroom', 8, 0, 30, 'm', 'architect', ['প্রতি বেডরুমে দেয়াল', 'Wall per bedroom'],
        ['প্রতিটি বেডরুমে কত মিটার দেয়াল ধরা হবে। শুধু রুম থেকে দেয়াল হিসাব করলে লাগে।', 'Metres of wall counted for each bedroom. Only used when walls are worked out from the rooms.'], ASSUMED),
      f('wallPerWashroom', 5, 0, 30, 'm', 'architect', ['প্রতি ওয়াশরুমে দেয়াল', 'Wall per washroom'],
        ['প্রতিটি ওয়াশরুমে কত মিটার দেয়াল ধরা হবে। শুধু রুম থেকে দেয়াল হিসাব করলে লাগে।', 'Metres of wall counted for each washroom. Only used when walls are worked out from the rooms.'], ASSUMED),
      f('wallPerKitchen', 5, 0, 30, 'm', 'architect', ['প্রতি রান্নাঘরে দেয়াল', 'Wall per kitchen'],
        ['প্রতিটি রান্নাঘরে কত মিটার দেয়াল ধরা হবে। শুধু রুম থেকে দেয়াল হিসাব করলে লাগে।', 'Metres of wall counted for each kitchen. Only used when walls are worked out from the rooms.'], ASSUMED),
      f('wallPerBalcony', 3, 0, 30, 'm', 'architect', ['প্রতি বারান্দায় দেয়াল', 'Wall per balcony'],
        ['প্রতিটি বারান্দায় কত মিটার দেয়াল ধরা হবে। শুধু রুম থেকে দেয়াল হিসাব করলে লাগে।', 'Metres of wall counted for each balcony. Only used when walls are worked out from the rooms.'], ASSUMED),
    ],
  },
  {
    id: 'mix', name: { bn: 'মিশ্রণ ও অপচয়', en: 'Mix and waste' },
    fields: [
      f('waste', 5, 0, 20, '%', 'contractor', ['অপচয়', 'Waste'],
        ['কাটা, ভাঙা ও নষ্ট মালামালের জন্য বাড়তি। কম ধরলে কাজের মাঝে মাল কম পড়বে।', 'Extra for cutting, breakage and loss. If too low, you will run short during work.']),
      f('steelPerM3', 100, 40, 250, 'kg/m³', 'engineer', ['বিম ও স্ল্যাবে প্রতি ঘনমিটারে রড', 'Steel per m³ of beams and slabs'],
        ['বিম ও স্ল্যাবের গড় মান; আসল পরিমাণ প্রকৌশলীর রডের তালিকা থেকে আসে। পাইল, পাইল ক্যাপ ও কলামের রড পাইলিংয়ের হিসাবে রড ধরে ধরে গোনা হয়। রড বড় খরচ, তাই ভুল হলে মোট খরচ অনেক বদলায়।', 'An average for beams and slabs; the real amount comes from the bar schedule (BBS). Piles, pile caps and columns are counted bar by bar in the piling estimate. Steel is a major cost, so errors move the total a lot.']),
      f('cementPerM3', 6.5, 4, 12, 'bags/m³', 'engineer', ['কংক্রিটে সিমেন্ট', 'Cement in concrete'],
        ['প্রতি ঘনমিটার কংক্রিটে 50 কেজির ব্যাগ। কম হলে কংক্রিট দুর্বল হবে।', '50 kg bags in each m³ of concrete. Too little makes weak concrete.']),
      f('sandPerM3', 0.45, 0.2, 1, 'm³/m³', 'engineer', ['কংক্রিটে বালি', 'Sand in concrete'],
        ['প্রতি ঘনমিটার কংক্রিটে বালির পরিমাণ। ভুল হলে মান ও খরচে প্রভাব পড়ে।', 'Sand in each m³ of concrete. If wrong, quality and cost are affected.']),
      f('stonePerM3', 0.9, 0.4, 1.5, 'm³/m³', 'engineer', ['কংক্রিটে পাথর', 'Stone in concrete'],
        ['প্রতি ঘনমিটার কংক্রিটে পাথর কুচির পরিমাণ। ভুল হলে মান ও খরচে প্রভাব পড়ে।', 'Stone chips in each m³ of concrete. If wrong, quality and cost are affected.']),
      f('mortarCement', 7, 2, 15, 'bags/m³', 'engineer', ['মসলায় সিমেন্ট', 'Cement in mortar'],
        ['প্রতি ঘনমিটার ভেজা গাঁথনির মসলায় সিমেন্ট। কম হলে দেয়াল দুর্বল হবে।', 'Cement in each m³ of wet brick mortar. Too little makes weak walls.']),
      f('mortarSand', 0.9, 0.5, 1.5, 'm³/m³', 'engineer', ['মসলায় বালি', 'Sand in mortar'],
        ['প্রতি ঘনমিটার গাঁথনির মসলায় বালি। ভুল হলে বালির হিসাব ও মসলার মানে প্রভাব পড়ে।', 'Sand in each m³ of brick mortar. If wrong, sand quantity and mortar quality are affected.']),
      f('plasterCement', 0.25, 0.05, 1, 'bags/m²', 'engineer', ['প্লাস্টারে সিমেন্ট', 'Cement in plaster'],
        ['প্রতি বর্গমিটার প্লাস্টারে সিমেন্ট; প্লাস্টারের পুরুত্বের ওপর নির্ভর করে। ভুল হলে সিমেন্টের হিসাব বদলে যাবে।', 'Cement in each m² of plaster; depends on thickness. If wrong, the cement total changes.']),
      f('plasterSand', 0.024, 0.005, 0.1, 'm³/m²', 'engineer', ['প্লাস্টারে বালি', 'Sand in plaster'],
        ['প্রতি বর্গমিটার প্লাস্টারে বালি। ভুল হলে বালির মোট হিসাব ভুল হবে।', 'Sand in each m² of plaster. If wrong, the sand total is wrong.']),
    ],
  },
  {
    id: 'rates', name: { bn: 'দর', en: 'Rates' },
    note: { bn: 'যাচাই না করা দর। বর্তমান স্থানীয় বাজারদর দিয়ে হালনাগাদ করুন।', en: 'Not verified, update with current local market rates.' },
    fields: [
      f('rateCement', 500, 1, 10000, '৳/bag', 'contractor', ['সিমেন্ট (50 কেজি ব্যাগ)', 'Cement (50 kg bag)'],
        ['সাম্প্রতিক খবরে দাম প্রায় ৳490 থেকে ৳550। ভুল হলে মোট খরচ ভুল হবে।', 'Recent reports put it between about ৳490 and ৳550. If wrong, the total cost is wrong.'], EXAMPLE),
      f('rateSand', 1800, 1, 100000, '৳/m³', 'contractor', ['বালি', 'Sand'],
        ['যাচাই না করা দর; মান ও পরিবহনের ওপর বদলায়। ভুল হলে বালির খরচ ভুল হবে।', 'Unverified rate; varies with grade and transport. If wrong, sand cost is wrong.'], EXAMPLE),
      f('rateStone', 3200, 1, 100000, '৳/m³', 'contractor', ['পাথর কুচি', 'Stone chips'],
        ['যাচাই না করা দর; মান ও পরিবহনের ওপর বদলায়। ভুল হলে কংক্রিটের খরচ ভুল হবে।', 'Unverified rate; varies with grade and transport. If wrong, concrete cost is wrong.'], EXAMPLE),
      f('rateSteel', 95, 1, 1000, '৳/kg', 'contractor', ['রড', 'Steel rod'],
        ['সাম্প্রতিক মিলগেট দর প্রতি টনে প্রায় ৳80,000–95,000; পরিবহনসহ খুচরা দর বেশি। রডের দরে ছোট ভুলও মোট খরচে বড় পার্থক্য আনে।', 'Recent mill-gate prices are around ৳80,000–95,000 per tonne; retail is higher with transport. A small error makes a big difference.'], EXAMPLE),
      f('rateBricks', 12, 0.1, 1000, '৳/pc', 'contractor', ['ইট (প্রতিটি)', 'Bricks (each)'],
        ['যাচাই না করা দর; ইটের গ্রেডের ওপর বদলায়। ভুল হলে গাঁথনির খরচ ভুল হবে।', 'Unverified rate; varies with grade. If wrong, brickwork cost is wrong.'], EXAMPLE),
      f('rateTiles', 900, 1, 50000, '৳/m²', 'contractor', ['টাইলস', 'Tiles'],
        ['যাচাই না করা দর; ব্র্যান্ড ও মাপের ওপর অনেক বদলায়। ভুল হলে ফিনিশিং খরচ ভুল হবে।', 'Unverified rate; varies a lot by brand and size. If wrong, finishing cost is wrong.'], EXAMPLE),
      f('labourPct', 15, 0, 100, '%', 'contractor', ['শ্রমিক ও অন্যান্য খরচ', 'Labour and other costs'],
        ['মালামালের খরচের ওপর যাচাই না করা হার। আসল মজুরি অনেক আলাদা হতে পারে, তাই কোটেশন নিন; ভুল হলে মোট খরচ ভুল হবে।', 'Example percentage of material cost. Real labour cost can be very different, so get a quote; if wrong, the total is wrong.'], EXAMPLE),
      f('rateBoredPile', null, 0, 100000, '৳/m', 'contractor', ['বোরড পাইলের কাজ', 'Bored piling work'],
        ['প্রতি মিটারে বোরিং ও যন্ত্রের খরচ, কংক্রিট ও রড ছাড়া। যাচাই করা দর নেই বলে ফাঁকা; ফাঁকা থাকলে মোট খরচ কম দেখাবে।', 'Boring and rig cost per metre, without concrete and steel. Empty because there is no verified rate; while empty, the total is too low.'], { optional: true }),
      f('ratePrecastPile', null, 0, 100000, '৳/m', 'contractor', ['প্রিকাস্ট পাইলের কাজ', 'Precast piling work'],
        ['প্রতি মিটারে বাড়তি তৈরি, পরিবহন ও ড্রাইভিং খরচ, কংক্রিট ও রড ছাড়া। কোটেশনে মালামাল থাকলে আলাদা করুন, নইলে দুইবার গোনা হবে।', 'Extra casting, transport and driving cost per metre, without concrete and steel. If the quote includes materials, split them out or they are counted twice.'], { optional: true }),
      f('labourConcrete', null, 0, 300, '%', 'contractor', ['কংক্রিট: শ্রমিকের হার', 'Concrete: labour rate'],
        ['এই কাজের মালামালের খরচের ওপর হার। ফাঁকা থাকলে ওপরের সাধারণ হার ধরা হবে।', 'A percentage of this work’s materials. If empty, the general rate above is used.'], { optional: true, noConfirm: true }),
      f('labourBrick', null, 0, 300, '%', 'contractor', ['গাঁথনি: শ্রমিকের হার', 'Brickwork: labour rate'],
        ['এই কাজের মালামালের খরচের ওপর হার। ফাঁকা থাকলে ওপরের সাধারণ হার ধরা হবে।', 'A percentage of this work’s materials. If empty, the general rate above is used.'], { optional: true, noConfirm: true }),
      f('labourPlaster', null, 0, 300, '%', 'contractor', ['প্লাস্টার: শ্রমিকের হার', 'Plaster: labour rate'],
        ['এই কাজের মালামালের খরচের ওপর হার। ফাঁকা থাকলে ওপরের সাধারণ হার ধরা হবে।', 'A percentage of this work’s materials. If empty, the general rate above is used.'], { optional: true, noConfirm: true }),
      f('labourTile', null, 0, 300, '%', 'contractor', ['টাইলস: শ্রমিকের হার', 'Tiling: labour rate'],
        ['এই কাজের মালামালের খরচের ওপর হার। ফাঁকা থাকলে ওপরের সাধারণ হার ধরা হবে।', 'A percentage of this work’s materials. If empty, the general rate above is used.'], { optional: true, noConfirm: true }),
    ],
  },
  {
    id: 'labour', name: { bn: 'শ্রমিক ও দৈনিক কাজ', en: 'Labour and daily output' },
    note: {
      bn: 'অনুমান করা মান, ঠিকাদারের সাথে নিশ্চিত করুন। দিন = কাজের পরিমাণ ÷ পুরো দলের দৈনিক কাজ। জনবল বদলালে দৈনিক কাজও বদলান।',
      en: 'Assumed, confirm with contractor. Days = quantity ÷ daily output of the whole crew. If you change the crew size, update the output too.',
    },
    fields: LABOUR_TASKS.flatMap(([k, crew, out, unit, max, bn, en]) => [
      f(`crew${k}`, crew, 1, 100, 'people', 'contractor', [`${bn}: জনবল`, `${en}: crew size`],
        ['পুরো দলে কত জন কাজ করবে। জন-দিন ও শ্রমিকপ্রতি কাজের হিসাব এখান থেকে আসে; ভুল হলে জনবল পরিকল্পনা ভুল হবে।', 'People in the whole crew. Used for person-days and output per worker; if wrong, staffing plans are wrong.'], { ...INT, ...ASSUMED }),
      f(`out${k}`, out, 0.1, max, unit, 'contractor', [`${bn}: দলের দৈনিক কাজ`, `${en}: crew output per day`],
        ['পুরো দল প্রস্তুতিসহ দিনে গড়ে কতটুকু কাজ শেষ করে। বেশি ধরলে সময়সূচি অবাস্তব হবে।', 'What the whole crew finishes per day on average, including preparation. If too high, the schedule is unrealistic.'], ASSUMED),
    ]).concat([
      f('overlapPct', 0, 0, 80, '%', 'contractor', ['পরপর দুই কাজ কতটা একসাথে চলবে', 'Overlap between one task and the next'],
        ['0 মানে একটির পর একটি। যেমন নিচের তলায় প্লাস্টার শুরু হলে ওপরের তলায় গাঁথনি চলতে পারে। পাইলিং শেষ না হলে অন্য কাজ শুরু ধরা হয় না।',
          '0 means one after another. For example, plastering can start on lower floors while brickwork continues above. Nothing overlaps with piling.'], { noConfirm: true }),
    ]),
  },
  {
    id: 'bars', name: { bn: 'রডের নকশা', en: 'Bar design' },
    note: { bn: 'প্রকৌশলীর নকশা থেকে দিন। খালি রাখলে প্রচলিত নিয়মে হিসাব হয়।', en: 'From the engineer’s drawings. Left empty, the usual rules are used.' },
    fields: [
      f('pileBarMm', null, 10, 32, 'mm', 'engineer', ['পাইলের মূল রডের মাপ', 'Pile main bar size'],
        ['যেমন 16 বা 20 মিমি। খালি থাকলে 550 মিমি পর্যন্ত পাইলে 16, বড় পাইলে 20 মিমি।', 'Such as 16 or 20 mm. Empty: 16 mm up to 550 mm piles, 20 mm above.'], { optional: true, noConfirm: true }),
      f('pileBars', null, 4, 40, '', 'engineer', ['প্রতি পাইলে মূল রড', 'Main bars in each pile'],
        ['খালি থাকলে পাইলের আয়তনের অন্তত 0.5% রড, কমপক্ষে 6টি।', 'Empty: at least 0.5% of the pile area, and at least 6 bars.'], { optional: true, noConfirm: true, integer: true }),
      f('pileTieMm', null, 6, 16, 'mm', 'engineer', ['পাইলের রিংয়ের রডের মাপ', 'Pile spiral or tie bar size'],
        ['খালি থাকলে বোরড পাইলে 10, প্রিকাস্টে 8 মিমি।', 'Empty: 10 mm for bored piles and 8 mm for precast.'], { optional: true, noConfirm: true }),
      f('pileTieCloseAt', null, 40, 300, 'mm', 'engineer', ['মাথার দিকে রিংয়ের দূরত্ব', 'Spiral or tie spacing near the head'],
        ['খালি থাকলে 75 মিমি পরপর (বোরড পাইলের ওপরের 3 মিটারে)।', 'Empty: 75 mm (the top 3 m of a bored pile).'], { optional: true, noConfirm: true }),
      f('pileTieAt', null, 40, 400, 'mm', 'engineer', ['বাকি অংশে রিংয়ের দূরত্ব', 'Spiral or tie spacing elsewhere'],
        ['খালি থাকলে 150 মিমি পরপর।', 'Empty: 150 mm.'], { optional: true, noConfirm: true }),
      f('pileCover', null, 25, 150, 'mm', 'engineer', ['পাইলের রডের ওপর কংক্রিট (কভার)', 'Clear cover to the pile bars'],
        ['খালি থাকলে বোরড পাইলে 75, প্রিকাস্টে 40 মিমি।', 'Empty: 75 mm for bored piles and 40 mm for precast.'], { optional: true, noConfirm: true }),
      f('columnBarMm', null, 12, 32, 'mm', 'engineer', ['কলামের মূল রডের মাপ', 'Column main bar size'],
        ['খালি থাকলে 400 মিমি থেকে বড় কলামে 20, ছোট কলামে 16 মিমি।', 'Empty: 20 mm for columns from 400 mm, 16 mm below.'], { optional: true, noConfirm: true }),
      f('columnBars', null, 4, 40, '', 'engineer', ['প্রতি কলামে মূল রড', 'Main bars in each column'],
        ['খালি থাকলে কলামের আয়তনের 1.5% রড, কমপক্ষে 4টি।', 'Empty: 1.5% of the column area, and at least 4 bars.'], { optional: true, noConfirm: true, integer: true }),
      f('columnTieAt', null, 50, 300, 'mm', 'engineer', ['কলামের রিংয়ের দূরত্ব (মাঝের অংশে)', 'Column tie spacing (middle part)'],
        ['খালি থাকলে নিয়ম অনুযায়ী (16 রডের মাপ, কলামের প্রস্থ বা 300 মিমির মধ্যে যেটি কম)। দুই মাথায় 100 মিমি।', 'Empty: by the rule (16 bar sizes, the column width or 300 mm, whichever is least). 100 mm at both ends.'], { optional: true, noConfirm: true }),
    ],
  },
];

export const FIELDS: (InputField & { section: string })[] =
  SECTIONS.flatMap((x) => x.fields.map((field) => ({ ...field, section: x.id })));
export const FIELD_BY_KEY: Record<string, InputField & { section: string }> =
  Object.fromEntries(FIELDS.map((x) => [x.key, x]));

export const SOURCES: Record<Source, Text> = {
  engineer: { bn: 'প্রকৌশলী', en: 'Engineer' },
  architect: { bn: 'স্থপতি', en: 'Architect' },
  soilCompany: { bn: 'মাটি পরীক্ষা কোম্পানি', en: 'Soil test company' },
  contractor: { bn: 'ঠিকাদার', en: 'Contractor' },
  admin: { bn: 'অ্যাডমিন', en: 'Admin' },
};

const UNITS_BN: Record<string, string> = {
  m: 'মিটার', mm: 'মিলিমিটার', kN: 'কিলোনিউটন', 'kN/m²': 'কিলোনিউটন/বর্গমিটার', 'm³': 'ঘনমিটার', 'm²': 'বর্গমিটার', 'sq ft': 'বর্গফুট', katha: 'কাঠা', people: 'জন',
  'piles/day': 'টি/দিন', 'm³/day': 'ঘনমিটার/দিন', 'm²/day': 'বর্গমিটার/দিন', 'bags/m³': 'ব্যাগ/ঘনমিটার',
  'bags/m²': 'ব্যাগ/বর্গমিটার', 'kg/m³': 'কেজি/ঘনমিটার', 'pcs/m³': 'টি/ঘনমিটার', 'm³/m³': 'ঘনমিটার/ঘনমিটার',
  'm³/m²': 'ঘনমিটার/বর্গমিটার', '৳/bag': '৳/ব্যাগ', '৳/kg': '৳/কেজি', '৳/pc': '৳/টি', '৳/m': '৳/মিটার',
  '৳/m³': '৳/ঘনমিটার', '৳/m²': '৳/বর্গমিটার', bags: 'ব্যাগ', kg: 'কেজি', pcs: 'টি',
};
export const unitName = (unit: string, lang: 'bn' | 'en') => (lang === 'bn' ? UNITS_BN[unit] ?? unit : unit);
