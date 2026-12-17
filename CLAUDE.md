# Standing rules

- After any change, run npm run verify. If it fails, fix and re-run. Commit and push to the current branch only when verify passes. Never loosen a tolerance or lower the benchmark floor to make it pass.

`npm run verify` (scripts/verify.mjs) runs, in order: typecheck, all vitest tests, the soil PDF test (PDFs in
SOIL_PDFS, default F:/erp-test-temp/soil-pdfs; missing PDFs fail the run), the benchmark (its share must be at least
the "Benchmark floor" in docs/progress.md), and npm run build. It stops at the first failure.
