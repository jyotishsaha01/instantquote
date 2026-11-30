import "server-only";

import { randomUUID } from "node:crypto";
import type { DraftConfiguration } from "../domain/quote-draft";
import { componentIdentity, packageOptionsFromField, packageTotal, reusableDefinition, serviceRateFromField, type DraftSource, type PackageComponent, type ReusableAllowance,
  type ReusableDefinition, type ReusableItem } from "../domain/reusable-service";
import type { Currency } from "../domain/currency";
import { privilegedSupabase } from "./supabase";
import type { workspaceAccess } from "./workspaces";

type Access = Extract<Awaited<ReturnType<typeof workspaceAccess>>, { status: 200 }>;
type Row = { id: string; definition: unknown; revision: number; enabled: boolean; archived_at: string | null; source: DraftSource | null };
const itemColumns = "id,definition,revision,enabled,archived_at,source";

function fromRow(row: Row): ReusableItem {
  if (!reusableDefinition(row.definition)) throw new Error("Unsupported reusable service or package.");
  return { id: row.id, definition: row.definition, revision: row.revision,
    enabled: row.enabled, archived: Boolean(row.archived_at), source: row.source };
}

export async function readReusableItem(access: Access, id: string) {
  const { data, error } = await access.supabase.from("workspace_reusable_items").select(itemColumns)
    .eq("workspace_id", access.row.id).eq("id", id).maybeSingle<Row>();
  if (error) throw error;
  return data ? fromRow(data) : null;
}

export async function reusableAllowance(access: Access) {
  const { data, error } = await privilegedSupabase().rpc("reusable_allowance", {
    p_workspace_id: access.row.id, p_actor_id: access.user.id,
  });
  if (error) throw error;
  return data as ReusableAllowance | null;
}

export async function listReusableItems(access: Access, offset: number, size: number) {
  const { data, error } = await access.supabase.from("workspace_reusable_items").select(itemColumns)
    .eq("workspace_id", access.row.id).order("id").range(offset, offset + size - 1).returns<Row[]>();
  if (error) throw error;
  return data.map(fromRow);
}

export async function reusableLinkedSources(access: Access, definition: ReusableDefinition) {
  if (definition.kind !== "package") return [];
  const ids = definition.components.flatMap(({ serviceId }) => serviceId ? [serviceId] : []);
  if (!ids.length) return [];
  const { data, error } = await access.supabase.from("workspace_reusable_items").select("source")
    .eq("workspace_id", access.row.id).eq("kind", "service").in("id", ids).returns<{ source: DraftSource | null }[]>();
  if (error) throw error;
  return data.flatMap(({ source }) => source ? [source] : []);
}

export function fromDraftService(draft: DraftConfiguration, source: DraftSource, currency: Currency,
  original?: ReusableItem | null): ReusableDefinition | null {
  const field = draft.fields.find(({ id }) => id === source.field);
  const details = { name: "", description: field?.settings?.description ?? "", category: "", currency };
  if (source.option === "bundle" && !field) {
    const bundle = draft.pricingModel?.library?.rules.find((rule) => rule.id === source.field && rule.enabled && rule.capability === "PC24");
    if (!bundle || bundle.capability !== "PC24" || !bundle.components.length) return null;
    const parent = draft.fields.find(({ id }) => id === bundle.field);
    if (!parent || parent.kind !== "checkbox" || parent.settings?.disabled) return null;
    const components: PackageComponent[] = [];
    for (const id of bundle.components) {
      const extra = draft.fields.find((candidate) => candidate.id === id && candidate.kind === "checkbox" && !candidate.settings?.disabled);
      if (!extra) return null;
      components.push({ id: randomUUID(), name: extra.label, included: 1000, extra: false,
        rate: { method: "optional", amount: extra.rate, taxable: extra.taxable !== false } });
    }
    return { ...details, kind: "package", name: bundle.name.slice(0, 60).toWellFormed(), components, discount: null,
      price: { mode: "fixed", amount: bundle.price, taxable: bundle.taxable, optional: true } };
  }
  if (source.option && field) {
    const option = packageOptionsFromField(field).find(({ id }) => id === source.option);
    if (!option) return null;
    const fixed = { mode: "fixed" as const, amount: option.cents, taxable: field.taxable !== false,
      ...(field.id.startsWith("library-") && field.options.some(({ id }) => id === "skip") && { optional: true }) };
    const copied = draft.reusableCopies?.find(({ id }) => id === original?.id);
    const baseline = original?.definition;
    if (baseline?.kind === "package" && baseline.currency === currency && copied?.included
      && baseline.components.map(componentIdentity).join(",") === copied.identities.join(",")) {
      let extraIndex = 0;
      const components = baseline.components.flatMap((component, index) => {
        if (component.extra) extraIndex++;
        const extra = component.extra && draft.fields.find(({ id }) => id === `${field.id}-extra-${extraIndex}`);
        const currentRate = extra ? serviceRateFromField(extra) : null;
        const included = copied.included![index];
        return included || currentRate ? [{ ...component, included, extra: Boolean(currentRate), rate: currentRate ?? component.rate }] : [];
      });
      const definition = { ...baseline, ...details, name: option.label, components, price: { ...baseline.price, taxable: fixed.taxable, optional: Boolean(fixed.optional) } };
      return packageTotal(definition) === option.cents ? definition : { ...definition, price: fixed, discount: null };
    }
    const extras = draft.fields.flatMap((entry) => {
      const rate = entry.when?.field === field.id && entry.when.equals === option.id ? serviceRateFromField(entry) : null;
      return rate ? [{ id: randomUUID(), name: entry.label, included: 0, extra: true, rate }] : [];
    });
    if (extras.length > 7) return null;
    return {
      ...details, kind: "package", name: option.label,
      description: option.description ?? details.description, price: fixed, discount: null,
      components: [{ id: randomUUID(), name: option.label, included: 1000, extra: false,
        rate: { method: "fixed", amount: option.cents, taxable: field.taxable !== false } }, ...extras],
    };
  }
  if (source.option) return null;
  if (field) {
    const rate = serviceRateFromField(field);
    return rate ? { ...details, kind: "service", name: field.label, rate } : null;
  }
  const rule = draft.pricingModel?.rules.find(({ id, enabled, direction, mode }) =>
    id === source.field && enabled !== false && direction === "charge" && mode === "fixed");
  return rule ? { ...details, kind: "service", name: rule.name.slice(0, 60).toWellFormed(),
    rate: { method: "fixed", amount: rule.value, taxable: rule.taxable !== false } } : null;
}
