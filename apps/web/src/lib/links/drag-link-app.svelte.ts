/**
 * The app's drag-to-link: `DragLink` on the links API, with its Undo in the one Undo system and its notices in the
 * toasts. Made once; the org layout mounts its `DragLayer` and provides Mod+L.
 */
import { api, unwrap } from "#lib/api.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { undo } from "#lib/undo/undo.svelte.ts";
import { DragLink, type LinkApi } from "./drag-link.svelte.ts";

export const httpLinks: LinkApi = {
	async create(ws, body) {
		const link = await unwrap(api.POST("/v1/workspaces/{ws}/links", { params: { path: { ws } }, body }));
		return { id: link.id };
	},
	async remove(id) {
		await unwrap(api.DELETE("/v1/links/{id}", { params: { path: { id } } }));
	},
};

export const dragLink = new DragLink(httpLinks, undo, { show: (text, tone) => void toasts.show(text, tone === "danger" ? "error" : "default") });
