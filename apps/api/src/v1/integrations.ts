import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { ConnectIntegrationBody, INTEGRATIONS, type IntegrationCapability, Integration, IntegrationList, IntegrationProvider, Ok, SttStatus, TranscribeBody, Transcription } from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { LIMITS } from "../lib/rate-limit.ts";
import { requireOrgAdmin, requireOrgMember } from "../lib/scope.ts";
import { requireAuth } from "../middleware/auth.ts";

const tags = ["integrations"];
/** The names of the services that offer a capability, for error texts ("Mistral", "Luma or …"). */
export const providersFor = (capability: IntegrationCapability) =>
	INTEGRATIONS.filter((info) => info.capabilities.includes(capability))
		.map((info) => info.name)
		.join(" or ");
const ProviderParam = z.object({ provider: IntegrationProvider });
const OrgProviderParam = z.object({ org: z.string(), provider: IntegrationProvider });
const OrgParam = z.object({ org: z.string() });

const mine = createRoute({ method: "get", path: "/me/integrations", tags, summary: "Outside services you connected, and the ones you can", responses: { 200: jsonRes(IntegrationList), ...errorResponses } });
const connectMine = createRoute({ method: "put", path: "/me/integrations/{provider}", tags, summary: "Connect a service with your own key (checked with the service first)", request: { params: ProviderParam, body: jsonBody(ConnectIntegrationBody) }, responses: { 200: jsonRes(Integration), ...errorResponses } });
const removeMine = createRoute({ method: "delete", path: "/me/integrations/{provider}", tags, summary: "Forget your key for a service", request: { params: ProviderParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const orgs = createRoute({ method: "get", path: "/orgs/{org}/integrations", tags, summary: "Services the organization connected for its members", request: { params: OrgParam }, responses: { 200: jsonRes(IntegrationList), ...errorResponses } });
const connectOrg = createRoute({ method: "put", path: "/orgs/{org}/integrations/{provider}", tags, summary: "Connect a service for everyone in the organization (org admins)", request: { params: OrgProviderParam, body: jsonBody(ConnectIntegrationBody) }, responses: { 200: jsonRes(Integration), ...errorResponses } });
const removeOrg = createRoute({ method: "delete", path: "/orgs/{org}/integrations/{provider}", tags, summary: "Forget the organization's key for a service (org admins)", request: { params: OrgProviderParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const sttStatus = createRoute({ method: "get", path: "/stt/status", tags, summary: "Whether dictation can use server speech to text, with your key or the organization's", request: { query: z.object({ org: z.string().max(100).optional() }) }, responses: { 200: jsonRes(SttStatus), ...errorResponses } });
const transcribe = createRoute({ method: "post", path: "/stt/transcribe", tags, summary: "Turn a recording into text with the connected speech-to-text service", request: { body: jsonBody(TranscribeBody) }, responses: { 200: jsonRes(Transcription), ...errorResponses } });

/**
 * Integrations: outside services connected with a person's or an
 * organization's own key. A person's key is theirs alone; an organization's
 * is used for any member who has none. Keys are never returned.
 */
export function registerIntegrationRoutes(v1: App, deps: AppDeps): void {
	const { integrations, limiter } = deps;

	/** The organization whose key the caller may fall back on: one they belong to, else nobody's. */
	async function orgOf(c: Parameters<typeof requireOrgMember>[0], org: string | undefined): Promise<string | null> {
		return org ? (await requireOrgMember(c, org)).org.id : null;
	}

	v1.openapi(mine, async (c) => {
		const auth = requireAuth(c);
		return c.json({ integrations: await integrations.list("user", auth.user.id) }, 200);
	});

	v1.openapi(connectMine, async (c) => {
		const auth = requireAuth(c);
		await limiter.hit(`integration:${auth.user.id}`, LIMITS.integrationConnect);
		return c.json(await integrations.connect("user", auth.user.id, c.req.valid("param").provider, c.req.valid("json").apiKey), 200);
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
		return c.json(await integrations.connect("org", scope.org.id, provider, c.req.valid("json").apiKey), 200);
	});

	v1.openapi(removeOrg, async (c) => {
		const { org, provider } = c.req.valid("param");
		const scope = await requireOrgAdmin(c, org);
		await integrations.disconnect("org", scope.org.id, provider);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(sttStatus, async (c) => {
		const auth = requireAuth(c);
		const found = await integrations.resolveFor("dictation", auth.user.id, await orgOf(c, c.req.valid("query").org));
		return c.json({ available: !!found, source: found?.source ?? null }, 200);
	});

	v1.openapi(transcribe, async (c) => {
		const auth = requireAuth(c);
		const body = c.req.valid("json");
		const found = await integrations.resolveFor("dictation", auth.user.id, await orgOf(c, body.org));
		if (!found) throw new RequestError(409, "integration_missing", `Connect ${providersFor("dictation")} under Account → Integrations to dictate here.`);
		await limiter.hit(`stt:${auth.user.id}`, LIMITS.transcribe);
		const audio = Buffer.from(body.audio, "base64");
		if (audio.length === 0) throw new RequestError(400, "invalid_request", "The recording is empty.");
		return c.json({ text: await integrations.transcribe(found, audio, body.mimeType) }, 200);
	});
}
