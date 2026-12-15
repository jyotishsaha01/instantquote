import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { WorkspaceApiClient } from "../clients/api-client.ts";

export interface FormLifecycleRecord {
  id: string;
  slug: string;
  lastVersion: number;
  publishedVersion: number | null;
  pausedVersion: number | null;
  unavailable?: { message: string; contact?: { kind: "email" | "phone"; value: string } };
  title: string;
}

export interface DraftRecord {
  revision: number;
  configuration: Record<string, unknown>;
}

export async function listForms(api: WorkspaceApiClient, workspaceId: string): Promise<FormLifecycleRecord[]> {
  const res = await api.listForms(workspaceId);
  expect(res.status(), "listForms HTTP status").toBe(200);
  return (await res.json()) as FormLifecycleRecord[];
}

export async function getFormRecord(
  api: WorkspaceApiClient,
  workspaceId: string,
  formId: string,
): Promise<FormLifecycleRecord> {
  const forms = await listForms(api, workspaceId);
  const found = forms.find((f) => f.id === formId);
  expect(found, `Form ${formId} must exist in workspace ${workspaceId}`).toBeDefined();
  return found!;
}

export async function createFormFromTemplate(
  api: WorkspaceApiClient,
  workspaceId: string,
  templateIdOrAlias: string,
): Promise<FormLifecycleRecord> {
  const res = await api.postFormAction(workspaceId, { action: "create", template: templateIdOrAlias });
  expect(res.status(), `create form from "${templateIdOrAlias}"`).toBe(201);
  const payload = (await res.json()) as { id: string };
  return getFormRecord(api, workspaceId, payload.id);
}

export async function readDraft(
  api: WorkspaceApiClient,
  workspaceId: string,
  formId: string,
): Promise<DraftRecord> {
  const res = await api.getDraft(workspaceId, formId);
  expect(res.status(), `readDraft ${formId}`).toBe(200);
  return (await res.json()) as DraftRecord;
}

export async function saveDraftPatch(
  api: WorkspaceApiClient,
  workspaceId: string,
  formId: string,
  revision: number,
  configuration: Record<string, unknown>,
): Promise<DraftRecord> {
  const res = await api.saveDraft(workspaceId, { revision, configuration }, formId);
  expect(res.status(), `saveDraft ${formId}`).toBe(200);
  return (await res.json()) as DraftRecord;
}

export async function publishForm(
  api: WorkspaceApiClient,
  workspaceId: string,
  form: FormLifecycleRecord,
  revision: number,
  extra?: Record<string, unknown>,
): Promise<{ status: number; body: Record<string, unknown>; updatedForm: FormLifecycleRecord }> {
  const res = await api.postFormAction(workspaceId, {
    action: "publish",
    form: form.id,
    lastVersion: form.lastVersion,
    publishedVersion: form.publishedVersion,
    pausedVersion: form.pausedVersion,
    revision,
    pricingChecked: true,
    ...extra,
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const updatedForm = await getFormRecord(api, workspaceId, form.id);
  return { status: res.status(), body, updatedForm };
}

export async function runPublicationLifecycleAction(
  api: WorkspaceApiClient,
  workspaceId: string,
  form: FormLifecycleRecord,
  action: "pause" | "resume" | "restore" | "archive" | "availability",
  extra?: Record<string, unknown>,
): Promise<{ status: number; body: Record<string, unknown>; updatedForm: FormLifecycleRecord }> {
  const res = await api.postFormAction(workspaceId, {
    action,
    form: form.id,
    lastVersion: form.lastVersion,
    publishedVersion: form.publishedVersion,
    pausedVersion: form.pausedVersion,
    ...extra,
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const updatedForm = await getFormRecord(api, workspaceId, form.id);
  return { status: res.status(), body, updatedForm };
}

export async function openAnonymousSession(
  browser: Browser,
  baseURL: string,
): Promise<{ context: BrowserContext; page: Page; api: WorkspaceApiClient }> {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  return {
    context,
    page,
    api: new WorkspaceApiClient(context.request, baseURL),
  };
}
