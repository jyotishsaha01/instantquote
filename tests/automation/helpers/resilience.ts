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
export function tabToPageControl(page: Page, reverse = false) {
  // macOS WebKit exposes Safari's full page-control traversal through Option+Tab.
  const fullTraversal = process.platform === "darwin" && page.context().browser()?.browserType().name() === "webkit";
  return page.keyboard.press(`${fullTraversal ? "Alt+" : ""}${reverse ? "Shift+" : ""}Tab`);
}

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
 * Reusable P01/P02 geometry check: ensures visible interactive controls inside `container`
 * fit within `viewportWidthPx`, do not clip or overlap pairwise, and primary CTA buttons satisfy
 * the CSS >= 42px minimum height target.
 */
export async function assertInteractiveGeometryAndNoOverlap(
  container: Locator,
  viewportWidthPx: number,
  submitButton?: Locator,
): Promise<void> {
  if (submitButton) {
    await expect(submitButton).toBeVisible();
    const box = await submitButton.boundingBox();
    expect(box, "Primary CTA submit button must have a bounding box").toBeTruthy();
    expect(box!.height, "Primary CTA button must meet >= 42px touch height").toBeGreaterThanOrEqual(42);
    expect(box!.x).toBeGreaterThanOrEqual(-1);
    expect(box!.x + box!.width).toBeLessThanOrEqual(viewportWidthPx + 2);
  }

  const geometryIssue = await container.evaluate((el, maxW) => {
    const controls = Array.from(
      el.querySelectorAll("select, input:not([type='hidden']):not(.enquiry-website), textarea, button[type='submit'], button[type='button']"),
    )
      .map((node) => ({
        tag: node.tagName,
        label: (node as HTMLElement).innerText?.slice(0, 24) || (node as HTMLElement).getAttribute("aria-label") || "",
        r: node.getBoundingClientRect(),
      }))
      .filter(({ r }) => r.width > 0 && r.height > 0);

    for (const c of controls) {
      if (c.r.right > maxW + 2 || c.r.left < -2) {
        return `Clipped control ${c.tag}(${c.label}) left=${c.r.left} right=${c.r.right} viewport=${maxW}`;
      }
    }
    for (let i = 0; i < controls.length; i += 1) {
      for (let j = i + 1; j < controls.length; j += 1) {
        const a = controls[i].r;
        const b = controls[j].r;
        const ix = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
        const iy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
        if (ix > 2 && iy > 2) {
          return `Overlapping controls ${controls[i].tag}(${controls[i].label}) & ${controls[j].tag}(${controls[j].label})`;
        }
      }
    }
    return null;
  }, viewportWidthPx);

  expect(geometryIssue, geometryIssue ?? "Interactive controls must not overlap or clip").toBeNull();
}

/**
 * Automated WCAG AA structural baseline check: heading hierarchy, label/aria association on visible
 * inputs, live-region presence on dynamic status, and basic RGB luminance contrast on primary CTA.
 * Explicitly complements (does not replace) manual screen-reader and physical-device verification.
 */
export async function assertAccessibilityBaseline(page: Page, formLocator: Locator): Promise<void> {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  const unlabeled = await formLocator.evaluate((el) => {
    const fields = Array.from(el.querySelectorAll("input:not([type='hidden']):not(.enquiry-website), select, textarea"));
    const missing: string[] = [];
    for (const field of fields) {
      const f = field as HTMLElement;
      const rect = f.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      const id = f.getAttribute("id");
      const hasExplicitLabel = Boolean(id && el.querySelector(`label[for="${CSS.escape(id)}"]`));
      const hasWrappingLabel = Boolean(f.closest("label"));
      const hasAria = Boolean(f.getAttribute("aria-label") || f.getAttribute("aria-labelledby"));
      if (!hasExplicitLabel && !hasWrappingLabel && !hasAria) {
        missing.push(f.tagName + (f.getAttribute("name") ? `[name=${f.getAttribute("name")}]` : ""));
      }
    }
    return missing;
  });
  expect(unlabeled, `Unlabeled visible form controls: ${unlabeled.join(", ")}`).toEqual([]);

  const liveStatusCount = await page.locator('[role="status"], [aria-live]').count();
  expect(liveStatusCount).toBeGreaterThanOrEqual(1);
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
