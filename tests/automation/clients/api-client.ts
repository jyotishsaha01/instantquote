import type { APIRequestContext, APIResponse } from "@playwright/test";

export class WorkspaceApiClient {
  constructor(
    private readonly request: APIRequestContext,
    private readonly baseURL: string,
  ) {}

  private headers(extra?: Record<string, string>): Record<string, string> {
    return {
      Origin: this.baseURL,
      ...extra,
    };
  }

  getWorkspace(workspaceId: string): Promise<APIResponse> {
    return this.request.get(`/api/workspaces/${workspaceId}`);
  }

  patchWorkspace(workspaceId: string, body: unknown): Promise<APIResponse> {
    return this.request.patch(`/api/workspaces/${workspaceId}`, {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: body,
    });
  }

  activateWorkspace(workspaceId: string): Promise<APIResponse> {
    return this.request.post(`/api/workspaces/${workspaceId}/active`, {
      headers: this.headers(),
    });
  }

  getEnquiries(workspaceId: string): Promise<APIResponse> {
    return this.request.get(`/api/workspaces/${workspaceId}/enquiries`);
  }

  exportData(workspaceId: string, kind: "enquiries" | "quotations"): Promise<APIResponse> {
    return this.request.get(`/api/workspaces/${workspaceId}/export?kind=${kind}`);
  }

  getTeam(workspaceId: string): Promise<APIResponse> {
    return this.request.get(`/api/workspaces/${workspaceId}/team`);
  }

  postTeamAction(workspaceId: string, body: unknown): Promise<APIResponse> {
    return this.request.post(`/api/workspaces/${workspaceId}/team`, {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: body,
    });
  }

  getDraft(workspaceId: string, formId?: string): Promise<APIResponse> {
    const query = formId ? `?form=${formId}` : "";
    return this.request.get(`/api/workspaces/${workspaceId}/draft${query}`);
  }

  saveDraft(workspaceId: string, body: unknown, formId?: string): Promise<APIResponse> {
    const query = formId ? `?form=${formId}` : "";
    return this.request.put(`/api/workspaces/${workspaceId}/draft${query}`, {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: body,
    });
  }

  listForms(workspaceId: string): Promise<APIResponse> {
    return this.request.get(`/api/workspaces/${workspaceId}/forms`);
  }

  postFormAction(workspaceId: string, body: unknown): Promise<APIResponse> {
    return this.request.post(`/api/workspaces/${workspaceId}/forms`, {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: body,
    });
  }

  getQuotations(workspaceId: string): Promise<APIResponse> {
    return this.request.get(`/api/workspaces/${workspaceId}/quotations`);
  }

  getQuotationsWithQuery(workspaceId: string, params?: Record<string, string>): Promise<APIResponse> {
    const suffix = params ? `?${new URLSearchParams(params).toString()}` : "";
    return this.request.get(`/api/workspaces/${workspaceId}/quotations${suffix}`);
  }

  createQuotationFromSource(
    workspaceId: string,
    body: { enquiry: string } | { quotation: string; revision: number },
  ): Promise<APIResponse> {
    return this.request.post(`/api/workspaces/${workspaceId}/quotations`, {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: body,
    });
  }

  getDraftPdfPreview(workspaceId: string, quotationId: string, body: unknown): Promise<APIResponse> {
    return this.request.post(`/api/workspaces/${workspaceId}/quotations/${quotationId}/pdf`, {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: body,
    });
  }

  getIssuedQuotationPdf(
    workspaceId: string,
    quotationId: string,
    revision?: number,
    options?: { inline?: boolean; page?: number },
  ): Promise<APIResponse> {
    const params = new URLSearchParams();
    if (revision !== undefined) params.set("revision", String(revision));
    if (options?.inline) params.set("inline", "1");
    if (options?.page !== undefined) params.set("page", String(options.page));
    const suffix = params.toString() ? `?${params.toString()}` : "";
    return this.request.get(`/api/workspaces/${workspaceId}/quotations/${quotationId}/pdf${suffix}`);
  }

  saveManualQuotation(workspaceId: string, quotationId: string, body: unknown): Promise<APIResponse> {
    return this.request.put(`/api/workspaces/${workspaceId}/quotations/${quotationId}`, {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: body,
    });
  }

  issueManualQuotation(workspaceId: string, quotationId: string, version: number, review?: string): Promise<APIResponse> {
    return this.request.post(`/api/workspaces/${workspaceId}/quotations/${quotationId}`, {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: { version, ...(review ? { review } : {}) },
    });
  }

  getQuotationDraftPreview(workspaceId: string, quotationId: string, asset?: "logo" | "cover"): Promise<APIResponse> {
    const params = new URLSearchParams({ preview: "1", ...(asset ? { asset } : {}) });
    return this.request.get(`/api/workspaces/${workspaceId}/quotations/${quotationId}?${params.toString()}`);
  }

  getQuotationRecord(workspaceId: string, quotationId: string, revision?: number): Promise<APIResponse> {
    const suffix = revision !== undefined ? `?revision=${revision}` : "";
    return this.request.get(`/api/workspaces/${workspaceId}/quotations/${quotationId}${suffix}`);
  }

  deleteQuotationDraft(workspaceId: string, quotationId: string, version: number, confirm = true): Promise<APIResponse> {
    return this.request.delete(`/api/workspaces/${workspaceId}/quotations/${quotationId}`, {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: { version, confirm },
    });
  }

  postQuotationRevision(workspaceId: string, quotationId: string, body: unknown): Promise<APIResponse> {
    return this.request.post(`/api/workspaces/${workspaceId}/quotations/${quotationId}/revisions`, {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: body,
    });
  }

  uploadLogo(workspaceId: string, fileName: string, mimeType: string, content: Buffer): Promise<APIResponse> {
    return this.request.post(`/api/workspaces/${workspaceId}/logo`, {
      headers: this.headers(),
      multipart: {
        logo: {
          name: fileName,
          mimeType,
          buffer: content,
        },
      },
    });
  }

  uploadCover(workspaceId: string, fileName: string, mimeType: string, content: Buffer): Promise<APIResponse> {
    return this.request.post(`/api/workspaces/${workspaceId}/cover`, {
      headers: this.headers(),
      multipart: {
        cover: {
          name: fileName,
          mimeType,
          buffer: content,
        },
      },
    });
  }

  getFormHistory(workspaceId: string, formId: string, before?: number): Promise<APIResponse> {
    const params = new URLSearchParams({ form: formId, ...(before !== undefined ? { before: String(before) } : {}) });
    return this.request.get(`/api/workspaces/${workspaceId}/forms?${params.toString()}`);
  }

  getPublicQuotePage(slug: string, via?: string): Promise<APIResponse> {
    const suffix = via ? `?via=${encodeURIComponent(via)}` : "";
    return this.request.get(`/quote/${slug}${suffix}`);
  }

  getPublicEmbedPage(slug: string, params?: Record<string, string>): Promise<APIResponse> {
    const suffix = params ? `?${new URLSearchParams(params).toString()}` : "";
    return this.request.get(`/embed/${slug}${suffix}`);
  }

  getPublicQuoteLogo(slug: string, version: number, ifNoneMatch?: string): Promise<APIResponse> {
    return this.request.get(`/api/public-quotes/${slug}/logo?v=${version}`, {
      headers: ifNoneMatch ? { "If-None-Match": ifNoneMatch } : undefined,
    });
  }

  getPublicQuoteCover(slug: string, version: number, ifNoneMatch?: string): Promise<APIResponse> {
    return this.request.get(`/api/public-quotes/${slug}/cover?v=${version}`, {
      headers: ifNoneMatch ? { "If-None-Match": ifNoneMatch } : undefined,
    });
  }

  submitPublicEnquiry(slug: string, body: unknown): Promise<APIResponse> {
    return this.request.post(`/api/public-quotes/${slug}/enquiries`, {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: body,
    });
  }

  postPublicQuoteTraffic(slug: string, body: unknown): Promise<APIResponse> {
    return this.request.post(`/api/public-quotes/${slug}/traffic`, {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: body,
    });
  }

  getWebsiteIntegrations(workspaceId: string, formId: string, scope?: "hosted"): Promise<APIResponse> {
    const query = new URLSearchParams({ form: formId, ...(scope ? { scope } : {}) }).toString();
    return this.request.get(`/api/workspaces/${workspaceId}/website-integrations?${query}`);
  }

  postWebsiteIntegration(workspaceId: string, body: unknown): Promise<APIResponse> {
    return this.request.post(`/api/workspaces/${workspaceId}/website-integrations`, {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: body,
    });
  }

  verifyWordPressConnection(body: unknown): Promise<APIResponse> {
    return this.request.post("/api/website-integrations/connection", {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: body,
    });
  }

  getPublicWidget(widgetId: string, params?: Record<string, string>, extraHeaders?: Record<string, string>): Promise<APIResponse> {
    const suffix = params ? `?${new URLSearchParams(params).toString()}` : "";
    return this.request.get(`/api/website-integrations/widget/${widgetId}${suffix}`, {
      ...(extraHeaders ? { headers: extraHeaders } : {}),
    });
  }

  getEnquiriesWithQuery(workspaceId: string, params: Record<string, string>): Promise<APIResponse> {
    const suffix = new URLSearchParams(params).toString();
    return this.request.get(`/api/workspaces/${workspaceId}/enquiries?${suffix}`);
  }

  getEnquiryFollowUp(workspaceId: string, enquiryId: string): Promise<APIResponse> {
    return this.request.get(`/api/workspaces/${workspaceId}/enquiries/${enquiryId}/follow-up`);
  }

  patchEnquiryFollowUp(workspaceId: string, enquiryId: string, body: unknown): Promise<APIResponse> {
    return this.request.patch(`/api/workspaces/${workspaceId}/enquiries/${enquiryId}/follow-up`, {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: body,
    });
  }

  getEnquiryQuotation(workspaceId: string, enquiryId: string): Promise<APIResponse> {
    return this.request.get(`/api/workspaces/${workspaceId}/enquiries/${enquiryId}/quotation`);
  }

  createEnquiryQuotation(workspaceId: string, enquiryId: string, body?: unknown): Promise<APIResponse> {
    return this.request.post(`/api/workspaces/${workspaceId}/enquiries/${enquiryId}/quotation`, {
      headers: this.headers({ "Content-Type": "application/json" }),
      ...(body === undefined ? {} : { data: body }),
    });
  }

  getEnquiryQuotationPdf(workspaceId: string, enquiryId: string): Promise<APIResponse> {
    return this.request.get(`/api/workspaces/${workspaceId}/enquiries/${enquiryId}/quotation/pdf`);
  }

  shareEnquiryQuotation(workspaceId: string, enquiryId: string, body?: unknown): Promise<APIResponse> {
    return this.request.post(`/api/workspaces/${workspaceId}/enquiries/${enquiryId}/quotation/share`, {
      headers: this.headers({ "Content-Type": "application/json" }),
      ...(body === undefined ? {} : { data: body }),
    });
  }

  getQuotationRevisions(workspaceId: string, quotationId: string): Promise<APIResponse> {
    return this.request.get(`/api/workspaces/${workspaceId}/quotations/${quotationId}/revisions`);
  }

  getQuotationOutcome(workspaceId: string, quotationId: string): Promise<APIResponse> {
    return this.request.get(`/api/workspaces/${workspaceId}/quotations/${quotationId}/outcome`);
  }

  patchQuotationOutcome(workspaceId: string, quotationId: string, body: unknown): Promise<APIResponse> {
    return this.request.patch(`/api/workspaces/${workspaceId}/quotations/${quotationId}/outcome`, {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: body,
    });
  }

  getQuotationShare(workspaceId: string, quotationId: string): Promise<APIResponse> {
    return this.request.get(`/api/workspaces/${workspaceId}/quotations/${quotationId}/share`);
  }

  patchQuotationShare(workspaceId: string, quotationId: string, body: unknown): Promise<APIResponse> {
    return this.request.patch(`/api/workspaces/${workspaceId}/quotations/${quotationId}/share`, {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: body,
    });
  }

  postQuotationShare(workspaceId: string, quotationId: string, body: unknown, revision?: number): Promise<APIResponse> {
    const query = revision === undefined ? "" : `?revision=${revision}`;
    return this.request.post(`/api/workspaces/${workspaceId}/quotations/${quotationId}/share${query}`, {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: body,
    });
  }

  getQuotationPdf(workspaceId: string, quotationId: string): Promise<APIResponse> {
    return this.request.get(`/api/workspaces/${workspaceId}/quotations/${quotationId}/pdf`);
  }

  postQuotationPdf(workspaceId: string, quotationId: string, body: unknown): Promise<APIResponse> {
    return this.request.post(`/api/workspaces/${workspaceId}/quotations/${quotationId}/pdf`, {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: body,
    });
  }

  postPublicQuotationAccess(body: unknown): Promise<APIResponse> {
    return this.request.post("/api/public-quotations/access", {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: body,
    });
  }

  postPublicQuotationBooking(body: unknown): Promise<APIResponse> {
    return this.request.post("/api/public-quotations/booking", {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: body,
    });
  }

  getBookings(workspaceId: string, params?: Record<string, string>): Promise<APIResponse> {
    const suffix = params ? `?${new URLSearchParams(params).toString()}` : "";
    return this.request.get(`/api/workspaces/${workspaceId}/bookings${suffix}`);
  }

  patchBooking(workspaceId: string, body: unknown): Promise<APIResponse> {
    return this.request.patch(`/api/workspaces/${workspaceId}/bookings`, {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: body,
    });
  }

  getTransactionalEmail(workspaceId: string, params?: { quote?: string; revision?: number }): Promise<APIResponse> {
    const query = params
      ? `?${new URLSearchParams(
          Object.entries(params)
            .filter(([, value]) => value !== undefined)
            .map(([key, value]) => [key, String(value)]),
        ).toString()}`
      : "";
    return this.request.get(`/api/workspaces/${workspaceId}/transactional-email${query}`);
  }

  putTransactionalEmail(workspaceId: string, body: unknown): Promise<APIResponse> {
    return this.request.put(`/api/workspaces/${workspaceId}/transactional-email`, {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: body,
    });
  }

  postTransactionalEmail(workspaceId: string, body: unknown): Promise<APIResponse> {
    return this.request.post(`/api/workspaces/${workspaceId}/transactional-email`, {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: body,
    });
  }

  getQuotationEmailTemplate(workspaceId: string): Promise<APIResponse> {
    return this.request.get(`/api/workspaces/${workspaceId}/quotation-email-template`);
  }

  putQuotationEmailTemplate(workspaceId: string, body: unknown): Promise<APIResponse> {
    return this.request.put(`/api/workspaces/${workspaceId}/quotation-email-template`, {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: body,
    });
  }

  postQuotationEmailTemplate(workspaceId: string, body: unknown): Promise<APIResponse> {
    return this.request.post(`/api/workspaces/${workspaceId}/quotation-email-template`, {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: body,
    });
  }

  postSesWebhook(body: unknown, extraHeaders?: Record<string, string>): Promise<APIResponse> {
    return this.request.post("/api/notifications/ses", {
      headers: { "Content-Type": "application/json", ...extraHeaders },
      data: body,
    });
  }

  getConversionAnalytics(
    workspaceId: string,
    params?: { days?: string | number; period?: string; form?: string },
  ): Promise<APIResponse> {
    const search = new URLSearchParams();
    if (params?.days !== undefined) search.set("days", String(params.days));
    else if (params?.period !== undefined) search.set("days", params.period);
    if (params?.form !== undefined) search.set("form", params.form);
    const encoded = search.toString();
    return this.request.get(`/api/workspaces/${workspaceId}/conversion${encoded ? `?${encoded}` : ""}`);
  }
}
