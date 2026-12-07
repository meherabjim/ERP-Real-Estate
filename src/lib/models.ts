/** Rows as the backend returns them. */
export type Role = 'super_admin' | 'staff' | 'landowner' | 'investor' | 'contractor' | 'tenant';
/** New accounts are always 'landowner', shown as "User". The other customer roles are only in old records. Staff and admins cannot buy. */
export const isCustomer = (role: Role) => role !== 'super_admin' && role !== 'staff';

export interface Me {
  id: string;
  full_name: string;
  role: Role;
  queues: string[];
  phone_verified_at: string | null;
  nid_verified_at: string | null;
  has_phone: boolean;
  has_nid: boolean;
  /** A mobile number and an uploaded NID: enough to buy, rent or apply. */
  identity_ready: boolean;
  has_nid_file: boolean;
  has_consent: boolean;
  can_pay_online: boolean;
  can_pay_cash: boolean;
  approval_threshold: number | null;
  can_verify_cash: boolean;
  modules: string[];
}
export interface Profile {
  id: string;
  full_name: string;
  full_name_en: string;
  role: Role;
  active: boolean;
  can_pay_online: boolean | null;
  can_pay_cash: boolean | null;
  approval_threshold: number | null;
  no_approval_limit: boolean;
  can_verify_cash: boolean | null;
  modules: string[] | null;
  queues: string[];
  created_by: string | null;
  activated_at: string | null;
  phone_verified_at: string | null;
  nid_verified_at: string | null;
  created_at: string;
  can_see_personal: boolean;
  /** Set when the admin deleted this person. Their records stay, but they are left out of every list. */
  deleted_at?: string | null;
}
export interface Labelled { label_bn: string; label_en: string }
export interface Stage extends Labelled {
  code: string; kind: string; queue: string | null; owner_can_edit: boolean; sla_days: number | null; sort: number; active: boolean;
}
export interface FormField extends Labelled {
  key: string; type: 'text' | 'textarea' | 'number' | 'date' | 'select' | 'checkbox';
  options: { value: string; bn: string; en: string }[]; required: boolean; sort: number; active: boolean;
  /** The highest number allowed, and whether it must be a whole number. */
  max_value?: number | null; whole?: boolean;
}
export interface DocumentType extends Labelled { key: string; required: boolean; sort: number; active: boolean }
export interface ChecklistItem extends Labelled {
  key: string; type: 'yes_no' | 'text' | 'number'; required: boolean; sort: number; active: boolean;
}
export interface RoleDefault extends Labelled {
  role: Role; can_pay_online: boolean; can_pay_cash: boolean; approval_threshold: number | null; can_verify_cash: boolean; modules: string[];
}
export type FormData = Record<string, string | number | boolean | null>;
export interface Application {
  id: string; ref_no: string; owner_id: string; created_by: string; stage: string; stage_since: string; form_data: FormData;
  assigned_to: string | null; return_count: number; status_reason: string; visit_at: string | null;
  project_id: string | null; submitted_at: string | null; created_at: string;
}
export interface AppEvent {
  id: number; at: string; actor_name: string; on_behalf: boolean; action: string;
  from_stage: string | null; to_stage: string | null; reason: string;
  /** For document events, the document's key. */
  snapshot?: { doc_type?: string } | null;
}
export interface ApplicationMessage {
  id: string; application_id: string; sender_id: string; sender_name: string; from_company: boolean;
  doc_type: string | null; body: string; created_at: string;
}
export interface Action extends Labelled { action: string; requires_reason: boolean; tone: 'primary' | 'neutral' | 'danger'; to_stage: string }
export interface FileRow {
  id: string; kind: string; ref_id: string; doc_type: string | null; version: number; name: string; mime: string;
  review_status: 'pending' | 'accepted' | 'problem'; review_note: string; created_at: string;
}
export interface Visit {
  id: string; scheduled_at: string; completed_at: string | null; checklist: FormData; latitude: number | null;
  longitude: number | null; score: number | null; suitable: boolean | null; notes: string;
}
export interface Project {
  id: string; code: string; name: string; location: string; description: string;
  name_en: string; location_en: string; description_en: string; latitude: number | null;
  longitude: number | null; published: boolean;
}
export interface Member { id: string; project_id: string; relation: string; note_bn: string; note_en: string }
export interface Due extends Labelled {
  id: string; user_id: string; user_name: string; module: string; amount: number; paid: number; pending: number; balance: number;
  required: boolean; due_date: string; application_id: string | null; ref_no: string | null; waived_reason: string | null;
}
export type PaymentStatus = 'awaiting_approval' | 'pending_verification' | 'paid' | 'verified' | 'rejected' | 'refunded';
export interface Payment {
  id: string; ref_no: string; entry_type: 'payment' | 'refund'; refund_of: string | null; due_id: string; payer_id: string;
  method: 'online' | 'cash'; amount: number; status: PaymentStatus; paid_on: string; note: string;
  receipt_no: string | null; reject_reason: string | null; created_at: string;
}
export interface CashRow extends Labelled {
  id: string; ref_no: string; payer_name: string; amount: number; paid_on: string; note: string;
}
export interface Note { id: string; title_bn: string; title_en: string; link: string; read_at: string | null; created_at: string }
export interface LegalDoc {
  id: string; kind: 'terms' | 'privacy' | 'consent'; version: number; title_bn: string; title_en: string;
  body_bn: string; body_en: string; is_placeholder: boolean; published: boolean;
}
export interface Summary {
  projects: number; published: number; applications: number; collected: number; refunded: number; pending: number; outstanding: number;
  by_stage: (Labelled & { code: string; count: number })[];
  queues: Record<'new_applications' | 'document_review' | 'site_visit' | 'approval' | 'payment_approval' | 'payment_verification' | 'gateway_review', number>;
}

/** Construction and property totals, from admin_overview(). */
export interface Overview {
  running: number; finished: number; spent: number; spent_month: number; owed: number; requests: number; bills: number;
  request_project: string | null; bill_project: string | null;
  units: number; units_free: number; rented: number; sold: number; property_owed: number;
}

/** Figures for the dashboard, from admin_trends(). */
export interface Trends {
  months: { month: string; collected: number; spent: number }[];
  overdue: { amount: number; count: number }; soon: { amount: number; count: number };
  customers: number; new_customers: number; staff: number;
  projects: { project_id: string; budget: number; spent: number }[];
}

/** Fixed names used across the app, as [Bangla, English]. */
export { MODULE_NAMES as MODULES, QUEUE_NAMES as QUEUES } from './names';
export const PAYMENT_STATUS: Record<PaymentStatus, [string, string, 'neutral' | 'accent' | 'good' | 'warn' | 'bad']> = {
  awaiting_approval: ['অনুমোদনের অপেক্ষায়', 'Awaiting approval', 'warn'],
  pending_verification: ['যাচাইয়ের অপেক্ষায়', 'Pending verification', 'accent'],
  paid: ['পরিশোধিত', 'Paid', 'good'],
  verified: ['যাচাই হয়েছে', 'Verified', 'good'],
  rejected: ['বাতিল', 'Rejected', 'bad'],
  refunded: ['ফেরত', 'Refunded', 'neutral'],
};
export const METHODS: Record<string, [string, string]> = { online: ['অনলাইন', 'Online'], cash: ['নগদ', 'Cash'] };

export interface Transition extends Labelled {
  id: string; action: string; from_stage: string; to_stage: string; actors: string[]; guards: string[];
  requires_reason: boolean; tone: string; sort: number; active: boolean;
}
export interface Estimate {
  id: string; ref_no: string; name: string; project_id: string | null; inputs: Record<string, any>;
  confirmed: Record<string, any>; revision: number; archived: boolean; created_by: string; updated_at: string;
  soil_report_id: string | null;
}

/** An offer as everyone sees it, from list_offers(). */
export interface Offer {
  id: string; ref_no: string; kind: 'share' | 'land' | 'invest'; status: 'draft' | 'upcoming' | 'open' | 'closed';
  project_id: string | null; project_name: string | null; title_bn: string; title_en: string;
  description_bn: string; description_en: string; address_bn: string; address_en: string;
  latitude: number; longitude: number; land_katha: number | null; unit_price: number; total_units: number;
  min_units: number; max_units: number; pay_days: number; opens_on: string | null; closes_on: string | null;
  revision: number; available: number; can_book: boolean; photo_id: string | null; reviewed: boolean;
}
/** The full record. Only admins can read it. */
export interface OfferRecord extends Omit<Offer, 'project_name' | 'available' | 'can_book' | 'photo_id' | 'reviewed'> {
  lawyer_name: string; lawyer_no: string; legal_date: string | null; legal_note: string; legal_at: string | null;
}
export interface Booking {
  id: string; ref_no: string; offer_id: string; user_id: string; units: number; unit_price: number; amount: number;
  status: 'requested' | 'approved' | 'completed' | 'rejected' | 'cancelled' | 'expired'; reason: string;
  due_id: string | null; created_at: string; note: string;
}
export interface OwnershipEntry {
  id: number; at: string; booking_id: string; offer_id: string; user_id: string; units: number; entry: 'issued' | 'reversed';
}
