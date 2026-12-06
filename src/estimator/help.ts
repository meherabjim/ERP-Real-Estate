/** For each strict check: a short title, who must deal with it, what to do, and where. */
import type { Text } from './fields';
import type { Issue } from './strict';

export type Who = 'engineer' | 'soil' | 'contractor' | 'you';
export const WHO: Record<Who, Text> = {
  engineer: { bn: 'কাঠামো প্রকৌশলী', en: 'Structural engineer' },
  soil: { bn: 'মাটির রিপোর্টের প্রকৌশলী', en: 'Soil report engineer' },
  contractor: { bn: 'ঠিকাদার ও দর', en: 'Contractor and prices' },
  you: { bn: 'আপনি এখানেই ঠিক করতে পারেন', en: 'You can fix this here' },
};

export interface Help {
  title: Text; who: Who; action: Text;
  /** An input on the form. */
  field?: string;
  /** Or another place on this page. */
  target?: 'report' | 'info' | 'rates' | 'est-soil';
}
const h = (who: Who, title: [string, string], action: [string, string], place: Pick<Help, 'field' | 'target'> = {}): Help => ({
  who, title: { bn: title[0], en: title[1] }, action: { bn: action[0], en: action[1] }, ...place,
});

/** A test checks that every strict check has an entry here. */
export const HELP: Record<Issue['id'], Help> = {
  'too-few-piles': h('engineer', ['পাইলের সংখ্যা যথেষ্ট নয়', 'Not enough piles'],
    ['প্রকৌশলীর নকশা থেকে পাইলের সংখ্যা ও মাপ নিন। এই সংখ্যায় পাইলিং করবেন না।', 'Get the number and size of piles from the engineer’s design. Do not start piling with this number.'], { field: 'pileCount' }),
  'no-load': h('engineer', ['ভবনের মোট লোড নেই', 'Total building load is missing'],
    ['প্রকৌশলীর হিসাব করা মোট লোড নিয়ে এখানে দিন।', 'Get the total load from the engineer and enter it here.'], { field: 'buildingLoad' }),
  'load-too-low': h('engineer', ['দেওয়া লোড খুব কম', 'The load entered is too low'],
    ['লোডটি প্রকৌশলীর সাথে মিলিয়ে দেখুন।', 'Check the load with the engineer.'], { field: 'buildingLoad' }),
  'pile-shape': h('you', ['পাইলের আকৃতি মেলে না', 'The pile shape does not match'],
    ['নকশা দেখে পাইলের ধরন ও আকৃতি ঠিক করুন।', 'Set the pile type and shape to match the design.'], { field: 'pileShape' }),
  'no-report': h('you', ['মাটির রিপোর্ট বেছে নেওয়া হয়নি', 'No soil report selected'],
    ['এই জমির রিপোর্ট বেছে নিন বা আপলোড করুন।', 'Choose or upload the report for this site.'], { target: 'est-soil' }),
  'not-checked': h('you', ['পাইল এখনো যাচাই হয়নি', 'The piles have not been checked yet'],
    ['একটু অপেক্ষা করুন। না হলে পাতাটি আবার লোড করুন।', 'Wait a moment. If nothing changes, reload the page.']),
  'no-capacity': h('soil', ['এই মাপের পাইলের মান রিপোর্টে নেই', 'The report has no value for this pile size'],
    ['রিপোর্টে আছে এমন মাপ বেছে নিন, অথবা প্রকৌশলীর কাছে এই মাপের মান চান।', 'Choose a size that is in the report, or ask the engineer for this one.'], { field: 'pileDia' }),
  conclusion: h('soil', ['রিপোর্টের সিদ্ধান্ত সবচেয়ে কম মানের চেয়ে বেশি', 'The conclusion is above the lowest value'],
    ['প্রকৌশলীকে সিদ্ধান্তটি সংশোধন করে সই করা রিপোর্ট দিতে বলুন। হিসাবে কম মানটিই ধরা হয়েছে।', 'Ask the engineer to correct the conclusion and sign the report. The lower value is used here.'], { target: 'report' }),
  unsigned: h('soil', ['মাটির রিপোর্টে সই নেই', 'The soil report is not signed'],
    ['প্রকৌশলীর নাম, লাইসেন্স নম্বর ও সইসহ রিপোর্ট নিন।', 'Get the report with the engineer’s name, licence number and signature.'], { target: 'report' }),
  storeys: h('soil', ['রিপোর্ট আর এস্টিমেটের তলা আলাদা', 'The report and the estimate have different numbers of floors'],
    ['তলার সংখ্যা মিলিয়ে নিন, অথবা প্রকৌশলীকে জিজ্ঞেস করুন।', 'Correct the number of floors, or ask the engineer.'], { field: 'floors' }),
  'safety-factor': h('soil', ['নিরাপত্তা গুণক দুই রকম', 'Two different safety factors'],
    ['কোন গুণক ঠিক, প্রকৌশলীর কাছ থেকে লিখিত নিন। হিসাবে কড়া গুণকটি ধরা হয়েছে।', 'Ask the engineer in writing which one is correct. The stricter one is used here.'], { target: 'report' }),
  'load-test': h('soil', ['পাইল লোড টেস্ট হয়নি', 'No pile load test'],
    ['লোড টেস্ট লাগবে কি না, কাঠামো প্রকৌশলী ঠিক করবেন। না হওয়া পর্যন্ত ক্ষমতার 50% ধরা হবে।', 'The structural engineer decides if one is needed. Until it is done, 50% of the capacity is used.'], { target: 'report' }),
  'no-openings': h('you', ['দরজা-জানালার আয়তন অনুমান', 'Door and window area is assumed'],
    ['নকশা থেকে প্রতি তলার দরজা-জানালার মোট আয়তন দিন।', 'Enter the total door and window area per floor from the drawings.'], { field: 'openingArea' }),
  'beam-walls': h('you', ['বিমের নিচের দেয়াল দেওয়া হয়নি', 'Wall under beams is missing'],
    ['নকশা থেকে প্রতি তলায় বিমের ঠিক নিচের দেয়ালের মোট দৈর্ঘ্য দিন।', 'Enter the total length of wall directly under beams on each floor, from the drawings.'], { field: 'wallUnderBeam' }),
  'steel-default': h('engineer', ['রডের পরিমাণ এখনো গড় মান', 'The steel is still an average'],
    ['প্রকৌশলীর রডের তালিকা থেকে প্রতি ঘনমিটারে রড নিয়ে বসান।', 'Take the steel per m³ from the engineer’s bar schedule and enter it.'], { field: 'steelPerM3' }),
  'pile-share': h('engineer', ['পাইলের খরচই সবচেয়ে বেশি', 'The piles are most of the cost'],
    ['প্রকৌশলীর নকশা থেকে পাইলের সংখ্যা ও মাপ নিন, তারপর এখানে বসান।', 'Get the number and size of the piles from the engineer’s design, then enter them here.'], { field: 'pileCount' }),
  'pile-rate': h('contractor', ['পাইলিংয়ের দর নেই, তাই মোট খরচ অসম্পূর্ণ', 'No piling rate, so the total is incomplete'],
    ['ঠিকাদারের কাছ থেকে প্রতি মিটারের লিখিত দর নিন।', 'Get a written price per metre from the contractor.'], { field: 'pile-rate' }),
  bricks: h('contractor', ['ইটের সংখ্যা ও মাপ মেলে না', 'The bricks do not fit in the wall'],
    ['ইট মেপে মাপ ঠিক করুন, আর নিজে দেওয়া ইটের সংখ্যাটি মুছে দিন।', 'Measure a brick, correct its size, and clear any brick number you entered.'], { field: 'bricksPerM3' }),
  'sand-rate': h('contractor', ['বালির দর যাচাই করুন', 'Check the sand rate'],
    ['কোন বালি নেবেন ঠিক করুন, তারপর দোকানের লিখিত দর দিন।', 'Decide which sand you will use, then enter a written price from a supplier.'], { field: 'rateSand' }),
  'own-rates': h('contractor', ['নিজের দেওয়া দরের উৎস জানা নেই', 'Your own rates have no source'],
    ['দরগুলো মিলিয়ে দেখুন, অথবা কনফিগারেশনের এখনকার দর বসান।', 'Check these rates, or use the current ones from the configuration.'], { target: 'rates' }),
  undated: h('contractor', ['কিছু দরের তারিখ নেই', 'Some rates have no date'],
    ['নতুন লিখিত দর নিন। অ্যাডমিন কনফিগারেশনে দরের তারিখ ও উৎস দেবেন।', 'Get new written prices. An admin adds the date and source in the configuration.'], { target: 'rates' }),
  'old-prices': h('contractor', ['কিছু দর পুরোনো', 'Some rates are old'],
    ['নতুন লিখিত দর নিন। অ্যাডমিন কনফিগারেশনে তা বসাবেন।', 'Get new written prices. An admin updates the configuration.'], { target: 'rates' }),
  info: h('you', ['কিছু মান দেওয়া বা নিশ্চিত করা বাকি', 'Some values are missing or not confirmed'],
    ['নিচের তালিকা থেকে দেখুন কোনটি কে দেবেন।', 'The list below shows who provides each one.'], { target: 'info' }),
};
