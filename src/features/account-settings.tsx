import { Download } from "lucide-react";
import { PasswordField } from "../components/password-field";

const notices: Record<string, string> = {
  "name-saved": "Personal name saved.",
  "invalid-name": "Enter a name of up to 100 characters.",
  "invalid-email": "Enter a different, valid email address.",
  "email-change-requested": "Open the confirmation links sent to your current and new email addresses. Your sign-in email changes after both are confirmed.",
  "invalid-password": "Use a different password with at least 12 characters and confirm it.",
  "reauth-failed": "We couldn’t verify your current password. Check it and try again.",
  "account-update-failed": "We couldn’t save this change. Check your details and try again shortly.",
  "password-session-active": "Your password changed. Sign out and sign in again to refresh this session.",
};

export type AccountSettingsValues = { name: string; email: string; notice?: string };

export function AccountSettings({ name, email, notice }: AccountSettingsValues) {
  const message = notice && Object.hasOwn(notices, notice) ? notices[notice] : "";
  return <div className="view-stack">
    <div className="view-heading"><div><h1>My account</h1><p>Manage your personal details and sign-in settings.</p></div></div>
    {message && <p className="notice" role="status">{message}</p>}
    <section className="panel space-y-4" aria-labelledby="personal-details">
      <h2 id="personal-details">Personal details</h2>
      <form action="/auth/account" method="post" className="space-y-4">
        <input type="hidden" name="intent" value="name" />
        <label className="input-field"><span>Personal name</span><input name="name" autoComplete="name"
          maxLength={100} defaultValue={name} /></label>
        <button className="button button-primary">Save name</button>
      </form>
    </section>
    <section className="panel space-y-4" aria-labelledby="sign-in-email">
      <h2 id="sign-in-email">Sign-in email</h2>
      <p className="break-words">Current email · {email}</p>
      <p>Changing your sign-in email requires confirmation from both addresses. Your business contact email stays in Business settings.</p>
      <form action="/auth/account" method="post" className="space-y-4">
        <input type="hidden" name="intent" value="email" />
        <label className="input-field"><span>New email address</span><input name="email" type="email" autoComplete="email"
          maxLength={160} required /></label>
        <PasswordField label="Current password" name="currentPassword" autoComplete="current-password" />
        <button className="button button-primary">Send confirmation links</button>
      </form>
    </section>
    <section className="panel space-y-4" aria-labelledby="change-password">
      <h2 id="change-password">Change password</h2>
      <p>You’ll sign in again after changing your password.</p>
      <form action="/auth/account" method="post" className="space-y-4">
        <input type="hidden" name="intent" value="password" />
        <PasswordField label="Current password" name="currentPassword" autoComplete="current-password" />
        <PasswordField label="New password" name="password" autoComplete="new-password" help="Use at least 12 characters." />
        <PasswordField label="Confirm new password" name="confirm" autoComplete="new-password" />
        <button className="button button-primary">Change password</button>
      </form>
    </section>
    <section className="panel space-y-4" aria-labelledby="account-data">
      <h2 id="account-data">Your account data</h2>
      <p>Download your personal profile and workspace memberships.</p>
      <a className="button button-outline" href="/api/account/export" download><Download size={17} /> Download account data</a>
    </section>
  </div>;
}
