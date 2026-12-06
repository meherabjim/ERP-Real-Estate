import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loginEmail, normalizePhone } from '../src/backend/types';
import { ERRORS, ERRORS_WITH_ITEM } from '../src/lib/errors';
import { csvCell, formatDate, formatDateTime, formatMoney, parseNumber } from '../src/lib/format';

function sources(dir: string): string[] {
  return readdirSync(new URL(`../${dir}`, import.meta.url), { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.(sql|tsx?)$/.test(f))
    .map((f) => readFileSync(new URL(`../${dir}/${f.replaceAll('\\', '/')}`, import.meta.url), 'utf8'));
}

describe('error messages', () => {
  it('every error code used in the code has a Bangla and an English message', () => {
    const text = [...sources('src'), ...sources('supabase/migrations'), ...sources('supabase/functions')].join('\n');
    const codes = new Set([...text.matchAll(/(?:app\.fail|new BackendError|new AppError)\(\s*'([a-z_]+)'/g)].map((m) => m[1]));
    expect(codes.size).toBeGreaterThan(60);
    expect([...codes].filter((c) => !Object.hasOwn(ERRORS, c))).toEqual([]);
    for (const [code, [bn, en]] of Object.entries(ERRORS)) {
      expect(bn, code).toMatch(/[ঀ-৿]/);
      expect(en, code).toMatch(/^[\x20-\x7e’–…]+$/);
    }
    expect(ERRORS_WITH_ITEM.filter((c) => !Object.hasOwn(ERRORS, c))).toEqual([]);
  });
});

describe('formats', () => {
  it('uses Bangladesh dates, Dhaka time and lakh grouping', () => {
    expect(formatDate('2026-11-29')).toBe('29/11/2026');
    expect(formatDateTime('2026-11-29T20:30:00Z')).toBe('30/11/2026, 02:30'); // the next day in Dhaka
    expect(formatMoney(3074212.5)).toBe('৳30,74,212.5');
    expect(formatMoney(-500)).toBe('−৳500');
    expect(formatDate(null)).toBe('—');
  });
  it('reads Bangla digits and rejects text', () => {
    expect(parseNumber('১,২৩৪.৫')).toBe(1234.5);
    expect(parseNumber('12abc')).toBeNull();
    expect(parseNumber('')).toBeNull();
  });
  it('keeps spreadsheet formulas from running', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell(-5)).toBe('-5');
  });
});

describe('login names', () => {
  it('accepts an email, a phone number or a demo name', () => {
    expect(loginEmail(' Me@Example.com ', 'phone.x')).toBe('me@example.com');
    expect(loginEmail('01712-345678', 'phone.x')).toBe('8801712345678@phone.x');
    expect(loginEmail('+880 1712 345678', 'phone.x')).toBe('8801712345678@phone.x');
    expect(loginEmail('admin', 'demo.local')).toBe('admin@demo.local');
    expect(normalizePhone('০১৭১২৩৪৫৬৭৮')).toBe('8801712345678');
    expect(normalizePhone('12345')).toBeNull();
  });

  it('an exact moment shows its date in Dhaka, not in UTC', () => {
    expect(formatDate('2026-12-01T20:30:00.123456+00:00')).toBe('02/12/2026'); // 2:30 in the morning in Dhaka
    expect(formatDate('2026-12-01T17:59:59Z')).toBe('01/12/2026');
    expect(formatDate('2026-12-01')).toBe('01/12/2026');
    expect([formatDate(null), formatDate(''), formatDate('x')]).toEqual(['—', '—', '—']);
  });
});
