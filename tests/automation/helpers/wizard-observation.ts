import type { Page, Request, Response, TestInfo } from "@playwright/test";

/** Observe a synthetic platform detection step without recording URLs, request bodies or alert text. */
export async function observeWebsitePlatformDetection(
  page: Page,
  endpoint: string,
  expectedAddress: string,
  testInfo: TestInfo,
  click: () => Promise<void>,
  expectHeading: () => Promise<void>,
  fixture: "unknown-platform" | "squarespace" = "unknown-platform",
) {
  async function snapshot(install: boolean) {
    try {
      return await page.evaluate(({ install, expectedAddress }) => {
        const headingNode = document.getElementById("integration-heading");
        const root = headingNode?.closest(".integration-stage");
        const html = document.documentElement.dataset;
        const input = root?.querySelector<HTMLInputElement>('.integration-flow input[inputmode="url"]');
        if (install && input?.form) {
          html.qaWizardSubmits = html.qaWizardInvalid = "0";
          input.form.addEventListener("submit", () => { html.qaWizardSubmits = String(Number(html.qaWizardSubmits) + 1); }, true);
          input.addEventListener("invalid", () => { html.qaWizardInvalid = String(Number(html.qaWizardInvalid) + 1); });
        }
        const heading = headingNode?.textContent?.trim();
        const alert = root?.querySelector('[role="alert"]')?.textContent?.trim();
        let addressMatches = false;
        try { addressMatches = new URL(input?.value ?? "").href === expectedAddress; } catch { /* Invalid input remains distinguishable. */ }
        return {
          screen: heading === "What's your website address?" ? "address"
            : heading === "We couldn't identify your website platform" ? "unknown-platform"
            : heading === "Squarespace identified" ? "squarespace"
            : heading?.endsWith(" identified") ? "identified-platform" : "other",
          addressMatches,
          busy: Boolean(input?.disabled),
          submits: Number(html.qaWizardSubmits ?? 0),
          invalidEvents: Number(html.qaWizardInvalid ?? 0),
          alert: !alert ? "none" : alert.startsWith("Enter a public website address") ? "invalid-address" : "other",
        };
      }, { install, expectedAddress });
    } catch {
      return null;
    }
  }

  const events: { action: string; kind: string; addressMatches: boolean; status?: number }[] = [];
  function collect(request: Request, kind: string, status?: number) {
    if (events.length >= 12 || request.method() !== "POST" || new URL(request.url()).pathname !== endpoint) return;
    let body: { action?: string; website?: string } | undefined;
    try { body = request.postDataJSON(); } catch { /* Keep a non-JSON request observable. */ }
    const action = body?.action === "detect" || body?.action === "save" ? body.action : "other";
    events.push({ action, kind, addressMatches: body?.website === expectedAddress, status });
  }
  const requested = (request: Request) => collect(request, "request");
  const responded = (response: Response) => collect(response.request(), "response", response.status());
  const failed = (request: Request) => collect(request, "request-failed");
  const before = await snapshot(true);
  page.on("request", requested);
  page.on("response", responded);
  page.on("requestfailed", failed);
  let outcome = "click-failed";
  try {
    await click();
    outcome = "heading-failed";
    await expectHeading();
    outcome = "passed";
  } finally {
    const after = await snapshot(false);
    page.off("request", requested);
    page.off("response", responded);
    page.off("requestfailed", failed);
    const attachment = testInfo.attach(`wizard-${fixture}-observation`, {
      contentType: "application/json", body: JSON.stringify({ outcome, before, after, events }),
    });
    if (outcome === "passed") await attachment;
    else await attachment.catch(() => { /* Preserve the original test failure. */ });
  }
}
