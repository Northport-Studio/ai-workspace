/**
 * The item page's Plan tab and next step bar on the API (steps W12, W16): approving the agent's plan, skipping a
 * criterion, and the box's pull request flow (push, open PRs, merge, the merge queue, accept, close) with the
 * relations that block the merge. The route page hands these to `ItemPlan` and `ItemPr`; components never import it.
 */
import type { ConversationDto, ItemLookup, ItemRelationList, ItemSummary, WorkResult } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import type { StartWorkState } from "#lib/patterns/start-work.svelte.ts";
import { startBody } from "#lib/patterns/start-work.svelte.ts";
import { messageBody } from "./conversation.svelte.ts";
import type { ItemWorkDeps } from "./item-work.svelte.ts";
import type { ItemPlanDeps } from "./plan.svelte.ts";
import type { ItemPrDeps } from "./pr.svelte.ts";

export function httpItemPlan(): ItemPlanDeps {
	return {
		approve: async (id, note) => (await unwrap(api.POST("/v1/items/{id}/plan/approve", { params: { path: { id } }, body: note ? { note } : {} }))) as WorkResult,
		requestChanges: async (id, note) => (await unwrap(api.POST("/v1/items/{id}/plan/request-changes", { params: { path: { id } }, body: { note } }))) as WorkResult,
		skip: (id, text, reason) => unwrap(api.POST("/v1/containers/{id}/criteria/skip", { params: { path: { id } }, body: reason.trim() ? { text, reason: reason.trim() } : { text } })),
		async spec(box) {
			// A closed box's folder is in the project's archive.
			const query = box.closedAt ? ({ scope: "workspace", path: `.archived/${box.slug}/spec.md` } as const) : ({ scope: "container", container: box.slug, path: "spec.md" } as const);
			const file = await unwrap(api.GET("/v1/projects/{ws}/fs/file", { params: { path: { ws: box.workspaceId }, query } }));
			return file.binary ? "" : file.content;
		},
		restore: (id, text) => unwrap(api.POST("/v1/containers/{id}/criteria/restore", { params: { path: { id } }, body: { text } })),
	};
}

/** Plan it and Start work on rows (W7): the item is made in the list's project, the brief goes in its conversation. */
export function httpItemWork(start: StartWorkState, toast?: ItemWorkDeps["toast"]): ItemWorkDeps {
	return {
		toast,
		create: async (project, body) => (await unwrap(api.POST("/v1/projects/{project}/items", { params: { path: { project } }, body }))) as ItemSummary,
		async brief(id, runId, message) {
			const conv = (runId
				? await unwrap(api.GET("/v1/containers/{id}/conversation", { params: { path: { id: runId } } }))
				: await unwrap(api.GET("/v1/items/{id}/conversation", { params: { path: { id } } }))) as ConversationDto;
			const files = message.files.map((path) => `[[file:${path}]](${path.split("/").pop() || path})`);
			const body = [messageBody(message), files.join("\n")].filter(Boolean).join("\n\n");
			return unwrap(api.POST("/v1/conversations/{id}/messages", { params: { path: { id: conv.id } }, body: { body, attachments: [], alsoInChannel: false } }));
		},
		start: (id, body) => start.deps.start(id, body),
		body: (planFirst) => startBody(start.choice, planFirst, start.place),
	};
}

export function httpItemPr(org: () => string): ItemPrDeps {
	return {
		push: (id) => unwrap(api.POST("/v1/containers/{id}/push", { params: { path: { id } } })),
		openPrs: (id, body) => unwrap(api.POST("/v1/containers/{id}/prs", { params: { path: { id } }, body })),
		merge: (id, method) => unwrap(api.POST("/v1/containers/{id}/merge", { params: { path: { id } }, body: { method } })),
		queue: (ws, id, options) => unwrap(api.POST("/v1/workspaces/{ws}/merge-queue", { params: { path: { ws } }, body: { containerIds: [id], ...options } })),
		dequeue: (projectId, runId) => unwrap(api.DELETE("/v1/workspaces/{ws}/merge-queue/{containerId}", { params: { path: { ws: projectId, containerId: runId } } })),
		retry: (projectId, runId) => unwrap(api.POST("/v1/workspaces/{ws}/merge-queue/{containerId}/retry", { params: { path: { ws: projectId, containerId: runId } } })),
		accept: (id) => unwrap(api.POST("/v1/containers/{id}/accept-criteria", { params: { path: { id } } })),
		close: (id) => unwrap(api.POST("/v1/containers/{id}/close", { params: { path: { id } } })),
		ready: (id, on) => unwrap(api.PATCH("/v1/containers/{id}", { params: { path: { id } }, body: { readyToMerge: on } })),
		pause: (ws, on) => unwrap(on ? api.POST("/v1/workspaces/{ws}/merge-queue/pause", { params: { path: { ws } } }) : api.POST("/v1/workspaces/{ws}/merge-queue/resume", { params: { path: { ws } } })),
		relations: async (id) => (await unwrap(api.GET("/v1/items/{id}/relations", { params: { path: { id } } }))) as ItemRelationList,
		async lookup(key) {
			const found = (await unwrap(api.GET("/v1/orgs/{org}/items/{ref}", { params: { path: { org: org(), ref: key } } }))) as ItemLookup;
			const it = found.item?.item;
			return it ? { title: it.title, status: it.status } : null;
		},
	};
}
