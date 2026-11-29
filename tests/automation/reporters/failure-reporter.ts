import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import type {
  FullConfig,
  FullResult,
  Reporter,
  Suite,
  TestCase,
  TestResult,
  TestStep,
} from "@playwright/test/reporter";

type OutcomeStatus = "failed" | "flaky" | "skipped" | "blocked" | "interrupted";

interface FailureRecord {
  runId: string;
  timestamp: string;
  gitCommit: string;
  module: string;
  requirementId: string;
  scenarioId: string;
  testCaseId: string;
  failedTestStep: string | null;
  expectedResult: string | null;
  actualResult: string | null;
  assertionError: string | null;
  stackTrace: string | null;
  scriptReference: string;
  durationMs: number;
  finalStatus: OutcomeStatus;
}

const ANSI_PATTERN = /\u001b\[[0-9;]*m/gu;

function stripAnsi(value: string): string {
  return value.replace(ANSI_PATTERN, "");
}

function collectSensitiveSecrets(): string[] {
  return [
    process.env.SUPABASE_SECRET_KEY,
    process.env.SUPABASE_PUBLISHABLE_KEY,
    process.env.INSTANTQUOTE_TEST_DB_URL,
  ].filter((value): value is string => Boolean(value && value.length >= 8));
}

export function redactSensitive(raw: string | null | undefined, secrets: string[]): string | null {
  if (!raw) return null;
  let sanitized = stripAnsi(raw);
  for (const secret of secrets) {
    sanitized = sanitized.replaceAll(secret, "[REDACTED]");
  }
  return sanitized
    .replace(/sb_secret_[A-Za-z0-9_-]+/gu, "[REDACTED_SECRET_KEY]")
    .replace(/sb_publishable_[A-Za-z0-9_-]+/gu, "[REDACTED_PUBLISHABLE_KEY]")
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/giu, "Bearer [REDACTED_TOKEN]")
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/gu, "[REDACTED_JWT]")
    .replace(/postgres(?:ql)?:\/\/[^\s"'`]+/giu, "postgresql://[REDACTED_DB_URL]")
    .replace(/(token_hash|token|password|currentPassword|secret)=([^\s&"'`]+)/giu, "$1=[REDACTED]")
    .replace(/(Cookie|Authorization)\s*:\s*[^\r\n"']+/giu, "$1: [REDACTED]");
}

function resolveGitCommit(repoRoot: string): string {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: repoRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "unknown";
  }
}

function findFailedStepPath(steps: TestStep[]): string[] {
  for (const step of steps) {
    if (step.error) {
      const nested = findFailedStepPath(step.steps);
      return nested.length ? [step.title, ...nested] : [step.title];
    }
    const nested = findFailedStepPath(step.steps);
    if (nested.length) {
      return [step.title, ...nested];
    }
  }
  return [];
}

function extractExpectedActual(cleanError: string | null): { expected: string | null; actual: string | null } {
  if (!cleanError) return { expected: null, actual: null };
  const expectedMatch = /^(?:Expected|Expected pattern|Expected substring|Expected value)\s*:\s*(.+)$/mu.exec(cleanError);
  const receivedMatch = /^(?:Received|Received string|Actual)\s*:\s*(.+)$/mu.exec(cleanError);
  return {
    expected: expectedMatch?.[1]?.trim() ?? null,
    actual: receivedMatch?.[1]?.trim() ?? null,
  };
}

function annotationValue(test: TestCase, type: string): string | undefined {
  return test.annotations.find((item) => item.type === type)?.description;
}

function resolveIdsFromTitle(title: string): string {
  const matches = title.match(/TC-[A-Z0-9.-]+/gu);
  return matches?.length ? matches.join(", ") : "UNMAPPED";
}

function resolveFinalStatus(test: TestCase, result: TestResult): OutcomeStatus | null {
  if (annotationValue(test, "blocked")) return "blocked";
  const outcome = test.outcome();
  if (outcome === "flaky") return "flaky";
  if (outcome === "skipped") return "skipped";
  if (result.status === "interrupted") return "interrupted";
  if (outcome === "unexpected" || result.status === "failed" || result.status === "timedOut") {
    return "failed";
  }
  return null;
}

function csvCell(value: string | number | null): string {
  const raw = value === null ? "" : String(value);
  const safe = /^[=+\-@\t\r]/u.test(raw) ? `'${raw}` : raw;
  return `"${safe.replaceAll('"', '""')}"`;
}

export default class FailureReporter implements Reporter {
  private readonly runId = process.env.QA_RUN_ID || randomUUID();
  private readonly timestamp = new Date().toISOString();
  private readonly repoRoot = resolve(import.meta.dirname, "../../..");
  private readonly secrets = collectSensitiveSecrets();
  private readonly records = new Map<string, FailureRecord>();
  private totalTests = 0;
  private gitCommit = "unknown";

  onBegin(_config: FullConfig, suite: Suite): void {
    this.gitCommit = resolveGitCommit(this.repoRoot);
    this.totalTests = suite.allTests().length;
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    const finalStatus = resolveFinalStatus(test, result);
    if (!finalStatus) {
      this.records.delete(test.id);
      return;
    }

    const failedStepPath = findFailedStepPath(result.steps);
    const firstError = result.errors[0] ?? result.error;
    const rawMessage = firstError?.message ?? annotationValue(test, "blocked") ?? null;
    const redactedError = redactSensitive(rawMessage, this.secrets);
    const redactedStack = redactSensitive(firstError?.stack ?? null, this.secrets);
    const parsed = extractExpectedActual(redactedError);

    const scriptPath = relative(this.repoRoot, test.location.file).replaceAll("\\", "/");
    const scriptReference = `${scriptPath}:${test.location.line}`;
    const moduleName = annotationValue(test, "module") ?? (scriptPath.split("/").slice(-2, -1)[0] || "general");
    const expectedFromAnnotation = redactSensitive(annotationValue(test, "expectedResult"), this.secrets);

    this.records.set(test.id, {
      runId: this.runId,
      timestamp: this.timestamp,
      gitCommit: this.gitCommit,
      module: moduleName,
      requirementId: annotationValue(test, "requirementId") ?? "UNMAPPED",
      scenarioId: annotationValue(test, "scenarioId") ?? "UNMAPPED",
      testCaseId: annotationValue(test, "testCaseId") ?? resolveIdsFromTitle(test.title),
      failedTestStep: redactSensitive(failedStepPath.length ? failedStepPath.join(" > ") : null, this.secrets),
      expectedResult: expectedFromAnnotation ?? parsed.expected,
      actualResult: parsed.actual,
      assertionError: redactedError,
      stackTrace: redactedStack,
      scriptReference,
      durationMs: Math.round(result.duration),
      finalStatus,
    });
  }

  onEnd(result: FullResult): void {
    const reportsDir = resolve(this.repoRoot, "reports");
    mkdirSync(reportsDir, { recursive: true });

    const issues = [...this.records.values()];
    const jsonPayload = {
      runId: this.runId,
      timestamp: this.timestamp,
      gitCommit: this.gitCommit,
      overallStatus: result.status,
      totalTests: this.totalTests,
      issueCount: issues.length,
      issues,
    };

    writeFileSync(resolve(reportsDir, "failed-tests.json"), JSON.stringify(jsonPayload, null, 2) + "\n", "utf8");

    const headers = [
      "runId",
      "timestamp",
      "gitCommit",
      "module",
      "requirementId",
      "scenarioId",
      "testCaseId",
      "failedTestStep",
      "expectedResult",
      "actualResult",
      "assertionError",
      "stackTrace",
      "scriptReference",
      "durationMs",
      "finalStatus",
    ];

    const csvLines = [
      headers.join(","),
      ...issues.map((item) =>
        [
          item.runId,
          item.timestamp,
          item.gitCommit,
          item.module,
          item.requirementId,
          item.scenarioId,
          item.testCaseId,
          item.failedTestStep,
          item.expectedResult,
          item.actualResult,
          item.assertionError,
          item.stackTrace,
          item.scriptReference,
          item.durationMs,
          item.finalStatus,
        ]
          .map(csvCell)
          .join(","),
      ),
    ];

    writeFileSync(resolve(reportsDir, "failed-tests.csv"), csvLines.join("\n") + "\n", "utf8");

    for (const file of ["results.json", "junit.xml"]) {
      const target = resolve(reportsDir, file);
      if (existsSync(target)) {
        const sanitized = redactSensitive(readFileSync(target, "utf8"), this.secrets);
        if (sanitized !== null) writeFileSync(target, sanitized, "utf8");
      }
    }
  }
}
