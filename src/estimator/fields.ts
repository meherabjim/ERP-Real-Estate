/**
 * Labels, units and help text for every estimator input, grouped for the form.
 * Default values and limits come from the database (estimator_inputs, rates and
 * crew_templates), so an admin can change the defaults. The values here only fill
 * gaps and are checked against the database by a test.
 *
 * tag: 'example' = example market rate, 'assumed' = no verified source
 */
import { LOADS } from './loads';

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
  /**
   * Needed in the form, though the database lets it be empty: there is no sensible default (such as the land area), and
   * older estimates without it still open.
   */
  askedFirst?: boolean;
  /** Left empty, it counts as 0: a room nobody wants is simply left empty. */
  emptyIsZero?: boolean;
  noConfirm?: boolean;
  /** Kept so older estimates still open, but not shown: the value now comes from somewhere else. */
  hidden?: boolean;
  /**
   * A switch left empty follows the kind of building (combined round, 2026-12-21, owner's rule): on for a building of
   * flats of 2 floors or more, off for one room or one floor (inputs.ts modeDefault). Ticking or unticking keeps it.
   */
  byMode?: boolean;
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
/** Automatic, yes or no. */
const CHOICE: Record<string, Text> = { auto: { bn: 'নিজে থেকে', en: 'Automatic' }, yes: { bn: 'হ্যাঁ', en: 'Yes' }, no: { bn: 'না', en: 'No' } };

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
      // The land comes first: only with it can the app tell whether the flats asked for fit.
      f('plotKatha', null, 0.5, 100000, '', 'admin', ['জমির আয়তন', 'Land area'],
        ['দলিল ও জরিপ থেকে নিন, পাশের ঘরে একক বেছে নিন (1 কাঠা = 720 বর্গফুট, 1 শতাংশ = 435.6 বর্গফুট)। এটি দিয়ে দেখা হয় এক তলার ফ্ল্যাটগুলো জমিতে ধরে কি না; না ধরলে এস্টিমেট হবে না।', 'Take it from the deed and survey, and choose its unit beside it (1 katha = 720 sq ft, 1 decimal = 435.6 sq ft). It is used to check that the flats of one floor fit on the land; if they do not, there is no estimate.'], { optional: true, askedFirst: true }),
      f('landUnit', 'katha', 0, 0, '', 'admin', ['জমির মাপের একক', 'Unit of the land area'],
        ['জমির আয়তন কোন এককে দেওয়া হয়েছে।', 'The unit the land area is given in.'],
        { type: 'select', noConfirm: true, options: {
          katha: { bn: 'কাঠা', en: 'Katha' }, sqft: { bn: 'বর্গফুট', en: 'Sq ft' }, decimal: { bn: 'শতাংশ (ডেসিমাল)', en: 'Decimal (shotok)' },
        } }),
      // The plot's sides, optional (full round, phase 3): for the site plan and the building model, not the cost.
      f('plotLength', null, 5, 2000, 'ft', 'admin', ['জমির দৈর্ঘ্য', 'Plot length'],
        ['দলিল বা জরিপের নকশা থেকে, ফুটে। জানা না থাকলে খালি রাখুন: তখন জমির আয়তন থেকে একটি আয়তক্ষেত্র ধরে নেওয়া হয় (দৈর্ঘ্য প্রস্থের 1.3 গুণ)। খরচ এতে বদলায় না; এটি সাইট প্ল্যান আঁকতে লাগে।', 'From the deed or survey plan, in feet. Leave it empty if not known: a rectangle is then assumed from the land area (1.3 times as long as wide). It does not change the cost; it is used to draw the site plan.'],
        { optional: true }),
      f('plotWidth', null, 5, 2000, 'ft', 'admin', ['জমির প্রস্থ', 'Plot width'],
        ['দলিল বা জরিপের নকশা থেকে, ফুটে, সামনের রাস্তার দিকে। খালি রাখলে জমির আয়তন থেকে ধরে নেওয়া হয়।', 'From the deed or survey plan, in feet, along the road in front. Left empty, it is taken from the land area.'],
        { optional: true }),
      f('roadWidth', null, 5, 300, 'ft', 'admin', ['সামনের রাস্তা কত চওড়া', 'Width of the road in front'],
        ['ফুটে। জমির নকশায় রাস্তা আঁকতে আর সামনের ছাড় (সেটব্যাক) ঠিক করতে লাগে: রাস্তা 20 ফুটের কম হলে সামনে বেশি ছাড়তে হয়। খরচ এতে বদলায় না। স্থপতির সাথে যাচাই করুন।', 'In feet. Used to draw the road on the plot and for the front setback: a road narrower than 20 ft needs more space left in front. It does not change the cost. Check with the architect.'],
        { optional: true }),
      f('roadSide', 'front', 0, 0, '', 'admin', ['রাস্তা জমির কোন দিকে', 'Which side of the plot the road is on'],
        ['জমির প্রস্থ যে দিকে মাপা, সেটিই সামনে। খরচ এতে বদলায় না।', 'The front is the side the plot width is measured along. It does not change the cost.'],
        { type: 'select', noConfirm: true, options: { front: { bn: 'সামনে', en: 'Front' }, back: { bn: 'পেছনে', en: 'Back' }, left: { bn: 'বাঁয়ে', en: 'Left' }, right: { bn: 'ডানে', en: 'Right' } } }),
      // The plot rules the drawing and the warnings use (combined round): defaults the admin sets, editable here.
      f('farLimit', 3.5, 0.5, 20, '', 'admin', ['ফ্লোর এরিয়া রেশিওর সাধারণ সীমা (ডিফল্ট)', 'Usual floor area ratio limit (default)'],
        ['এর বেশি হলে সতর্কতা দেখায়। রাজউক জমি ও রাস্তা অনুযায়ী সীমা দেয়; স্থপতির সাথে মিলিয়ে নিন।', 'Above this a warning shows. RAJUK sets the limit by plot and road; check with the architect.'], { noConfirm: true }),
      f('coverageLimit', 62.5, 10, 100, '%', 'admin', ['জমির কতটা ভবন ঢাকতে পারে (ডিফল্ট)', 'Usual ground coverage limit (default)'],
        ['ভবন জমির এর বেশি ঢাকলে সতর্কতা দেখায়। স্থপতির সাথে মিলিয়ে নিন।', 'Above this share of the plot covered a warning shows. Check with the architect.'], { noConfirm: true }),
      f('narrowRoadFt', 20, 5, 100, 'ft', 'admin', ['সরু রাস্তার সীমা (ডিফল্ট)', 'Narrow road below (default)'],
        ['রাস্তা এর চেয়ে সরু হলে সামনে বাড়তি ছাড় ধরা হয়, রাস্তার মাঝখান থেকে মেপে।', 'With a road narrower than this, extra front setback is kept, measured from the road centre.'], { noConfirm: true }),
      f('floors', 1, 1, 40, '', 'architect', ['এখন কত তলা হবে', 'Floors built now'],
        ['এখন যত তলা বানানো হবে, নিচতলাসহ। বিম, কলাম, স্ল্যাব, দেয়াল, প্লাস্টার ও টাইলস এই সংখ্যা দিয়ে গুণ হয়, কিন্তু পাইল ও পাইল ক্যাপ হয় না। ভুল হলে পুরো হিসাব ভুল হবে।', 'The floors built now, with the ground floor. Beams, columns, slabs, walls, plaster and tiles are multiplied by it, but piles and pile caps are not. If wrong, the whole estimate is wrong.'], INT),
      f('foundationFloors', null, 0, 40, '', 'engineer', ['ফাউন্ডেশন কত তলার জন্য', 'Foundation designed for (floors)'],
        ['পাইল ও পাইল ক্যাপ কত তলার ভার নেওয়ার মতো হবে। খালি রাখলে এখনকার তলার সমান। পরে তলা বাড়ানোর পরিকল্পনা থাকলে বেশি দিন। 0 দিলে পাইল থাকবে না, মাটির ওপরে ফুটিং বা র‍্যাফট ধরা হবে।', 'How many floors the piles and pile caps are made to carry. Left empty, the same as the floors built now. Enter more if floors will be added later. Enter 0 for no piles, with footings or a raft on the ground instead.'],
        { ...INT, optional: true }),
      f('units', 2, 1, 20, '', 'architect', ['প্রতি তলায় ফ্ল্যাট', 'Flats per floor'],
        ['এক তলায় কয়টি ফ্ল্যাট। ফ্ল্যাটগুলো মিলে তলার আয়তন, তাই এগুলো জমিতে ধরতে হবে। ভুল হলে মেঝে, স্ল্যাব ও টাইলসের হিসাব ভুল হবে।', 'How many flats on each floor. Together they make the floor, so they must fit on the land. If wrong, floor, slab and tile quantities are wrong.'], INT),
      f('buildingType', 'flats', 0, 0, '', 'architect', ['কী বানাবেন', 'What is built'],
        ['ঘর বা দোকান (এক বা পাশাপাশি কয়েকটি; দোকান, স্টোর, গার্ড রুম) বেছে নিলে ঘরের ভেতরে শোবার ঘর বা বাথরুম ধরা হয় না, আর যে আয়তন দেন সেটাই একটি ঘরের ভেতরের মাপ; ৩০ বর্গফুট থেকে।', 'For rooms or shops (one, or several side by side; a shop, store or guard room) no bedrooms or washrooms are fitted inside, and the area you enter is one room\'s inside area; from 30 sq ft.'],
        { type: 'select', noConfirm: true, options: { flats: { bn: 'ফ্ল্যাট বা বাড়ি', en: 'Flats or a house' }, room: { bn: 'ঘর বা দোকান', en: 'Rooms or shops' } } }),
      // A room's own values (combined round, 2026-12-21): only for "One room" (fields.ts ROOM_ONLY).
      f('roomUse', 'room', 0, 0, '', 'architect', ['ঘরের ধরন', 'Kind of room'],
        ['শুধু "ঘর বা দোকান" বেছে নিলে কাজে লাগে। দোকানে সামনে রোলিং শাটার থাকে, জানালা থাকে না; স্টোর ও গার্ড রুম সাধারণ ঘরের মতো।', 'Used only for "Rooms or shops". A shop has a rolling shutter in front and no window unless asked; a store and a guard room are like a room.'],
        { type: 'select', noConfirm: true, options: { room: { bn: 'ঘর', en: 'Room' }, shop: { bn: 'দোকান', en: 'Shop' }, store: { bn: 'স্টোর', en: 'Store' }, guard: { bn: 'গার্ড রুম', en: 'Guard room' } } }),
      f('roomCount', 1, 1, 50, '', 'architect', ['পাশাপাশি কয়টি ঘর', 'Rooms side by side'],
        ['এক সারিতে কয়টি ঘর বা দোকান। পাশের দুটি ঘরের মাঝের দেয়াল একবারই ধরা হয়।', 'How many rooms or shops in one row. The wall between two neighbours is counted once.'], INT),
      f('roomWidth', null, 4, 200, 'ft', 'architect', ['ঘরের ভেতরের প্রস্থ (সামনের দিক)', 'Inside width of a room (front)'],
        ['দেয়ালের ভেতর থেকে মাপ, ফুটে। ফাঁকা থাকলে আয়তন থেকে প্রায় বর্গাকার ধরা হয়।', 'Measured inside the walls, in feet. Left empty, a nearly square room is taken from the area.'], { optional: true }),
      f('roomLength', null, 4, 200, 'ft', 'architect', ['ঘরের ভেতরের দৈর্ঘ্য', 'Inside length of a room'],
        ['দেয়ালের ভেতর থেকে, সামনে থেকে পেছনে, ফুটে। ফাঁকা থাকলে আয়তনকে প্রস্থ দিয়ে ভাগ করে।', 'Inside the walls, front to back, in feet. Left empty, the area divided by the width.'], { optional: true }),
      f('roofType', 'rcc', 0, 0, '', 'engineer', ['ছাদ', 'Roof'],
        ['ঢালাই ছাদে স্ল্যাব ও রড ধরা হয়; টিনের ছাদে স্ল্যাব নেই, টিন ও কাঠামোর দর ধরা হয়।', 'A cast roof counts the slab and its bars; a tin roof has no slab and is priced at the sheet and frame rate.'],
        { type: 'select', noConfirm: true, options: { rcc: { bn: 'ঢালাই ছাদ', en: 'Cast concrete roof' }, tin: { bn: 'টিনের ছাদ', en: 'Tin roof (sheet)' } } }),
      f('tinFrame', 'ms', 0, 0, '', 'engineer', ['টিনের নিচের কাঠামো', 'Frame under the tin'],
        ['টিনের ছাদ হলে কাজে লাগে।', 'Used for a tin roof.'],
        { type: 'select', noConfirm: true, options: { ms: { bn: 'লোহার এঙ্গেল', en: 'Steel angles' }, wood: { bn: 'কাঠ', en: 'Wood' } } }),
      f('structure', 'auto', 0, 0, '', 'engineer', ['কাঠামো', 'Structure'],
        ['নিজে থেকে: 2 তলা ও 400 বর্গফুট পর্যন্ত হলে ভারবাহী ইটের দেয়াল (কলাম-বিম ছাড়া, নিচে ইটের ধাপ ফুটিং), বড় হলে কলাম-বিমের কাঠামো। প্রকৌশলীর সাথে মিলিয়ে নিন।', 'Automatic: up to 2 floors and 400 sq ft, load-bearing brick walls (no columns or beams, on a stepped brick footing); larger, a column and beam frame. Check with an engineer.'],
        { type: 'select', noConfirm: true, options: { auto: { bn: 'নিজে থেকে', en: 'Automatic' }, frame: { bn: 'কলাম-বিমের কাঠামো', en: 'Column and beam frame' }, loadBearing: { bn: 'ভারবাহী ইটের দেয়াল', en: 'Load-bearing brick walls' } } }),
      f('groundUse', 'flats', 0, 0, '', 'architect', ['নিচতলায় কী থাকবে', 'What the ground floor is for'],
        ['ফ্ল্যাট: ওপরের তলার মতো (সংখ্যা নিচে বদলানো যায়)। পার্কিং: ভেতরের দেয়াল, টাইলস ও ফ্ল্যাটের কাজ থাকে না, শুধু একটি গার্ড রুম ও টয়লেট; তখন পার্কিংয়ের খরচ ফ্ল্যাটগুলোর দামে ভাগ হয়। নিজের বাসা: পুরো তলা একটি বাসা।', 'Flats: like the floors above (the number can be changed below). Parking: no inner walls, tiles or flat work, only a guard room and a toilet; the parking is then paid for by the flats. A house: the whole floor is one home.'],
        { type: 'select', noConfirm: true, options: {
          flats: { bn: 'ফ্ল্যাট', en: 'Flats' }, parking: { bn: 'গাড়ি রাখার জায়গা (পার্কিং)', en: 'Car parking' }, house: { bn: 'নিজের বাসা (একটি)', en: 'A house (one home)' },
        } }),
      f('groundUnits', null, 1, 20, '', 'architect', ['নিচতলায় ফ্ল্যাটের সংখ্যা', 'Flats on the ground floor'],
        ['খালি রাখলে প্রতি তলার ফ্ল্যাটের সমান (এক তলার ভবনেও এটাই মানা হয়)। কম ফ্ল্যাট দিলে প্রতিটি বড় হয়, আর তার দাম তার আয়তন অনুযায়ী ভাগ হয়।', 'Left empty, the same as the flats per floor (a 1-floor building uses it too). Fewer flats are larger, and each pays a share by its area.'],
        { ...INT, optional: true, noConfirm: true }),
      f('unitArea', 1500, 25, 10000, 'sq ft', 'architect', ['প্রতি ফ্ল্যাটের আয়তন', 'Area per flat'],
        ['একটি ফ্ল্যাটের বিক্রির আয়তন, সিঁড়ি, লিফট ও লবির ভাগসহ (প্রতি তলার মোট আয়তন = ফ্ল্যাটের সংখ্যা × এই আয়তন)। শুধু ফ্ল্যাটের ভেতরের আয়তন জানা থাকলে তার সাথে প্রায় ১৫–২০% যোগ করুন। ভুল হলে স্ল্যাব, টাইলস ও প্রতি বর্গফুট খরচ ভুল হবে।', 'The saleable area of one flat, with its share of the stairs, lift and lobby (each floor = flats × this area). If you know only the area inside the flat, add about 15–20%. If wrong, slab, tiles and cost per sq ft are wrong.']),
      f('carpetArea', null, 50, 10000, 'sq ft', 'architect', ['প্রতি ফ্ল্যাটের কার্পেট এরিয়া', 'Carpet area per flat'],
        ['ফ্ল্যাটের ভেতরের ব্যবহারযোগ্য মেঝে। শুধু প্রতি বর্গফুটের আলাদা খরচ দেখাতে লাগে।', 'The usable floor inside one flat. Only used to show a separate cost per sq ft.'], { optional: true }),
      f('bedrooms', 3, 0, 10, '', 'architect', ['বেডরুম (প্রতি ফ্ল্যাট)', 'Bedrooms (per flat)'],
        ['প্রতি ফ্ল্যাটে বেডরুমের সংখ্যা। সমন্বয় চালু থাকলে এটি দেয়ালের দৈর্ঘ্য বদলায়; ভুল হলে ইটের হিসাব ভুল হবে।', 'Bedrooms in each flat. With adjustment on, this changes the wall length; if wrong, bricks are wrong.'], ROOMS),
      f('washrooms', 3, 0, 10, '', 'architect', ['ওয়াশরুম (প্রতি ফ্ল্যাট)', 'Washrooms (per flat)'],
        ['প্রতি ফ্ল্যাটে ওয়াশরুমের সংখ্যা। ভুল হলে দেয়ালের হিসাব ভুল হতে পারে; স্যানিটারি ফিটিংস এই হিসাবে নেই।', 'Washrooms in each flat. If wrong, wall quantities may be wrong; sanitary fittings are not in this estimate.'], ROOMS),
      f('kitchens', 1, 0, 5, '', 'architect', ['রান্নাঘর (প্রতি ফ্ল্যাট)', 'Kitchens (per flat)'],
        ['প্রতি ফ্ল্যাটে রান্নাঘরের সংখ্যা। ভুল হলে দেয়ালের হিসাব ভুল হতে পারে; কেবিনেট এই হিসাবে নেই।', 'Kitchens in each flat. If wrong, wall quantities may be wrong; cabinets are not in this estimate.'], ROOMS),
      f('balconies', 2, 0, 10, '', 'architect', ['বারান্দা (প্রতি ফ্ল্যাট)', 'Balconies (per flat)'],
        ['প্রতি ফ্ল্যাটে বারান্দার সংখ্যা। ভুল হলে দেয়ালের হিসাব ভুল হতে পারে; রেলিং এই হিসাবে নেই।', 'Balconies in each flat. If wrong, wall quantities may be wrong; railings are not in this estimate.'], ROOMS),
      // What to include. Off leaves that cost out, so a small house or a shell-only estimate shows only what is wanted.
      f('withLift', 'no', 0, 0, '', 'architect', ['লিফট', 'Lift'],
        ['"হ্যাঁ" দিলে তবেই লিফট ধরা হয়, যত তলাই হোক। না ধরলে "এই খরচে যা ধরা হয়নি" তালিকায় লিফট দেখায়।', 'A lift is counted only when you choose "Yes", whatever the number of floors. Without it, the lift is listed with what the cost leaves out.'],
        { type: 'select', noConfirm: true, options: CHOICE }),
      f('withGenerator', 'no', 0, 0, '', 'architect', ['জেনারেটর', 'Generator'],
        ['না বদলালে ধরা হয় না। নিজে থেকে: লিফট থাকলে একটি জেনারেটর ধরা হয়।', 'Not counted unless chosen. Automatic: one generator is counted when there is a lift.'],
        { type: 'select', noConfirm: true, options: CHOICE }),
      // Plan 14.4: an average rate for each sq ft, not a wiring design. Off by default.
      f('withElectrical', null, 0, 0, '', 'architect', ['বিদ্যুতের কাজ গড় দরে ধরুন', 'Include wiring at an average rate'],
        ['তার, সুইচ, বোর্ড ও বাতি, প্রতি বর্গফুটে একটি গড় দরে। এটি নকশা নয়: আসল খরচ পয়েন্টের সংখ্যা ও জিনিসের ব্র্যান্ডের ওপর নির্ভর করে। বন্ধ করলে এই খরচ বাদ যাবে।',
          'Wiring, switches, boards and lights at an average rate for each sq ft. It is an average, not a design: the real cost depends on the number of points and the brands. Turn off to leave this cost out.'], { type: 'checkbox', noConfirm: true, optional: true, byMode: true }),
      f('withWater', null, 0, 0, '', 'architect', ['পানি ও স্যানিটারি ধরুন', 'Include water and sanitary work'],
        ['পাইপ, কমোড-বেসিন ও ফিটিংস (ট্যাংক ও সেপটিক ট্যাংক নিচে আলাদা)। না বদলালে: ২ তলা বা বেশি ফ্ল্যাটের ভবনে চালু, ঘর বা এক তলায় বন্ধ।', 'Pipes, toilets, basins and fittings (the tanks and the septic tank are separate, below). Unless changed: on for a building of flats of 2 floors or more, off for rooms or one floor.'], { type: 'checkbox', noConfirm: true, optional: true, byMode: true }),
      f('withWaterTank', false, 0, 0, '', 'architect', ['পানির ট্যাংক ধরুন', 'Include water tanks'],
        ['মাটির নিচের রিজার্ভার ও ছাদের ট্যাংক, মানুষের সংখ্যা অনুযায়ী।', 'The underground reservoir and the roof tank, by the number of people.'], { type: 'checkbox', noConfirm: true }),
      f('withSeptic', false, 0, 0, '', 'architect', ['সেপটিক ট্যাংক ধরুন', 'Include the septic tank'],
        ['মানুষের সংখ্যা অনুযায়ী।', 'By the number of people.'], { type: 'checkbox', noConfirm: true }),
      f('withFinishes', false, 0, 0, '', 'architect', ['ফিনিশিং ধরুন (রং, দরজা-জানালা, টাইলস)', 'Include finishes (paint, doors, windows and tiles)'],
        ['বন্ধ করলে শুধু কাঠামো, গাঁথনি ও প্লাস্টারের খরচ থাকবে (ধূসর কাঠামো)।', 'Turn off for the frame, brickwork and plaster only (a grey structure).'], { type: 'checkbox', noConfirm: true, hidden: true }),
      f('withBoundary', false, 0, 0, '', 'architect', ['সীমানা দেয়াল ধরুন', 'Include the boundary wall'],
        ['প্লটের আয়তন দিলে প্লটের চারপাশে দেয়াল ও গেট ধরা হয়।', 'With the plot size, a wall and gate round the plot are counted.'], { type: 'checkbox', noConfirm: true }),
      f('withSubstation', 'no', 0, 0, '', 'architect', ['বিদ্যুৎ সাবস্টেশন', 'Electric substation'],
        ['নিজে থেকে ধরা হয় না। "নিজে থেকে" দিলে 6 তলা বা বেশি হলে ধরা হয়, কারণ বড় ভবনে বিদ্যুৎ কোম্পানি সাবস্টেশন চায়।', 'Not counted unless chosen. On "Automatic" it is counted from 6 floors, as the power company asks for one in a larger building.'],
        { type: 'select', noConfirm: true, options: CHOICE }),
      f('withFire', 'no', 0, 0, '', 'architect', ['অগ্নিনির্বাপণ ব্যবস্থা', 'Fire fighting system'],
        ['নিজে থেকে ধরা হয় না; 6 তলা বা বেশি হলে সতর্কতা দেখায়, কারণ ফায়ার সার্ভিসের ছাড়পত্র লাগে। "নিজে থেকে" দিলে 6 তলা থেকে ধরা হয়। পানির লাইন, পাম্প, অ্যালার্ম ও অগ্নিনির্বাপক যন্ত্র।', 'Not counted unless chosen; from 6 floors a warning says a fire service clearance is needed. On "Automatic" it is counted from 6 floors. Water lines, pump, alarm and extinguishers.'],
        { type: 'select', noConfirm: true, options: CHOICE }),
    ],
  },
  {
    id: 'soil', name: { bn: 'মাটি', en: 'Soil' },
    fields: [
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
      f('soilBearing', 100, 50, 300, 'kN/m²', 'engineer', ['মাটির ভারবহন ক্ষমতা (ফুটিংয়ের জন্য)', 'Soil bearing capacity (for footings)'],
        ['ফুটিং ও র‍্যাফট এই মানে হিসাব হয়। মাটির রিপোর্ট থাকলে তার SPT থেকে নিজে আসে; এখানে অন্য মান দিলে সেটাই ধরা হয়। ১০০ মানে প্রায় ১ টন প্রতি বর্গফুট, শক্ত মাটির জন্য। নরম বা ভরাট মাটিতে কম হবে।', 'Footings and rafts are sized with this. With a soil report it comes from its SPT values; a different value entered here is used instead. 100 is about 1 ton a sq ft, for firm ground. Soft or filled ground carries less.'], ASSUMED),
      f('footingLoad', null, 1, 100000, 'kN', 'engineer', ['এক ভাগ ভার (ফুটিংয়ের জন্য)', 'Load of one part (for footings)'],
        ['নিজে থেকে হিসাব হয়: কোণের কলাম ১ ভাগ, পাশের ২ ভাগ, ভেতরের ৪ ভাগ ভার নেয়।', 'Worked out by itself: a corner column carries 1 part, an edge column 2 and an inner column 4.'], { optional: true, hidden: true }),
      f('footingDepth', null, 1.5, 10, 'm', 'engineer', ['ফুটিংয়ের গভীরতা', 'Footing depth'],
        ['নিজে থেকে হিসাব হয়: সাধারণত ১.৫ মিটার; ওপরের মাটি নরম হলে মাটির রিপোর্ট দেখে শক্ত মাটি পর্যন্ত গভীরে।', 'Worked out by itself: usually 1.5 m; deeper, down to firm ground, when the soil report shows soft ground on top.'], { optional: true, hidden: true }),
      f('clayBearingFactor', 6, 3, 12, '', 'engineer', ['কাদামাটির ভারবহন গুণক (SPT-এর N-এর কত গুণ)', 'Clay bearing factor (times the SPT N)'],
        ['মাটির রিপোর্ট থাকলে ফুটিংয়ের নিচে কাদা বা পলিমাটির ভারবহন ক্ষমতা ধরা হয় এই গুণক × N কিলোনিউটন/বর্গমিটার (বালিতে 10 × N)। 6 সাবধানী মান; প্রকৌশলীর কথামতো বদলান। বেশি দিলে ফুটিং বা র‍্যাফট বেশি আসবে, পাইল কম।', 'With a soil report, the bearing capacity of clay or silt under the footings is taken as this factor × N kN/m² (10 × N in sand). 6 is a careful value; change it as the engineer says. A higher value gives more footings or rafts and fewer piles.'],
        { noConfirm: true }),
    ],
  },
  {
    id: 'piling', name: { bn: 'পাইলিং', en: 'Piling' },
    fields: [
      f('foundationType', 'auto', 0, 0, '', 'engineer', ['ফাউন্ডেশনের ধরন', 'Foundation type'],
        ['অটো রাখলে অ্যাপ নিজে বেছে নেয়: ৫ তলা পর্যন্ত, মাটি নরম না হলে এবং জায়গায় ধরলে আলাদা ফুটিং; না ধরলে পুরো ভবনের নিচে র‍্যাফট; তাও না হলে পাইল। প্রকৌশলীর নকশা থাকলে সেটাই বেছে নিন।', 'On auto the app chooses: separate footings up to 5 floors when the ground is not soft and they fit; a raft under the whole building when they do not; piles otherwise. If the engineer has a design, choose that.'],
        { type: 'select', noConfirm: true, options: {
          auto: { bn: 'অটো', en: 'Auto' }, footing: { bn: 'আলাদা ফুটিং', en: 'Separate footings' }, mat: { bn: 'র‍্যাফট', en: 'Raft' }, pile: { bn: 'পাইল', en: 'Piles' },
        } }),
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
      f('waterTankLoad', null, 0, 100000, 'kN', 'engineer', ['ছাদের পানির ট্যাংকের ভার', 'Load of the water tank on the roof'],
        ['পানি ভরা ট্যাংকের মোট ভার, ফাউন্ডেশনের লোডে যোগ হয়। ফাঁকা থাকলে প্রতি বাসায় 10 কিলোনিউটন ধরা হয় (5 জন, দিনে প্রায় 150 লিটার করে, এক দিনের পানি, ট্যাংকসহ প্রায় 1 টন)। প্রকৌশলীর নকশার মান দিন।', 'The full tank’s weight, added to the foundation load. While empty, 10 kN a home is used (5 people at about 150 litres a day each, one day stored, with the tank about 1 tonne). Enter the engineer’s value.'], { optional: true, design: true }),
      f('withQuakePiles', true, 0, 0, '', 'engineer', ['ভূমিকম্পের বাড়তি পাইল ধরুন', 'Add piles for earthquakes'],
        ['৪ তলা বা বেশি ভবনে ভূমিকম্পে ভবন দুলে উঠলে পাশের ও কোণের কলামে চাপ বাড়ে। চালু থাকলে সেই কলামের নিচে বাড়তি পাইল এই হিসাবে ধরা হয় (জাতীয় ইমারত নির্মাণ বিধিমালার সহজ পদ্ধতিতে, আনুমানিক)। বন্ধ করলে শুধু ছাদ ও মেঝের ভারে পাইল ধরা হয়।', 'In a building of 4 floors or more, an earthquake sways the building and the edge and corner columns press harder. When on, the extra piles under them are in this estimate (by the simple method of the building code, roughly). When off, the piles carry only the floors\' load.'],
        { type: 'checkbox', noConfirm: true }),
      f('pileLabourIncluded', true, 0, 0, '', 'contractor', ['পাইলিংয়ের দরে শ্রমিকের মজুরি ধরা আছে', 'The piling rate includes labour'],
        ['টিক থাকলে এবং পাইলিংয়ের দর দেওয়া থাকলে, পাইলের মালামালের ওপর আলাদা শ্রমিক খরচ যোগ হয় না। ভুল হলে মজুরি দুইবার গোনা হবে বা বাদ পড়বে।', 'When ticked and a piling rate is entered, no extra labour is added to the pile materials. If wrong, labour is counted twice or left out.'], { type: 'checkbox' }),
      f('pileLoadTest', false, 0, 0, '', 'engineer', ['পাইল লোড টেস্ট করা হবে', 'A pile load test will be done'],
        ['লোড টেস্ট না হলে মাটির রিপোর্টের মান যেমন আছে তেমন ধরা হয় (নিরাপত্তা গুণক 2.5 থেকে 3)। টিক দিলে গুণক 2.0 ধরা হয়, তাই পাইল কিছু কম লাগে, আর টেস্টের খরচ যোগ হয় (100 পাইলে 1টি, কমপক্ষে 1টি)। টেস্টে পাইলকে নকশার 2 গুণ ভার নিতে হবে; না পারলে পাইল বাড়াতে হবে।', 'Without a load test, the soil report’s value is used as it is (safety factor 2.5 to 3). When ticked, a factor of 2.0 is used, so somewhat fewer piles are needed, and the test cost is added (1 in 100 piles, at least 1). The test pile must carry twice the design load; if it cannot, more piles are needed.'],
        { type: 'checkbox', noConfirm: true }),
      f('loadTestSafetyFactor', 2, 1.5, 3, '', 'engineer', ['লোড টেস্ট হলে নিরাপত্তা গুণক (ডিফল্ট)', 'Safety factor with a load test (default)'],
        ['লোড টেস্ট হলে রিপোর্টের গুণক এতে নামে, যদি রিপোর্টে টেস্ট না হওয়া পাইলের আলাদা নিয়ম না থাকে। প্রকৌশলীর সাথে মিলিয়ে নিন।', 'With a load test the report\'s factor comes down to this, unless the report has its own rule for untested piles. Check with the engineer.'],
        { noConfirm: true }),
      f('pileSafetyFactor', 3, 2, 5, '', 'engineer', ['নিরাপত্তা গুণক (SPT থেকে পাইলের মান)', 'Safety factor (pile value from SPT)'],
        ['মাটির রিপোর্টে কোনো পাইলের মাপের মান না থাকলে SPT থেকে হিসাব করা হয়, এই গুণকে ভাগ করে। রিপোর্টের নিজের মানে আগেই গুণক ধরা আছে, তাই সেখানে এটি লাগে না। কম দিলে পাইল কম আসবে, কিন্তু ঝুঁকি বাড়বে; প্রকৌশলীর কথামতো দিন।', 'When the soil report has no value for a pile size, it is worked out from the SPT readings and divided by this factor. The report’s own values already include their factor, so it is not used for them. A lower value gives fewer piles, but more risk; enter what the engineer says.'],
        { noConfirm: true }),
      // The pile raft's soil share (go-live, 2026-12-21, owner): an engineer's default the admin can change, same value.
      f('pileRaftSoilShare', 0.5, 0, 1, '', 'engineer', ['পাইল র‍্যাফটের নিচের মাটি কতটা ভার নেয় (ডিফল্ট)', 'Pile raft: share of the soil bearing used (default)'],
        ['আলাদা ক্যাপে পাইল না ধরলে পুরো ভবনের নিচে একটি পাইল র‍্যাফট হয়। তার নিচের মাটি নিজের ভারবহন ক্ষমতার এই অংশ নেয়, বাকিটা পাইল। 0.5 মানে অর্ধেক। প্রকৌশলীর নকশা অনুযায়ী দিন।', 'When the piles do not fit under separate caps, one pile raft goes under the whole building. The soil under it carries this share of its bearing capacity, the piles the rest. 0.5 means half. Enter what the engineer designs.'],
        { noConfirm: true }),
      f('foundationContingencyPct', 10, 0, 50, '%', 'engineer', ['পাইলের সম্ভাব্য বাড়তি খরচ', 'Contingency on the piles'],
        ['পাইলের সংখ্যা আর দৈর্ঘ্য মাটি ও নকশার ওপর বদলাতে পারে। পাইলের খরচের এই অংশ মোট খরচে আলাদা লাইনে যোগ হয়, যাতে বাড়তি টাকা চোখে পড়ে, পাইলের সংখ্যায় লুকিয়ে না থাকে।', 'The number and length of the piles can change with the soil and the design. This share of the pile cost is added to the total as its own line, so the extra money is in plain sight instead of hidden in the number of piles.'],
        { noConfirm: true }),
      // The piling switch (2026-12-20, the owner's order): without a soil report the piling cost can be left out; the
      // foundation is then not included and the total is incomplete. With a report that needs piles it is locked on.
      f('withPiling', 'no', 0, 0, '', 'engineer', ['পাইলিংয়ের খরচ ধরুন', 'Include piling cost'],
        ['না (শুরুতে): মাটির রিপোর্ট না থাকলে পাইল ধরা হয় না, জোর করেও না; ফুটিং বা র‍্যাফট ধরা হয়, আর ৩ তলা থেকে মাটি পরীক্ষার পরামর্শ দেখায়। হ্যাঁ: পাইল ধরা হয়। নিজে থেকে: ধরে নেওয়া মাটিতে যেখানে লাগে সেখানে পাইল। মাটির রিপোর্টে পাইল লাগলে সবসময় ধরা হয়, কারণসহ।', 'No (to start with): without a soil report piles are not counted, and never forced; footings or a raft are counted, and from 3 floors a soil test is recommended. Yes: piles are counted. Automatic: piles where the assumed soil needs them. When the soil report needs piles they are always counted, with the reason.'],
        { type: 'select', noConfirm: true, options: CHOICE }),
      f('pileWithoutTest', false, 0, 0, '', 'engineer', ['মাটি পরীক্ষা ছাড়া পাইল ধরুন', 'Estimate piles without a soil test'],
        ['অ্যাপ নিজে দেয়: মাটির রিপোর্ট ছাড়া পাইল ধরে নেওয়া মাটিতে হিসাব হলে চালু থাকে, যাতে সংরক্ষিত এস্টিমেটেও তা বোঝা যায়।', 'Set by the app: on when the piles are worked out on the assumed soil without a soil report, so a saved estimate still says so.'],
        { type: 'checkbox', noConfirm: true, hidden: true }),
      f('pileFriction', 6, 5, 60, 'kN/m²', 'engineer', ['নরম মাটির সর্বনিম্ন ঘর্ষণ (মাটি পরীক্ষা ছাড়া পাইলের জন্য)', 'Lowest friction of soft soil (for piles without a soil test)'],
        ['মাটির রিপোর্ট না থাকলে পাইল হিসাব হয় অ্যাপের দুটি নমুনা মাটির রিপোর্টের SPT-তে, যেটায় কম আসে, রিপোর্টের মতো একই পদ্ধতিতে (গায়ের ঘর্ষণ ও তলার ভার)। ওপরের নরম স্তরে পাইলের গায়ে প্রতি বর্গমিটারে ঘর্ষণ এর কম ধরা হয় না, নিরাপত্তাসহ। ৬ ধরা হয়, কারণ ঢাকার দুটি মাটির রিপোর্টে নিরাপদ মান ৬ থেকে ১১। বেশি দিলে পাইল কম আসবে, কিন্তু ঝুঁকি বাড়বে।', 'Without a soil report, the piles are worked out on the SPT readings of the app’s two sample soil reports, the lower of the two, by the same method as with a report (side friction and tip). In the soft top layers the friction on each square metre of the pile side is never taken below this, with the safety margin. 6 is used because the two Dhaka soil reports allow 6 to 11. A higher value gives fewer piles, but more risk.'], ASSUMED),
      f('withPileHead', true, 0, 0, '', 'contractor', ['পাইলের মাথা ভাঙা ধরুন', 'Include breaking the pile heads'],
        ['ঢালাইয়ের পর পাইলের ওপরের দুর্বল কংক্রিট ভেঙে ক্যাপের লেভেলে আনা হয়। প্রায় সব পাইলে লাগে।', 'After casting, the weak concrete at the top of each pile is broken down to the cap level. Nearly every pile needs it.'], { type: 'checkbox', noConfirm: true }),
      f('withIntegrity', false, 0, 0, '', 'engineer', ['পাইল ইন্টিগ্রিটি টেস্ট ধরুন', 'Include pile integrity tests'],
        ['প্রতিটি পাইল ভাঙা বা ফাঁপা কি না, ছোট হাতুড়ির পরীক্ষায় দেখা হয়।', 'A small hammer test on every pile shows if it is broken or has gaps.'], { type: 'checkbox', noConfirm: true }),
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
      f('columnTaper', true, 0, 0, '', 'engineer', ['ওপরের তলায় কলাম ছোট (প্রতি 3 তলায়)', 'Smaller columns higher up (every 3 floors)'],
        ['ওপরের কলাম কম তলার ভার নেয়, তাই প্রতি 3 তলা পরপর কলাম ছোট ধরা হয় (কমপক্ষে 300 মিমি)। এতে কংক্রিট ও রড কম লাগে। প্রকৌশলীর নকশায় সব তলায় একই মাপ হলে টিক তুলে দিন।', 'Upper columns carry fewer floors, so every 3 floors the columns get smaller (at least 300 mm). This saves concrete and steel. Untick it if the engineer’s design keeps one size on every floor.'],
        { type: 'checkbox', noConfirm: true }),
      f('columnHeight', 3, 2, 6, 'm', 'architect', ['এক তলার উচ্চতা', 'Floor-to-floor height'],
        ['এক তলার মেঝে থেকে পরের তলার মেঝে পর্যন্ত। কলাম থেকে স্ল্যাবের পুরুত্ব অ্যাপ নিজে বাদ দেয়। ভুল হলে কলামের কংক্রিট ও রডের হিসাব ভুল হবে।', 'From the top of one floor to the top of the next. The app takes the slab thickness off the columns. If wrong, column concrete and steel are wrong.']),
      f('capConcrete', 12, 0, 1000, 'm³', 'engineer', ['পাইল ক্যাপ / ফুটিং কংক্রিট', 'Pile cap / footing concrete'],
        ['সব পাইল ক্যাপ বা ফুটিংয়ের মোট আয়তন। ভুল হলে ফাউন্ডেশনের খরচ ভুল হবে।', 'Total volume of all pile caps or footings. If wrong, foundation cost is wrong.'], DESIGN),
      f('stairCount', 1, 0, 4, '', 'architect', ['সিঁড়ির সংখ্যা', 'Number of stairs'],
        ['সাধারণত একটি। বড় বা উঁচু ভবনে আগুনের সময় বের হওয়ার জন্য দুটি লাগে।', 'Usually one. Large or tall buildings need two, for escape in a fire.'], INT),
      f('withStair', 'auto', 0, 0, '', 'architect', ['তলার মাঝে সিঁড়ি', 'Stairs between floors'],
        ['নিজে থেকে: 2 তলা বা বেশি হলে প্রতি দুই তলার মাঝে একটি করে সিঁড়ি। 1 তলা ভবনে সিঁড়ি ধরা হয় না; ছাদে ওঠার সিঁড়ি নিচে আলাদা টিক।', 'Automatic: from 2 floors, one flight between each two floors. A 1-floor building has none; the stair to the roof is its own tick below.'],
        { type: 'select', noConfirm: true, options: CHOICE }),
      f('withRoofStair', false, 0, 0, '', 'architect', ['ছাদে ওঠার সিঁড়ি ধরুন', 'Include a stair to the roof'],
        ['সবচেয়ে ওপরের তলা থেকে ছাদে ওঠার একটি সিঁড়ি (মমটি ঘর আলাদা ধরা হয় না)।', 'One flight from the top floor up to the roof (the stair room on the roof is not counted).'], { type: 'checkbox', noConfirm: true }),
      // BNBC 2020 Part 6, Section 2.3: 2.0 kN/m² for homes (loads.ts) [VERIFY with the engineer].
      f('liveLoad', LOADS.live, 0, 20, 'kN/m²', 'engineer', ['মানুষ ও আসবাবের লোড', 'Live load'],
        ['প্রতি বর্গমিটার মেঝেতে মানুষ ও আসবাবের ভার। আবাসিক ভবনের জন্য জাতীয় বিল্ডিং কোড (২০২০) অনুযায়ী 2 ধরা হয়েছে, প্রকৌশলীর সাথে মিলিয়ে নিন।', 'People and furniture on each m² of floor. 2 is used for homes, as in the national building code (2020), so check it with the engineer.'], ASSUMED),
      // BNBC 2020 Part 6, Section 2.2: 1.5 kN/m² of floor finish (loads.ts) [VERIFY with the engineer].
      f('finishLoad', LOADS.finish, 0, 10, 'kN/m²', 'engineer', ['ফিনিশিংয়ের লোড', 'Finishes load'],
        ['টাইলস ও মেঝের ফিনিশিংয়ের ভার। জাতীয় বিল্ডিং কোড (২০২০) অনুযায়ী 1.5 ধরা হয়েছে, প্রকৌশলীর সাথে মিলিয়ে নিন।', 'Weight of tiles and floor finishes. 1.5 is used, as in the national building code (2020), so check it with the engineer.'], ASSUMED),
    ],
  },
  {
    id: 'walls', name: { bn: 'দেয়াল', en: 'Walls' },
    fields: [
      f('wallLength', 150, 0, 5000, 'm', 'architect', ['প্রতি তলায় দেয়ালের মোট দৈর্ঘ্য', 'Total wall length per floor'],
        ['এক তলার সব দেয়ালের দৈর্ঘ্যের যোগফল; কলামের ভেতরের অংশ ধরবেন না। ভুল হলে ইট ও প্লাস্টারের হিসাব ভুল হবে।', 'Sum of all wall lengths on one floor; leave out the parts inside columns. If wrong, bricks and plaster are wrong.']),
      f('planWallLength', null, 0, 5000, 'm', 'architect', ['নকশা থেকে প্রতি তলার দেয়াল', 'Wall length per floor from a plan'],
        ['ভবনের ছবিতে বেছে নেওয়া নকশা বা স্থপতির নকশা (ক্যাড ফাইল) থেকে মাপা দেয়াল। দিলে ভবনের মাপ থেকে হিসাব করা দেয়ালের বদলে এটি ধরা হয়; খালি থাকলে আগের মতো।', 'The wall measured on the plan chosen in the building view, or on the architect\'s drawing (CAD file). When given it is used instead of the wall worked out from the building\'s size; empty, as before.'],
        { optional: true }),
      f('wallHeight', 3, 2, 6, 'm', 'architect', ['দেয়ালের উচ্চতা', 'Wall height'],
        ['গাঁথনির উচ্চতা। অ্যাপ স্ল্যাবের নিচ পর্যন্তই ধরে। বেশি ধরলে ইট ও প্লাস্টার বেশি আসবে।', 'Height of the brickwork on one floor. The app stops at the underside of the slab. If too high, bricks and plaster come out too high.']),
      f('wallThickness', 0.127, 0.075, 0.4, 'm', 'architect', ['ভেতরের দেয়ালের পুরুত্ব', 'Inner wall thickness'],
        ['ঘর, বাথরুম ও ফ্ল্যাটের মাঝের দেয়াল। 0.127 মি. = 5 ইঞ্চি দেয়াল।', 'Walls between rooms, washrooms and flats. 0.127 m is a 5-inch wall.']),
      f('outerWallThickness', 0.25, 0.075, 0.4, 'm', 'architect', ['বাইরের দেয়ালের পুরুত্ব', 'Outer wall thickness'],
        ['ভবনের চারপাশের দেয়াল। 0.25 মি. = 10 ইঞ্চি দেয়াল, এতে 5 ইঞ্চির প্রায় দ্বিগুণ ইট লাগে। অনেক নতুন ভবনে বাইরেও 5 ইঞ্চি দেয়াল হয়; নকশা দেখে দিন।', 'The walls round the building. 0.25 m is a 10-inch wall, with about twice the bricks of a 5-inch one. Many new buildings use 5-inch outer walls too, so check the drawings.'], ASSUMED),
      f('openingArea', null, 0, 5000, 'm²', 'architect', ['প্রতি তলায় দরজা-জানালার মোট আয়তন', 'Door and window area per floor'],
        ['এই জায়গা ইট ও প্লাস্টার থেকে বাদ যায়। ফাঁকা থাকলে ঘরের সংখ্যা থেকে অনুমান করা হয় (2টি ফ্ল্যাট, 3টি শোবার ঘরে প্রতি তলায় প্রায় 58 বর্গমিটার)। স্থপতির আসল মান দিন।', 'This area is taken off the bricks and plaster. While it is empty, it is assumed from the rooms (about 58 m² a floor for 2 flats with 3 bedrooms). Enter the architect’s real value.'], { optional: true }),
      // One room's doors and windows (combined round): left empty, by the kind of room (calc.ts roomOpenings).
      f('roomDoors', null, 0, 10, '', 'architect', ['প্রতি ঘরে দরজা', 'Doors in each room'],
        ['ফাঁকা থাকলে: ঘর, স্টোর ও গার্ড রুমে একটি; দোকানে শাটার ছাড়া দরজা শুধু পেছনের দরজা চালু থাকলে।', 'Left empty: one in a room, store or guard room; a shop has a door besides its shutter only when the back door is on.'], { ...INT, optional: true }),
      f('roomWindows', null, 0, 20, '', 'architect', ['প্রতি ঘরে জানালা', 'Windows in each room'],
        ['ফাঁকা থাকলে: ঘর ও গার্ড রুমে দুটি, স্টোরে একটি, দোকানে নেই।', 'Left empty: two in a room or guard room, one in a store, none in a shop.'], { ...INT, optional: true }),
      f('doorWidth', 0.9, 0.5, 3, 'm', 'architect', ['দরজার প্রস্থ', 'Door width'],
        ['একটি ঘরের দরজা।', 'A room\'s door.'], { noConfirm: true }),
      f('doorHeight', 2.1, 1.5, 3, 'm', 'architect', ['দরজার উচ্চতা', 'Door height'],
        ['একটি ঘরের দরজা।', 'A room\'s door.'], { noConfirm: true }),
      f('windowWidth', 1.2, 0.3, 3, 'm', 'architect', ['জানালার প্রস্থ', 'Window width'],
        ['একটি ঘরের জানালা।', 'A room\'s window.'], { noConfirm: true }),
      f('windowHeight', 1.2, 0.3, 3, 'm', 'architect', ['জানালার উচ্চতা', 'Window height'],
        ['একটি ঘরের জানালা।', 'A room\'s window.'], { noConfirm: true }),
      f('shutterWidth', null, 3, 60, 'ft', 'architect', ['শাটারের প্রস্থ', 'Shutter width'],
        ['দোকানের সামনের রোলিং শাটার, ফুটে। ফাঁকা থাকলে সামনের পুরো দেয়াল। শাটারের জায়গায় ইট ও প্লাস্টার থাকে না, ওপরে লিন্টেল থাকে।', 'The shop\'s rolling shutter in front, in feet. Left empty, the whole front wall. There is no brick or plaster where it is, and a lintel above it.'], { optional: true }),
      f('shutterHeight', 2.4, 1.8, 4, 'm', 'architect', ['শাটারের উচ্চতা', 'Shutter height'],
        ['দোকানের রোলিং শাটার।', 'The shop\'s rolling shutter.'], { noConfirm: true }),
      f('backDoor', false, 0, 0, '', 'architect', ['দোকানের পেছনে দরজা', 'A back door to the shop'],
        ['দোকানে শাটারের সাথে পেছনে একটি দরজা।', 'A door at the back of the shop besides the shutter.'], { type: 'checkbox', noConfirm: true }),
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
      f('waste', 5, 0, 20, '%', 'contractor', ['অপচয় (রড ছাড়া)', 'Waste (other than steel)'],
        ['কাটা, ভাঙা ও নষ্ট মালামালের জন্য বাড়তি। কম ধরলে কাজের মাঝে মাল কম পড়বে।', 'Extra for cutting, breakage and loss. If too low, you will run short during work.']),
      f('wasteSteel', 3, 0, 20, '%', 'contractor', ['রডের অপচয়', 'Steel waste'],
        ['রড মেপে কাটা হয়, তাই অপচয় কম, সাধারণত 2 থেকে 5%।', 'Bars are cut to a list, so the waste is small, usually 2 to 5%.']),
      f('aggregate', 'auto', 0, 0, '', 'engineer', ['কংক্রিটে পাথর না খোয়া', 'Stone chips or brick chips in concrete'],
        ['নিজে থেকে: 5 তলা থেকে পাথর, তার কমে খোয়া। পাইলে সবসময় পাথর, লিন কংক্রিটে সবসময় খোয়া। পুরো কাঠামোয় একই রকম।', 'Automatic: stone from 5 floors, brick chips below. Piles always stone, lean concrete always brick chips. The same in the whole frame.'],
        { type: 'select', options: { auto: { bn: 'নিজে থেকে ঠিক হবে', en: 'Decide automatically' }, stone: { bn: 'পাথর কুচি', en: 'Stone chips' }, brick: { bn: 'ইটের খোয়া', en: 'Brick chips' } } }),
      f('steelPerM3', 100, 40, 250, 'kg/m³', 'engineer', ['রডের তালিকা ছাড়া ফুটিংয়ে প্রতি ঘনমিটারে রড', 'Steel per m³ of footings without a bar list'],
        ['শুধু পাইল ছাড়া নিজে দেওয়া ফুটিংয়ে লাগে। পাইল, ক্যাপ, কলাম, বিম, ছাদ ও সিঁড়ির রড রড ধরে ধরে গোনা হয় (রডের নকশা দেখুন)।', 'Only for footings entered without piles. Piles, caps, columns, beams, slabs and stairs are counted bar by bar (see Bar design).']),
      f('cementPerM3', 8, 4, 12, 'bags/m³', 'engineer', ['কংক্রিটে সিমেন্ট', 'Cement in concrete'],
        ['প্রতি ঘনমিটার কংক্রিটে 50 কেজির ব্যাগ। 1:1.5:3 মিশ্রণে প্রায় 8, 1:2:4-এ প্রায় 6.3 ব্যাগ। কম হলে কংক্রিট দুর্বল হবে।', '50 kg bags in each m³ of concrete. About 8 for a 1:1.5:3 mix and 6.3 for 1:2:4. Too little makes weak concrete.']),
      f('sandPerM3', 0.42, 0.2, 1, 'm³/m³', 'engineer', ['কংক্রিটে সিলেট বালি', 'Sylhet sand in concrete'],
        ['প্রতি ঘনমিটার কংক্রিটে মোটা (সিলেট) বালি। 1:1.5:3 মিশ্রণে প্রায় 0.42।', 'Coarse (Sylhet) sand in each m³ of concrete. About 0.42 for a 1:1.5:3 mix.']),
      f('stonePerM3', 0.84, 0.4, 1.5, 'm³/m³', 'engineer', ['কংক্রিটে পাথর বা খোয়া', 'Stone or brick chips in concrete'],
        ['প্রতি ঘনমিটার কংক্রিটে পাথর কুচি বা খোয়া। 1:1.5:3 মিশ্রণে প্রায় 0.84।', 'Stone or brick chips in each m³ of concrete. About 0.84 for a 1:1.5:3 mix.']),
      f('mortarCement', 7, 2, 15, 'bags/m³', 'engineer', ['মসলায় সিমেন্ট', 'Cement in mortar'],
        ['প্রতি ঘনমিটার ভেজা গাঁথনির মসলায় সিমেন্ট। কম হলে দেয়াল দুর্বল হবে।', 'Cement in each m³ of wet brick mortar. Too little makes weak walls.']),
      f('mortarSand', 0.9, 0.5, 1.5, 'm³/m³', 'engineer', ['মসলায় লোকাল বালি', 'Local sand in mortar'],
        ['প্রতি ঘনমিটার গাঁথনির মসলায় বালি। ভুল হলে বালির হিসাব ও মসলার মানে প্রভাব পড়ে।', 'Sand in each m³ of brick mortar. If wrong, sand quantity and mortar quality are affected.']),
      f('plasterCement', 0.09, 0.02, 1, 'bags/m²', 'engineer', ['প্লাস্টারে সিমেন্ট', 'Cement in plaster'],
        ['প্রতি বর্গমিটার দেয়ালে 12 মিমি 1:4 প্লাস্টারে প্রায় 0.09 ব্যাগ। ছাদের নিচে (সিলিং) এর অর্ধেক ধরা হয়।', 'About 0.09 bags in each m² of 12 mm 1:4 wall plaster. Ceilings take half of that.']),
      f('plasterSand', 0.013, 0.005, 0.1, 'm³/m²', 'engineer', ['প্লাস্টারে লোকাল বালি', 'Local sand in plaster'],
        ['প্রতি বর্গমিটার 12 মিমি 1:4 প্লাস্টারে প্রায় 0.013 ঘনমিটার।', 'About 0.013 m³ in each m² of 12 mm 1:4 plaster.']),
    ],
  },
  {
    id: 'rates', name: { bn: 'দর', en: 'Rates' },
    note: { bn: 'যাচাই না করা দর। বর্তমান স্থানীয় বাজারদর দিয়ে হালনাগাদ করুন।', en: 'Not verified, update with current local market rates.' },
    fields: [
      f('rateCement', 500, 1, 10000, '৳/bag', 'contractor', ['সিমেন্ট (50 কেজি ব্যাগ)', 'Cement (50 kg bag)'],
        ['সাম্প্রতিক খবরে দাম প্রায় ৳490 থেকে ৳550। ভুল হলে মোট খরচ ভুল হবে।', 'Recent reports put it between about ৳490 and ৳550. If wrong, the total cost is wrong.'], EXAMPLE),
      f('rateSand', 1800, 1, 100000, '৳/m³', 'contractor', ['সিলেট বালি (মোটা)', 'Sylhet sand (coarse)'],
        ['কংক্রিটের জন্য। 2026 সালে প্রায় ৳37–52 প্রতি ঘনফুট (৳1,300–1,850 প্রতি ঘনমিটার)।', 'For concrete. About ৳37–52 a cubic foot in 2026 (৳1,300–1,850 a cubic metre).'], EXAMPLE),
      f('rateLocalSand', 800, 1, 100000, '৳/m³', 'contractor', ['লোকাল বালি (মিহি)', 'Local sand (fine)'],
        ['গাঁথনি, প্লাস্টার ও লিন কংক্রিটের জন্য। 2026 সালে প্রায় ৳17–27 প্রতি ঘনফুট (৳600–950 প্রতি ঘনমিটার)।', 'For mortar, plaster and lean concrete. About ৳17–27 a cubic foot in 2026 (৳600–950 a cubic metre).'], EXAMPLE),
      f('rateStone', 7800, 1, 100000, '৳/m³', 'contractor', ['পাথর কুচি', 'Stone chips'],
        ['¾ ইঞ্চি পাথর, 2026 সালে প্রায় ৳220 প্রতি ঘনফুট (৳7,800 প্রতি ঘনমিটার)। মান ও পরিবহনের ওপর বদলায়।', '¾ inch stone, about ৳220 a cubic foot in 2026 (৳7,800 a cubic metre). Varies with grade and transport.'], EXAMPLE),
      f('rateBrickChips', 4500, 1, 100000, '৳/m³', 'contractor', ['ইটের খোয়া', 'Brick chips'],
        ['প্রথম শ্রেণির ইটের খোয়া, প্রায় ৳120–140 প্রতি ঘনফুট। যাচাই না করা দর।', 'First-class brick chips, about ৳120–140 a cubic foot. Not verified.'], EXAMPLE),
      f('rateSteel', 95, 1, 1000, '৳/kg', 'contractor', ['রড', 'Steel rod'],
        ['সাম্প্রতিক মিলগেট দর প্রতি টনে প্রায় ৳80,000–95,000; পরিবহনসহ খুচরা দর বেশি। রডের দরে ছোট ভুলও মোট খরচে বড় পার্থক্য আনে।', 'Recent mill-gate prices are around ৳80,000–95,000 per tonne; retail is higher with transport. A small error makes a big difference.'], EXAMPLE),
      f('rateBricks', 12, 0.1, 1000, '৳/pc', 'contractor', ['ইট (প্রতিটি)', 'Bricks (each)'],
        ['যাচাই না করা দর; ইটের গ্রেডের ওপর বদলায়। ভুল হলে গাঁথনির খরচ ভুল হবে।', 'Unverified rate; varies with grade. If wrong, brickwork cost is wrong.'], EXAMPLE),
      f('rateTiles', 900, 1, 50000, '৳/m²', 'contractor', ['টাইলস', 'Tiles'],
        ['যাচাই না করা দর; ব্র্যান্ড ও মাপের ওপর অনেক বদলায়। ভুল হলে ফিনিশিং খরচ ভুল হবে।', 'Unverified rate; varies a lot by brand and size. If wrong, finishing cost is wrong.'], EXAMPLE),
      f('labourPct', 25, 0, 100, '%', 'contractor', ['শ্রমিক ও অন্যান্য খরচ', 'Labour and other costs'],
        ['ঢালাই, গাঁথনি, প্লাস্টার ও টাইলসের মালামালের খরচের ওপর হার। ঠিকাদারেরা সাধারণত প্রতি বর্গফুটে ৳180–250 নেন, যা এই মালামালের প্রায় 20–30%। কোটেশন নিন।', 'A percentage of the materials for concrete, brickwork, plaster and tiles. Contractors usually ask ৳180–250 a sq ft, about 20–30% of these materials. Get a quote.'], EXAMPLE),
      f('rateBoredPile', 1800, 0, 100000, '৳/m', 'contractor', ['বোরড পাইলের কাজ', 'Bored piling work'],
        ['৫০০ মিমি (২০ ইঞ্চি) পাইলের প্রতি মিটারে বোরিং ও যন্ত্রের খরচ, কংক্রিট ও রড ছাড়া। অন্য মাপের পাইলে দর ব্যাসের অনুপাতে বাড়ে বা কমে (৬১০ মিমিতে ১.২ গুণ, ৪০৬ মিমিতে ০.৮ গুণ)। ফাঁকা থাকলে মোট খরচ কম দেখাবে।', 'Boring and rig cost per metre of a 500 mm (20 inch) pile, without concrete and steel. Other sizes go up or down with the width (1.2 times for 610 mm, 0.8 times for 406 mm). While empty, the total is too low.'], { optional: true, ...EXAMPLE }),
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
      f('overlapPct', 35, 0, 80, '%', 'contractor', ['পরপর দুই কাজ কতটা একসাথে চলবে', 'Overlap between one task and the next'],
        ['0 মানে একটির পর একটি। যেমন নিচের তলায় প্লাস্টার শুরু হলে ওপরের তলায় গাঁথনি চলতে পারে। পাইলিং শেষ না হলে অন্য কাজ শুরু ধরা হয় না।',
          '0 means one after another. For example, plastering can start on lower floors while brickwork continues above. Nothing overlaps with piling.'], { noConfirm: true }),
      // A small load-bearing job's schedule (combined round, phase 3 item 12): digging and backfill, and the curing
      // before the props come off, each in the time line.
      f('crewEarth', 6, 1, 100, 'people', 'contractor', ['মাটি কাটা ও ভরাট: শ্রমিক', 'Excavation and backfill: crew size'],
        ['ছোট ভারবাহী কাজে ফুটিংয়ের নালা কাটা ও পরে মাটি ভরাট করার দল।', 'The team that digs the footing trench and fills it back, on a small load-bearing job.'], { noConfirm: true }),
      f('outEarth', 8, 0.5, 500, 'm³/day', 'contractor', ['মাটি কাটা ও ভরাট: দৈনিক কাজ', 'Excavation and backfill: crew output per day'],
        ['দলটি দিনে কত ঘনমিটার কেটে ও ভরাট করে।', 'How many m³ the team digs and fills back in a day.'], { noConfirm: true }),
      f('curingDays', 14, 0, 60, 'days', 'engineer', ['ছাদ ঢালাইয়ের পরে কিউরিং (ঠেকা খোলার আগে)', 'Curing after casting the roof (before the props come off)'],
        ['ছাদ ঢালাইয়ের পরে এত দিন ঠেকা থাকে ও পানি দেওয়া হয়; তারপর নিচে প্লাস্টার। প্রকৌশলীর সাথে মিলিয়ে নিন।', 'For these days after the roof is cast the props stay and it is kept wet; then the ceiling is plastered. Check with the engineer.'], { noConfirm: true }),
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
      f('beamBarMm', null, 10, 32, 'mm', 'engineer', ['বিমের মূল রডের মাপ', 'Beam main bar size'],
        ['খালি থাকলে 500 মিমির কম গভীর বিমে 16, বড় বিমে 20 মিমি।', 'Empty: 16 mm for beams less than 500 mm deep, 20 mm for deeper ones.'], { optional: true, noConfirm: true }),
      f('beamStirrupMm', null, 6, 16, 'mm', 'engineer', ['বিমের রিংয়ের রডের মাপ', 'Beam ring (stirrup) bar size'],
        ['খালি থাকলে 16 মিমি বা মোটা মূল রডে 10, চিকন রডে 8 মিমি।', 'Empty: 10 mm with main bars of 16 mm and up, 8 mm below.'], { optional: true, noConfirm: true }),
      f('beamStirrupCloseAt', null, 50, 300, 'mm', 'engineer', ['কলামের কাছে বিমের রিংয়ের দূরত্ব', 'Beam ring spacing near the columns'],
        ['খালি থাকলে d/4, 8টি মূল রডের মাপ, 24টি রিংয়ের মাপ বা 300 মিমির মধ্যে যেটি কম। কলামের মুখ থেকে বিমের গভীরতার দ্বিগুণ পর্যন্ত।', 'Empty: d/4, 8 main bar sizes, 24 ring sizes or 300 mm, whichever is least. From the column face to twice the beam depth.'], { optional: true, noConfirm: true }),
      f('beamStirrupAt', null, 50, 400, 'mm', 'engineer', ['বিমের মাঝের অংশে রিংয়ের দূরত্ব', 'Beam ring spacing in the middle'],
        ['খালি থাকলে d/2 বা 300 মিমির মধ্যে যেটি কম।', 'Empty: d/2 or 300 mm, whichever is less.'], { optional: true, noConfirm: true }),
      f('slabBarMm', null, 8, 16, 'mm', 'engineer', ['ছাদের রডের মাপ', 'Slab bar size'],
        ['খালি থাকলে 10 মিমি।', 'Empty: 10 mm.'], { optional: true, noConfirm: true }),
      f('slabBarAt', null, 75, 450, 'mm', 'engineer', ['ছাদের রডের দূরত্ব (ছোট দিকে)', 'Slab bar spacing (short span)'],
        ['খালি থাকলে 150 মিমি; লম্বা দিকে ও ওপরের রডে 50 মিমি বেশি। কখনো ছাদের পুরুত্বের 3 গুণ বা 450 মিমির বেশি নয়।', 'Empty: 150 mm; 50 mm more along the long span and for the top bars. Never more than 3 times the slab thickness or 450 mm.'], { optional: true, noConfirm: true }),
      // The concrete core (highRise.ts, 2026-12-20, the owner's order): BNBC-based planning values as defaults
      // [VERIFY with the engineer]; changing them changes nothing until the engineer enters a value.
      f('coreWallMm', null, 150, 500, 'mm', 'engineer', ['লিফট ও সিঁড়ির কংক্রিট দেয়ালের পুরুত্ব', 'Thickness of the concrete lift and stair walls'],
        ['খালি থাকলে: 33 মিটার পর্যন্ত উঁচু ভবনে 200 মিমি; উঁচু ভবনে 60 মিটার পর্যন্ত 250, 90 মিটার পর্যন্ত 300, তার ওপরে 350 মিমি। এগুলো পরিকল্পনার মান, প্রকৌশলীর সাথে মিলিয়ে নিন।', 'Empty: 200 mm up to 33 m high; in a high-rise building 250 mm up to 60 m, 300 mm up to 90 m, 350 mm above. These are planning values; check them with the engineer.'], { optional: true, noConfirm: true }),
      f('coreLiftWalls', 'yes', 0, 0, '', 'engineer', ['লিফটের চারপাশে কংক্রিটের দেয়াল', 'Concrete walls round the lifts'],
        ['হ্যাঁ: প্রতিটি লিফটের চারপাশে কংক্রিটের দেয়াল (সাধারণ নিয়ম)। না: লিফটের চারপাশে ইটের দেয়াল; প্রকৌশলী বললে তবেই।', 'Yes: concrete walls round every lift (the usual rule). No: brick walls round the lifts; only if the engineer says so.'],
        { type: 'select', noConfirm: true, options: { yes: CHOICE.yes, no: CHOICE.no } }),
      f('coreStairWalls', 'auto', 0, 0, '', 'engineer', ['সিঁড়ির চারপাশে কংক্রিটের দেয়াল', 'Concrete walls round the stairs'],
        ['নিজে থেকে: শুধু উঁচু ভবনে (33 মিটারের বেশি), লিফটের দেয়ালের পাশে। হ্যাঁ: সব ভবনে। না: কখনো নয়।', 'Automatic: only in a high-rise building (over 33 m), against the lift walls. Yes: in every building. No: never.'],
        { type: 'select', noConfirm: true, options: CHOICE }),
      // The column grid (piling.ts spanOf) and the secondary beams (space.ts secondaryBeamFactor), 2026-12-20, the owner's
      // order: engineer's fields whose defaults keep today's results [VERIFY with the engineer].
      f('maxColumnSpan', 5, 3, 10, 'm', 'engineer', ['কলামের মাঝে সবচেয়ে বড় দূরত্ব', 'Longest span between columns'],
        ['কলামের সারি এমনভাবে বসে যাতে কোনো দূরত্ব এর বেশি না হয়। সাধারণত 5 মিটার। বড় দিলে কলাম ও বিম কমে, কিন্তু বিম ও স্ল্যাব ভারী হয়; প্রকৌশলীর নকশা অনুযায়ী দিন।', 'The column lines are set so that no span is longer than this. Usually 5 m. A longer span means fewer columns and beams, but deeper beams and slabs; enter what the engineer designs.'], { noConfirm: true }),
      f('secondaryBeamFactor', null, 1, 2, '', 'engineer', ['ছোট বিমের গুণক', 'Secondary beam factor'],
        ['কলামের সারির বিমের ওপরে ঘরের মাঝের ছোট বিম কতটা, তার গুণক। খালি থাকলে প্রায় 1.34 (নমুনা নকশার 200 মিটার বিম, কলামের সারিতে 149.5 মিটার)। 1 দিলে শুধু কলামের সারির বিম।', 'How many more beams a floor has than those on the column lines (the secondary beams between rooms). Empty: about 1.34 (the reference plan\'s 200 m of beams against 149.5 m on its column lines). 1 means beams on the column lines only.'], { optional: true, noConfirm: true }),
    ],
  },
];

/** Rates for work priced as finished work (works.ts). 0 leaves the work out. */
SECTIONS.push({
  id: 'works', name: { bn: 'অন্যান্য কাজ ও ফিনিশিং', en: 'Other work and finishes' },
  note: { bn: 'এই দরে শ্রমিকসহ পুরো কাজ ধরা। 0 দিলে সেই কাজ বাদ যাবে। যাচাই না করা দর, ঠিকাদারের কোটেশন দিয়ে বদলান।', en: 'These rates include labour. 0 leaves the work out. Not verified: replace them with contractor quotes.' },
  fields: [
    f('withPaint', null, 0, 0, '', 'architect', ['রং ধরুন', 'Include paint'],
      ['ভেতরে ও বাইরের দেয়াল আর ছাদের নিচে রং। না বদলালে: ২ তলা বা বেশি ফ্ল্যাটের ভবনে চালু, ঘর বা এক তলায় বন্ধ।', 'Paint on the walls inside and out and on the ceilings. Unless changed: on for a building of flats of 2 floors or more, off for rooms or one floor.'], { type: 'checkbox', noConfirm: true, optional: true, byMode: true }),
    f('withDoors', true, 0, 0, '', 'architect', ['দরজা-জানালা ধরুন', 'Include doors and windows'],
      ['সব দরজা ও জানালা, যত দেওয়া আছে।', 'All doors and windows, as entered.'], { type: 'checkbox', noConfirm: true }),
    f('withDpc', true, 0, 0, '', 'engineer', ['ডিপিসি ধরুন (দেয়ালের নিচে পানিরোধী ঢালাই)', 'Include the damp-proof course (DPC) under the walls'],
      ['মেঝের সমানে দেয়ালের নিচে ৩৮ মিমি ঢালাই, যাতে মাটির ভেজা দেয়ালে না ওঠে। সাধারণত করা হয়।', 'A 38 mm concrete layer under the walls at floor level, so damp from the ground does not rise into them. Usually done.'], { type: 'checkbox', noConfirm: true }),
    f('withTiles', false, 0, 0, '', 'architect', ['টাইলস ধরুন', 'Include tiles'],
      ['মেঝে, বাথরুম ও রান্নাঘরের দেয়ালের টাইলস। টাইলস দেওয়া দেয়ালে প্লাস্টার ধরা হয় না। টাইলস না ধরলে মেঝে সাধারণ সিমেন্টের (নেট ফিনিশ)।', 'Tiles on the floors and the washroom and kitchen walls. Tiled walls get no plaster. Without tiles the floors get a plain cement finish.'], { type: 'checkbox', noConfirm: true }),
    f('withEarthwork', true, 0, 0, '', 'contractor', ['ভিতের মাটি কাটা ধরুন', 'Include excavation for the foundation'],
      ['ভিত, গ্রেড বিম ও মেঝের নিচের স্তরের জন্য মাটি কাটা।', 'Digging for the foundation, the grade beams and the layers under the floor.'], { type: 'checkbox', noConfirm: true }),
    f('withFilling', false, 0, 0, '', 'contractor', ['নিচতলার মেঝের নিচে বালি ভরাট ধরুন', 'Include sand filling under the ground floor'],
      ['নিচতলার মেঝে নিচের ঘরে দেওয়া উচ্চতায় তুলতে বালি ভরাট। জমি আগেই উঁচু হলে লাগে না।', 'Sand to raise the ground floor to the height given below. Not needed if the land is already high enough.'], { type: 'checkbox', noConfirm: true }),
    f('withShuttering', true, 0, 0, '', 'contractor', ['শাটারিং ধরুন', 'Include shuttering'],
      ['কলাম, বিম, স্ল্যাব ও সিঁড়ি ঢালাইয়ের ফর্মা। ঠিকাদার নিজে দিলে বন্ধ করুন।', 'Forms for casting the columns, beams, slabs and stairs. Turn off if the contractor provides them.'], { type: 'checkbox', noConfirm: true }),
    f('withRoof', false, 0, 0, '', 'contractor', ['ছাদের পানিরোধী কাজ ধরুন', 'Include roof waterproofing'],
      ['ছাদে পানি চুঁইয়ে না পড়ার জন্য আলাদা স্তর।', 'A layer on the roof so rain does not leak through.'], { type: 'checkbox', noConfirm: true }),
    f('withCarting', false, 0, 0, '', 'contractor', ['কাটা মাটি সরানো ধরুন', 'Include carting away dug soil'],
      ['কাটা মাটি ট্রাকে করে সাইট থেকে সরানো। মাটি সাইটেই রাখা গেলে লাগে না।', 'Taking the dug soil away by truck. Not needed if the soil can stay on site.'], { type: 'checkbox', noConfirm: true }),
    f('withFees', false, 0, 0, '', 'admin', ['রাজউক, নকশা ও অন্যান্য ফি ধরুন', 'Include RAJUK, design and other fees'],
      ['টিক দিলে নিচে মোট টাকার অঙ্ক দিন।', 'When ticked, enter the total amount below.'], { type: 'checkbox', noConfirm: true }),
    f('fillDepth', 0.6, 0, 3, 'm', 'engineer', ['নিচতলার মেঝে কতটা উঁচু হবে', 'How high the ground floor is raised'],
      ['রাস্তা বা বন্যার পানির ওপরে রাখতে নিচতলার মেঝে এখনকার মাটি থেকে কত মিটার উঁচু হবে। এর মধ্যে মেঝের স্ল্যাব, লিন কংক্রিট ও ইটের সোলিং থাকে (প্রায় ০.২৮ মিটার), বাকিটা বালি ভরাট। জমি আগেই উঁচু হলে 0 দিন।', 'How many metres above the present ground the ground floor sits, to keep it above the road and flood water. The floor slab, lean concrete and brick soling take about 0.28 m of it; the rest is sand filling. Enter 0 if the land is already high enough.']),
    f('rateEarthwork', 400, 0, 100000, '৳/m³', 'contractor', ['মাটি কাটা', 'Excavation'],
      ['প্রায় ৳10–14 প্রতি ঘনফুট।', 'About ৳10–14 a cubic foot.'], EXAMPLE),
    f('rateFilling', 450, 0, 100000, '৳/m³', 'contractor', ['বালি ভরাট ও দুরমুজ', 'Sand filling and compaction'],
      ['ভিটি বালি দিয়ে স্তরে স্তরে ভরাট, পানি দিয়ে দুরমুজসহ।', 'Filling sand laid in layers and compacted with water.'], EXAMPLE),
    f('rateShuttering', 350, 0, 100000, '৳/m²', 'contractor', ['শাটারিং', 'Shuttering'],
      ['কংক্রিটের যে পাশে ফর্ম লাগে, তার প্রতি বর্গমিটারে। ঠিকাদারের মজুরিতে ধরা থাকলে 0 দিন।', 'For each m² of concrete cast against a form. Enter 0 if the contractor’s labour rate includes it.'], EXAMPLE),
    f('rateRoof', 600, 0, 100000, '৳/m²', 'contractor', ['ছাদের পানিরোধী কাজ', 'Roof waterproofing'],
      ['লাইম টেরাসিং বা পানিরোধী স্তর, প্রায় ৳50–60 প্রতি বর্গফুট।', 'Lime terracing or a waterproof layer, about ৳50–60 a sq ft.'], EXAMPLE),
    f('rateTinMs', 1400, 0, 100000, '৳/m²', 'contractor', ['টিনের ছাদ, লোহার কাঠামোসহ', 'Tin roof on steel angles'],
      ['টিন, এঙ্গেলের কাঠামো ও লাগানোসহ, ছাদের প্রতি বর্গমিটারে।', 'Sheets, the angle frame and fixing, for each m² of roof.'], EXAMPLE),
    f('rateTinWood', 1100, 0, 100000, '৳/m²', 'contractor', ['টিনের ছাদ, কাঠের কাঠামোসহ', 'Tin roof on a wood frame'],
      ['টিন, কাঠের কাঠামো ও লাগানোসহ, ছাদের প্রতি বর্গমিটারে।', 'Sheets, the wood frame and fixing, for each m² of roof.'], EXAMPLE),
    f('rateShutter', 450, 0, 100000, '৳/sq ft', 'contractor', ['রোলিং শাটার', 'Rolling shutter'],
      ['বসানোসহ, শাটারের প্রতি বর্গফুটে।', 'Installed, for each sq ft of shutter.'], EXAMPLE),
    f('rateDpc', 650, 0, 100000, '৳/m²', 'contractor', ['ডিপিসি (ড্যাম্প প্রুফ কোর্স)', 'DPC (damp-proof course)'],
      ['নিচতলার দেয়ালের ওপর ২৫ মিমি কংক্রিট, পানিরোধী মশলাসহ, দেয়ালের প্রতি বর্গমিটারে (দেয়ালের দৈর্ঘ্য × পুরুত্ব)।', '25 mm of concrete with a waterproofing mix on the ground floor walls, for each m² (wall length × thickness).'], EXAMPLE),
    f('ratePaint', 250, 0, 100000, '৳/m²', 'contractor', ['রং', 'Paint'],
      ['পুটি ও প্লাস্টিক পেইন্টসহ, প্রায় ৳20–30 প্রতি বর্গফুট।', 'With putty and plastic paint, about ৳20–30 a sq ft.'], EXAMPLE),
    f('rateDoors', 5000, 0, 100000, '৳/m²', 'contractor', ['দরজা ও জানালা', 'Doors and windows'],
      ['কাঠের দরজা ও থাই অ্যালুমিনিয়াম জানালার গড়, গ্রিলসহ।', 'An average of wooden doors and aluminium windows, with grilles.'], EXAMPLE),
    f('ratePlumbing', 60000, 0, 10000000, '৳/room', 'contractor', ['প্রতি ওয়াশরুম বা রান্নাঘরে স্যানিটারি ও পানির লাইন', 'Sanitary and plumbing for each washroom or kitchen'],
      ['কমোড, বেসিন, ঝরনা, সিঙ্ক, পাইপ ও ফিটিংস।', 'Toilet, basin, shower, sink, pipes and fittings.'], EXAMPLE),
    f('rateElectrical', 150, 0, 100000, '৳/sq ft', 'contractor', ['বিদ্যুতের কাজ, গড় দর', 'Wiring, average rate'],
      ['তার, সুইচ, বোর্ড ও বাতি, নির্মিত এলাকার প্রতি বর্গফুটে একটি গড় দর। আসল খরচ পয়েন্টের সংখ্যা ও ব্র্যান্ডের ওপর নির্ভর করে।',
        'Wiring, switches, boards and lights: an average for each sq ft built. The real cost depends on the number of points and the brands.'], EXAMPLE),
    f('electricPoints', null, 0, 500, '', 'contractor', ['প্রতি ঘরে বিদ্যুতের পয়েন্ট', 'Electric points in each room'],
      ['একটি ঘর বা দোকানে বিদ্যুতের কাজ পয়েন্ট ধরে হিসাব হয়। ফাঁকা থাকলে চারটি।', 'For one room or shop the wiring is counted by points. Left empty, four.'], { ...INT, optional: true }),
    f('ratePoint', 1500, 0, 100000, '৳/pc', 'contractor', ['বিদ্যুতের পয়েন্ট (প্রতিটি)', 'Electric point (each)'],
      ['তার, সুইচ ও বোর্ডসহ একটি পয়েন্ট।', 'One point with its wire, switch and board.'], EXAMPLE),
    f('rateLift', 3500000, 0, 100000000, '৳/pc', 'contractor', ['লিফট (প্রতিটি)', 'Lift (each)'],
      ['6 তলা বা বেশি হলে ধরা হয়। বসানোসহ।', 'Counted from 6 floors, installed.'], EXAMPLE),
    f('rateGenerator', 1500000, 0, 100000000, '৳/pc', 'contractor', ['জেনারেটর', 'Generator'],
      ['লিফট থাকলে একটি ধরা হয়।', 'One is counted when there is a lift.'], EXAMPLE),
    f('rateWaterTank', 15000, 0, 1000000, '৳/m³', 'contractor', ['পানির ট্যাংক (প্রতি ঘনমিটার ধারণক্ষমতায়)', 'Water tanks (each m³ they hold)'],
      ['মাটির নিচের রিজার্ভার ও ছাদের ট্যাংক, প্রতি ঘনমিটার পানির জায়গায়।', 'The underground reservoir and the roof tank, for each m³ of water they hold.'], EXAMPLE),
    f('rateSeptic', 4000, 0, 1000000, '৳/person', 'contractor', ['সেপটিক ট্যাংক (প্রতি জনে)', 'Septic tank (each person)'],
      ['প্রতি ফ্ল্যাটে 5 জন ধরা হয়।', '5 people are counted for each flat.'], EXAMPLE),
    f('rateBoundary', 7000, 0, 1000000, '৳/m', 'contractor', ['সীমানা দেয়াল ও গেট', 'Boundary wall and gate'],
      ['প্লটের চারপাশে, প্রতি মিটারে। প্লটের আয়তন দিলে হিসাব হয়।', 'Round the plot, for each metre. Counted when the plot area is entered.'], EXAMPLE),
    f('ratePileHead', 1500, 0, 1000000, '৳/pc', 'contractor', ['পাইলের মাথা ভাঙা (প্রতিটি)', 'Breaking a pile head (each)'],
      ['ক্যাপের নিচ পর্যন্ত পাইলের ওপরের দুর্বল কংক্রিট ভেঙে ফেলা। পাইলিংয়ের দরে ধরা থাকলে 0 দিন।', 'Breaking off the weak concrete at the top of each pile, down to the cap. Enter 0 if the piling rate includes it.'], EXAMPLE),
    f('rateIntegrity', 1000, 0, 1000000, '৳/pc', 'contractor', ['পাইল ইন্টিগ্রিটি টেস্ট (প্রতিটি)', 'Pile integrity test (each)'],
      ['প্রতিটি পাইলে ফাটল বা ফাঁপা আছে কি না দেখার পরীক্ষা।', 'A test on every pile for cracks and gaps.'], EXAMPLE),
    f('rateLoadTest', 250000, 0, 10000000, '৳/pc', 'contractor', ['পাইল লোড টেস্ট (প্রতিটি)', 'Pile load test (each)'],
      ['পাইলিং অংশে লোড টেস্ট টিক দিলে ধরা হয়।', 'Counted when the load test is ticked in the piling part.'], EXAMPLE),
    f('rateCarting', 600, 0, 100000, '৳/m³', 'contractor', ['কাটা মাটি সরানো', 'Carting away dug soil'],
      ['খোঁড়া সব মাটি ট্রাকে করে সরিয়ে ফেলা, প্রতি ঘনমিটারে।', 'Taking all the dug soil away by truck, for each m³.'], EXAMPLE),
    f('rateSubstation', 3000000, 0, 100000000, '৳/pc', 'contractor', ['বিদ্যুৎ সাবস্টেশন', 'Electric substation'],
      ['ট্রান্সফরমার, প্যানেল ও বসানোসহ। 6 তলা বা বেশি হলে ধরা হয়।', 'With the transformer, panels and installation. Counted from 6 floors.'], EXAMPLE),
    f('rateFire', 100, 0, 100000, '৳/sq ft', 'contractor', ['অগ্নিনির্বাপণ ব্যবস্থা', 'Fire fighting system'],
      ['নির্মিত এলাকার প্রতি বর্গফুটে। 6 তলা বা বেশি হলে ধরা হয়।', 'For each sq ft built. Counted from 6 floors.'], EXAMPLE),
    f('feesAmount', 0, 0, 1000000000, '৳', 'admin', ['রাজউক, নকশা ও অন্যান্য ফি (মোট)', 'RAJUK, design and other fees (total)'],
      ['নকশা অনুমোদন, স্থপতি ও প্রকৌশলীর ফি ইত্যাদির মোট টাকা। 0 থাকলে খরচে ধরা হয় না, "যা নেই" তালিকায় থাকে।', 'The total for plan approval, architect and engineer fees and the like. At 0 it is left out and stays in the list of what is not included.'], EXAMPLE),
  ],
});

/**
 * The usual ranges the self-check marks a figure against (selfCheck.ts USUAL and LOAD_BEARING_USUAL), per sq ft of
 * floor. Defaults the admin sets (owner, 2026-12-21: steel on piles up to 5.6 kg, a small load-bearing job up to 4.1 kg,
 * cement up to 0.56 bag; the load-bearing ranges as given) [VERIFY with a quantity surveyor].
 */
const RANGE = (key: string, value: number, max: number, label: [string, string], why: [string, string]) =>
  f(key, value, 0, max, '', 'admin', label, why, { noConfirm: true });
const PER = ['প্রতি বর্গফুট মেঝেতে', 'per sq ft of floor'];
SECTIONS.push({
  id: 'checks', name: { bn: 'যাচাইয়ের সাধারণ সীমা', en: 'Usual ranges for the self-check' },
  note: { bn: 'হিসাবের পরে প্রতি বর্গফুটে রড, সিমেন্ট, ইট ও খোয়া এই সীমার সাথে মিলিয়ে দেখানো হয়। সীমার বাইরে গেলে সতর্কতা দেখায়, হিসাব বদলায় না।', en: 'After the estimate, the steel, cement, bricks and chips per sq ft are compared with these ranges. Outside a range a warning shows; the estimate itself does not change.' },
  fields: [
    RANGE('checkSteelPilesMax', 5.6, 20, [`পাইলের ভবনে রডের ওপরের সীমা (কেজি, ${PER[0]})`, `Highest usual steel on piles (kg ${PER[1]})`],
      ['পাইলের ওপর কলাম-বিমের ভবনে এর বেশি রড হলে "বেশি" দেখায়।', 'A frame building on piles above this shows as high.']),
    RANGE('checkSteelMax', 5, 20, [`পাইল ছাড়া ভবনে রডের ওপরের সীমা (কেজি, ${PER[0]})`, `Highest usual steel without piles (kg ${PER[1]})`],
      ['পাইল ছাড়া কলাম-বিমের ভবনে এর বেশি রড হলে "বেশি" দেখায়।', 'A frame building without piles above this shows as high.']),
    RANGE('checkCementMax', 0.56, 5, [`সিমেন্টের ওপরের সীমা (ব্যাগ, ${PER[0]})`, `Highest usual cement (bags ${PER[1]})`],
      ['কলাম-বিমের ভবনে এর বেশি সিমেন্ট হলে "বেশি" দেখায়।', 'A frame building above this shows as high.']),
    RANGE('lbSteelMin', 0.8, 20, [`ছোট ইটের দেয়ালের কাজে রডের নিচের সীমা (কেজি, ${PER[0]})`, `Small load-bearing job: lowest usual steel (kg ${PER[1]})`],
      ['ঘর, দোকান বা ছোট এক তলা, ইটের দেয়ালের ওপর।', 'A room, shops or a small single floor on brick walls.']),
    RANGE('lbSteelMax', 4.1, 20, [`ছোট ইটের দেয়ালের কাজে রডের ওপরের সীমা (কেজি, ${PER[0]})`, `Small load-bearing job: highest usual steel (kg ${PER[1]})`],
      ['ঘর, দোকান বা ছোট এক তলা, ইটের দেয়ালের ওপর।', 'A room, shops or a small single floor on brick walls.']),
    RANGE('lbCementMin', 0.3, 5, [`ছোট ইটের দেয়ালের কাজে সিমেন্টের নিচের সীমা (ব্যাগ, ${PER[0]})`, `Small load-bearing job: lowest usual cement (bags ${PER[1]})`],
      ['ঘর, দোকান বা ছোট এক তলা, ইটের দেয়ালের ওপর।', 'A room, shops or a small single floor on brick walls.']),
    RANGE('lbCementMax', 0.9, 5, [`ছোট ইটের দেয়ালের কাজে সিমেন্টের ওপরের সীমা (ব্যাগ, ${PER[0]})`, `Small load-bearing job: highest usual cement (bags ${PER[1]})`],
      ['ঘর, দোকান বা ছোট এক তলা, ইটের দেয়ালের ওপর।', 'A room, shops or a small single floor on brick walls.']),
    RANGE('lbBricksMin', 8, 200, [`ছোট ইটের দেয়ালের কাজে ইটের নিচের সীমা (টি, ${PER[0]})`, `Small load-bearing job: lowest usual bricks (${PER[1]})`],
      ['ঘর, দোকান বা ছোট এক তলা, ইটের দেয়ালের ওপর।', 'A room, shops or a small single floor on brick walls.']),
    RANGE('lbBricksMax', 40, 200, [`ছোট ইটের দেয়ালের কাজে ইটের ওপরের সীমা (টি, ${PER[0]})`, `Small load-bearing job: highest usual bricks (${PER[1]})`],
      ['ঘর, দোকান বা ছোট এক তলা, ইটের দেয়ালের ওপর।', 'A room, shops or a small single floor on brick walls.']),
    RANGE('lbChipsMin', 0.4, 20, [`ছোট ইটের দেয়ালের কাজে খোয়া বা পাথরের নিচের সীমা (ঘনফুট, ${PER[0]})`, `Small load-bearing job: lowest usual chips (cft ${PER[1]})`],
      ['ঘর, দোকান বা ছোট এক তলা, ইটের দেয়ালের ওপর।', 'A room, shops or a small single floor on brick walls.']),
    RANGE('lbChipsMax', 2.5, 20, [`ছোট ইটের দেয়ালের কাজে খোয়া বা পাথরের ওপরের সীমা (ঘনফুট, ${PER[0]})`, `Small load-bearing job: highest usual chips (cft ${PER[1]})`],
      ['ঘর, দোকান বা ছোট এক তলা, ইটের দেয়ালের ওপর।', 'A room, shops or a small single floor on brick walls.']),
  ],
});

/**
 * The price of each item that can be switched on or off, shown right under its switch so it is easy to find and
 * change. Each starts with an example price.
 */
export const PRICE_OF: Record<string, string[]> = {
  withLift: ['rateLift'], withGenerator: ['rateGenerator'], withElectrical: ['rateElectrical', 'electricPoints', 'ratePoint'],
  withWater: ['ratePlumbing'], withWaterTank: ['rateWaterTank'], withSeptic: ['rateSeptic'], withPaint: ['ratePaint'], withDoors: ['rateDoors'], withTiles: ['rateTiles'],
  withBoundary: ['rateBoundary'], withSubstation: ['rateSubstation'], withFire: ['rateFire'], pileLoadTest: ['rateLoadTest'],
  groundUse: ['groundUnits'], withEarthwork: ['rateEarthwork'], withFilling: ['fillDepth', 'rateFilling'], withShuttering: ['rateShuttering'], withRoof: ['rateRoof'], withDpc: ['rateDpc'],
  withCarting: ['rateCarting'], withFees: ['feesAmount'], withPileHead: ['ratePileHead'], withIntegrity: ['rateIntegrity'],
};
export const NEAR_SWITCH = new Set(Object.values(PRICE_OF).flat());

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
  m: 'মিটার', mm: 'মিলিমিটার', ft: 'ফুট', kN: 'কিলোনিউটন', 'kN/m²': 'কিলোনিউটন/বর্গমিটার', 'm³': 'ঘনমিটার', 'm²': 'বর্গমিটার', 'sq ft': 'বর্গফুট', katha: 'কাঠা', people: 'জন',
  'piles/day': 'টি/দিন', 'm³/day': 'ঘনমিটার/দিন', 'm²/day': 'বর্গমিটার/দিন', 'bags/m³': 'ব্যাগ/ঘনমিটার',
  'bags/m²': 'ব্যাগ/বর্গমিটার', 'kg/m³': 'কেজি/ঘনমিটার', 'pcs/m³': 'টি/ঘনমিটার', 'm³/m³': 'ঘনমিটার/ঘনমিটার',
  'm³/m²': 'ঘনমিটার/বর্গমিটার', '৳/bag': '৳/ব্যাগ', '৳/kg': '৳/কেজি', '৳/pc': '৳/টি', '৳/m': '৳/মিটার',
  '৳/m³': '৳/ঘনমিটার', '৳/m²': '৳/বর্গমিটার', bags: 'ব্যাগ', kg: 'কেজি', pcs: 'টি',
  lump: 'থোক', '৳/room': '৳/কক্ষ', '৳/sq ft': '৳/বর্গফুট', '৳/person': '৳/জন', rooms: 'কক্ষ', cft: 'ঘনফুট', sft: 'বর্গফুট', ton: 'টন', days: 'দিন',
};
export const unitName = (unit: string, lang: 'bn' | 'en') => (lang === 'bn' ? UNITS_BN[unit] ?? unit : unit);

/** The fields that only flats have: hidden for one room (owner, 2026-12-21; inputs.ts roomOnly). */
export const FLAT_ONLY = ['units', 'groundUse', 'groundUnits', 'bedrooms', 'washrooms', 'kitchens', 'balconies', 'carpetArea'];
/**
 * The simple mode (combined round, phase 4, 2026-12-21; calc.ts isSimple: room mode, or one floor of at most 400 sq ft):
 * - ROOM_ONLY: a room's own values, shown only for "One room"; SHOP_ONLY only for a shop;
 * - SIMPLE_ONLY: the roof (concrete or tin), shown only in the simple mode; TIN_ONLY only with a tin roof;
 * - NOT_SIMPLE: what does not apply to a small load-bearing job (piles, frame sizes, lift and other big-building
 *   services, wall lengths worked out from the flats), hidden in the simple mode.
 */
export const ROOM_ONLY = ['roomUse', 'roomCount', 'roomWidth', 'roomLength', 'roomDoors', 'roomWindows', 'electricPoints', 'ratePoint'];
export const SHOP_ONLY = ['shutterWidth', 'shutterHeight', 'backDoor', 'rateShutter'];
export const SIMPLE_ONLY = ['roofType'];
export const TIN_ONLY = ['tinFrame', 'rateTinMs', 'rateTinWood'];
export const NOT_SIMPLE = ['withLift', 'withGenerator', 'withSubstation', 'withFire', 'withWaterTank', 'withSeptic', 'boreholes', 'soilVariability',
  'pileCount', 'pileDia', 'pileLength', 'pileType', 'pileShape', 'buildingLoad', 'waterTankLoad', 'withQuakePiles', 'pileLabourIncluded', 'pileLoadTest',
  'loadTestSafetyFactor', 'pileSafetyFactor', 'pileRaftSoilShare', 'foundationContingencyPct', 'pileFriction', 'withPileHead', 'withIntegrity',
  'beamLength', 'beamWidth', 'beamDepth', 'columnCount', 'columnWidth', 'columnDepth', 'columnTaper', 'columnHeight', 'capConcrete', 'stairCount',
  'wallUnderBeam', 'maxColumnSpan', 'secondaryBeamFactor', 'coreWallMm', 'coreLiftWalls', 'coreStairWalls',
  'pileBarMm', 'pileBars', 'pileTieMm', 'pileTieCloseAt', 'pileTieAt', 'pileCover', 'columnBarMm', 'columnBars', 'columnTieAt',
  'beamBarMm', 'beamStirrupMm', 'beamStirrupCloseAt', 'beamStirrupAt', 'rateBoredPile', 'ratePrecastPile', 'crewPiling', 'outPiling',
  'rateLift', 'rateGenerator', 'rateSubstation', 'rateFire', 'rateLoadTest', 'ratePileHead', 'rateIntegrity', 'rateWaterTank', 'rateSeptic'];
/** In room mode the walls and openings come from the rooms (room.ts), so these are hidden there. */
export const NOT_ROOM = ['wallLength', 'planWallLength', 'openingArea', 'autoWall', 'wallPerBedroom', 'wallPerWashroom', 'wallPerKitchen', 'wallPerBalcony', 'wallThickness'];

/**
 * A field as the form shows it. For one room the area is the room's inside, without its walls (the owner's decision
 * after step 9; calc.ts builtArea adds the walls round it), so its label says so.
 */
export function shownField(f: InputField, i: Record<string, unknown>): InputField {
  const room = i.buildingType === 'room';
  const oneFloor = room || (Number(i.floors) || 0) <= 1;
  // The simple mode's own words (combined round, phase 4).
  if (f.key === 'withRoofStair' && oneFloor) {
    return { ...f, label: { bn: 'ছাদে ওঠার সিঁড়ি', en: 'Stair to the roof' },
      why: { bn: 'ছাদে ওঠার একটি সিঁড়ি, ঘরের ভেতরে বা বাইরে। বন্ধ থাকলে কোনো সিঁড়ি ধরা হয় না।', en: 'One stair up to the roof, inside or outside. Off, no stair is counted.' } };
  }
  if (f.key === 'withStair' && oneFloor) {
    return { ...f, why: { bn: 'ফাউন্ডেশন পরে আরও তলার জন্য, তাই তলার মাঝের সিঁড়ি এখন ধরা যায়; নইলে "না" দিন।', en: 'The foundation is for more floors later, so the stairs between floors can be counted now; otherwise set "No".' } };
  }
  if (f.key === 'outerWallThickness' && room) {
    return { ...f, label: { bn: 'দেয়ালের পুরুত্ব (৫ বা ১০ ইঞ্চি)', en: 'Wall thickness (5 or 10 inch)' },
      why: { bn: 'সব দেয়াল এই মাপের। 0.125 মি. = ৫ ইঞ্চি, 0.25 মি. = ১০ ইঞ্চি দেয়াল।', en: 'All the walls are this thick. 0.125 m is a 5-inch wall, 0.25 m a 10-inch wall.' } };
  }
  if (f.key !== 'unitArea' || !room) return f;
  return {
    ...f,
    label: { bn: 'ঘরের ভেতরের মাপ (দেয়াল বাদে)', en: 'Inside area of the room (walls not included)' },
    why: { bn: 'ঘরের ভেতরে মেঝের মাপ, দেয়ালের ভেতরের দিক থেকে। দেয়ালের পুরুত্ব হিসাবে নিজে যোগ হয়: যেমন ভেতরে ১০ × ১০ ফুট, অর্থাৎ ১০০ বর্গফুট।',
      en: 'The floor inside the room, measured from the inner faces of the walls. The walls are added by themselves: for example 10 × 10 ft inside, that is 100 sq ft.' },
  };
}
