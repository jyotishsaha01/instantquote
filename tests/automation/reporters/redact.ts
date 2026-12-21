const ANSI_PATTERN = /\u001b\[[0-9;]*m/gu;

export function stripAnsi(value: string): string {
  return value.replace(ANSI_PATTERN, "");
}

export function collectSensitiveSecrets(): string[] {
  return [
    process.env.SUPABASE_SECRET_KEY,
    process.env.SUPABASE_PUBLISHABLE_KEY,
    process.env.INSTANTQUOTE_TEST_DB_URL,
  ].filter((value): value is string => Boolean(value && value.length >= 8));
}

export function redactSensitive(
  raw: string | null | undefined,
  secrets: string[] = collectSensitiveSecrets(),
): string | null {
  if (!raw) return null;
  let sanitized = stripAnsi(raw);
  for (const secret of secrets) {
    sanitized = sanitized.replaceAll(secret, "[REDACTED]");
  }
  return sanitized
    .replace(/sb_secret_[A-Za-z0-9_-]+/gu, "[REDACTED_SECRET_KEY]")
    .replace(/sb_publishable_[A-Za-z0-9_-]+/gu, "[REDACTED_PUBLISHABLE_KEY]")
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/giu, "Bearer [REDACTED_TOKEN]")
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/gu, "[REDACTED_JWT]")
    .replace(/postgres(?:ql)?:\/\/[^\s"'`]+/giu, "postgresql://[REDACTED_DB_URL]")
    .replace(/(token_hash|token|password|currentPassword|secret)=([^\s&"'`]+)/giu, "$1=[REDACTED]")
    .replace(/(Cookie|Authorization)\s*:\s*[^\r\n"']+/giu, "$1: [REDACTED]");
}
