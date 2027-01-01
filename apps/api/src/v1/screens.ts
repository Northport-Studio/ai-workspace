import { createRoute, z } from "@hono/zod-openapi";
import { isValidContainerSlug, RequestError } from "@yard/shared";
import { addBlock, docIds, emptySpot, readBlocks } from "@yard/shared/canvas";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { LIMITS } from "../lib/rate-limit.ts";
import { requireLive, requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["screenshots"];

const ScreenshotBody = z
	.object({
		/** Container slug; omit to capture in the workspace box. */
		container: z.string().optional(),
		mode: z.enum(["url", "screen"]),
		/** What to render, as seen from inside the box (`http://localhost:3000` is the box's own port 3000). */
		url: z.string().max(2000).optional(),
		width: z.number().int().min(200).max(3840).default(1440),
		height: z.number().int().min(200).max(2160).default(900),
		fullPage: z.boolean().default(false),
		/** Put the picture on the canvas as an image block. */
		addToCanvas: z.boolean().default(true),
	})
	.meta({ id: "ScreenshotBody" });

const Screenshot = z
	.object({ path: z.string(), width: z.number().int(), height: z.number().int(), warnings: z.array(z.string()), blockId: z.string().nullable() })
	.meta({ id: "Screenshot" });

const RecordingBody = z
	.object({
		container: z.string().optional(),
		mode: z.enum(["url", "screen"]),
		url: z.string().max(2000).optional(),
		width: z.number().int().min(200).max(3840).default(1280),
		height: z.number().int().min(200).max(2160).default(720),
		/** How long to record, 1 to 120 seconds. */
		seconds: z.number().int().min(1).max(120).default(10),
	})
	.meta({ id: "RecordingBody" });

const Recording = z.object({ path: z.string(), width: z.number().int(), height: z.number().int(), seconds: z.number().int(), warnings: z.array(z.string()) }).meta({ id: "Recording" });

const recordRoute = createRoute({ method: "post", path: "/workspaces/{ws}/recordings", tags, summary: "Record a video of a URL or the virtual display from inside a box (W13)", request: { params: z.object({ ws: z.string() }), body: jsonBody(RecordingBody) }, responses: { 200: jsonRes(Recording), ...errorResponses } });

const capture = createRoute({ method: "post", path: "/workspaces/{ws}/screenshots", tags, summary: "Screenshot a URL or the virtual display from inside a box", request: { params: z.object({ ws: z.string() }), body: jsonBody(ScreenshotBody) }, responses: { 200: jsonRes(Screenshot), ...errorResponses } });

export function registerScreenRoutes(v1: App, deps: AppDeps): void {
	const { links, rooms, githubUsers, limiter } = deps;

	v1.openapi(capture, async (c) => {
		// It runs a browser in the box against a URL of the caller's choosing: an editor's action, like a terminal.
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const body = c.req.valid("json");
		if (body.container !== undefined && !isValidContainerSlug(body.container)) throw new RequestError(400, "invalid_container", "Invalid project.");
		if (body.mode === "url" && !/^https?:\/\//i.test(body.url ?? "")) throw new RequestError(400, "invalid_url", "Enter an http(s) URL to capture.");

		await limiter.hit(`screenshot:${scope.auth.user.id}`, LIMITS.screenshot);
		const shot = await links.call(runnerId, "screen.capture", { workspaceId: scope.workspace.id, container: body.container, mode: body.mode, url: body.url, width: body.width, height: body.height, fullPage: body.fullPage }, { timeoutMs: 120_000 });
		let blockId: string | null = null;
		if (body.addToCanvas) {
			const docId = body.container ? docIds.container(scope.workspace.id, body.container) : docIds.workspace(scope.workspace.id);
			blockId = await rooms.edit(
				docId,
				runnerId,
				(doc) => {
					const blocks = readBlocks(doc);
					const spot = emptySpot(blocks, 230, 200);
					return addBlock(doc, { type: "image", ...spot, title: shot.path.split("/").pop()!, file: shot.path, by: scope.auth.user.name, createdAt: new Date().toISOString() }).id;
				},
				await githubUsers.author(scope.auth.user),
			);
		}
		return c.json({ ...shot, blockId }, 200);
	});

	v1.openapi(recordRoute, async (c) => {
		// As a screenshot: a browser in the box against a URL of the caller's choosing, an editor's action.
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const body = c.req.valid("json");
		if (body.container !== undefined && !isValidContainerSlug(body.container)) throw new RequestError(400, "invalid_container", "Invalid project.");
		if (body.mode === "url" && !/^https?:\/\//i.test(body.url ?? "")) throw new RequestError(400, "invalid_url", "Enter an http(s) URL to record.");
		await limiter.hit(`screenshot:${scope.auth.user.id}`, LIMITS.screenshot);
		const video = await links.call(runnerId, "screen.record", { workspaceId: scope.workspace.id, container: body.container, mode: body.mode, url: body.url, width: body.width, height: body.height, seconds: body.seconds }, { timeoutMs: 120_000 + body.seconds * 1000 });
		return c.json(video, 200);
	});
}
