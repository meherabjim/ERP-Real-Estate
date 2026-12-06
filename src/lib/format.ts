import { BackendError } from '../backend/types';
/** Formats use English digits, Bangladesh dates (DD/MM/YYYY) and Dhaka time. */
const dateTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dhaka', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
});
const number = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
const dhakaDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' });

export function formatMoney(value: number | string | null | undefined) {
  const n = Number(value);
  if (value === null || value === undefined || value === '' || !Number.isFinite(n)) return '—';
  return `${n < 0 ? '−' : ''}৳${number.format(Math.abs(n))}`;
}
export const formatNumber = (value: number) => number.format(value);

/** Formats a plain date such as 2026-11-29, or the date in Dhaka for an exact moment such as 2026-11-29T20:00:00Z. */
export function formatDate(value: string | null | undefined) {
  const moment = /[T ]\d{2}:/.test(value ?? '') ? new Date(value!) : null;
  const day = moment && !Number.isNaN(moment.getTime()) ? dhakaDay.format(moment) : value;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(day ?? '');
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '—';
}
/** Formats an exact moment, in Dhaka time. */
export function formatDateTime(value: string | null | undefined) {
  const d = new Date(value ?? '');
  return Number.isNaN(d.getTime()) ? '—' : dateTime.format(d);
}
/** Today's date in Dhaka, as YYYY-MM-DD. */
export const today = () => dhakaDay.format(new Date());

/** Whole days between two plain dates such as 2026-11-29. */
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / 86400000);

/** Reads a number that may use Bangla digits or commas. Returns null if it is empty or not a number. */
export function parseNumber(raw: unknown): number | null {
  const text = String(raw ?? '')
    .replace(/[০-৯]/g, (c) => String(c.charCodeAt(0) - 0x09e6))
    .replace(/,/g, '')
    .trim();
  return /^-?(\d+\.?\d*|\.\d+)$/.test(text) ? Number(text) : null;
}

/** Quotes a CSV cell. Text that looks like a formula gets a leading ' so that Excel will not run it. */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (typeof value !== 'number' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** The byte order mark makes Excel read Bangla correctly. */
export function downloadCsv(rows: unknown[][], name: string) {
  const blob = new Blob(['﻿', rows.map((r) => r.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  saveBlob(blob, `${name}-${today()}.csv`);
}

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** A quantity of material, with up to 3 decimals. */
export const formatQuantity = (n: number) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 }).format(n);

/** Reads a number typed in a form, or refuses with the given error. */
export function requireNumber(value: unknown, code: string): number {
  const n = parseNumber(value);
  if (n === null) throw new BackendError(code);
  return n;
}
