import { createRoute } from "@hono/zod-openapi";
import { canEditWorkspace, RequestError } from "@yard/shared";
import { DirectTicket, DirectTicketBody } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { App } from "../app.ts";
import { runner } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireLive, requireWorkspace } from "../lib/workspace-scope.ts";

const issue = createRoute({
	method: "post",
	path: "/workspaces/{ws}/direct",
	tags: ["direct"],
	summary: "A one-minute ticket to open a terminal or read files straight from the workspace's runner, when it has its own address",
	request: { params: z.object({ ws: z.string() }), body: jsonBody(DirectTicketBody) },
	responses: { 200: jsonRes(DirectTicket), ...errorResponses },
});

/** Direct runner domains, the browser's side: see `DirectTickets`. */
export function registerDirectRoutes(v1: App, deps: AppDeps): void {
	const { db, links } = deps;

	v1.openapi(issue, async (c) => {
		const body = c.req.valid("json");
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		if (body.purpose === "terminal") {
			if (!canEditWorkspace(scope.role)) throw new RequestError(403, "forbidden", "Viewers do not get a terminal.");
			const record = body.terminalId ? deps.terminals.get(body.terminalId) : null;
			// The direct path carries input: it is for the terminal's opener only (others watch through the relay).
			if (!record || record.workspaceId !== scope.workspace.id || record.userId !== scope.auth.user.id) throw new RequestError(404, "not_found", "No such terminal in this workspace.");
		}
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const [row] = await db.select({ url: runner.directUrl, status: runner.directStatus, localDirect: runner.localDirect, deviceKey: runner.devicePublicKey }).from(runner).where(eq(runner.id, runnerId));
		if (body.local) {
			// Local direct: the page reaches the runner on its own computer's loopback, an address the API cannot check. The page
			// checks `/.well-known/yard-runner` against the pinned device key before it sends the ticket, so it needs one.
			if (!row?.localDirect || !row.deviceKey) throw new RequestError(409, "direct_unavailable", "This workspace's computer has no local listener; use the relay.");
			const { ticket, expiresAt } = await deps.direct.issue({ runnerId, userId: scope.auth.user.id, workspaceId: scope.workspace.id, container: body.container ?? null, purpose: body.purpose, terminalId: body.terminalId });
			return c.json({ url: null, ticket, expiresAt: expiresAt.toISOString(), deviceKey: row.deviceKey }, 200);
		}
		if (!row?.url || row.status !== "ok") throw new RequestError(409, "direct_unavailable", "This workspace's computer has no address of its own; use the relay.");
		const { ticket, expiresAt } = await deps.direct.issue({ runnerId, userId: scope.auth.user.id, workspaceId: scope.workspace.id, container: body.container ?? null, purpose: body.purpose, terminalId: body.terminalId });
		return c.json({ url: row.url, ticket, expiresAt: expiresAt.toISOString() }, 200);
	});
}
