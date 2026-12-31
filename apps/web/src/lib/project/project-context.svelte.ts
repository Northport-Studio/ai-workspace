/**
 * One open project: its row (still read from `/v1/workspaces/{ws}`: a project's workspace has the project's slug), its
 * live status, who else is here, its sheets, runs, files and block index, and what its canvases ask their host for.
 * A page that shows a project starts one with `projectContext(() => input)`, which also provides it to what the page
 * draws (`useProject()`, `maybeProject()`).
 */
import { blockTitle, type Block, type CanvasSnapshot } from "@yard/shared/canvas";
import type { components } from "@yard/shared/client";
import type { WorkRef } from "@yard/shared/ui";
import { getContext, setContext, untrack } from "svelte";
import { goto } from "$app/navigation";
import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { BoardRepos } from "#lib/canvas/board-repos.ts";
import type { CanvasHost, CanvasPerson, MountOptions, RepoOption } from "#lib/canvas/host.ts";
import { ChatRegistry } from "#lib/chat/chat.svelte.ts";
import { workspaceFileUrl } from "#lib/chat/composer-attachments.svelte.ts";
import { dropIntoChat } from "#lib/chat/drop-context.ts";
import { sendContext, type SendContext } from "#lib/chat/send-context.ts";
import { createRepoHost, type RepoHost } from "#lib/code/repos-host.ts";
import { ConflictsState } from "#lib/conflicts/conflicts.svelte.ts";
import { ReportReader } from "#lib/container/report-reader.svelte.ts";
import { WorkspaceFiles } from "#lib/files/files.svelte.ts";
import { errorText } from "#lib/format/nav.ts";
import { ConnectionHealth } from "#lib/realtime/health.svelte.ts";
import { hub } from "#lib/realtime/hub.ts";
import { coalesce, FALLBACK_POLL_MS } from "#lib/realtime/live.ts";
import { openConnectRepos } from "#lib/repos/connect.ts";
import { BlockIndex } from "#lib/state/block-index.svelte.ts";
import { ContainersState } from "#lib/state/containers.svelte.ts";
import { HistoryState } from "#lib/state/history.svelte.ts";
import { announceOfflineApplied } from "#lib/state/offline-edits.ts";
import { PinsState } from "#lib/state/pins.svelte.ts";
import { SheetsState } from "#lib/state/sheets.svelte.ts";
import { toasts, type ToastAction } from "#lib/state/toasts.svelte.ts";
import { workspaceFileHref } from "#lib/uploads.ts";
import { GroupOrder, nextProject } from "#lib/workspace/project-groups.ts";
import { parseItemKey } from "@yard/shared/item";
import { askContext } from "#lib/ask/ask-context.svelte.ts";
import { commands } from "#lib/commands/registry.svelte.ts";
import { itemHref } from "#lib/items/format.ts";
import { getPanelState } from "#lib/shell/panel/panel.svelte.ts";
import { askAboutBlocks, CANVAS_ASK_SOURCE, type AskAboutDeps } from "./ask-about.ts";
import { canvasFocus, type FocusTarget } from "./canvas-focus.svelte.ts";
import { buildCanvasHost } from "./project-canvas-host.ts";
import { StartWorkDialog } from "./start-work-dialog.svelte.ts";
import { httpStartWorkDialog } from "./start-work-dialog-api.ts";

export type ProjectDto = components["schemas"]["Workspace"];
export type ProjectPatch = components["schemas"]["UpdateWorkspaceBody"];
/** A run of the project (the API's container). */
export type RunDto = components["schemas"]["Container"];

/** Someone with this project open, as presence reports them. */
export interface PresentPerson extends CanvasPerson {
	/** "canvas", "files", "git" or a run's slug. */
	view: string;
}

export interface ProjectUser {
	id: string;
	name: string;
	email: string;
}

/** What the canvas page lends the context so others can act on the canvas. */
export interface CanvasBinding {
	select(ids: string[]): void;
	titleOf(block: Block): string;
	/** The block with this id on that canvas, if it has one. */
	block(id: string): Block | undefined;
	/** Every block on that canvas. */
	blocks(): Block[];
	/** Adds an empty note in the middle of the view, selected. */
	addNote(): void;
	/** "Add", then "Stat": the form, for the tab that canvas shows. */
	addStat?(at?: { x: number; y: number }): void;
	/** "Prototype" on a selection of that canvas: the form, with those blocks as what it is made from. */
	startPrototype?(blockIds: string[]): void;
	/** "Add", then "Prototype": the form. */
	addPrototype?(at?: { x: number; y: number }): void;
	/** Whether that canvas can select this block and bring it into view now: it is loaded, laid out and has it. */
	canFocus?(id: string): boolean;
	/** Selects the block and brings it into view. */
	focus?(id: string): void;
}

/** A block of the project canvas and what it is called there (a note by its first line). */
export interface CanvasEntry {
	block: Block;
	title: string;
}

/** This tab's cursor, selection and drag on the canvas, as presence sends them. */
export type Presence = { cursor: { x: number; y: number } | null; selection: string[]; drag: { ids: string[]; dx: number; dy: number } | null };

type MountedRepo = { repoId: string; slug: string; title: string; branch: string };

export const CANVAS_VIEW = "canvas";
/** The row is read again when something it counts changes, but not more often than this. */
const REFRESH_GAP_MS = 15_000;

const entries = (canvas: CanvasBinding): CanvasEntry[] => canvas.blocks().map((block) => ({ block, title: canvas.titleOf(block) }));
/** A note's first line of text, without its Markdown marks. */
const firstLine = (markdown: string): string =>
	(markdown.split("\n").find((line) => line.trim()) ?? "")
		.replace(/^[\s#>*\-]+|[*_`]/g, "")
		.trim();

export class ProjectContext {
	project = $state.raw<ProjectDto | null>(null);
	loading = $state(true);
	notFound = $state(false);
	error = $state<string | null>(null);

	/** Other people with this project open (this person's own tabs are left out), whatever they are looking at. */
	people = $state.raw<PresentPerson[]>([]);
	/** What this tab is showing: "canvas", "files", "git" or a run's slug. */
	view = $state(CANVAS_VIEW);
	/** The last synced copy of the canvas, shown while the runner is offline. */
	snapshot = $state.raw<CanvasSnapshot | null>(null);
	/** There is no stored copy of the canvas to show (no storage, or nothing was ever synced to it). */
	snapshotMissing = $state(false);
	/** The canvas selection. */
	selection = $state.raw<Block[]>([]);
	/** The project's runs, kept live. Set once the row is known. */
	runState = $state.raw<ContainersState | null>(null);
	/** Where each run sits in its group, steady while its status settles (`nextProject`). */
	readonly projectOrder = new GroupOrder();
	/** A run whose deletion is waiting to be confirmed. */
	deleteRequest = $state.raw<{ id: string; slug: string; title: string } | null>(null);
	/** A run whose closing (archived, reopenable) is waiting to be confirmed. */
	closeRequest = $state.raw<{ id: string; slug: string; title: string } | null>(null);
	/** One controller per chat: what a request to a run's agent is sent through. */
	readonly chats = new ChatRegistry({ workspaceId: () => this.#id, user: () => this.user, sheetId: () => this.sheetId, fileUrl: workspaceFileUrl((path) => this.fileUrl(path)) });
	/** The sheets of the project canvas this person may open. Set once the row is known. */
	sheets = $state.raw<SheetsState | null>(null);
	/** The sheet the project canvas shows (`?sheet=<id>`); null is the first sheet. */
	sheetId = $state<string | null>(null);
	/** Every pinned block of the project, on whatever board and tab. */
	readonly blockIndex = new BlockIndex(hub, () => this.sheets);
	/** "Show hidden" in the canvas toolbar: mirrors turned off on a sheet are drawn faded instead of not at all. */
	showHidden = $state(false);
	history = $state.raw<HistoryState | null>(null);
	/** Files two writers changed in ways that could not be merged: what waits for a decision. */
	conflicts = $state.raw<ConflictsState | null>(null);
	/** Ping times of this project's connection (browser ↔ API ↔ runner), and whether it is lagging. */
	readonly health = new ConnectionHealth(
		hub,
		() => this.#id,
		() => this.ready && this.runnerOnline,
	);
	/** What the file trees do with a file: put it on a canvas, copy or move it between a run and the project. */
	readonly files = new WorkspaceFiles(this);
	/** The runs' reports, as report blocks show them. */
	readonly reports = new ReportReader(
		() => this.runs,
		(path, run) => this.fileUrl(path, run),
		() => this.#base,
	);
	/** The Start work dialog the canvas opens: "Create spec →", "Write spec", "New project from this". */
	readonly startWork = new StartWorkDialog(
		httpStartWorkDialog(() => this.#id || null, {
			toast: (text, tone, action) => this.toast(text, tone, action),
			open: (item) => void goto(itemHref(this.orgSlug, parseItemKey(item.key)?.key ?? "all", item.key)),
		}),
		() => this.#id || null,
	);
	/** A block "Show on canvas" asked for, selected once the project canvas is shown and has it. Kept for the tab: it outlives the page that asked. */
	readonly focus = canvasFocus;
	readonly boardRepos = new BoardRepos({ release: (id) => this.releaseRepo(id), mount: (id) => this.#repoHost().addRepo(id, { wait: false }) });

	/** Set once the row is known. Plain on purpose: the canvas must not reopen its document each time the row is re-read. */
	#id = "";
	#disposers: (() => void)[] = [];
	/** Reads the row again soon, at most every `REFRESH_GAP_MS`; set once the row is known. */
	#refreshSoon: () => void = () => {};
	/** Sockets in the last presence list, to notice someone arriving. */
	#sockets = new Set<string>();
	#greeting: ReturnType<typeof setTimeout> | null = null;
	#snapshotFor: string | null = null;
	#boundCanvas = $state.raw<CanvasBinding | null>(null);
	/** The blocks of the first sheet as it last showed them, for what looks them up from another view. */
	#canvasBlocks = $state.raw<CanvasEntry[] | null>(null);
	#disposed = false;
	#presence: Presence = { cursor: null, selection: [], drag: null };
	/** When this tab heard the runner go away: the server may not have written its `lastSeenAt` yet. */
	#runnerOfflineAt = $state<string | null>(null);
	#pins: PinsState | null = null;
	/** Whoever waits for the "Connect a repository" dialog to close. */
	#connectDone: (() => void) | null = null;

	constructor(
		readonly orgSlug: string,
		readonly slug: string,
		readonly user: ProjectUser,
		/** The side panel's Ask, for "Ask about" on the canvas; without one the Ask command runs. */
		readonly panel: AskAboutDeps["panel"] = null,
	) {}

	/** `/<org>/w/<slug>`: old addresses, redirected to the project's pages. */
	get #base(): string {
		return `/${this.orgSlug}/w/${this.project?.slug ?? this.slug}`;
	}

	/** The person's sidebar pins in this project. */
	get pins(): PinsState {
		const id = this.project?.id ?? "";
		if (!this.#pins || this.#pins.workspace !== id) this.#pins = new PinsState(id);
		return this.#pins;
	}

	/** Runs of this project, oldest first. */
	get runs(): RunDto[] {
		return this.runState?.items ?? [];
	}

	/** The run this tab has open, if any. */
	get shownRun(): RunDto | null {
		return this.runState?.bySlug(this.view) ?? null;
	}

	runHref(slug: string): string {
		return `${this.#base}/c/${slug}`;
	}

	get ready(): boolean {
		return this.project?.status === "ready";
	}

	get runnerOnline(): boolean {
		return this.project?.runner?.online ?? false;
	}

	/** Since when the runner has been offline (ISO time); null while it is online or nobody knows. */
	get runnerOfflineSince(): string | null {
		if (this.runnerOnline) return null;
		return this.#runnerOfflineAt ?? this.project?.runner?.lastSeenAt ?? null;
	}

	get isOwner(): boolean {
		return this.project?.role === "owner";
	}

	/** The open sheet can be looked at, not changed: the person views it, even if they edit the project. */
	get sheetReadOnly(): boolean {
		return this.sheetId !== null && this.sheets?.byId(this.sheetId)?.role === "viewer";
	}

	/** View-only: the person is a viewer, the runner is offline, or the project is not set up. */
	get readOnly(): boolean {
		const p = this.project;
		return !p || p.role === "viewer" || !this.runnerOnline || p.status !== "ready";
	}

	get canEdit(): boolean {
		return !this.readOnly;
	}

	/** The connection is not keeping up: the canvases go read-only while it lasts. */
	get lagging(): boolean {
		return this.health.lagging;
	}

	titleOf(block: Block): string {
		// Away from a canvas a block is still called what its own tab calls it.
		return this.#boundCanvas?.titleOf(block) ?? this.blockIndex.titleOf(block.id) ?? blockTitle(block);
	}

	/** The project canvas, while it is the page shown. */
	get #projectCanvas(): CanvasBinding | null {
		return this.view === CANVAS_VIEW ? this.#boundCanvas : null;
	}

	/**
	 * The blocks of the project canvas: the canvas itself while it is the page shown, else the first sheet as it was last
	 * seen in this tab, else the last synced copy. Null when there is none of these.
	 */
	get canvasBlocks(): CanvasEntry[] | null {
		const canvas = this.#projectCanvas;
		if (canvas) return entries(canvas);
		if (this.#canvasBlocks) return this.#canvasBlocks;
		const snapshot = this.snapshot;
		return snapshot ? snapshot.blocks.map((block) => ({ block, title: block.type === "note" ? firstLine(snapshot.notes[block.id] ?? "") || blockTitle(block) : blockTitle(block) })) : null;
	}

	// ── Actions ─────────────────────────────────────────────────────────

	toast(text: string, tone: "default" | "error" = "default", action?: ToastAction): void {
		toasts.show(text, tone, action);
	}

	fileUrl(path: string, run?: string | null): string {
		return workspaceFileHref(this.project?.id ?? "", path, run);
	}

	/** Shows the project canvas with the block selected and in view; from another page that means going there first. */
	showOnCanvas(blockId: string): void {
		const shown = this.focus.ask(this.slug, blockId, this.#focusTarget());
		if (!shown && (this.view !== CANVAS_VIEW || this.sheetId !== null)) void goto(`${this.#base}/canvases/main`);
	}

	/** Selects the block "Show on canvas" asked for once the project canvas can. The canvas page calls it as it settles. */
	applyFocus(): boolean {
		return this.focus.apply(this.slug, this.#focusTarget());
	}

	#focusTarget(): FocusTarget | null {
		const canvas = this.#projectCanvas;
		return canvas?.canFocus && canvas.focus && this.sheetId === null ? { canFocus: (id) => canvas.canFocus!(id), focus: (id) => canvas.focus!(id) } : null;
	}

	/** "Ask about" on canvas blocks: they become Ask's "Looking at" chips and the side panel's Ask opens about them. */
	askAbout(blockIds: string[]): void {
		const canvas = this.#boundCanvas;
		const blocks = blockIds.flatMap((id) => {
			const block = canvas?.block(id) ?? this.selection.find((b) => b.id === id);
			return block ? [{ id, title: this.titleOf(block) }] : [];
		});
		if (!blocks.length) return;
		askAboutBlocks(blocks, { context: askContext, panel: this.panel, run: (id) => commands.run(id) });
	}

	/** Changes settings (owners only). Throws with a readable message when the API refuses. */
	async update(patch: ProjectPatch): Promise<ProjectDto> {
		const p = await unwrap(api.PATCH("/v1/workspaces/{ws}", { params: { path: { ws: this.project!.id } }, body: patch }));
		this.#apply(p);
		return p;
	}

	async archive(): Promise<void> {
		this.#apply(await unwrap(api.POST("/v1/workspaces/{ws}/archive", { params: { path: { ws: this.project!.id } } })));
	}

	setView(view: string): void {
		if (this.view === view) return;
		this.view = view;
		this.setPresence({ cursor: null, selection: [], drag: null });
	}

	setSelection(blocks: Block[]): void {
		this.selection = blocks;
	}

	/** The canvas page registers itself so others can change the selection. Returns the release function. */
	bindCanvas(binding: CanvasBinding): () => void {
		this.#boundCanvas = binding;
		// The page binds after saying which view it is: the first sheet of the project canvas, or not.
		const firstSheet = this.view === CANVAS_VIEW && this.sheetId === null;
		this.applyFocus();
		return () => {
			// Leaving the first sheet: what was on it stays findable from the other views.
			if (firstSheet) this.#canvasBlocks = entries(binding);
			if (this.#boundCanvas !== binding) return;
			this.#boundCanvas = null;
			this.selection = [];
			askContext.clear(CANVAS_ASK_SOURCE);
		};
	}

	/** Shows another sheet. Its id goes in the address, so a link opens it. */
	openSheet(sheetId: string | null): void {
		if (sheetId === this.sheetId) return;
		this.sheetId = sheetId;
		void goto(`${this.#base}/canvases/${encodeURIComponent(sheetId ?? "main")}`, { replaceState: true });
	}

	/** "Add", then "Stat": the form on the canvas on screen; away from it, the project canvas opens. */
	addStat(at?: { x: number; y: number }): void {
		const canvas = this.#projectCanvas;
		if (canvas?.addStat) return canvas.addStat(at);
		void goto(this.#base);
	}

	/** Where the conflicts of this project are reviewed; with `id`, that one is open. */
	conflictsHref(id?: string): string {
		return `${this.#base}/conflicts${id ? `?id=${encodeURIComponent(id)}` : ""}`;
	}

	openConflict(id?: string): void {
		void goto(this.conflictsHref(id));
	}

	/** Says that some of what was just brought into the project could not be merged, with the way to the review. */
	conflictsArrived(conflicts: { id: string; path: string }[]): void {
		if (conflicts.length === 0) return;
		const first = conflicts[0]!;
		const name = first.path.split("/").pop() ?? first.path;
		const text = conflicts.length === 1 ? `${name} was changed on both sides and could not be merged. Both versions are kept.` : `${conflicts.length} files were changed on both sides and could not be merged. Both versions of each are kept.`;
		this.toast(text, "error", { label: "Review", run: () => this.openConflict(conflicts.length === 1 ? first.id : undefined) });
	}

	/** A run was opened (its block, its row). `tab` is "files" or "git"; the canvas and spec otherwise. */
	openRun(_runId: string, slug: string, tab?: string): void {
		void goto(`${this.runHref(slug)}${tab ? `?tab=${tab}` : ""}`);
	}

	/** "Delete…" on a run: asks first (`ProjectConfirms` shows the confirm). */
	deleteRun(runId: string, slug: string): void {
		this.runState?.clearError();
		this.deleteRequest = { id: runId, slug, title: (this.runState?.byId(runId) ?? this.runState?.closed.find((item) => item.id === runId))?.title ?? slug };
	}

	/** "Close": asks first. Closing archives the run; it can be reopened. */
	closeRun(runId: string, slug: string): void {
		this.runState?.clearError();
		this.closeRequest = { id: runId, slug, title: this.runState?.byId(runId)?.title ?? slug };
	}

	/** The run to open once this one is closed (`nextProject`); read it before closing, while the run is still listed. */
	nextAfterClose(runId: string): string | null {
		return nextProject(this.runs, runId, this.projectOrder)?.slug ?? null;
	}

	/** A run was just closed from this tab: whoever had it open goes on to `next`, or back to the project canvas. */
	runClosed(slug: string, toast: string, next: string | null = null): void {
		if (this.view === slug) void goto(next && this.runState?.bySlug(next) ? this.runHref(next) : this.#base);
		this.toast(toast);
	}

	/** Repositories the Repo setup block offers: the organization's connected repositories. */
	loadRepos(): Promise<RepoOption[]> {
		return this.#repoHost().loadRepos();
	}

	/** Puts a repository in reach of a board: the project gets its copy. Waits for the clone unless told not to. */
	addRepo(id: string, options?: MountOptions): Promise<MountedRepo> {
		return this.#repoHost().addRepo(id, options);
	}

	/** Gives the project's copy of a repository back once no board shows it (`lib/canvas/board-repos.ts`). */
	releaseRepo(id: string): ReturnType<RepoHost["releaseRepo"]> {
		return this.#repoHost().releaseRepo(id);
	}

	/** Creates a repository on GitHub and mounts it. */
	createRepo(name: string, options?: MountOptions): Promise<MountedRepo> {
		return this.#repoHost().createRepo(name, options);
	}

	/** Opens the "Connect a repository" dialog. */
	connectRepos(): Promise<void> {
		return new Promise((resolve) => {
			this.#connectDone?.();
			this.#connectDone = resolve;
			void openConnectRepos();
		});
	}

	/** One message to a run's agent, in this person's chat of that run. Resolves to whether it was sent. */
	async askProject(slug: string, text: string, blockIds: string[] = [], options: { commentThreads?: string[] } = {}): Promise<boolean> {
		const runId = this.runs.find((c) => c.slug === slug)?.id;
		if (!runId) return false;
		const tabs = this.chats.tabs(runId);
		if (!tabs.loaded) await tabs.load();
		if (!tabs.mineId) return false;
		tabs.select(tabs.mineId);
		return this.chats.controller(tabs.mineId, runId).send(text, { ...sendContext(blockIds.map((id) => ({ kind: "block", id }))), ...(options.commentThreads?.length ? { commentThreads: options.commentThreads } : {}) });
	}

	/** Blocks let go with ⌥ on a run's block: attached to this person's own chat of that run for its next message. */
	async attachToProjectChat(runId: string, refs: WorkRef[]): Promise<void> {
		const run = this.runState?.byId(runId);
		const tabs = this.chats.tabs(runId);
		if (!tabs.loaded && !(await tabs.load())) return this.toast(tabs.error ?? "The project's chat could not be opened.", "error");
		const chatId = tabs.mineId ?? tabs.selectedId;
		if (!chatId) return this.toast("The project has no chat of yours yet.", "error");
		dropIntoChat(this.chats.controller(chatId, runId), refs, { kind: "project", id: runId }, { blocks: new Set(run?.links ?? []) });
		const what = refs.length === 1 ? `“${refs[0]!.label}”` : `${refs.length} blocks`;
		this.toast(`${what} goes with your next message in ${run?.title ?? "the project"}'s chat`, "default", run ? { label: "Open chat", run: () => this.openRun(run.id, run.slug) } : undefined);
	}

	/**
	 * Something asked with no place of its own: a run is made empty, the message starts it, and its page opens. A page
	 * whose questions start runs of its own agent (Studio) gives `instructions`. Null when it could not be made.
	 */
	async askNewProject(text: string, options: { title?: string; instructions?: string; context?: SendContext; open?: boolean } = {}): Promise<RunDto | null> {
		const made = await this.runState?.create({ instructions: options.instructions ?? "", title: (options.title ?? text.split("\n")[0] ?? "New project").slice(0, 80) || "New project", start: false, flow: "direct", blockIds: [], repos: [], attachments: [] });
		if (!made) {
			this.toast(this.runState?.error ?? "The project could not be made.", "error");
			return null;
		}
		const tabs = this.chats.tabs(made.id);
		if (!tabs.loaded) await tabs.load();
		if (!tabs.mineId) {
			this.toast("The project was made, but its chat could not be opened.", "error");
			return made;
		}
		tabs.select(tabs.mineId);
		const chat = this.chats.controller(tabs.mineId, made.id);
		if (!(await chat.send(text, { ...options.context }))) this.toast(chat.problem?.message ?? "The agent could not be asked.", "error");
		if (options.open !== false) this.openRun(made.id, made.slug);
		return made;
	}

	// ── The canvas host ─────────────────────────────────────────────────

	#host(run: string | null, snapshot: () => CanvasSnapshot | null): CanvasHost {
		return buildCanvasHost(
			this,
			{
				id: () => this.#id,
				presence: (presence) => this.setPresence(presence),
				projectCanvas: () => this.#projectCanvas,
				repos: () => this.#repoHost(),
			},
			run,
			snapshot,
		);
	}

	/** The host of the project canvas. The stored copy shown while the runner is offline is the first sheet's. */
	readonly canvasHost: CanvasHost = this.#host(null, () => (this.sheetId ? null : this.snapshot));

	/** The host of a run's canvas. `snapshot` supplies the last synced copy while the runner is offline. */
	runHost(slug: string, snapshot: () => CanvasSnapshot | null = () => null): CanvasHost {
		return this.#host(slug, snapshot);
	}

	#repoHost(): RepoHost {
		const p = this.project;
		if (!p) throw new Error("The project is not loaded yet.");
		return createRepoHost({ workspaceId: p.id, org: p.orgId });
	}

	/** Keeps this tab's presence on the canvas and announces it. */
	setPresence(presence: Presence): void {
		this.#presence = presence;
		this.#announce();
	}

	// ── Lifecycle ───────────────────────────────────────────────────────

	async init(): Promise<void> {
		try {
			const p = await unwrap(api.GET("/v1/orgs/{org}/workspaces/{slug}", { params: { path: { org: this.orgSlug, slug: this.slug } } }));
			if (this.#disposed) return;
			this.#start(p);
		} catch (err) {
			if (this.#disposed) return;
			if (err instanceof ApiRequestError && err.status === 404) this.notFound = true;
			else this.error = errorText(err);
		} finally {
			this.loading = false;
		}
	}

	dispose(): void {
		this.#disposed = true;
		for (const stop of this.#disposers.splice(0)) stop();
		if (this.#greeting) clearTimeout(this.#greeting);
		this.#greeting = null;
		this.#boundCanvas = null;
		this.startWork.close();
		askContext.clear(CANVAS_ASK_SOURCE);
		this.blockIndex.destroy();
		this.boardRepos.destroy();
		this.runState?.dispose();
		this.chats.dispose();
		this.files.dispose();
	}

	#start(p: ProjectDto): void {
		this.#id = p.id;
		this.history = new HistoryState(p.id);
		this.runState = new ContainersState(p.id);
		this.sheets = new SheetsState(p.id);
		this.conflicts = new ConflictsState(p.id);
		this.#disposers.push(this.conflicts.start());
		// Their own chat in the run is where their agent works.
		this.runState.onagentstart = (run) => this.chats.tabs(run.id).expectOwnStart();
		hub.start();
		// `onReady` comes on every (re)subscription: a list read before then is read again, and the row after a reconnect
		// or while it is being set up (its status event may have gone out before this tab subscribed).
		let acked = false;
		const ready = () => {
			this.#announce();
			if (this.runState?.loaded) void this.runState.load();
			if (acked || this.project?.status === "provisioning") void this.refresh();
			acked = true;
		};
		this.#disposers.push(hub.subscribe(`ws:${p.id}`, (event) => this.#event(event.name, event.payload), { onReady: ready }));
		// Subscribed first, so the pongs say how this project's runner is doing.
		this.#disposers.push(this.health.start());

		const refresh = () => {
			if (document.visibilityState === "visible") void this.refresh();
		};
		const later = coalesce(refresh, 1_000, REFRESH_GAP_MS);
		this.#refreshSoon = later.soon;
		// No events reach a socket that is down: then the row is read each minute instead.
		const fallback = setInterval(() => hub.status !== "open" && refresh(), FALLBACK_POLL_MS);
		document.addEventListener("visibilitychange", refresh);
		this.#disposers.push(() => {
			later.stop();
			clearInterval(fallback);
			document.removeEventListener("visibilitychange", refresh);
		});

		this.#apply(p);
	}

	/** Takes a fresh copy of the row and brings everything that depends on it up to date. */
	#apply(p: ProjectDto): void {
		const before = this.project;
		// The row is re-read often; an identical copy must not look like a change to everything that reads it.
		if (!before || JSON.stringify(before) !== JSON.stringify(p)) this.project = p;
		const live = p.status === "ready" && !!p.runner?.online;
		const wasLive = before?.status === "ready" && !!before.runner?.online;

		if (live) {
			this.snapshot = null;
			this.snapshotMissing = false;
			this.#snapshotFor = null;
			if (!wasLive) {
				void this.history?.load();
				void this.runState?.load();
				void this.sheets?.load();
			}
		} else if (p.status === "ready") {
			void this.#loadSnapshot(p.id);
			if (!before) void this.runState?.load();
		} else if (p.status === "archived") {
			// Archived: no runner holds it any more. The read-only view shows the copy in storage.
			void this.#loadSnapshot(p.id);
		}
	}

	/** Re-reads the project. A 404 means access was taken away (or it was deleted). */
	async refresh(): Promise<void> {
		const id = this.project?.id;
		if (!id) return;
		try {
			const p = await unwrap(api.GET("/v1/workspaces/{ws}", { params: { path: { ws: id } } }));
			if (!this.#disposed) this.#apply(p);
		} catch (err) {
			if (!this.#disposed && err instanceof ApiRequestError && err.status === 404) {
				this.project = null;
				this.notFound = true;
				this.dispose();
			}
		}
	}

	#event(name: string, payload: unknown): void {
		const p = this.project;
		if (!p) return;
		if (name === "presence") {
			const list = (payload as { people?: PresentPerson[] }).people ?? [];
			this.people = list.filter((person) => person.userId !== this.user.id);
			// The server sends the list to everyone but the tab that just announced itself, so a tab that
			// joins does not learn who is here until someone else speaks. Answer a new arrival once.
			const sockets = new Set(list.map((person) => person.socketId));
			const arrival = [...sockets].some((id) => !this.#sockets.has(id));
			this.#sockets = sockets;
			if (arrival && !this.#greeting) {
				this.#greeting = setTimeout(() => {
					this.#greeting = null;
					if (!this.#disposed) this.#announce();
				}, 120);
			}
		} else if (name === "workspace.status") {
			const s = payload as { status?: string; lastSyncedAt?: string };
			// A finished sync only moves the timestamp; anything else is worth a fresh read.
			if (s.status === undefined && s.lastSyncedAt) this.project = { ...p, lastSyncedAt: s.lastSyncedAt };
			else void this.refresh();
		} else if (name === "runner.status") {
			const s = payload as { runnerId: string; online: boolean };
			if (p.runner && s.runnerId === p.runner.id && p.runner.online !== s.online) {
				this.#runnerOfflineAt = s.online ? null : new Date().toISOString();
				this.#apply({ ...p, runner: { ...p.runner, online: s.online } });
			}
			void this.refresh();
		} else if (name === "sheets.changed") {
			void this.sheets?.load();
		} else if (name === "canvas.dirty") {
			const s = payload as { container: string | null; sheet?: string | null; changes: string[] };
			// The history is the project canvas's: the first sheet's.
			if (!s.container && !s.sheet) this.history?.setDirty(s.changes);
		} else if (name === "history.changed") {
			const s = payload as { container: string | null; head: string | null };
			// A sheet's commit is a commit of the project history too.
			if (!s.container) this.history?.setHead(s.head);
		} else if (name === "doc.offline") {
			// Edits held while the runner was away were applied: say so, with Undo (see `offline-edits.ts`).
			announceOfflineApplied(
				{
					workspaceId: p.id,
					canEdit: this.canEdit,
					projectTitle: (slug) => this.runState?.bySlug(slug)?.title ?? slug,
					toast: (text, tone, action, ms) => toasts.show(text, tone, action, ms),
					reload: (run) => {
						if (!run) void this.history?.load();
					},
				},
				payload,
			);
		} else if (name === "container.status" || name === "container.tests" || name === "container.plan" || name === "container.progress" || name === "container.report" || name === "git.changed" || name === "chat.message" || name === "app.config") {
			this.runState?.handle(name, payload);
		}
		// What the row counts moved with these.
		if ((name === "container.status" && !(payload as { tick?: boolean } | null)?.tick) || name === "canvas.dirty" || name === "monitor.changed" || name === "app.config" || name === "workspace.runners" || name === "repo.progress") this.#refreshSoon();
	}

	async #loadSnapshot(id: string): Promise<void> {
		if (this.#snapshotFor === id) return;
		this.#snapshotFor = id;
		try {
			const link = await unwrap(api.GET("/v1/workspaces/{ws}/snapshot", { params: { path: { ws: id } } }));
			if (!link.url) {
				if (this.#snapshotFor === id) this.snapshotMissing = true;
				return;
			}
			const response = await fetch(link.url);
			// The runner may have come back while this was in flight.
			if (!this.#disposed && this.#snapshotFor === id) {
				if (response.ok) {
					this.snapshot = (await response.json()) as CanvasSnapshot;
					this.snapshotMissing = false;
				} else this.snapshotMissing = true;
			}
		} catch {
			// No copy in storage: the canvas says it is unavailable.
			if (this.#snapshotFor === id) this.snapshotMissing = true;
		}
	}

	#announce(): void {
		const id = this.project?.id;
		if (id) hub.sendPresence({ workspaceId: id, view: this.view, ...this.#presence });
	}
}

const PROJECT = Symbol("yard.project");

/** Called by a page that shows a project. The getter returns the context of the project in the URL. */
export function provideProject(current: () => ProjectContext | null): void {
	setContext(PROJECT, current);
}

/** The context of the surrounding project page. Throws outside one: for parts that are only ever drawn in a project. */
export function useProject(): ProjectContext {
	const ctx = getContext<(() => ProjectContext | null) | undefined>(PROJECT)?.();
	if (!ctx) throw new Error("useProject() must be called under a project page");
	return ctx;
}

/**
 * The getter of the surrounding context, for a part that may be drawn outside a project, or before its context is
 * there (a mod's page, whose context `projectContext` starts with the page): it returns null until then, and null with
 * no project around. Call at component setup.
 */
export function maybeProject(): () => ProjectContext | null {
	const current = getContext<(() => ProjectContext | null) | undefined>(PROJECT);
	return () => current?.() ?? null;
}

export interface ProjectContextInput {
	org: string | null;
	/** The project's slug. */
	project: string | null;
	user: ProjectUser | null;
}

/**
 * The project's context for a page (the Canvas app, an item's Canvas tab, the code page, a mod's page under a project):
 * started while the page is there and ended when it goes or the project changes, and provided to what the page draws.
 * Call `projectContext(() => input)` while the component starts.
 */
export function projectContext(input: () => ProjectContextInput): { readonly ctx: ProjectContext | null } {
	let ctx = $state.raw<ProjectContext | null>(null);
	const org = $derived(input().org);
	const project = $derived(input().project);
	// Keyed by the person's id: the input is rebuilt as a new object whenever anything it reads changes.
	const userId = $derived(input().user?.id ?? null);
	// The side panel, read while the component starts (a context can be read only then), for "Ask about".
	const panel = getPanelState() ?? null;

	$effect(() => {
		const o = org;
		const p = project;
		if (!o || !p || !userId) return;
		const u = untrack(() => input().user);
		if (!u) return;
		const next = untrack(() => new ProjectContext(o, p, u, panel));
		ctx = next;
		void next.init();
		return () => {
			next.dispose();
			if (ctx === next) ctx = null;
		};
	});

	provideProject(() => ctx);

	return {
		get ctx() {
			return ctx;
		},
	};
}
