import { goto } from "$app/navigation";
import { SvelteMap } from "svelte/reactivity";
import { Block, isGroupable, isMonitorBlock, parseDocId, updateBlock, WEB_VIEW_SIZE, type BlockOf } from "@yard/shared/canvas";
import type { BlockAction, WorkRef } from "@yard/shared/ui";
import { API_URL } from "#lib/env.ts";
import { FRAME_NOTICE, frameTarget } from "./frame.ts";
import { saveFile } from "#lib/files/download.ts";
import type { Point } from "./geometry.ts";
import type { CanvasProject, CanvasSheet } from "./host.ts";
import { truncate } from "./project-badge.ts";
import type { MirrorView } from "./mirrors.svelte.ts";
import { sourcesOf } from "#lib/code/sources.svelte.ts";
import { baselineHint } from "#lib/code/baseline-line.ts";
import { menuOrder, repoMenuActions } from "./repo-block-menu.ts";
import { testBaselines } from "#lib/code/test-baselines.svelte.ts";
import { firstName, LINKED_EXPANDABLE, normalizeUrl, type ProjectMenu } from "./canvas-shared.ts";
import { CanvasAdd } from "./canvas-add.svelte.ts";

/** Projects, sheets and the archive, and what a block offers: its menu, its actions, opening it. */
export abstract class CanvasMenus extends CanvasAdd {
	// Of canvas-moves.
	abstract askTake(chosen?: string[]): void;
	abstract askDelete(chosen?: string[]): void;
	abstract startRenaming(groupId: string): void;
	abstract ungroup(groupId: string): boolean;

	// ── Projects ───────────────────────────────────────────────────────────

	/** A block that can be linked into a project: one that sits on the canvas itself and is neither a placeholder nor a chat log. */
	protected linkable(block: Block | undefined): boolean {
		// A mirror is not linked into a project: what it shows belongs to another sheet.
		return !!block && !block.parent && isGroupable(block) && block.type !== "mirror";
	}

	// ── Sheets and mirrors ─────────────────────────────────────────────────

	/** The sheets a block here can be shown on: the others this person may change. */
	get otherSheets(): CanvasSheet[] {
		return (this.host.sheets ?? []).filter((sheet) => sheet.docId !== this.host.docId && sheet.canEdit);
	}

	/** What a mirror shows right now. */
	mirrorView(block: BlockOf<"mirror">): MirrorView {
		return this.mirrors.view(block);
	}

	/** Opens the "Show on sheet…" menu for these blocks. */
	openSheetMenu(ids: string[], anchor: HTMLElement): void {
		this.sheetMenu = this.sheetMenu && this.sheetMenu.ids.join() === ids.join() ? null : { ids, anchor };
	}

	/**
	 * Shows blocks of this sheet on another one: each gets a mirror there, at a free spot, the size it is here. A
	 * mirror stands for its own source, so showing one shows the original.
	 */
	async showOnSheet(sheet: CanvasSheet, ids: string[]): Promise<void> {
		this.sheetMenu = null;
		const blocks = ids.flatMap((id) => this.byId.get(id) ?? []).filter((block) => isGroupable(block));
		if (blocks.length === 0 || this.readOnly) return;
		try {
			for (const block of blocks) {
				const source = block.type === "mirror" ? block.source : { doc: this.host.docId, block: block.id };
				await this.mirrors.show(sheet, source, { w: block.w, h: block.h }, this.author);
			}
			const what = blocks.length === 1 ? `"${this.titleOf(blocks[0]!)}"` : `${blocks.length} blocks`;
			this.host.toast(`${what} ${blocks.length === 1 ? "is" : "are"} shown on ${sheet.name} too.`);
		} catch {
			this.host.toast(`It could not be shown on ${sheet.name}.`, "error");
		}
	}

	/** Turns a mirror off on this sheet, or on again. The other sheets keep theirs. One undo step. */
	setMirrorHidden(blockId: string, hidden: boolean): void {
		const block = this.byId.get(blockId);
		if (block?.type !== "mirror" || !!block.hidden === hidden) return;
		this.edit((doc) => void updateBlock(doc, blockId, { hidden: hidden || undefined } as Partial<Block>, this.origin), hidden ? "turn off" : "turn on");
		if (hidden && !this.host.showHidden) {
			this.select([]);
			this.host.toast("Turned off on this sheet. “Show hidden” in the toolbar shows it again.");
		}
	}

	/** The topmost block under `pointer` (not one being dragged) that stands for an open project: a spec it was made from, its report. */
	protected projectBlockAt(pointer: Point, dragged: ReadonlySet<string>): { block: Block; project: CanvasProject } | null {
		if (!this.canLink || ![...dragged].some((id) => this.linkable(this.byId.get(id)))) return null;
		for (const block of [...this.topLevel].reverse()) {
			if (dragged.has(block.id) || block.archived) continue;
			const containerId = block.type === "spec" || block.type === "report" ? block.containerId : undefined;
			if (!containerId) continue;
			const rect = this.rectOf(block);
			const h = this.heights.get(block.id) ?? rect.h;
			if (pointer.x < rect.x || pointer.x > rect.x + rect.w || pointer.y < rect.y || pointer.y > rect.y + h) continue;
			const project = this.projects.find((candidate) => candidate.id === containerId && !candidate.closed);
			if (project) return { block, project };
		}
		return null;
	}

	/** Blocks as a chat or composer takes them (dragged onto a chat, attached to a project's chat). */
	refsOf(ids: string[]): WorkRef[] {
		// A tab of the workspace names its blocks with it; a project's own blocks have no tab.
		const where = parseDocId(this.host.docId);
		const sheet = where && !where.container ? { sheetId: where.sheet } : {};
		return ids.flatMap((id): WorkRef[] => {
			const block = this.byId.get(id);
			if (!block) return [];
			return [{ kind: block.type === "prototype" ? "prototype" : "block", id, label: this.titleOf(block) || "Untitled", ...sheet, blockType: block.type, ...(block.type === "repo" || block.type === "code" ? { repoId: block.repoId } : {}) }];
		});
	}

	/** Linking is on offer: this is the workspace canvas, it can be edited, and the page can link. */
	get canLink(): boolean {
		return !this.readOnly && !this.host.container && !!this.host.linkToContainer;
	}

	/** Opens the projects menu for these blocks, hanging from `anchor`. Pressing its button again closes it. */
	openProjectMenu(ids: string[], anchor: HTMLElement, from: ProjectMenu["from"]): void {
		if (this.projectMenu?.anchor === anchor) return this.closeProjectMenu();
		const linkable = ids.filter((id) => this.linkable(this.byId.get(id)));
		if (linkable.length === 0) return;
		// The badge's menu follows the block to its projects, which anyone may do; linking needs the right to edit.
		if (this.readOnly && from !== "badge") return this.refused();
		this.projectMenu = { ids: linkable, anchor, from };
	}

	closeProjectMenu(): void {
		this.projectMenu = null;
	}

	/**
	 * What the projects menu offers for its blocks: the projects that do not link all of them yet, and the ones
	 * that link any of them (to unlink from).
	 */
	readonly projectChoices = $derived.by((): { link: CanvasProject[]; unlink: CanvasProject[]; active: CanvasProject[]; done: CanvasProject[]; archive: boolean } => {
		const ids = this.projectMenu?.ids ?? [];
		// A closed project takes no more blocks and lets go of none: it is only followed.
		const open = this.projects.filter((project) => !project.closed);
		const linking = this.projects.filter((project) => ids.some((id) => project.links.includes(id)));
		const active = linking.filter((project) => project.state === "active");
		const done = linking.filter((project) => project.state === "done");
		return {
			link: this.canLink ? open.filter((project) => ids.some((id) => !project.links.includes(id))) : [],
			unlink: this.canLink ? open.filter((project) => ids.some((id) => project.links.includes(id))) : [],
			active,
			done,
			archive: ids.length === 1 && active.length === 0 && done.length > 0 && this.canArchive(ids[0]!),
		};
	});

	// ── Archive ────────────────────────────────────────────────────────────

	/** A block that "Archive" may put away: a top-level one on the workspace canvas, for someone who can edit it. */
	canArchive(blockId: string): boolean {
		const block = this.byId.get(blockId);
		return !!block && !block.parent && !block.archived && !this.readOnly && !this.host.container;
	}

	/**
	 * Puts a block away once the projects it was linked into are done: it is no longer drawn and no
	 * longer context, and the "Archived" list brings it back. One undo step.
	 */
	archive(blockId: string): void {
		const block = this.byId.get(blockId);
		if (!block || !this.canArchive(blockId)) return;
		const project = this.doneOf(blockId)[0]?.title;
		const archived = { at: new Date().toISOString(), by: firstName(this.host.user.name), ...(project ? { project: truncate(project, 200) } : {}) };
		const title = this.titleOf(block);
		if (this.projectMenu?.ids.includes(blockId)) this.closeProjectMenu();
		const ok = this.edit((doc) => void updateBlock(doc, blockId, { archived } as Partial<Block>, this.origin), "archive");
		if (!ok) return;
		if (this.selection.has(blockId)) this.select([...this.selection].filter((id) => id !== blockId));
		this.host.toast(`Archived "${title}"`, "default", { label: "Undo", run: () => this.restore(blockId, false) });
	}

	/** Brings an archived block back, where it was. `say`: toast it (the toast's own Undo does not). */
	restore(blockId: string, say = true): void {
		const block = this.allBlocks.find((candidate) => candidate.id === blockId);
		if (!block?.archived) return;
		const ok = this.edit((doc) => void updateBlock(doc, blockId, { archived: undefined } as Partial<Block>, this.origin), "restore");
		if (ok && say) this.host.toast(`Restored "${this.titleOf(block)}"`);
	}

	/**
	 * Links workspace blocks into a project: the runner copies them onto the project's canvas, and they stay where
	 * they are on this one. From the projects menu, or by dropping the blocks on the project's row in the sidebar.
	 */
	async linkTo(containerId: string, ids: string[]): Promise<void> {
		const project = this.projects.find((candidate) => candidate.id === containerId && !candidate.closed);
		const link = this.host.linkToContainer?.bind(this.host);
		if (!project || !link) return;
		if (this.readOnly) return this.refused();
		const blocks = ids.flatMap((id) => this.byId.get(id) ?? []).filter((block) => this.linkable(block));
		if (blocks.length === 0) return;
		const fresh = blocks.filter((block) => !project.links.includes(block.id));
		if (fresh.length === 0) return this.host.toast(`Already linked to ${project.title}`);
		this.linkBusy = true;
		try {
			await link(project.id, fresh.map((block) => block.id));
			this.host.toast(`Linked to ${project.title}. Still on the workspace canvas.`);
		} catch (err) {
			this.host.toast(`Could not link to ${project.title}. ${(err as Error)?.message ?? ""}`.trim(), "error");
		} finally {
			this.linkBusy = false;
		}
	}

	/** Unlinks workspace blocks from a project: the project lets go of its copies, the blocks stay on this canvas. */
	async unlinkFrom(containerId: string, ids: string[]): Promise<void> {
		const project = this.projects.find((candidate) => candidate.id === containerId && !candidate.closed);
		const unlink = this.host.unlinkFromContainer?.bind(this.host);
		if (!project || !unlink) return;
		if (this.readOnly) return this.refused();
		const linked = ids.filter((id) => project.links.includes(id));
		if (linked.length === 0) return;
		this.linkBusy = true;
		try {
			for (const id of linked) await unlink(project.id, id);
			this.host.toast(`Unlinked from ${project.title}. Still on the workspace canvas.`);
		} catch (err) {
			this.host.toast(`Could not unlink from ${project.title}. ${(err as Error)?.message ?? ""}`.trim(), "error");
		} finally {
			this.linkBusy = false;
		}
	}

	/** On a project's own canvas: a block that "Take into workspace" would take. One linked from the workspace is there already. */
	protected takeable(block: Block): boolean {
		return !!this.host.container && !!this.host.takeIntoWorkspace && !block.parent && !block.origin && isGroupable(block);
	}

	/** A block of a project's document that "Take into workspace" would take: made in the project, not linked from a board. The project page offers it per row. */
	canTake(block: Block): boolean {
		return this.takeable(block);
	}

	/** The selected blocks "Take into workspace" would take. */
	readonly takeableSelection = $derived(this.selectedBlocks.filter((block) => this.takeable(block)));

	/**
	 * A block's menu: everything it offers (`menuActionsFor`). Opened by the "…" of its action bar (`anchor` is that
	 * button) or by a right-click on the block (no `anchor`: it hangs from `blockMenuPoint`).
	 */
	blockMenu = $state.raw<{ blockId: string; anchor: HTMLElement | null } | null>(null);
	/** Where the last right-click on a block was (px in the board): its menu, and a menu one of its entries opens, hang from there. */
	blockMenuPoint = $state.raw<Point | null>(null);
	/** A repo block's "Main branch" panel, opened from its menu: it hangs where the menu did (`point`: a right-click). */
	repoBranchPanel = $state.raw<{ blockId: string; anchor: HTMLElement | null; point: boolean } | null>(null);
	/** A repo block's "Pull requests" or "Branches" window: one at a time, for one block. */
	repoWindow = $state.raw<{ blockId: string; kind: "pulls" | "branches" } | null>(null);

	/** Everything a block offers, quick ones first (icons in its bar), the rest in its "…" menu. */
	actionsFor(block: Block): BlockAction[] {
		// On a container canvas a block linked from the workspace can be let go without deleting the original.
		const unlink: BlockAction[] = !this.readOnly && this.host.container && block.origin && this.host.unlinkBlock ? [{ id: "unlink", label: "Unlink", overflow: true }] : [];
		const edit = !this.readOnly;
		const expand = (label = "Expand"): BlockAction => ({ id: "expand", label, icon: "maximize-2" });
		const ask: BlockAction = { id: "ask", label: "Ask the agent", icon: "message-square" };
		// Destructive, so never one click away in the bar: it is the last entry of the "…" menu, and it asks first.
		const del: BlockAction[] = this.readOnly ? [] : [{ id: "delete", label: "Delete…", tone: "danger", overflow: true }];
		// On the workspace canvas a block goes into a project from here (there is no frame to drop it on); on a project's canvas a block made there goes back.
		const project: BlockAction[] = [
			...(this.canLink && this.linkable(block) ? [{ id: "link", label: "Link to project", menu: true, overflow: true, expanded: this.projectMenu?.from === "block" && this.projectMenu.ids.includes(block.id) } satisfies BlockAction] : []),
			...(edit && this.takeable(block) ? [{ id: "take", label: "Take into workspace", overflow: true } satisfies BlockAction] : []),
		];
		// Viewers read comments; people who can edit write them.
		const comments = this.comments.threadsOfBlock(block.id).length;
		const comment: BlockAction[] = !this.readOnly || comments ? [{ id: "comment", label: comments ? `Comments (${comments})` : "Comment", overflow: true }] : [];
		// "Show on sheet…": the same block, at its own place on another sheet.
		const sheets: BlockAction[] = edit && !this.host.container && isGroupable(block) && this.otherSheets.length ? [{ id: "show-on-sheet", label: "Show on sheet…", menu: true, overflow: true, expanded: this.sheetMenu?.ids.includes(block.id) ?? false }] : [];
		const more: BlockAction[] = [...comment, ...(this.readOnly ? [] : [...project, ...sheets, ...unlink])];
		switch (block.type) {
			case "mirror": {
				const view = this.mirrors.view(block);
				// An item of the workspace linked here: opened, written in and asked about as if it were the canvas's own; removing it only takes the link away.
				if (this.isLinkedItem(block)) {
					const source = view.status === "ok" ? view.block : null;
					const open = source ? this.expandLabelOf(block) : null;
					const file = source && (source.type === "image" || source.type === "file") && source.file && !source.uploading && (this.host.openFile || this.objectsBase);
					const prototype = source?.type === "prototype" && (this.host.prototypeHref || this.objectsBase);
					return [
						...(open ? [expand(source?.type === "note" && edit && view.status === "ok" && view.canEdit ? "Edit" : open)] : []),
						...(prototype ? [{ id: "open-prototype", label: "Open prototype", icon: "maximize-2" } satisfies BlockAction] : []),
						...(file ? [{ id: "open-file", label: "Open in Files", icon: "folder" } satisfies BlockAction] : []),
						...(source ? [ask, ...comment, ...sheets] : []),
						...(this.readOnly ? [] : [{ id: "delete", label: "Remove from this canvas…", tone: "danger", overflow: true } satisfies BlockAction]),
					];
				}
				return [
					...(view.status === "ok" ? [{ id: "go-to-original", label: "Go to original", icon: "maximize-2" } satisfies BlockAction, ask] : []),
					...(edit ? [block.hidden ? ({ id: "show-here", label: "Turn on on this sheet", overflow: true } satisfies BlockAction) : ({ id: "hide-here", label: "Turn off on this sheet", overflow: true } satisfies BlockAction)] : []),
					...(view.status === "ok" ? sheets : []),
					...(this.readOnly ? [] : [{ id: "delete", label: "Remove from this sheet…", tone: "danger", overflow: true } satisfies BlockAction]),
				];
			}
			case "chatlog":
				return [{ id: "chat", label: "Open chat" }];
			case "report":
				return [{ id: "chat", label: "Open report" }];
			case "goal":
				// A goal block left on an old canvas: goals were removed, so it opens nothing.
				return [ask, ...more, ...del];
			case "flow":
			case "cron":
			case "insight":
			case "environment":
				// What the block stands for is edited in the Monitors view; a flow also runs from here.
				return [
					{ id: "open-monitor", label: block.type === "flow" ? "Open editor" : block.type === "environment" ? "Open environments" : "Open", icon: "maximize-2" },
					...(block.type === "flow" && edit ? [{ id: "run-flow", label: "Run now", icon: "play" } satisfies BlockAction] : []),
					ask,
					...more,
					...del,
				];
			case "setup":
				return [];
			case "repo": {
				const mounted = sourcesOf(this.host.workspaceId).repo(block.repoId);
				return repoMenuActions({
					branch: block.branch,
					mainBranch: mounted ? mounted.branch || mounted.repo.defaultBranch : null,
					canSwitch: !!this.host.loadBranches && !!this.host.setBranch,
					readOnly: this.readOnly,
					snapshot: !!this.host.snapshot,
					canFlag: !!this.host.setRepoReadOnly,
					repoReadOnly: this.repoReadOnly(block),
					baseline: baselineHint(testBaselines.get(this.host.workspaceId, block.repoId), Date.now()),
					ask,
					more,
				});
			}
			case "context":
				// A frame: its name and count head the bar (`CanvasBlock`), then Fit to contents, Ungroup, "…" and Make a spec.
				return [
					...(edit ? [{ id: "ungroup", label: "Ungroup" } satisfies BlockAction, { id: "rename", label: "Rename", overflow: true } satisfies BlockAction] : []),
					{ ...ask, overflow: true },
					...more,
					...del,
					...(edit ? [{ id: "spec", label: "Make a spec", trailing: true } satisfies BlockAction] : []),
				];
			case "link":
				// Reading the page again takes the runner: not offered to a viewer or while it is away.
				return [
					expand(),
					ask,
					// The page itself, live in the block, or its card again. Stored on the block: everyone sees the same.
					...(edit ? [block.view === "web" ? ({ id: "show-card", label: "Show card", overflow: true } satisfies BlockAction) : ({ id: "show-page", label: "Show page", overflow: true } satisfies BlockAction)] : []),
					...(edit && this.host.linkPreview ? [{ id: "refresh-preview", label: "Refresh preview", overflow: true } satisfies BlockAction] : []),
					...more,
					...del,
				];
			case "image":
			case "file":
				// A block for a file can show that file where it lives, when the page has a Files view to show it in.
				return [
					expand(),
					...(block.file && !block.uploading && (this.host.openFile || this.objectsBase) ? [{ id: "open-file", label: "Open in Files", icon: "folder" } satisfies BlockAction] : []),
					ask,
					...(edit ? [block.preview === false ? ({ id: "preview-on", label: "Show preview", overflow: true } satisfies BlockAction) : ({ id: "preview-off", label: "Hide preview", overflow: true } satisfies BlockAction)] : []),
					...more,
					...del,
				];
			case "note":
				// A note is written in the pane beside the canvas, never on the canvas itself.
				return [expand(edit ? "Edit" : "Expand"), ask, ...more, ...del];
			case "prototype":
				// Its own actions (Refine, Create spec, Start work) are in its footer; the bar only opens, asks and deletes.
				return [{ id: "expand", label: "Open review", icon: "maximize-2" }, ask, ...more, ...del];
			case "stat":
				// A stat is changed from its menu: the question, the query, how it is drawn, when it runs.
				return this.stats.actions(block, { ask, more, del });
			case "spec": {
				// A spec opens in its panel; the one next step (Write spec, or its project) is on the block itself.
				const project = this.specs.projectOf(block);
				return [{ id: "expand", label: "Open spec", icon: "maximize-2" }, ask, ...(project ? [{ id: "open-project", label: "Open project", overflow: true } satisfies BlockAction] : edit && this.host.writeSpec ? [{ id: "write-spec", label: "Write spec", overflow: true } satisfies BlockAction] : []), ...more, ...del];
			}
			default:
				return [expand(), ask, ...more, ...del];
		}
	}

	/**
	 * A block's menu, from its "…" or a right-click: the entries under a heading first (a repo block's This board and
	 * On GitHub), then the quick actions, then the others, the destructive one last.
	 */
	menuActionsFor(block: Block): BlockAction[] {
		return menuOrder(this.actionsFor(block));
	}

	/**
	 * A right-click on a block: it is selected and its menu opens at the pointer (`point`, px in the board). False when
	 * the block offers nothing, so the canvas menu opens instead.
	 */
	openBlockMenuAt(blockId: string, point: Point): boolean {
		const block = this.byId.get(blockId);
		if (!block || this.menuActionsFor(block).length === 0) return false;
		if (this.selection.size !== 1 || !this.selection.has(blockId)) this.select([blockId]);
		this.canvasMenu = null;
		this.blockMenuPoint = point;
		this.blockMenu = { blockId, anchor: null };
		return true;
	}

	/** The `⋯` button of a block (a repo block's header): the block is selected and its menu hangs from the button; pressed again, it closes. */
	openBlockMenu(blockId: string, anchor: HTMLElement): void {
		if (this.blockMenu?.blockId === blockId && this.blockMenu.anchor === anchor) {
			this.blockMenu = null;
			return;
		}
		if (!this.byId.has(blockId)) return;
		if (this.selection.size !== 1 || !this.selection.has(blockId)) this.select([blockId]);
		this.canvasMenu = null;
		this.blockMenuPoint = null;
		this.blockMenu = { blockId, anchor };
	}

	/** Whether a repo block's repository is marked read-only in the workspace. */
	repoReadOnly(block: BlockOf<"repo">): boolean {
		return !!sourcesOf(this.host.workspaceId).repo(block.repoId)?.readOnly;
	}

	async setRepoReadOnly(block: BlockOf<"repo">, readOnly: boolean): Promise<void> {
		try {
			await this.host.setRepoReadOnly?.(block.repoId, readOnly);
			sourcesOf(this.host.workspaceId).refresh();
			this.host.toast(readOnly ? `${block.title} is read-only in this workspace: projects only read it, and agents leave it alone.` : `${block.title} can be changed in projects again.`);
		} catch (err) {
			this.host.toast(`That did not work. ${(err as Error)?.message ?? ""}`.trim(), "error");
		}
	}

	/** Takes a new test baseline of a repo block's repository; the block shows it running, then its result. */
	async refreshBaseline(block: BlockOf<"repo">): Promise<void> {
		try {
			await testBaselines.refresh(this.host.workspaceId, block.repoId);
			this.host.toast(`Taking the test baseline of ${block.title}: its tests run at the branch's head.`);
		} catch (err) {
			this.host.toast(`${(err as Error)?.message || "The test baseline could not be taken."}`, "error");
		}
	}

	/** Turns a file or image block's preview off (name, path, size and type only) or on again. One undo step. */
	setPreview(blockId: string, on: boolean): void {
		const block = this.byId.get(blockId);
		if (!block || (block.type !== "file" && block.type !== "image") || (block.preview !== false) === on) return;
		this.edit((doc) => void updateBlock(doc, blockId, { preview: on ? undefined : false } as Partial<Block>, this.origin), on ? "show preview" : "hide preview");
	}

	/** The view a viewer picked on a code block: they cannot write it to the document, so it is theirs alone, until the page is left. */
	readonly #codeViews = new SvelteMap<string, "preview" | "raw">();

	/** Whether a code block shows its file rendered (Markdown, JSON) or as text. */
	codeView(block: BlockOf<"code">): "preview" | "raw" {
		return this.#codeViews.get(block.id) ?? block.view ?? "preview";
	}

	/** The "View" / "Raw" tabs of a code block. One undo step; a viewer's choice stays in their own tab. */
	setCodeView(blockId: string, view: "preview" | "raw"): void {
		const block = this.byId.get(blockId);
		if (block?.type !== "code" || this.codeView(block) === view) return;
		if (this.readOnly) return void this.#codeViews.set(blockId, view);
		this.#codeViews.delete(blockId);
		this.edit((doc) => void updateBlock(doc, blockId, { view: view === "raw" ? "raw" : undefined } as Partial<Block>, this.origin), view === "raw" ? "show raw" : "show preview");
	}

	runAction(blockId: string, action: string, anchor?: HTMLElement): void {
		const block = this.byId.get(blockId);
		if (!block) return;
		// A stat's own entries; its "Show as" and "Refresh" menus hang where the block's menu was.
		const from = anchor ?? this.blockMenu?.anchor;
		const menuButton = this.blockMenu?.anchor ?? null;
		if (action !== "more" && action !== "link" && action !== "show-on-sheet") this.blockMenu = null;
		if (block.type === "stat" && this.stats.runAction(block, action, from)) return;
		switch (action) {
			case "more":
				this.blockMenu = this.blockMenu?.blockId === blockId || !anchor ? null : { blockId, anchor };
				return;
			case "comment": {
				const at = anchor ?? this.blockMenu?.anchor;
				this.blockMenu = null;
				if (at) this.comments.show(blockId, at);
				return;
			}
			case "preview-on":
			case "preview-off":
				return this.setPreview(blockId, action === "preview-on");
			case "refresh-baseline":
				if (block.type === "repo") void this.refreshBaseline(block);
				return;
			case "read-only":
			case "allow-edits":
				if (block.type === "repo") void this.setRepoReadOnly(block, action === "read-only");
				return;
			case "link": {
				// From the block menu the project menu hangs where that menu was.
				const at = anchor ?? this.blockMenu?.anchor;
				if (at) this.openProjectMenu([blockId], at, "block");
				this.blockMenu = null;
				return;
			}
			case "take":
				return this.askTake([blockId]);
			case "pulls":
			case "branches":
				if (block.type === "repo") this.repoWindow = { blockId, kind: action };
				return;
			case "branch-reads":
				if (block.type === "repo") this.repoBranchPanel = { blockId, anchor: from ?? null, point: !menuButton };
				return;
			case "open-github":
				if (block.type === "repo") window.open(`https://github.com/${sourcesOf(this.host.workspaceId).repo(block.repoId)?.repo.fullName ?? block.title}`, "_blank", "noopener");
				return;
			case "new-project":
				// The create-project dialog, with the repo block as its context.
				if (block.type === "repo" && !this.readOnly) this.host.createSpec([block]);
				return;
			case "show-on-sheet": {
				const at = anchor ?? this.blockMenu?.anchor;
				if (at) this.openSheetMenu([blockId], at);
				this.blockMenu = null;
				return;
			}
			case "hide-here":
			case "show-here":
				return this.setMirrorHidden(blockId, action === "hide-here");
			case "open-prototype": {
				const source = this.linkedSource(block);
				if (source?.type === "prototype") this.#openPrototype(source.id);
				return;
			}
			case "go-to-original":
				if (block.type === "mirror") {
					const sheet = this.mirrors.sheetOf(block.source.doc);
					if (sheet) this.host.openSheet?.(sheet.id, block.source.block);
				}
				return;
			case "expand":
			case "explore":
				return this.expand(blockId);
			case "ask":
				return this.host.askAbout([blockId]);
			case "open-file": {
				const file = block.type === "mirror" ? this.linkedSource(block) : block;
				if ((file?.type === "image" || file?.type === "file") && file.file) {
					// A52: the Canvas app opens the file at its Files path.
					if (this.host.openFile) this.host.openFile(file.file);
					else {
						const href = this.objectFileHref(file.file);
						if (href) void goto(href);
					}
				}
				return;
			}
			case "show-page":
			case "show-card":
				return this.setLinkView(blockId, action === "show-page" ? "web" : "card");
			case "refresh-preview":
				// Asked for by hand, so a page with nothing to show is said; a preview that arrives on its own never is.
				if (this.previewing.has(blockId)) return;
				return void this.previewLink(blockId).then((read) => {
					if (!read) this.host.toast("That page has no preview to show right now.");
				});
			case "delete":
				return this.askDelete([blockId]);
			case "rename":
				return this.startRenaming(blockId);
			case "ungroup":
				return void this.ungroup(blockId);
			case "spec":
				// On a board: a spec block next to the frame, linked to it. A project's canvas has no spec blocks.
				return this.host.container ? this.host.createSpec([block]) : void this.specs.createFrom([block]);
			case "unlink":
				this.select([]);
				return void this.host.unlinkBlock?.(blockId).then(
					() => this.host.toast("Unlinked. The block stays on the workspace canvas."),
					(err) => this.host.toast(err instanceof Error ? err.message : "The block could not be unlinked.", "error"),
				);
			case "chat":
				return this.#openContainerOf(block);
			case "open-monitor":
				if (isMonitorBlock(block)) this.monitors.open(block);
				return;

			case "run-flow":
				if (block.type === "flow") void this.monitors.run(block);
				return;
			case "write-spec":
				if (block.type === "spec") this.host.writeSpec?.(block, this.specs.linksOf(block.id));
				return;
			case "open-project": {
				const project = block.type === "spec" ? this.specs.projectOf(block) : null;
				if (project) this.host.openContainer(project.id, project.slug);
				return;
			}
		}
	}

	/** Opens the project a chat log belongs to, while it is among the open ones. */
	#openContainerOf(block: Block): void {
		if (block.type !== "chatlog" && block.type !== "report") return;
		const project = (this.host.projects ?? []).find((candidate) => candidate.id === block.containerId);
		if (project) this.host.openContainer(project.id, project.slug);
		else if (block.type === "report") this.host.toast("That project is closed. Its report stays in this block.");
		else this.host.toast(this.host.chatLog?.(block.containerId)?.deleted === false ? "That project is closed. Reopen it from the sidebar to open its chat." : "That project was deleted. Its chat log is all that is left.");
	}

	/**
	 * What the expand button on a block says, or null for a block a double-click does not open (a frame, whose
	 * double-click names it; a stat, a setup card or a mirror, which show all they have).
	 */
	expandLabelOf(block: Block): string | null {
		switch (block.type) {
			case "mirror": {
				// A linked item opens as what it shows; a mirror of another sheet's block shows all it has.
				const source = this.linkedSource(block);
				return source && LINKED_EXPANDABLE.has(source.type) ? this.expandLabelOf(source) : null;
			}
			case "note":
			case "prototype":
			case "image":
			case "file":
				return "Expand";
			case "spec":
				return "Open spec";
			case "link":
				return block.view === "web" ? "Expand" : "Open link";
			case "repo":
			case "code":
				return "Open in explorer";
			case "chatlog":
				return "Open chat";
			case "report":
				return "Open report";
			case "goal":
				return null;
			case "flow":
			case "cron":
			case "insight":
			case "environment":
				return "Open";
			default:
				return null;
		}
	}

	/** What a double-click on a block does. */
	activate(blockId: string): void {
		const block = this.byId.get(blockId);
		if (!block) return;
		switch (block.type) {
			case "mirror": {
				const source = this.linkedSource(block);
				if (source?.type === "prototype") return this.#openPrototype(source.id);
				if (source?.type === "link" && source.view !== "web") return this.openLink(source.url);
				if (source && LINKED_EXPANDABLE.has(source.type)) return this.expand(blockId);
				return;
			}
			case "note":
				return this.expand(blockId);
			case "spec":
				return this.specs.open(blockId);
			case "prototype":
				return this.expand(blockId);
			case "link":
				// A page shown in the block opens larger beside the canvas; a card opens its address in a new tab.
				return block.view === "web" ? this.expand(blockId) : this.openLink(block.url);
			case "repo":
			case "code":
				return this.openRepo(blockId);
			// A file shows its preview whole; the expanded view has its download.
			case "image":
			case "file":
				return this.expand(blockId);
			// A frame's blocks are on the canvas: a double-click on the frame names it.
			case "context":
				return this.startRenaming(blockId);
			case "chatlog":
			case "report":
				return this.#openContainerOf(block);
			case "flow":
			case "cron":
			case "insight":
			case "environment":
				return this.monitors.open(block);
		}
	}

	/** A prototype linked here opens on its own page, where it is reviewed. */
	#openPrototype(blockId: string): void {
		const href = this.host.prototypeHref?.(blockId) ?? this.objectPrototypeHref(blockId);
		if (href) void goto(href);
	}


	/**
	 * "Show page" / "Show card" on a link block: the page itself, live in a frame the size of the block, or its card.
	 * A page opens at a size that shows something of it, brought into view; its card goes back to being as tall as
	 * its text. One undo step. Whether the site allows frames is asked of its preview, when no preview said so yet.
	 */
	setLinkView(blockId: string, view: "card" | "web"): void {
		const block = this.byId.get(blockId);
		if (this.readOnly || block?.type !== "link" || (block.view ?? "card") === view) return;
		const patch: Partial<BlockOf<"link">> =
			view === "web" ? { view, w: Math.max(block.w, WEB_VIEW_SIZE.w), h: Math.max(block.h ?? 0, WEB_VIEW_SIZE.h) } : { view: undefined, h: undefined };
		// The page takes more room than its card did. Where that would lie over its neighbours (which could then not be
		// pressed), the block goes to the free place nearest to where it is; with room around it, it stays.
		const spot = view === "web" && !block.parent ? this.spot(patch.w ?? block.w, patch.h ?? WEB_VIEW_SIZE.h, undefined, { x: block.x, y: block.y }, new Set([blockId])) : null;
		if (spot && (spot.x !== block.x || spot.y !== block.y)) Object.assign(patch, spot);
		if (!this.edit((doc) => void updateBlock(doc, blockId, patch as Partial<Block>, this.origin), view === "web" ? "show page" : "show card")) return;
		if (view !== "web") return;
		// What it took is brought into view.
		if (!block.parent) this.reveal({ x: spot?.x ?? block.x, y: spot?.y ?? block.y, w: patch.w ?? block.w, h: patch.h ?? WEB_VIEW_SIZE.h });
		if (block.frameable === undefined) void this.previewLink(blockId);
	}

	/** Where a link block's page view points, or the notice it shows instead (see `frameTarget`). */
	frameOf(block: BlockOf<"link">): { src?: string; notice?: string } {
		const target = frameTarget(block, { app: typeof location === "undefined" ? "" : location.origin, api: API_URL });
		return "src" in target ? { src: target.src } : { notice: FRAME_NOTICE[target.reason] };
	}

	/** Bumped by "Reload" in the expanded page view: its frame loads the page again. */
	frameReload = $state(0);

	/**
	 * Whether the page in a link block takes the pointer. Only the one block selected on its own, in Select mode,
	 * once no press on the canvas is under way (nothing dragged, resized, panned or lassoed); otherwise a cover over
	 * the frame keeps every press for the canvas, as embeds on whiteboards do.
	 */
	webInteractive(block: Block): boolean {
		return this.selection.size === 1 && this.selection.has(block.id) && this.mode === "select" && !this.spaceHeld && !this.pressing && !this.drag && !this.resizing && !this.marquee;
	}

	/** Opens a link block's address in a new tab. Only web addresses are followed. */
	openLink(url: string): void {
		const safe = normalizeUrl(url);
		if (!safe) return this.host.toast("That link is not a web address.", "error");
		window.open(safe, "_blank", "noopener,noreferrer");
	}

	download(block: BlockOf<"file">): void {
		if (!block.file || block.uploading) return;
		saveFile(this.host.fileUrl(block.file), block.title);
	}
}
