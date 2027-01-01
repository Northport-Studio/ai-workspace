import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { RunLocation, RunMove, RunMoveList, StartRunMoveBody } from "@yard/shared/contract";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { runMoveDto } from "../lib/runs/move.ts";
import { chatAccess, type Need, requireWorkspace, satisfies } from "../lib/workspace-scope.ts";

const tags = ["run-moves"];
const params = z.object({ id: z.string() });

const location = createRoute({ method: "get", path: "/chats/{id}/run-location", tags, summary: "Where a chat's run is, the move under way, and the machines it could move to (the status bar)", request: { params }, responses: { 200: jsonRes(RunLocation), ...errorResponses } });
const list = createRoute({ method: "get", path: "/chats/{id}/moves", tags, summary: "A chat's run moves, newest first", request: { params }, responses: { 200: jsonRes(RunMoveList), ...errorResponses } });
const start = createRoute({
	method: "post",
	path: "/chats/{id}/move",
	tags,
	summary: "Move a chat's live run to another machine that holds the project; progress goes out as run.move",
	request: { params, body: jsonBody(StartRunMoveBody) },
	responses: { 202: jsonRes(RunMove), ...errorResponses },
});
const cancel = createRoute({ method: "post", path: "/chats/{id}/move/cancel", tags, summary: "Cancel the move under way (until it is resuming); the run stays where it was", request: { params }, responses: { 200: jsonRes(RunMove), ...errorResponses } });

/** Run moves (DM34, W46): a chat is reached through its workspace and its sheet, as in `chats.ts`. */
export function registerRunMoveRoutes(v1: App, deps: AppDeps): void {
	const { chats, db, runMoves } = deps;

	async function open(c: Context<AppEnv>, chatId: string, need: Need) {
		const row = await chats.byId(chatId);
		if (!row) throw new RequestError(404, "chat_not_found");
		const scope = await requireWorkspace(c, row.workspaceId, need).catch((err) => {
			if (err instanceof RequestError && err.status === 404) throw new RequestError(404, "chat_not_found");
			throw err;
		});
		const standing = await chatAccess(db, scope.auth.user.id, row, scope.auth.apiKey);
		if (!standing) throw new RequestError(404, "chat_not_found");
		if (!satisfies(standing.chatRole, need)) throw new RequestError(403, "forbidden", "You have view-only access to this chat.");
		return { row, scope };
	}

	v1.openapi(location, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "view");
		return c.json(await runMoves.location(row), 200);
	});

	v1.openapi(list, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "view");
		return c.json({ moves: (await runMoves.list(row.id)).map(runMoveDto) }, 200);
	});

	v1.openapi(start, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		const moved = await runMoves.start(row, c.req.valid("json").toRunnerId, { userId: scope.auth.user.id });
		return c.json(runMoveDto(moved), 202);
	});

	v1.openapi(cancel, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "edit");
		return c.json(runMoveDto(await runMoves.cancel(row.id)), 200);
	});
}
