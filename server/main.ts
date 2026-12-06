/**
 * Starts the server. `npm start` builds everything and runs it.
 *
 * Settings (all optional, read from the terminal or from server.env):
 *   PORT            5175
 *   HOST            127.0.0.1: only this computer can connect. 0.0.0.0: other computers can too
 *   ALLOWED_HOSTS   extra host names people use, separated by commas, such as erp.company.com
 *   HTTPS=true      when people reach the site over https. Required for anyone but this computer
 *   TRUST_PROXY=true  only behind your own reverse proxy
 *   DATA_DIR        where the database, key and backups are kept. Default: the erp-data folder next to this one
 *   SOIL_DATA_DIR   checked soil report data. Default: the soil-report-data folder next to this one
 *   SHOWCASE=true   a separate website with made-up data (`npm run showcase`). Uses port 5176 and the erp-showcase-data folder
 *   SMS_API_URL, SMS_API_KEY, EMAIL_API_URL, EMAIL_API_KEY   see supabase/functions/send-messages
 *   ERP_OPEN_SIGNUP=true  lets people create their own accounts on the real website. Without it, only the admin uses it.
 *   ERP_ENCRYPTION_KEY  the key for phone numbers, NIDs and bank details (ERP_SHOWCASE_ENCRYPTION_KEY for the showcase).
 *                   Without it, the encryption.key file in DATA_DIR is used
 *   ERP_REQUIRE_ENV_KEY=true  never use the key file: without the variable, nothing personal can be saved or shown
 */
import { closeSync, cpSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs';
import { createServer } from 'node:http';
import { uptime } from 'node:os';
import { join, resolve } from 'node:path';
import { createEngine } from '../src/backend/engine';
import { addAdmin, createApp, PHONE_DOMAIN } from './app';
import { backUp, moveFolder, openServerDatabase, restoreBackup } from './database';
import { fillShowcase } from './showcase';
import { addMore, needsMore } from './showcase-more';

// server.env is for the real website. The showcase ignores it, so it can never use the real data or SMS account.
const showcase = process.env.SHOWCASE === 'true' || process.argv.includes('--showcase');
if (!showcase) {
  try {
    process.loadEnvFile('server.env');
  } catch { /* the file is optional */ }
}

const { env } = process;
if (!showcase && env.SHOWCASE === 'true') {
  console.error('Stopped: SHOWCASE must not be set in server.env. Use `npm run showcase`.');
  process.exit(1);
}
const port = Number(env.PORT ?? (showcase ? 5176 : 5175));
const host = env.HOST ?? '127.0.0.1';
const https = env.HTTPS === 'true';
const proxy = env.TRUST_PROXY === 'true';
const dataDir = resolve(env.DATA_DIR ?? (showcase ? '../erp-showcase-data' : '../erp-data'));
// The key comes from an environment variable when it is set. It is never printed.
const keyOptions = { name: showcase ? 'ERP_SHOWCASE_ENCRYPTION_KEY' : 'ERP_ENCRYPTION_KEY', require: env.ERP_REQUIRE_ENV_KEY === 'true', env };
const keyFrom = env[keyOptions.name]?.trim() ? 'variable' : keyOptions.require ? 'none' : 'file';
const local = ['localhost', '127.0.0.1', '[::1]'];
const hosts = [...local, ...(env.ALLOWED_HOSTS ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean)];

if (!['127.0.0.1', 'localhost', '::1'].includes(host) && !https) {
  console.error('Stopped: other people can connect only over https, or their passwords could be read on the network.\n'
    + 'Put an https proxy in front and set HTTPS=true and TRUST_PROXY=true, or leave HOST unset.');
  process.exit(1);
}

// Made-up records must never be added to real data, or be mistaken for it.
const marker = join(dataDir, 'SHOWCASE.txt');
if (showcase ? existsSync(join(dataDir, 'database')) && !existsSync(marker) : existsSync(marker)) {
  console.error(showcase ? `Stopped: ${dataDir} is not a showcase folder.` : `Stopped: ${dataDir} holds showcase data, not real data.`);
  process.exit(1);
}

/** Two servers using the same database files would damage them. */
function lock() {
  mkdirSync(dataDir, { recursive: true });
  const path = join(dataDir, 'server.lock');
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const file = openSync(path, 'wx');
      writeSync(file, String(process.pid));
      closeSync(file);
      return () => rmSync(path, { force: true });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      // After the computer restarts, another program can have the same process number.
      if (statSync(path).mtimeMs < Date.now() - uptime() * 1000) {
        rmSync(path, { force: true });
        continue;
      }
      const pid = Number(readFileSync(path, 'utf8'));
      try {
        process.kill(pid, 0); // signal 0 only checks that the process exists
        console.error(`Stopped: another server (process ${pid}) is already using ${dataDir}. If it is not running, delete ${path}.`);
        process.exit(1);
      } catch (check) {
        if ((check as NodeJS.ErrnoException).code !== 'ESRCH') throw check;
        rmSync(path, { force: true }); // left behind by a server that did not close properly
      }
    }
  }
  throw new Error(`Could not lock ${dataDir}`);
}

const unlock = lock();
if (showcase) writeFileSync(marker, 'This folder holds made-up data, only for showing the website. Never put real data here.\n');

// `npm run restore -- erp-2026-01-31.tar.gz` puts a backup back, then stops.
const restoreAt = process.argv.indexOf('--restore');
if (restoreAt !== -1) {
  try {
    const kept = await restoreBackup(dataDir, process.argv[restoreAt + 1] ?? '', keyOptions);
    console.log(`The backup is back.${kept ? ` The database from before is kept in ${kept}` : ''}`);
  } catch (e) {
    console.error(`Nothing was changed: ${e instanceof Error ? e.message : e}`);
    process.exitCode = 1;
  }
  unlock();
  process.exit();
}

// Adding to an existing showcase was cut short, so put the copy from before it back.
const database = join(dataDir, 'database');
const before = join(dataDir, 'database-before-additions');
const putBack = async () => {
  try {
    if (existsSync(database)) await moveFolder(database, join(dataDir, `database-failed-${Date.now()}`)); // nothing is deleted
    await moveFolder(before, database);
  } catch (e) {
    console.error(`Stopped: the showcase records from before are safe in ${before}, but could not be put back yet. Nothing was deleted. Start the showcase again to put them back.`, e);
    unlock();
    process.exit(1);
  }
};
if (showcase && existsSync(before)) await putBack();

let db = await openServerDatabase(dataDir, keyOptions).catch((e) => {
  unlock();
  console.error((e as { code?: string }).code === 'local_changed'
    ? 'Stopped: an older migration file has changed. Nothing in the database was changed. Put the old file back, and make changes in a new migration.'
    : e);
  process.exit(1);
});

let engine = createEngine(db, PHONE_DOMAIN);

// `npm run add-admin -- new-admin.json`, with {"email","name","name_en"} in the file. Stop the server first.
const addAt = process.argv.indexOf('--add-admin');
if (addAt !== -1) {
  try {
    const person = JSON.parse(readFileSync(process.argv[addAt + 1] ?? '', 'utf8'));
    await addAdmin(db, String(person.email ?? ''), String(person.name ?? ''), String(person.name_en ?? ''));
    console.log('The admin was added. An existing admin can now create a password code for them under "Users & permissions".');
  } catch (e) {
    console.error(`Nothing was added: ${(e as { code?: string }).code ?? (e instanceof Error ? e.message : e)}`);
    process.exitCode = 1;
  }
  await db.close();
  unlock();
  process.exit();
}

if (showcase) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
  const { rows } = await db.query<{ n: number }>('select count(*)::int as n from auth.users');
  if (rows[0].n === 0) {
    console.log('Adding the made-up records. This takes about a minute…');
    try {
      await fillShowcase(db, engine, resolve('server/showcase-photos'), today);
      await addMore(db, engine, today, resolve('server/showcase-photos'));
    } catch (e) {
      console.error('The showcase could not be filled:', e);
      await db.close();
      rmSync(join(dataDir, 'database'), { recursive: true, force: true }); // a half-filled showcase is of no use
      unlock();
      process.exit(1);
    }
  } else if (await needsMore(db)) {
    // A copy is kept until everything has been added, so the showcase is never left half changed.
    console.log('Adding newer examples to the showcase. Everything already there is kept…');
    await db.close();
    try {
      if (existsSync(`${before}.partial`)) await moveFolder(`${before}.partial`, join(dataDir, `database-partial-${Date.now()}`));
      cpSync(database, `${before}.partial`, { recursive: true });
      await moveFolder(`${before}.partial`, before);
    } catch (e) {
      console.error('Stopped: the safety copy could not be made, so none of the newer examples were added. Start the showcase again.', e);
      unlock();
      process.exit(1);
    }
    db = await openServerDatabase(dataDir, keyOptions);
    engine = createEngine(db, PHONE_DOMAIN);
    try {
      await addMore(db, engine, today, resolve('server/showcase-photos'));
      await db.close(); // everything is safely on disk before the copy is removed
      await moveFolder(before, join(dataDir, `database-kept-${Date.now()}`)); // nothing is deleted
      db = await openServerDatabase(dataDir, keyOptions);
      engine = createEngine(db, PHONE_DOMAIN);
    } catch (e) {
      console.error('The newer examples could not be added:', e);
      if (!db.closed) await db.close();
      if (existsSync(before)) {
        await putBack();
        console.error('The showcase records from before were put back.');
      }
      unlock();
      process.exit(1);
    }
  }
}

/** Whether the showcase is running on its usual port of this computer. */
async function findShowcase(): Promise<number | null> {
  try {
    const res = await fetch('http://127.0.0.1:5176/api/info', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-ERP': '1' }, body: '{}', signal: AbortSignal.timeout(1500),
    });
    return (await res.json() as { data?: { showcase?: boolean } }).data?.showcase === true ? 5176 : null;
  } catch {
    return null; // it is off
  }
}
const onlyHere = !https && !proxy && hosts.length === local.length;
const server = createServer({ requestTimeout: 60000, headersTimeout: 15000 }, createApp(db, {
  hosts, https, proxy, showcase, sms: Boolean(env.SMS_API_URL), site: resolve('dist-server-site'),
  soilData: resolve(env.SOIL_DATA_DIR ?? '../soil-report-data'),
  adminButton: onlyHere, findShowcase: onlyHere && !showcase ? findShowcase : undefined,
  // Only the admin uses the real website. ERP_OPEN_SIGNUP=true lets people create accounts again.
  adminOnly: !showcase && env.ERP_OPEN_SIGNUP !== 'true',
}));

/* Regular jobs ------------------------------------------------------------------------------- */

const report = (name: string) => (e: unknown) => console.error(`${name} failed:`, e instanceof Error ? e.message : e);

async function send(channel: string, to: string | null, message: string): Promise<boolean> {
  const [url, key] = channel === 'sms' ? [env.SMS_API_URL, env.SMS_API_KEY] : [env.EMAIL_API_URL, env.EMAIL_API_KEY];
  if (!url || !to) return false;
  try {
    // Change this to match your SMS or email company. Never log the message, because it may hold a code.
    const res = await fetch(url, {
      method: 'POST', signal: AbortSignal.timeout(10000),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key ?? ''}` }, body: JSON.stringify({ to, message }),
    });
    await res.body?.cancel();
    return res.ok;
  } catch {
    return false;
  }
}
async function sendMessages() {
  // Messages stay in the queue. The showcase never sends any, because its people are made up.
  if (showcase || (!env.SMS_API_URL && !env.EMAIL_API_URL)) return;
  const messages = await engine.asService<{ id: string; channel: string; recipient: string | null; body: string }[]>('claim_messages', { p_limit: 20 });
  for (const m of messages ?? []) {
    await engine.asService('finish_message', { p_id: m.id, p_ok: await send(m.channel, m.recipient, m.body) });
  }
}
async function hourly() {
  await engine.asService('run_daily_jobs').catch(report('Daily jobs')); // running it again is safe
  await engine.asService('run_property_jobs').catch(report('Rent jobs')); // this one too
  const saved = await backUp(db, dataDir).catch(report('Backup'));
  if (saved) console.log(`Backup saved: ${saved}`);
}
let sending = false;
const timers = [
  setInterval(hourly, 3600000),
  setInterval(() => {
    if (sending) return;
    sending = true;
    sendMessages().catch(report('Sending messages')).finally(() => { sending = false; });
  }, 60000),
];

/* Starting and stopping ------------------------------------------------------------------------ */

let stopping = false;
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  timers.forEach(clearInterval);
  server.close();
  server.closeAllConnections();
  try {
    await db.close(); // waits for the current request, so a save that has started is not lost
  } finally {
    unlock();
    process.exit(code);
  }
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
server.on('error', (e) => {
  console.error((e as NodeJS.ErrnoException).code === 'EADDRINUSE' ? `Stopped: port ${port} is already in use.` : e);
  stop(1);
});
server.listen(port, host, () => {
  console.log(`Ready: http://localhost:${port}\nDatabase and backups: ${dataDir}`);
  if (keyFrom === 'variable') console.log(`Encryption key: from ${keyOptions.name}. Keep a safe copy of it somewhere else.`);
  else if (keyFrom === 'none') console.log(`Encryption key: ${keyOptions.name} is not set, so phone numbers, NIDs and bank details cannot be saved or shown.`);
  else console.log(`Encryption key: from ${join(dataDir, 'encryption.key')}. Set ${keyOptions.name} to use an environment variable instead. Keep a safe copy of the key somewhere else.`);
  hourly();
});
