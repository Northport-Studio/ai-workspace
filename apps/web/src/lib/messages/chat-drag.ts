/**
 * What a chat in the dock carries when it is dragged (R13: "drag it into a pane to keep it open"): the workspace's one
 * drag payload with the chat's own tab address in `data.href`, which the split panes (`layout.svelte.ts`) open as a tab
 * there. A person or a group is its conversation tab; an open project is its project tab.
 */
import type { DragItem } from "@yard/shared/ui";

/** `/acme/w/site`: where every tab address of the workspace starts. */
export const workspaceBase = (org: string, workspace: string): string => `/${org}/w/${workspace}`;

/** A conversation (a person or a group) as a drag: the conversation's tab, apart from the Inbox. */
export function conversationDragItem(base: string, id: string, label: string): DragItem {
	return { type: "chat", id, label, source: {}, data: { href: `${base}/inbox?c=${encodeURIComponent(id)}` } };
}

/** An open project's chat as a drag: the project's tab, whose chat is at the bottom of its pane. */
export function projectDragItem(base: string, slug: string, label: string): DragItem {
	return { type: "project", id: slug, label, source: {}, data: { href: `${base}/c/${encodeURIComponent(slug)}` } };
}

/** A drag that ended on a target that took it (a pane): the box it came from is kept open there now, not here. */
export const droppedSomewhere = (event: DragEvent): boolean => !!event.dataTransfer && event.dataTransfer.dropEffect !== "none";
