import type { DraftPriceChange } from "../domain/reusable-draft";
import type { ReusableAllowance, ReusableDefinition, ReusableItem } from "../domain/reusable-service";
import type { Currency } from "../domain/currency";

type LibraryPage = { items: ReusableItem[]; allowance: ReusableAllowance; next: number | null };

type ItemVersion = { id: string; revision: number };
export type DraftLibraryTarget = { form: string; draftRevision: number };
export type LibraryDraftReview = { currency: Currency; changes: DraftPriceChange[]; quantitiesChanged: boolean; included?: number[] };
type LibraryMutation =
  | { action: "create"; definition: ReusableDefinition }
  | ({ action: "edit"; definition: ReusableDefinition } & ItemVersion)
  | ({ action: "duplicate" | "disable" | "enable" | "archive" | "restore" } & ItemVersion)
  | ({ action: "delete"; confirmed: true } & ItemVersion)
  | ({ action: "copy"; destination: string; confirmed: true } & ItemVersion)
  | ({ action: "save-from-draft"; field: string; option?: string } & DraftLibraryTarget)
  | ({ action: "preview" | "apply"; replaceOverrides: boolean; confirmed: true; included?: number[] } & ItemVersion & DraftLibraryTarget)
  | { action: "request-capacity"; blocks: number };

const path = (workspace: string) => `/api/workspaces/${workspace}/service-library`;

async function responseData<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(typeof body?.error === "string" ? body.error : "The service library is unavailable. Try again.");
  return body as T;
}

export async function loadServiceLibrary(workspace: string, signal?: AbortSignal) {
  let offset: number | null = 0;
  let allowance!: ReusableAllowance;
  const items: ReusableItem[] = [];
  while (offset !== null) {
    const page: LibraryPage = await responseData<LibraryPage>(
      await fetch(`${path(workspace)}?offset=${offset}`, { cache: "no-store", signal }));
    items.push(...page.items);
    allowance = page.allowance;
    offset = page.next;
  }
  return { items, allowance };
}

export async function changeServiceLibrary<T = { id: string }>(workspace: string, mutation: LibraryMutation) {
  return responseData<T>(await fetch(path(workspace), {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(mutation),
  }));
}

export async function latestDraftTarget(workspace: string, form: string): Promise<DraftLibraryTarget> {
  const result = await responseData<{ revision: number } | null>(
    await fetch(`/api/workspaces/${workspace}/draft?form=${form}`, { cache: "no-store" }));
  if (!result?.revision) throw new Error("Save this quotation draft before using a library item.");
  return { form, draftRevision: result.revision };
}
