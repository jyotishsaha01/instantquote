import type { Locator, Page } from "@playwright/test";

export class OwnerShellComponent {
  readonly workspaceSelect: Locator;
  readonly nav: Locator;
  readonly signOutButton: Locator;
  readonly sidebarProfile: Locator;

  constructor(private readonly page: Page) {
    this.workspaceSelect = page.getByLabel("Active workspace");
    this.nav = page.getByRole("navigation", { name: "Workspace navigation" });
    this.signOutButton = page.getByRole("button", { name: "Sign out" });
    this.sidebarProfile = page.locator(".sidebar-profile");
  }

  navLink(name: string): Locator {
    return this.nav.getByRole("link", { name, exact: true });
  }

  async switchWorkspace(workspaceId: string): Promise<void> {
    await Promise.all([
      this.page.waitForURL((url) => url.pathname === "/app"),
      this.workspaceSelect.selectOption(workspaceId),
    ]);
  }

  async signOut(): Promise<void> {
    await Promise.all([
      this.page.waitForURL((url) => url.pathname === "/login"),
      this.signOutButton.click(),
    ]);
  }
}
