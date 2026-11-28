import { businessValues } from "../../../src/domain/business-profile";
import { sameOrigin } from "../../../src/server/supabase";
import { asProfile, currentAccount, failed, json, workspaceById } from "../../../src/server/workspaces";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const account = await currentAccount();
    if (!account) return failed(401);
    const values = businessValues(await request.json().catch(() => null));
    if (!values) return failed(400);
    const { data: id, error } = await account.supabase.rpc("create_initial_workspace", {
      p_name: values.name, p_contact_email: values.contactEmail, p_locale: values.locale,
      p_time_zone: values.timeZone, p_currency: values.currency, p_brand_color: values.color,
    });
    if (error) return failed(503);
    const row = await workspaceById(account.supabase, id as string);
    return row ? json(asProfile(row)) : failed(503);
  } catch {
    return failed(503);
  }
}
