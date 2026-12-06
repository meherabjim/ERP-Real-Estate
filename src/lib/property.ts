/** Types and names for flats, shops, parking, and their sale and rent agreements. The rules are in migration 1300. */
import type { Name } from './names';

export const UNIT_KINDS: Record<string, Name> = {
  flat: ['ফ্ল্যাট', 'Flat'], shop: ['দোকান', 'Shop'], parking: ['পার্কিং', 'Parking'],
};
export const AGREEMENT_KINDS: Record<string, Name> = { sale: ['বিক্রি', 'Sale'], rent: ['ভাড়া', 'Rent'] };
export const AGREEMENT_STATUS: Record<string, Name> = {
  draft: ['খসড়া', 'Draft'], active: ['চালু', 'Active'], ended: ['শেষ হয়েছে', 'Ended'], cancelled: ['বাতিল', 'Cancelled'],
};
export const CHARGE_KINDS: Record<string, Name> = {
  installment: ['কিস্তি', 'Instalment'], deposit: ['জামানত', 'Deposit'], rent: ['ভাড়া', 'Rent'], service: ['সার্ভিস চার্জ', 'Service charge'],
};

export interface Unit {
  id: string; code: string; project_id: string | null; kind: 'flat' | 'shop' | 'parking'; name_bn: string; name_en: string;
  floor: number | null; area_sqft: number | null;
  published: boolean; sale_price: number | null; rent_price: number | null; details_bn: string; details_en: string;
}
/** A free flat, shop or parking space as users see it, from list_flats(). */
export interface Flat extends Omit<Unit, 'published'> {
  project_name: string | null; project_name_en: string | null; location: string | null; location_en: string | null;
  can_buy: boolean; can_rent: boolean; photo_id: string | null; requested: boolean;
}
export interface FlatRequest {
  id: string; ref_no: string; unit_id: string; user_id: string; kind: 'sale' | 'rent'; price: number; note: string;
  status: 'requested' | 'approved' | 'rejected' | 'cancelled'; reason: string; agreement_id: string | null; created_at: string;
}
export interface Installment { due_on: string; amount: number }
export interface Agreement {
  id: string; ref_no: string; unit_id: string; user_id: string; kind: 'sale' | 'rent'; starts_on: string; ends_on: string | null;
  amount: number; service_charge: number; deposit: number; due_day: number; installments: Installment[];
  status: 'draft' | 'active' | 'ended' | 'cancelled'; lawyer_name: string; ended_on: string | null; end_reason: string; revision: number;
}
export interface Charge { agreement_id: string; kind: 'installment' | 'deposit' | 'rent' | 'service'; period: string; due_id: string }

/** The same date in a later month, or that month's last day if it is shorter. */
export function addMonths(day: string, months: number): string {
  const [year, month, date] = day.split('-').map(Number);
  const last = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(date, last))).toISOString().slice(0, 10);
}

/**
 * Splits a price into a first payment and equal monthly instalments. It counts in paisa, and the
 * last instalment takes any remainder, so the total is always exactly the price.
 */
export function splitPrice(price: number, first: number, firstDay: string, count: number): Installment[] {
  const total = Math.round(price * 100);
  const down = Math.round(first * 100);
  const rest = total - down;
  if (!(total > 0) || down < 0 || rest < 0 || !Number.isInteger(count) || count < 0 || (count === 0) !== (rest === 0)) return [];
  const each = count ? Math.floor(rest / count) : 0;
  if (count && each < 1) return [];
  const list = Array.from({ length: count }, (_, n) => ({
    due_on: addMonths(firstDay, n + (down ? 1 : 0)), amount: (n === count - 1 ? rest - each * (count - 1) : each) / 100,
  }));
  return down ? [{ due_on: firstDay, amount: down / 100 }, ...list] : list;
}
