import { randomUUID } from "node:crypto";
import { quoteDraft } from "../../../../../src/domain/quote-draft";
import { publicationError } from "../../../../../src/domain/quote-publication";
import { fromTemplate, templates } from "../../../../../src/domain/templates";
import { readQuoteDraft } from "../../../../../src/server/quote-drafts";
import { quoteForms, quoteHistory } from "../../../../../src/server/quote-publications";
import { readJsonObject } from "../../../../../src/server/request-json";
import { privilegedSupabase, sameOrigin } from "../../../../../src/server/supabase";
import { failed, json, workspaceAccess, workspaceIdFormat } from "../../../../../src/server/workspaces";

type Context = { params: Promise<{ id: string }> };
const invalid = () => json({ error: "Check the form details and try again." }, 400);
const conflict = () => json({ error: "The form changed in another tab or session. Reload it before continuing." }, 409);

function version(value: unknown, minimum = 1): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= minimum && value < 2_147_483_647;
}

export async function GET(request: Request, { params }: Context) {
  try {
    const access = await workspaceAccess((await params).id, "read");
    if (access.status !== 200) return failed(access.status);
    const query = new URL(request.url).searchParams;
    const form = query.get("form");
    if (!form) return json(await quoteForms(access.supabase, access.row.id));
    if (!workspaceIdFormat.test(form)) return failed(404);
    const { data: selected, error } = await access.supabase.from("workspace_quote_forms").select("id")
      .eq("workspace_id", access.row.id).eq("id", form).maybeSingle();
    if (error) return failed(503);
    if (!selected) return failed(404);
    const before = query.get("before");
    if (before !== null && (!/^\d+$/.test(before) || !version(Number(before)))) return invalid();
    return json(await quoteHistory(access.supabase, access.row.id, form, before === null ? undefined : Number(before)));
  } catch {
    return failed(503);
  }
}

export async function POST(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const access = await workspaceAccess((await params).id, "manageForms");
    if (access.status !== 200) return failed(access.status);
    const input = await readJsonObject(request, 2048);
    if (!input) return invalid();
    const workspace = access.row.id;
    const client = privilegedSupabase();
    if (input.action === "create") {
      if (typeof input.template !== "string" || !templates.some(({ id }) => id === input.template)) return invalid();
      const id = randomUUID();
      const { data, error } = await client.rpc("create_quote_form", {
        p_workspace_id: workspace, p_actor_id: access.user.id, p_form_id: id,
        p_configuration: quoteDraft(fromTemplate(input.template)),
      });
      if (error) return failed(503);
      return data ? json({ id }, 201) : failed(403);
    }
    const { action, form, lastVersion, publishedVersion, revision, restoreVersion } = input;
    if (action !== "publish" && action !== "archive" && action !== "restore") return invalid();
    if (typeof form !== "string" || !workspaceIdFormat.test(form) || !version(lastVersion, 0)
      || (publishedVersion !== null && !version(publishedVersion))) return invalid();
    if (action === "publish") {
      if (!version(revision) || input.pricingChecked !== true) return invalid();
      const draft = await readQuoteDraft(access.supabase, workspace, form);
      if (!draft) return failed(404);
      if (draft.revision !== revision) return conflict();
      const issue = publicationError(draft.configuration, access.row.currency);
      if (issue) return json({ error: issue }, 422);
    }
    if (action === "restore" && !version(restoreVersion)) return invalid();

    const { data, error } = await client.rpc("change_quote_publication", {
      p_workspace_id: workspace, p_actor_id: access.user.id, p_form_id: form, p_action: action,
      p_last_version: lastVersion, p_published_version: publishedVersion,
      p_revision: action === "publish" ? revision : null,
      p_restore_version: action === "restore" ? restoreVersion : null,
    });
    if (error?.code === "23514" && error.message.includes("quote_version_automatic_limit_precision")) {
      return json({ error: "Review and save the automatic issuance maximum in the current currency before publishing." }, 422);
    }
    if (error) return failed(503);
    if (data === "forbidden") return failed(403);
    if (data === "not-found") return failed(404);
    if (data === "conflict") return conflict();
    if (data === "limit") return json({ error: "This workspace has reached its active form limit. Archive a published form to free a slot. Your draft is saved." }, 409);
    return data === "saved" ? json({ updated: true }) : failed(503);
  } catch {
    return failed(503);
  }
}
