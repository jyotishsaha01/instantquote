import type { Page, Request, Response, TestInfo } from "@playwright/test";

export async function observeLogout(page: Page, testInfo: TestInfo, check: () => Promise<void>) {
  const origin = new URL(page.url()).origin;
  const sessionUrl = new URL("/auth/session", origin).href;
  const isSessionPost = (request: Request) => request.method() === "POST" && request.url() === sessionUrl;
  let requested = false;
  let requestFailed = false;
  let responseStatus: number | null = null;
  const onRequest = (request: Request) => { if (isSessionPost(request)) requested = true; };
  const onFailure = (request: Request) => { if (isSessionPost(request)) requestFailed = true; };
  const onResponse = (response: Response) => {
    if (isSessionPost(response.request())) responseStatus = response.status();
  };

  page.on("request", onRequest);
  page.on("requestfailed", onFailure);
  page.on("response", onResponse);
  let passed = false;
  try {
    await check();
    passed = true;
  } finally {
    page.off("request", onRequest);
    page.off("requestfailed", onFailure);
    page.off("response", onResponse);
    const url = new URL(page.url());
    const finalPage = url.origin !== origin ? "other"
      : url.pathname === "/app/settings" ? "settings"
      : url.pathname !== "/login" ? "other"
      : url.searchParams.get("notice") === "logged-out" ? "logged-out"
      : url.searchParams.get("notice") === "logout-failed" ? "logout-failed" : "login";
    const attachment = testInfo.attach("logout-observation", {
      contentType: "application/json",
      body: JSON.stringify({ requested, requestFailed, responseStatus, finalPage }),
    });
    if (passed) await attachment;
    else await attachment.catch(() => { /* Preserve the original assertion failure. */ });
  }
}
