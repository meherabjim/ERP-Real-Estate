/** The server's database: one Postgres database on this computer's disk, shared by every user. */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { openDatabase, updateDatabase, type Migration } from '../src/backend/localDb';
import shim from '../supabase/demo/local_shim.sql?raw';

const files = import.meta.glob<string>('../supabase/migrations/*.sql', { query: '?raw', import: 'default', eager: true });
export const migrations: Migration[] = Object.entries(files).map(([path, sql]) => ({ name: path.split('/').at(-1)!, sql }));

const KEEP_BACKUPS = 14;
const BACKUP_NAME = /^erp-\d{4}-\d{2}-\d{2}\.tar\.gz$/;

/** Where the key comes from: an environment variable, or the key file next to the database. */
export interface KeyOptions {
  /** The name of the environment variable that holds the key. */
  name?: string;
  /** True when the key must come from the environment variable. Without it, nothing personal can be saved. */
  require?: boolean;
  env?: Record<string, string | undefined>;
}

/**
 * Reads the key that encrypts phone numbers, NIDs and bank details. It comes from an environment variable
 * (ERP_ENCRYPTION_KEY). Without it, the key file next to
 * the database is used, unless the variable is required: then null is returned, and the app refuses to
 * save or show those details. Neither the database nor its backups contain the key. If it is lost, those
 * details can never be read again. The key is never printed.
 */
export function readKey(dataDir: string, options: KeyOptions = {}): string | null {
  const { name = 'ERP_ENCRYPTION_KEY', require = false, env = process.env } = options;
  const fromEnv = env[name]?.trim();
  if (fromEnv) {
    if (!/^[0-9a-f]{64}$/.test(fromEnv)) throw new Error(`${name} is not a valid key. It must be 64 characters, 0-9 and a-f.`);
    return fromEnv;
  }
  if (require) return null;
  const path = join(dataDir, 'encryption.key');
  if (existsSync(path)) {
    const key = readFileSync(path, 'utf8').trim();
    if (!/^[0-9a-f]{64}$/.test(key)) throw new Error(`${path} is damaged. Put back your saved copy of it.`);
    return key;
  }
  // A new key could never open details that were saved with the old one.
  if (existsSync(join(dataDir, 'database'))) {
    throw new Error(`${path} is missing, but the database exists. Put back your saved copy of the key. Do not create a new one.`);
  }
  const key = randomBytes(32).toString('hex');
  writeFileSync(path, `${key}\n`, { mode: 0o600, flag: 'wx' });
  return key;
}

/** Prepares the database: applies new migrations, then adds what only this server needs. Used by the tests too. */
export async function prepareDatabase(db: PGlite, key: string | null) {
  await updateDatabase(db, shim, migrations);
  // The key is held in memory for this connection only, and is never written to the database.
  // Without a key, app.encrypt() and app.decrypt() refuse with "pii_key_missing", so nothing is ever saved in plain text.
  await db.query(`select set_config('erp.pii_key', $1, false)`, [key ?? '']);
  await db.exec(`
    do $$ begin
      if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                 where n.nspname = 'vault' and c.relname = 'decrypted_secrets' and c.relkind = 'r') then
        drop table vault.decrypted_secrets;
        create view vault.decrypted_secrets as
          select 'pii_key'::text as name, current_setting('erp.pii_key', true) as decrypted_secret;
      end if;
    end $$;
    -- Only hashes of login tokens and reset codes are kept, so a copied database cannot be used to log in.
    create table if not exists auth.sessions (
      token_hash text primary key,
      user_id uuid not null references auth.users (id) on delete cascade,
      created_at timestamptz not null default now(),
      expires_at timestamptz not null
    );
    create index if not exists sessions_user on auth.sessions (user_id);
    create table if not exists auth.reset_codes (
      user_id uuid primary key references auth.users (id) on delete cascade,
      code_hash text not null,
      expires_at timestamptz not null,
      tries integer not null default 0
    );
    revoke all on auth.sessions, auth.reset_codes, auth.users from public, anon, authenticated, service_role;
    -- A small check that the key is the right one for this database.
    create table if not exists auth.key_check (only_one boolean primary key default true check (only_one), value bytea not null);
    revoke all on auth.key_check from public, anon, authenticated, service_role;
  `);
  if (key === null) return;
  await db.query(`insert into auth.key_check (value) select app.encrypt('ok') where not exists (select 1 from auth.key_check)`);
  try {
    await db.query('select app.decrypt(value) from auth.key_check');
  } catch {
    throw new Error('The encryption key is not the key for this database. Put back your saved copy of it, in the environment variable or the key file.');
  }
}

export async function openServerDatabase(dataDir: string, keyOptions: KeyOptions = {}): Promise<PGlite> {
  mkdirSync(join(dataDir, 'backups'), { recursive: true });
  const key = readKey(dataDir, keyOptions);
  const db = await openDatabase(join(dataDir, 'database'));
  try {
    await prepareDatabase(db, key);
  } catch (e) {
    await db.close();
    throw e;
  }
  return db;
}

/**
 * Renames a folder. On Windows, another program, such as an antivirus scan, can hold new files for
 * a moment and block this, so it tries again for up to about 30 seconds. It never deletes anything.
 */
export async function moveFolder(from: string, to: string, tries = 60, wait = 500, rename: (a: string, b: string) => void = renameSync) {
  for (let n = 1; ; n += 1) {
    try {
      rename(from, to);
      return;
    } catch (e) {
      if (n >= tries || !['EPERM', 'EBUSY', 'EACCES'].includes((e as { code?: string }).code ?? '')) throw e;
      await new Promise((done) => { setTimeout(done, wait); });
    }
  }
}

/** Saves one full backup a day and keeps the newest ones. Returns the file name, or null if today's exists. */
export async function backUp(db: PGlite, dataDir: string, today = new Date().toISOString().slice(0, 10)): Promise<string | null> {
  const folder = join(dataDir, 'backups');
  mkdirSync(folder, { recursive: true });
  const name = `erp-${today}.tar.gz`;
  if (existsSync(join(folder, name))) return null;
  const blob = await db.dumpDataDir('gzip');
  // Written under another name first, so an interrupted backup is never mistaken for a good one.
  const partial = join(folder, `${name}.partial`);
  writeFileSync(partial, Buffer.from(await blob.arrayBuffer()), { mode: 0o600 });
  renameSync(partial, join(folder, name));
  const all = readdirSync(folder).filter((f) => BACKUP_NAME.test(f)).sort();
  for (const old of all.slice(0, -KEEP_BACKUPS)) rmSync(join(folder, old));
  return name;
}

/**
 * Puts a backup back. The server must be stopped. The current database is never deleted: it is
 * kept under another name, and that path is returned. The backup is checked before anything moves.
 */
export async function restoreBackup(dataDir: string, name: string, keyOptions: KeyOptions = {}): Promise<string | null> {
  const file = join(dataDir, 'backups', name);
  if (!BACKUP_NAME.test(name) || !existsSync(file)) throw new Error(`There is no backup called ${name}.`);
  const key = readKey(dataDir, keyOptions);
  if (key === null) throw new Error('Set the encryption key first. A backup can only be restored with the key that belongs to it.');
  const current = join(dataDir, 'database');
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const restored = join(dataDir, `database-restored-${stamp}`);
  const db = await openDatabase(restored, new Blob([readFileSync(file)]));
  try {
    await prepareDatabase(db, key); // also checks that the key belongs to this backup
  } finally {
    await db.close();
  }
  const kept = existsSync(current) ? join(dataDir, `database-before-restore-${stamp}`) : null;
  // With retries: on Windows a virus scan can hold the just-closed files for a moment.
  if (kept) await moveFolder(current, kept);
  await moveFolder(restored, current);
  return kept;
}
