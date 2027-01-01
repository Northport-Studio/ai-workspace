import { createRoute, z } from "@hono/zod-openapi";
import {
	AcceptIncidentDraftBody,
	ApplyIncidentDraftBody,
	CreateIncidentBody,
	CreateIncidentDraftBody,
	CreateIncidentUpdateBody,
	Incident,
	IncidentDraft,
	IncidentDraftDetail,
	IncidentDraftList,
	IncidentList,
	IncidentUpdate,
	Ok,
	PatchIncidentBody,
	Postmortem,
	PutPostmortemBody,
} from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireDraft, requireIncident, requirePage } from "../lib/status/scope.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

/**
 * Incidents on status pages, their updates and postmortems, and AI drafts of a brief or a postmortem
 * (docs/public/features/status-pages.md). Viewers read; editors write. A draft is written by the requester's own
 * agent and reaches the postmortem only when a person applies the fields they chose. Part of Automations (A63), moved
 * here from the health-checks mod.
 */

const tags = ["status"];
const WsParam = z.object({ ws: z.string() });
const IdParam = z.object({ id: z.string() });

const wsList = createRoute({ method: "get", path: "/workspaces/{ws}/incidents", tags, summary: "Incidents of every status page of the workspace, newest first", request: { params: WsParam }, responses: { 200: jsonRes(IncidentList), ...errorResponses } });
const list = createRoute({ method: "get", path: "/status-pages/{id}/incidents", tags, summary: "A page's incidents, newest first (drafts included)", request: { params: IdParam }, responses: { 200: jsonRes(IncidentList), ...errorResponses } });
const create = createRoute({ method: "post", path: "/status-pages/{id}/incidents", tags, summary: "Open an incident with its first update; a published one emails subscribers", request: { params: IdParam, body: jsonBody(CreateIncidentBody) }, responses: { 200: jsonRes(Incident), ...errorResponses } });
const get = createRoute({ method: "get", path: "/incidents/{id}", tags, summary: "One incident with its updates", request: { params: IdParam }, responses: { 200: jsonRes(Incident), ...errorResponses } });
const patch = createRoute({ method: "patch", path: "/incidents/{id}", tags, summary: "Change an incident: title, status, impact, components, published, internal note", request: { params: IdParam, body: jsonBody(PatchIncidentBody) }, responses: { 200: jsonRes(Incident), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/incidents/{id}", tags, summary: "Delete an incident", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const addUpdate = createRoute({ method: "post", path: "/incidents/{id}/updates", tags, summary: "Post an update; it sets the incident's status and emails subscribers when published", request: { params: IdParam, body: jsonBody(CreateIncidentUpdateBody) }, responses: { 200: jsonRes(IncidentUpdate), ...errorResponses } });
const getPm = createRoute({ method: "get", path: "/incidents/{id}/postmortem", tags, summary: "The incident's postmortem (empty until written), with a Markdown export", request: { params: IdParam }, responses: { 200: jsonRes(Postmortem), ...errorResponses } });
const putPm = createRoute({ method: "put", path: "/incidents/{id}/postmortem", tags, summary: "Write the postmortem; `published: true` shows it on the public incident page", request: { params: IdParam, body: jsonBody(PutPostmortemBody) }, responses: { 200: jsonRes(Postmortem), ...errorResponses } });
const publishPm = createRoute({ method: "post", path: "/incidents/{id}/postmortem/publish", tags, summary: "Publish the postmortem on the public incident page", request: { params: IdParam }, responses: { 200: jsonRes(Postmortem), ...errorResponses } });
const createDraft = createRoute({ method: "post", path: "/incidents/{id}/drafts", tags, summary: "Draft a brief or a postmortem from the incident's evidence with your own agent; answers with the pending draft", request: { params: IdParam, body: jsonBody(CreateIncidentDraftBody) }, responses: { 202: jsonRes(IncidentDraft), ...errorResponses } });
const listDrafts = createRoute({ method: "get", path: "/incidents/{id}/drafts", tags, summary: "The incident's AI drafts, newest first", request: { params: IdParam }, responses: { 200: jsonRes(IncidentDraftList), ...errorResponses } });
const getDraft = createRoute({ method: "get", path: "/incident-drafts/{id}", tags, summary: "One draft with the evidence it was written from", request: { params: IdParam }, responses: { 200: jsonRes(IncidentDraftDetail), ...errorResponses } });
const reviewDraft = createRoute({ method: "post", path: "/incident-drafts/{id}/review", tags, summary: "Mark a ready draft as reviewed", request: { params: IdParam }, responses: { 200: jsonRes(IncidentDraft), ...errorResponses } });
const applyDraft = createRoute({ method: "post", path: "/incident-drafts/{id}/apply", tags, summary: "Copy the chosen fields of a draft into the postmortem (it stays unpublished)", request: { params: IdParam, body: jsonBody(ApplyIncidentDraftBody) }, responses: { 200: jsonRes(IncidentDraft), ...errorResponses } });

const AcceptedDraft = z.object({ draft: IncidentDraft, update: IncidentUpdate }).meta({ id: "AcceptedIncidentDraft" });
const acceptDraft = createRoute({ method: "post", path: "/incident-drafts/{id}/accept", tags, summary: "Post an update draft as the incident's next update (with the person's edits)", request: { params: IdParam, body: jsonBody(AcceptIncidentDraftBody) }, responses: { 200: jsonRes(AcceptedDraft), ...errorResponses } });
const discardDraft = createRoute({ method: "post", path: "/incident-drafts/{id}/discard", tags, summary: "Throw a draft away; nothing is posted or applied", request: { params: IdParam }, responses: { 200: jsonRes(IncidentDraft), ...errorResponses } });

export function registerIncidentRoutes(v1: App, deps: AppDeps): void {
	const status = () => deps.status;

	v1.openapi(wsList, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json({ incidents: await status().listIncidents({ workspaceId: scope.workspace.id }) }, 200);
	});

	v1.openapi(list, async (c) => {
		const { page } = await requirePage(c, c.req.valid("param").id);
		return c.json({ incidents: await status().listIncidents({ pageId: page.id }) }, 200);
	});

	v1.openapi(create, async (c) => {
		const { page, scope } = await requirePage(c, c.req.valid("param").id, "edit");
		return c.json(await status().incidentDto(await status().createIncident(page, c.req.valid("json"), scope.auth.user.id)), 200);
	});

	v1.openapi(get, async (c) => {
		const { incident } = await requireIncident(c, c.req.valid("param").id);
		return c.json(await status().incidentDto(incident), 200);
	});

	v1.openapi(patch, async (c) => {
		const { incident, page } = await requireIncident(c, c.req.valid("param").id, "edit");
		return c.json(await status().incidentDto(await status().patchIncident(incident, page, c.req.valid("json"))), 200);
	});

	v1.openapi(remove, async (c) => {
		const { incident } = await requireIncident(c, c.req.valid("param").id, "edit");
		await status().deleteIncident(incident);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(addUpdate, async (c) => {
		const { incident, page, scope } = await requireIncident(c, c.req.valid("param").id, "edit");
		const u = await status().addUpdate(incident, page, c.req.valid("json"), scope.auth.user.id);
		return c.json({ id: u.id, status: u.status, body: u.body, createdBy: u.createdBy, createdAt: u.createdAt.toISOString() }, 200);
	});

	v1.openapi(getPm, async (c) => {
		const { incident } = await requireIncident(c, c.req.valid("param").id);
		return c.json(await status().postmortemDto(incident, await status().postmortemRow(incident.id)), 200);
	});

	v1.openapi(putPm, async (c) => {
		const { incident, scope } = await requireIncident(c, c.req.valid("param").id, "edit");
		return c.json(await status().postmortemDto(incident, await status().putPostmortem(incident, c.req.valid("json"), scope.auth.user.id)), 200);
	});

	v1.openapi(publishPm, async (c) => {
		const { incident, scope } = await requireIncident(c, c.req.valid("param").id, "edit");
		return c.json(await status().postmortemDto(incident, await status().putPostmortem(incident, { published: true }, scope.auth.user.id)), 200);
	});

	v1.openapi(createDraft, async (c) => {
		const { incident, page, scope } = await requireIncident(c, c.req.valid("param").id, "edit");
		const row = await status().drafts.request(incident, page, c.req.valid("json").kind, scope.auth.user.id);
		return c.json(status().drafts.dto(row), 202);
	});

	v1.openapi(listDrafts, async (c) => {
		const { incident } = await requireIncident(c, c.req.valid("param").id);
		return c.json({ drafts: await status().drafts.list(incident.id) }, 200);
	});

	v1.openapi(getDraft, async (c) => {
		const { draft } = await requireDraft(c, c.req.valid("param").id, "view");
		return c.json(await status().drafts.detail(draft), 200);
	});

	v1.openapi(reviewDraft, async (c) => {
		const { draft, scope } = await requireDraft(c, c.req.valid("param").id, "edit");
		return c.json(status().drafts.dto(await status().drafts.review(draft, scope.auth.user.id)), 200);
	});

	v1.openapi(applyDraft, async (c) => {
		const { draft, incident, scope } = await requireDraft(c, c.req.valid("param").id, "edit");
		return c.json(status().drafts.dto(await status().drafts.apply(draft, incident, c.req.valid("json").fields, scope.auth.user.id)), 200);
	});

	v1.openapi(acceptDraft, async (c) => {
		const { draft, incident, page, scope } = await requireDraft(c, c.req.valid("param").id, "edit");
		const { draft: row, update: u } = await status().drafts.accept(draft, incident, page, c.req.valid("json"), scope.auth.user.id);
		return c.json({ draft: status().drafts.dto(row), update: { id: u.id, status: u.status, body: u.body, createdBy: u.createdBy, createdAt: u.createdAt.toISOString() } }, 200);
	});

	v1.openapi(discardDraft, async (c) => {
		const { draft, scope } = await requireDraft(c, c.req.valid("param").id, "edit");
		return c.json(status().drafts.dto(await status().drafts.discard(draft, scope.auth.user.id)), 200);
	});
}
