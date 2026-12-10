import { launchCountry, marketTimeZone } from "../../../src/domain/markets";
import { businessDetails, businessValues } from "../../../src/domain/business-profile";
import { readJsonObject } from "../../../src/server/request-json";
import { sameOrigin } from "../../../src/server/supabase";
import { asProfile, currentAccount, failed, json, workspaceById, workspaceIdFormat } from "../../../src/server/workspaces";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const account = await currentAccount();
    if (!account) return failed(401);
    const body = await readJsonObject(request, 4096);
    if (!body) return failed(400);
    const values = businessValues(body);
    const requestedId = body.requestId;
    const creatingWorkspace = requestedId !== undefined;
    if (!values || (creatingWorkspace && (typeof requestedId !== "string" || !workspaceIdFormat.test(requestedId)))) return failed(400);
    const details = businessDetails(body, creatingWorkspace);
    if (!details) return failed(400);
    if (details.countryCode && (!launchCountry(details.countryCode) || !marketTimeZone(details.countryCode, values.timeZone))) {
      return json({ error: "Choose an available business market and a time zone for that country." }, 400);
    }
    const profile = {
      p_name: values.name, p_contact_email: values.contactEmail, p_locale: values.locale,
      p_time_zone: values.timeZone, p_currency: values.currency, p_brand_color: values.color,
    };
    const { data: id, error } = creatingWorkspace
      ? await account.supabase.rpc("create_workspace", {
        ...profile, p_id: requestedId, p_industry: details.industry, p_country_code: details.countryCode, p_website_url: details.website ?? "",
      })
      : await account.supabase.rpc("create_initial_workspace", profile);
    if (error?.code === "42501") return json({ error: "Your account can’t create another workspace right now." }, 403);
    if (error?.code === "23505") return failed(409);
    if (error) return failed(["22023", "23514"].includes(error.code) ? 400 : 503);
    const row = typeof id === "string" ? await workspaceById(account.supabase, id) : null;
    return row ? json(asProfile(row), creatingWorkspace ? 201 : 200) : failed(503);
  } catch {
    return failed(503);
  }
}
