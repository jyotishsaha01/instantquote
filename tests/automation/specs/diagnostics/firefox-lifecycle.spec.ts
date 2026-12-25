import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { openAnonymousSession } from "../../helpers/phase4-form-helpers.ts";

test("Firefox lifecycle with an active owner session", async ({ browser, provisionWorkspaceWithPlan, qaEnv }) => {
  const { owner } = await test.step("Firefox owner provisioning", () =>
    provisionWorkspaceWithPlan({ plan: "free", currency: "USD" }));
  const dashboard = owner.page.getByRole("heading", { name: "Business overview" });

  await test.step("Firefox application readiness", async () => {
    const response = await owner.page.goto("/app");
    expect(response?.status()).toBe(200);
    await expect(dashboard).toBeVisible();
  });

  const ownerContexts = browser.contexts().length;
  for (const path of ["/login", "/templates"]) {
    const visitor = await test.step("Firefox context initialization", () => openAnonymousSession(browser, qaEnv.baseURL));
    try {
      await test.step(path === "/login" ? "Firefox login page and assets" : "Firefox templates page and assets", async () => {
        const assets = new Set<string>();
        visitor.page.on("response", (response) => {
          if (!response.ok() || new URL(response.url()).origin !== qaEnv.baseURL) return;
          const type = response.request().resourceType();
          if (type === "stylesheet" || type === "script") assets.add(type);
        });
        const response = await visitor.page.goto(path, { waitUntil: "load" });
        expect(response?.status()).toBe(200);
        await expect(visitor.page.getByRole("heading", { level: 1 })).toBeVisible();
        expect([...assets].sort()).toEqual(["script", "stylesheet"]);
        expect(browser.contexts()).toHaveLength(ownerContexts + 1);
      });
    } finally {
      await test.step("Firefox context cleanup", async () => {
        await visitor.context.close();
        expect(visitor.page.isClosed()).toBe(true);
        expect(browser.contexts()).toHaveLength(ownerContexts);
      });
    }
    await expect(dashboard).toBeVisible();
  }
});
