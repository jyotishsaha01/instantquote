export type WorkspaceTimeSettings = { locale: string; timeZone: string };

export function formatWorkspaceTimestamp(timestamp: string, { locale, timeZone }: WorkspaceTimeSettings): string {
  const date = new Date(timestamp);
  const options = {
    year: "numeric", month: "short", day: "numeric",
    hour: "numeric", minute: "2-digit", timeZoneName: "short",
  } as const;
  try {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone }).format(date);
  } catch {
    // Profiles written before database validation may have an unsupported locale or time zone.
    let validLocale = "en";
    try { validLocale = Intl.getCanonicalLocales(locale)[0] ?? validLocale; } catch {}
    try {
      return new Intl.DateTimeFormat(validLocale, { ...options, timeZone }).format(date);
    } catch {
      return new Intl.DateTimeFormat(validLocale, { ...options, timeZone: "UTC" }).format(date);
    }
  }
}
