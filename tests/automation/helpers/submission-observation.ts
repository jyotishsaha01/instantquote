import type { Locator, Page, Request, Response, TestInfo } from "@playwright/test";

/** Observe a synthetic submission without recording its URL, form values, or response body. */
export async function observeSubmission(
  page: Page,
  submit: Locator,
  pathname: string,
  label: "widget-popup" | "widget-inline" | "password-reset",
  testInfo: TestInfo,
) {
  const context = page.context();
  const counts = { requests: 0, responses: 0, finished: 0, failed: 0 };
  const matches = (request: Request) => request.method() === "POST" && new URL(request.url()).pathname === pathname;
  const request = (event: Request) => { if (matches(event)) counts.requests++; };
  const response = (event: Response) => { if (matches(event.request())) counts.responses++; };
  const finished = (event: Request) => { if (matches(event)) counts.finished++; };
  const failed = (event: Request) => { if (matches(event)) counts.failed++; };
  context.on("request", request);
  context.on("response", response);
  context.on("requestfinished", finished);
  context.on("requestfailed", failed);

  let clickCompleted = false;
  try {
    const [result] = await Promise.all([
      page.waitForResponse((event) => matches(event.request())),
      submit.click().then(() => { clickCompleted = true; }),
    ]);
    return result;
  } catch (error) {
    await testInfo.attach("submission-observation", {
      contentType: "application/json",
      body: JSON.stringify({ label, clickCompleted, ...counts }),
    });
    throw error;
  } finally {
    context.off("request", request);
    context.off("response", response);
    context.off("requestfinished", finished);
    context.off("requestfailed", failed);
  }
}
