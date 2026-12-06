import { readdirSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { FIELDS, SECTIONS, unitName } from '../src/estimator/fields';
import { ACTORS, BACKGROUND_TABLES, COLUMNS, findValue, GUARDS, MESSAGE_EVENTS, systemText, TABLES, VALUES, type Name } from '../src/lib/names';
import { TestDb } from './helpers';

const BANGLA = /[ঀ-৿]/;
/** Latin words that are normal in Bangla text: short names people use every day. */
const ALLOWED = /\b(ERP|GPS|NID|CSV|PDF|SMS|BNBC|RAJUK|SPT|UCS|BBS|JPG|PNG|WebP|MB|BH|Save as PDF|English)\b/g;

let db: TestDb;
beforeAll(async () => { db = await TestDb.create(); });

describe('names shown on screen', () => {
  it('every database table and column has a name', async () => {
    const rows = await db.sql<{ t: string; c: string }>(`select table_name as t, column_name as c
      from information_schema.columns where table_schema in ('public','app') and table_name <> 'audit_log'`);
    expect([...new Set(rows.map((r) => r.t))].filter((t) => !TABLES[t])).toEqual([]);
    expect([...new Set(rows.map((r) => r.c))].filter((c) => !COLUMNS[c])).toEqual([]);
    expect(BACKGROUND_TABLES.filter((t) => !TABLES[t])).toEqual([]);
  });

  it('every fixed value in the database has a name', async () => {
    const rows = await db.sql<{ t: string; d: string }>(`select c.relname as t, pg_get_constraintdef(k.oid) as d
      from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace n on n.oid = c.relnamespace
      where k.contype = 'c' and n.nspname in ('public','app') and c.relname <> 'audit_log'`);
    const missing: string[] = [];
    for (const { t, d } of rows) {
      // Simple lists of allowed values: column = ANY (ARRAY[...]) or column <@ ARRAY[...]
      const match = /^CHECK \(\(+(\w+) (?:= ANY \(|<@ )ARRAY\[([^\]]+)\]/.exec(d);
      if (!match) continue;
      for (const [, value] of match[2].matchAll(/'([^']+)'/g)) {
        if (!findValue(t, match[1], value)) missing.push(`${t}.${match[1]}=${value}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('workflow conditions, people and message events match the database', async () => {
    const transitions = await db.sql<{ guards: string[]; actors: string[] }>('select guards, actors from public.workflow_transitions');
    for (const t of transitions) {
      for (const g of t.guards) expect(GUARDS).toHaveProperty(g);
      for (const a of t.actors) expect(ACTORS).toHaveProperty(a);
    }
    const [setting] = await db.sql(`select value from public.app_settings where key = 'external_channels'`);
    for (const event of Object.keys(setting.value)) expect(MESSAGE_EVENTS).toHaveProperty(event);
  });

  it('Bangla names are in Bangla and English names are in English', () => {
    const all: Name[] = [...Object.values(TABLES), ...Object.values(COLUMNS), ...Object.values(VALUES).flatMap((v) => Object.values(v))];
    for (const [bn, en] of all) {
      if (bn !== 'SMS') expect(bn).toMatch(BANGLA);
      expect(bn.replace(ALLOWED, ''), bn).not.toMatch(/[A-Za-z]{2,}/);
      expect(en).not.toMatch(BANGLA);
    }
    expect(systemText('money received for a payment with status rejected')[0]).toContain('বাতিল');
    expect(systemText('লেখা')).toEqual(['লেখা', 'লেখা']);
  });
});

describe('default configuration', () => {
  it('labels, sources and units are not mixed', async () => {
    for (const table of ['workflow_stages', 'workflow_transitions', 'form_fields', 'document_types', 'checklist_items',
      'payment_items', 'rates', 'crew_templates', 'role_defaults', 'app_settings', 'build_items']) {
      for (const row of await db.sql(`select * from public.${table}`)) {
        for (const [key, value] of Object.entries(row)) {
          if (typeof value !== 'string' || !value) continue;
          if (key.endsWith('_bn')) expect(value.replace(ALLOWED, ''), `${table}.${key}`).not.toMatch(/[A-Za-z]{2,}/);
          if (key.endsWith('_en')) expect(value.replaceAll('৳', ''), `${table}.${key}`).not.toMatch(BANGLA);
        }
      }
    }
  });

  it('estimator text is not mixed', () => {
    for (const s of SECTIONS) {
      expect(s.name.bn).toMatch(BANGLA);
      expect(s.note?.en ?? '').not.toMatch(BANGLA);
    }
    for (const f of FIELDS) {
      for (const text of [f.label, f.why, ...Object.values(f.options ?? {})]) {
        expect(text.bn, f.key).toMatch(BANGLA);
        expect(text.bn.replace(ALLOWED, ''), f.key).not.toMatch(/[A-Za-z]{2,}|m[²³]/);
        expect(text.en.replaceAll('৳', ''), f.key).not.toMatch(BANGLA);
      }
      expect(unitName(f.unit, 'bn'), f.key).not.toMatch(/[A-Za-z]/);
      expect(unitName(f.unit, 'en').replace('৳', ''), f.key).not.toMatch(BANGLA);
    }
  });
});

describe('text in the code', () => {
  it('every tr(Bangla, English) pair has the right language on each side', () => {
    const files = readdirSync(new URL('../src', import.meta.url), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx'));
    const wrong: string[] = [];
    let count = 0;
    for (const file of files) {
      const code = readFileSync(new URL(`../src/${file.replaceAll('\\', '/')}`, import.meta.url), 'utf8');
      for (const match of code.matchAll(/\btr\(\s*(['`])((?:(?!\1)[^\\]|\\.)*)\1,\s*(['`])((?:(?!\3)[^\\]|\\.)*)\3,?\s*\)/g)) {
        count += 1;
        const bn = match[2].replace(/\$\{[^}]*\}/g, '').replace(ALLOWED, '');
        const en = match[4].replace(/\$\{[^}]*\}/g, '').replaceAll('৳', '');
        if (/[A-Za-z]{2,}/.test(bn) || BANGLA.test(en)) wrong.push(`${file}: ${match[2]} | ${match[4]}`);
      }
    }
    expect(count).toBeGreaterThan(300);
    expect(wrong).toEqual([]);
  });
});
