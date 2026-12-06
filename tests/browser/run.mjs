/**
 * Runs the browser tests on a separate trial copy: `npm run test:browser` or `npm run test:browser -- approvals build`.
 * It makes its own build and empty data in new folders, and never deletes anything. It prints where they are. It never opens
 * erp-data or erp-showcase-data, and never uses the ports of the real website or the showcase.
 */
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync } from 'node:fs';
import { createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const SITE = 5199;
const SHOW = 5198;
const DEV = 5190;
/** What each test needs: an empty trial site, a trial showcase, or the developers' browser-only version. */
const TESTS = {
  user: ['site', 'show'], estimate: ['site'], approvals: ['site', 'show'], build: ['site', 'show'], server: ['site'], view: ['site'], market: ['dev'], erp: ['dev'],
};
const asked = process.argv.slice(2);
const unknown = asked.find((t) => !TESTS[t]);
if (unknown) throw new Error(`There is no test called "${unknown}". Choose from: ${Object.keys(TESTS).join(', ')}`);
const list = asked.length ? asked : Object.keys(TESTS).filter((t) => t !== 'view' || process.env.SOIL_PDFS);
if (!asked.length && !process.env.SOIL_PDFS) console.log('Skipping "view": set SOIL_PDFS to the folder with the two soil PDFs.');

const results = resolve(process.env.SHOTS ?? join(root, 'browser-results'));
const trial = mkdtempSync(join(tmpdir(), 'erp-browser-'));
// The server build must be inside the project, because it uses the project's packages.
const server = join(root, `dist-trial-${Date.now()}`);
const vite = join(root, 'node_modules/vite/bin/vite.js');
const running = new Set();

const inUse = (port) => new Promise((done) => {
  const socket = createConnection({ port, host: 'localhost' });
  socket.once('connect', () => { socket.destroy(); done(true); });
  socket.once('error', () => done(false));
});
function build(...args) {
  const { status } = spawnSync(process.execPath, [vite, 'build', '--mode', 'server', '--logLevel', 'error', ...args], { cwd: root, stdio: 'inherit' });
  if (status !== 0) throw new Error('The trial build failed.');
}
/** Starts a server and waits until it answers. The port must be free, so it cannot be somebody else's server. */
async function start(port, args, options) {
  if (await inUse(port)) throw new Error(`Port ${port} is already in use. Close what is using it and try again.`);
  const child = spawn(process.execPath, args, { stdio: ['ignore', 'ignore', 'inherit'], ...options });
  running.add(child);
  for (let n = 0; n < 240; n += 1) {
    if (child.exitCode !== null) throw new Error(`The server for port ${port} stopped.`);
    if (await inUse(port)) return child;
    await new Promise((done) => { setTimeout(done, 500); });
  }
  throw new Error(`The server for port ${port} did not start.`);
}
async function stop(child) {
  running.delete(child);
  if (child.exitCode !== null || child.signalCode !== null) return;
  const gone = new Promise((done) => { child.once('exit', done); });
  child.kill();
  await gone;
}

const failed = [];
let built = false;
try {
  if (list.some((t) => TESTS[t].includes('site'))) {
    console.log('Making a separate trial copy…');
    built = true;
    build('--outDir', join(trial, 'dist-server-site'), '--emptyOutDir');
    build('--ssr', 'server/main.ts', '--outDir', server);
    cpSync(join(root, 'server/showcase-photos'), join(trial, 'server/showcase-photos'), { recursive: true });
  }
  for (const [n, name] of list.entries()) {
    console.log(`\n######## ${name}`);
    // Settings for the real website, such as DATA_DIR and SMS_API_URL, must never reach the trial servers.
    const { PATH, Path, SystemRoot, TEMP, TMP, HOME, USERPROFILE } = process.env;
    const env = (more) => Object.fromEntries(Object.entries({ PATH, Path, SystemRoot, TEMP, TMP, HOME, USERPROFILE, ...more }).filter(([, v]) => v !== undefined));
    const main = [join(server, 'main.js')];
    const need = TESTS[name];
    const soil = resolve(root, '../soil-report-data');
    if (need.includes('site')) await start(SITE, main, { cwd: trial, env: env({ PORT: String(SITE), DATA_DIR: join(trial, `site-${n}`), SOIL_DATA_DIR: soil, ERP_OPEN_SIGNUP: 'true' }) /* the tests make made-up accounts */ });
    if (need.includes('show')) await start(SHOW, [...main, '--showcase'], { cwd: trial, env: env({ PORT: String(SHOW), DATA_DIR: join(trial, `show-${n}`) }) });
    if (need.includes('dev')) await start(DEV, [vite, '--mode', 'demo', '--port', String(DEV), '--strictPort'], { cwd: root });
    const addresses = need.includes('dev') ? [] : need.map((x) => `http://localhost:${x === 'site' ? SITE : SHOW}`);
    const status = await new Promise((done) => {
      let last = '';
      const test = spawn(process.execPath, [join(here, `${name}-flow.mjs`), ...addresses], {
        cwd: here, stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, SHOTS: join(results, name) },
      });
      running.add(test);
      test.stdout.on('data', (text) => { process.stdout.write(text); last = `${last}${text}`.slice(-4000000); });
      // Some of the older tests always exit normally, so their output is checked too.
      test.on('close', (code) => { running.delete(test); done(code === 0 && !/^FAIL /m.test(last) && /^PASS /m.test(last)); });
    });
    if (!status) failed.push(name);
    for (const child of [...running]) await stop(child);
  }
} finally {
  for (const child of [...running]) await stop(child);
  console.log(`
Nothing was deleted. Trial data: ${trial}${built ? `
Trial build: ${server}` : ''}`);
}
console.log(failed.length ? `\nFailed: ${failed.join(', ')}` : `\nAll browser tests passed: ${list.join(', ')}`);
console.log(`Screenshots: ${results}`);
process.exitCode = failed.length ? 1 : 0;
