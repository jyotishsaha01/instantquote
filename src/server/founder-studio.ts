import "server-only";

import { cache } from "react";
import { currentAccount } from "./workspaces";
import { privilegedSupabase } from "./supabase";
import type { ProductAudit, ProductEnvironment, ProductKind, ProductRecord, ProductSettings, ProductVersion } from "../domain/product-configuration";

export const founderAccess = cache(async () => {
  const account = await currentAccount();
  if (!account) return { status: 401 as const };
  if (account.user.app_metadata.instantquote_founder !== true) return { status: 403 as const };
  const { data, error } = await account.supabase.rpc("founder_session_active");
  if (error || data !== true) return { status: 403 as const, needsMfa: true };
  return { status: 200 as const, account };
});

export async function productRecords(environment: ProductEnvironment, releasedOnly = false) {
  const db = privilegedSupabase();
  let query = db.from("product_configurations")
    .select("kind,key,revision,draft,active_version").eq("environment",environment).order("kind").order("key");
  if (releasedOnly) query = query.not("active_version","is",null);
  const { data, error } = await query.limit(1000);
  if (error) throw error;
  if (!data.length) return [];
  // Resolve only versions selected by the catalogue pointer. Drafts and historical
  // versions never participate in a live catalogue projection.
  const selected = data.filter((item) => item.active_version !== null);
  const versions = new Map<string, { active: boolean; snapshot: ProductSettings[ProductKind] }>();
  for (let index = 0; index < selected.length; index += 50) {
    const clauses = selected.slice(index,index + 50).map(({kind,key,active_version}) =>
      `and(kind.eq.${kind},key.eq.${key},version.eq.${active_version})`).join(",");
    const { data: rows, error: versionError } = await db.from("product_configuration_versions")
      .select("kind,key,version,active,snapshot").eq("environment",environment).or(clauses);
    if (versionError) throw versionError;
    rows.forEach((row) => versions.set(row.kind + ":" + row.key,row));
  }
  return data.map(({kind,key,revision,draft,active_version}) => {
    const published = versions.get(kind + ":" + key);
    return { kind,key,revision,draft,version: active_version,active: published?.active ?? null,snapshot: published?.snapshot ?? null } as ProductRecord;
  });
}

export const releasedProduct = cache(() => process.env.SUPABASE_URL ? productRecords("live",true) : Promise.resolve([]));

export async function studioHistory(environment: ProductEnvironment,kind: ProductKind,key: string) {
  const db = privilegedSupabase();
  const [history,audit] = await Promise.all([
    db.from("product_configuration_versions").select("version,active,recorded_at,actor,action")
      .eq("environment",environment).eq("kind",kind).eq("key",key).order("version",{ascending:false}).limit(50),
    db.from("product_configuration_audit").select("kind,key,revision,version,actor,action,recorded_at")
      .eq("environment",environment).eq("kind",kind).eq("key",key).order("id",{ascending:false}).limit(50),
  ]);
  if (history.error || audit.error) throw history.error ?? audit.error;
  return { history: history.data as ProductVersion[], audit: audit.data as ProductAudit[] };
}

export async function productEpoch(environment: ProductEnvironment) {
  const { data,error } = await privilegedSupabase().from("product_configuration_audit").select("id")
    .eq("environment",environment).in("action",["activate","retire"]).order("id",{ascending:false}).limit(1).maybeSingle();
  if (error) throw error;
  return data?.id ?? 0;
}

export async function productActivity() {
  const start = new Date(Date.now() - 30 * 86400000).toISOString().slice(0,10);
  const { data,error } = await privilegedSupabase().from("product_funnel_counts").select("event,event_count").gte("day",start).limit(500);
  if (error) throw error;
  const counts = new Map<string,number>();
  for (const {event,event_count} of data) counts.set(event,(counts.get(event) ?? 0) + Number(event_count));
  return [...counts].sort(([a],[b]) => a.localeCompare(b));
}
