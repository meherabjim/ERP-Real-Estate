/**
 * Sets up Postgres (PGlite). The server, the sample-data version and the tests share this
 * code, and all of them run the same migration files as Supabase.
 */
import { PGlite, type Transaction } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { BackendError } from './types';

export interface SqlFiles {
  shim: string;
  /** In file name order. */
  migrations: string[];
  seed: string;
}

/** PLACEHOLDER demo accounts. Every password is "changeme". Never use these in production. */
export const DEMO_ACCOUNTS = ['admin', 'staff', 'landowner', 'investor', 'contractor', 'tenant'] as const;
export const DEMO_PASSWORD = 'changeme'; // placeholder
export const DEMO_DOMAIN = 'demo.local';

/** A 1 x 1 pixel image, used as the content of the sample files. */
export const SAMPLE_IMAGE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

/** Returns dates, times and decimals in the same form as the Supabase API. */
const parsers = {
  1082: (v: string) => v, // date, as YYYY-MM-DD
  1184: (v: string) => new Date(v).toISOString(), // timestamp with time zone
  1700: (v: string) => Number(v), // numeric
};

/** `backup` fills a new database with a saved copy. */
export const openDatabase = (dataDir?: string, backup?: Blob) =>
  PGlite.create({ dataDir, loadDataDir: backup, extensions: { pgcrypto }, parsers });

/** `rounds` is the bcrypt strength. The server uses 10. The tests use 6, which is faster. */
export async function createLogin(db: PGlite | Transaction, email: string, password: string, fullName = '', fullNameEn = '', rounds = 6) {
  const { rows } = await db.query<{ id: string }>(
    `insert into auth.users (email, encrypted_password, raw_user_meta_data)
     values (lower($1), extensions.crypt($2, extensions.gen_salt('bf', $5::int)), jsonb_build_object('full_name', $3::text, 'full_name_en', $4::text))
     returning id`,
    [email, password, fullName, fullNameEn, rounds],
  );
  return rows[0].id;
}

/** Runs every step in one transaction, so a failed or interrupted setup leaves nothing behind. */
export async function setUpDatabase(db: PGlite, sql: SqlFiles, withDemoData: boolean) {
  await db.transaction(async (tx) => {
    await tx.exec(sql.shim);
    for (const migration of sql.migrations) await tx.exec(migration);
    if (!withDemoData) return;
    for (const name of DEMO_ACCOUNTS) await createLogin(tx, `${name}@${DEMO_DOMAIN}`, DEMO_PASSWORD);
    await tx.exec(sql.seed);
    await tx.query(`insert into storage.demo_blobs (name, data_url) select path, $1 from public.files`, [SAMPLE_IMAGE]);
    await tx.exec(`insert into storage.objects (bucket_id, name, owner_id, metadata)
      select 'documents', path, uploaded_by::text, jsonb_build_object('mimetype', mime, 'size', size) from public.files`);
  });
}

export interface Migration { name: string; sql: string }

/**
 * Creates the server's database, or applies only the new migrations
 * to it. Nothing is ever deleted. If a migration that already ran has changed or is missing,
 * it stops before changing anything, because the saved data may no longer match the app.
 */
export async function updateDatabase(db: PGlite, shim: string, migrations: Migration[]) {
  await db.transaction(async (tx) => {
    const { rows: [state] } = await tx.query<{ ready: boolean }>(`select to_regclass('storage.local_migrations') is not null as ready`);
    if (!state.ready) {
      await tx.exec(shim);
      await tx.exec('create table storage.local_migrations (name text primary key, hash text not null)');
    }
    const { rows: done } = await tx.query<{ name: string; hash: string }>('select name, hash from storage.local_migrations order by name');
    const list: (Migration & { hash: string })[] = [];
    for (const m of [...migrations].sort((a, b) => (a.name < b.name ? -1 : 1))) {
      // Windows and Linux line endings count as the same file.
      const { rows } = await tx.query<{ hash: string }>(`select encode(extensions.digest($1::text, 'sha256'), 'hex') as hash`, [m.sql.replace(/\r\n/g, '\n')]);
      list.push({ ...m, hash: rows[0].hash });
    }
    if (done.some((d, n) => list[n]?.name !== d.name || list[n].hash !== d.hash)) throw new BackendError('local_changed');
    for (const m of list.slice(done.length)) {
      await tx.exec(m.sql);
      await tx.query('insert into storage.local_migrations (name, hash) values ($1, $2)', [m.name, m.hash]);
    }
  });
}

export type DbRole = 'anon' | 'authenticated' | 'service_role';

/** Runs queries with the same role and user id that the Supabase API would use. */
export function runAs<T>(db: PGlite, role: DbRole, userId: string | null, work: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await actAs(tx, role, userId);
    return work(tx);
  }) as Promise<T>;
}

/** Makes the rest of the transaction follow this user's access rules. */
export async function actAs(tx: Transaction, role: DbRole, userId: string | null) {
  await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(userId ? { sub: userId, role } : { role })]);
  await tx.exec(`set local role ${role}`);
}

const NAME = /^[a-z_][a-z0-9_]*$/;
/** Checks a table, column or function name before it goes into a query. Values are always parameters. */
export function ident(name: string) {
  if (!NAME.test(name)) throw new Error(`Invalid name: ${name}`);
  return `"${name}"`;
}

/** Calls a database function by argument name, like the Supabase API does. */
export async function callFunction(tx: Transaction, name: string, args: Record<string, unknown> = {}) {
  const keys = Object.keys(args);
  const list = keys.map((k, i) => `${ident(k)} => $${i + 1}`).join(', ');
  const { rows, fields } = await tx.query<Record<string, unknown>>(
    `select * from public.${ident(name)}(${list})`,
    keys.map((k) => args[k]),
  );
  // A function that returns a single value gives one column named after itself.
  if (fields.length === 1 && fields[0].name === name) return rows[0]?.[name] ?? null;
  return rows;
}
