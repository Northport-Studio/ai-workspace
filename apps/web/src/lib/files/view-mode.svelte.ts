/**
 * How the Files page shows a folder (A7): List, Grid or Columns, kept per project in this browser, so a
 * photo project opens on its grid and a code project on its list. Made by the Files route; the switch and the views
 * read `mode`.
 */
import type { SegmentedItem } from "@yard/shared/ui";

export const FILES_VIEWS = ["list", "grid", "columns"] as const;
export type FilesViewMode = (typeof FILES_VIEWS)[number];

export const FILES_VIEW_ITEMS: SegmentedItem[] = [
	{ value: "list", label: "List", icon: "layout-list", title: "List (⌘1)", data: { "data-files-view": "list" } },
	{ value: "grid", label: "Grid", icon: "layout-grid", title: "Thumbnails (⌘2)", data: { "data-files-view": "grid" } },
	{ value: "columns", label: "Columns", icon: "columns-3", title: "Columns (⌘3)", data: { "data-files-view": "columns" } },
];

const KEY = "yard.files.view";

export interface ViewMemory {
	get(project: string): string | null;
	set(project: string, mode: FilesViewMode): void;
}

const storage: ViewMemory = {
	get: (project) => {
		try {
			return globalThis.localStorage?.getItem(`${KEY}:${project}`) ?? null;
		} catch {
			return null;
		}
	},
	set: (project, mode) => {
		try {
			globalThis.localStorage?.setItem(`${KEY}:${project}`, mode);
		} catch {
			// Private mode: the choice lasts for the page.
		}
	},
};

function readFlag(): boolean {
	try {
		return globalThis.localStorage?.getItem(INSPECTOR_KEY) === "1";
	} catch {
		return false;
	}
}

const isMode = (value: string | null): value is FilesViewMode => !!value && (FILES_VIEWS as readonly string[]).includes(value);

const INSPECTOR_KEY = "yard.files.inspector";

export class FilesViewState {
	#chosen = $state<Record<string, FilesViewMode>>({});
	/** The inspector's column beside the folder: off until asked for, kept for every project in this browser. */
	inspector = $state(readFlag());
	readonly #memory: ViewMemory;

	constructor(
		private readonly project: () => string | null,
		deps: { memory?: ViewMemory } = {},
	) {
		this.#memory = deps.memory ?? storage;
	}

	get mode(): FilesViewMode {
		const project = this.project();
		if (!project) return "list";
		const chosen = this.#chosen[project];
		if (chosen) return chosen;
		const kept = this.#memory.get(project);
		return isMode(kept) ? kept : "list";
	}

	set(mode: string): void {
		const project = this.project();
		if (!project || !isMode(mode)) return;
		this.#chosen = { ...this.#chosen, [project]: mode };
		this.#memory.set(project, mode);
	}

	setInspector(on: boolean): void {
		this.inspector = on;
		try {
			globalThis.localStorage?.setItem(INSPECTOR_KEY, on ? "1" : "0");
		} catch {
			// Private mode: the choice lasts for the page.
		}
	}

	/** ⌘1 to ⌘3, as in the Finder. Returns whether the key was one. */
	key(event: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">): boolean {
		if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return false;
		const mode = FILES_VIEWS[Number(event.key) - 1];
		if (!mode) return false;
		this.set(mode);
		return true;
	}
}
