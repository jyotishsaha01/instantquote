import type { Locator, Page, Request, Response, TestInfo } from "@playwright/test";

async function widgetFormFacts(submit: Locator, observe: boolean) {
  try {
    return await submit.evaluate((button, install) => {
      const form = button.closest("form");
      if (!form) return null;
      if (install) {
        for (const type of ["click", "submit", "invalid"] as const) {
          form.setAttribute("data-qa-" + type, "0");
          form.addEventListener(type, (event) => {
            if (type === "click" && (!event.isTrusted || !event.composedPath().includes(button))) return;
            const key = "data-qa-" + type;
            form.setAttribute(key, String(Number(form.getAttribute(key)) + 1));
          }, true);
        }
      }
      const box = button.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return {
        disabled: button.matches(":disabled"),
        busy: form.getAttribute("aria-busy") === "true",
        inert: button.closest("[inert]") !== null,
        centerHitsButton: hit !== null && button.contains(hit),
        invalidFields: form.querySelectorAll(":invalid").length,
        clicks: Number(form.getAttribute("data-qa-click")),
        submits: Number(form.getAttribute("data-qa-submit")),
        invalidEvents: Number(form.getAttribute("data-qa-invalid")),
      };
    }, observe, { timeout: 1_500 });
  } catch {
    return null;
  }
}

function actionability(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  if (/intercepts pointer events/u.test(message)) return "pointer-intercepted";
  if (/not stable/u.test(message)) return "unstable";
  if (/outside of the viewport/u.test(message)) return "outside-viewport";
  if (/not enabled/u.test(message)) return "disabled";
  if (/not visible/u.test(message)) return "not-visible";
  if (/detached/u.test(message)) return "detached";
  return "unknown";
}

/** Observe a synthetic submission without recording its URL, form values, or response body. */
export async function observeSubmission(
  page: Page,
  submit: Locator,
  pathname: string,
  label: "widget-popup" | "widget-inline" | "password-reset",
  testInfo: TestInfo,
  readPersistedCount?: () => number,
) {
  const before = readPersistedCount && await widgetFormFacts(submit, true);
  const context = page.context();
  const counts = { requests: 0, responses: 0, finished: 0, failed: 0 };
  let responseStatus: number | undefined;
  let networkFailure: string | undefined;
  const matches = (request: Request) => request.method() === "POST" && new URL(request.url()).pathname === pathname;
  const request = (event: Request) => { if (matches(event)) counts.requests++; };
  const response = (event: Response) => {
    if (matches(event.request())) {
      counts.responses++;
      responseStatus = event.status();
    }
  };
  const finished = (event: Request) => { if (matches(event)) counts.finished++; };
  const failed = (event: Request) => {
    if (matches(event)) {
      counts.failed++;
      const text = event.failure()?.errorText ?? "";
      networkFailure = /abort|cancell?ed/iu.test(text) ? "aborted"
        : /timed? out|timeout/iu.test(text) ? "timeout" : "other";
    }
  };
  context.on("request", request);
  context.on("response", response);
  context.on("requestfinished", finished);
  context.on("requestfailed", failed);

  let clickCompleted = false;
  try {
    const responseWait = page.waitForResponse((event) => matches(event.request()));
    const click = submit.click().then(() => { clickCompleted = true; });
    if (!readPersistedCount) {
      const [result] = await Promise.all([responseWait, click]);
      return result;
    }
    // The click and response keep their original concurrent timeouts. Collect both outcomes
    // so the response timeout cannot mask the click's actionability error.
    const [result, clicked] = await Promise.allSettled([responseWait, click]);
    let persistedRows: number | undefined;
    try { persistedRows = readPersistedCount(); } catch { /* A missing snapshot is distinct from zero rows. */ }
    await testInfo.attach("submission-observation", {
      contentType: "application/json",
      body: JSON.stringify({
        label, clickCompleted, ...counts, responseStatus, networkFailure, persistedRows, before,
        ...(clicked.status === "rejected" || result.status === "rejected" ? { after: await widgetFormFacts(submit, false) } : {}),
        ...(clicked.status === "rejected" ? { failureStage: "click", actionability: actionability(clicked.reason) }
          : result.status === "rejected" ? { failureStage: "response" } : {}),
      }),
    });
    if (clicked.status === "rejected") throw clicked.reason;
    if (result.status === "rejected") throw result.reason;
    return result.value;
  } catch (error) {
    if (!readPersistedCount) {
      await testInfo.attach("submission-observation", {
        contentType: "application/json",
        body: JSON.stringify({ label, clickCompleted, ...counts }),
      });
    }
    throw error;
  } finally {
    context.off("request", request);
    context.off("response", response);
    context.off("requestfinished", finished);
    context.off("requestfailed", failed);
  }
}
