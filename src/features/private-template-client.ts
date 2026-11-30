import type { PrivateTemplateDetails } from "../domain/private-template";
import type { SavedDraft } from "../domain/quote-draft";
import { DraftRequestError } from "./draft-autosave";

type Revision = { id: string; revision: number };
export type PrivateTemplateMutation =
  | ({ action: "save" | "details"; details: PrivateTemplateDetails } & Revision)
  | ({ action: "edit"; id: string } & SavedDraft)
  | { action: "favourite"; id: string; favourite: boolean }
  | ({ action: "archive" | "restore" | "duplicate" | "use" } & Revision)
  | ({ action: "delete"; confirmed: true } & Revision)
  | ({ action: "copy"; destination: string; confirmed: true } & Revision);

export const privateTemplateUrl = (workspaceId: string) => `/api/workspaces/${workspaceId}/templates`;

export async function mutatePrivateTemplate<Result = { id: string }>(workspaceId: string, action: PrivateTemplateMutation, options?: Pick<RequestInit, "headers" | "signal">): Promise<Result> {
  const headers = new Headers(options?.headers);
  headers.set("Content-Type", "application/json");
  const response = await fetch(privateTemplateUrl(workspaceId), {
    method: "POST", headers, signal: options?.signal, body: JSON.stringify(action),
  });
  if (response.ok) return await response.json() as Result;
  const body = await response.json().catch(() => null);
  throw new DraftRequestError(response.status < 500 && typeof body?.error === "string" ? body.error
    : "The private template couldn’t be saved. Try again.", response.status, body?.code);
}
