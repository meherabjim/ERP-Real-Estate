/** Types and names for running a construction project. The rules are in the database (migration 1200). */
import type { Name } from './names';

export type Category = 'material' | 'labour' | 'equipment' | 'service' | 'fee' | 'other';
export const CATEGORIES: Record<Category, Name> = {
  material: ['মালামাল', 'Materials'], labour: ['শ্রমিক', 'Labour'], equipment: ['মেশিন ও ভাড়া', 'Equipment and hire'],
  service: ['সেবা ও পরিবহন', 'Services and transport'], fee: ['সরকারি ফি', 'Government fees'], other: ['অন্যান্য', 'Other'],
};
export const BUILD_STATUS: Record<string, Name> = {
  running: ['চলছে', 'Running'], paused: ['থামানো আছে', 'Paused'], finished: ['শেষ হয়েছে', 'Finished'],
};
/** Where a project is, the way buyers know it: building has not started, is going on, or is done. */
export type Phase = 'ongoing' | 'upcoming' | 'finished';
export const PHASES: Record<Phase, Name> = { ongoing: ['চলমান', 'Ongoing'], upcoming: ['সামনে আসছে', 'Upcoming'], finished: ['শেষ হয়েছে', 'Finished'] };
export const phaseOf = (progress: { status: string; starts_on: string } | undefined, today: string): Phase => (
  !progress || progress.starts_on > today ? 'upcoming' : progress.status === 'finished' ? 'finished' : 'ongoing');
export type Duty = 'manager' | 'engineer' | 'accountant' | 'site';
/** The rules are in the database (app.build_can in migration 1300). */
export const DUTIES: Record<Duty, Name> = {
  manager: ['ম্যানেজার: টাকা ও কাজ দুটোই', 'Manager: money and work'], engineer: ['প্রকৌশলী: কাজ ও বিল যাচাই', 'Engineer: work and checking bills'],
  accountant: ['হিসাবরক্ষক: শুধু টাকা', 'Accountant: money only'], site: ['সাইটের কর্মী: কাজ ও মালের অনুরোধ', 'Site staff: work and requests'],
};
export const REQUEST_STATUS: Record<string, Name> = {
  requested: ['অনুমোদনের অপেক্ষায়', 'Waiting for approval'], approved: ['অনুমোদিত', 'Approved'],
  rejected: ['অনুমোদিত হয়নি', 'Not approved'], cancelled: ['বাতিল', 'Cancelled'],
};
export const BILL_STATUS: Record<string, Name> = {
  submitted: ['প্রকৌশলীর যাচাই বাকি', 'Waiting for the engineer'], certified: ['অ্যাডমিনের অনুমোদন বাকি', 'Waiting for the admin'],
  approved: ['অনুমোদিত', 'Approved'], rejected: ['অনুমোদিত হয়নি', 'Not approved'], reversed: ['বাতিল করা হয়েছে', 'Reversed'],
};
export const PAID_BY: Record<string, Name> = {
  cash: ['নগদ', 'Cash'], bank: ['ব্যাংক', 'Bank'], mobile: ['মোবাইল ব্যাংকিং', 'Mobile banking'], cheque: ['চেক', 'Cheque'],
};
/** The ten steps, in order. This must match app.build_gates() in the database. */
export const GATES: Record<string, Name> = {
  papers: ['জমির কাগজ যাচাই', 'Land papers checked'], survey: ['সাইট সার্ভে', 'Site survey'],
  soil_test: ['মাটি পরীক্ষা', 'Soil test'], architect: ['স্থপতির নকশা', 'Architect’s plan'],
  settlement: ['সেটেলমেন্ট বিশ্লেষণ', 'Settlement analysis'], structure: ['কাঠামোর নকশা', 'Structural design'],
  rajuk: ['রাজউকের অনুমোদন', 'RAJUK approval'], site_ready: ['সাইট প্রস্তুতি', 'Site preparation'],
  piling: ['পাইলিং', 'Piling'], ground_floor: ['নিচতলা', 'Ground floor'],
};
/** Quality tests on site, with the unit of the result. This must match build_tests.kind in the database. */
export const TEST_KINDS: Record<string, Name> = {
  concrete: ['কংক্রিটের শক্তি (কিউব বা সিলিন্ডার)', 'Concrete strength (cube or cylinder)'], slump: ['স্লাম্প টেস্ট', 'Slump test'],
  rebar: ['রডের টেনসাইল টেস্ট', 'Rebar tensile test'], pile_load: ['পাইল লোড টেস্ট', 'Pile load test'], brick: ['ইটের শক্তি', 'Brick strength'],
};
export const TEST_UNITS: Record<string, Name> = {
  concrete: ['মেগাপ্যাসকেল', 'MPa'], slump: ['মিমি', 'mm'], rebar: ['মেগাপ্যাসকেল', 'MPa'], pile_load: ['মিমি বসে যাওয়া', 'mm settlement'], brick: ['মেগাপ্যাসকেল', 'MPa'],
};
export interface BuildTest {
  id: string; day: string; kind: string; part: string; age_days: number | null; lowest: number | null; highest: number | null; result: number;
  lab: string; note: string; passed: boolean; cancelled_at: string | null; cancel_note: string;
}
/** The steps that a stage of work can wait for. */
export const WORK_GATES = ['rajuk', 'site_ready', 'piling', 'ground_floor'];
/** Items that have the same key and unit in the building estimate. */
export const ESTIMATE_ITEMS = ['cement', 'sand', 'local_sand', 'stone', 'brick_chips', 'steel', 'bricks', 'tiles'] as const;

export interface BuildItem {
  key: string; category: Category; label_bn: string; label_en: string; unit_bn: string; unit_en: string; sort: number; active: boolean;
}
export interface BuildPlan {
  project_id: string; status: 'running' | 'paused' | 'finished'; starts_on: string; ends_on: string;
  budget: Partial<Record<Category, number>>; planned: Record<string, number>; closed_through: string | null; revision: number;
  approval_limit: number | null;
  /** What the current user can do on this project. */
  money: boolean; work: boolean; certify: boolean;
}
interface Person { id: string; name: string; name_en: string }
export interface BuildRequest {
  id: string; ref_no: string; item_key: string; quantity: number; stage_id: string | null; needed_by: string; note: string;
  status: 'requested' | 'approved' | 'rejected' | 'cancelled'; quote_id: string | null; decision_note: string; requested_by: string;
  bought: number; requester: Person; decider: Person | null;
  quotes: { id: string; supplier_id: string; unit_price: number; note: string }[];
}
export interface BuildBill {
  id: string; ref_no: string; day: string; claimed_pct: number; certified_pct: number | null;
  status: 'submitted' | 'certified' | 'approved' | 'rejected' | 'reversed';
  note: string; certify_note: string; decision_note: string; submitted_by: string; certified_by: string | null;
  submitter: Person; certifier: Person | null; decider: Person | null;
  /** Only for people who can see money. */
  gross?: number | null; retention?: number | null;
}
export interface BuildContract {
  id: string; ref_no: string; supplier_id: string; stage_id: string; title_bn: string; title_en: string; retention_pct: number;
  released_at: string | null; done: number; bills: BuildBill[]; amount?: number;
}
export interface BuildStage {
  id: string; name_bn: string; name_en: string; needs_gate: string; weight: number; starts_on: string; ends_on: string; sort: number;
}
export interface PileDesign { pile_count: number; pile_type: 'bored' | 'precast'; diameter_m: number; length_m: number; load_test: 'required' | 'not_required'; load_test_reason: string;
  /** The floors the design is for. Designs signed before this was recorded have none. */
  floors?: number | null }
export interface GateSign { gate: string; signed_on: string; signed_by: string; signed_role: string; license_no: string; note: string; design: PileDesign | null }
export interface Supplier { id: string; name: string; name_en: string; active: boolean }

interface Entry { id: string; day: string; note: string; reverses: string | null; reversed: boolean }
export interface Cost extends Entry {
  ref_no: string; item_key: string; stage_id: string | null; supplier_id: string | null;
  quantity: number; unit_price: number; amount: number; invoice_no: string;
}
export interface Usage extends Entry { item_key: string; stage_id: string; quantity: number }
export interface SupplierPayment extends Entry { supplier_id: string; amount: number; paid_by: string; reference: string }
export interface Entries { costs: Cost[]; usage: Usage[]; payments: SupplierPayment[] }
export interface Diary {
  id: string; day: string; stage_id: string | null; body: string; body_en: string; workers: number | null; progress: number | null;
}

export interface ReportItem extends Omit<BuildItem, 'sort' | 'active'> {
  planned: number | null; opening: number; bought: number; used: number; closing: number; cost: number;
  bought_all: number; used_all: number; cost_all: number;
}
export interface BuildReport {
  from: string; to: string;
  /** False if the current user may not see money. The money below is then missing. */
  money: boolean;
  /** Kept back from contractors' bills until their work is done. */
  retention: number;
  totals: {
    spent: number; spent_all: number; paid: number; paid_all: number; person_days: number; progress_before: number; progress: number;
  };
  categories: { category: Category; budget: number; spent: number; spent_all: number }[];
  items: ReportItem[];
  stages: (Pick<BuildStage, 'id' | 'name_bn' | 'name_en' | 'weight' | 'starts_on' | 'ends_on'> & { before: number; now: number; spent: number; spent_all: number })[];
  suppliers: { id: string; name: string; name_en: string; opening: number; bills: number; paid: number; balance: number }[];
  months: { month: string; spent: number; paid: number }[];
  diary: Diary[];
}
export interface ProjectProgress {
  project_id: string; status: string; starts_on: string; ends_on: string; progress: number;
  stages: { name_bn: string; name_en: string; progress: number }[];
}

export const MONTHS: Name[] = [
  ['জানুয়ারি', 'January'], ['ফেব্রুয়ারি', 'February'], ['মার্চ', 'March'], ['এপ্রিল', 'April'], ['মে', 'May'], ['জুন', 'June'],
  ['জুলাই', 'July'], ['আগস্ট', 'August'], ['সেপ্টেম্বর', 'September'], ['অক্টোবর', 'October'], ['নভেম্বর', 'November'], ['ডিসেম্বর', 'December'],
];

export interface Period { kind: 'month' | 'year' | 'all' | 'custom'; from: string; to: string }
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
/** `month` is YYYY-MM. */
export function monthPeriod(month: string): Period {
  const [year, number] = month.split('-').map(Number);
  return { kind: 'month', from: `${month}-01`, to: lastDay(year, number) };
}
export const yearPeriod = (year: string): Period => ({ kind: 'year', from: `${year}-01-01`, to: `${year}-12-31` });
/** Every entry, including anything bought before the project's planned start. */
export const allPeriod = (today: string): Period => ({ kind: 'all', from: '2000-01-01', to: today });

/** How far the work should be by a date, if each stage moved evenly between its planned dates. */
export function plannedProgress(stages: Pick<BuildStage, 'weight' | 'starts_on' | 'ends_on'>[], day: string): number {
  const total = stages.reduce((a, s) => a + s.weight, 0);
  if (!total) return 0;
  const done = stages.reduce((a, s) => {
    const start = Date.parse(s.starts_on);
    const end = Date.parse(s.ends_on) + 86400000; // the last day counts as a working day
    return a + s.weight * Math.min(1, Math.max(0, (Date.parse(day) + 86400000 - start) / (end - start)));
  }, 0);
  return Math.round((done / total) * 1000) / 10;
}
