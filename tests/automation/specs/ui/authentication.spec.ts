import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { syntheticEmail, syntheticPassword } from "../../factories/test-data.ts";
import { AuthPage } from "../../pages/auth.page.ts";
import { OwnerShellComponent } from "../../pages/owner-shell.component.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

test.describe("Authentication @phase2 @smoke @authentication", () => {
  test("TC-F23-01-01 email signup, password visibility toggle, and Mailpit verification", async ({
    page,
    harness,
  }, testInfo) => {
    attachTraceability(testInfo, {
      module: "authentication",
      requirementId: "F23-01",
      scenarioId: "TS-F23-01",
      testCaseId: "TC-F23-01-01",
      expectedResult: "New user verifies via Mailpit link and lands on /app/onboarding.",
    });

    const email = syntheticEmail("signup");
    const password = syntheticPassword();
    const auth = new AuthPage(page);

    await test.step("Verify signup form fields and password visibility toggle", async () => {
      await auth.gotoSignup();
      await expect(auth.emailInput).toBeVisible();
      await expect(auth.passwordInput).toHaveAttribute("type", "password");
      await auth.passwordInput.fill(password);
      await auth.showPasswordButton.click();
      await expect(auth.passwordInput).toHaveAttribute("type", "text");
    });

    await test.step("Submit signup and confirm check-email notice", async () => {
      await auth.emailInput.fill(email);
      await page.getByRole("button", { name: "Create account" }).click();
      await expect(page).toHaveURL(/\/signup\?notice=check-email/u);
      await expect(auth.statusNotice).toContainText("verification link will arrive");
      await harness.registerUserIdByEmail(email);
    });

    await test.step("Confirm unverified user cannot open protected routes", async () => {
      await page.goto("/app/onboarding");
      await expect(page).toHaveURL(/\/login/u);
    });

    await test.step("Verify email via Mailpit link and access onboarding", async () => {
      const verificationLink = await harness.mailpit.waitForLink(email, "email");
      await page.goto(verificationLink.toString());
      await expect(page).toHaveURL(/\/app\/onboarding/u);
      await expect(page.getByRole("heading", { level: 1, name: "Set up your first quote" })).toBeVisible();
    });
  });

  test("TC-F23-01-02 registration rejects invalid password and accepts valid signup", async ({
    page,
    harness,
  }, testInfo) => {
    attachTraceability(testInfo, {
      module: "authentication",
      requirementId: "F23-01",
      scenarioId: "TS-F23-01",
      testCaseId: "TC-F23-01-02",
      expectedResult: "Short password fails client validation; valid credentials trigger verification notice.",
    });

    const email = syntheticEmail("val");
    const validPassword = syntheticPassword();
    const auth = new AuthPage(page);

    await test.step("Attempt signup with password shorter than 12 characters", async () => {
      await auth.gotoSignup();
      await auth.emailInput.fill(email);
      await auth.passwordInput.fill("short");
      await page.getByRole("button", { name: "Create account" }).click();
      const tooShort = await auth.passwordInput.evaluate((el) => (el as HTMLInputElement).validity.tooShort);
      expect(tooShort).toBe(true);
      await expect(page).toHaveURL(/\/signup$/u);
    });

    await test.step("Correct password and submit registration", async () => {
      await auth.passwordInput.fill(validPassword);
      await page.getByRole("button", { name: "Create account" }).click();
      await expect(page).toHaveURL(/\/signup\?notice=check-email/u);
      await harness.registerUserIdByEmail(email);
    });
  });

  test("TC-F23-01-03 login failure, valid login, logout, and protected route redirect", async ({
    page,
    harness,
  }, testInfo) => {
    attachTraceability(testInfo, {
      module: "authentication",
      requirementId: "F23-01",
      scenarioId: "TS-F23-01",
      testCaseId: "TC-F23-01-03",
      expectedResult: "Invalid login shows safe error; valid login reaches /app; logout revokes protected access.",
    });

    const owner = await harness.createConfirmedUser();
    const workspace = await harness.createWorkspaceForOwner(owner);
    const auth = new AuthPage(page);
    const shell = new OwnerShellComponent(page);

    await test.step("Reject incorrect password with safe status message", async () => {
      await auth.login(owner.email, "Wrong-Password-12345");
      await expect(page).toHaveURL(/\/login$/u);
      await expect(auth.statusNotice).toContainText("We couldn’t sign you in");
      await expect(auth.emailInput).toHaveValue(owner.email);
      await expect(auth.passwordInput).toHaveValue("");
    });

    await test.step("Sign in with valid credentials and view active workspace", async () => {
      await auth.login(owner.email, owner.password);
      await expect(page).toHaveURL(/\/app$/u);
      await expect(page.getByText(`Manage ${workspace.name}.`)).toBeVisible();
    });

    await test.step("Sign out and verify protected route redirects to login", async () => {
      await shell.signOut();
      await expect(auth.statusNotice).toContainText("You’re signed out.");
      await page.goto("/app/settings");
      await expect(page).toHaveURL(/\/login/u);
    });
  });
});
