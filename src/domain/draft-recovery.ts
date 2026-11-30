export type DraftRecoverySeal = { namespace: string; key: string };

export const draftAccountHeader = "x-instantquote-editor-account";

export function recoveredDraftTitle(title: string) {
  const base = title.trim() || "Quotation";
  return base.slice(0, 65).toWellFormed().trimEnd() + " (recovered)";
}
