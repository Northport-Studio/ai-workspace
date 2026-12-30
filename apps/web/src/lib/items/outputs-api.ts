/** The Outputs tab's calls (W13) over the API; outputs.svelte.ts takes them as `OutputsApi`, tests a fake. */
import type { CommentThread } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { workspaceFileHref } from "#lib/uploads.ts";
import type { OutputsApi } from "./outputs.svelte.ts";

export function httpOutputs(): OutputsApi {
	return {
		files: async (ws, container) => (await unwrap(api.GET("/v1/workspaces/{ws}/fs/files", { params: { path: { ws }, query: { scope: "container", container } } }))).files,
		report: async (id) => (await unwrap(api.GET("/v1/containers/{id}/report", { params: { path: { id } } }))).text ?? null,
		capture: async (ws, body) => await unwrap(api.POST("/v1/workspaces/{ws}/screenshots", { params: { path: { ws } }, body: { ...body, addToCanvas: false } })),
		record: async (ws, body) => await unwrap(api.POST("/v1/workspaces/{ws}/recordings", { params: { path: { ws } }, body })),
		fileUrl: (ws, path, container) => workspaceFileHref(ws, path, container),
		threads: async (id) => ((await unwrap(api.GET("/v1/objects/{id}/comments", { params: { path: { id } } }))) as { threads: CommentThread[] }).threads,
		comment: async (id, at, body) => (await unwrap(api.POST("/v1/objects/{id}/comments", { params: { path: { id } }, body: { anchor: { kind: "time", at }, body, attachments: [] } }))) as CommentThread,
	};
}
