/**
 * The parts of the Files page (`routes/(app)/[org]/[scope]/files/[...path]/+page.svelte`) that are not drawing: where a
 * row opens, the page's keys, the project's open conflicts and the one being settled (A23), and the selected file's
 * object with its comment threads (F50). Each system starts from the page (`start()` in an effect) and stops with it.
 */
import { untrack } from "svelte";
import { BUNDLE_KINDS, kindOfBundleName } from "@yard/shared/objects";
import { ConflictsState } from "#lib/conflicts/conflicts.svelte.ts";
import { ConflictReview } from "#lib/conflicts/review.svelte.ts";
import { PanelComments } from "#lib/shell/panel/comments.svelte.ts";
import { filesApi } from "./client.ts";
import type { FolderState, Notice } from "./folder.svelte.ts";
import { conflictRows } from "./landing.ts";
import type { FolderRow } from "./listing.ts";
import type { FilesViewState } from "./view-mode.svelte.ts";

/** The app that makes and opens each kind of Yard object. */
export const APP_OF: Record<string, string> = { item: "items", doc: "docs", proto: "prototypes", canvas: "canvas", flow: "automations", app: "apps", album: "photos" };

export const SIDE_TITLES = { history: "History", trash: "Trash", conflicts: "Conflicts", recent: "Recent", starred: "Starred", tray: "Tray" } as const;

/** A folder opens in place (`href`), a Yard object's bundle on its own page (by its kind's app), a file nowhere (the inspector shows it). */
export function rowLink(row: FolderRow, slug: string, scope: string, href: (path: string) => string): string | null {
	if (row.bundle) {
		const kind = kindOfBundleName(row.name);
		const app = kind ? APP_OF[kind] : null;
		const stem = kind ? row.name.slice(0, -BUNDLE_KINDS[kind].suffix.length) : row.name;
		return app ? `/${slug}/${scope}/${app}/${encodeURIComponent(stem)}` : null;
	}
	return row.dir ? href(row.path) : null;
}

/** The links an all-hidden top of a project offers (the list's hint). */
export function filesHint(slug: string, scope: string) {
	return {
		links: [
			{ label: "Docs", href: `/${slug}/${scope}/docs` },
			{ label: "Prototypes", href: `/${slug}/${scope}/prototypes` },
			{ label: "Items", href: `/${slug}/${scope}/items` },
			{ label: "Automations", href: `/${slug}/${scope}/automations` },
			{ label: "Repos", href: `/${slug}/${scope}/settings/repos` },
		],
	};
}

export async function copyPath(path: string, notify: Notice): Promise<void> {
	try {
		await navigator.clipboard.writeText(path);
		notify("Copied the path");
	} catch {
		notify("The path could not be copied", "error");
	}
}

/** The folder view's keys: ⇧⌘. hidden files, ⇧⌘N a new folder, ⌘U upload, F2 rename, and the view mode's own. */
export function folderKey(event: KeyboardEvent, folder: FolderState, mode: FilesViewState, upload: () => void): void {
	const el = event.target as HTMLElement | null;
	const typing = !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
	const mod = event.metaKey || event.ctrlKey;
	// ⇧⌘. shows and hides dotfiles, as in the macOS Finder.
	if (event.key === "." && event.shiftKey && mod) {
		event.preventDefault();
		folder.toggleHidden();
	} else if (event.key.toLowerCase() === "n" && event.shiftKey && mod) {
		event.preventDefault();
		void folder.newFolder();
	} else if (event.key.toLowerCase() === "u" && mod && !event.shiftKey) {
		event.preventDefault();
		upload();
	} else if (typing) {
		return;
	} else if (event.key === "F2" && folder.selected.length === 1) {
		event.preventDefault();
		folder.startRename();
	} else if (mode.key(event)) {
		event.preventDefault();
	}
}

/**
 * The project's open conflicts, kept current from its channel (`~conflicts` lists them, the column counts them), and
 * the one `conflictId` names, settled in the three-way view (A23).
 */
export class FilesConflicts {
	readonly #workspaceId: () => string | null;
	readonly #conflictId: () => string | null;
	readonly #onresolved: (keptAs: string | null) => void;

	constructor(workspaceId: () => string | null, conflictId: () => string | null, onresolved: (keptAs: string | null) => void) {
		this.#workspaceId = workspaceId;
		this.#conflictId = conflictId;
		this.#onresolved = onresolved;
	}

	readonly state = $derived.by(() => {
		const ws = this.#workspaceId();
		return ws ? untrack(() => new ConflictsState(ws)) : null;
	});

	readonly list = $derived(this.state ? conflictRows(this.state.list) : []);

	readonly review = $derived.by(() => {
		const id = this.#conflictId();
		const ws = this.#workspaceId();
		if (!id || !ws) return null;
		return untrack(
			() =>
				new ConflictReview(ws, id, {
					onresolved: ({ keptAs }) => {
						this.state?.settled(id);
						this.#onresolved(keptAs);
					},
				}),
		);
	});

	/** Follows the project's channel and reads the conflict being settled; the returned function stops both. */
	start(): () => void {
		return $effect.root(() => {
			$effect(() => {
				const current = this.state;
				if (!current) return;
				return untrack(() => current.start());
			});
			$effect(() => {
				const current = this.review;
				if (!current) return;
				untrack(() => void current.load());
				return () => current.dispose();
			});
		});
	}
}

/** The selected file's object (F50): what its comments hang on, made the first time it is asked for. */
export class FileThreads {
	readonly comments = new PanelComments();
	#objectOf = $state<{ path: string; id: string } | null>(null);
	readonly #workspaceId: () => string | null;
	readonly #target: () => FolderRow | null;

	constructor(workspaceId: () => string | null, target: () => FolderRow | null) {
		this.#workspaceId = workspaceId;
		this.#target = target;
	}

	/** The object's id while the file it was asked for is still the one selected. */
	readonly object = $derived.by(() => (this.#objectOf && this.#objectOf.path === this.#target()?.path ? this.#objectOf.id : null));

	/** Asks for the object of each file selected, and loads its threads; the returned function lets the threads go. */
	start(): () => void {
		const stop = $effect.root(() => {
			$effect(() => {
				const id = this.#workspaceId();
				const target = this.#target();
				const path = target && !target.dir ? target.path : null;
				if (!id || !path) {
					this.#objectOf = null;
					void this.comments.load(null);
					return;
				}
				if (this.#objectOf?.path === path) return;
				untrack(() => {
					filesApi.object(id, path).then(
						(found) => {
							if (this.#target()?.path !== path) return;
							this.#objectOf = { path, id: found.id };
							void this.comments.load(found.id);
						},
						() => (this.#objectOf = null),
					);
				});
			});
		});
		return () => {
			stop();
			this.comments.system.dispose();
		};
	}
}
