import { randomUUID } from "node:crypto";
import { evaluateStudioCase, studioAnswers, studioBatchLimit, studioExpectation, studioScenarioLimit } from "../../../../../src/domain/pricing-studio";
import { publicationError } from "../../../../../src/domain/quote-publication";
import { enquiryText } from "../../../../../src/domain/quote-enquiry";
import { pricingDigest, pricingStudioAccess, studioCases, studioConfiguration, studioSource, studioSources, studioView } from "../../../../../src/server/pricing-studio";
import { reservePricingStudio } from "../../../../../src/server/quotation-pdf-limit";
import { readJsonObject } from "../../../../../src/server/request-json";
import { privilegedSupabase, sameOrigin } from "../../../../../src/server/supabase";
import { failed, json, workspaceAccess, workspaceIdFormat } from "../../../../../src/server/workspaces";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
const invalid = () => json({ error: "Check the scenario inputs and expected result." }, 400);
const missing = () => json({ error: "This pricing source is unavailable." }, 404);
const conflict = () => json({ error: "The source, scenario or access changed. Reload before continuing." }, 409);

const revision = (value: unknown, minimum = 1): value is number => typeof value === "number" && Number.isInteger(value) && value >= minimum && value < 2_147_483_647;
const identifier = (value: unknown): value is string => typeof value === "string" && workspaceIdFormat.test(value);

export async function GET(request: Request, { params }: Context) {
  try {
    const access = await workspaceAccess((await params).id, "manageForms");
    if (access.status !== 200) return failed(access.status);
    const workspace = access.row.id;
    if (!(await pricingStudioAccess(workspace, access))) return failed(403);
    const query = new URL(request.url).searchParams;
    if (!query.size) return json({ sources: await studioSources(access) });
    const source = await studioSource(query.get("kind"), query.get("source"));
    if (!source) return invalid();
    const record = await studioConfiguration(access, source);
    if (!record) return missing();
    return json(studioView(record, source, await studioCases(workspace, source)));
  } catch {
    return failed(503);
  }
}

export async function POST(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const access = await workspaceAccess((await params).id, "manageForms");
    if (access.status !== 200) return failed(access.status);
    const workspace = access.row.id;
    const permission = await pricingStudioAccess(workspace, access);
    if (!permission) return failed(403);
    const input = await readJsonObject(request, 25 * 1024);
    if (!input) return invalid();
    const { action, id, answers, name, expected, required, cases, scenarioRevision } = input;
    const source = await studioSource(input.kind, input.source);
    const allowed = action === "save" ? ["id", "scenarioRevision", "answers", "name", "expected", "required"]
      : action === "simulate" ? ["answers", "expected"]
        : action === "delete" ? ["id", "scenarioRevision"] : action === "run" ? ["cases"] : null;
    if (!source || !allowed || !revision(input.sourceRevision, 0) || Object.keys(input).some((key) =>
      !["action", "kind", "source", "sourceRevision", ...allowed].includes(key))) return invalid();
    const capacity = reservePricingStudio(access.user.id);
    if (!capacity.release) return Response.json({ error: "Too many test requests. Try again shortly." }, {
      status: 429, headers: { "Retry-After": String(capacity.retryAfter), "Cache-Control": "private, no-store" },
    });
    try {
      const record = await studioConfiguration(access, source);
      if (!record) return missing();
      if (record.revision !== input.sourceRevision) return conflict();
      const { quote, configuration } = record;
      const digest = pricingDigest(configuration, quote.currency, quote.timeZone ?? "UTC");
      let changes: Record<string, unknown>[];

      if (action === "delete") {
        if (!identifier(id) || !revision(scenarioRevision)) return invalid();
        changes = [{ id, revision: scenarioRevision }];
      } else if (action === "save") {
        if (!enquiryText(name, 80) || !(name as string).trim() || typeof required !== "boolean"
          || required && source.kind !== "form" || !studioAnswers(answers, quote) || !studioExpectation(expected)
          || (id !== undefined && (!identifier(id) || !revision(scenarioRevision)))) return invalid();
        changes = [{ id: id ?? randomUUID(), revision: scenarioRevision ?? 0, name: (name as string).trim(), answers, expected, required }];
        if (id === undefined && scenarioRevision !== undefined) return invalid();
      } else {
        const issue = publicationError(configuration, quote.currency, quote.timeZone);
        if (issue) return json({ error: issue }, 422);
        if (action === "simulate") {
          if (!studioAnswers(answers, quote) || !studioExpectation(expected)) return invalid();
          return json({ result: evaluateStudioCase(quote, answers, expected) });
        }
        if (!Array.isArray(cases) || cases.length < 1 || cases.length > studioBatchLimit || cases.some((entry) =>
          !entry || !identifier(entry.id) || !revision(entry.revision) || Object.keys(entry).length !== 2)) return invalid();
        const selected = new Map<string, number>(cases.map(({ id, revision }) => [id.toLowerCase(), revision]));
        if (selected.size !== cases.length) return invalid();
        const saved = await studioCases(workspace, source, [...selected.keys()]);
        if (saved.length !== selected.size || saved.some((row) => selected.get(row.id) !== row.revision)) return conflict();
        if (saved.some((row) => !studioAnswers(row.answers, quote))) return json({
          error: "Some scenarios refer to inputs that have changed. Edit the affected scenarios before running the batch.",
        }, 422);
        changes = saved.map((row) => ({ id: row.id, revision: row.revision, result: evaluateStudioCase(quote, row.answers, row.expected) }));
      }

      const { data, error } = await privilegedSupabase().rpc("change_pricing_scenarios", {
        p_workspace_id: workspace, p_actor_id: access.user.id, p_source_kind: source.kind, p_source_id: source.id,
        p_action: action, p_policy_token: permission.policy, p_founder: permission.founder, p_cases: changes,
        p_pricing_digest: digest, p_source_revision: record.revision,
      });
      if (error) throw error;
      if (data === "forbidden") return failed(403);
      if (data === "conflict") return conflict();
      if (data === "limit") return json({ error: `This workspace has ${studioScenarioLimit} saved tests. Remove an unused test to save another.` }, 409);
      if (data !== "saved") return invalid();
      return json(studioView(record, source, await studioCases(workspace, source)));
    } finally {
      capacity.release();
    }
  } catch {
    return failed(503);
  }
}
