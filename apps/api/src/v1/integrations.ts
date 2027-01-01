import { createRoute, z } from "@hono/zod-openapi";
import { notFound, RequestError } from "@yard/shared";
import {
	BuildIntegrationBody,
	BuiltIntegrationDetail,
	BuiltIntegrationList,
	BuiltIntegrationVersions,
	ConnectIntegrationBody,
	CreateBuiltIntegrationBody,
	Integration,
	IntegrationList,
	IntegrationProvider,
	Ok,
	SttStatus,
	TranscribeBody,
	Transcription,
} from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { BuiltIntegrations, builtIntegrationDetail, builtIntegrationDto, integrationById, integrationVersions, listOrgIntegrations } from "../lib/integrations/built.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { LIMITS } from "../lib/rate-limit.ts";
import { requireOrgAdmin, requireOrgMember } from "../lib/scope.ts";
import { requireWorkspace, workspaceAccess } from "../lib/workspace-scope.ts";
import { requireAuth } from "../middleware/auth.ts";

const tags = ["integrations"];
const ProviderParam = z.object({ provider: IntegrationProvider });
const OrgProviderParam = z.object({ org: z.string(), provider: IntegrationProvider });
const OrgParam = z.object({ org: z.string() });
const IdParam = z.object({ id: z.string() });

const mine = createRoute({ method: "get", path: "/me/integrations", tags, summary: "Outside services you connected, and the ones you can", responses: { 200: jsonRes(IntegrationList), ...errorResponses } });
const connectMine = createRoute({ method: "put", path: "/me/integrations/{provider}", tags, summary: "Connect a service with your own key (checked with the service first)", request: { params: ProviderParam, body: jsonBody(ConnectIntegrationBody) }, responses: { 200: jsonRes(Integration), ...errorResponses } });
const removeMine = createRoute({ method: "delete", path: "/me/integrations/{provider}", tags, summary: "Forget your key for a service", request: { params: ProviderParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const orgs = createRoute({ method: "get", path: "/orgs/{org}/integrations", tags, summary: "Services the organization connected for its members", request: { params: OrgParam }, responses: { 200: jsonRes(IntegrationList), ...errorResponses } });
const connectOrg = createRoute({ method: "put", path: "/orgs/{org}/integrations/{provider}", tags, summary: "Connect a service for everyone in the organization (org admins)", request: { params: OrgProviderParam, body: jsonBody(ConnectIntegrationBody) }, responses: { 200: jsonRes(Integration), ...errorResponses } });
const removeOrg = createRoute({ method: "delete", path: "/orgs/{org}/integrations/{provider}", tags, summary: "Forget the organization's key for a service (org admins)", request: { params: OrgProviderParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const sttStatus = createRoute({ method: "get", path: "/stt/status", tags, summary: "Whether dictation can use server speech to text, with your key or the organization's", request: { query: z.object({ org: z.string().max(100).optional() }) }, responses: { 200: jsonRes(SttStatus), ...errorResponses } });
const transcribe = createRoute({ method: "post", path: "/stt/transcribe", tags, summary: "Turn a recording into text with Mistral", request: { body: jsonBody(TranscribeBody) }, responses: { 200: jsonRes(Transcription), ...errorResponses } });

// Integrations built by agents (A64): `.yard/integrations/<name>/` in a project's home.
const builtList = createRoute({ method: "get", path: "/orgs/{org}/built-integrations", tags, summary: "Integrations agents built in the organization's projects (those you can open)", request: { params: OrgParam }, responses: { 200: jsonRes(BuiltIntegrationList), ...errorResponses } });
const builtCreate = createRoute({ method: "post", path: "/orgs/{org}/built-integrations", tags, summary: "Describe an integration: an agent builds and tests it in the project's box", request: { params: OrgParam, body: jsonBody(CreateBuiltIntegrationBody) }, responses: { 200: jsonRes(BuiltIntegrationDetail), ...errorResponses } });
const builtGet = createRoute({ method: "get", path: "/built-integrations/{id}", tags, summary: "One built integration with its last test output", request: { params: IdParam }, responses: { 200: jsonRes(BuiltIntegrationDetail), ...errorResponses } });
const builtBuild = createRoute({ method: "post", path: "/built-integrations/{id}/build", tags, summary: "Ask the agent to change or fix the integration", request: { params: IdParam, body: jsonBody(BuildIntegrationBody) }, responses: { 200: jsonRes(BuiltIntegrationDetail), ...errorResponses } });
const builtTest = createRoute({ method: "post", path: "/built-integrations/{id}/test", tags, summary: "Run the integration's tests in the project's box", request: { params: IdParam }, responses: { 200: jsonRes(BuiltIntegrationDetail), ...errorResponses } });
const builtVersions = createRoute({ method: "get", path: "/built-integrations/{id}/versions", tags, summary: "The versions builds left, newest first", request: { params: IdParam }, responses: { 200: jsonRes(BuiltIntegrationVersions), ...errorResponses } });

/**
 * Integrations: outside services connected with a person's or an
 * organization's own key. A person's key is theirs alone; an organization's
 * is used for any member who has none. Keys are never returned.
 *
 * Built integrations (A64) are scripts an agent writes and tests in a
 * project's box. Each lives in a project: reading it needs view access there,
 * building and testing it edit access; one in a project the caller cannot
 * open is not found.
 */
export function registerIntegrationRoutes(v1: App, deps: AppDeps): void {
	const { integrations, limiter } = deps;
	const built = new BuiltIntegrations(deps);
	built.install();

	/** The organization whose key the caller may fall back on: one they belong to, else nobody's. */
	async function orgOf(c: Parameters<typeof requireOrgMember>[0], org: string | undefined): Promise<string | null> {
		return org ? (await requireOrgMember(c, org)).org.id : null;
	}

	/** A built integration and the caller's scope in its project: authorised with the caller, routed with the row. */
	async function builtScope(c: Parameters<typeof requireWorkspace>[0], id: string, need: "view" | "edit") {
		requireAuth(c);
		const row = await integrationById(deps.db, id);
		if (!row) throw notFound("integration_not_found");
		const scope = await requireWorkspace(c, row.projectId, need);
		return { row, scope };
	}

	v1.openapi(mine, async (c) => {
		const auth = requireAuth(c);
		return c.json({ integrations: await integrations.list("user", auth.user.id) }, 200);
	});

	v1.openapi(connectMine, async (c) => {
		const auth = requireAuth(c);
		await limiter.hit(`integration:${auth.user.id}`, LIMITS.integrationConnect);
		return c.json(await integrations.connect("user", auth.user.id, c.req.valid("param").provider, c.req.valid("json")), 200);
	});

	v1.openapi(removeMine, async (c) => {
		const auth = requireAuth(c);
		await integrations.disconnect("user", auth.user.id, c.req.valid("param").provider);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(orgs, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		return c.json({ integrations: await integrations.list("org", scope.org.id) }, 200);
	});

	v1.openapi(connectOrg, async (c) => {
		const { org, provider } = c.req.valid("param");
		const scope = await requireOrgAdmin(c, org);
		await limiter.hit(`integration:${scope.auth.user.id}`, LIMITS.integrationConnect);
		return c.json(await integrations.connect("org", scope.org.id, provider, c.req.valid("json")), 200);
	});

	v1.openapi(removeOrg, async (c) => {
		const { org, provider } = c.req.valid("param");
		const scope = await requireOrgAdmin(c, org);
		await integrations.disconnect("org", scope.org.id, provider);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(sttStatus, async (c) => {
		const auth = requireAuth(c);
		const source = await integrations.available("mistral", auth.user.id, await orgOf(c, c.req.valid("query").org));
		return c.json({ available: !!source, source }, 200);
	});

	v1.openapi(transcribe, async (c) => {
		const auth = requireAuth(c);
		const body = c.req.valid("json");
		const found = await integrations.resolve("mistral", auth.user.id, await orgOf(c, body.org));
		if (!found) throw new RequestError(409, "integration_missing", "Connect Mistral under Account → Integrations to dictate here.");
		await limiter.hit(`stt:${auth.user.id}`, LIMITS.transcribe);
		const audio = Buffer.from(body.audio, "base64");
		if (audio.length === 0) throw new RequestError(400, "invalid_request", "The recording is empty.");
		return c.json({ text: await integrations.transcribe(found, audio, body.mimeType) }, 200);
	});

	v1.openapi(builtList, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const rows = await listOrgIntegrations(deps.db, scope.org.id);
		const canOpen = new Map<string, boolean>();
		const out = [];
		for (const r of rows) {
			if (!canOpen.has(r.projectId)) canOpen.set(r.projectId, !!(await workspaceAccess(deps.db, scope.auth.user.id, r.projectId, scope.auth.apiKey)));
			if (canOpen.get(r.projectId)) out.push(builtIntegrationDto(r));
		}
		return c.json({ integrations: out }, 200);
	});

	v1.openapi(builtCreate, async (c) => {
		const org = await requireOrgMember(c, c.req.valid("param").org);
		const body = c.req.valid("json");
		const scope = await requireWorkspace(c, body.project, "edit");
		// The project must be this organization's: another one's answers as if it did not exist.
		if (scope.org.id !== org.org.id) throw notFound("workspace_not_found");
		const row = await built.create({ orgId: org.org.id, projectId: scope.workspace.id, name: body.name, title: body.title, prompt: body.prompt, agentId: body.agentId, userId: scope.auth.user.id });
		return c.json(builtIntegrationDetail(row), 200);
	});

	v1.openapi(builtGet, async (c) => {
		const { row } = await builtScope(c, c.req.valid("param").id, "view");
		return c.json(builtIntegrationDetail(row), 200);
	});

	v1.openapi(builtBuild, async (c) => {
		const { row, scope } = await builtScope(c, c.req.valid("param").id, "edit");
		return c.json(builtIntegrationDetail(await built.build(row, scope.auth.user.id, c.req.valid("json"))), 200);
	});

	v1.openapi(builtTest, async (c) => {
		const { row } = await builtScope(c, c.req.valid("param").id, "edit");
		if (row.version === 0) throw new RequestError(409, "integration_not_built", "Nothing to test yet: the agent has not finished a version.");
		if (row.buildState === "building") throw new RequestError(409, "integration_building", "An agent is building it right now.");
		return c.json(builtIntegrationDetail(await built.test(row)), 200);
	});

	v1.openapi(builtVersions, async (c) => {
		const { row } = await builtScope(c, c.req.valid("param").id, "view");
		return c.json({ versions: await integrationVersions(deps.db, row.objectId) }, 200);
	});
}
