import { randomUUID } from "node:crypto";
import { pricedDraft } from "../../../../../src/domain/quote-draft";
import { copyReusableIntoDraft } from "../../../../../src/domain/reusable-draft";
import { reusableDefinition, reusableIdentifier, reusableRestriction, reusableUuid,
  type DraftSource, type ReusableDefinition } from "../../../../../src/domain/reusable-service";
import { workspacePricingAccess } from "../../../../../src/server/pricing-entitlements";
import { readQuoteDraft } from "../../../../../src/server/quote-drafts";
import { fromDraftService, listReusableItems, readReusableItem, reusableAllowance,
  reusableLinkedSources } from "../../../../../src/server/reusable-services";
import { readJsonObject } from "../../../../../src/server/request-json";
import { privilegedSupabase, sameOrigin } from "../../../../../src/server/supabase";
import { failed, json, workspaceAccess } from "../../../../../src/server/workspaces";

type Context = { params: Promise<{ id: string }> };
const validId = (value: unknown): value is string => typeof value === "string" && reusableUuid.test(value);
const validField = (value: unknown): value is string => typeof value === "string" && reusableIdentifier.test(value);
const validRevision = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value > 0 && value < 2147483647;
const invalid = () => json({ error: "Check the item details and try again." }, 400);
const missing = () => json({ error: "This item or draft is unavailable in your workspace." }, 404);
const conflict = () => json({ error: "This item, draft or workspace plan changed. Refresh and review the latest version." }, 409);
const pageSize = 100;

export async function GET(request: Request, { params }: Context) {
  try {
    const access = await workspaceAccess((await params).id, "manageForms");
    if (access.status !== 200) return failed(access.status);
    const offset = Number(new URL(request.url).searchParams.get("offset") ?? 0);
    if (!Number.isInteger(offset) || offset < 0 || offset > 10000000) return invalid();
    const [items, allowance] = await Promise.all([listReusableItems(access, offset, pageSize), reusableAllowance(access)]);
    if (!allowance) return missing();
    return json({ items, allowance, next: items.length === pageSize ? offset + pageSize : null });
  } catch {
    return failed(503);
  }
}

const actionKeys = {
  create: ["definition"],
  "save-from-draft": ["form", "draftRevision", "field", "option"],
  edit: ["id", "revision", "definition"],
  duplicate: ["id", "revision"],
  disable: ["id", "revision"],
  enable: ["id", "revision"],
  archive: ["id", "revision"],
  restore: ["id", "revision"],
  delete: ["id", "revision", "confirmed"],
  copy: ["id", "revision", "destination", "confirmed"],
  preview: ["id", "revision", "form", "draftRevision", "replaceOverrides", "confirmed", "included"],
  apply: ["id", "revision", "form", "draftRevision", "replaceOverrides", "confirmed", "included"],
  "request-capacity": ["blocks"],
} as const;

export async function POST(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const access = await workspaceAccess((await params).id, "manageForms");
    if (access.status !== 200) return failed(access.status);
    const input = await readJsonObject(request, 24 * 1024);
    if (!input || typeof input.action !== "string" || !Object.hasOwn(actionKeys, input.action)) return invalid();
    const action = input.action as keyof typeof actionKeys;
    if (Object.keys(input).some((key) => key !== "action" && !(actionKeys[action] as readonly string[]).includes(key))) return invalid();
    const hasItem = !["create", "save-from-draft", "request-capacity"].includes(action);
    if (hasItem && (!validId(input.id) || !validRevision(input.revision))) return invalid();
    if ((action === "copy" || action === "delete" || action === "apply") && input.confirmed !== true) return invalid();
    if (action === "copy" && (!validId(input.destination) || input.destination === access.row.id)) return invalid();
    const destination = action === "copy" && validId(input.destination) ? await workspaceAccess(input.destination, "manageForms") : access;
    if (destination.status !== 200) return failed(destination.status);

    const item = hasItem && validId(input.id) ? await readReusableItem(access, input.id) : null;
    if (hasItem && !item) return missing();
    if (item && item.revision !== input.revision) return conflict();
    const policyNeeded = !["disable", "archive", "delete"].includes(action);
    const [sourcePolicy, targetPolicy] = await Promise.all([
      policyNeeded ? workspacePricingAccess(access.row.id) : null,
      action === "copy" ? workspacePricingAccess(destination.row.id) : null,
    ]);
    if (action === "copy" && sourcePolicy?.access.plan !== "agency") return failed(403);
    let definition = item?.definition;
    let native: DraftSource | null = null;
    let draftMutation: { form: string; revision: number; configuration?: unknown; workspaceCurrency?: string } | null = null;

    if (action === "create" || action === "edit") {
      if (!reusableDefinition(input.definition) || (item && item.definition.kind !== input.definition.kind)) return invalid();
      definition = { ...input.definition, name: input.definition.name.trim(), category: input.definition.category.trim(),
        description: input.definition.description.trim() };
    }
    if (action === "save-from-draft" || action === "preview" || action === "apply") {
      if (!validId(input.form) || !validRevision(input.draftRevision)) return invalid();
      const draft = await readQuoteDraft(access.supabase, access.row.id, input.form);
      if (!draft) return missing();
      if (draft.revision !== input.draftRevision) return conflict();
      draftMutation = { form: input.form, revision: draft.revision, workspaceCurrency: access.row.currency };
      if (action === "save-from-draft") {
        if (!validField(input.field) || (input.option !== undefined && !validField(input.option))) return invalid();
        native = { form: input.form, field: input.field, ...(typeof input.option === "string" && { option: input.option }) };
        if (native.option === "bundle" && !draft.configuration.fields.some(({ id }) => id === native!.field)
          && !sourcePolicy?.access.allowed.includes("PC24")) return failed(403);
        const currency = draft.configuration.currencyOverride ?? access.row.currency;
        const reusableId = native.field.startsWith("library-") ? native.field.slice(8) : "";
        const original = native.option === "included" && validId(reusableId) ? await readReusableItem(access, reusableId) : null;
        const extracted = fromDraftService(pricedDraft(draft.configuration, currency), native, currency, original);
        if (!reusableDefinition(extracted)) return json({ error: "This draft charge cannot be saved by itself. Create a reusable item with its own rate." }, 422);
        definition = extracted;
      } else {
        if (!item || typeof input.replaceOverrides !== "boolean" || (input.included !== undefined && (
          !Array.isArray(input.included) || input.included.length > 8 || !input.included.every(Number.isSafeInteger)))) return invalid();
        const restricted = sourcePolicy && reusableRestriction(item.definition, sourcePolicy.access);
        if (restricted) return json({ error: restricted }, 403);
        const applied = copyReusableIntoDraft(draft.configuration, item, {
          currency: access.row.currency, form: input.form, replaceOverrides: input.replaceOverrides,
          ...(Array.isArray(input.included) && { included: input.included }),
          linkedSources: await reusableLinkedSources(access, item.definition),
        });
        if (typeof applied === "string") return json({ error: applied }, 422);
        if (action === "preview") return json({ changes: applied.changes, currency: item.definition.currency,
          quantitiesChanged: applied.quantitiesChanged, included: applied.included });
        draftMutation.configuration = applied.configuration;
      }
    }
    if (definition && action === "duplicate") definition = { ...definition, name: definition.name.slice(0, 55).toWellFormed() + " copy" };
    if (definition?.kind === "package" && action === "copy") {
      definition = { ...definition, components: definition.components.map(({ serviceId: _sourceId, ...component }) => ({ ...component, id: randomUUID() })) };
    }
    if (definition && sourcePolicy) {
      const restriction = reusableRestriction(definition, sourcePolicy.access)
        ?? (targetPolicy && reusableRestriction(definition, targetPolicy.access));
      if (restriction) return json({ error: restriction }, 403);
    }
    if (action === "request-capacity") {
      if (access.role !== "owner") return failed(403);
      if (typeof input.blocks !== "number" || !Number.isInteger(input.blocks) || input.blocks < 0 || input.blocks > 1000000) return invalid();
    }

    const creates = ["create", "save-from-draft", "duplicate", "copy"].includes(action);
    const id = creates ? randomUUID() : input.id ?? null;
    const { data, error } = await privilegedSupabase().rpc("mutate_reusable_item", {
      p_workspace_id: access.row.id, p_destination_id: destination.row.id, p_actor_id: access.user.id,
      p_action: action === "save-from-draft" ? "create" : action, p_id: input.id ?? null, p_new_id: id,
      p_revision: input.revision ?? null, p_definition: action === "request-capacity" ? { blocks: input.blocks } : definition ?? null,
      p_source: native, p_source_policy: sourcePolicy?.token ?? null, p_destination_policy: targetPolicy?.token ?? sourcePolicy?.token ?? null,
      p_draft: draftMutation,
    });
    if (error) return failed(503);
    if (data === "not-found") return missing();
    if (data === "conflict" || data === "policy-conflict") return conflict();
    if (data === "limit") return json({ error: "This reusable library has reached its allowance. Disabled and archived items still count.", code: "limit" }, 409);
    if (data === "already-saved") return json({ error: "This charge is already in the library. Open it there to duplicate or edit it." }, 409);
    if (data === "referenced") return json({ error: "This service is linked to a saved package. Remove its package links or archive the service.", code: "referenced" }, 409);
    if (data === "invalid-reference") return json({ error: "Choose an available service from this workspace for each linked component." }, 422);
    if (data === "forbidden") return failed(403);
    if (data !== "saved") return invalid();
    return json({ id }, creates ? 201 : 200);
  } catch {
    return failed(503);
  }
}
