import { spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { basename, relative, resolve } from "node:path";

const repoRoot = resolve(import.meta.dirname, "../../..");

const BATCHES = [
  { key: "pricing", script: "tests/automation/phase3/batch2-pricing.mjs", result: "reports/phase3/batch2-pricing-results.json" },
  { key: "fields", script: "tests/automation/phase3/batch3-fields.mjs", result: "reports/phase3/batch3-fields-results.json" },
  { key: "templates", script: "tests/automation/phase3/batch4-templates.mjs", result: "reports/phase3/batch4-templates-results.json" },
  { key: "regional", script: "tests/automation/phase3/batch5-regional.mjs", result: "reports/phase3/batch5-regional-results.json" },
  { key: "entitlements", script: "tests/automation/phase3/batch6-entitlements.mjs", result: "reports/phase3/batch6-entitlements-results.json" },
  { key: "security", script: "tests/automation/phase3/batch7-security.mjs", result: "reports/phase3/batch7-security-results.json" },
  { key: "e2e", script: "tests/automation/phase3/batch8-10-e2e.mjs", result: "reports/phase3/batch8-10-e2e-results.json" },
  { key: "release", script: "tests/automation/phase3/batch11-release.mjs", result: "reports/phase3/batch11-release-results.json" },
];

function parseArgs() {
  const args = process.argv.slice(2);
  let batch = process.env.QA_PHASE3_BATCH || "all";
  const smoke = args.includes("--smoke");
  const headed = args.includes("--headed") || process.env.QA_HEADED === "1";
  let slowMo = process.env.QA_SLOW_MO || "";
  let browser = process.env.QA_BROWSER || "";
  for (const a of args) {
    if (a.startsWith("--batch=")) batch = a.slice("--batch=".length);
    else if (a.startsWith("--slow-mo=")) slowMo = a.slice("--slow-mo=".length);
    else if (a.startsWith("--browser=")) browser = a.slice("--browser=".length);
  }
  if (smoke && batch === "all") batch = "pricing,security,release";
  return { batch, smoke, headed, slowMo, browser };
}

function main() {
  const { batch, headed, slowMo, browser } = parseArgs();
  const wanted = batch === "all" ? BATCHES.map((b) => b.key) : batch.split(",").map((s) => s.trim());
  const selected = BATCHES.filter((b) => wanted.includes(b.key));
  if (selected.length === 0 || wanted.some((key) => !BATCHES.some((item) => item.key === key))) {
    console.error(`Unknown Phase 3 batch selection: ${batch}`);
    process.exit(2);
  }

  if (process.env.QA_DISCOVERY_ONLY === "1" || process.env.INSTANTQUOTE_ENV === "production") {
    throw new Error("Phase 3 execution requires an isolated application environment.");
  }
  const runsDir = resolve(repoRoot, "reports/runs");
  mkdirSync(runsDir, { recursive: true });
  const artifacts = mkdtempSync(resolve(runsDir, "phase3-"));
  mkdirSync(resolve(artifacts, "evidence"));
  console.log(`Phase 3 evidence directory: ${artifacts}`);
  let total = 0, pass = 0, fail = 0, blocked = 0, deferred = 0;
  const defects = [];
  const batchSummaries = [];
  let executionError = false;
  const childEnv = {
    ...process.env,
    QA_PHASE3_ARTIFACTS: artifacts,
    ...(headed ? { QA_HEADED: "1" } : {}),
    ...(slowMo ? { QA_SLOW_MO: slowMo } : {}),
    ...(browser ? { QA_BROWSER: browser } : {}),
  };

  for (const item of selected) {
    const started = Date.now();
    const progress = (status) => console.log(`QA progress phase3=${item.key} ${status} seconds=${Math.floor((Date.now() - started) / 1000)}`);
    progress("started");
    const resultPath = resolve(artifacts, basename(item.result));
    const logPath = resolve(artifacts, `${item.key}.log`);
    const log = openSync(logPath, "wx", 0o600);
    let res;
    try {
      res = spawnSync(
        process.execPath,
        ["--disable-warning=ExperimentalWarning", "--experimental-strip-types", "--conditions=react-server", item.script],
        { cwd: repoRoot, env: childEnv, stdio: ["ignore", log, log] },
      );
    } finally {
      closeSync(log);
    }
    const durationMs = Date.now() - started;
    const batchEvidence = { batch: item.key, log: relative(repoRoot, logPath), durationMs };
    if (!existsSync(resultPath)) {
      executionError = true;
      batchSummaries.push({ ...batchEvidence, status: res.status === 0 ? "missing-result" : "error", exitCode: res.status ?? 1 });
      progress("failed");
      console.error(`Batch did not produce a case report. See ${batchEvidence.log}.`);
      continue;
    }
    let data;
    try {
      data = JSON.parse(readFileSync(resultPath, "utf8"));
      if (!Array.isArray(data.cases) || !data.cases.length ||
          (childEnv.QA_APP_COMMIT && data.commit !== childEnv.QA_APP_COMMIT)) {
        throw new Error("Empty or mismatched case report.");
      }
    } catch (error) {
      executionError = true;
      batchSummaries.push({ ...batchEvidence, status: "invalid-result", reason: error.message });
      progress("failed");
      continue;
    }
    if (res.status !== 0) executionError = true;
    const s = data.summary || {
      total: data.cases?.length ?? 0,
      pass: (data.cases || []).filter((c) => c.status === "Pass").length,
      fail: (data.cases || []).filter((c) => c.status === "Fail").length,
      blocked: (data.cases || []).filter((c) => c.status === "Blocked").length,
      deferred: (data.cases || []).filter((c) => c.status === "Deferred").length,
    };
    total += s.total || 0;
    pass += s.pass || 0;
    fail += s.fail || 0;
    blocked += s.blocked || 0;
    deferred += s.deferred || 0;
    const batchDefects = Array.isArray(data.defects) ? data.defects.length : 0;
    if (Array.isArray(data.defects)) defects.push(...data.defects);
    const status = res.status !== 0 || s.fail || s.searchFailCount || batchDefects ? "failed" : "passed";
    batchSummaries.push({ ...batchEvidence, ...s, status });
    progress(status);
  }

  const summary = {
    artifacts: relative(repoRoot, artifacts),
    generatedAt: new Date().toISOString(),
    runId: process.env.QA_RUN_ID ?? null,
    appCommit: process.env.QA_APP_COMMIT ?? null,
    selectedBatches: selected.map((b) => b.key),
    totals: { total, pass, fail, blocked, deferred },
    defects,
    batches: batchSummaries,
  };
  const json = JSON.stringify(summary, null, 2) + "\n";
  writeFileSync(resolve(artifacts, "phase3-results.json"), json);
  writeFileSync(resolve(repoRoot, "reports/phase3-results.json"), json);

  console.log(`\nPhase 3 Consolidated Summary: total=${total}, pass=${pass}, fail=${fail}, blocked=${blocked}, deferred=${deferred}, defects=${defects.length}`);
  if (executionError || pass === 0 || fail > 0 || defects.length > 0) {
    process.exitCode = 1;
  }
}

main();
