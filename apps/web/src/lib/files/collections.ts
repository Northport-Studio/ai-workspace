/**
 * Files' three gathered lists (A14), folded in from Everything: Recent (the files this person opened lately), Starred
 * (the files they pinned) and Tray (the files picked and kept for this browser tab). Pure: the route hands in what the
 * preferences, the org's pins and the tray hold, and gets the rows `FilesCollection` draws.
 */
import type { IconName } from "@yard/shared/ui";

export type FilesCollectionKind = "recent" | "starred" | "tray";

export interface CollectionRow {
	/** The file's path in the project. */
	id: string;
	name: string;
	/** The folder it sits in; "" at the top. */
	folder: string;
	icon: IconName;
	href: string;
	/** When it was opened (Recent). */
	at?: string;
}

const nameOf = (path: string) => path.split("/").pop() || path;
const folderOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");

function row(path: string, href: (folder: string) => string, at?: string): CollectionRow {
	const folder = folderOf(path);
	return { id: path, name: nameOf(path), folder, icon: "file", href: href(folder), ...(at ? { at } : {}) };
}

/** Recent: the project's opened files, the latest first. */
export function recentFiles(recent: readonly { kind: string; id: string; workspace: string; at: string }[], project: string, href: (folder: string) => string): CollectionRow[] {
	return recent
		.filter((item) => item.kind === "file" && item.workspace === project)
		.toSorted((a, b) => b.at.localeCompare(a.at))
		.map((item) => row(item.id, href, item.at));
}

/** The path a file pin's entity key names: `file:docs/a.md` or `file:docs/a.md@repo`. Null for any other kind. */
export function pinnedPath(entityKey: string): string | null {
	if (!entityKey.startsWith("file:")) return null;
	const rest = entityKey.slice(5);
	const at = rest.lastIndexOf("@");
	const path = at > 0 ? rest.slice(0, at) : rest;
	return path || null;
}

/** Starred: the project's pinned files, in the pins' order. */
export function starredFiles(pins: readonly { entityKey: string; projectId: string | null; position: number }[], project: string, href: (folder: string) => string): CollectionRow[] {
	return pins
		.filter((pin) => pin.projectId === project)
		.toSorted((a, b) => a.position - b.position)
		.flatMap((pin) => {
			const path = pinnedPath(pin.entityKey);
			return path ? [row(path, href)] : [];
		});
}

/** Tray: the files in the tray, as they were added. */
export function trayFiles(items: readonly { kind: string; id: string; href?: string }[], href: (folder: string) => string): CollectionRow[] {
	return items.filter((item) => item.kind === "file").map((item) => ({ ...row(item.id, href), ...(item.href ? { href: item.href } : {}) }));
}

export const COLLECTION_WORDS: Record<FilesCollectionKind, { title: string; icon: IconName; empty: string }> = {
	recent: { title: "Recent", icon: "clock", empty: "Files you open show here." },
	starred: { title: "Starred", icon: "star", empty: "Pin a file to keep it here." },
	tray: { title: "Tray", icon: "inbox", empty: "Add files to the tray to gather them for a chat or a project." },
};
