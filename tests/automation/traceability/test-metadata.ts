import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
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
  phase?: string;
  batch?: string;
  tags?: string[];
  requirementIds?: string[];
  testCaseIds?: string[];
  coverageClass?: string;
  manualGate?: string;
}

export function attachTraceability(testInfo: TestInfo, meta: TestCaseAnnotation): void {
  const reqList = meta.requirementIds?.length ? meta.requirementIds.join(",") : meta.requirementId;
  const tcList = meta.testCaseIds?.length ? meta.testCaseIds.join(",") : meta.testCaseId;
  testInfo.annotations.push(
    { type: "module", description: meta.module },
    { type: "requirementId", description: reqList },
    { type: "scenarioId", description: meta.scenarioId },
    { type: "testCaseId", description: tcList },
  );
  if (meta.expectedResult) {
    testInfo.annotations.push({ type: "expectedResult", description: meta.expectedResult });
  }
  if (meta.phase) {
    testInfo.annotations.push({ type: "phase", description: meta.phase });
  }
  if (meta.batch) {
    testInfo.annotations.push({ type: "batch", description: meta.batch });
  }
  if (meta.tags?.length) {
    testInfo.annotations.push({ type: "tags", description: meta.tags.join(",") });
  }
  if (meta.coverageClass) {
    testInfo.annotations.push({ type: "coverageClass", description: meta.coverageClass });
  }
  if (meta.manualGate) {
    testInfo.annotations.push({ type: "manualGate", description: meta.manualGate });
  }
}

export function markBlocked(testInfo: TestInfo, reason: string): void {
  testInfo.annotations.push({ type: "blocked", description: reason });
}

export interface Phase4TraceabilityManifest {
  schemaVersion: number;
  phase: string;
  sourceWorkbook: string;
  applicationBaseline: {
    branch: string;
    commit: string;
    shortCommit: string;
    dispositionNote: string;
  };
  summary: {
    totalRequirements: number;
    totalManualCases: number;
    e2eJourneysCount: number;
    phase416AllCount: number;
    priorPhaseRegressionCount: number;
    plannedAdditionalScenariosCount: number;
    codexDispositionCounts: Record<string, number>;
    qaExecutionCounts: Record<string, number>;
  };
  releaseGates: Array<{ id: string; classification: string; summary: string }>;
  unresolvedValidationItems?: Array<{
    id: string;
    severity: string;
    status: string;
    summary: string;
    resolutionCriteria: string;
  }>;
  batches: Array<{
    batch: string;
    name: string;
    stages: string[];
    manualCaseCount: number;
    requirementCount: number;
    plannedAdditionalCount: number;
    executionStatus: string;
  }>;
  requirements: Array<{
    requirementId: string;
    stage: string;
    stageLabel: string;
    text: string;
    mappedCaseIds: string[];
    verificationMethods: string;
    codexDisposition: string;
    isPriority61: boolean;
    isHc17Priority: boolean;
    plannedBatch: string;
    qaExecutionStatus: string;
    qaVerdict: string;
  }>;
  cases: Array<{
    testCaseId: string;
    sheet: string;
    stage: string;
    requirementIds: string[];
    title: string;
    testType: string;
    priority: string;
    plannedBatch: string;
    coverageClass: string;
    executionStatus: string;
    touchesPriority61: boolean;
    touchesHc17: boolean;
  }>;
  plannedAdditionalScenarios: Array<{
    id: string;
    requirementIds: string[];
    batch: string;
    stage: string;
    category: string;
    tags: string[];
    title: string;
    executionStatus: string;
  }>;
}

export function loadPhase4Traceability(repoRoot: string): Phase4TraceabilityManifest | null {
  const filePath = resolve(repoRoot, "tests/automation/traceability/phase4-traceability.json");
  if (!existsSync(filePath)) return null;
  return JSON.parse(readFileSync(filePath, "utf8")) as Phase4TraceabilityManifest;
}
