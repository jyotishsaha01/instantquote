import { test, expect } from "@playwright/test";
import { loadQaEnvironment, resolveRepoRoot } from "../../config/env.ts";
import {
  DEFAULT_PHASE4_SEED,
  calculateConversionRates,
  calculateItemizedQuotation,
  createSeededPrng,
} from "../../helpers/financial-oracle.ts";
import { attachTraceability, loadPhase4Traceability } from "../../traceability/test-metadata.ts";

test.describe("Phase 4 Batch A — Framework Foundation & Traceability Skeleton", () => {
  test(
    "P4-FND-TRACE-01: Phase 4 traceability manifest accounts for 381 requirements and 122 Not Run cases @phase4 @smoke @regression",
    async ({}, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "A",
        module: "4.0 Framework Foundation",
        requirementId: "RT01",
        scenarioId: "Traceability Integrity",
        testCaseId: "P4-FND-TRACE-01",
        tags: ["@phase4", "@smoke", "@regression"],
      });

      const repoRoot = resolveRepoRoot();
      const manifest = loadPhase4Traceability(repoRoot);
      expect(manifest).not.toBeNull();
      expect(manifest!.summary.totalRequirements).toBe(381);
      expect(manifest!.summary.totalManualCases).toBe(122);
      expect(manifest!.summary.e2eJourneysCount).toBe(25);
      expect(manifest!.summary.priorPhaseRegressionCount).toBe(12);
      expect(manifest!.summary.codexDispositionCounts.PriorityTotal).toBe(61);
      expect(manifest!.releaseGates).toHaveLength(10);
      expect(manifest!.requirements.some((r) => r.requirementId === "HC17" && r.isHc17Priority)).toBe(true);
    },
  );

  test(
    "P4-FND-ORACLE-01: Independent fixed-point pricing, analytics and seeded PRNG oracle @phase4 @pricing @analytics @exploratory",
    async ({}, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "A",
        module: "4.0 Financial & Chaos Oracle",
        requirementId: "ES15,QM08,BA10",
        scenarioId: "Independent Oracle",
        testCaseId: "P4-FND-ORACLE-01",
        tags: ["@phase4", "@pricing", "@analytics", "@exploratory"],
      });

      const base = calculateItemizedQuotation({
        items: [
          { label: "Signature package", quantity: 1, unitCents: 149_900 },
          { label: "Cinematic film", quantity: 1, unitCents: 65_000 },
          { label: "Heirloom album", quantity: 1, unitCents: 20_000 },
        ],
      });
      expect(base.totalCents).toBe(234_900);

      const discounted = calculateItemizedQuotation({
        items: [{ label: "Wedding subtotal", quantity: 1, unitCents: 234_900 }],
        discountPercent: 10,
      });
      expect(discounted.discountCents).toBe(23_490);
      expect(discounted.totalCents).toBe(211_410);

      const twentyFivePct = calculateItemizedQuotation({
        items: [{ label: "Package", quantity: 1, unitCents: 199_900 }],
        discountPercent: 25,
      });
      expect(twentyFivePct.discountCents).toBe(49_975);

      const analytics = calculateConversionRates(1350, 187, 74);
      expect(analytics.enquiryRatePercent).toBe(13.9);

      const rngA = createSeededPrng(DEFAULT_PHASE4_SEED);
      const rngB = createSeededPrng(DEFAULT_PHASE4_SEED);
      expect([rngA(), rngA(), rngA()]).toEqual([rngB(), rngB(), rngB()]);
    },
  );

  test(
    "P4-FND-ENV-01: Environment loader enforces loopback safety against non-production targets @phase4 @security @integration @enquiry @quotation @conversion @email @performance",
    async ({}, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "A",
        module: "4.0 Safety Harness",
        requirementId: "SP01",
        scenarioId: "Environment Safety",
        testCaseId: "P4-FND-ENV-01",
        tags: [
          "@phase4",
          "@security",
          "@integration",
          "@enquiry",
          "@quotation",
          "@conversion",
          "@email",
          "@performance",
        ],
      });

      const qaEnv = loadQaEnvironment({ discoveryOnly: true });
      expect(["127.0.0.1", "localhost", "::1", "[::1]", "0.0.0.0"]).toContain(qaEnv.host.toLowerCase());
    },
  );
});
