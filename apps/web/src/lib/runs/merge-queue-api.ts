/**
 * The merge queue's API for `MergeQueues` (`merge-queue.svelte.ts`): a project's queue under
 * `/v1/workspaces/{ws}/merge-queue` (a project id is its workspace id), and its project channel's `container.status`
 * as the sign that something in it moved.
 */
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import type { MergeQueueApi } from "./merge-queue.svelte.ts";

export function httpMergeQueue(toast?: MergeQueueApi["toast"]): MergeQueueApi {
	const path = (ws: string) => ({ params: { path: { ws } } });
	const item = (ws: string, containerId: string) => ({ params: { path: { ws, containerId } } });
	return {
		toast,
		load: (ws) => unwrap(api.GET("/v1/workspaces/{ws}/merge-queue", path(ws))),
		order: (ws, containerIds) => unwrap(api.POST("/v1/workspaces/{ws}/merge-queue/order", { ...path(ws), body: { containerIds } })),
		retry: (ws, containerId) => unwrap(api.POST("/v1/workspaces/{ws}/merge-queue/{containerId}/retry", item(ws, containerId))),
		remove: async (ws, containerId) => void (await unwrap(api.DELETE("/v1/workspaces/{ws}/merge-queue/{containerId}", item(ws, containerId)))),
		pause: (ws) => unwrap(api.POST("/v1/workspaces/{ws}/merge-queue/pause", path(ws))),
		resume: (ws) => unwrap(api.POST("/v1/workspaces/{ws}/merge-queue/resume", path(ws))),
		follow: (ws, onchange) => hub.subscribe(`ws:${ws}`, (event) => event.name === "container.status" && !(event.payload as { tick?: boolean } | null)?.tick && onchange()),
	};
}
