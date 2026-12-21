import type { Locator, Page } from "@playwright/test";

export class DashboardPage {
  readonly heading: Locator;
  readonly quickActionsNav: Locator;
  readonly setupDismissButton: Locator;
  readonly setupResumeLink: Locator;

  constructor(private readonly page: Page) {
    this.heading = page.getByRole("heading", { level: 1, name: "Business overview" });
    this.quickActionsNav = page.getByRole("navigation", { name: "Quick actions" });
    this.setupDismissButton = page.getByRole("button", { name: "Dismiss" });
    this.setupResumeLink = page.getByRole("link", { name: /Open guided setup|Resume setup/u });
  }

  async goto(): Promise<void> {
    await this.page.goto("/app");
  }

  async gotoOnboarding(formId?: string): Promise<void> {
    await this.page.goto(formId ? `/app/onboarding?form=${formId}` : "/app/onboarding");
  }

  metricValue(metricLabel: string): Locator {
    return this.page.locator("article.metric", { hasText: metricLabel }).locator("strong");
  }
}
