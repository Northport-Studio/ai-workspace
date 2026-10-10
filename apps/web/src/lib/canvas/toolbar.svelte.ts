/**
 * The canvas tools in the toolbar row above the board: Add (a dropdown with
 * Note, Upload files…, Link…, Repository…, Frame and Tree, then the monitors:
 * Flow, Cron monitor, Insight and Environment), Undo, Redo,
 * Organize, Archived and Settings, the menus they open, and the keys that do
 * the same (registered with the hotkey registry while the canvas is on the
 * page). Every tooltip names its keys.
 */
import type { CanvasSettingsValue, CanvasTool } from "@yard/shared/ui";
import { formatKeys, hotkeys, KEYS, type Hotkey } from "#lib/hotkeys.svelte.ts";
import { canvasSettings, setCanvasSettings } from "./aids.svelte.ts";
import type { CanvasState } from "./canvas.svelte.ts";
import { canvasHasFocus } from "./gestures.ts";
import type { RepoMenuState } from "./repo-menu.svelte.ts";

/** What the Add menu adds. */
export type AddKind = "note" | "upload" | "link" | "repo" | "group" | "tree" | "flow" | "cron" | "insight" | "environment";

export interface ToolbarPage {
	/** The canvas root: the keys are the canvas's while focus is in it (or nowhere). */
	root(): HTMLElement | undefined;
	/** The hidden file input Upload clicks. */
	fileInput(): HTMLInputElement | undefined;
}

export class CanvasToolbarState {
	/** The Add menu is open, hanging from the Add button. */
	addOpen = $state(false);
	/** The settings popover is open. */
	settingsOpen = $state(false);
	/** The "Archived" list is open. */
	archivedOpen = $state(false);
	/** The button the open menu or popover hangs from. */
	anchor = $state<HTMLElement | null>(null);
	/** A phone's "…" menu: the tools that do not fit in its toolbar row. */
	overflowOpen = $state(false);

	constructor(
		private readonly canvas: CanvasState,
		private readonly repoMenu: RepoMenuState,
		private readonly page: ToolbarPage,
	) {}

	/** The settings as they are now (the account's, or the defaults). */
	get settings(): CanvasSettingsValue {
		return canvasSettings();
	}

	setSettings(change: Partial<CanvasSettingsValue>): void {
		setCanvasSettings(change);
	}

	get tools(): CanvasTool[] {
		const canvas = this.canvas;
		const editable = !canvas.readOnly;
		const keys = (combo: string) => formatKeys(combo);
		return [
			{ id: "add", label: "Add", icon: "plus", disabled: !editable, expanded: this.addOpen || this.repoMenu.open, title: "Add a note, files, a link, a repository, a frame, a tree or a monitor", keys: keys(KEYS.addMenu) },
			{ id: "undo", label: "Undo", icon: "undo", iconOnly: true, divider: true, title: canvas.history.undo ? `Undo ${canvas.history.undo}` : "Nothing to undo", disabled: !editable || !canvas.history.undo, keys: keys(KEYS.undo) },
			{ id: "redo", label: "Redo", icon: "redo", iconOnly: true, title: canvas.history.redo ? `Redo ${canvas.history.redo}` : "Nothing to redo", disabled: !editable || !canvas.history.redo, keys: keys(KEYS.redo) },
			{ id: "organize", label: "Organize the board", icon: "broom", iconOnly: true, divider: true, title: "Organize the board", disabled: !editable || canvas.topLevel.length === 0, keys: keys(KEYS.organize) },
			// Blocks archived once their projects were done: listed here to restore. Gone when there are none.
			...(this.archivedCount > 0 ? [{ id: "archived", label: `Archived (${this.archivedCount})`, icon: "archive", expanded: this.archivedOpen, title: `Archived (${this.archivedCount}): the blocks archived once their projects were done` } satisfies CanvasTool] : []),
			// Mirrors turned off on this board are not drawn; this shows them, faded, to turn one on again.
			...(canvas.host.setShowHidden && (canvas.hasHidden || canvas.host.showHidden) ? [{ id: "hidden", label: canvas.host.showHidden ? "Hide again" : "Show hidden", icon: "eye", title: canvas.host.showHidden ? "Stop drawing the blocks turned off on this board" : "Draw the blocks turned off on this board, faded" } satisfies CanvasTool] : []),
			// Once two or more people made blocks here: their markers (a dot in each person's colour) on or off.
			...(canvas.authors.size >= 2 ? [{ id: "owners", label: "Show who made what", icon: "user", iconOnly: true, pressed: canvas.showOwners, title: canvas.showOwners ? "Hide who made what" : "Show who made what", keys: keys(KEYS.owners) } satisfies CanvasTool] : []),
			{ id: "settings", label: "Board settings", icon: "sliders", iconOnly: true, expanded: this.settingsOpen, title: "Board settings", keys: keys(KEYS.settings) },
		];
	}

	/** A phone's row: Add and "…"; the rest of `tools` is in the "…" menu (`overflow`). */
	get phoneTools(): CanvasTool[] {
		// Its icon alone: the row also holds the view tabs and the cursor mode, and must not clip at 390px.
		const add = { ...this.tools.find((tool) => tool.id === "add")!, iconOnly: true };
		return [add, { id: "overflow", label: "More tools", icon: "dots", iconOnly: true, expanded: this.overflowOpen || this.addOpen || this.settingsOpen || this.archivedOpen || this.repoMenu.open, title: "More tools" }];
	}

	/** What the "…" menu lists on a phone: every tool but Add, by name. */
	get overflow(): CanvasTool[] {
		return this.tools.filter((tool) => tool.id !== "add");
	}

	/** How many blocks the "Archived" list holds: only the workspace canvas archives. */
	get archivedCount(): number {
		return this.canvas.host.container ? 0 : this.canvas.archived.length;
	}

	#button(id: string): HTMLElement | null {
		// On a phone the tool is in the "…" menu: what it opens hangs from "…".
		return this.page.root()?.querySelector<HTMLElement>(`[data-tool='${id}']`) ?? this.page.root()?.querySelector<HTMLElement>("[data-tool='overflow']") ?? null;
	}

	/** A toolbar button was pressed. */
	tool(id: string): void {
		const canvas = this.canvas;
		// The toolbar's blocks go to a free place in view, not where a canvas menu was last opened.
		canvas.addAt = null;
		if (id === "overflow") return this.toggleOverflow();
		this.overflowOpen = false;
		if (id === "add") return this.toggleAdd();
		if (id === "settings") return this.toggleSettings();
		if (id === "archived") return this.toggleArchived();
		if (id === "organize") canvas.openOrganize();
		else if (id === "undo") canvas.undo();
		else if (id === "redo") canvas.redo();
		else if (id === "hidden") canvas.host.setShowHidden?.(!canvas.host.showHidden);
		else if (id === "owners") canvas.toggleOwners();
	}

	toggleOverflow(): void {
		this.addOpen = false;
		this.settingsOpen = false;
		this.archivedOpen = false;
		if (this.repoMenu.open) this.repoMenu.close();
		this.anchor = this.#button("overflow");
		this.overflowOpen = !this.overflowOpen;
	}

	toggleAdd(): void {
		this.settingsOpen = false;
		this.archivedOpen = false;
		if (this.repoMenu.open) this.repoMenu.close();
		this.anchor = this.#button("add");
		this.addOpen = !this.addOpen;
	}

	toggleSettings(): void {
		this.addOpen = false;
		this.archivedOpen = false;
		this.anchor = this.#button("settings");
		this.settingsOpen = !this.settingsOpen;
	}

	toggleArchived(): void {
		this.addOpen = false;
		this.settingsOpen = false;
		this.anchor = this.#button("archived");
		this.archivedOpen = !this.archivedOpen;
	}

	/** An entry of the Add menu. */
	add(kind: AddKind): void {
		const canvas = this.canvas;
		this.addOpen = false;
		canvas.addAt = null;
		if (kind === "note") canvas.addNote();
		else if (kind === "upload") this.page.fileInput()?.click();
		else if (kind === "link") canvas.linkDialogOpen = true;
		else if (kind === "group") canvas.addGroup();
		else if (kind === "tree") canvas.addTree();
		else if (kind === "flow" || kind === "cron" || kind === "insight" || kind === "environment") canvas.monitors.ask(kind);
		else this.connectRepo();
	}

	/** The repository picker, hanging from the Add button: pick one of the workspace's, create one or connect more. */
	connectRepo(): void {
		if (this.canvas.readOnly) return;
		this.addOpen = false;
		this.settingsOpen = false;
		this.archivedOpen = false;
		this.anchor = this.#button("add");
		this.repoMenu.show();
	}

	/** Registers the toolbar's keys (and `?` and the view keys) while the canvas is on the page. Answers the unregister. */
	listen(): () => void {
		const canvas = this.canvas;
		const ours = () => {
			const root = this.page.root();
			return !!root && canvasHasFocus(root);
		};
		const editable = () => ours() && !canvas.readOnly;
		const rows: Hotkey[] = [
			{ keys: KEYS.addMenu, label: "Add a block…", group: "Add", when: editable, run: () => this.toggleAdd() },
			{ keys: KEYS.addNote, label: "Add a note", group: "Add", when: editable, run: () => void canvas.addNote() },
			{ keys: KEYS.connectRepo, label: "Add a repository…", group: "Add", when: editable, run: () => this.connectRepo() },
			{ keys: KEYS.upload, label: "Upload files", group: "Add", when: editable, run: () => this.page.fileInput()?.click() },
			{ keys: KEYS.organize, label: "Organize the board…", group: "Board", when: () => editable() && canvas.topLevel.length > 0, run: () => canvas.openOrganize() },
			{ keys: KEYS.settings, label: "Board settings", group: "Board", when: ours, run: () => this.toggleSettings() },
			{ keys: KEYS.owners, label: "Show who made what", group: "Board", when: () => ours() && canvas.authors.size >= 2, run: () => canvas.toggleOwners() },
			{ keys: KEYS.shortcuts, label: "Keyboard shortcuts", group: "General", run: () => void (hotkeys.sheetOpen = true) },
			...KEYS.views.map(
				(key, index): Hotkey => ({
					keys: key,
					label: index === 0 ? "Switch view (Board, Spec, Files, Git)" : `View ${key}`,
					group: "General",
					hidden: index > 0,
					run: () => hotkeys.switchView(index),
				}),
			),
		];
		return hotkeys.register(rows);
	}
}
