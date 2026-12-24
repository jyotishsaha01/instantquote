import type { FullConfig, Reporter, Suite, TestCase, TestResult } from "@playwright/test/reporter";

const browsers = ["chromium", "firefox", "webkit"];
type BrowserProgress = { total: number; passed: number; failed: number; skipped: number };

export default class CiProgress implements Reporter {
  private counts = new Map<string, BrowserProgress>();

  onBegin(_config: FullConfig, suite: Suite) {
    for (const test of suite.allTests()) {
      const browser = test.parent.project()?.name ?? "";
      if (!browsers.includes(browser)) continue;
      const counts = this.counts.get(browser) ?? { total: 0, passed: 0, failed: 0, skipped: 0 };
      counts.total += 1;
      this.counts.set(browser, counts);
    }
  }

  onTestBegin(test: TestCase) {
    const browser = test.parent.project()?.name ?? "";
    const counts = this.counts.get(browser);
    if (counts && counts.passed + counts.failed + counts.skipped === 0) this.report(browser, counts);
  }

  onTestEnd(test: TestCase, result: TestResult) {
    const browser = test.parent.project()?.name ?? "";
    const counts = this.counts.get(browser);
    if (!counts) return;
    // CI fixes retries at zero. These are runtime progress counts, before evidence reconciliation.
    if (result.status === "skipped") counts.skipped += 1;
    else if (result.status === "passed") counts.passed += 1;
    else counts.failed += 1;
    const finished = counts.passed + counts.failed + counts.skipped;
    if (finished % 10 === 0 || finished === counts.total || result.status === "failed" || result.status === "timedOut") {
      this.report(browser, counts);
    }
  }

  private report(browser: string, { total, passed, failed, skipped }: BrowserProgress) {
    console.log(`QA progress browser=${browser} passed=${passed} failed=${failed} skipped=${skipped} remaining=${total - passed - failed - skipped}`);
  }
}
