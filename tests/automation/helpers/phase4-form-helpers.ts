import { randomUUID } from "node:crypto";
import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { WorkspaceApiClient } from "../clients/api-client.ts";
import { buildManualQuotationPayload } from "../factories/test-data.ts";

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
  const body = await res.text();
  expect(res.status(), `saveDraft ${formId}: ${body}`).toBe(200);
  return JSON.parse(body) as DraftRecord;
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

export const customerBrowserUserAgent =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export async function openAnonymousSession(
  browser: Browser,
  baseURL: string,
  options?: { userAgent: string },
): Promise<{ context: BrowserContext; page: Page; api: WorkspaceApiClient }> {
  const context = await browser.newContext({ baseURL, ...options });
  const page = await context.newPage();
  return {
    context,
    page,
    api: new WorkspaceApiClient(context.request, baseURL),
  };
}

export interface IssuedPrivateQuotationContext {
  quotationId: string;
  revision: number;
  totalCents: number;
  currency: "USD" | "GBP" | "EUR" | "AUD" | "JPY";
  token: string;
  generation: string;
  expiresAt: string;
}

export async function createIssuedPrivateQuotation(
  api: WorkspaceApiClient,
  workspaceId: string,
  options?: Partial<{
    currency: "USD" | "GBP" | "EUR" | "AUD" | "JPY";
    title: string;
    customerName: string;
    customerEmail: string;
    validUntil: string;
    terms: string;
    acceptanceEnabled: boolean;
    items: Array<{ label: string; quantity: number; unitCents: number }>;
    discountCents: number;
    taxCents: number;
  }>,
): Promise<IssuedPrivateQuotationContext> {
  const quotationId = randomUUID();
  const base = buildManualQuotationPayload(options?.currency ?? "USD");
  const draft = {
    ...base,
    ...(options?.title ? { title: options.title } : {}),
    ...(options?.customerName ? { customerName: options.customerName } : {}),
    ...(options?.customerEmail ? { customerEmail: options.customerEmail } : {}),
    ...(options?.validUntil ? { validUntil: options.validUntil } : {}),
    ...(options?.terms !== undefined ? { terms: options.terms } : {}),
    ...(options?.items ? { items: options.items } : {}),
    ...(options?.discountCents !== undefined ? { discountCents: options.discountCents } : {}),
    ...(options?.taxCents !== undefined ? { taxCents: options.taxCents } : {}),
  };

  expect((await api.saveManualQuotation(workspaceId, quotationId, { version: 0, draft })).status()).toBe(201);
  const prev = await api.getQuotationDraftPreview(workspaceId, quotationId);
  expect(prev.status()).toBe(200);
  const { review } = (await prev.json()) as { review: string };

  const issueRes = await api.issueManualQuotation(workspaceId, quotationId, 1, review);
  expect(issueRes.status()).toBe(201);
  const issued = (await issueRes.json()) as { quotation: { revision: number; totalCents: number; currency: IssuedPrivateQuotationContext["currency"] } };

  const shareRes = await api.postQuotationShare(workspaceId, quotationId, { action: "create", generation: null });
  expect(shareRes.status()).toBe(200);
  const shareJson = (await shareRes.json()) as { token: string; generation: string; expiresAt: string };
  // Published links are view-only until the workspace explicitly enables acceptance.
  let generation = shareJson.generation;
  if (options?.acceptanceEnabled !== false) {
    const configured = await api.patchQuotationShare(workspaceId, quotationId, {
      generation, acceptanceEnabled: true, email: null, phone: null, whatsapp: null,
    });
    expect(configured.status()).toBe(200);
    const saved = (await configured.json()) as { generation: string; options: { acceptanceEnabled: boolean } };
    expect(saved.options.acceptanceEnabled).toBe(true);
    generation = saved.generation;
  }

  return {
    quotationId,
    revision: issued.quotation.revision,
    totalCents: issued.quotation.totalCents,
    currency: issued.quotation.currency,
    token: shareJson.token,
    generation,
    expiresAt: shareJson.expiresAt,
  };
}
