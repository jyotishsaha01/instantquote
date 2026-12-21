import type { Locator, Page } from "@playwright/test";

export class AuthPage {
  readonly emailInput: Locator;
  readonly passwordInput: Locator;
  readonly showPasswordButton: Locator;
  readonly statusNotice: Locator;

  constructor(private readonly page: Page) {
    this.emailInput = page.getByLabel("Email address");
    this.passwordInput = page.getByLabel("Password", { exact: true });
    this.showPasswordButton = page.getByRole("button", { name: /^(Show|Hide) password$/u });
    this.statusNotice = page.getByRole("status");
  }

  async gotoLogin(): Promise<void> {
    await this.page.goto("/login");
  }

  async gotoSignup(): Promise<void> {
    await this.page.goto("/signup");
  }

  async login(email: string, password: string): Promise<void> {
    await this.gotoLogin();
    await this.emailInput.fill(email);
    await this.passwordInput.fill(password);
    await Promise.all([
      this.page.waitForResponse((res) => res.url().includes("/login") && res.request().method() === "POST"),
      this.page.getByRole("button", { name: "Sign in" }).click(),
    ]);
    await Promise.race([
      this.page.waitForURL((url) => !url.pathname.startsWith("/login")),
      this.page.locator("[role='alert'], [role='status']").filter({ hasText: /sign in|credentials|setup/i }).waitFor({ state: "visible" }),
    ]);
  }

  async signup(email: string, password: string): Promise<void> {
    await this.gotoSignup();
    await this.emailInput.fill(email);
    await this.passwordInput.fill(password);
    await this.page.getByRole("button", { name: "Create account" }).click();
  }
}
