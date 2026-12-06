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
 *   SMS_API_URL, SMS_API_KEY, EMAIL_API_URL, EMAIL_API_KEY   see supabase/functions/send-messages
 *   ERP_ADMIN_ONLY=true  closes sign-up, so nobody but the admin can use the website. Without it, anyone can create a user account.
 *   ERP_ENCRYPTION_KEY  the key for phone numbers, NIDs and bank details.
 *                   Without it, the encryption.key file in DATA_DIR is used
 *   ERP_REQUIRE_ENV_KEY=true  never use the key file: without the variable, nothing personal can be saved or shown
 */
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeSync } from 'node:fs';
import { createServer } from 'node:http';
import { uptime } from 'node:os';
import { join, resolve } from 'node:path';
import { createEngine } from '../src/backend/engine';
import { addAdmin, createApp, PHONE_DOMAIN } from './app';
import { backUp, openServerDatabase, restoreBackup } from './database';

// Settings can also come from server.env.
try {
  process.loadEnvFile('server.env');
} catch { /* the file is optional */ }

const { env } = process;
const port = Number(env.PORT ?? 5175);
const host = env.HOST ?? '127.0.0.1';
const https = env.HTTPS === 'true';
const proxy = env.TRUST_PROXY === 'true';
const dataDir = resolve(env.DATA_DIR ?? '../erp-data');
// The key comes from an environment variable when it is set. It is never printed.
const keyOptions = { name: 'ERP_ENCRYPTION_KEY', require: env.ERP_REQUIRE_ENV_KEY === 'true', env };
const keyFrom = env[keyOptions.name]?.trim() ? 'variable' : keyOptions.require ? 'none' : 'file';
const local = ['localhost', '127.0.0.1', '[::1]'];
const hosts = [...local, ...(env.ALLOWED_HOSTS ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean)];

if (!['127.0.0.1', 'localhost', '::1'].includes(host) && !https) {
  console.error('Stopped: other people can connect only over https, or their passwords could be read on the network.\n'
    + 'Put an https proxy in front and set HTTPS=true and TRUST_PROXY=true, or leave HOST unset.');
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

const onlyHere = !https && !proxy && hosts.length === local.length;
const server = createServer({ requestTimeout: 60000, headersTimeout: 15000 }, createApp(db, {
  hosts, https, proxy, sms: Boolean(env.SMS_API_URL), site: resolve('dist-server-site'),
  soilData: resolve(env.SOIL_DATA_DIR ?? '../soil-report-data'),
  adminButton: onlyHere,
  // Anyone can create a user account. ERP_ADMIN_ONLY=true closes sign-up, so only the admin uses the website.
  adminOnly: env.ERP_ADMIN_ONLY === 'true',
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
  // Without an SMS or email company, messages stay in the queue.
  if (!env.SMS_API_URL && !env.EMAIL_API_URL) return;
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
