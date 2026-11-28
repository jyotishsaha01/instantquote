export const quotationOutcomeLabels = { open: "Open", won: "Won", declined: "Declined", lost: "Lost" } as const;
export type QuotationOutcome = keyof typeof quotationOutcomeLabels;
export type QuotationOutcomeHistory = {
  version: number; revision: number; previousStatus: QuotationOutcome; status: QuotationOutcome; recordedAt: string; recordedByYou: boolean;
};
export type QuotationOutcomeState = { status: QuotationOutcome; version: number; history: QuotationOutcomeHistory[] };

export function isQuotationOutcome(value: unknown): value is QuotationOutcome {
  return typeof value === "string" && Object.hasOwn(quotationOutcomeLabels, value);
}

export function quotationOutcomeInput(input: Record<string, unknown> | null) {
  if (!input || Object.keys(input).some((key) => key !== "status" && key !== "version" && key !== "revision")) return null;
  const { status, version, revision } = input;
  const validNumber = (value: unknown, minimum: number): value is number =>
    typeof value === "number" && Number.isInteger(value) && value >= minimum && value < 2_147_483_647;
  return isQuotationOutcome(status) && validNumber(version, 0) && validNumber(revision, 1)
    ? { status, version, revision } : null;
}
