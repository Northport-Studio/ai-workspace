/**
 * The sidebar's drop targets, registered through the shared registry instead of a hard-coded `attachable` list.
 * A kind registered here takes a quick drop on its row and opens on a hold; `accepts` is the same `routeDrop`
 * rule `NavItemActions.attach` applies, so the highlight and the result never disagree.
 */
import { refFieldsOfItem, registerDropTarget, type DragItem, type WorkRef } from "@yard/shared/ui";
import { dropOutcome } from "./nav-attach.ts";

const asRef = (item: DragItem): Pick<WorkRef, "kind" | "id"> => refFieldsOfItem(item) as Pick<WorkRef, "kind" | "id">;

let done = false;
/** Registers the nav's targets once. `attach` does the drop itself. */
export function registerNavDropTargets(attach: (kind: string, targetId: string, item: DragItem) => void | Promise<void>): void {
	if (done) return;
	done = true;
	for (const kind of ["doc", "project", "prototype", "research", "canvas"] as const) {
		registerDropTarget({
			kind,
			accepts: (item, targetId) => {
				const outcome = dropOutcome({ kind, id: targetId }, asRef(item));
				return outcome.result === "refused" ? { reason: outcome.reason } : true;
			},
			quick: async (items, { targetId }) => {
				for (const item of items) await attach(kind, targetId, item);
			},
		});
	}
}
