import type { TestInfo } from "@playwright/test";

export type CoverageStatus =
  | "Automated"
  | "Partially automated"
  | "Not automated"
  | "Manual only"
  | "Deferred"
  | "Blocked";

export interface TraceabilityEntry {
  phase: string;
  requirementId: string;
  scenarioId: string;
  testCaseId: string;
  title: string;
  scopeGate: string;
  priority: string;
  testType: string;
  coverageStatus: CoverageStatus;
  executionLayer: string;
  automationReferences: string[];
  notes: string;
}

export interface TestCaseAnnotation {
  module: string;
  requirementId: string;
  scenarioId: string;
  testCaseId: string;
  expectedResult?: string;
}

export function attachTraceability(testInfo: TestInfo, meta: TestCaseAnnotation): void {
  testInfo.annotations.push(
    { type: "module", description: meta.module },
    { type: "requirementId", description: meta.requirementId },
    { type: "scenarioId", description: meta.scenarioId },
    { type: "testCaseId", description: meta.testCaseId },
  );
  if (meta.expectedResult) {
    testInfo.annotations.push({ type: "expectedResult", description: meta.expectedResult });
  }
}

export function markBlocked(testInfo: TestInfo, reason: string): void {
  testInfo.annotations.push({ type: "blocked", description: reason });
}
