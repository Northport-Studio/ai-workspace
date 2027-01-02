/**
 * The right-click menu of the Files page (Pane's `MenuItem` rows): for what is selected, or for the open folder when
 * nothing is. Pure: what the page can do with the rows comes in, the ids go out to the page.
 */
import { plural } from "@yard/shared";
import type { ContextMenuItem } from "@yard/shared/ui/menus/ContextMenu.svelte";
import type { FolderRow } from "./listing.ts";

export interface RowMenuContext {
	starred: boolean;
	/** There is a page to open it on: a folder, a file, an object with an app. */
	opens: boolean;
	/** "Show in Finder", in the desktop app on a machine that has the project. */
	reveal: string | null;
	busy: boolean;
	/** The row is one of the open folder's own, not under a folder opened in place: it can be renamed here. */
	renames: boolean;
}

const line = (id: string): ContextMenuItem => ({ id, separator: true });

export function rowMenu(rows: readonly FolderRow[], ctx: RowMenuContext): ContextMenuItem[] {
	const [row] = rows;
	if (!row) return [];
	const kept = rows.some((r) => r.place?.kept);
	const edit = { disabled: ctx.busy || kept, ...(kept ? { meta: "Kept by Yard" } : {}) };
	if (rows.length > 1)
		return [
			{ id: "count", heading: true, label: plural(rows.length, "item") + " selected" },
			{ id: "move", label: "Move to…", icon: "folder-input", ...edit },
			{ id: "attach", label: "Attach to item…", icon: "paperclip", disabled: ctx.busy },
			{ id: "ask", label: "Ask about these", icon: "bot" },
			line("l1"),
			{ id: "download", label: "Download zip", icon: "download", disabled: ctx.busy },
			{ id: "copy-path", label: "Copy paths", icon: "copy" },
			line("l2"),
			{ id: "trash", label: "Move to Trash", icon: "trash-2", danger: true, ...edit },
		];
	const folder = row.dir && !row.bundle;
	return [
		...(ctx.opens
			? ([
					{ id: "open", label: "Open", icon: "arrow-right", shortcut: "↵" },
					{ id: "open-tab", label: "Open in new tab", icon: "plus" },
					{ id: "open-side", label: "Open to the side", icon: "columns-2" },
					{ id: "open-browser", label: "Open in browser tab", icon: "external-link" },
				] satisfies ContextMenuItem[])
			: []),
		...(row.dir ? [] : ([{ id: "edit", label: "Edit", icon: "file-code" }] satisfies ContextMenuItem[])),
		...(ctx.opens || !row.dir ? [line("l0")] : []),
		...(ctx.renames ? ([{ id: "rename", label: "Rename", icon: "pencil", shortcut: "F2", ...edit }] satisfies ContextMenuItem[]) : []),
		{ id: "move", label: "Move to…", icon: "folder-input", ...edit },
		...(folder ? [] : ([{ id: "attach", label: "Attach to item…", icon: "paperclip", disabled: ctx.busy }] satisfies ContextMenuItem[])),
		{ id: "star", label: ctx.starred ? "Unstar" : "Star", icon: "star" },
		line("l1"),
		{ id: "download", label: row.dir ? "Download zip" : "Download", icon: "download", disabled: ctx.busy },
		{ id: "copy-path", label: "Copy path", icon: "copy" },
		...(ctx.opens ? ([{ id: "copy-link", label: "Copy link", icon: "link" }] satisfies ContextMenuItem[]) : []),
		...(ctx.reveal ? ([{ id: "reveal", label: ctx.reveal, icon: "folder-open" }] satisfies ContextMenuItem[]) : []),
		{ id: "details", label: "Details", icon: "panel-right" },
		line("l2"),
		{ id: "trash", label: "Move to Trash", icon: "trash-2", danger: true, ...edit },
	];
}

/** Right-click beside the rows: the open folder's own. */
export function folderMenu(ctx: { showHidden: boolean; hidden: string; busy: boolean }): ContextMenuItem[] {
	return [
		{ id: "new-folder", label: "New folder", icon: "folder-plus", shortcut: "⇧⌘N", disabled: ctx.busy },
		{ id: "upload", label: "Upload files…", icon: "upload", shortcut: "⌘U" },
		line("l1"),
		{ id: "select-all", label: "Select all", icon: "list-checks" },
		{ id: "hidden", label: ctx.hidden, icon: "eye", checked: ctx.showHidden, shortcut: "⇧⌘." },
		line("l2"),
		{ id: "copy-folder-link", label: "Copy link to this folder", icon: "link" },
	];
}
