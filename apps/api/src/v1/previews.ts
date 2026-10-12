import { createRoute, z } from "@hono/zod-openapi";
import { PreviewOpen, PreviewOpenBody, PreviewPorts } from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { requireProject } from "../lib/apps/scope.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireAuth } from "../middleware/auth.ts";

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

/** Private previews of servers running in a project's box (docs/previews.md). */
export function registerPreviewRoutes(v1: App, deps: AppDeps): void {
	v1.openapi(list, async (c) => {
		const { row } = await requireProject(c, c.req.valid("param").id, "view");
		return c.json(await deps.previews.ports(row), 200);
	});

	v1.openapi(open, async (c) => {
		const { id, port } = c.req.valid("param");
		const { row } = await requireProject(c, id, "view");
		return c.json(await deps.previews.open(requireAuth(c).user.id, row, port, c.req.valid("json").path ?? "/"), 200);
	});
}
