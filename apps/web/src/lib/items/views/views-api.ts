/**
 * The API of Items › Projects table and Ready to ship (`ProjectsWork`): a project's containers (its id is its
 * workspace id), queuing them to merge, and its channel's `container.status` as the sign a row changed.
 */
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import type { ProjectsWorkApi } from "./projects.svelte.ts";

export function httpProjectsWork(toast?: ProjectsWorkApi["toast"]): ProjectsWorkApi {
	return {
		toast,
		containers: async (ws) => (await unwrap(api.GET("/v1/workspaces/{ws}/containers", { params: { path: { ws } } }))).containers,
		enqueue: async (ws, containerIds) => {
			const res = await unwrap(api.POST("/v1/workspaces/{ws}/merge-queue", { params: { path: { ws } }, body: { containerIds, method: "squash", closeAfter: true } }));
			return { skipped: res.skipped };
		},
		follow: (ws, onchange) => hub.subscribe(`ws:${ws}`, (event) => event.name === "container.status" && !(event.payload as { tick?: boolean } | null)?.tick && onchange()),
	};
}
