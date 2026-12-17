// npm run verify: typecheck, all vitest tests, the soil PDF test, the benchmark, then the build. Stops at the first
// failure. The benchmark share must not fall below the floor written in docs/progress.md ("Benchmark floor: 86.18%").
// The soil PDFs are read from SOIL_PDFS (default F:/erp-test-temp/soil-pdfs); a missing folder fails the run, so the
// PDF test is never skipped silently.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const PDFS = process.env.SOIL_PDFS || 'F:/erp-test-temp/soil-pdfs';
const env = { ...process.env, NO_COLOR: '1' };

function step(name, cmd, extraEnv = {}) {
  console.log(`\n=== verify: ${name} ===`);
  const r = spawnSync(cmd, { stdio: 'inherit', shell: true, env: { ...env, ...extraEnv } });
  if (r.status !== 0) {
    console.error(`\nverify FAILED at: ${name}`);
    process.exit(1);
  }
}

function fail(msg) {
  console.error(`\nverify FAILED: ${msg}`);
  process.exit(1);
}

const progress = readFileSync('docs/progress.md', 'utf8');
const floors = [...progress.matchAll(/Benchmark floor:\s*([\d.]+)\s*%/g)];
if (!floors.length) fail('no "Benchmark floor: NN.NN%" line in docs/progress.md');
const floor = Number(floors[floors.length - 1][1]) / 100;

step('typecheck', 'npm run typecheck');
step('all vitest tests', 'npx vitest run');

for (const f of ['8b1f94d1.pdf', 'd4fedb23.pdf']) if (!existsSync(join(PDFS, f))) fail(`soil PDF missing: ${join(PDFS, f)}`);
step('soil PDF test', 'npx vitest run tests/soil-pdf.test.ts', { SOIL_PDFS: PDFS });

const out = join(mkdtempSync(join(process.env.ERP_TEST_TEMP || 'F:/erp-test-temp', 'bench-')), 'share.json');
step('benchmark', 'npx vitest run tests/estimate-benchmark.test.ts', { BENCHMARK_OUT: out });
if (!existsSync(out)) fail('the benchmark did not write its share');
const { inside, checks, share } = JSON.parse(readFileSync(out, 'utf8'));
console.log(`benchmark: ${inside} of ${checks} = ${(share * 100).toFixed(2)}% (floor ${(floor * 100).toFixed(2)}%)`);
// The floor is written to two decimals (530 of 615 = 86.178…% is written 86.18%), so the share is compared the same way.
if (Math.round(share * 10000) < Math.round(floor * 10000)) fail(`benchmark ${(share * 100).toFixed(2)}% is below the floor ${(floor * 100).toFixed(2)}%`);

step('build', 'npm run build');
console.log('\nverify PASSED');
