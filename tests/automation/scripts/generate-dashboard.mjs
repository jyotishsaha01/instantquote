import { approvedBrowserExclusion } from "./ci-policy.mjs";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { collectSensitiveSecrets, redactSensitive } from "../reporters/redact.ts";
import { analyzeIntegrationDatabaseCoverage } from "./analyze-integration-db.mjs";
import { reconcilePlaywrightEvidence } from "./playwright-evidence.mjs";

const CORE_TEST_CATEGORIES = new Set([
  "Positive",
  "Negative",
  "Boundary",
  "Security",
  "Concurrency",
]);

const PHASE3_STAGES = [
  { stage: "3.1", label: "3.1 Universal pricing engine" },
  { stage: "3.2", label: "3.2 Pricing capability library" },
  { stage: "3.3", label: "3.3 No-code form fields" },
  { stage: "3.4", label: "3.4 Dynamic quotation builder" },
  { stage: "3.5", label: "3.5 Conditional logic and dependencies" },
  { stage: "3.6", label: "3.6 Industry-specific pricing defaults" },
  { stage: "3.7", label: "3.7 Configurable pricing capabilities" },
  { stage: "3.8", label: "3.8 Official template configuration" },
  { stage: "3.8.1", label: "3.8.1 Additional industry expansion" },
  { stage: "3.9", label: "3.9 Private templates and intelligent search" },
  { stage: "3.10", label: "3.10 Reusable services and packages" },
  { stage: "3.11", label: "3.11 Real-time live preview" },
  { stage: "3.12", label: "3.12 Pricing Testing Studio" },
  { stage: "3.13", label: "3.13 Autosave, recovery and conflict protection" },
  { stage: "3.14", label: "3.14 Publishing, version management and restoration" },
  { stage: "3.15", label: "3.15 Founder Product Management Studio" },
  { stage: "3.16", label: "3.16 Integrated testing and release quality" },
];

const PHASE3_STAGE_LABEL_MAP = new Map(PHASE3_STAGES.map((s) => [s.stage, s.label]));

const PHASE3_BATCH_DEFS = [
  { key: "pricing", label: "Batch 2 — Pricing Engine & Capabilities", file: "batch2-pricing-results.json", sheet: "Pricing cases" },
  { key: "fields", label: "Batch 3 — Form Fields & Validation", file: "batch3-fields-results.json", sheet: "Field cases" },
  { key: "templates", label: "Batch 4 — Official Templates (70)", file: "batch4-templates-results.json", sheet: "Template cases" },
  { key: "regional", label: "Batch 5 — Regional Config & Search", file: "batch5-regional-results.json", sheet: "Regional cases" },
  { key: "entitlements", label: "Batch 6 — Subscriptions & Entitlements", file: "batch6-entitlements-results.json", sheet: "Entitlement cases" },
  { key: "security", label: "Batch 7 — Security & Isolation", file: "batch7-security-results.json", sheet: "Security cases" },
  { key: "e2e", label: "Batch 8–10 — E2E & Manual Journeys", file: "batch8-10-e2e-results.json", sheet: "E2E and manual" },
  { key: "release", label: "Batch 11 — Release, Compat & A11y", file: "batch11-release-results.json", sheet: "Release and quality" },
];

const PHASE3_SHEET_TO_BATCH = new Map(PHASE3_BATCH_DEFS.map((b) => [b.sheet, b.key]));

function resolveRepoRoot() {
  return resolve(import.meta.dirname, "../../..");
}

function readJsonIfExists(filePath) {
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function gitInfo(repoRoot, args, fallback = "unknown") {
  try {
    return (
      execFileSync("git", args, {
        cwd: repoRoot,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim() || fallback
    );
  } catch {
    return fallback;
  }
}

function safeNum(value, fallback = 0) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function computePassRate(passed, flaky, executed) {
  if (!Number.isFinite(executed) || executed <= 0) return null;
  return Number((((safeNum(passed) + safeNum(flaky)) / executed) * 100).toFixed(1));
}

function compareDottedVersion(a, b) {
  const pa = String(a || "").split(".").map((n) => Number.parseInt(n, 10));
  const pb = String(b || "").split(".").map((n) => Number.parseInt(n, 10));
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const va = Number.isFinite(pa[i]) ? pa[i] : 0;
    const vb = Number.isFinite(pb[i]) ? pb[i] : 0;
    if (va !== vb) return va - vb;
  }
  return String(a).localeCompare(String(b));
}

function moduleLabelForRequirement(requirementId, stage = null) {
  if (stage && PHASE3_STAGE_LABEL_MAP.has(String(stage))) {
    return PHASE3_STAGE_LABEL_MAP.get(String(stage));
  }
  const prefix = String(requirementId || "").split("-")[0];
  const labels = {
    F21: "2.1 Application Foundation",
    F22: "2.2 Backend & Database",
    F23: "2.3 Authentication & Accounts",
    F24: "2.4 Workspaces & Switching",
    F25: "2.5 Team & Permissions",
    F26: "2.6 Multi-tenant Isolation",
    F27: "2.7 Profile & Branding",
    F28: "2.8 Dashboard & Onboarding",
    F29: "2.9 Persistence & Pricing",
    T01: "2.10 Closure Gates (T01–T09)",
    T02: "2.10 Closure Gates (T01–T09)",
    T03: "2.10 Closure Gates (T01–T09)",
    T04: "2.10 Closure Gates (T01–T09)",
    T05: "2.10 Closure Gates (T01–T09)",
    T06: "2.10 Closure Gates (T01–T09)",
    T07: "2.10 Closure Gates (T01–T09)",
    T08: "2.10 Closure Gates (T01–T09)",
    T09: "2.10 Closure Gates (T01–T09)",
  };
  if (labels[prefix]) return labels[prefix];
  if (stage) return `Stage ${stage}`;
  return `Module ${prefix || "General"}`;
}

function testingCategoryOf(testType, sheet = null) {
  if (CORE_TEST_CATEGORIES.has(testType)) return testType;
  const raw = `${testType || ""} ${sheet || ""}`.toLowerCase();
  if (raw.includes("security") || raw.includes("isolation") || raw.includes("rls") || raw.includes("auth")) return "Security";
  if (raw.includes("boundary") || raw.includes("limit") || raw.includes("n-1") || raw.includes("n+1")) return "Boundary";
  if (raw.includes("negative") || raw.includes("invalid") || raw.includes("error")) return "Negative";
  if (raw.includes("concurren") || raw.includes("conflict") || raw.includes("stale")) return "Concurrency";
  if (raw.includes("positive") || raw.includes("functional") || raw.includes("financial") || raw.includes("pricing")) return "Positive";
  return "Other";
}

function normalizeExecutionStatus(rawStatus) {
  const s = String(rawStatus || "").trim().toLowerCase();
  if (s === "pass" || s === "passed") return "passed";
  if (s === "fail" || s === "failed" || s === "error") return "failed";
  if (s === "blocked") return "blocked";
  if (s === "deferred") return "deferred";
  if (s === "skipped") return "skipped";
  if (s === "flaky") return "flaky";
  if (s === "interrupted") return "interrupted";
  return "not-executed";
}

function normalizePhase3CoverageStatus(executionMode, batchStatus = null) {
  const mode = String(executionMode || "").toLowerCase();
  if (batchStatus === "blocked") return "Manual / Env Blocked";
  if (batchStatus === "deferred") return "Deferred";
  if (mode.includes("manual real") || mode.includes("manual assistive") || mode === "manual") return "Manual only";
  if (mode.includes("manual") && (mode.includes("automation") || mode.includes("api") || mode.includes("ui") || mode.includes("browser") || mode.includes("scanner") || mode.includes("unit"))) {
    return "Automated";
  }
  if (mode.includes("automation") || mode.includes("instrumentation")) return "Automated";
  if (mode.includes("review")) return "Partially automated";
  return "Automated";
}

function expandRequirementIds(raw) {
  if (!raw) return [];
  const out = [];
  for (const token of String(raw).split(/[,;\n]+/)) {
    const t = token.trim();
    if (!t) continue;
    const m = t.match(/^(F\d+)-(\d+)[–-](?:F\d+-)?(\d+)$/);
    if (m) {
      const prefix = m[1];
      const a = Number.parseInt(m[2], 10);
      const b = Number.parseInt(m[3], 10);
      const width = m[2].length;
      for (let n = a; n <= b; n += 1) {
        out.push(`${prefix}-${String(n).padStart(width, "0")}`);
      }
    } else {
      out.push(t);
    }
  }
  return out;
}

function collectPlaywrightLeafTests(pwResults) {
  if (!pwResults?.suites) return [];
  const collected = [];

  function walkSuite(suite) {
    for (const spec of suite.specs ?? []) {
      const file = (spec.file ?? suite.file ?? "").replaceAll("\\", "/");
      const line = spec.line ?? null;
      const layer = file.startsWith("api/") ? "api" : "ui";
      for (const testEntry of spec.tests ?? []) {
        const results = testEntry.results ?? [];
        const latest = results[results.length - 1];
        const annotations = [...(testEntry.annotations ?? []), ...(latest?.annotations ?? [])];
        const blockedNote = annotations.find((a) => a.type === "blocked")?.description;
        const tcAnnotation = annotations.find((a) => a.type === "testCaseId")?.description ?? "";
        const testCaseIds = tcAnnotation
          ? tcAnnotation.split(",").map((id) => id.trim()).filter(Boolean)
          : [...(spec.title.match(/TC-[A-Z0-9.-]+/gu) ?? [])];

        let status = "not-executed";
        if (testEntry.status === "flaky") status = "flaky";
        else if (latest?.status === "interrupted") status = "interrupted";
        else if (testEntry.status === "unexpected" || ["failed", "timedOut"].includes(latest?.status)) {
          status = "failed";
        } else if (blockedNote && latest) status = "blocked";
        else if (latest?.status === "skipped" || testEntry.expectedStatus === "skipped") status = "skipped";
        else if (latest?.status === "passed") status = "passed";

        collected.push({
          title: spec.title,
          file: `tests/automation/specs/${file}`,
          line,
          layer,
          status,
          durationMs: Math.round(latest?.duration ?? 0),
          testCaseIds,
          tags: spec.tags ?? [],
        });
      }
    }
    for (const child of suite.suites ?? []) {
      walkSuite(child);
    }
  }

  for (const rootSuite of pwResults.suites) {
    walkSuite(rootSuite);
  }
  return collected;
}

function combineCaseExecutionStatus(statuses) {
  if (!statuses.length) return "not-executed";
  if (statuses.includes("failed")) return "failed";
  if (statuses.includes("interrupted")) return "interrupted";
  if (statuses.includes("blocked")) return "blocked";
  if (statuses.includes("flaky")) return "flaky";
  if (statuses.includes("passed")) return "passed";
  if (statuses.includes("deferred")) return "deferred";
  if (statuses.includes("skipped")) return "skipped";
  return "not-executed";
}

function buildBucketStats(items, getKey, getStatus, getAutomatedFlag, sortComparator = null) {
  const map = new Map();
  for (const item of items) {
    const key = getKey(item);
    if (!map.has(key)) {
      map.set(key, {
        name: key,
        total: 0,
        automated: 0,
        passed: 0,
        failed: 0,
        skipped: 0,
        blocked: 0,
        deferred: 0,
        flaky: 0,
        interrupted: 0,
        notExecuted: 0,
      });
    }
    const bucket = map.get(key);
    bucket.total += 1;
    if (getAutomatedFlag(item)) bucket.automated += 1;
    const status = getStatus(item);
    if (status === "passed") bucket.passed += 1;
    else if (status === "failed") bucket.failed += 1;
    else if (status === "skipped") bucket.skipped += 1;
    else if (status === "blocked") bucket.blocked += 1;
    else if (status === "deferred") bucket.deferred += 1;
    else if (status === "flaky") bucket.flaky += 1;
    else if (status === "interrupted") bucket.interrupted += 1;
    else bucket.notExecuted += 1;
  }
  const rows = [...map.values()].map((bucket) => {
    const executed = bucket.passed + bucket.failed + bucket.flaky + bucket.interrupted;
    const passRate = computePassRate(bucket.passed, bucket.flaky, executed);
    const coverageRate = bucket.total > 0 ? Number(((bucket.automated / bucket.total) * 100).toFixed(1)) : 0;
    return { ...bucket, executed, passRate, coverageRate };
  });
  if (sortComparator) rows.sort(sortComparator);
  return rows;
}

function summarizeLayerTests(tests, suiteRecord) {
  const passed = tests.filter((t) => t.status === "passed").length;
  const failed = tests.filter((t) => t.status === "failed").length;
  const skipped = tests.filter((t) => t.status === "skipped").length;
  const flaky = tests.filter((t) => t.status === "flaky").length;
  const blocked = tests.filter((t) => t.status === "blocked").length;
  const deferred = tests.filter((t) => t.status === "deferred").length;
  const interrupted = tests.filter((t) => t.status === "interrupted").length;
  const total = tests.length;
  const executed = passed + failed + flaky + interrupted;
  const durationMs = tests.reduce((sum, t) => sum + safeNum(t.durationMs, 0), 0);
  let suiteStatus =
    suiteRecord?.status ?? (total > 0 ? (failed > 0 || interrupted > 0 ? "failed" : "passed") : "not-run");
  if (suiteStatus === "passed" && (failed > 0 || interrupted > 0)) suiteStatus = "failed";
  const passRate = computePassRate(passed, flaky, executed);
  return {
    suiteStatus,
    total,
    passed,
    failed,
    skipped,
    flaky,
    blocked,
    deferred,
    interrupted,
    executed,
    durationMs,
    passRate,
  };
}

function resolveSupplementalMeta(sc) {
  const cid = String(sc.caseId || "");
  if (cid.startsWith("P3-SRCH-")) {
    return {
      stage: "3.9",
      requirementId: "F38-45, F38-46, F38-47, F38-48, F38-49",
      scenarioId: "Intelligent template search",
      testType: "Search / Functional",
      testingCategory: "Positive",
      executionLayer: "API + browser",
      scopeGate: "Core",
    };
  }
  if (cid.startsWith("P3-CB-")) {
    return {
      stage: "3.16",
      requirementId: "F38-40, F316-15, F316-16",
      scenarioId: "Cross-browser engine smoke",
      testType: "Cross-browser compatibility",
      testingCategory: "Other",
      executionLayer: "Playwright Chromium / Firefox / WebKit",
      scopeGate: "Release gate",
    };
  }
  if (cid === "P3-REL-PERF") {
    return {
      stage: "3.1",
      requirementId: "F31-11",
      scenarioId: "Live preview interactive DOM latency",
      testType: "Performance / instrumentation",
      testingCategory: "Other",
      executionLayer: "Chromium browser",
      scopeGate: "Core",
    };
  }
  if (cid === "P3-REL-EMBED") {
    return {
      stage: "3.8",
      requirementId: "F38-31, F38-41, F381-32",
      scenarioId: "Embed responsive & accessible DOM verification",
      testType: "Accessibility / Responsive",
      testingCategory: "Other",
      executionLayer: "Chromium browser",
      scopeGate: "Core",
    };
  }
  if (cid === "P3-REL-BUILDER") {
    return {
      stage: "3.3",
      requirementId: "F31-23, F31-24, F32-07, F32-08, F33-05, F33-17, F33-29",
      scenarioId: "Builder progressive disclosure & field controls",
      testType: "UI / Functional",
      testingCategory: "Positive",
      executionLayer: "Chromium browser",
      scopeGate: "Core",
    };
  }
  if (cid === "P3-GOV-STATUS") {
    return {
      stage: "3.8.1",
      requirementId: "F381-49, F316-29",
      scenarioId: "STATUS.md and test evidence verification",
      testType: "Governance / Review",
      testingCategory: "Other",
      executionLayer: "Automated review",
      scopeGate: "Release gate",
    };
  }
  return {
    stage: "3.16",
    requirementId: sc.batchKey || "Phase 3",
    scenarioId: sc.sheet || "Supplemental verification",
    testType: "Functional",
    testingCategory: "Positive",
    executionLayer: "Automated",
    scopeGate: "Core",
  };
}

function summarizePhase3Results({ repoRoot, reportsDir, pipelineSummary, phase3Results, runnerEvidence }) {
  const phase3Dir = resolve(reportsDir, "phase3");
  const manifest = readJsonIfExists(resolve(phase3Dir, "manifest.json"));
  const evidenceMap = readJsonIfExists(resolve(repoRoot, "tests/automation/traceability/phase3-requirement-evidence-map.json")) ?? {
    requirementMappings: {},
    externalAcceptanceGates: {},
  };
  const phase3SuiteRecord = pipelineSummary?.suites?.phase3 ?? null;
  const phase3ExplicitlyNotRun = ["not-run", "blocked"].includes(phase3SuiteRecord?.status);

  // Determine which batches actually executed in this run to avoid mixing stale batch JSON files.
  let activeBatchKeys = null;
  if (phase3ExplicitlyNotRun) {
    activeBatchKeys = new Set();
  } else if (Array.isArray(phase3Results?.selectedBatches)) {
    activeBatchKeys = new Set(phase3Results.selectedBatches);
  } else if (!pipelineSummary?.qaCommit && phase3SuiteRecord && phase3SuiteRecord.status !== "not-run") {
    activeBatchKeys = new Set(PHASE3_BATCH_DEFS.map((b) => b.key));
  } else if (!pipelineSummary) {
    // Standalone invocation on saved artifacts
    activeBatchKeys = new Set(PHASE3_BATCH_DEFS.map((b) => b.key));
  } else {
    activeBatchKeys = new Set();
  }

  const evidenceDirectory = phase3Results?.artifacts ?? "reports/phase3";
  const batches = [];
  const executedCaseMap = new Map();
  const supplementalCases = [];
  const collectedDefects = [];
  let totalParameterizedVariations = 0;

  const manifestCaseIds = new Set((manifest?.cases ?? []).map((c) => c.caseId));

  for (const def of PHASE3_BATCH_DEFS) {
    const filePath = resolve(repoRoot, evidenceDirectory, def.file);
    const shouldLoad = activeBatchKeys.has(def.key) && existsSync(filePath);
    const batchData = shouldLoad ? readJsonIfExists(filePath) : null;
    const batchCases = Array.isArray(batchData?.cases) ? batchData.cases : [];
    const variations = Array.isArray(batchData?.executionDetails) ? batchData.executionDetails.length : 0;
    totalParameterizedVariations += variations;

    let pass = 0;
    let fail = 0;
    let blocked = 0;
    let deferred = 0;
    let skipped = 0;
    let notRun = 0;

    if (batchData) {
      for (const c of batchCases) {
        const st = normalizeExecutionStatus(c.status);
        if (st === "passed") pass += 1;
        else if (st === "failed" || st === "interrupted") fail += 1;
        else if (st === "blocked") blocked += 1;
        else if (st === "deferred") deferred += 1;
        else if (st === "skipped") skipped += 1;
        else notRun += 1;

        executedCaseMap.set(c.caseId, {
          ...c,
          normalizedStatus: st,
          batchKey: def.key,
          batchFile: `${evidenceDirectory}/${def.file}`,
        });

        if (!manifestCaseIds.has(c.caseId)) {
          supplementalCases.push({
            ...c,
            normalizedStatus: st,
            batchKey: def.key,
            batchFile: `${evidenceDirectory}/${def.file}`,
            sheet: def.sheet,
          });
        }
      }
      if (Array.isArray(batchData.defects)) {
        for (const d of batchData.defects) {
          collectedDefects.push({ ...d, batchKey: def.key });
        }
      }
    }

    const total = batchData ? batchCases.length : 0;
    const executed = pass + fail;
    const passRate = computePassRate(pass, 0, executed);
    const searchFailCount = safeNum(batchData?.summary?.searchFailCount, 0);
    const orchestratorBatch = phase3Results?.batches?.find((b) => b.batch === def.key);

    let batchStatus = "not-run";
    if (orchestratorBatch?.status) {
      batchStatus = orchestratorBatch.status;
    } else if (batchData) {
      batchStatus = fail > 0 || searchFailCount > 0 || (batchData.defects?.length ?? 0) > 0 ? "failed" : "passed";
    }

    batches.push({
      key: def.key,
      label: def.label,
      sheet: def.sheet,
      status: batchStatus,
      total,
      pass,
      fail,
      blocked,
      deferred,
      skipped,
      notRun,
      executed,
      variations,
      passRate,
      searchChecks: batchData?.summary?.searchChecks ?? [],
      searchFailCount,
      defectsCount: Array.isArray(batchData?.defects) ? batchData.defects.length : 0,
      commit: batchData?.commit ?? null,
      href: `./${evidenceDirectory.replace(/^reports\//, "")}/${def.file}`,
      exists: existsSync(filePath),
    });
  }

  // Merge any defects from phase3Results if batch files didn't duplicate them
  const defectKeys = new Set(collectedDefects.map((d) => `${d.defectId || ""}:${d.caseIds || ""}:${d.title || ""}`));
  for (const d of phase3Results?.defects ?? []) {
    const k = `${d.defectId || ""}:${d.caseIds || ""}:${d.title || ""}`;
    if (!defectKeys.has(k)) {
      collectedDefects.push(d);
      defectKeys.add(k);
    }
  }

  // Build normalized Phase 3 granular cases (1,092 original + 9 supplemental = 1,101) & requirement checks (654)
  const manifestEntries = manifest?.cases ?? [];
  const granularManifest = manifestEntries.filter((c) => c.sheet !== "Requirement checks");
  const requirementManifest = manifestEntries.filter((c) => c.sheet === "Requirement checks");

  const reqLinks = new Map();
  const phase3GranularCases = [];

  for (const m of granularManifest) {
    const exec = executedCaseMap.get(m.caseId);
    const executionStatus = exec ? exec.normalizedStatus : "not-executed";
    const batchKey = exec?.batchKey ?? PHASE3_SHEET_TO_BATCH.get(m.sheet) ?? "phase3";
    const stage = String(m.stage || "");
    const moduleName = moduleLabelForRequirement(m.requirementIds, stage);
    const coverageStatus = normalizePhase3CoverageStatus(m.executionMode, executionStatus);
    const testingCategory = testingCategoryOf(m.testType, m.sheet);

    const record = {
      phase: "3 (Granular)",
      packType: "phase3-granular",
      stage,
      sheet: m.sheet,
      requirementId: m.requirementIds || stage,
      scenarioId: m.feature || m.sheet,
      testCaseId: m.caseId,
      title: m.scenario,
      scopeGate: m.sheet === "Release and quality" ? "Release gate" : "Core",
      priority: m.priority || "P1",
      testType: m.testType || "Functional",
      testingCategory,
      coverageStatus,
      isAutomated: coverageStatus === "Automated" || coverageStatus === "Partially automated",
      executionLayer: m.executionMode || "Phase 3 Batch",
      automationReferences: [exec?.evidence || exec?.batchFile || `tests/automation/phase3 (${batchKey})`],
      notes: exec?.actualResult || "",
      defectId: exec?.defectId || "",
      moduleName,
      executionStatus,
    };
    phase3GranularCases.push(record);

    for (const rid of expandRequirementIds(m.requirementIds)) {
      if (!reqLinks.has(rid)) reqLinks.set(rid, []);
      reqLinks.get(rid).push(record);
    }
  }

  // Add supplemental cases (e.g. P3-SRCH-001..009, P3-CB-*, P3-REL-*, P3-GOV-STATUS)
  const supplementalById = new Map();
  for (const sc of supplementalCases) {
    const meta = resolveSupplementalMeta(sc);
    const record = {
      phase: "3 (Granular)",
      packType: "phase3-supplemental",
      stage: meta.stage,
      sheet: `${sc.sheet} (Supplemental)`,
      requirementId: meta.requirementId,
      scenarioId: meta.scenarioId,
      testCaseId: sc.caseId,
      title: sc.actualResult || sc.caseId,
      scopeGate: meta.scopeGate,
      priority: "P1",
      testType: meta.testType,
      testingCategory: meta.testingCategory,
      coverageStatus: sc.normalizedStatus === "blocked" ? "Manual / Env Blocked" : "Automated",
      isAutomated: sc.normalizedStatus !== "blocked",
      executionLayer: meta.executionLayer,
      automationReferences: [sc.evidence || sc.batchFile],
      notes: sc.actualResult || "",
      defectId: sc.defectId || "",
      moduleName: moduleLabelForRequirement(meta.requirementId.split(",")[0].trim(), meta.stage),
      executionStatus: sc.normalizedStatus,
    };
    phase3GranularCases.push(record);
    supplementalById.set(sc.caseId, record);
    for (const rid of expandRequirementIds(meta.requirementId)) {
      if (!reqLinks.has(rid)) reqLinks.set(rid, []);
      if (!reqLinks.get(rid).some((x) => x.testCaseId === record.testCaseId)) {
        reqLinks.get(rid).push(record);
      }
    }
  }

  function resolveRefStatuses(ref) {
    if (ref.endsWith(".test.ts")) return runnerEvidence.unitByFile.get(ref) ?? [];
    if (ref.includes(".integration.mjs#")) {
      const target = ref.split("#").slice(1).join("#");
      const exact = runnerEvidence.intByName.get(target);
      if (exact) return [exact];
      return runnerEvidence.intBySuiteName.get(target) ?? [];
    }
    if (ref.endsWith(".spec.ts")) return runnerEvidence.pwByFile.get(ref) ?? [];
    return [];
  }

  // Reconcile all 654 requirement checks dynamically from actual executed evidence (ZERO stage fallback)
  const reqVerdictCounts = {
    "VERIFIED WORKING": 0,
    PARTIAL: 0,
    MISSING: 0,
    BLOCKED: 0,
    DEFERRED: 0,
    UNVERIFIED: 0,
  };
  const phase3RequirementCases = [];

  for (const req of requirementManifest) {
    const stage = String(req.stage || "");
    const rid = String(req.requirementIds || req.caseId).trim();
    const mapping = evidenceMap.requirementMappings?.[rid] ?? {};
    const extGate = evidenceMap.externalAcceptanceGates?.[rid] ?? null;

    const allLinks = [...(reqLinks.get(rid) ?? [])];
    const seenIds = new Set(allLinks.map((l) => l.testCaseId));
    for (const cid of mapping.cases ?? []) {
      if (seenIds.has(cid)) continue;
      if (supplementalById.has(cid)) {
        allLinks.push(supplementalById.get(cid));
        seenIds.add(cid);
      } else if (executedCaseMap.has(cid)) {
        const exec = executedCaseMap.get(cid);
        allLinks.push({
          testCaseId: cid,
          executionStatus: exec.normalizedStatus,
          notes: exec.actualResult || "",
          defectId: exec.defectId || "",
        });
        seenIds.add(cid);
      } else if (runnerEvidence.pwByCaseId.has(cid)) {
        const st = combineCaseExecutionStatus(runnerEvidence.pwByCaseId.get(cid));
        allLinks.push({ testCaseId: cid, executionStatus: st, notes: `Playwright (${st})`, defectId: "" });
        seenIds.add(cid);
      }
    }

    let refPasses = 0;
    let refFails = 0;
    const refNames = [];
    for (const ref of mapping.refs ?? []) {
      const sts = resolveRefStatuses(ref);
      if (!sts.length) continue;
      refNames.push(ref);
      if (sts.some((s) => s === "failed" || s === "interrupted")) refFails += 1;
      else if (sts.some((s) => s === "passed" || s === "flaky")) refPasses += 1;
    }

    const executedLinks = allLinks.filter((l) => l.executionStatus !== "not-executed");
    const fails = executedLinks.filter((l) => l.executionStatus === "failed" || l.executionStatus === "interrupted");
    const passes = executedLinks.filter((l) => l.executionStatus === "passed" || l.executionStatus === "flaky");
    const blocked = executedLinks.filter((l) => l.executionStatus === "blocked");
    const deferred = executedLinks.filter((l) => l.executionStatus === "deferred");

    const totalFails = fails.length + refFails;
    const totalPasses = passes.length + refPasses;
    const combinedRefs = [
      ...new Set([
        ...allLinks.map((l) => l.testCaseId),
        ...refNames,
      ]),
    ];

    let executionStatus = "not-executed";
    let verdict = "UNVERIFIED";
    let notes = "No executed test evidence found in current run (stage auto-pass disabled).";

    if (totalFails > 0) {
      executionStatus = "failed";
      verdict = totalPasses > 0 ? "PARTIAL" : "MISSING";
      notes = `${totalFails} failed check(s); ${totalPasses} passed (${combinedRefs.slice(0, 4).join(", ")}).`;
    } else if (extGate) {
      if (extGate.verdict === "BLOCKED") {
        executionStatus = "blocked";
        verdict = "BLOCKED";
        notes = extGate.reason;
      } else if (totalPasses === 0 && blocked.length === 0 && deferred.length === 0) {
        executionStatus = "not-executed";
        verdict = "UNVERIFIED";
        notes = "No executed evidence in current run.";
      } else {
        executionStatus = extGate.verdict === "PARTIAL" ? "blocked" : normalizeExecutionStatus(extGate.status);
        verdict = extGate.verdict;
        notes = extGate.reason;
      }
    } else if (deferred.length > 0 && totalPasses === 0) {
      executionStatus = "deferred";
      verdict = "DEFERRED";
      notes = deferred[0].notes || "Deferred outside Phase 3 scope.";
    } else if (blocked.length > 0 && totalPasses === 0) {
      executionStatus = "blocked";
      verdict = "BLOCKED";
      notes = blocked[0].notes || "Blocked on automated runner.";
    } else if (totalPasses > 0) {
      executionStatus = "passed";
      verdict = "VERIFIED WORKING";
      notes = `Verified via ${passes.length} batch/UI case(s) and ${refPasses} unit/integration suite(s).`;
    }

    reqVerdictCounts[verdict] = (reqVerdictCounts[verdict] ?? 0) + 1;
    const coverageStatus = normalizePhase3CoverageStatus(req.executionMode, executionStatus);

    phase3RequirementCases.push({
      phase: "3 (Requirement)",
      packType: "phase3-requirement",
      stage,
      sheet: "Requirement checks",
      requirementId: rid,
      scenarioId: req.feature || `Stage ${stage}`,
      testCaseId: req.caseId,
      title: req.scenario,
      scopeGate: "Requirement check",
      priority: req.priority || "P0",
      testType: req.testType || "Requirement check",
      testingCategory: testingCategoryOf(req.testType, "Requirement checks"),
      coverageStatus,
      isAutomated: coverageStatus === "Automated" || coverageStatus === "Partially automated",
      executionLayer: req.executionMode || "Phase 3 Reconciliation",
      automationReferences: ["reports/phase3/manifest.json", "reports/phase3/reconciliation-summary.json"],
      notes,
      verdict,
      defectId: fails.find((f) => f.defectId)?.defectId || "",
      moduleName: moduleLabelForRequirement(rid, stage),
      executionStatus,
    });
  }

  // Stage-wise breakdown (all 17 stages 3.1 through 3.16, incl. 3.8.1)
  const stageBreakdown = PHASE3_STAGES.map(({ stage, label }) => {
    const reqs = phase3RequirementCases.filter((r) => r.stage === stage);
    const gran = phase3GranularCases.filter((g) => g.stage === stage);
    const gPass = gran.filter((g) => g.executionStatus === "passed").length;
    const gFail = gran.filter((g) => g.executionStatus === "failed").length;
    const gBlocked = gran.filter((g) => g.executionStatus === "blocked").length;
    const gDeferred = gran.filter((g) => g.executionStatus === "deferred").length;
    const gNotRun = gran.filter((g) => g.executionStatus === "not-executed").length;
    const gExecuted = gPass + gFail;
    const rVerified = reqs.filter((r) => r.verdict === "VERIFIED WORKING").length;
    const rBlocked = reqs.filter((r) => r.verdict === "BLOCKED").length;
    const rDeferred = reqs.filter((r) => r.verdict === "DEFERRED").length;
    const rFailed = reqs.filter((r) => r.verdict === "PARTIAL" || r.verdict === "MISSING").length;
    const rUnverified = reqs.filter((r) => r.verdict === "UNVERIFIED").length;
    return {
      stage,
      label,
      reqTotal: reqs.length,
      reqVerified: rVerified,
      reqFailed: rFailed,
      reqBlocked: rBlocked,
      reqDeferred: rDeferred,
      reqUnverified: rUnverified,
      granularTotal: gran.length,
      pass: gPass,
      fail: gFail,
      blocked: gBlocked,
      deferred: gDeferred,
      notRun: gNotRun,
      passRate: computePassRate(gPass, 0, gExecuted),
    };
  });

  // Security batch summary (87 dedicated security cases)
  const securityBatch = batches.find((b) => b.key === "security");

  // Compute Phase 3 layer summary cleanly (zero NaN/undefined)
  const p3Pass = batches.reduce((s, b) => s + b.pass, 0);
  const p3Fail = batches.reduce((s, b) => s + b.fail, 0);
  const p3Blocked = batches.reduce((s, b) => s + b.blocked, 0);
  const p3Deferred = batches.reduce((s, b) => s + b.deferred, 0);
  const p3Skipped = batches.reduce((s, b) => s + b.skipped, 0);
  const p3Total = batches.reduce((s, b) => s + b.total, 0);
  const p3Executed = p3Pass + p3Fail;
  const p3PassRate = computePassRate(p3Pass, 0, p3Executed);
  let p3SuiteStatus = phase3SuiteRecord?.status ?? (p3Total > 0 ? (p3Fail > 0 ? "failed" : "passed") : "not-run");
  if (p3SuiteStatus === "passed" && p3Fail > 0) p3SuiteStatus = "failed";

  return {
    manifestMeta: manifest
      ? {
          totalDesignEntries: manifest.totalDesignEntries ?? manifestEntries.length,
          uniqueRequirements: manifest.uniqueRequirements ?? requirementManifest.length,
          granularOriginalCount: granularManifest.length,
          supplementalCount: supplementalCases.length,
        }
      : {
          totalDesignEntries: 0,
          uniqueRequirements: 0,
          granularOriginalCount: 0,
          supplementalCount: supplementalCases.length,
        },
    selectedBatches: [...activeBatchKeys],
    totalParameterizedVariations,
    batches,
    stageBreakdown,
    reqVerdictCounts,
    securityBatch,
    defects: collectedDefects,
    granularCases: phase3GranularCases,
    requirementCases: phase3RequirementCases,
    layerSummary:
      p3Total > 0 || phase3SuiteRecord?.status === "not-run" || phase3Results
        ? {
            key: "phase3",
            label: "Phase 3 Comprehensive Suite (Batches 2–11)",
            suiteStatus: p3SuiteStatus,
            total: p3Total,
            passed: p3Pass,
            failed: p3Fail,
            skipped: p3Skipped,
            flaky: 0,
            blocked: p3Blocked,
            deferred: p3Deferred,
            interrupted: 0,
            executed: p3Executed,
            passRate: p3PassRate,
            durationMs: safeNum(phase3SuiteRecord?.durationMs, 0),
          }
        : null,
  };
}

function summarizePhase4Results({ repoRoot, reportsDir, pipelineSummary, phase4ByCaseId, browserInventoryMatches }) {
  const manifest = readJsonIfExists(resolve(repoRoot, "tests/automation/traceability/phase4-traceability.json"));
  if (!manifest) return null;

  const audit = readJsonIfExists(resolve(repoRoot, "tests/automation/traceability/phase4-assertion-audit.json"));
  const auditedCases = new Map((audit?.workbookCases ?? []).map((testCase) => [testCase.id, testCase]));
  const phase4Results = readJsonIfExists(resolve(reportsDir, "phase4-results.json"));
  const phase4SuiteRecord = pipelineSummary?.suites?.phase4 ?? null;
  const scopeAllowsPhase4 = ["phase4", "all"].includes(pipelineSummary?.scope)
    && phase4SuiteRecord?.status !== "not-run";
  const validIdentity = scopeAllowsPhase4 && pipelineSummary.runId && pipelineSummary.commit && pipelineSummary.qaCommit;
  const freshResult = validIdentity && browserInventoryMatches && phase4Results?.runId === pipelineSummary.runId
    && phase4Results.appCommit === pipelineSummary.commit && phase4Results.qaCommit === pipelineSummary.qaCommit;
  const staleMismatchWarning = phase4Results && !freshResult
    ? "Phase 4 result ignored because its selected browser inventory or run, application or framework identity does not match the current Phase 4 execution."
    : null;
  const effectiveResults = freshResult ? phase4Results : null;
  const resultCaseMap = new Map(
    (effectiveResults?.cases ?? []).map((c) => [c.testCaseId ?? c.caseId, c]),
  );

  const explorerCases = (manifest.cases ?? []).map((c) => {
    const rec = resultCaseMap.get(c.testCaseId);
    const linkedOutcome = combineCaseExecutionStatus(scopeAllowsPhase4 ? phase4ByCaseId.get(c.testCaseId) ?? [] : []);
    const executionStatus = rec?.status
      ? normalizeExecutionStatus(rec.status)
      : ["failed", "interrupted", "blocked", "skipped", "flaky"].includes(linkedOutcome)
        ? linkedOutcome
        : "not-executed";

    const assessment = auditedCases.get(c.testCaseId);
    const candidates = assessment?.candidateTests ?? [];
    const coverageStatus = c.coverageClass === "Manual / Visual Inspection" && !candidates.length
      ? "Manual only"
      : assessment && !candidates.length ? "Not automated" : "Partially automated";

    return {
      phase: "4 (Phase 4)",
      packType: "phase4-manual",
      stage: String(c.stage || "4.16"),
      sheet: c.sheet || "Phase 4",
      requirementId: (c.requirementIds ?? []).join(", ") || "Phase 4",
      scenarioId: `Batch ${c.plannedBatch}`,
      testCaseId: c.testCaseId,
      title: c.title,
      scopeGate: c.coverageClass?.includes("External") || c.stage === "4.16" ? "Release gate" : "Core",
      priority: c.priority || "High",
      testType: c.testType || "Functional",
      testingCategory: testingCategoryOf(c.testType, c.sheet),
      coverageStatus,
      isAutomated: coverageStatus === "Automated" || coverageStatus === "Partially automated",
      executionLayer: c.automationEligibility || "Manual / Playwright",
      automationReferences: candidates.map((source) => `tests/automation/specs/phase4/${source}`),
      notes: rec?.actualResult || (linkedOutcome === "passed"
        ? "Linked Playwright checks passed. Full workbook case awaits explicit reconciliation."
        : assessment?.assessment || (c.touchesHc17 ? "Priority HC17 auto-recovery gate" : c.touchesPriority61 ? "Touches Codex 61 partial/unverified reqs" : "")),
      defectId: rec?.defectId || "",
      moduleName: `Stage ${c.stage}`,
      executionStatus,
      plannedBatch: c.plannedBatch,
    };
  });

  const requirementMap = new Map((effectiveResults?.requirements ?? []).map((r) => [r.requirementId, r]));
  const reqVerdictCounts = {
    "VERIFIED WORKING": 0,
    PARTIAL: 0,
    MISSING: 0,
    BLOCKED: 0,
    DEFERRED: 0,
    UNVERIFIED: 0,
  };
  for (const r of manifest.requirements ?? []) {
    const rec = requirementMap.get(r.requirementId);
    const verdict = rec?.qaVerdict ?? r.qaVerdict ?? "UNVERIFIED";
    reqVerdictCounts[verdict] = (reqVerdictCounts[verdict] ?? 0) + 1;
  }

  const batches = (manifest.batches ?? []).map((b) => {
    const bCases = explorerCases.filter((c) => c.plannedBatch === b.batch);
    const pass = bCases.filter((c) => c.executionStatus === "passed").length;
    const fail = bCases.filter((c) => c.executionStatus === "failed").length;
    const blocked = bCases.filter((c) => c.executionStatus === "blocked").length;
    const deferred = bCases.filter((c) => c.executionStatus === "deferred").length;
    const notRun = bCases.filter((c) => c.executionStatus === "not-executed").length;
    const skipped = bCases.filter((c) => c.executionStatus === "skipped").length;
    const flaky = bCases.filter((c) => c.executionStatus === "flaky").length;
    const interrupted = bCases.filter((c) => c.executionStatus === "interrupted").length;
    const executed = pass + fail + flaky + interrupted;
    const status = fail > 0 ? "failed" : interrupted > 0 ? "interrupted" : blocked > 0 ? "blocked"
      : skipped > 0 || flaky > 0 || (executed > 0 && notRun > 0) ? "partial"
        : executed > 0 ? "passed" : "not-run";
    return {
      ...b,
      status,
      pass,
      fail,
      blocked,
      deferred,
      skipped,
      flaky,
      interrupted,
      notRun,
      executed,
      passRate: computePassRate(pass, flaky, executed),
    };
  });

  const pass = explorerCases.filter((c) => c.executionStatus === "passed").length;
  const fail = explorerCases.filter((c) => c.executionStatus === "failed").length;
  const blocked = explorerCases.filter((c) => c.executionStatus === "blocked").length;
  const deferred = explorerCases.filter((c) => c.executionStatus === "deferred").length;
  const notRun = explorerCases.filter((c) => c.executionStatus === "not-executed").length;
  const skipped = explorerCases.filter((c) => c.executionStatus === "skipped").length;
  const flaky = explorerCases.filter((c) => c.executionStatus === "flaky").length;
  const interrupted = explorerCases.filter((c) => c.executionStatus === "interrupted").length;
  const executed = pass + fail + flaky + interrupted;

  return {
    applicationBaseline: manifest.applicationBaseline,
    sourceWorkbook: manifest.sourceWorkbook,
    totalRequirements: manifest.summary?.totalRequirements ?? (manifest.requirements ?? []).length,
    totalManualCases: explorerCases.length,
    e2eJourneysCount: manifest.summary?.e2eJourneysCount ?? 25,
    priorPhaseRegressionCount: manifest.summary?.priorPhaseRegressionCount ?? 12,
    plannedAdditionalCount: manifest.summary?.plannedAdditionalScenariosCount ?? (manifest.plannedAdditionalScenarios ?? []).length,
    codexDispositionCounts: manifest.summary?.codexDispositionCounts ?? {},
    qaExecutionCounts: { pass, fail, blocked, deferred, skipped, flaky, interrupted, notRun, executed },
    reqVerdictCounts,
    releaseGates: manifest.releaseGates ?? [],
    unresolvedValidationItems: manifest.unresolvedValidationItems ?? [],
    batches,
    plannedAdditionalScenarios: manifest.plannedAdditionalScenarios ?? [],
    staleMismatchWarning,
    explorerCases,
    layerSummary: {
      key: "phase4",
      label: "Phase 4 workbook evidence (Batches A–J)",
      suiteStatus: staleMismatchWarning
        ? "stale"
        : phase4SuiteRecord?.status ?? (executed > 0 ? (fail > 0 ? "failed" : "passed") : "not-run"),
      total: executed + skipped + blocked + deferred,
      passed: pass,
      failed: fail,
      skipped,
      flaky,
      blocked,
      deferred,
      interrupted,
      executed,
      passRate: computePassRate(pass, 0, executed),
      durationMs: safeNum(phase4SuiteRecord?.durationMs, 0),
    },
  };
}

/**
 * Discovers optional future phase packs (reports/phase5, reports/phase6, ...) so
 * the dashboard scales without redesigning the reporting pipeline.
 */
function discoverFuturePhasePacks(reportsDir) {
  const packs = [];
  if (!existsSync(reportsDir)) return packs;
  const entries = readdirSync(reportsDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const match = entry.name.match(/^phase(\d+)$/);
    if (!match) continue;
    const phaseNum = Number.parseInt(match[1], 10);
    if (phaseNum <= 4) continue;
    const manifest = readJsonIfExists(resolve(reportsDir, entry.name, "manifest.json"));
    const results = readJsonIfExists(resolve(reportsDir, `${entry.name}-results.json`));
    if (!manifest && !results) continue;
    packs.push({ phaseNum, dirName: entry.name, manifest, results });
  }
  return packs.sort((a, b) => a.phaseNum - b.phaseNum);
}

function escapeHtml(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "0 ms";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(2)} s`;
  const mins = Math.floor(ms / 60_000);
  const secs = ((ms % 60_000) / 1000).toFixed(1);
  return `${mins}m ${secs}s`;
}

export function generateDashboard(options = {}) {
  const repoRoot = options.repoRoot ?? resolveRepoRoot();
  const reportsDir = resolve(repoRoot, "reports");
  mkdirSync(reportsDir, { recursive: true });
  const secrets = collectSensitiveSecrets();

  const coverageMatrix = readJsonIfExists(
    resolve(repoRoot, "tests/automation/traceability/coverage-matrix.json"),
  );
  if (!coverageMatrix) {
    throw new Error("Missing tests/automation/traceability/coverage-matrix.json.");
  }

  const recordedSummary = readJsonIfExists(resolve(reportsDir, "pipeline-summary.json"));
  const unitResults = readJsonIfExists(resolve(reportsDir, "unit-results.json"));
  const integrationResults = readJsonIfExists(resolve(reportsDir, "integration-results.json"));
  const candidatePlaywrightResults = readJsonIfExists(resolve(reportsDir, "results.json"));
  const browserMetadata = candidatePlaywrightResults?.config?.metadata;
  const inventoryRecorded = Array.isArray(recordedSummary?.playwrightSelection);
  const browserEvidence = inventoryRecorded && reconcilePlaywrightEvidence(candidatePlaywrightResults,
    recordedSummary.playwrightSelection, { runId: recordedSummary.runId, appCommit: recordedSummary.commit, qaCommit: recordedSummary.qaCommit },
    recordedSummary.ciLevel ? approvedBrowserExclusion : undefined);
  let pipelineSummary = recordedSummary;
  if (inventoryRecorded && !browserEvidence.completePass) {
    const suites = { ...recordedSummary.suites };
    for (const key of ["playwright", "phase4"]) {
      if (suites[key]?.status === "passed") suites[key] = { ...suites[key], status: "blocked" };
    }
    pipelineSummary = { ...recordedSummary, suites,
      overallStatus: recordedSummary.overallStatus === "passed" ? "blocked" : recordedSummary.overallStatus };
  }
  const currentPlaywright = pipelineSummary?.runId && browserMetadata?.qaRunId === pipelineSummary.runId
    && browserMetadata.qaAppCommit === pipelineSummary.commit && browserMetadata.qaCommit === pipelineSummary.qaCommit
    && (!inventoryRecorded || (browserEvidence.inventoryMatches && !browserEvidence.identityMismatches.length));
  const playwrightResults = !pipelineSummary || currentPlaywright ? candidatePlaywrightResults : null;
  const playwrightFailures = readJsonIfExists(resolve(reportsDir, "failed-tests.json"));
  const phase3Report = readJsonIfExists(resolve(reportsDir, "phase3-results.json"));
  const phase3Results = !pipelineSummary?.qaCommit || (phase3Report?.runId === pipelineSummary.runId
    && phase3Report.appCommit === pipelineSummary.commit) ? phase3Report : null;

  const dbAnalysis = analyzeIntegrationDatabaseCoverage(repoRoot);
  const playwrightLeafTests = collectPlaywrightLeafTests(playwrightResults);

  // Split executed integration tests cleanly into mutually exclusive Database vs Integration layers
  const unitTests = (unitResults?.tests ?? []).map((t) => ({ ...t, layer: "unit" }));
  const integrationAll = (integrationResults?.tests ?? []).map((t) => {
    const info = dbAnalysis.testsByName[t.name];
    return { ...t, layer: info?.primaryLayer ?? "integration", dbInfo: info ?? null };
  });
  const databaseTests = integrationAll.filter((t) => t.layer === "database");
  const appIntegrationTests = integrationAll.filter((t) => t.layer === "integration");
  const apiTests = playwrightLeafTests.filter((t) => t.layer === "api");
  const uiTests = playwrightLeafTests.filter((t) => t.layer === "ui");

  // Index executed test outcomes before Phase 3 reconciliation so both Phase 2 and Phase 3 reuse live evidence
  const pwByCaseId = new Map();
  const pwByFile = new Map();
  const phase4ByCaseId = new Map();
  for (const pwTest of playwrightLeafTests) {
    if (!pwByFile.has(pwTest.file)) pwByFile.set(pwTest.file, []);
    pwByFile.get(pwTest.file).push(pwTest.status);
    for (const tcId of pwTest.testCaseIds) {
      if (!pwByCaseId.has(tcId)) pwByCaseId.set(tcId, []);
      pwByCaseId.get(tcId).push(pwTest.status);
      if (currentPlaywright && pwTest.file.startsWith("tests/automation/specs/phase4/")) {
        if (!phase4ByCaseId.has(tcId)) phase4ByCaseId.set(tcId, []);
        phase4ByCaseId.get(tcId).push(pwTest.status);
      }
    }
  }
  const unitByFile = new Map();
  for (const ut of unitTests) {
    if (!unitByFile.has(ut.file)) unitByFile.set(ut.file, []);
    unitByFile.get(ut.file).push(ut.status);
  }
  const intByName = new Map();
  const intBySuiteName = new Map();
  for (const it of integrationAll) {
    intByName.set(it.name, it.status);
    for (const parent of it.parentSuites ?? []) {
      if (!intBySuiteName.has(parent)) intBySuiteName.set(parent, []);
      intBySuiteName.get(parent).push(it.status);
    }
  }

  const phase3 = summarizePhase3Results({
    repoRoot,
    reportsDir,
    pipelineSummary,
    phase3Results,
    runnerEvidence: { unitByFile, intByName, intBySuiteName, pwByCaseId, pwByFile },
  });
  const phase4 = summarizePhase4Results({
    repoRoot,
    reportsDir,
    pipelineSummary,
    phase4ByCaseId,
    browserInventoryMatches: !inventoryRecorded || currentPlaywright,
  });
  if (options.writePhase4Evidence && phase4 && inventoryRecorded && currentPlaywright
    && pipelineSummary.suites?.phase4?.status !== "not-run") {
    const report = {
      runId: pipelineSummary.runId,
      appCommit: pipelineSummary.commit,
      qaCommit: pipelineSummary.qaCommit,
      cases: phase4.explorerCases.map(({ testCaseId, executionStatus, notes }) => ({
        testCaseId, status: executionStatus === "not-executed" ? "Not Run" : executionStatus, actualResult: notes,
      })),
      requirements: [],
    };
    writeFileSync(resolve(reportsDir, "phase4-results.json"), JSON.stringify(report, null, 2) + "\n", "utf8");
  }
  const futurePacks = discoverFuturePhasePacks(reportsDir);

  const layerBreakdown = [
    { key: "unit", label: "Unit (Phase 1–4)", ...summarizeLayerTests(unitTests, pipelineSummary?.suites?.unit) },
    {
      key: "database",
      label: "Database (SQL / RLS / RPC)",
      ...summarizeLayerTests(databaseTests, pipelineSummary?.suites?.integration),
    },
    {
      key: "integration",
      label: "Integration (App / HTTP / Mail)",
      ...summarizeLayerTests(appIntegrationTests, pipelineSummary?.suites?.integration),
    },
    { key: "api", label: "API (Playwright)", ...summarizeLayerTests(apiTests, pipelineSummary?.suites?.playwright) },
    { key: "ui", label: "UI (Playwright)", ...summarizeLayerTests(uiTests, pipelineSummary?.suites?.playwright) },
    ...(phase3.layerSummary ? [phase3.layerSummary] : []),
    ...(phase4?.layerSummary ? [phase4.layerSummary] : []),
    ...futurePacks.map((fp) => {
      const t = fp.results?.totals ?? {};
      const pass = safeNum(t.pass, 0);
      const fail = safeNum(t.fail, 0);
      const blocked = safeNum(t.blocked, 0);
      const deferred = safeNum(t.deferred, 0);
      const executed = pass + fail;
      return {
        key: fp.dirName,
        label: `Phase ${fp.phaseNum} Suite`,
        suiteStatus: fp.results ? (fail > 0 ? "failed" : "passed") : "not-run",
        total: safeNum(t.total, 0),
        passed: pass,
        failed: fail,
        skipped: 0,
        flaky: 0,
        blocked,
        deferred,
        interrupted: 0,
        executed,
        passRate: computePassRate(pass, 0, executed),
        durationMs: 0,
      };
    }),
  ];

  const phase2Cases = coverageMatrix.cases.map((entry) => {
    const matchedStatuses = [...(pwByCaseId.get(entry.testCaseId) ?? [])];
    for (const ref of entry.automationReferences ?? []) {
      if (ref.startsWith("tests/") && ref.endsWith(".test.ts")) {
        matchedStatuses.push(...(unitByFile.get(ref) ?? []));
      } else if (ref.startsWith("tests/") && ref.endsWith(".spec.ts")) {
        matchedStatuses.push(...(pwByFile.get(ref) ?? []));
      } else if (ref.startsWith("tests/") && ref.includes(".integration.mjs#")) {
        const testName = ref.split("#").slice(1).join("#");
        const exact = intByName.get(testName);
        if (exact) {
          matchedStatuses.push(exact);
        } else if (intBySuiteName.has(testName)) {
          matchedStatuses.push(...intBySuiteName.get(testName));
        }
      } else if (ref === "tests/foundation.integration.mjs" && integrationAll.length > 0) {
        matchedStatuses.push(integrationAll.some((t) => t.status === "failed") ? "failed" : "passed");
      } else if (ref === "package.json#typecheck" && pipelineSummary?.checks?.typecheck === true) {
        matchedStatuses.push("passed");
      } else if (ref === "package.json#build" && pipelineSummary?.checks?.build === true) {
        matchedStatuses.push("passed");
      } else if (ref === "scripts/local-supabase.mjs" && pipelineSummary?.checks?.migrations === true) {
        matchedStatuses.push("passed");
      } else if (
        ref === "package.json#qa:all" &&
        pipelineSummary?.scope === "all" &&
        pipelineSummary?.suites?.unit?.status === "passed" &&
        pipelineSummary?.suites?.integration?.status === "passed" &&
        pipelineSummary?.suites?.playwright?.status === "passed" &&
        pipelineSummary?.suites?.phase3?.status === "passed"
      ) {
        matchedStatuses.push("passed");
      }
    }

    let executionStatus = combineCaseExecutionStatus(matchedStatuses);
    if (
      executionStatus === "not-executed" &&
      pipelineSummary?.suites?.integration?.status === "blocked" &&
      (entry.automationReferences ?? []).some((ref) => ref.includes(".integration.mjs")) &&
      matchedStatuses.length === 0
    ) {
      executionStatus = "blocked";
    } else if (executionStatus === "not-executed" && entry.coverageStatus === "Deferred") {
      executionStatus = "deferred";
    }

    const moduleName = moduleLabelForRequirement(entry.requirementId);
    const testingCategory = testingCategoryOf(entry.testType);
    const isAutomated = entry.coverageStatus === "Automated" || entry.coverageStatus === "Partially automated";

    return {
      ...entry,
      phase: `2 (${entry.phase})`,
      packType: "phase2-traceability",
      sheet: "Phase 2 Traceability",
      stage: entry.phase,
      moduleName,
      testingCategory,
      isAutomated,
      executionStatus,
      defectId: "",
    };
  });

  // Keep granular test cases cleanly separated from Phase 3 Requirement checks (654) to prevent double-counting
  const phase4ExplorerCases = phase4?.explorerCases ?? [];
  const granularCases = [...phase2Cases, ...phase3.granularCases, ...phase4ExplorerCases];
  const allExplorerCases = [...phase2Cases, ...phase3.granularCases, ...phase3.requirementCases, ...phase4ExplorerCases];

  const totalGranular = granularCases.length;
  const passedCases = granularCases.filter((c) => c.executionStatus === "passed").length;
  const failedCases = granularCases.filter((c) => c.executionStatus === "failed").length;
  const skippedCases = granularCases.filter((c) => c.executionStatus === "skipped").length;
  const blockedCases = granularCases.filter((c) => c.executionStatus === "blocked").length;
  const deferredCases = granularCases.filter((c) => c.executionStatus === "deferred").length;
  const flakyCases = granularCases.filter((c) => c.executionStatus === "flaky").length;
  const interruptedCases = granularCases.filter((c) => c.executionStatus === "interrupted").length;
  const notExecutedCases = granularCases.filter((c) => c.executionStatus === "not-executed").length;
  const executedCaseCount = passedCases + failedCases + flakyCases + interruptedCases;
  const executionPassRate = computePassRate(passedCases, flakyCases, executedCaseCount);

  const fullyAutomatedCount = granularCases.filter((c) => c.coverageStatus === "Automated").length;
  const partiallyAutomatedCount = granularCases.filter((c) => c.coverageStatus === "Partially automated").length;
  const automationCoverageRate =
    totalGranular > 0 ? Number((((fullyAutomatedCount + partiallyAutomatedCount) / totalGranular) * 100).toFixed(1)) : 0;

  // Phase-wise breakdown keeps Phase 2, Phase 3 Granular, and Phase 3 Requirement Checks cleanly labeled
  const phaseBreakdown = [
    ...buildBucketStats(
      phase2Cases,
      () => "Phase 2 — Traceability Baseline (132)",
      (c) => c.executionStatus,
      (c) => c.isAutomated,
    ),
    ...buildBucketStats(
      phase3.granularCases,
      () => `Phase 3 — Granular Cases (${phase3.manifestMeta.granularOriginalCount} + ${phase3.manifestMeta.supplementalCount} suppl.)`,
      (c) => c.executionStatus,
      (c) => c.isAutomated,
    ),
    ...buildBucketStats(
      phase3.requirementCases,
      () => `Phase 3 — Requirement Checks (${phase3.manifestMeta.uniqueRequirements})`,
      (c) => c.executionStatus,
      (c) => c.isAutomated,
    ),
    ...(phase4
      ? buildBucketStats(
          phase4.explorerCases,
          () => `Phase 4 — Manual Baseline Cases (${phase4.totalManualCases})`,
          (c) => c.executionStatus,
          (c) => c.isAutomated,
        )
      : []),
  ];

  const moduleBreakdown = buildBucketStats(
    granularCases,
    (c) => c.moduleName,
    (c) => c.executionStatus,
    (c) => c.isAutomated,
    (a, b) => compareDottedVersion(a.name.split(" ")[0], b.name.split(" ")[0]),
  );

  const testingCategoryBreakdown = buildBucketStats(
    granularCases,
    (c) => c.testingCategory,
    (c) => c.executionStatus,
    (c) => c.isAutomated,
  );

  const testTypeBreakdown = buildBucketStats(
    granularCases,
    (c) => c.testType,
    (c) => c.executionStatus,
    (c) => c.isAutomated,
  );

  // Consolidate failures, blocked, skipped & deferred diagnostics
  const failures = [...(playwrightFailures?.issues ?? [])];
  for (const runnerTest of [...unitTests, ...integrationAll]) {
    if (runnerTest.status !== "failed") continue;
    failures.push({
      runId: pipelineSummary?.runId ?? "local",
      timestamp: pipelineSummary?.finishedAt ?? new Date().toISOString(),
      gitCommit: pipelineSummary?.commit ?? gitInfo(repoRoot, ["rev-parse", "--short", "HEAD"]),
      module: runnerTest.layer,
      requirementId: "Runner suite",
      scenarioId: runnerTest.file,
      testCaseId: runnerTest.name,
      failedTestStep: null,
      expectedResult: null,
      actualResult: null,
      assertionError: redactSensitive(runnerTest.error, secrets),
      stackTrace: redactSensitive(runnerTest.stack, secrets),
      scriptReference: runnerTest.line ? `${runnerTest.file}:${runnerTest.line}` : runnerTest.file,
      durationMs: runnerTest.durationMs,
      finalStatus: "failed",
    });
  }

  for (const p3d of phase3.defects) {
    failures.push({
      runId: pipelineSummary?.runId ?? null,
      timestamp: phase3Results?.generatedAt ?? pipelineSummary?.finishedAt,
      gitCommit: pipelineSummary?.commit ?? null,
      module: `phase3 (${p3d.batchKey ?? p3d.stage ?? "3.x"})`,
      requirementId: p3d.defectId ?? "Phase 3",
      scenarioId: p3d.caseIds ?? p3d.defectId,
      testCaseId: `${p3d.defectId ?? "DEF"}: ${p3d.title ?? "Phase 3 failure"}`,
      failedTestStep: p3d.reproduction ?? null,
      expectedResult: p3d.expected ?? null,
      actualResult: p3d.actual ?? null,
      assertionError: redactSensitive(`${p3d.title ?? ""} — expected: ${p3d.expected ?? ""}, actual: ${p3d.actual ?? ""}`, secrets),
      stackTrace: null,
      scriptReference: "tests/automation/phase3/run-phase3.mjs",
      durationMs: 0,
      finalStatus: "failed",
    });
  }

  for (const [suiteKey, suiteMeta] of Object.entries(pipelineSummary?.suites ?? {})) {
    if (suiteMeta.status === "blocked" || suiteMeta.status === "interrupted") {
      failures.push({
        runId: pipelineSummary.runId,
        timestamp: pipelineSummary.finishedAt,
        gitCommit: pipelineSummary.commit,
        module: suiteKey,
        requirementId: "Pipeline execution",
        scenarioId: suiteKey,
        testCaseId: `Suite: ${suiteKey}`,
        failedTestStep: null,
        expectedResult: "Suite executes cleanly against isolated test environment.",
        actualResult: suiteMeta.reason ?? `Suite ${suiteMeta.status}`,
        assertionError: suiteMeta.reason ?? `Suite exited with status ${suiteMeta.status}`,
        stackTrace: null,
        scriptReference: suiteMeta.command ?? suiteKey,
        durationMs: suiteMeta.durationMs ?? 0,
        finalStatus: suiteMeta.status,
      });
    }
  }

  // Non-passed Phase 3 granular cases (failed, blocked, deferred, skipped)
  const nonPassedEntries = granularCases
    .filter((c) => ["failed", "blocked", "deferred", "skipped", "interrupted"].includes(c.executionStatus))
    .map((c) => ({
      testCaseId: c.testCaseId,
      phase: c.phase,
      stage: c.stage,
      requirementId: c.requirementId,
      status: c.executionStatus,
      title: c.title,
      reason: c.notes || c.defectId || "See execution details.",
      defectId: c.defectId || "",
      reference: (c.automationReferences || [])[0] || "",
    }));

  const coverageGaps = granularCases
    .filter((c) => ["Not automated", "Partially automated", "Blocked", "Manual only", "Manual / Env Blocked", "Deferred"].includes(c.coverageStatus))
    .map((c) => ({
      testCaseId: c.testCaseId,
      requirementId: c.requirementId,
      phase: c.phase,
      priority: c.priority,
      coverageStatus: c.coverageStatus,
      title: c.title,
      notes: c.notes,
    }));

  const releaseBlockers = granularCases
    .filter((c) => c.scopeGate === "Release gate" || c.coverageStatus === "Manual only" || c.executionStatus === "blocked" || c.executionStatus === "deferred")
    .map((c) => ({
      testCaseId: c.testCaseId,
      requirementId: c.requirementId,
      scopeGate: c.scopeGate,
      priority: c.priority,
      executionStatus: c.executionStatus,
      title: c.title,
      notes: c.notes || "Manual verification / external release gate required.",
    }));

  const reportLinks = [
    { label: "Phase 3 Workbook (.xlsx)", href: "./phase3/InstantQuote_Phase_3_Comprehensive_QA_Test_Cases.xlsx", exists: existsSync(resolve(reportsDir, "phase3/InstantQuote_Phase_3_Comprehensive_QA_Test_Cases.xlsx")) },
    { label: "Phase 3 Consolidated JSON", href: "./phase3-results.json", exists: existsSync(resolve(reportsDir, "phase3-results.json")) },
    { label: "Phase 3 Requirement Reconciliation", href: `./${(phase3Results?.artifacts ?? "reports/phase3").replace(/^reports\//, "")}/reconciliation-summary.json`, exists: existsSync(resolve(repoRoot, phase3Results?.artifacts ?? "reports/phase3", "reconciliation-summary.json")) },
    { label: "Phase 3 Manifest JSON", href: "./phase3/manifest.json", exists: existsSync(resolve(reportsDir, "phase3/manifest.json")) },
    { label: "Phase 3 Checkpoint JSON", href: "./phase3/checkpoint.json", exists: existsSync(resolve(reportsDir, "phase3/checkpoint.json")) },
    { label: "Playwright HTML Report", href: "./html/index.html", exists: existsSync(resolve(reportsDir, "html/index.html")) },
    { label: "Playwright JSON", href: "./results.json", exists: existsSync(resolve(reportsDir, "results.json")) },
    { label: "JUnit XML", href: "./junit.xml", exists: existsSync(resolve(reportsDir, "junit.xml")) },
    { label: "Failed Tests JSON", href: "./failed-tests.json", exists: existsSync(resolve(reportsDir, "failed-tests.json")) },
    { label: "Failed Tests CSV", href: "./failed-tests.csv", exists: existsSync(resolve(reportsDir, "failed-tests.csv")) },
    { label: "Pipeline Summary JSON", href: "./pipeline-summary.json", exists: existsSync(resolve(reportsDir, "pipeline-summary.json")) },
    { label: "Unit Results JSON", href: "./unit-results.json", exists: existsSync(resolve(reportsDir, "unit-results.json")) },
    { label: "Integration Results JSON", href: "./integration-results.json", exists: existsSync(resolve(reportsDir, "integration-results.json")) },
    { label: "Phase 2 Exploratory Report", href: "./exploratory/phase2/testing-report.html", exists: existsSync(resolve(reportsDir, "exploratory/phase2/testing-report.html")) },
    { label: "Phase 2 Defects CSV", href: "./exploratory/phase2/defects.csv", exists: existsSync(resolve(reportsDir, "exploratory/phase2/defects.csv")) },
    { label: "Phase 4 Manual Workbook (.xlsx)", href: "../resources/qa/InstantQuote_Phase_4_Manual_Test_Cases.xlsx", exists: existsSync(resolve(repoRoot, "resources/qa/InstantQuote_Phase_4_Manual_Test_Cases.xlsx")) },
    { label: "Phase 4 Traceability JSON", href: "../tests/automation/traceability/phase4-traceability.json", exists: existsSync(resolve(repoRoot, "tests/automation/traceability/phase4-traceability.json")) },
    { label: "Phase 4 Assertion Audit", href: "../tests/automation/traceability/phase4-assertion-audit.json", exists: existsSync(resolve(repoRoot, "tests/automation/traceability/phase4-assertion-audit.json")) },
    { label: "Phase 4 Consolidated JSON", href: "./phase4-results.json", exists: existsSync(resolve(reportsDir, "phase4-results.json")) },
  ];

  const runnerLayers = layerBreakdown.filter((layer) => layer.key !== "phase4");
  const totalRunnerTests = runnerLayers.reduce((sum, l) => sum + safeNum(l.total, 0), 0);
  const totalRunnerPassed = runnerLayers.reduce((sum, l) => sum + safeNum(l.passed, 0) + safeNum(l.flaky, 0), 0);
  const totalRunnerFailed = runnerLayers.reduce((sum, l) => sum + safeNum(l.failed, 0) + safeNum(l.interrupted, 0), 0);
  const totalDurationMs =
    pipelineSummary?.durationMs ??
    safeNum(playwrightResults?.stats?.duration, 0) +
      safeNum(unitResults?.summary?.durationMs, 0) +
      safeNum(integrationResults?.summary?.durationMs, 0);

  // Determine whether this run is a complete regression or a partial/targeted execution
  const scope = pipelineSummary?.scope ?? (phase3Results ? "standalone" : "partial");
  const pwGrep = pipelineSummary?.pwGrep ?? (scope === "all" ? "@all" : "");
  const phase3Batch = pipelineSummary?.phase3Batch ?? (phase3.selectedBatches.length === PHASE3_BATCH_DEFS.length ? "all" : phase3.selectedBatches.join(",") || "none");
  const phase4Batch = pipelineSummary?.phase4Batch ?? (phase4 && phase4.qaExecutionCounts.executed > 0 ? "partial" : "none");
  const notRunSuites = Object.entries(pipelineSummary?.suites ?? {})
    .filter(([k, s]) => !(k === "phase4" && !phase4) && (s.status === "not-run" || s.status === "blocked"))
    .map(([k]) => k);
  const completenessReasons = [];
  if (scope !== "all") completenessReasons.push(`scope=${scope}`);
  if (pwGrep && pwGrep !== "@all") completenessReasons.push(`playwright filter=${pwGrep}`);
  if (phase3.selectedBatches.length < PHASE3_BATCH_DEFS.length) {
    completenessReasons.push(`phase3 batches=${phase3.selectedBatches.length}/${PHASE3_BATCH_DEFS.length}`);
  }
  if (notRunSuites.length > 0) completenessReasons.push(`unexecuted/blocked suites: ${notRunSuites.join(", ")}`);
  if (phase4 && phase4Batch !== "all") completenessReasons.push(`phase4 batches=${phase4Batch}`);
  if (pipelineSummary?.browser) completenessReasons.push(`browser=${pipelineSummary.browser}`);
  if (phase4?.staleMismatchWarning) completenessReasons.push("stale phase4 evidence");
  if (pipelineSummary?.qaCommit && !currentPlaywright) completenessReasons.push("missing current browser evidence");
  if ((inventoryRecorded && !browserEvidence.completePass) || (phase4 && pipelineSummary?.suites?.phase4?.status === "passed" && !inventoryRecorded)) {
    completenessReasons.push("browser execution evidence does not establish a complete pass");
  }
  const isCompleteRegression = Boolean(pipelineSummary) && completenessReasons.length === 0;

  const meta = {
    runId: pipelineSummary?.runId ?? playwrightFailures?.runId ?? randomUUID(),
    generatedAt: pipelineSummary?.finishedAt ?? new Date().toISOString(),
    scope,
    qaSource: pipelineSummary?.qaSource ?? process.env.QA_SOURCE ?? "overlay",
    appRef: pipelineSummary?.appRef ?? process.env.QA_APP_REF ?? null,
    pwGrep: pwGrep || "@all",
    phase3Batch,
    phase4Batch,
    isCompleteRegression,
    completenessLabel: isCompleteRegression
      ? phase4
        ? "Complete Phase 1–4 Regression"
        : "Complete Phase 1–3 Regression"
      : "Partial / Targeted Execution",
    completenessReasons,
    branch: pipelineSummary?.workflowBranch ?? pipelineSummary?.branch ?? gitInfo(repoRoot, ["rev-parse", "--abbrev-ref", "HEAD"]),
    commit: pipelineSummary?.commit ?? playwrightFailures?.gitCommit ?? gitInfo(repoRoot, ["rev-parse", "--short", "HEAD"]),
    qaCommit: pipelineSummary?.qaCommit ?? gitInfo(repoRoot, ["rev-parse", "--short", "HEAD"]),
    environment: pipelineSummary?.environment ?? {
      runner: process.env.GITHUB_ACTIONS ? "GitHub Actions (ubuntu-latest)" : "Local macOS/host",
      appOrigin: process.env.PW_BASE_URL ?? "http://127.0.0.1:3016",
      nodeVersion: process.version,
      isolatedBackend: existsSync(resolve(repoRoot, ".env.local")),
    },
    durationMs: Math.round(totalDurationMs),
    overallStatus:
      pipelineSummary?.overallStatus ??
      (totalRunnerFailed > 0 || failedCases > 0 ? "failed" : totalRunnerTests > 0 ? "passed" : "not-run"),
  };

  const dashboardModel = {
    meta,
    workbookSummary: {
      total: totalGranular,
      phase2Total: phase2Cases.length,
      phase3GranularOriginal: phase3.manifestMeta.granularOriginalCount,
      phase3Supplemental: phase3.manifestMeta.supplementalCount,
      phase3Requirements: phase3.manifestMeta.uniqueRequirements,
      phase3DesignEntries: phase3.manifestMeta.totalDesignEntries,
      phase4Total: phase4?.totalManualCases ?? 0,
      phase4Requirements: phase4?.totalRequirements ?? 0,
      phase4NotRun: phase4?.qaExecutionCounts.notRun ?? 0,
      phase4Priority61: phase4?.codexDispositionCounts?.PriorityTotal ?? 0,
      passed: passedCases,
      failed: failedCases,
      skipped: skippedCases,
      blocked: blockedCases,
      deferred: deferredCases,
      flaky: flakyCases,
      interrupted: interruptedCases,
      notExecuted: notExecutedCases,
      executed: executedCaseCount,
      executionPassRate,
      fullyAutomated: fullyAutomatedCount,
      partiallyAutomated: partiallyAutomatedCount,
      automationCoverageRate,
      parameterizedVariations: phase3.totalParameterizedVariations,
    },
    runnerSummary: {
      total: totalRunnerTests,
      passed: totalRunnerPassed,
      failed: totalRunnerFailed,
      layers: layerBreakdown,
    },
    phase3Summary: {
      batches: phase3.batches,
      stageBreakdown: phase3.stageBreakdown,
      reqVerdictCounts: phase3.reqVerdictCounts,
      securityBatch: phase3.securityBatch,
    },
    phase4Summary: phase4
      ? {
          applicationBaseline: phase4.applicationBaseline,
          sourceWorkbook: phase4.sourceWorkbook,
          totalRequirements: phase4.totalRequirements,
          totalManualCases: phase4.totalManualCases,
          e2eJourneysCount: phase4.e2eJourneysCount,
          priorPhaseRegressionCount: phase4.priorPhaseRegressionCount,
          plannedAdditionalCount: phase4.plannedAdditionalCount,
          codexDispositionCounts: phase4.codexDispositionCounts,
          qaExecutionCounts: phase4.qaExecutionCounts,
          reqVerdictCounts: phase4.reqVerdictCounts,
          releaseGates: phase4.releaseGates,
          unresolvedValidationItems: phase4.unresolvedValidationItems,
          batches: phase4.batches,
          staleMismatchWarning: phase4.staleMismatchWarning,
          layerSummary: phase4.layerSummary,
        }
      : null,
    databaseTesting: {
      layerStats: layerBreakdown.find((l) => l.key === "database"),
      analysis: dbAnalysis.summary,
      tests: databaseTests.map((t) => ({
        name: t.name,
        status: t.status,
        durationMs: t.durationMs,
        file: t.file,
        line: t.line,
        assertions: t.dbInfo?.assertions ?? null,
      })),
    },
    breakdowns: {
      phase: phaseBreakdown,
      module: moduleBreakdown,
      testingCategory: testingCategoryBreakdown,
      testType: testTypeBreakdown,
    },
    failures,
    nonPassedEntries,
    coverageGaps,
    releaseBlockers,
    reportLinks,
    cases: allExplorerCases,
  };

  const html = renderDashboardHtml(dashboardModel);
  const outPath = resolve(reportsDir, "dashboard.html");
  writeFileSync(outPath, html, "utf8");
  return { outPath, model: dashboardModel };
}

function renderSummaryRows(rows) {
  return rows
    .map((r) => {
      const passText = r.passRate === null ? "N/A" : `${r.passRate}%`;
      return `<tr>
        <td><strong>${escapeHtml(r.name)}</strong></td>
        <td>${r.total}</td>
        <td>${r.automated} <span class="muted">(${r.coverageRate}%)</span></td>
        <td class="num-pass">${r.passed}</td>
        <td class="num-fail">${r.failed}</td>
        <td>${r.skipped}</td>
        <td>${r.blocked}</td>
        <td>${r.deferred}</td>
        <td>${r.flaky}</td>
        <td>${r.notExecuted}</td>
        <td><strong>${passText}</strong></td>
      </tr>`;
    })
    .join("\n");
}

function renderDashboardHtml(model) {
  const {
    meta,
    workbookSummary,
    runnerSummary,
    phase3Summary,
    phase4Summary,
    databaseTesting,
    breakdowns,
    failures,
    nonPassedEntries,
    coverageGaps,
    releaseBlockers,
    reportLinks,
  } = model;
  const embeddedJson = JSON.stringify(model).replaceAll("<", "\\u003c");
  const statusBadgeClass =
    meta.overallStatus === "passed" ? "badge-pass" : meta.overallStatus === "failed" ? "badge-fail" : "badge-warn";
  const completenessBadgeClass = meta.isCompleteRegression ? "badge-pass" : "badge-warn";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>InstantQuote QA Execution & Traceability Dashboard</title>
  <style>
    :root {
      --bg: #f4f7f5;
      --surface: #ffffff;
      --border: #dce4df;
      --text: #16241d;
      --muted: #5a6c62;
      --brand: #1b4d38;
      --pass: #157347;
      --pass-bg: #e7f5ee;
      --fail: #b42318;
      --fail-bg: #feeceb;
      --warn: #9a5b00;
      --warn-bg: #fff5e5;
      --info: #1d4ed8;
      --info-bg: #eff4ff;
      --neutral-bg: #eef2ef;
    }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: var(--bg); color: var(--text); line-height: 1.45; }
    .container { max-width: 1400px; margin: 0 auto; padding: 24px; }
    header.hero { background: var(--brand); color: #fff; border-radius: 12px; padding: 22px 26px; margin-bottom: 16px; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 16px; align-items: center; }
    header.hero h1 { margin: 0 0 6px; font-size: 1.45rem; }
    .meta-grid { display: flex; flex-wrap: wrap; gap: 8px 18px; font-size: 0.85rem; opacity: 0.94; }
    .hero-badges { display: flex; flex-direction: column; gap: 8px; align-items: flex-end; }
    .scope-banner { border-radius: 10px; padding: 12px 16px; margin-bottom: 18px; font-size: 0.88rem; border: 1px solid var(--border); background: var(--warn-bg); color: var(--warn); }
    .scope-banner.complete { background: var(--pass-bg); color: var(--pass); }
    .badge { display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 0.76rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.03em; }
    .badge-pass { background: var(--pass-bg); color: var(--pass); }
    .badge-fail { background: var(--fail-bg); color: var(--fail); }
    .badge-warn { background: var(--warn-bg); color: var(--warn); }
    .badge-info { background: var(--info-bg); color: var(--info); }
    .badge-neutral { background: var(--neutral-bg); color: var(--muted); }
    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 12px; margin-bottom: 20px; }
    .kpi { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 14px 16px; }
    .kpi .label { font-size: 0.76rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
    .kpi .value { font-size: 1.55rem; font-weight: 700; margin: 4px 0 2px; }
    .kpi .sub { font-size: 0.77rem; color: var(--muted); }
    .grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(460px, 1fr)); gap: 16px; margin-bottom: 20px; }
    section.card { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 18px 20px; margin-bottom: 20px; overflow-x: auto; }
    section.card h2 { margin: 0 0 6px; font-size: 1.08rem; }
    section.card p.desc { margin: 0 0 14px; font-size: 0.85rem; color: var(--muted); }
    table { width: 100%; border-collapse: collapse; font-size: 0.83rem; }
    th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--border); vertical-align: top; }
    th { font-size: 0.74rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); background: #fafcfb; }
    .num-pass { color: var(--pass); font-weight: 600; }
    .num-fail { color: var(--fail); font-weight: 600; }
    .muted { color: var(--muted); font-size: 0.8rem; }
    .links-row { display: flex; flex-wrap: wrap; gap: 8px; }
    .report-link { display: inline-flex; align-items: center; padding: 6px 12px; border-radius: 8px; border: 1px solid var(--border); background: #fafcfb; color: var(--brand); text-decoration: none; font-size: 0.83rem; font-weight: 500; }
    .report-link:hover { background: #eef4f0; }
    .report-link.disabled { color: var(--muted); pointer-events: none; opacity: 0.55; }
    .filters { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 14px; }
    .filters input, .filters select, .filters button { padding: 7px 10px; border: 1px solid var(--border); border-radius: 7px; font-size: 0.84rem; background: #fff; color: var(--text); }
    .filters input { flex: 1 1 220px; }
    .filters button { cursor: pointer; background: var(--neutral-bg); font-weight: 600; }
    pre.err { margin: 4px 0 0; white-space: pre-wrap; word-break: break-word; font-size: 0.76rem; background: #faf7f7; border: 1px solid #f0d7d5; padding: 8px; border-radius: 6px; max-height: 160px; overflow: auto; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.79rem; }
    .pill-grid { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 12px; }
    .stat-pill { background: var(--neutral-bg); border-radius: 8px; padding: 8px 12px; font-size: 0.82rem; }
  </style>
</head>
<body>
  <div class="container">
    <header class="hero">
      <div>
        <h1>InstantQuote QA Execution & Traceability Dashboard</h1>
        <div class="meta-grid">
          <span><strong>Run ID:</strong> <code>${escapeHtml(meta.runId)}</code></span>
          <span><strong>Date:</strong> ${escapeHtml(meta.generatedAt)}</span>
          <span><strong>Scope:</strong> <code>${escapeHtml(meta.scope)}</code> · <strong>QA Source:</strong> <code>${escapeHtml(meta.qaSource)}</code> · <strong>Suite:</strong> <code>${escapeHtml(meta.pwGrep)}</code> · <strong>Phase 3 Batch:</strong> <code>${escapeHtml(meta.phase3Batch)}</code></span>
          <span><strong>Workflow Branch:</strong> <code>${escapeHtml(meta.branch)}</code></span>
          <span><strong>App Commit:</strong> <code>${escapeHtml(meta.commit)}</code></span>
          <span><strong>QA Commit:</strong> <code>${escapeHtml(meta.qaCommit)}</code></span>
          <span><strong>Duration:</strong> ${formatDuration(meta.durationMs)}</span>
          <span><strong>Environment:</strong> ${escapeHtml(meta.environment.runner)} · <code>${escapeHtml(meta.environment.appOrigin)}</code></span>
        </div>
      </div>
      <div class="hero-badges">
        <span class="badge ${statusBadgeClass}">Overall: ${escapeHtml(meta.overallStatus)}</span>
        <span class="badge ${completenessBadgeClass}">${escapeHtml(meta.completenessLabel)}</span>
      </div>
    </header>

    <div class="scope-banner ${meta.isCompleteRegression ? "complete" : ""}">
      ${
        meta.isCompleteRegression
          ? `<strong>Complete Application Regression Verified:</strong> Scope <code>all</code> executed Unit, Database, Integration, Playwright (<code>@all</code>), and all 8 Phase 3 batches.`
          : `<strong>Partial / Targeted Execution Notice:</strong> ${escapeHtml(meta.completenessReasons.join(" · ") || "Not a full Phase 1–3 regression run.")} — unexecuted suites and batches remain marked <code>not-run</code> / <code>not-executed</code>.`
      }
    </div>

    <div class="kpi-grid">
      <div class="kpi"><div class="label">Granular Test Cases</div><div class="value">${workbookSummary.total}</div><div class="sub">P2: ${workbookSummary.phase2Total} · P3: ${workbookSummary.phase3GranularOriginal} + ${workbookSummary.phase3Supplemental} suppl.</div></div>
      <div class="kpi"><div class="label">Phase 3 Requirements</div><div class="value">${workbookSummary.phase3Requirements}</div><div class="sub">Verified: ${phase3Summary.reqVerdictCounts["VERIFIED WORKING"]} · Partial: ${phase3Summary.reqVerdictCounts.PARTIAL} · Blocked: ${phase3Summary.reqVerdictCounts.BLOCKED} · Unverified: ${phase3Summary.reqVerdictCounts.UNVERIFIED}</div></div>
      <div class="kpi"><div class="label">Execution Pass Rate</div><div class="value">${workbookSummary.executionPassRate === null ? "N/A" : `${workbookSummary.executionPassRate}%`}</div><div class="sub">${workbookSummary.passed + workbookSummary.flaky} passed of ${workbookSummary.executed} executed</div></div>
      <div class="kpi"><div class="label">Automation Coverage</div><div class="value">${workbookSummary.automationCoverageRate}%</div><div class="sub">${workbookSummary.fullyAutomated} automated · ${workbookSummary.partiallyAutomated} partial</div></div>
      <div class="kpi"><div class="label">Passed / Flaky</div><div class="value num-pass">${workbookSummary.passed}</div><div class="sub">Flaky: ${workbookSummary.flaky} · Variations: ${workbookSummary.parameterizedVariations}</div></div>
      <div class="kpi"><div class="label">Failed / Interrupted</div><div class="value num-fail">${workbookSummary.failed + workbookSummary.interrupted}</div><div class="sub">Failed: ${workbookSummary.failed} · Interrupted: ${workbookSummary.interrupted}</div></div>
      <div class="kpi"><div class="label">Blocked / Deferred</div><div class="value">${workbookSummary.blocked + workbookSummary.deferred}</div><div class="sub">Blocked: ${workbookSummary.blocked} · Deferred: ${workbookSummary.deferred} · Skipped: ${workbookSummary.skipped}</div></div>
      <div class="kpi"><div class="label">Not Executed</div><div class="value">${workbookSummary.notExecuted}</div><div class="sub">Design entries total (incl. reqs): ${workbookSummary.phase2Total + workbookSummary.phase3DesignEntries + workbookSummary.phase3Supplemental}</div></div>
    </div>

    <section class="card">
      <h2>Detailed Reports, Workbook & Phase 3 Evidence</h2>
      <p class="desc">Direct links to Phase 1–3 execution artifacts, Phase 3 Excel workbook, requirement reconciliation, defect logs, and Playwright reports.</p>
      <div class="links-row">
        ${reportLinks
          .map((link) =>
            link.exists
              ? `<a class="report-link" href="${escapeHtml(link.href)}" target="_blank" rel="noopener">${escapeHtml(link.label)}</a>`
              : `<span class="report-link disabled">${escapeHtml(link.label)} (not generated)</span>`,
          )
          .join("")}
      </div>
    </section>

    <section class="card">
      <h2>Execution Layer Results (Mutually Exclusive — No Double-Counting)</h2>
      <p class="desc">Total runner executions reported: <strong>${runnerSummary.total}</strong> (${runnerSummary.passed} passed, ${runnerSummary.failed} failed). Parameterized Phase 3 dataset variations (${workbookSummary.parameterizedVariations}) and requirement checks (${workbookSummary.phase3Requirements}) are tracked separately.</p>
      <table>
        <thead><tr><th>Layer</th><th>Suite Status</th><th>Total</th><th>Passed</th><th>Failed</th><th>Skipped</th><th>Blocked</th><th>Deferred</th><th>Flaky</th><th>Pass Rate</th><th>Duration</th></tr></thead>
        <tbody>
          ${runnerSummary.layers
            .map(
              (l) => `<tr>
                <td><strong>${escapeHtml(l.label)}</strong></td>
                <td><span class="badge ${l.suiteStatus === "passed" ? "badge-pass" : l.suiteStatus === "failed" ? "badge-fail" : "badge-warn"}">${escapeHtml(l.suiteStatus)}</span></td>
                <td>${l.total}</td>
                <td class="num-pass">${l.passed}</td>
                <td class="num-fail">${l.failed + l.interrupted}</td>
                <td>${l.skipped}</td>
                <td>${l.blocked}</td>
                <td>${l.deferred ?? 0}</td>
                <td>${l.flaky}</td>
                <td><strong>${l.passRate === null ? "N/A" : `${l.passRate}%`}</strong></td>
                <td>${formatDuration(l.durationMs)}</td>
              </tr>`,
            )
            .join("")}
        </tbody>
      </table>
    </section>

    <section class="card">
      <h2>Phase 3 Batch-Wise Execution Results</h2>
      <p class="desc">Independent breakdown of all 8 Phase 3 execution batches (${workbookSummary.phase3GranularOriginal} original + ${workbookSummary.phase3Supplemental} supplemental cases).</p>
      <table>
        <thead><tr><th>Batch</th><th>Status</th><th>Cases</th><th>Pass</th><th>Fail</th><th>Blocked</th><th>Deferred</th><th>Variations</th><th>Pass Rate</th><th>Artifact</th></tr></thead>
        <tbody>
          ${phase3Summary.batches
            .map(
              (b) => `<tr>
                <td><strong>${escapeHtml(b.label)}</strong><br/><span class="muted">${escapeHtml(b.sheet)}</span></td>
                <td><span class="badge ${b.status === "passed" ? "badge-pass" : b.status === "failed" ? "badge-fail" : "badge-warn"}">${escapeHtml(b.status)}</span></td>
                <td>${b.total}</td>
                <td class="num-pass">${b.pass}</td>
                <td class="num-fail">${b.fail}</td>
                <td>${b.blocked}</td>
                <td>${b.deferred}</td>
                <td>${b.variations}</td>
                <td><strong>${b.passRate === null ? "N/A" : `${b.passRate}%`}</strong></td>
                <td>${b.exists ? `<a class="report-link" href="${escapeHtml(b.href)}" target="_blank" rel="noopener">JSON</a>` : `<span class="muted">missing</span>`}</td>
              </tr>`,
            )
            .join("")}
        </tbody>
      </table>
    </section>

    <section class="card">
      <h2>Phase 3 Development Stages (3.1–3.16, incl. 3.8.1)</h2>
      <p class="desc">All 17 Phase 3 stages showing requirement-level reconciliation (654 checks) separately from granular test cases (1,092 + 9 supplemental).</p>
      <table>
        <thead><tr><th>Stage</th><th>Reqs Total</th><th>Req Verified</th><th>Req Fail/Partial</th><th>Req Blocked</th><th>Req Deferred</th><th>Req Unverified</th><th>Granular Total</th><th>Pass</th><th>Fail</th><th>Blocked</th><th>Deferred</th><th>Not Run</th><th>Pass Rate</th></tr></thead>
        <tbody>
          ${phase3Summary.stageBreakdown
            .map(
              (s) => `<tr>
                <td><strong>${escapeHtml(s.label)}</strong></td>
                <td>${s.reqTotal}</td>
                <td class="num-pass">${s.reqVerified}</td>
                <td class="num-fail">${s.reqFailed}</td>
                <td>${s.reqBlocked}</td>
                <td>${s.reqDeferred}</td>
                <td>${s.reqUnverified}</td>
                <td>${s.granularTotal}</td>
                <td class="num-pass">${s.pass}</td>
                <td class="num-fail">${s.fail}</td>
                <td>${s.blocked}</td>
                <td>${s.deferred}</td>
                <td>${s.notRun}</td>
                <td><strong>${s.passRate === null ? "N/A" : `${s.passRate}%`}</strong></td>
              </tr>`,
            )
            .join("")}
        </tbody>
      </table>
    </section>

    ${
      phase4Summary
        ? `<section class="card">
      <h2>Phase 4 QA Traceability, Batches (A–J) & Release Gates (DEF-01–DEF-10)</h2>
      <p class="desc">Baseline candidate: <code>${escapeHtml(phase4Summary.applicationBaseline?.shortCommit || "d53fc4d")}</code> (${escapeHtml(phase4Summary.sourceWorkbook)}). Strict separation of Codex disposition vs independent QA execution (<code>Not Run</code> until authorized execution).</p>
      ${phase4Summary.staleMismatchWarning ? `<div class="scope-banner">${escapeHtml(phase4Summary.staleMismatchWarning)}</div>` : ""}
      <div class="pill-grid">
        <div class="stat-pill"><strong>Requirements (381):</strong> QA Verified ${phase4Summary.reqVerdictCounts["VERIFIED WORKING"]} · Unverified ${phase4Summary.reqVerdictCounts.UNVERIFIED}</div>
        <div class="stat-pill"><strong>Codex Priority (61):</strong> ${phase4Summary.codexDispositionCounts.Partial ?? 52} Partial · ${phase4Summary.codexDispositionCounts.Unverified ?? 4} Unverified (incl. HC17) · ${phase4Summary.codexDispositionCounts.Deferred ?? 1} Deferred · ${phase4Summary.codexDispositionCounts.Blocked ?? 4} Blocked</div>
        <div class="stat-pill"><strong>Baseline Cases (122):</strong> ${phase4Summary.qaExecutionCounts.pass} Pass · ${phase4Summary.qaExecutionCounts.fail} Fail · ${phase4Summary.qaExecutionCounts.blocked} Blocked · ${phase4Summary.qaExecutionCounts.skipped} Skipped · ${phase4Summary.qaExecutionCounts.deferred} Deferred · ${phase4Summary.qaExecutionCounts.flaky} Flaky · ${phase4Summary.qaExecutionCounts.interrupted} Interrupted · ${phase4Summary.qaExecutionCounts.notRun} Not Run</div>
        <div class="stat-pill"><strong>Journeys & Regression:</strong> ${phase4Summary.e2eJourneysCount} E2E · ${phase4Summary.priorPhaseRegressionCount} Prior-Phase Reg · ${phase4Summary.plannedAdditionalCount} Planned Extra</div>
      </div>
      <table>
        <thead><tr><th>Batch</th><th>Scope & Stages</th><th>Status</th><th>Manual Cases</th><th>Reqs</th><th>Planned Extra</th><th>Pass</th><th>Fail</th><th>Blocked</th><th>Not Run</th><th>Pass Rate</th></tr></thead>
        <tbody>
          ${phase4Summary.batches
            .map(
              (b) => `<tr>
                <td><strong>Batch ${escapeHtml(b.batch)} — ${escapeHtml(b.name)}</strong></td>
                <td>${escapeHtml((b.stages || []).join(", "))}<br/><span class="muted">${escapeHtml(b.scope)}</span></td>
                <td><span class="badge ${b.status === "passed" ? "badge-pass" : b.status === "failed" ? "badge-fail" : b.status === "ready" ? "badge-info" : "badge-neutral"}">${escapeHtml(b.status)}</span></td>
                <td>${b.manualCaseCount}</td>
                <td>${b.requirementCount}</td>
                <td>${b.plannedAdditionalCount}</td>
                <td class="num-pass">${b.pass}</td>
                <td class="num-fail">${b.fail}</td>
                <td>${b.blocked}</td>
                <td>${b.notRun}</td>
                <td><strong>${b.passRate === null ? "N/A" : `${b.passRate}%`}</strong></td>
              </tr>`,
            )
            .join("")}
        </tbody>
      </table>
      <h3 style="margin:16px 0 8px;font-size:0.96rem;">Preserved Release Gates (DEF-01–DEF-10)</h3>
      <table>
        <thead><tr><th>Gate ID</th><th>Classification</th><th>Description</th></tr></thead>
        <tbody>
          ${phase4Summary.releaseGates
            .map(
              (g) => `<tr>
                <td><code>${escapeHtml(g.id)}</code></td>
                <td><span class="badge badge-warn">${escapeHtml(g.classification)}</span></td>
                <td>${escapeHtml(g.summary)}</td>
              </tr>`,
            )
            .join("")}
        </tbody>
      </table>
      ${
        phase4Summary.unresolvedValidationItems?.length
          ? `<h3 style="margin:16px 0 8px;font-size:0.96rem;">Unresolved Static / Framework Validation Items</h3>
      <table>
        <thead><tr><th>ID</th><th>Severity</th><th>Status</th><th>Summary & Resolution Criteria</th></tr></thead>
        <tbody>
          ${phase4Summary.unresolvedValidationItems
            .map(
              (u) => `<tr>
                <td><code>${escapeHtml(u.id)}</code></td>
                <td><span class="badge badge-warn">${escapeHtml(u.severity)}</span></td>
                <td><span class="badge badge-fail">${escapeHtml(u.status)}</span></td>
                <td>${escapeHtml(u.summary)}<br/><span class="muted">${escapeHtml(u.resolutionCriteria)}</span></td>
              </tr>`,
            )
            .join("")}
        </tbody>
      </table>`
          : ""
      }
    </section>`
        : ""
    }

    <section class="card">
      <h2>Security & Database Testing (SQL, RLS, RPC & Phase 3 Isolation)</h2>
      <p class="desc">Combines Phase 1–2 database integration assertions (<code>tests/*.integration.mjs</code>) with Phase 3 Batch 7 security & tenant isolation checks.</p>
      <div class="pill-grid">
        <div class="stat-pill"><strong>DB Leaf Tests Defined:</strong> ${databaseTesting.analysis.databaseTests}</div>
        <div class="stat-pill"><strong>DB Tests Executed:</strong> ${databaseTesting.layerStats?.total ?? 0}</div>
        <div class="stat-pill"><strong>SQL Assertions:</strong> ${databaseTesting.analysis.dbAssertions.sql}</div>
        <div class="stat-pill"><strong>RLS / Storage Policy Assertions:</strong> ${databaseTesting.analysis.dbAssertions.rls}</div>
        <div class="stat-pill"><strong>RPC Assertions:</strong> ${databaseTesting.analysis.dbAssertions.rpc}</div>
        <div class="stat-pill"><strong>Persistence / Integrity:</strong> ${databaseTesting.analysis.dbAssertions.persistenceIntegrity}</div>
        <div class="stat-pill"><strong>Phase 3 Security Batch (87):</strong> ${phase3Summary.securityBatch?.pass ?? 0} pass · ${phase3Summary.securityBatch?.fail ?? 0} fail · ${phase3Summary.securityBatch?.status ?? "not-run"}</div>
      </div>
      ${
        databaseTesting.tests.length
          ? `<table>
              <thead><tr><th>Database Integration Test</th><th>Status</th><th>SQL</th><th>RLS</th><th>RPC</th><th>Persistence</th><th>Duration</th></tr></thead>
              <tbody>
                ${databaseTesting.tests
                  .map(
                    (t) => `<tr>
                      <td><code>${escapeHtml(t.file)}${t.line ? `:${t.line}` : ""}</code><br/>${escapeHtml(t.name)}</td>
                      <td><span class="badge ${t.status === "passed" ? "badge-pass" : "badge-fail"}">${escapeHtml(t.status)}</span></td>
                      <td>${t.assertions?.sql ?? 0}</td>
                      <td>${t.assertions?.rls ?? 0}</td>
                      <td>${t.assertions?.rpc ?? 0}</td>
                      <td>${t.assertions?.persistenceIntegrity ?? 0}</td>
                      <td>${formatDuration(t.durationMs)}</td>
                    </tr>`,
                  )
                  .join("")}
              </tbody>
            </table>`
          : `<p class="muted">No database integration execution results available for this run (integration suite status: ${escapeHtml(databaseTesting.layerStats?.suiteStatus ?? "not-run")}).</p>`
      }
    </section>

    <div class="grid-2">
      <section class="card">
        <h2>Phase-wise Breakdown</h2>
        <p class="desc">Phase 2 baseline, Phase 3 granular cases, and Phase 3 requirement checks shown separately without double-counting.</p>
        <table>
          <thead><tr><th>Phase</th><th>Total</th><th>Automated</th><th>Pass</th><th>Fail</th><th>Skip</th><th>Block</th><th>Defer</th><th>Flaky</th><th>Not Run</th><th>Pass Rate</th></tr></thead>
          <tbody>${renderSummaryRows(breakdowns.phase)}</tbody>
        </table>
      </section>

      <section class="card">
        <h2>Testing Categories (Consolidated)</h2>
        <p class="desc">Positive, Negative, Boundary, Security, Concurrency, and Other across Phase 1–3 granular cases.</p>
        <table>
          <thead><tr><th>Category</th><th>Total</th><th>Automated</th><th>Pass</th><th>Fail</th><th>Skip</th><th>Block</th><th>Defer</th><th>Flaky</th><th>Not Run</th><th>Pass Rate</th></tr></thead>
          <tbody>${renderSummaryRows(breakdowns.testingCategory)}</tbody>
        </table>
      </section>
    </div>

    <div class="grid-2">
      <section class="card">
        <h2>Module & Stage-wise Results</h2>
        <p class="desc">Grouped by Phase 2 modules (2.1–2.10) and all 17 Phase 3 stages (3.1–3.16 incl. 3.8.1).</p>
        <table>
          <thead><tr><th>Module / Stage</th><th>Total</th><th>Automated</th><th>Pass</th><th>Fail</th><th>Skip</th><th>Block</th><th>Defer</th><th>Flaky</th><th>Not Run</th><th>Pass Rate</th></tr></thead>
          <tbody>${renderSummaryRows(breakdowns.module)}</tbody>
        </table>
      </section>

      <section class="card">
        <h2>Detailed Test Types</h2>
        <p class="desc">Granular test types across Phase 1–3 without double counting.</p>
        <table>
          <thead><tr><th>Test Type</th><th>Total</th><th>Automated</th><th>Pass</th><th>Fail</th><th>Skip</th><th>Block</th><th>Defer</th><th>Flaky</th><th>Not Run</th><th>Pass Rate</th></tr></thead>
          <tbody>${renderSummaryRows(breakdowns.testType)}</tbody>
        </table>
      </section>
    </div>

    <section class="card">
      <h2>Failures, Blocked, Deferred & Interrupted Details (${failures.length} runner/defect issues · ${nonPassedEntries.length} non-passed cases)</h2>
      <p class="desc">Redacted diagnostic records from failed tests, Phase 3 defects, blocked suites, and deferred/blocked workbook items.</p>
      ${
        failures.length === 0
          ? `<p class="num-pass">No runner failures, defects, or interrupted suites in the current evidence.</p>`
          : `<table>
              <thead><tr><th>Status</th><th>Test Case / Suite</th><th>Module / Req</th><th>Failed Step</th><th>Expected vs Actual & Error</th><th>Reference</th></tr></thead>
              <tbody>
                ${failures
                  .map(
                    (f) => `<tr>
                      <td><span class="badge ${f.finalStatus === "failed" || f.finalStatus === "interrupted" ? "badge-fail" : "badge-warn"}">${escapeHtml(f.finalStatus)}</span></td>
                      <td><strong>${escapeHtml(f.testCaseId)}</strong><br/><span class="muted">${formatDuration(f.durationMs)}</span></td>
                      <td>${escapeHtml(f.module)}<br/><span class="muted">${escapeHtml(f.requirementId)} / ${escapeHtml(f.scenarioId)}</span></td>
                      <td>${escapeHtml(f.failedTestStep ?? "—")}</td>
                      <td>
                        ${f.expectedResult ? `<div><strong>Expected:</strong> ${escapeHtml(f.expectedResult)}</div>` : ""}
                        ${f.actualResult ? `<div><strong>Actual:</strong> ${escapeHtml(f.actualResult)}</div>` : ""}
                        ${f.assertionError ? `<pre class="err">${escapeHtml(f.assertionError)}</pre>` : ""}
                      </td>
                      <td><code>${escapeHtml(f.scriptReference)}</code></td>
                    </tr>`,
                  )
                  .join("")}
              </tbody>
            </table>`
      }
      ${
        nonPassedEntries.length > 0
          ? `<h3 style="margin:16px 0 8px;font-size:0.96rem;">Non-Passed Granular Cases (${nonPassedEntries.length})</h3>
             <table>
               <thead><tr><th>Status</th><th>Case ID</th><th>Phase / Stage</th><th>Requirement</th><th>Title & Reason</th><th>Reference</th></tr></thead>
               <tbody>
                 ${nonPassedEntries
                   .map(
                     (e) => `<tr>
                       <td><span class="badge ${e.status === "failed" ? "badge-fail" : e.status === "deferred" ? "badge-info" : "badge-warn"}">${escapeHtml(e.status)}</span></td>
                       <td><code>${escapeHtml(e.testCaseId)}</code></td>
                       <td>${escapeHtml(e.phase)} · ${escapeHtml(e.stage)}</td>
                       <td><code>${escapeHtml(e.requirementId)}</code></td>
                       <td>${escapeHtml(e.title)}<br/><span class="muted">${escapeHtml(e.reason)}</span></td>
                       <td><code>${escapeHtml(e.reference)}</code></td>
                     </tr>`,
                   )
                   .join("")}
               </tbody>
             </table>`
          : ""
      }
    </section>

    <div class="grid-2">
      <section class="card">
        <h2>Coverage Gaps (${coverageGaps.length})</h2>
        <p class="desc">Cases classified as Not automated, Partially automated, Manual only, Blocked, or Deferred.</p>
        <table>
          <thead><tr><th>Test Case</th><th>Phase / Priority</th><th>Automation</th><th>Gap Notes</th></tr></thead>
          <tbody>
            ${coverageGaps
              .slice(0, 100)
              .map(
                (g) => `<tr>
                  <td><code>${escapeHtml(g.testCaseId)}</code><br/><span class="muted">${escapeHtml(g.title)}</span></td>
                  <td>${escapeHtml(g.phase)} (${escapeHtml(g.priority)})</td>
                  <td><span class="badge badge-warn">${escapeHtml(g.coverageStatus)}</span></td>
                  <td>${escapeHtml(g.notes || "Pending automation implementation.")}</td>
                </tr>`,
              )
              .join("")}
          </tbody>
        </table>
        ${coverageGaps.length > 100 ? `<p class="muted">Showing top 100 of ${coverageGaps.length} coverage gap items. Use the Explorer below to inspect all.</p>` : ""}
      </section>

      <section class="card">
        <h2>Release Gates & Blockers (${releaseBlockers.length})</h2>
        <p class="desc">Release-gate, manual governance, blocked, and deferred items tracked separately from passed counts.</p>
        <table>
          <thead><tr><th>ID</th><th>Scope / Gate</th><th>Exec Status</th><th>Details</th></tr></thead>
          <tbody>
            ${releaseBlockers
              .slice(0, 100)
              .map(
                (b) => `<tr>
                  <td><code>${escapeHtml(b.testCaseId)}</code><br/><span class="muted">${escapeHtml(b.title)}</span></td>
                  <td>${escapeHtml(b.scopeGate)} (${escapeHtml(b.priority)})</td>
                  <td><span class="badge ${b.executionStatus === "blocked" || b.executionStatus === "failed" ? "badge-fail" : b.executionStatus === "deferred" ? "badge-info" : "badge-neutral"}">${escapeHtml(b.executionStatus)}</span></td>
                  <td>${escapeHtml(b.notes)}</td>
                </tr>`,
              )
              .join("")}
          </tbody>
        </table>
      </section>
    </div>

    <section class="card">
      <h2>Traceability Matrix & Test Case Explorer</h2>
      <p class="desc">Search and filter all ${model.cases.length} Phase 1–3 entries (132 Phase 2 + 1,746 Phase 3 workbook entries + ${workbookSummary.phase3Supplemental} supplemental search cases).</p>
      <div class="filters">
        <input id="searchInput" type="search" placeholder="Search by Case ID, Requirement, Stage, Title, or Script…" aria-label="Search test cases" />
        <select id="phaseFilter" aria-label="Filter by phase"><option value="">All phases</option></select>
        <select id="sheetFilter" aria-label="Filter by workbook pack"><option value="">All packs / sheets</option></select>
        <select id="categoryFilter" aria-label="Filter by category"><option value="">All categories</option></select>
        <select id="coverageFilter" aria-label="Filter by automation status"><option value="">All automation statuses</option></select>
        <select id="statusFilter" aria-label="Filter by execution status"><option value="">All execution statuses</option></select>
        <select id="limitFilter" aria-label="Rows to display"><option value="200">Show 200 rows</option><option value="500">Show 500 rows</option><option value="all">Show all</option></select>
        <button id="resetFilters" type="button">Reset</button>
      </div>
      <p class="muted" id="matchCount"></p>
      <table>
        <thead>
          <tr><th>Phase / Stage</th><th>Req / Sheet</th><th>Case ID</th><th>Title</th><th>Category</th><th>Automation</th><th>Mode / Layer</th><th>Execution</th><th>References / Notes</th></tr>
        </thead>
        <tbody id="casesBody"></tbody>
      </table>
    </section>
  </div>

  <script id="qa-dashboard-data" type="application/json">${embeddedJson}</script>
  <script>
    (function () {
      const model = JSON.parse(document.getElementById("qa-dashboard-data").textContent);
      const cases = model.cases || [];
      const searchEl = document.getElementById("searchInput");
      const phaseEl = document.getElementById("phaseFilter");
      const sheetEl = document.getElementById("sheetFilter");
      const catEl = document.getElementById("categoryFilter");
      const covEl = document.getElementById("coverageFilter");
      const statusEl = document.getElementById("statusFilter");
      const limitEl = document.getElementById("limitFilter");
      const resetEl = document.getElementById("resetFilters");
      const bodyEl = document.getElementById("casesBody");
      const countEl = document.getElementById("matchCount");

      function populate(select, values) {
        for (const value of [...new Set(values)].filter(Boolean).sort()) {
          const opt = document.createElement("option");
          opt.value = value;
          opt.textContent = value;
          select.appendChild(opt);
        }
      }

      populate(phaseEl, cases.map((c) => c.phase));
      populate(sheetEl, cases.map((c) => c.sheet));
      populate(catEl, cases.map((c) => c.testingCategory));
      populate(covEl, cases.map((c) => c.coverageStatus));
      populate(statusEl, cases.map((c) => c.executionStatus));

      function esc(value) {
        return String(value || "")
          .replaceAll("&", "&amp;")
          .replaceAll("<", "&lt;")
          .replaceAll(">", "&gt;")
          .replaceAll('"', "&quot;");
      }

      function badgeClass(status) {
        if (status === "passed" || status === "Automated") return "badge-pass";
        if (status === "failed" || status === "blocked" || status === "interrupted") return "badge-fail";
        if (status === "flaky" || status === "Partially automated" || status === "Manual / Env Blocked") return "badge-warn";
        if (status === "deferred" || status === "Deferred") return "badge-info";
        return "badge-neutral";
      }

      function render() {
        const q = searchEl.value.trim().toLowerCase();
        const phase = phaseEl.value;
        const sheet = sheetEl.value;
        const cat = catEl.value;
        const cov = covEl.value;
        const status = statusEl.value;
        const limitVal = limitEl.value;

        const filtered = cases.filter((c) => {
          if (phase && c.phase !== phase) return false;
          if (sheet && c.sheet !== sheet) return false;
          if (cat && c.testingCategory !== cat) return false;
          if (cov && c.coverageStatus !== cov) return false;
          if (status && c.executionStatus !== status) return false;
          if (!q) return true;
          const haystack = [c.testCaseId, c.requirementId, c.scenarioId, c.title, c.moduleName, c.stage, c.sheet, c.notes, ...(c.automationReferences || [])]
            .join(" ")
            .toLowerCase();
          return haystack.includes(q);
        });

        const maxRows = limitVal === "all" ? filtered.length : Number.parseInt(limitVal, 10) || 200;
        const shown = filtered.slice(0, maxRows);
        countEl.textContent = "Showing " + shown.length + " of " + filtered.length + " matching entries (" + cases.length + " total)";
        bodyEl.innerHTML = shown
          .map((c) => {
            const refs = (c.automationReferences || []).map((r) => "<code>" + esc(r) + "</code>").join("<br/>") || '<span class="muted">—</span>';
            const noteHtml = c.notes ? "<br/><span class='muted'>" + esc(c.notes) + "</span>" : "";
            return "<tr>" +
              "<td>" + esc(c.phase) + "<br/><span class='muted'>Stage " + esc(c.stage) + "</span></td>" +
              "<td><code>" + esc(c.requirementId) + "</code><br/><span class='muted'>" + esc(c.sheet) + "</span></td>" +
              "<td><code>" + esc(c.testCaseId) + "</code></td>" +
              "<td>" + esc(c.title) + "</td>" +
              "<td>" + esc(c.testingCategory) + " <span class='muted'>(" + esc(c.testType) + ")</span></td>" +
              "<td><span class='badge " + badgeClass(c.coverageStatus) + "'>" + esc(c.coverageStatus) + "</span></td>" +
              "<td>" + esc(c.executionLayer) + "</td>" +
              "<td><span class='badge " + badgeClass(c.executionStatus) + "'>" + esc(c.executionStatus) + "</span></td>" +
              "<td>" + refs + noteHtml + "</td>" +
            "</tr>";
          })
          .join("");
      }

      for (const el of [searchEl, phaseEl, sheetEl, catEl, covEl, statusEl, limitEl]) {
        el.addEventListener("input", render);
        el.addEventListener("change", render);
      }
      resetEl.addEventListener("click", () => {
        searchEl.value = "";
        phaseEl.value = "";
        sheetEl.value = "";
        catEl.value = "";
        covEl.value = "";
        statusEl.value = "";
        limitEl.value = "200";
        render();
      });
      render();
    })();
  </script>
</body>
</html>
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { outPath, model } = generateDashboard();
  console.log(
    `Dashboard generated at ${outPath} (granular: ${model.workbookSummary.total}, reqs: ${model.workbookSummary.phase3Requirements}, executed tests: ${model.runnerSummary.total}, status: ${model.meta.overallStatus}).`,
  );
}
