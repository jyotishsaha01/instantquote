"use server";

import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { formValue, safeNext, signInToWorkspace, validEmail } from "../../src/server/auth";
import { appOrigin } from "../../src/server/supabase";

type LoginState = { attempt: string; email?: string; error?: "login-failed" | "setup" };

export async function submitLogin(_state: LoginState, form: FormData): Promise<LoginState> {
  const attempt = randomUUID();
  if ((await headers()).get("origin") !== appOrigin) return { attempt, error: "login-failed" };
  if (!process.env.SUPABASE_URL) return { attempt, error: "setup" };

  const email = formValue(form, "email").trim();
  const next = safeNext(formValue(form, "next"));
  if (!await signInToWorkspace(email, formValue(form, "password"), next)) {
    // This belongs only to the form response. It is never put in a URL or cookie.
    return { attempt, error: "login-failed", ...(validEmail(email) && email.isWellFormed() && !/[\p{Cc}]/u.test(email) && { email }) };
  }

  redirect(next);
}
