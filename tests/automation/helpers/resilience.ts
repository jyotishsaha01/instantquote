import { expect, type Locator, type Page, type Route } from "@playwright/test";

export interface SeededStepRecord {
  stepIndex: number;
  actionName: string;
  seed: number;
  detail?: string;
}

/**
 * Simulates an offline or aborted network failure for requests matching urlPattern
 * for `failCount` attempts before letting subsequent retries succeed.
 */
export async function injectTransientNetworkFailure(
  page: Page,
  urlPattern: string | RegExp,
  options?: { failCount?: number; status?: number; abortErrorCode?: "failed" | "aborted" | "timedout" },
): Promise<{ interceptedCount: () => number; restore: () => Promise<void> }> {
  const failCount = options?.failCount ?? 1;
  let hits = 0;

  const handler = async (route: Route) => {
    hits += 1;
    if (hits <= failCount) {
      if (options?.status) {
        await route.fulfill({
          status: options.status,
          contentType: "application/json",
          body: JSON.stringify({ error: `Injected QA HTTP ${options.status} fault` }),
        });
      } else {
        await route.abort(options?.abortErrorCode ?? "failed");
      }
      return;
    }
    await route.continue();
  };

  await page.route(urlPattern, handler);
  return {
    interceptedCount: () => hits,
    restore: () => page.unroute(urlPattern, handler),
  };
}

/**
 * Runs asynchronous tasks in parallel from a synchronized promise barrier to test
 * idempotency, stale-write detection, and race conditions.
 */
export async function runSynchronizedRace<T>(
  tasks: Array<() => Promise<T>>,
): Promise<PromiseSettledResult<T>[]> {
  let release!: () => void;
  const barrier = new Promise<void>((resolve) => {
    release = resolve;
  });
  const armed = tasks.map(async (fn) => {
    await barrier;
    return fn();
  });
  await new Promise((resolve) => setTimeout(resolve, 25));
  release();
  return Promise.allSettled(armed);
}

/**
 * Checks zero horizontal overflow on desktop/tablet/320px viewports.
 */
export async function assertNoHorizontalOverflow(page: Page, tolerancePx = 2): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(
    metrics.scrollWidth,
    `Horizontal overflow detected: scrollWidth=${metrics.scrollWidth}, clientWidth=${metrics.clientWidth}`,
  ).toBeLessThanOrEqual(metrics.clientWidth + tolerancePx);
}

/**
 * Verifies focus moves to an expected heading/alert/field target for keyboard & a11y validation.
 */
export async function assertFocusInside(locator: Locator): Promise<void> {
  await expect(locator).toBeVisible();
  const hasFocus = await locator.evaluate((el) => {
    const active = document.activeElement;
    return active === el || el.contains(active);
  });
  expect(hasFocus, "Expected active keyboard focus to move to target element or child.").toBe(true);
}

/**
 * Executes a deterministic sequence of exploratory actions while logging step breadcrumbs
 * for reproducible bug reports.
 */
export async function executeSeededActions(
  seed: number,
  actions: Array<{ name: string; run: () => Promise<string | void> }>,
): Promise<SeededStepRecord[]> {
  const log: SeededStepRecord[] = [];
  for (let i = 0; i < actions.length; i += 1) {
    const action = actions[i];
    const detail = await action.run();
    log.push({
      stepIndex: i + 1,
      actionName: action.name,
      seed,
      ...(detail ? { detail } : {}),
    });
  }
  return log;
}
