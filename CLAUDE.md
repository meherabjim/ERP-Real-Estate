# Standing rules

- After any change, run npm run verify. If it fails, fix and re-run. Commit and push to the current branch only when verify passes. Never loosen a tolerance or lower the benchmark floor to make it pass.
- Working rule (owner, 20 Dec 2026): fix small problems yourself without stopping: typos, type errors, your own bugs,
  and tests whose expected numbers change only because of a rule the owner already decided (update them with a dated
  comment). Stop and ask only to change ranges, the benchmark floor, safety factors or engineering defaults, to delete
  data, to run a migration on a live database, or to push.
- Quantities are the main output; the admin sets real rates later (owner, 20 Dec 2026). In the benchmark and the
  sanity grid the per-sq-ft cost range is a reported warning only: it never fails verify or the 85% rule. The quantity
  checks (steel, cement, bricks, chips) stay strict, and the benchmark share and its floor count quantities only.

`npm run verify` (scripts/verify.mjs) runs, in order: typecheck, all vitest tests, the save-and-reopen test
(tests/save-reopen.test.ts: every foundation case saved through the real server and opened with the same total), the soil PDF test (PDFs in
SOIL_PDFS, default F:/erp-test-temp/soil-pdfs; missing PDFs fail the run), the benchmark (its share of quantity checks
must be at least the "Benchmark floor" in docs/progress.md; cost is reported apart), the sanity grid
(tests/sanity.test.ts, SANITY=1: tiny rooms, normal buildings and very large towers against the rules in
docs/progress.md; cost ranges are warnings), and npm run build. It stops at the first failure.
