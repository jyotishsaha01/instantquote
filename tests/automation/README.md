# InstantQuote QA Automation Framework

Playwright Test (TypeScript) framework under `tests/automation/` aligned to `resources/qa/InstantQuote_Phase_2_Test_Traceability_and_Manual_Cases.xlsx`.

## Prerequisites

1. Install dependencies:
   ```bash
   npm ci
   ```
2. Start the isolated local Supabase and Mailpit stack (writes ignored `.env.local`):
   ```bash
   npm run backend:start
   ```
3. Build the Next.js app once (optional; `webServer` uses `next start` if `.next/BUILD_ID` exists or `next dev` otherwise):
   ```bash
   npm run build -- --webpack
   ```

## Execution Commands

- `npm run qa:smoke` — Run tagged Phase 2 smoke tests (`@smoke`)
- `npm run qa:phase2` — Run all Phase 2 automated specs (`@phase2`)
- `npm run qa:ui` — Run UI specifications (`tests/automation/specs/ui/`)
- `npm run qa:api` — Run API specifications (`tests/automation/specs/api/`)
- `npm run qa:security` — Run security-tagged specifications (`@security`)
- `npm run qa:regression` — Run regression-tagged specifications (`@regression`)
- `npm run qa:failed` — Rerun only failed tests from the last run (`--last-failed`)
- `npm run qa:report` — Open the HTML report in `reports/html/`
- `npm run qa:dashboard` — Generate consolidated self-contained `reports/dashboard.html` from available run evidence
- `npm run qa:dashboard:open` — Open `reports/dashboard.html` locally
- `npm run qa:pipeline` — Execute unit, integration/database, and Playwright suites and generate `reports/dashboard.html` (preserving nonzero exit on failures)
- `npm run qa:all` — Run existing unit tests (`npm test`), integration tests (`npm run test:integration`), and `npm run qa:phase2`

## Configuration & Isolation

- Default base URL: `http://127.0.0.1:3016` (override with `PW_BASE_URL`; set `PW_REUSE_SERVER=1` only against an explicitly verified local test server).
- Reports generated in ignored `reports/`: `html/`, `results.json`, `junit.xml`, `failed-tests.json`, and `failed-tests.csv`.
- Traceability matrix: `tests/automation/traceability/coverage-matrix.json`.
