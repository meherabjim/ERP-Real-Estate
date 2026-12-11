/**
 * NOT FOR THE LIVE SITE. Sample accounts and data for developers and tests, in a database
 * inside the browser. It uses the same migrations and request code as the server. It is NOT
 * secure, because the user controls the database. Only `--mode demo` builds include it.
 * It starts again whenever the SQL changes.
 */
import type { PGlite } from '@electric-sql/pglite';
import { createEngine, FILE_TYPES, maxFile } from './engine';
import { DEMO_DOMAIN, openDatabase, setUpDatabase, type SqlFiles } from './localDb';
import { BackendError, type Backend } from './types';
import shim from '../../supabase/demo/local_shim.sql?raw';
import seed from '../../supabase/demo/seed_demo.sql?raw';

const migrations = import.meta.glob<string>('../../supabase/migrations/*.sql', { query: '?raw', import: 'default', eager: true });
const sql: SqlFiles = { shim, seed, migrations: Object.keys(migrations).sort().map((k) => migrations[k]) };

const PREFIX = 'erp-demo-';
const SESSION_KEY = 'erp:demo-user';

/** A short fingerprint of the SQL. When the SQL changes, the demo starts with a fresh database. */
function fingerprint(text: string) {
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) hash = ((hash * 33) ^ text.charCodeAt(i)) >>> 0;
  return hash.toString(36);
}

/** Sent to the page when another tab has taken over the demo. */
export const MOVED_EVENT = 'erp:demo-moved';

/**
 * PGlite can be open in only one tab, so the newest tab takes over. It asks the old tab to
 * close its database, then waits for the lock. Two tabs never use the database together.
 * Returns a function that gives the lock back.
 */
async function lockDatabase(channel: BroadcastChannel): Promise<() => void> {
  if (!navigator.locks) return () => {};
  const ask = () => channel.postMessage('release');
  ask();
  const asking = setInterval(ask, 500);
  try {
    return await new Promise<() => void>((resolve, reject) => {
      navigator.locks
        .request('erp-demo', { signal: AbortSignal.timeout(15000) }, () => new Promise<void>((release) => { resolve(release); }))
        .catch(() => reject(new BackendError('demo_other_tab')));
    });
  } finally {
    clearInterval(asking);
  }
}

async function deleteOldDatabases(keep: string | null) {
  const all = (await indexedDB.databases?.().catch(() => [])) ?? [];
  for (const { name } of all) {
    if (name?.includes(PREFIX) && !(keep && name.endsWith(keep))) indexedDB.deleteDatabase(name);
  }
}

export async function createDemoBackend(): Promise<Backend> {
  const channel = new BroadcastChannel('erp-demo');
  const releaseLock = await lockDatabase(channel);
  const name = PREFIX + fingerprint(sql.shim + sql.migrations.join('') + sql.seed);
  await deleteOldDatabases(name); // removes only old sample databases
  const db: PGlite = await openDatabase(`idb://${name}`);
  const ready = await db.query<{ ok: boolean }>(`select to_regclass('public.profiles') is not null as ok`);
  if (!ready.rows[0].ok) await setUpDatabase(db, sql, true);

  channel.onmessage = async () => {
    channel.onmessage = null;
    window.dispatchEvent(new Event(MOVED_EVENT));
    // Closing waits for the current query, so a save that has started is not lost.
    try { await db.close(); } finally { releaseLock(); }
  };

  const engine = createEngine(db, DEMO_DOMAIN);
  const listeners = new Set<() => void>();
  const getUser = () => sessionStorage.getItem(SESSION_KEY);
  const setUser = (id: string | null) => {
    if (id) sessionStorage.setItem(SESSION_KEY, id);
    else sessionStorage.removeItem(SESSION_KEY);
    listeners.forEach((fn) => fn());
  };
  const signedIn = () => {
    const user = getUser();
    if (!user) throw new BackendError('not_signed_in');
    return user;
  };

  /** Stand-ins for the Supabase server functions. They call the same database functions. */
  const functions: Record<string, (body: Record<string, any>) => Promise<unknown>> = {
    async 'activate-account'(body) {
      if (body.action === 'request') await engine.requestActivation(body.phone);
      else await engine.completeActivation(body.phone, body.code, body.password);
      return { ok: true };
    },
    async 'payment-init'(body) {
      const [row] = await engine.asService<{ tran_id: string }[]>('begin_gateway_session', { p_payment: body.payment_id, p_caller: signedIn() });
      return { url: `#/demo-gateway/${row.tran_id}` };
    },
  };

  return {
    mode: 'demo',
    userId: async () => getUser(),
    onAuthChange(fn) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    signIn: async (identifier, password) => {
      const id = await engine.checkLogin(identifier, password);
      await engine.recordLogin(id, navigator.userAgent);
      setUser(id);
    },
    async signUp(email, password, fullName, fullNameEn, phone = '') {
      // Only the sign-up form calls this, after its checkbox agreeing to the terms is ticked.
      const id = await engine.createAccount(email, password, fullName, fullNameEn, { phone, agree: true });
      await engine.recordLogin(id, navigator.userAgent);
      setUser(id);
      return 'signed_in';
    },
    sendResetCode: () => Promise.reject(new BackendError('not_found')),
    resetPassword: () => Promise.reject(new BackendError('not_found')),
    signOut: async () => setUser(null),
    rpc: (fn, args) => engine.rpc(getUser(), fn, args),
    select: (table, query) => engine.select(getUser(), table, query),
    insert: (table, row) => engine.insert(getUser(), table, row),
    update: (table, key, patch) => engine.update(getUser(), table, key, patch),
    async invoke<T>(fn: string, body: Record<string, unknown>) {
      if (!Object.hasOwn(functions, fn)) throw new BackendError('unknown');
      return (await functions[fn](body)) as T;
    },
    async upload(path, file) {
      if (file.size > maxFile(path) || !FILE_TYPES.includes(file.type)) throw new BackendError('upload_failed');
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new BackendError('upload_failed'));
        reader.readAsDataURL(file);
      });
      await engine.upload(signedIn(), path, file.type, file.size, dataUrl.slice(dataUrl.indexOf(',') + 1));
    },
    download: async (path) => (await fetch(await engine.download(signedIn(), path))).blob(),
    inbox: () => engine.unsentMessages(),
    demo: {
      async payment(tranId) {
        const { rows } = await db.query<{ amount: string; ref_no: string }>(
          `select p.amount::text as amount, p.ref_no from app.gateway_sessions s join public.payments p on p.id = s.payment_id
           where s.tran_id = $1 and s.outcome = 'open' and p.payer_id = $2`, [tranId, getUser()]);
        return rows[0] ?? null;
      },
      async finishPayment(tranId, success) {
        const { rows } = await db.query<{ amount: string }>(
          'select p.amount::text as amount from app.gateway_sessions s join public.payments p on p.id = s.payment_id where s.tran_id = $1', [tranId]);
        return engine.asService<string>('record_gateway_result', {
          p_tran_id: tranId, p_success: success, p_val_id: success ? `DEMO-${crypto.randomUUID()}` : null,
          p_amount: success ? rows[0]?.amount : null, p_currency: success ? 'BDT' : null, p_detail: 'demo gateway',
        });
      },
      async reset() {
        sessionStorage.removeItem(SESSION_KEY);
        await db.close();
        await deleteOldDatabases(null);
        window.location.hash = '';
        window.location.reload();
      },
    },
  };
}
