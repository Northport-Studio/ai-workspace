import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { PreviewOpen, PreviewOpenBody, PreviewPorts, PublishedPort, PublishPortBody } from "@yard/shared/contract";
import type { App } from "@yard/api/app.ts";
import type { AppDeps } from "@yard/api/deps.ts";
import { requireProject } from "@yard/api/lib/apps/scope.ts";
import { errorResponses, jsonBody, jsonRes } from "@yard/api/lib/openapi.ts";
import { satisfies } from "@yard/api/lib/workspace-scope.ts";
import { requireAuth } from "@yard/api/middleware/auth.ts";

const tags = ["previews"];
const IdParam = z.object({ id: z.string() });
const PortParam = IdParam.extend({ port: z.coerce.number().int().min(1).max(65535) });

const list = createRoute({
	method: "get",
	path: "/containers/{id}/previews",
	tags,
	summary: "The ports something in a project's box listens on, each with its private address",
	request: { params: IdParam },
	responses: { 200: jsonRes(PreviewPorts), ...errorResponses },
});
const open = createRoute({
	method: "post",
	path: "/containers/{id}/previews/{port}/open",
	tags,
	summary: "A signed address that opens one port of a project's box for the caller (a tab, or a frame's src)",
	request: { params: PortParam, body: jsonBody(PreviewOpenBody) },
	responses: { 200: jsonRes(PreviewOpen), ...errorResponses },
});

const publish = createRoute({
	method: "put",
	path: "/containers/{id}/previews/{port}/publish",
	tags,
	summary: "Publish a port of a project's box at an address of its own on a hosting runner, or change how it is published",
	request: { params: PortParam, body: jsonBody(PublishPortBody) },
	responses: { 200: jsonRes(PublishedPort), ...errorResponses },
});
const unpublish = createRoute({
	method: "delete",
	path: "/containers/{id}/previews/{port}/publish",
	tags,
	summary: "Unpublish a port of a project's box; its private address stays",
	request: { params: PortParam },
	responses: { 204: { description: "Unpublished" }, ...errorResponses },
});

/** Private previews of servers running in a project's box, and publishing them (docs/previews.md). */
export default function registerPreviewRoutes(v1: App, deps: AppDeps): void {
	v1.openapi(list, async (c) => {
		const { row, scope } = await requireProject(c, c.req.valid("param").id, "view");
		return c.json(await deps.previews.ports(row, satisfies(scope.role, "edit")), 200);
	});

	// Any member may publish, for the team or for anyone; a viewer may not (decided with the feature).
	v1.openapi(publish, async (c) => {
		const { id, port } = c.req.valid("param");
		const { row } = await requireProject(c, id, "edit");
		if (row.closedAt) throw new RequestError(409, "project_closed", "This project is closed: nothing listens in its box.");
		const listening = (await deps.previews.listening(row)).ports.find((p) => p.port === port) ?? null;
		return c.json(await deps.publishedPorts.publish(requireAuth(c).user.id, row, port, c.req.valid("json"), listening), 200);
	});

	v1.openapi(unpublish, async (c) => {
		const { id, port } = c.req.valid("param");
		const { row } = await requireProject(c, id, "edit");
		await deps.publishedPorts.unpublish(requireAuth(c).user.id, row, port);
		return c.body(null, 204);
	});

	v1.openapi(open, async (c) => {
		const { id, port } = c.req.valid("param");
		const { row } = await requireProject(c, id, "view");
		return c.json(await deps.previews.open(requireAuth(c).user.id, row, port, c.req.valid("json").path ?? "/"), 200);
	});
}
