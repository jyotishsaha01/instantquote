import type { Frame, Page, Request, Response, TestInfo } from "@playwright/test";

type Workspace = { id: string; name: string };
type SwitchEvent = { operation: "activation" | "navigation"; target: string; event: string; status?: number };

/** Observe a return switch without exporting workspace names, IDs, URLs, or request data. */
export async function observeWorkspaceReturnSwitch(
  page: Page,
  target: Workspace,
  source: Workspace,
  readPreference: () => string,
  testInfo: TestInfo,
  select: () => Promise<unknown>,
  expectWorkspace: () => Promise<void>,
) {
  const classify = (id: string) => !id ? "missing" : id === target.id ? "target" : id === source.id ? "source" : "other";
  const origin = new URL(page.url()).origin;
  const route = (path: string) => path === "/app" ? "dashboard" : path === "/login" ? "login" : "other";
  const events: SwitchEvent[] = [];
  function track(request: Request, event: string, status?: number) {
    if (events.length >= 16) return;
    const url = new URL(request.url());
    if (url.origin !== origin) return;
    const activation = request.method() === "POST" && /^\/api\/workspaces\/([^/]+)\/active$/u.exec(url.pathname);
    const navigation = request.isNavigationRequest() && request.resourceType() === "document";
    if (activation) events.push({ operation: "activation", target: classify(activation[1]), event, status });
    else if (navigation) events.push({ operation: "navigation", target: route(url.pathname), event, status });
  }
  const onRequest = (request: Request) => track(request, "request");
  const onResponse = (response: Response) => track(response.request(), "response", response.status());
  const onFailure = (request: Request) => track(request, "request-failed");
  const onNavigation = (frame: Frame) => {
    if (frame === page.mainFrame() && events.length < 16) {
      events.push({ operation: "navigation", target: route(new URL(frame.url()).pathname), event: "committed" });
    }
  };

  async function snapshot() {
    try {
      return await page.evaluate(({target, source}) => {
        const picker = document.querySelector<HTMLSelectElement>(".workspace-picker select");
        const intro = document.querySelector(".view-heading p")?.textContent?.trim();
        const rendered = intro === `Manage ${target.name}.` ? "target" : intro === `Manage ${source.name}.` ? "source" : "other";
        return {
          rendered,
          picker: !picker ? "missing" : picker.value === target.id ? "target" : picker.value === source.id ? "source" : "other",
          targetOption: Array.from(picker?.options ?? []).some((option) => option.value === target.id && !option.disabled),
          pickerEnabled: Boolean(picker && !picker.disabled),
          pickerAlert: Boolean(document.querySelector('.workspace-picker [role="alert"]')),
          ready: document.readyState,
          timeOrigin: performance.timeOrigin,
        };
      }, { target, source });
    } catch {
      return null;
    }
  }

  page.on("request", onRequest);
  page.on("response", onResponse);
  page.on("requestfailed", onFailure);
  page.on("framenavigated", onNavigation);
  // Probe without making a new readiness wait part of the interaction.
  const before = snapshot();
  let outcome = "selection-failed";
  try {
    await select();
    outcome = "render-failed";
    await expectWorkspace();
    outcome = "passed";
  } finally {
    const [initial, final] = await Promise.all([before, snapshot()]);
    page.off("request", onRequest);
    page.off("response", onResponse);
    page.off("requestfailed", onFailure);
    page.off("framenavigated", onNavigation);
    let persistedPreference = "unavailable";
    try { persistedPreference = classify(readPreference()); } catch { /* Record unavailable, not a missing preference. */ }
    const { timeOrigin: initialDocument, ...beforeState } = initial ?? {};
    const { timeOrigin: finalDocument, ...afterState } = final ?? {};
    const attachment = testInfo.attach("workspace-return-observation", {
      contentType: "application/json",
      body: JSON.stringify({
        outcome, persistedPreference, events,
        before: initial ? beforeState : null, after: final ? afterState : null,
        documentReplaced: initial && final ? initialDocument !== finalDocument : null,
      }),
    });
    if (outcome === "passed") await attachment;
    else await attachment.catch(() => { /* Preserve the original assertion failure. */ });
  }
}
