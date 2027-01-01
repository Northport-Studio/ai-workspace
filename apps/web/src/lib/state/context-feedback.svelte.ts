/**
 * The open feedback of a workspace, as rows of the context dialog (`ContextDialog` with `more`): what a ticket's
 * "+ Add context" offers beside docs, files and blocks. The caller makes one and passes it in; the dialog `use()`s it
 * from an `$effect` while it is open, which reads the list once and drops a late answer after it closed.
 */
import { api, unwrap } from "#lib/api.ts";
import type { CatalogItem } from "#lib/workspace/context-dialog.svelte.ts";

/** Feedback that is still open: new, seen or being worked on. */
const OPEN = "Status.state:new|seen|in_progress";

export class ContextFeedback {
	/** The rows, empty until the list arrives (and when it could not be read). */
	items = $state.raw<CatalogItem[]>([]);

	/** Reads the workspace's open feedback; the returned function drops an answer that comes after it. */
	use(workspaceId: string): () => void {
		let gone = false;
		unwrap(api.GET("/v1/workspaces/{ws}/entities", { params: { path: { ws: workspaceId }, query: { kind: "feedback", where: OPEN, limit: 200 } } }))
			.then(({ entities }) => {
				if (!gone) this.items = entities.map(feedbackItem);
			})
			.catch(() => {
				if (!gone) this.items = [];
			});
		return () => (gone = true);
	}
}

/** One feedback entity as a row: its title, keyed `feedback:<id>`. */
export function feedbackItem(entity: { id: string; components: Record<string, { data?: unknown } | undefined> }): CatalogItem {
	const title = (entity.components.Title?.data as { text?: string } | undefined)?.text;
	const id = entity.id.startsWith("feedback:") ? entity.id : `feedback:${entity.id}`;
	return { category: "feedback", ref: { kind: "entity", id, label: title || "Feedback" } };
}
