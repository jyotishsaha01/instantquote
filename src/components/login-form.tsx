"use client";

import { ArrowRight } from "lucide-react";
import { useActionState } from "react";
import { submitLogin } from "../../app/(auth)/login-action";
import { PasswordField } from "./password-field";

export function LoginForm({ next, failureMessage, setupMessage }: { next: string; failureMessage: string; setupMessage: string }) {
  const [state, submit, pending] = useActionState(submitLogin, { attempt: "" });

  return <form action={submit}>
    <input type="hidden" name="next" value={next} />
    {state.error && <p className="notice" role="status">{state.error === "setup" ? setupMessage : failureMessage}</p>}
    <label className="input-field">
      <span>Email address</span>
      <input key={state.attempt} name="email" type="email" autoComplete="email" defaultValue={state.email} maxLength={160} required />
    </label>
    <PasswordField key={"password-" + state.attempt} name="password" label="Password" autoComplete="current-password" />
    <button className="button button-primary" type="submit" disabled={pending}>{pending ? "Signing in…" : "Sign in"} <ArrowRight size={16} /></button>
  </form>;
}
