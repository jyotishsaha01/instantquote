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

  saveManualQuotation(workspaceId: string, quotationId: string, body: unknown): Promise<APIResponse> {
    return this.request.put(`/api/workspaces/${workspaceId}/quotations/${quotationId}`, {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: body,
    });
  }

  issueManualQuotation(workspaceId: string, quotationId: string, version: number): Promise<APIResponse> {
    return this.request.post(`/api/workspaces/${workspaceId}/quotations/${quotationId}`, {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: { version },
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

  submitPublicEnquiry(slug: string, body: unknown): Promise<APIResponse> {
    return this.request.post(`/api/public-quotes/${slug}/enquiries`, {
      headers: this.headers({ "Content-Type": "application/json" }),
      data: body,
    });
  }
}
