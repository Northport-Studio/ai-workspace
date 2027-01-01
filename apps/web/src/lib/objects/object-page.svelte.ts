/**
 * The frame every object page shares (plan A1, §2.1): the head row (where it is, View / Raw, save state, presence,
 * comments, the app's primary action, the ⋯ menu) over the view or Raw. Share and Ask are the top bar's. Pure
 * helpers and the page's state; `ObjectPage.svelte` draws it.
 */
import type { Crumb, IconName } from "@yard/shared/ui";
import type { RawEditState } from "./raw.svelte.ts";

export type ObjectSaveState = "saved" | "saving" | "unsaved" | "offline";

export type ObjectMenuId = "rename" | "move" | "share" | "history" | "files" | "raw" | "keep" | "agent" | "export" | "trash";

export interface ObjectMenuEntry {
	id: ObjectMenuId;
	label: string;
	icon: IconName;
	shortcut?: string;
	/** Opens more choices (Share ›, Default agent ›, Export ›). */
	more?: boolean;
	danger?: boolean;
}

/** The ⋯ menu in its fixed order; Move to Trash is always last, in the danger colour. */
export const OBJECT_MENU: readonly ObjectMenuEntry[] = [
	{ id: "rename", label: "Rename", icon: "pencil", shortcut: "F2" },
	{ id: "move", label: "Move…", icon: "folder-input" },
	{ id: "share", label: "Share", icon: "users", more: true },
	{ id: "history", label: "Version history", icon: "history" },
	{ id: "files", label: "Show in Files", icon: "folder" },
	{ id: "raw", label: "View raw", icon: "file-code", shortcut: "⌥R" },
	{ id: "keep", label: "Keep on this machine", icon: "hard-drive" },
	{ id: "agent", label: "Default agent", icon: "bot", more: true },
	{ id: "export", label: "Export", icon: "download", more: true },
	{ id: "trash", label: "Move to Trash…", icon: "trash-2", danger: true },
];

/** The entries a page offers, in the menu's order; a separator goes before Trash. */
export function objectMenuEntries(offered: readonly ObjectMenuId[]): ObjectMenuEntry[] {
	return OBJECT_MENU.filter((entry) => offered.includes(entry.id));
}

/** What the head says about saving. */
export function saveLabel(state: ObjectSaveState): { label: string; icon: IconName } {
	switch (state) {
		case "saved":
			return { label: "Saved", icon: "check" };
		case "saving":
			return { label: "Saving…", icon: "loader" };
		case "unsaved":
			return { label: "Not saved yet", icon: "circle-dot" };
		case "offline":
			return { label: "Offline: saved here", icon: "cloud-off" };
	}
}

/**
 * Where the object is: from Files its storage path (`Shed › .yard › docs › recorder-spec.ydoc`), otherwise the app's
 * path (`Shed › Docs › Recorder spec`). The last crumb is the page itself.
 */
export function objectCrumbs(input: {
	project: { name: string; href: string } | null;
	app: { label: string; href: string };
	title: string;
	/** The bundle path in the project home, when the page was opened from Files. */
	storage?: { path: string; filesHref: (dir: string) => string } | null;
}): Crumb[] {
	const head: Crumb[] = input.project ? [{ label: input.project.name, href: input.project.href }] : [];
	if (input.storage) {
		const parts = input.storage.path.split("/").filter(Boolean);
		return [...head, ...parts.map((label, i) => (i === parts.length - 1 ? { label } : { label, href: input.storage!.filesHref(parts.slice(0, i + 1).join("/")) }))];
	}
	return [...head, { label: input.app.label, href: input.app.href }, { label: input.title || "Untitled" }];
}

/** In Raw, the crumbs go on into the bundle to the open file: `… › recorder-spec.ydoc › .meta › meta.json`. */
export function rawCrumbs(crumbs: readonly Crumb[], rawPath: string | null): Crumb[] {
	const parts = rawPath?.split("/").filter(Boolean) ?? [];
	if (!parts.length) return [...crumbs];
	return [...crumbs, ...parts.map((label) => ({ label }))];
}

export class ObjectPageState {
	/** The comments column is open. */
	commentsOpen = $state(false);

	constructor(readonly raw: RawEditState | null) {}

	toggleComments(open = !this.commentsOpen): void {
		this.commentsOpen = open;
	}

	/** Raw unsaved edits: leaving would drop them. */
	get dirty(): boolean {
		return !!this.raw && this.raw.dirtyPaths.length > 0;
	}
}
