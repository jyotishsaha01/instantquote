import { launchCountry, marketTimeZone } from "../../../../src/domain/markets";
import { businessDetails, businessInfo, businessValues } from "../../../../src/domain/business-profile";
import { brandOverrides } from "../../../../src/domain/branding";
import { readJsonObject } from "../../../../src/server/request-json";
import { sameOrigin } from "../../../../src/server/supabase";
import { asProfile, failed, json, updateWorkspaceProfile, workspaceAccess } from "../../../../src/server/workspaces";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const access = await workspaceAccess(id, "read");
    return access.status === 200 ? json(asProfile(access.row)) : failed(access.status);
  } catch {
    return failed(503);
  }
}

export async function PATCH(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const { id } = await params;
    const access = await workspaceAccess(id, "editProfile");
    if (access.status !== 200) return failed(access.status);
    const body = await readJsonObject(request, 16384);
    if (!body) return failed(400);
    const values = businessValues(body);
    const details = businessDetails(body);
    const info = body.info === undefined ? undefined : businessInfo(body.info);
    const branding = body.branding === undefined ? undefined : brandOverrides(body.branding);
    if (!values || !details || info === null || branding === null || branding?.primary !== undefined) return failed(400);
    const country = details.countryCode ?? access.row.country_code;
    const changingCountry = country !== access.row.country_code;
    if ((changingCountry && !launchCountry(country))
      || (launchCountry(country) && (changingCountry || values.timeZone !== access.row.time_zone) && !marketTimeZone(country, values.timeZone))) {
      return json({ error: "Choose an available business market and a time zone for that country." }, 400);
    }
    const { data: row, error } = await updateWorkspaceProfile(access.supabase, access.row.id, { ...values, ...details, info, branding });
    if (error) return failed(error.code === "23514" ? 400 : 503);
    return row ? json(asProfile(row)) : failed(404);
  } catch {
    return failed(503);
  }
}
