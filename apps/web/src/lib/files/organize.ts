/**
 * What each folder of a project is, for the Files page: the person's own, or one of Yard's. A project's home mixes both
 * on disk (docs/architecture.md, "Filesystem on a runner"), and nothing here moves or renames anything: `classify`
 * only says where an entry is shown. One function for both layouts, so the list, the tree, the columns and the move
 * menu agree. Pure.
 *
 * A name alone never hides a folder. Yard's folders are told by what is in them too, so a `goals/` somebody made for
 * themselves, with their own files in it, is theirs and shows.
 */
import type { FolderEntry, FolderInside, ItemFolder } from "@yard/shared/contract";

export type PlaceKind =
	/** The person's: always shown. */
	| "own"
	/** A dotfile: behind Hidden files. */
	| "dot"
	/** Yard keeps it for itself: behind the same switch, named System folders at the top of a project. */
	| "system"
	/** Yard made the folder, people fill it (uploads): shown under a name of its own. */
	| "shared"
	/** An item's working folder: under Items, by its key and title. */
	| "item"
	/** The project's clones: under Repositories. */
	| "repos";

export interface Place {
	kind: PlaceKind;
	/** Shown in place of the name on disk. */
	label?: string;
	/** What it is, in a few words. */
	what?: string;
	/** Yard finds it by its path: not renamed, moved or put in the trash from here. */
	kept?: boolean;
}

/** An entry as `classify` reads it: `inside` says what it holds, when the listing asked. */
export type Placeable = Pick<FolderEntry, "path" | "name" | "dir" | "inside">;

export interface PlaceContext {
	/** The folders the API says are items' (`ItemFolder.path`). */
	items: ReadonlySet<string>;
}

const OWN: Place = { kind: "own" };
const isDir = (name: string) => name.endsWith("/");
const SLUG = /^[a-z0-9][a-z0-9-]*\/$/;
const STUDIO = new Set(["clips/", "voice/", "capture/", "graphics/", "videos/"]);

/** Yard's folders at the top of a project (and of an item's folder): what they are, and how their contents look. */
const SYSTEM: Record<string, { what: string; fits: (name: string) => boolean }> = {
	canvas: { what: "Notes of old boards", fits: (n) => /^blk_[a-z0-9]+\.(md|json)$/.test(n) },
	// Nothing writes here any more and no name tells Yard's from a person's: hidden only while it is empty.
	contexts: { what: "Saved context for agents", fits: () => false },
	sheets: { what: "Old board tabs", fits: (n) => /^sht_[a-z0-9]+\/$/.test(n) },
	goals: { what: "What goal agents planned", fits: (n) => SLUG.test(n) },
	prototypes: { what: "Pages agents mocked", fits: (n) => SLUG.test(n) },
	studio: { what: "Old Studio footage and plans", fits: (n) => STUDIO.has(n) },
	actions: { what: "Scripts of actions", fits: (n) => n === ".git/" || n === ".toolbox/" || n === ".gitignore" || SLUG.test(n) },
};

/** Yard's folders that hold what people put there, with the name they are shown under. */
const SHARED: Record<string, { label: string; what: string }> = {
	uploads: { label: "Uploads", what: "Files added to chats and items" },
	files: { label: "Shared files", what: "Files kept with the project" },
};

const DOT_WHAT: Record<string, string> = { ".yard": "What Yard keeps for this project", ".archived": "Folders of closed items", ".git": "The project's history" };

/** An item's folder nobody has a record of any more: its spec beside the runner's `.yard/`. */
const looksLikeItem = (inside: FolderInside | undefined): boolean => !!inside && inside.names.includes("spec.md") && inside.names.includes(".yard/");

/** Where an entry of a project is shown, and why. */
export function classify(entry: Placeable, ctx: PlaceContext): Place {
	const parts = entry.path.split("/");
	const top = parts.length === 1;
	// Inside `.yard/` and `.archived/` the folders are where Yard looks for them; what is in them opens like any other.
	if (!top && ((parts[0] === ".yard" && entry.dir && parts.length <= 3) || (parts[0] === ".archived" && parts.length === 2))) return { kind: entry.name.startsWith(".") ? "dot" : "own", kept: true };
	if (entry.name.startsWith(".")) {
		const what = entry.dir ? DOT_WHAT[entry.name] : undefined;
		return what ? { kind: "system", what, kept: true } : { kind: "dot" };
	}
	if (!entry.dir) return OWN;
	const inItem = !top && ctx.items.has(parts.slice(0, -1).join("/"));
	if (!top && !inItem) return OWN;
	if (top) {
		if (ctx.items.has(entry.path) || looksLikeItem(entry.inside)) return { kind: "item", kept: true };
		if (entry.name === "repos") return { kind: "repos", kept: true };
	}
	const names = entry.inside?.names ?? [];
	// Dot entries (`.DS_Store`, `.gitkeep`) say nothing about whose folder it is, except where a rule names them.
	const held = names.filter((name) => !name.startsWith("."));
	const shared = SHARED[entry.name];
	if (shared) return entry.inside && !names.length ? { kind: "system", what: "Empty", kept: true } : { kind: "shared", ...shared, kept: true };
	const system = SYSTEM[entry.name];
	if (!system) return OWN;
	// What could not be looked into, and what does not look like Yard's, shows.
	if (!entry.inside || !held.every(system.fits) || entry.inside.total > names.length) return OWN;
	// A `goals/2026/` of somebody's own looks the same from here; `actions/` is Yard's only with its git in it.
	if (entry.name === "actions" && held.length && !names.includes(".git/")) return OWN;
	return { kind: "system", what: held.length ? system.what : "Empty", kept: true };
}

/** Left out of a folder's rows whatever the switch says: they have a page of their own in the sidebar. */
export const elsewhere = (place: Place | undefined): boolean => place?.kind === "item" || place?.kind === "repos";
/** Shown only with the switch on. */
export const tucked = (place: Place | undefined): boolean => place?.kind === "system" || place?.kind === "dot";

/** "AL-1 Bulk select for assets"; the folder's old name when no item has it any more. */
export const itemFolderTitle = (folder: Pick<ItemFolder, "item" | "title">): string => (folder.item ? `${folder.item.key} ${folder.title}` : folder.title);

/** The item folder (or one of its checkouts) a path is in, and where in the path it ends. */
export function itemOfPath(folders: readonly ItemFolder[], path: string): { folder: ItemFolder; root: string; repo?: string } | null {
	const holds = (root: string) => path === root || path.startsWith(`${root}/`);
	for (const folder of folders) {
		if (holds(folder.path)) return { folder, root: folder.path };
		const checkout = folder.checkouts.find((c) => holds(c.path));
		if (checkout) return { folder, root: checkout.path, repo: checkout.repo };
	}
	return null;
}

export interface PlaceCrumb {
	label: string;
	href?: string;
}

/**
 * Where a path is, as the person sees it: an item's folder under Items by its key and title, a clone under
 * Repositories, uploads by their shown name, anything else by its folders. The last crumb is not a link.
 */
export function placeCrumbs(path: string, folders: readonly ItemFolder[], href: (to: string) => string): PlaceCrumb[] {
	const parts = path.split("/").filter(Boolean);
	const crumbs: PlaceCrumb[] = [{ label: "Files", href: href("") }];
	const item = itemOfPath(folders, path);
	let from = 0;
	if (item) {
		crumbs.push({ label: "Items", href: href("~items") }, { label: itemFolderTitle(item.folder), href: href(item.folder.path) });
		if (item.repo) crumbs.push({ label: item.repo, href: href(item.root) });
		from = item.root.split("/").length;
	} else if (parts[0] === "repos") {
		crumbs.push({ label: "Repositories", href: href("~repos") });
		from = 1;
	}
	for (let i = from; i < parts.length; i++) crumbs.push({ label: i === 0 ? (SHARED[parts[0]!]?.label ?? parts[0]!) : parts[i]!, href: href(parts.slice(0, i + 1).join("/")) });
	const last = crumbs.pop()!;
	return [...crumbs, { label: last.label }];
}
