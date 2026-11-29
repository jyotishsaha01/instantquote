import type { Locator, Page } from "@playwright/test";

export class TeamPage {
  readonly heading: Locator;
  readonly inviteEmailInput: Locator;
  readonly inviteRoleSelect: Locator;
  readonly sendInvitationButton: Locator;
  readonly statusNotice: Locator;

  constructor(private readonly page: Page) {
    this.heading = page.getByRole("heading", { level: 1, name: "Workspace team" });
    this.inviteEmailInput = page.getByLabel("Email address");
    this.inviteRoleSelect = page.getByLabel("Invitation role");
    this.sendInvitationButton = page.getByRole("button", { name: "Send invitation" });
    this.statusNotice = page.getByRole("status");
  }

  async goto(): Promise<void> {
    await this.page.goto("/app/team");
  }

  async invite(email: string, role: "admin" | "member"): Promise<void> {
    await this.inviteEmailInput.fill(email);
    await this.inviteRoleSelect.selectOption(role);
    await this.sendInvitationButton.click();
  }
}
