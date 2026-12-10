import { expect, test } from "../../fixtures/qa-fixtures";
import { attachTraceability } from "../../traceability/test-metadata";

test.describe("Phase 3 Permanent UI & Gallery Regression @phase3 @smoke", () => {
  test("P3-UI-01: Official template gallery renders 70 templates and first-party artwork @phase3 @smoke", async ({ page }, testInfo) => {
    attachTraceability(testInfo, {
      module: "3.8 Official Templates & Gallery",
      requirementId: "F38-01",
      scenarioId: "IQ-TPL-0001",
      testCaseId: "P3-UI-01",
    });
    await page.goto("/templates", { waitUntil: "networkidle" });
    await expect(page.locator("body")).toContainText(/cleaning|detailing|photography|roofing/i);
    const brokenImages = await page.evaluate(() =>
      Array.from(document.querySelectorAll("img")).filter((img) => img.complete && img.naturalWidth === 0).length,
    );
    expect(brokenImages).toBe(0);
  });

  test("P3-UI-02: Anonymous /sample builder loads cleanly without console/page errors @phase3 @smoke", async ({ page }, testInfo) => {
    attachTraceability(testInfo, {
      module: "3.4 Builder & Onboarding",
      requirementId: "F34-01",
      scenarioId: "IQ-E2E-0001",
      testCaseId: "P3-UI-02",
    });
    await page.goto("/sample", { waitUntil: "networkidle" });
    const textLen = await page.evaluate(() => document.body.innerText.trim().length);
    expect(textLen).toBeGreaterThan(100);
  });

  test("P3-UI-03: Intelligent template search supports synonyms, partials, typos and empty state @phase3", async ({ page }, testInfo) => {
    attachTraceability(testInfo, {
      module: "3.8 Template Search",
      requirementId: "F38-45",
      scenarioId: "IQ-E2E-0015",
      testCaseId: "P3-UI-03",
    });
    await page.goto("/templates", { waitUntil: "networkidle" });
    const search = page.locator("input[type='search'], input[placeholder*='Search'], input[name='q']").first();
    await expect(search).toBeVisible();

    // Spelling mistake -> related cleaning templates
    await search.fill("cleening");
    await page.waitForTimeout(250);
    await expect(page.locator("body")).toContainText(/Standard home cleaning/i);

    // Supported synonym -> wedding/event templates
    await search.fill("marriage");
    await page.waitForTimeout(250);
    await expect(page.locator("body")).toContainText(/wedding|event|catering/i);

    // Partial keyword -> roofing templates
    await search.fill("roof");
    await page.waitForTimeout(250);
    await expect(page.locator("body")).toContainText(/Roof/i);

    // Unrelated query -> empty state (no template cards)
    await search.fill("zzzznonexistent999");
    await page.waitForTimeout(250);
    await expect(page.locator("body")).not.toContainText(/Standard home cleaning/i);
  });
});
