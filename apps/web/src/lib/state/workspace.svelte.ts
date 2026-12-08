import type { ChatPlace } from "@yard/shared/contract";
import type { WorkDraft } from "#lib/workspace/work-draft.svelte.ts";
import { blockTitle, docIds, contextual, noteFilePath, parseDocId, type Block, type CanvasSnapshot } from "@yard/shared/canvas";
import { ReportReader } from "#lib/container/report-reader.svelte.ts";
import type { AgentAccountsState } from "./agent-accounts.svelte.ts";
import { buildConflictPrompt } from "@yard/shared/chat";
import type { components } from "@yard/shared/client";
import { getContext, setContext } from "svelte";
import { goto } from "$app/navigation";
import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import type { CanvasHost, CanvasPerson, ContainerInfo, MountOptions, RepoOption } from "#lib/canvas/host.ts";
import { ChatRegistry, type ChatController, type ChatScope, type ChatTabs } from "#lib/chat/chat.svelte.ts";
import { roomOf, type ChatRoom } from "#lib/chat/chat-room.ts";
import { dropIntoChat } from "#lib/chat/drop-context.ts";
import { workspaceFileUrl } from "#lib/chat/composer-attachments.svelte.ts";
import { sendContext, type SendContext } from "#lib/chat/send-context.ts";
import type { WorkRef } from "@yard/shared/ui";
import { SvelteMap } from "svelte/reactivity";
import { requestAgentTerminal } from "#lib/terminal/list.svelte.ts";
import { ChatAttention } from "#lib/chat/attention.svelte.ts";
import { ConflictsState } from "#lib/conflicts/conflicts.svelte.ts";
import { BoardRepos } from "#lib/canvas/board-repos.ts";
import { createRepoHost, type RepoHost } from "#lib/code/repos-host.ts";
import { projectRequest, type ProjectIntent, type ProjectSource } from "#lib/canvas/repo-refs.ts";
import { API_URL } from "#lib/env.ts";
import { WorkspaceFiles, type AddedFile, type AddToCanvasOptions, type FileRef } from "#lib/files/files.svelte.ts";
import { ConnectionHealth } from "#lib/realtime/health.svelte.ts";
import { hub } from "#lib/realtime/hub.ts";
import { openConnectRepos } from "#lib/repos/connect.ts";
import type { ChatPin } from "#lib/workspace/chat-pin.ts";
import { GroupOrder, nextProject } from "#lib/workspace/project-groups.ts";
import { uploadFile } from "#lib/uploads.ts";
import { ContainersState } from "./containers.svelte.ts";
import { SheetsState, tabName } from "./sheets.svelte.ts";
import { BlockIndex } from "./block-index.svelte.ts";
import { HistoryState } from "./history.svelte.ts";
import { announceOfflineApplied } from "./offline-edits.ts";
import { WorkspaceLayout } from "./layout.svelte.ts";
import { viewport } from "./viewport.svelte.ts";
import { errorText } from "#lib/format/nav.ts";
import { toasts, type ToastAction } from "./toasts.svelte.ts";
import { PinsState } from "./pins.svelte.ts";
import { projectState } from "#lib/container/done-bar.ts";
import { planStep, projectPlan } from "#lib/container/progress.ts";
import { containerStatusInfo } from "@yard/shared/ui/app/container-status.ts";
import { monitorUi } from "#lib/monitors/ui.svelte.ts";
import { shareRequest } from "#lib/workspace/home.svelte.ts";
import { hotkeys, type Hotkey } from "#lib/hotkeys.svelte.ts";
import { conversationDock, type DockQuote } from "#lib/messages/dock.svelte.ts";
import { type InvestigationUi, investigationUi } from "#lib/workspace/investigation.svelte.ts";
import type { LibraryScreen } from "#lib/library/nav-props.svelte.ts";
import { blockRef } from "#lib/workspace/context-ref.ts";
import { sourcesOf, type WorkspaceSources } from "#lib/code/sources.svelte.ts";


export type WorkspaceDto = components["schemas"]["Workspace"];
export type WorkspacePatch = components["schemas"]["UpdateWorkspaceBody"];
export type ContainerDto = components["schemas"]["Container"];

/** Someone with this workspace open, as presence reports them. */
export interface PresentPerson extends CanvasPerson {
	/** "canvas", "files", "git" or a container slug. */
	view: string;
}

export interface SessionUser {
	id: string;
	name: string;
	email: string;
}

/** What the canvas page lends the session so the frame can act on the canvas. */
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
}

/** The tab on screen, for the sidebar's "On this tab": its blocks, and how to select and show one. */
export interface OpenTab {
	blocks(): readonly Block[];
	titleOf(block: Block): string;
	selected(): ReadonlySet<string>;
	select(ids: string[]): void;
	/** Selects the block and brings it into view (on the canvas, or in the list). */
	show(id: string): void;
	/** "Run all stats again" in the tab's menu: every approved stat of the tab, now. */
	runStats?(): void;
	/** A state word for a block ("Working", "Approve"), for its row in the sidebar's outline. */
	stateOf?(block: Block): { label: string; tone: "ok" | "warn" | "danger" | "info" | "neutral" } | undefined;
}

type MountedRepo = { repoId: string; slug: string; title: string; branch: string };
/** How a new project starts: a spec first, or straight to work. */
export type ContainerFlow = components["schemas"]["Container"]["flow"];

/** What the "Create spec" dialog starts from. */
/** What a project is started from (`createSpec`, `writeSpec`, `projectFrom`, `proposeSpec`): filled into Home's composer. */
export interface SpecRequest {
	/** The blocks that become the new project's context, by their id on the workspace canvas. `local`: made in the project `from` and not on the workspace canvas yet (`children`: the blocks inside it, when it is a group). */
	blocks: { id: string; label: string; local?: boolean; children?: string[]; /** The repository a repo or code block stands for: the project checks it out. */ repoId?: string }[];
	/** The project whose canvas the selection was made on; null for the workspace canvas. */
	from?: { id: string; slug: string; title: string } | null;
	/** "Start a new project…" on a finished project: the blocks are the ones `from` linked from the workspace. */
	linked?: boolean;
	/** Which flow the dialog opens with: a spec first, or (`direct`, "Work →") straight to work. */
	flow?: ContainerFlow;
	/** Filled in from an agent's spec action, or `/spec …` in the chat: the dialog starts with these instructions. */
	instructions?: string;
	/** Repository slugs to tick (as worktrees) once the mounted list is known. */
	repos?: string[];
	/** Files under the workspace home to attach (`uploads/…`). */
	attachments?: string[];
	/** Names the spec card mentioned that the project will not get (not on the canvas): the dialog warns about them. */
	unresolved?: string[];
	/** "New project from this" on a repo block's pull request or branch: the project's worktree of that repository starts there. */
	source?: ProjectSource;
	/** The sheet the blocks are on, when it is not the first. */
	sheetId?: string | null;
	/** The chat message and the index of the agent's spec action this was proposed by: its card says once it is created. */
	fromChat?: SpecSource;
	/**
	 * "Write spec" on a spec block of the board: the project is made from that block (its text is the spec, the
	 * blocks it is connected to are `blocks`). The dialog only confirms the repositories and the model.
	 */
	specBlock?: { id: string; title: string };
	/** "Only create the branch" on a repo block's branch or pull request: set up without instructions, no agent starts. */
	idle?: boolean;
}

/** Where in a chat a project was proposed: a message and the index of its spec action. */
export interface SpecSource {
	chatId: string;
	messageId: string;
	index: number;
}

/** A block of the workspace canvas and what it is called there (a note by its first line). */
export interface CanvasEntry {
	block: Block;
	title: string;
}

const entries = (canvas: CanvasBinding): CanvasEntry[] => canvas.blocks().map((block) => ({ block, title: canvas.titleOf(block) }));
/** A note's first line of text, without its Markdown marks. */
const firstLine = (markdown: string): string =>
	(markdown.split("\n").find((line) => line.trim()) ?? "")
		.replace(/^[\s#>*\-]+|[*_`]/g, "")
		.trim();

const CANVAS_VIEW = "canvas";
/** How often provisioning is polled, in case its event was published before this tab subscribed. */
const PROVISION_POLL_MS = 1500;
/** How often the workspace is re-read while the tab is visible: a change of role is not announced over the socket. */
const REFRESH_MS = 15_000;

/** Workspaces this tab just created, by `org/slug`: their page starts from the row instead of fetching it again. */
const created = new Map<string, WorkspaceDto>();

/** Called by the workspaces list after creating one, right before it opens the workspace's page. */
export function handOver(orgSlug: string, workspace: WorkspaceDto): void {
	created.set(`${orgSlug}/${workspace.slug}`, workspace);
}

/**
 * One open workspace: the row, its live status, who else is here, history,
 * the frame's layout and everything the canvas asks its host for. Created by
 * the workspace layout; `init()` starts it and `dispose()` ends it.
 */
export class WorkspaceSession {
	workspace = $state.raw<WorkspaceDto | null>(null);
	loading = $state(true);
	notFound = $state(false);
	error = $state<string | null>(null);

	/** Other people with this workspace open (this person's own tabs are left out), whatever they are looking at. */
	people = $state.raw<PresentPerson[]>([]);
	/** What this tab is showing: "canvas", "files", "git" or a container slug. */
	view = $state(CANVAS_VIEW);
	/** The last synced copy of the canvas, shown while the runner is offline. */
	snapshot = $state.raw<CanvasSnapshot | null>(null);
	/** There is no stored copy of the canvas to show (no storage, or nothing was ever synced to it). */
	snapshotMissing = $state(false);
	/** The canvas selection, for the chat's context chips. */
	selection = $state.raw<Block[]>([]);
	/** Blocks on the workspace canvas, as the runner last counted them. */
	blockCount = $state(0);
	/** The person's sidebar pins in this workspace. */
	#pins: PinsState | null = null;
	get pins(): PinsState {
		const id = this.workspace?.id ?? "";
		if (!this.#pins || this.#pins.workspace !== id) this.#pins = new PinsState(id);
		return this.#pins;
	}
	/** The workspace's containers, kept live. Set once the row is known. */
	containerState = $state.raw<ContainersState | null>(null);
	/** Where each project sits in its sidebar group, steady while its status settles; shared by the sidebar and the Projects page. */
	readonly projectOrder = new GroupOrder();
	/** A container whose deletion is waiting to be confirmed. */
	deleteRequest = $state.raw<{ id: string; slug: string; title: string } | null>(null);
	/** A project whose closing (archived, reopenable) is waiting to be confirmed. */
	closeRequest = $state.raw<{ id: string; slug: string; title: string } | null>(null);
	/** "Take files into the workspace…" was pressed for this project: the dialog is open. */
	takeFilesRequest = $state.raw<{ id: string; slug: string; title: string } | null>(null);
	/** A block the workspace canvas should select and bring into view as soon as it has it. */
	focusRequest = $state<string | null>(null);
	/** `focusRequest` only brings the block into view: the selection stays as it is (a block named on a chat card). */
	focusKeepsSelection = $state(false);
	/** "New note" was asked for away from the workspace canvas: it adds one as soon as it is on screen. */
	noteRequest = $state(false);
	/** Which chat the sidebar shows: null is the workspace's, otherwise the open container's. */
	chatScope = $state.raw<ChatScope | null>(null);
	/** One controller per chat, so each keeps its messages and its composer while another is shown. */
	readonly chats = new ChatRegistry({ workspaceId: () => this.#id, user: () => this.user, sheetId: () => this.sheetId, place: () => (this.view === "home" && this.quickStart ? "quick-start" : undefined), location: () => this.chatLocation, stats: () => this.chatStats, reviewChanges: () => this.chatReviewChanges, fileUrl: workspaceFileUrl((path) => this.fileUrl(path)) });
	/** Which docs, prototypes, canvases and investigations have a chat waiting for an answer (the sidebar's "Needs input"). */
	readonly attention = new ChatAttention(() => this.#id);
	/** The sheets of the workspace canvas this person may open. Set once the row is known. */
	sheets = $state.raw<SheetsState | null>(null);
	/** The sheet the workspace canvas shows (`?sheet=<id>`); null is the first sheet, the workspace canvas itself. */
	sheetId = $state<string | null>(null);
	/** Every pinned block of the workspace, on whatever board and tab: what `pinned` is fed from, and what the Pinned page lists. */
	readonly blockIndex = new BlockIndex(hub, () => this.sheets);
	/**
	 * What the chat is about besides the place it is on, when the page says so (an opened stat, a prototype): its
	 * `kind` picks the words of the chat's context line (`chatPlaceLabel` in `#lib/workspace/chat-place.ts`).
	 */
	chatFocus = $state.raw<{ kind: string; title?: string } | null>(null);
	/** Where the person is (page, item, canvas tab), reported by the workspace layout and sent with every message. */
	chatLocation = $state.raw<ChatPlace | null>(null);
	/** Quick start's progress, while there is something left to do: the sidebar then lists "Quick start, 2 of 5". Null hides the row. */
	quickStart = $state.raw<{ done: number; total: number } | null>(null);
	/** The open tabs of this person here; Home lists them. Set by the workspace's frame. */
	openTabs = $state.raw<import("#lib/workspace/tabs.svelte.ts").OpenTabs | null>(null);
	/** What the sidebar lists under Resources, for `@` in the start box (set by the workspace layout); null without a sidebar. */
	resources = $state.raw<(() => import("#lib/chat/mentionables.ts").ResourceSource) | null>(null);
	/**
	 * "Open its log" was pressed on a block an agent works on (a stat, a prototype): the chat panel shows that block's
	 * own chat, titled with the block's name, until it is closed there. `chatId` is null while the chat is fetched.
	 */
	blockLog = $state.raw<{ blockId: string; sheetId: string | null; title: string; kind: string; chatId: string | null; error: string | null } | null>(null);
	/** Asked for away from the board (Quick start, the palette): done by the board page as soon as its tab can take it. */
	boardRequest = $state.raw<"stat" | "spec" | "repo" | null>(null);
	/** Which tab of a pinned chat column shows: the chat, or the page's "Context N" list. A page may ask for the list (`#context`). */
	chatPinTab = $state<"chat" | "context">("chat");
	/** The stats a workspace chat message is asked about: set by the Insights page while it shows. */
	chatStats = $state.raw<{ allStats: true } | { statIds: string[] } | null>(null);
	/** The review changes a project page put in its Agent composer ("Ask about this"). */
	chatReviewChanges = $state.raw<{ repo: string; changeId: string }[]>([]);
	/** The page on screen has its chat as part of it (`PageWithChat`): how the frame draws the chat. Null on other pages. */
	chatPin = $state.raw<ChatPin | null>(null);
	/** Starting work: the one draft behind the dock (⌘J), Home's composer and every page's. Made by the workspace layout. */
	work = $state.raw<WorkDraft | null>(null);
	/** A prototype asked for with the request field: made on the open tab (from Home, on the first tab once it is open). */
	prototypeRequest = $state.raw<{ what: string; links: string[]; /** The composer's Specify for this run. */ prefs?: import("#lib/canvas/prototype-blocks.svelte.ts").PrototypeRun["prefs"]; /** The feedback entries it was asked for from: each then lists the block. */ feedbackEntryIds?: string[] } | null>(null);
	/**
	 * "Draft monitors" on Quick start: the dialog that drafts monitors from the repositories onto the first board.
	 * Set by whoever owns that dialog; while absent, Quick start links to the Monitors page instead.
	 */
	draftMonitors: (() => void) | null = () => monitorUi.draftMonitors({ sheetId: null });
	/** Asks the workspace layout for its share dialog (invite people to the workspace). */
	openShare = (): void => void (shareRequest.open = true);
	/** Opens a monitor's draft with "Needs you" beside it, over whatever page is open. */
	openMonitorDraft = (kind: import("#lib/monitors/store.svelte.ts").DraftKind, id: string): void => monitorUi.openDraft(kind, id);
	/** Adds keys to the app's hotkeys while a page shows them; returns what takes them away. */
	registerHotkeys = (rows: Hotkey[]): (() => void) => hotkeys.register(rows);
	/** The investigation open beside a tab or doc, and its "Suggested next step" actions. */
	readonly investigation: InvestigationUi = investigationUi;
	/** "Quote in chat": puts a doc passage on the docked conversation's composer; absent while none is docked. */
	get quotePassage(): ((quote: DockQuote) => void) | undefined {
		return conversationDock.docked ? (quote) => conversationDock.quotePassage(quote) : undefined;
	}
	/** What the sidebar's Monitors row says at its right: how many there are, or a few words ("6 to merge"). */
	monitorsNav = $state.raw<{ count?: number; note?: { label: string; tone?: "ok" | "warn" | "danger" | "info" | "neutral" } } | null>(null);
	/** How many entries of the Feedback inbox are new, for the sidebar's Feedback row; undefined until read. */
	feedbackNew = $state<number | undefined>(undefined);
	/** The Feedback page's source and state, with how many entries each holds, while it is open: the sidebar's Feedback list. */
	feedbackViews = $state.raw<{ source: string; state: string; sources: Record<string, number>; states: Record<string, number> } | null>(null);
	/** The tab the board page shows, while it does: what the sidebar's "On this tab" is drawn from. */
	openTab = $state.raw<OpenTab | null>(null);
	/** A board on screen as docs (its page or its Uploads): the sidebar shows its docs and files by kind. */
	library = $state.raw<LibraryScreen | null>(null);
	/** "Delete prototype?" asked from a page where the prototype's board is not on screen (an overview): confirming opens the board and deletes there. */
	awayPrototypeDelete = $state.raw<{ title: string; confirm: () => void } | null>(null);
	/** A canvas whose "Delete…" was chosen in a row's ⋯ menu: the confirm before it goes (`DocDeleteDialog`). */
	canvasDelete = $state.raw<{ id: string; title: string } | null>(null);
	/** How many blocks the open canvas shows at its top level, for its tab in the bottom bar; undefined away from it. */
	tabBlockCount = $state<number | undefined>(undefined);
	/** The board tab that was open last in this page's life: where "the board" (the key 2, the palette) goes back to. */
	workspaceHref = $state<string | null>(null);
	/** "Show hidden" in the canvas toolbar: mirrors turned off on a sheet are drawn faded instead of not at all. */
	showHidden = $state(false);
	retrying = $state(false);

	history = $state.raw<HistoryState | null>(null);
	/** Files two writers changed in ways that could not be merged: what waits for a decision. */
	conflicts = $state.raw<ConflictsState | null>(null);
	readonly layout = new WorkspaceLayout();
	/** What the file trees do with a file: put it on a canvas, copy or move it between a project and the workspace. */
	readonly files = new WorkspaceFiles(this);
	/** Ping times of this workspace's connection (browser ↔ API ↔ runner), and whether it is lagging. The footer shows it. */
	readonly health = new ConnectionHealth(
		hub,
		() => this.#id,
		() => this.ready && this.runnerOnline,
	);

	/** Set once the row is known. Plain on purpose: the canvas must not reopen its document each time the row is re-read. */
	#id = "";
	#disposers: (() => void)[] = [];
	#provisionTimer: ReturnType<typeof setInterval> | null = null;
	/** Sockets in the last presence list, to notice someone arriving. */
	#sockets = new Set<string>();
	#greeting: ReturnType<typeof setTimeout> | null = null;
	#snapshotFor: string | null = null;
	#canvas = $state.raw<CanvasBinding | null>(null);
	/** Who wants to know that a project was created from a chat's spec card (the chat's cards). */
	#specListeners = new Set<(source: SpecSource, container: ContainerDto) => void>();
	/** The blocks of the first sheet of the workspace canvas, as it last showed them: what the command palette finds from another view. */
	#canvasBlocks = $state.raw<CanvasEntry[] | null>(null);
	#disposed = false;
	#presence: { cursor: { x: number; y: number } | null; selection: string[]; drag: { ids: string[]; dx: number; dy: number } | null } = { cursor: null, selection: [], drag: null };

	constructor(
		readonly orgSlug: string,
		readonly slug: string,
		readonly user: SessionUser,
	) {
	}

	// ── Extension points ────────────────────────────────────────────────
	// Each is a plain function with a default. The phases that build
	// containers, repositories and chat replace them on the session
	// (`session.createSpec = …`); the canvas host and the frame call through
	// to whatever is here at the time.

	/**
	 * "Create spec →" on the canvas selection; with nothing selected, `blocks` is empty and only the pinned blocks go in.
	 * `from` is the slug of the project whose canvas that is: its blocks are named by their workspace id, and the ones
	 * made there are marked `local`. `flow` is `direct` for "Work →": the dialog opens on starting right away, without a spec.
	 */
	createSpec: (blocks: Block[], from?: string | null, childrenOf?: (block: Block) => string[], flow?: ContainerFlow) => void = (blocks, from = null, childrenOf, flow = "spec") => {
		const source = from ? (this.containerState?.bySlug(from) ?? null) : null;
		this.#compose({
			sheetId: source ? null : this.sheetId,
			blocks: blocks.filter(contextual).map((block) => {
				const repo = block.type === "repo" || block.type === "code" ? { repoId: block.repoId } : {};
				if (!source) return { id: block.id, label: this.titleOf(block) || "Untitled", ...repo };
				const children = block.origin ? [] : (childrenOf?.(block) ?? []);
				return { id: block.origin ?? block.id, label: this.titleOf(block) || "Untitled", ...repo, ...(block.origin ? {} : { local: true }), ...(children.length ? { children } : {}) };
			}),
			from: source ? { id: source.id, slug: source.slug, title: source.title } : null,
			flow,
		});
	};
	/**
	 * "Write spec" (or, `direct`, "Start work") on a spec block of the open tab: Home's composer, with the spec and the
	 * blocks it is about as its chips. The project is made from the block when it is sent.
	 */
	writeSpec(block: Block, links: Block[], flow: ContainerFlow = "spec"): void {
		this.#compose({
			sheetId: this.sheetId,
			// The spec itself is a chip too (the API leaves it out of the context: it is the spec), then what it is about.
			blocks: [block, ...links.filter((link) => link.id !== block.id)].filter(contextual).map((link) => ({ id: link.id, label: this.titleOf(link) || "Untitled", ...(link.type === "repo" || link.type === "code" ? { repoId: link.repoId } : {}) })),
			from: null,
			flow,
			specBlock: { id: block.id, title: this.titleOf(block) || "Untitled spec" },
		});
	}
	/**
	 * "New project from this" on a pull request or branch of a repo block: the dialog, with the block as context, the
	 * repository checked out at that pull request's branch (or from that branch), and the intent's instructions.
	 */
	projectFrom(block: Block, source: ProjectSource, intent: ProjectIntent): void {
		const { instructions, flow, idle } = projectRequest(source, intent);
		this.#compose({
			blocks: [{ id: block.id, label: this.titleOf(block) || source.repo, repoId: source.repoId }],
			from: null,
			flow,
			instructions,
			source,
			...(idle ? { idle } : {}),
		});
	}

	/**
	 * Starts a project from a request (a selection, a spec block, a branch or pull request, the agent's spec card) in Home's
	 * composer, the one way a project is made: its words, the blocks as chips, the repositories at their branch and the
	 * files, with "Create a spec first" on unless the request goes straight to work. What only the project needs to know
	 * (the card, the spec block, blocks to copy from a project's canvas) rides along as the draft's `origin`.
	 */
	#compose(request: SpecRequest): void {
		const work = this.work;
		if (!work) {
			this.toast("The composer is not ready yet. Try again in a moment.", "error");
			return;
		}
		const sheetId = request.sheetId ?? (request.from ? null : this.sheetId);
		const mounted = this.workspace ? sourcesOf(this.workspace.id).repos : [];
		const refs: WorkRef[] = request.blocks.map((chip) => ({ kind: "block", id: chip.id, label: chip.label, sheetId: sheetId ?? null, ...(chip.repoId ? { repoId: chip.repoId } : {}) }));
		// The repositories the agent's card named, by slug.
		for (const slug of request.repos ?? []) {
			const found = mounted.find((entry) => entry.repo.slug === slug);
			if (found) refs.push({ kind: "repo", id: found.repo.id, repoId: found.repo.id, label: found.repo.fullName.split("/").pop() ?? found.repo.fullName });
		}
		// "New project from this" on a branch or pull request: the repository, at that branch. The branch the workspace
		// reads cannot be checked out twice: a new branch starts from it instead.
		const source = request.source;
		if (source) {
			const reads = mounted.find((entry) => entry.repo.id === source.repoId)?.branch;
			const at = source.pull ? { type: "pr" as const, name: source.branch, number: source.pull.number } : source.branch !== reads ? { type: "branch" as const, name: source.branch } : undefined;
			refs.push({ kind: "repo", id: source.repoId, repoId: source.repoId, label: source.repo.split("/").pop() ?? source.repo, ...(at ? { ref: at } : {}) });
		}
		work.reset();
		// One by one: a branch or pull request chip sets where its repository's worktree starts.
		for (const ref of refs) work.add(ref);
		if (request.attachments?.length) work.files.addPaths(request.attachments.map((path) => ({ name: path.split("/").pop() || path, path })));
		const local = request.from ? request.blocks.filter((chip) => chip.local).map((chip) => chip.id) : [];
		const children = request.blocks.flatMap((chip) => chip.children ?? []);
		const title = source ? (source.pull ? source.pull.title : source.branch).slice(0, 80) : undefined;
		work.origin = {
			...(request.fromChat ? { fromChat: request.fromChat } : {}),
			...(request.specBlock ? { specBlockId: request.specBlock.id } : {}),
			...(sheetId && !request.from ? { sheetId } : {}),
			...(request.from && local.length ? { syncFrom: { id: request.from.id, title: request.from.title, blockIds: local } } : {}),
			...(children.length ? { blockIds: children } : {}),
			...(title ? { title } : {}),
			...(source?.pull ? { pull: { repoId: source.repoId, number: source.pull.number } } : {}),
		};
		work.start({ mode: "work", specFirst: request.flow !== "direct", text: request.instructions ?? "" });
		if (request.unresolved?.length) this.toast(`Not found, so not in the context: ${request.unresolved.join(", ")}.`, "error");
	}
	/** A container block (or its sidebar row) was opened. `tab` is "files" or "git"; the canvas and spec otherwise. */
	/** Where the conflicts of this workspace are reviewed; with `id`, that one is open. */
	conflictsHref(id?: string): string {
		return `/${this.orgSlug}/w/${this.workspace?.slug ?? this.slug}/conflicts${id ? `?id=${encodeURIComponent(id)}` : ""}`;
	}

	openConflict: (id?: string) => void = (id) => void goto(this.conflictsHref(id));

	/** Says that some of what was just brought into the workspace could not be merged, with the way to the review. */
	conflictsArrived(conflicts: { id: string; path: string }[]): void {
		if (conflicts.length === 0) return;
		const first = conflicts[0]!;
		const name = first.path.split("/").pop() ?? first.path;
		const text = conflicts.length === 1 ? `${name} was changed on both sides and could not be merged. Both versions are kept.` : `${conflicts.length} files were changed on both sides and could not be merged. Both versions of each are kept.`;
		this.toast(text, "error", { label: "Review", run: () => this.openConflict(conflicts.length === 1 ? first.id : undefined) });
	}

	openContainer: (containerId: string, slug: string, tab?: string) => void = (_containerId, slug, tab) => void goto(`${this.containerHref(slug)}${tab ? `?tab=${tab}` : ""}`);
	/** "Delete…" on a container: asks first (the frame shows the confirm). */
	deleteContainer: (containerId: string, slug: string) => void = (containerId, slug) => {
		this.containerState?.clearError();
		this.deleteRequest = { id: containerId, slug, title: (this.containerState?.byId(containerId) ?? this.containerState?.closed.find((item) => item.id === containerId))?.title ?? slug };
	};
	/** "Close project": asks first (the frame shows the confirm). Closing archives it; it can be reopened. */
	closeContainer: (containerId: string, slug: string) => void = (containerId, slug) => {
		this.containerState?.clearError();
		this.closeRequest = { id: containerId, slug, title: this.containerState?.byId(containerId)?.title ?? slug };
	};
	/** The project to open once this one is closed (`nextProject`); read it before closing, while the project is still listed. */
	nextAfterClose(containerId: string): string | null {
		return nextProject(this.containers, containerId, this.projectOrder)?.slug ?? null;
	}
	/**
	 * A project was just closed from this tab: whoever had it open goes on to `next` (from `nextAfterClose`), the next
	 * project in the sidebar's order, or back to the workspace canvas when no other project is open.
	 */
	containerClosed(slug: string, toast: string, next: string | null = null): void {
		if (this.view === slug) void goto(next && this.containerState?.bySlug(next) ? this.containerHref(next) : `/${this.orgSlug}/w/${this.workspace?.slug ?? this.slug}`);
		this.toast(toast);
	}
	/** "Take files into the workspace…" on a project: the frame shows the dialog. */
	takeFiles: (containerId: string) => void = (containerId) => {
		const container = this.containerState?.byId(containerId);
		if (container) this.takeFilesRequest = { id: container.id, slug: container.slug, title: container.title };
	};
	/** Repositories the Repo setup block offers: the organization's connected repositories. */
	loadRepos: () => Promise<RepoOption[]> = () => this.#repos().loadRepos();
	/** Puts a repository in reach of a board: the workspace gets its copy. Waits for the clone unless told not to. */
	addRepo: (id: string, options?: MountOptions) => Promise<MountedRepo> = (id, options) => this.#repos().addRepo(id, options);
	/** Gives the workspace's copy of a repository back once no board shows it (`lib/canvas/board-repos.ts`). */
	releaseRepo: (id: string) => ReturnType<RepoHost["releaseRepo"]> = (id) => this.#repos().releaseRepo(id);
	readonly boardRepos = new BoardRepos({ release: (id) => this.releaseRepo(id), mount: (id) => this.#repos().addRepo(id, { wait: false }) });
	/** Creates a repository on GitHub and mounts it. Null hides the option. */
	createRepo: ((name: string, options?: MountOptions) => Promise<MountedRepo>) | null = (name, options) => this.#repos().createRepo(name, options);
	/** Whoever waits for the "Connect a repository" dialog to close (the canvas's repository menu). */
	#connectDone: (() => void) | null = null;
	/** Opens the "Connect a repository" dialog; resolves when it closes. */
	connectRepos: () => Promise<void> = () =>
		new Promise((resolve) => {
			this.#connectDone?.();
			this.#connectDone = resolve;
			void openConnectRepos();
		});
	/** The dialog closed (Done, Escape, the scrim). */
	connectReposClosed(): void {
		const done = this.#connectDone;
		this.#connectDone = null;
		done?.();
	}

	#repos(): RepoHost {
		const ws = this.workspace;
		if (!ws) throw new Error("The workspace is not loaded yet.");
		return createRepoHost({ workspaceId: ws.id, org: ws.orgId });
	}

	/** Live facts for a container block. */
	containerInfo: (containerId: string) => ContainerInfo | null = (containerId) => this.containerState?.info(containerId) ?? null;
	/**
	 * Signing an agent account in again without leaving the page: the chat sidebar's sign-in dialog, while it is
	 * mounted, with the accounts it follows. A project's "needs signing in again" bar uses it.
	 */
	agentSignIn = $state.raw<{ signIn: (provider: string, accountId: string | null) => void; accounts: AgentAccountsState } | null>(null);
	/** The projects' reports, as report blocks show them (on a doc and on a canvas). */
	readonly reports = new ReportReader(
		() => this.containers,
		(path, container) => this.fileUrl(path, container),
		() => `/${this.orgSlug}/w/${this.workspace?.slug ?? this.slug}`,
	);
	// ── End of extension points ─────────────────────────────────────────

	/** The workspace's mounted repositories and containers, shared with the canvas's repo blocks. Kept loaded by `.use()`. */
	get sources(): WorkspaceSources | null {
		return this.workspace ? sourcesOf(this.workspace.id) : null;
	}

	/** Containers of this workspace, oldest first. */
	get containers(): ContainerDto[] {
		return this.containerState?.items ?? [];
	}

	/** The container this tab has open, if any. */
	get openContainerDto(): ContainerDto | null {
		return this.containerState?.bySlug(this.view) ?? null;
	}

	containerHref(slug: string): string {
		return `/${this.orgSlug}/w/${this.workspace?.slug ?? this.slug}/c/${slug}`;
	}

	get status(): WorkspaceDto["status"] | null {
		return this.workspace?.status ?? null;
	}

	get ready(): boolean {
		return this.workspace?.status === "ready";
	}

	get runnerOnline(): boolean {
		return this.workspace?.runner?.online ?? false;
	}

	/** When this tab heard the runner go away: the server may not have written its `lastSeenAt` yet. */
	#runnerOfflineAt = $state<string | null>(null);

	/** Since when the runner has been offline (ISO time); null while it is online or nobody knows. */
	get runnerOfflineSince(): string | null {
		if (this.runnerOnline) return null;
		return this.#runnerOfflineAt ?? this.workspace?.runner?.lastSeenAt ?? null;
	}

	get lastSyncedAt(): string | null {
		return this.workspace?.lastSyncedAt ?? null;
	}

	get isOwner(): boolean {
		return this.workspace?.role === "owner";
	}

	/** The open sheet, as the list has it; undefined while the list is not read. */
	get sheet() {
		return this.sheets?.byId(this.sheetId);
	}

	/** The open sheet can be looked at, not changed: the person views it, even if they edit the workspace. */
	get sheetReadOnly(): boolean {
		return this.sheetId !== null && this.sheet?.role === "viewer";
	}

	/** Shows another sheet. Its id goes in the address, so a link opens it. */
	openSheet(sheetId: string | null): void {
		if (sheetId === this.sheetId) return;
		this.sheetId = sheetId;
		const base = `/${this.orgSlug}/w/${this.workspace?.slug ?? this.slug}`;
		void goto(`${base}/canvases/${encodeURIComponent(sheetId ?? "main")}`, { replaceState: true });
	}

	/** View-only: the person is a viewer, the runner is offline, or the workspace is not set up. */
	get readOnly(): boolean {
		const ws = this.workspace;
		return !ws || ws.role === "viewer" || !this.runnerOnline || ws.status !== "ready";
	}

	get canEdit(): boolean {
		return !this.readOnly;
	}

	/**
	 * The connection is not keeping up: no reply to a ping for over 12 s, the runner silent for over 20 s, or the socket
	 * reconnecting. The canvases go read-only while it lasts, so nothing is typed into a connection that may lose it;
	 * it clears with the next healthy reply.
	 */
	get lagging(): boolean {
		return this.health.lagging;
	}

	get dirty(): string[] {
		return this.history?.dirty ?? [];
	}

	get head(): string | null {
		return this.history?.head ?? this.workspace?.head ?? null;
	}

	/** Everyone here once each, this person last: what the header's avatar stack shows. */
	get everyone(): { id: string; name: string }[] {
		const others = new Map(this.people.map((person) => [person.userId, { id: person.userId, name: person.name }]));
		return [...others.values(), { id: this.user.id, name: this.user.name }];
	}

	/** The selected blocks that can be context for a chat message. */
	get contextBlocks(): Block[] {
		return this.selection.filter(contextual);
	}

	titleOf(block: Block): string {
		// Away from a canvas a block is still called what its own tab calls it.
		return this.#canvas?.titleOf(block) ?? this.blockIndex.titleOf(block.id) ?? blockTitle(block);
	}

	// ── Lifecycle ───────────────────────────────────────────────────────

	async init(): Promise<void> {
		const key = `${this.orgSlug}/${this.slug}`;
		const fresh = created.get(key);
		if (fresh) {
			// Just created here: show its setup right away; the status event or the poll moves it on.
			created.delete(key);
			this.#start(fresh);
			this.loading = false;
			return;
		}
		try {
			const ws = await unwrap(api.GET("/v1/orgs/{org}/workspaces/{slug}", { params: { path: { org: this.orgSlug, slug: this.slug } } }));
			if (this.#disposed) return;
			this.#start(ws);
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
		if (this.#provisionTimer) clearInterval(this.#provisionTimer);
		this.#provisionTimer = null;
		if (this.#greeting) clearTimeout(this.#greeting);
		this.#greeting = null;
		this.#canvas = null;
		this.blockIndex.destroy();
		this.boardRepos.destroy();
		this.containerState?.dispose();
		this.chats.dispose();
		this.attention.dispose();
		this.files.dispose();
		this.layout.dispose();
	}

	#start(ws: WorkspaceDto): void {
		this.#id = ws.id;
		this.history = new HistoryState(ws.id);
		this.containerState = new ContainersState(ws.id);
		this.sheets = new SheetsState(ws.id);
		this.conflicts = new ConflictsState(ws.id);
		this.#disposers.push(this.conflicts.start());
		this.containerState.onagentstart = (container) => {
			// Their own chat in the project is where their agent works: the tabs show it.
			this.chats.tabs(container.id).expectOwnStart();
			this.showAgentWork();
		};
		hub.start();
		// `onReady` comes on every (re)subscription. Events sent before it were not heard: a list read before then is read
		// again (one still on its way, or not asked yet, misses nothing).
		const ready = () => {
			this.#announce();
			if (this.containerState?.loaded) void this.loadContainers();

		};
		this.#disposers.push(hub.subscribe(`ws:${ws.id}`, (event) => this.#event(event.name, event.payload), { onReady: ready }));
		// Subscribed first, so the pongs say how this workspace's runner is doing.
		this.#disposers.push(this.health.start());

		const refresh = () => {
			if (document.visibilityState === "visible") void this.refresh();
		};
		const timer = setInterval(refresh, REFRESH_MS);
		document.addEventListener("visibilitychange", refresh);
		this.#disposers.push(() => {
			clearInterval(timer);
			document.removeEventListener("visibilitychange", refresh);
		});

		this.#apply(ws);
	}

	/** Takes a fresh copy of the row and brings everything that depends on it up to date. */
	#apply(ws: WorkspaceDto): void {
		const before = this.workspace;
		// The row is re-read often; an identical copy must not look like a change to everything that reads it.
		if (!before || JSON.stringify(before) !== JSON.stringify(ws)) this.workspace = ws;
		this.blockCount = ws.blockCount;
		// The sidebar's "Quick start, 2 of 5": until the guide is hidden or every step is done.
		const guide = ws.quickStart && !ws.quickStart.hiddenAt && ws.quickStart.done < ws.quickStart.total ? { done: ws.quickStart.done, total: ws.quickStart.total } : null;
		if (guide?.done !== this.quickStart?.done || guide?.total !== this.quickStart?.total) this.quickStart = guide;
		const live = ws.status === "ready" && !!ws.runner?.online;
		const wasLive = before?.status === "ready" && !!before.runner?.online;

		if (ws.status === "provisioning") {
			this.#provisionTimer ??= setInterval(() => void this.refresh(), PROVISION_POLL_MS);
		} else if (this.#provisionTimer) {
			clearInterval(this.#provisionTimer);
			this.#provisionTimer = null;
		}

		if (live) {
			this.snapshot = null;
			this.snapshotMissing = false;
			this.#snapshotFor = null;
			if (!wasLive) {
				void this.history?.load();
				void this.loadContainers();
				void this.sheets?.load();
			}
		} else if (ws.status === "ready") {
			void this.#loadSnapshot(ws.id);
			if (!before) void this.loadContainers();
		} else if (ws.status === "archived") {
			// Archived: no runner holds it any more. The read-only view shows the copy in storage.
			void this.#loadSnapshot(ws.id);
		}
	}

	/** Re-reads the workspace. A 404 means access was taken away (or it was deleted). */
	async refresh(): Promise<void> {
		const id = this.workspace?.id;
		if (!id) return;
		try {
			const ws = await unwrap(api.GET("/v1/workspaces/{ws}", { params: { path: { ws: id } } }));
			if (!this.#disposed) this.#apply(ws);
		} catch (err) {
			if (!this.#disposed && err instanceof ApiRequestError && err.status === 404) {
				this.workspace = null;
				this.notFound = true;
				this.dispose();
			}
		}
	}

	#event(name: string, payload: unknown): void {
		const ws = this.workspace;
		if (!ws) return;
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
			const p = payload as { status?: string; lastSyncedAt?: string };
			// A finished sync only moves the timestamp; anything else is worth a fresh read.
			if (p.status === undefined && p.lastSyncedAt) this.workspace = { ...ws, lastSyncedAt: p.lastSyncedAt };
			else void this.refresh();
		} else if (name === "runner.status") {
			const p = payload as { runnerId: string; online: boolean };
			if (ws.runner && p.runnerId === ws.runner.id && ws.runner.online !== p.online) {
				this.#runnerOfflineAt = p.online ? null : new Date().toISOString();
				this.#apply({ ...ws, runner: { ...ws.runner, online: p.online } });
			}
			void this.refresh();
		} else if (name === "sheets.changed") {
			void this.sheets?.load();
		} else if (name === "canvas.dirty") {
			const p = payload as { container: string | null; sheet?: string | null; changes: string[]; blocks: number };
			// The history panel and the block count are the workspace canvas's: the first sheet's.
			if (p.container || p.sheet) return;
			this.history?.setDirty(p.changes);
			this.blockCount = p.blocks;
		} else if (name === "history.changed") {
			const p = payload as { container: string | null; head: string | null };
			// A sheet's commit is a commit of the workspace history too.
			if (!p.container) this.history?.setHead(p.head);
		} else if (name === "doc.offline") {
			// Edits held while the runner was away were applied: say so, with Undo (see `offline-edits.ts`).
			announceOfflineApplied(
				{
					workspaceId: ws.id,
					canEdit: this.canEdit,
					projectTitle: (slug) => this.containerState?.bySlug(slug)?.title ?? slug,
					toast: (text, tone, action, ms) => toasts.show(text, tone, action, ms),
					reload: (container) => {
						if (!container) void this.history?.load();
					},
				},
				payload,
			);
		} else if (name === "container.status" || name === "container.tests" || name === "container.plan" || name === "container.progress" || name === "container.report" || name === "git.changed" || name === "chat.message" || name === "app.config") {
			this.containerState?.handle(name, payload);
		}
	}

	async #loadSnapshot(workspaceId: string): Promise<void> {
		if (this.#snapshotFor === workspaceId) return;
		this.#snapshotFor = workspaceId;
		try {
			const link = await unwrap(api.GET("/v1/workspaces/{ws}/snapshot", { params: { path: { ws: workspaceId } } }));
			if (!link.url) {
				if (this.#snapshotFor === workspaceId) this.snapshotMissing = true;
				return;
			}
			const response = await fetch(link.url);
			// The runner may have come back while this was in flight.
			if (!this.#disposed && this.#snapshotFor === workspaceId) {
				if (response.ok) {
					this.snapshot = (await response.json()) as CanvasSnapshot;
					this.snapshotMissing = false;
				} else this.snapshotMissing = true;
			}
		} catch {
			// No copy in storage: the canvas says it is unavailable.
			if (this.#snapshotFor === workspaceId) this.snapshotMissing = true;
		}
	}

	async loadContainers(): Promise<void> {
		await this.containerState?.load();
	}

	// ── Actions ─────────────────────────────────────────────────────────

	toast(text: string, tone: "default" | "error" = "default", action?: ToastAction): void {
		toasts.show(text, tone, action);
	}

	/**
	 * Shows the workspace canvas with this block selected and in view; from another page that means going there first.
	 * `keepSelection`: only bring it into view, the selection stays as it is.
	 */
	showOnCanvas(blockId: string, options: { keepSelection?: boolean } = {}): void {
		this.focusKeepsSelection = !!options.keepSelection;
		this.focusRequest = blockId;
		if (this.view !== CANVAS_VIEW) void goto(`/${this.orgSlug}/w/${this.workspace?.slug ?? this.slug}/canvases/main`);
	}

	/** The workspace canvas, while it is the page shown (a project's page binds its own canvas). */
	get #workspaceCanvas(): CanvasBinding | null {
		return this.view === CANVAS_VIEW ? this.#canvas : null;
	}

	/** Selects this block on the workspace canvas once a sheet that has it is shown. */
	showOnCanvasLater(blockId: string): void {
		this.focusKeepsSelection = false;
		this.focusRequest = blockId;
	}

	/**
	 * The title of a block of the workspace canvas, for an agent's spec card: null when the canvas does not have it,
	 * undefined while the workspace canvas is not the page shown (nothing to look it up on).
	 */
	blockTitle(id: string): string | null | undefined {
		const canvas = this.#workspaceCanvas;
		if (!canvas) return undefined;
		const block = canvas.block(id);
		return block && contextual(block) ? canvas.titleOf(block) || "Untitled" : null;
	}

	/**
	 * "Write spec…" on an agent's spec card: the dialog, filled in with what the agent proposed. Blocks are looked up on the
	 * workspace canvas; returns how many it does not have (gone, or the canvas is not the page shown). The canvas
	 * selection is left as it is. `source` names the card, so it can say once the project is created.
	 */
	proposeSpec(proposal: { instructions: string; blocks: string[]; repos: string[]; files: string[]; unresolved?: string[] }, source?: SpecSource): string[] {
		const canvas = this.#workspaceCanvas;
		const found = proposal.blocks.map((id) => canvas?.block(id)).filter((block): block is Block => !!block && contextual(block));
		const foundIds = new Set(found.map((block) => block.id));
		// Named but not linked: blocks that are not on the canvas, canvas files with no note, and what the API could not resolve.
		const unresolved = [
			...proposal.blocks.filter((id) => !foundIds.has(id)),
			...proposal.files.filter((path) => path.startsWith("canvas/") && !canvas?.blocks().some((block) => noteFilePath(block) === path)),
			...(proposal.unresolved ?? []),
		].filter((name, i, all) => all.indexOf(name) === i);
		this.#compose({
			blocks: found.map((block) => ({ id: block.id, label: this.titleOf(block) || "Untitled" })),
			from: null,
			instructions: proposal.instructions,
			repos: proposal.repos,
			attachments: proposal.files,
			...(unresolved.length ? { unresolved } : {}),
			...(source ? { fromChat: source } : {}),
		});
		return unresolved;
	}

	/** Hears of every project created from a chat's spec card in this tab. Returns the function that stops it. */
	onSpecCreated(listener: (source: SpecSource, container: ContainerDto) => void): () => void {
		this.#specListeners.add(listener);
		return () => this.#specListeners.delete(listener);
	}

	/** The dialog created a project from a chat's spec card: that card says so right away, before the chat hears it. */
	specCreated(source: SpecSource, container: ContainerDto): void {
		for (const listener of this.#specListeners) listener(source, container);
	}

	/**
	 * "Add chat log to canvas" / "Show chat log on canvas" for a project: its conversation becomes a chat-log block on the
	 * workspace canvas (the one that is there when it already is). On the canvas the block is selected; elsewhere a toast offers to show it.
	 */
	async chatLogToCanvas(containerId: string): Promise<void> {
		const containers = this.containerState;
		if (!containers) return;
		const had = !!containers.byId(containerId)?.chatLogBlockId;
		const blockId = await containers.exportChatLog(containerId);
		if (this.#disposed) return;
		if (!blockId) return this.toast(containers.error ?? "The chat log could not be put on the canvas.", "error");
		if (this.view === CANVAS_VIEW) this.showOnCanvas(blockId);
		else this.toast(had ? "The chat log is on the workspace canvas" : "Chat log added to the workspace canvas", "default", { label: "Show", run: () => this.showOnCanvas(blockId) });
	}

	/**
	 * Puts a file on a canvas as an image or file block. `source` says where the file is (`{ root: { scope: "workspace" }, path }`,
	 * or a project's: `{ root: { scope: "container", container: slug }, path }`); `options.canvas` picks the canvas (a project's slug,
	 * null for the workspace canvas; left out, the canvas of the file's own root). A file outside that canvas's directory is copied into
	 * its `uploads/` first; one that is already on the canvas is selected instead. Resolves to the block, or null after an error toast.
	 */
	addFileToCanvas(source: FileRef, options?: AddToCanvasOptions): Promise<AddedFile | null> {
		return this.files.addToCanvas(source, options);
	}

	fileUrl(path: string, container?: string | null): string {
		const query = `path=${encodeURIComponent(path)}${container ? `&container=${encodeURIComponent(container)}` : ""}`;
		return `${API_URL}/v1/workspaces/${this.workspace?.id ?? ""}/file?${query}`;
	}

	/** Changes settings (owners only). Throws with a readable message when the API refuses. */
	async update(patch: WorkspacePatch): Promise<WorkspaceDto> {
		const ws = await unwrap(api.PATCH("/v1/workspaces/{ws}", { params: { path: { ws: this.workspace!.id } }, body: patch }));
		this.#apply(ws);
		return ws;
	}

	async archive(): Promise<void> {
		const ws = await unwrap(api.POST("/v1/workspaces/{ws}/archive", { params: { path: { ws: this.workspace!.id } } }));
		this.#apply(ws);
	}

	/** "Reset workspace files" is being asked for. */
	resetting = $state(false);

	/**
	 * Starts the workspace's files again on its runner (owners, a failed or stuck workspace): the old files go to the
	 * runner's trash, repositories are cloned again and projects' boxes made again. True when it went through.
	 */
	async resetFiles(): Promise<boolean> {
		if (!this.workspace) return false;
		this.resetting = true;
		try {
			this.#apply(await unwrap(api.POST("/v1/workspaces/{ws}/reset-files", { params: { path: { ws: this.workspace.id } } })));
			this.toast("The workspace's files were started again. Repositories are being cloned.");
			return true;
		} catch (err) {
			this.toast(errorText(err), "error");
			return false;
		} finally {
			this.resetting = false;
		}
	}

	/** Tries provisioning again after it failed, or when setup takes longer than usual. */
	async retry(): Promise<void> {
		if (!this.workspace) return;
		this.retrying = true;
		try {
			this.#apply(await unwrap(api.POST("/v1/workspaces/{ws}/retry", { params: { path: { ws: this.workspace.id } } })));
		} catch (err) {
			this.toast(errorText(err), "error");
		} finally {
			this.retrying = false;
		}
	}

	setView(view: string): void {
		if (this.view === view) return;
		this.view = view;
		this.#presence = { cursor: null, selection: [], drag: null };
		this.#announce();
	}

	#announce(): void {
		const id = this.workspace?.id;
		if (id) hub.sendPresence({ workspaceId: id, view: this.view, ...this.#presence });
	}

	setSelection(blocks: Block[]): void {
		// A canvas is context as a whole: its blocks are never chips of their own.
		this.selection = this.sheets?.byId(this.sheetId)?.kind === "canvas" ? [] : blocks;
	}

	/** The canvas page registers itself so the frame can change the selection. Returns the release function. */
	bindCanvas(binding: CanvasBinding): () => void {
		this.#canvas = binding;
		// The page binds after saying which view it is: the first sheet of the workspace canvas, or not.
		const firstSheet = this.view === CANVAS_VIEW && this.sheetId === null;
		return () => {
			// Leaving the first sheet of the workspace canvas: what was on it stays findable from the other views.
			if (firstSheet) this.#canvasBlocks = entries(binding);
			if (this.#canvas !== binding) return;
			this.#canvas = null;
			this.selection = [];
		};
	}

	/**
	 * The blocks of the workspace canvas, for the command palette: the canvas itself while it is the page shown, else the
	 * first sheet as it was last seen in this tab, else the last synced copy. Null when there is none of these.
	 */
	get canvasBlocks(): CanvasEntry[] | null {
		const canvas = this.#workspaceCanvas;
		if (canvas) return entries(canvas);
		if (this.#canvasBlocks) return this.#canvasBlocks;
		const snapshot = this.snapshot;
		return snapshot ? snapshot.blocks.map((block) => ({ block, title: block.type === "note" ? firstLine(snapshot.notes[block.id] ?? "") || blockTitle(block) : blockTitle(block) })) : null;
	}

	/** "New note": an empty note in the middle of the workspace canvas; from another view, once the canvas is on screen. */
	addNote(): void {
		if (!this.canEdit) return;
		const canvas = this.#workspaceCanvas;
		if (canvas) return canvas.addNote();
		this.noteRequest = true;
		void goto(`/${this.orgSlug}/w/${this.workspace?.slug ?? this.slug}`);
	}

	/** A context chip was removed in the chat: that block leaves the canvas selection. */
	deselect(blockId: string): void {
		const rest = this.selection.filter((block) => block.id !== blockId);
		if (this.#canvas) this.#canvas.select(rest.map((block) => block.id));
		else this.selection = rest;
	}

	/** Opens the terminal of what is open, under the work: the project on its page, else the workspace's. */
	openTerminal(): void {
		if (!this.canEdit) return this.toast(this.runnerOnline ? "Viewers cannot open a terminal." : "The computer is offline, so there is no terminal.");
		this.layout?.openPanel("terminal");
	}

	openGit(): void {
		this.layout?.openPanel("git");
	}

	/**
	 * Shows a chat's agent running in a terminal session, on that terminal's tab in the panel under the work. `container`
	 * is the chat's project slug, or null for the workspace's. A project's agent from elsewhere leads to that project,
	 * whose panel it is in; everyone else stays on the page they are on.
	 */
	showAgentTerminal(terminalId: string, chatId: string, container: string | null): void {
		requestAgentTerminal(this.#id, terminalId, chatId, container);
		this.layout?.openPanel("terminal");
		if (container && this.openContainerDto?.slug !== container) void goto(`/${this.orgSlug}/w/${this.workspace?.slug ?? this.slug}/c/${encodeURIComponent(container)}`);
	}

	/**
	 * "Resolve with the agent" for a worktree whose branch conflicts with its base (or has a merge half done): the
	 * agent gets its instructions as a message in this person's chat of the project, and the chat opens so the work
	 * can be watched. The base is fetched by the caller first. The files that conflict are read again right before the
	 * message is written (`files` stands in when they cannot be), so it names what conflicts when it is sent.
	 * Resolves to whether the message was sent.
	 */
	async resolveWithAgent(containerId: string, repo: { slug: string; branch: string; base: string }, files: string[], inProgress: boolean, where?: { workspaceId: string; container: string }): Promise<boolean> {
		const tabs = this.chats.tabs(containerId);
		if (!tabs.loaded) await tabs.load();
		if (!tabs.mineId) {
			this.toast("Your chat in this project could not be opened.", "error");
			return false;
		}
		tabs.select(tabs.mineId);
		const chat = this.chats.controller(tabs.mineId, containerId);
		if (where) files = await conflictFilesNow(where.workspaceId, where.container, repo.slug, inProgress).catch(() => files);
		const sent = await chat.send(buildConflictPrompt({ dir: repo.slug, branch: repo.branch, base: repo.base, files, inProgress }));
		if (!sent) {
			this.toast(chat.problem?.message ?? "The agent could not be asked.", "error");
			return false;
		}
		this.containerState?.markResolving(containerId, repo.slug);
		this.layout.setRightOpen(true);
		return true;
	}

	/**
	 * One message to a project's agent, in this person's chat of that project ("Refine" on a prototype the project
	 * made). The chat opens so the work can be watched. Resolves to whether it was sent.
	 */
	async askProject(slug: string, text: string, blockIds: string[] = [], options: { commentThreads?: string[] } = {}): Promise<boolean> {
		const containerId = this.containers.find((c) => c.slug === slug)?.id;
		if (!containerId) return false;
		const tabs = this.chats.tabs(containerId);
		if (!tabs.loaded) await tabs.load();
		if (!tabs.mineId) return false;
		tabs.select(tabs.mineId);
		const sent = await this.chats.controller(tabs.mineId, containerId).send(text, { ...sendContext(blockIds.map((id) => ({ kind: "block", id }))), ...(options.commentThreads?.length ? { commentThreads: options.commentThreads } : {}) });
		if (sent) this.showAgentWork();
		return sent;
	}

	/** "Ask the agent" on blocks: the chat opens with the question started. */
	askAbout(blockIds: string[]): void {
		const titles = blockIds.map((id) => this.selection.find((block) => block.id === id)).filter((block): block is Block => !!block).map((block) => this.titleOf(block));
		this.layout.setRightOpen(true);
		const draft = titles.length ? `About "${titles.join('", "')}": ` : "About this: ";
		// The question goes to this person's own chat.
		const tabs = this.chatTabs;
		void (tabs.loaded ? Promise.resolve(true) : tabs.load()).then(() => {
			if (!tabs.mineId) return;
			tabs.select(tabs.mineId);
			this.chats.controller(tabs.mineId, tabs.containerId).draft = draft;
		});
	}

	/**
	 * "Ask in chat" from the request bar: a chat of this person's own with nothing in it yet (`fresh`) opens with the
	 * blocks as its context, so the question does not land in the middle of the conversation on screen. Typed text is
	 * sent at once (with the files); without any, the composer takes the focus. Resolves to whether the chat took it.
	 */
	async askInChat(refs: { id: string; title: string; sheetId: string | null }[], text: string, attachments: { name: string; path: string }[] = []): Promise<boolean> {
		this.layout.setRightOpen(true);
		this.layout.setChat("open");
		// With no place of its own here, or on a project's page where the chat is that project's: what was asked is about
		// something else, so it starts a project, or goes in the context to be said.
		if (this.chatScope || !this.chatCanvasId) {
			if (text) return !!(await this.askNewProject(text, { context: sendContext(refs.map((ref) => ({ kind: "block" as const, id: ref.id, label: ref.title, sheetId: ref.sheetId }))), attachments: attachments.map((file) => file.path) }));
			this.work?.gather(refs.map((ref) => ({ kind: "block" as const, id: ref.id, label: ref.title, sheetId: ref.sheetId })));
			return true;
		}
		const tabs = this.chatTabs;
		if (!tabs.loaded) await tabs.load();
		const chatId = await tabs.fresh();
		if (!chatId) return false;
		tabs.select(chatId);
		const chat = this.chats.controller(chatId, tabs.containerId);
		// Blocks of the tab on screen go by id; one from another tab names its tab.
		chat.setContext(refs.map((ref) => ({ id: ref.id, label: ref.title.slice(0, 22) || "Untitled", ...(ref.sheetId !== this.sheetId ? { sheetId: ref.sheetId } : {}) })));
		if (!text) {
			if (attachments.length) chat.attachments = attachments.map((file, i) => ({ id: `ask-${i}-${file.path}`, name: file.name, path: file.path }));
			requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>("textarea[aria-label='Message']")?.focus());
			return true;
		}
		chat.draft = text;
		chat.attachments = attachments.map((file, i) => ({ id: `ask-${i}-${file.path}`, name: file.name, path: file.path }));
		return chat.submit();
	}

	/**
	 * This person just set an agent to work (created a container, pressed Start): the chat opens so they can
	 * watch it. Once, when they do it: closing the chat while the agent runs keeps it closed, and nothing opens
	 * for the other people here. Where the chat lies over the page (a small window) it would hide the spec
	 * being written, so it stays closed there and "Show chat" shows that the agent is working instead.
	 */
	showAgentWork(): void {
		if (this.layout.chat !== "minimised" || viewport.narrow) return;
		this.layout.setChat("open");
	}

	/**
	 * Which side of the room switch each open place shows (`chatPlaceKey` → side), for this browser session: the
	 * place's own chats unless the person switched to the workspace's there.
	 */

	/** Everyone's chats of the open place (a project's, a canvas's). With neither there is none: tabs of no place hold nothing. */
	get chatTabs(): ChatTabs {
		return this.chats.tabs(this.chatScope?.containerId ?? null, this.chatCanvasId);
	}

	/**
	 * Blocks let go with ⌥ on a project's block: attached to this person's own chat of that project for its next
	 * message, as links (they stay where they are and are not added to the project).
	 */
	async attachToProjectChat(containerId: string, refs: WorkRef[]): Promise<void> {
		const project = this.containerState?.byId(containerId);
		const tabs = this.chats.tabs(containerId);
		if (!tabs.loaded && !(await tabs.load())) return this.toast(tabs.error ?? "The project's chat could not be opened.", "error");
		const chatId = tabs.mineId ?? tabs.selectedId;
		if (!chatId) return this.toast("The project has no chat of yours yet.", "error");
		const chat = this.chats.controller(chatId, containerId);
		dropIntoChat(chat, refs, { kind: "project", id: containerId }, { blocks: new Set(project?.links ?? []) });
		const what = refs.length === 1 ? `“${refs[0]!.label}”` : `${refs.length} blocks`;
		this.toast(`${what} goes with your next message in ${project?.title ?? "the project"}'s chat`, "default", project ? { label: "Open chat", run: () => this.openContainer(project.id, project.slug) } : undefined);
	}

	/** The project whose chats are shown. */
	get chatProject(): ChatScope | null {
		return this.chatScope;
	}

	/**
	 * Something asked with no place of its own: there is no workspace chat, so a conversation is a project. It is made
	 * empty, the message starts it, and its page opens. Null when it could not be made (a toast says why).
	 */
	async askNewProject(text: string, options: { title?: string; repos?: { repoId: string; mode: "worktree" | "readonly" }[]; context?: SendContext; attachments?: string[]; send?: Record<string, unknown>; open?: boolean } = {}): Promise<ContainerDto | null> {
		const made = await this.containerState?.create({ instructions: "", title: (options.title ?? text.split("\n")[0] ?? "New project").slice(0, 80) || "New project", start: false, flow: "direct", blockIds: [], repos: options.repos ?? [], attachments: [] });
		if (!made) {
			this.toast(this.containerState?.error ?? "The project could not be made.", "error");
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
		if (options.attachments?.length) chat.attachments = options.attachments.map((path, i) => ({ id: `ask-${i}-${path}`, name: path.split("/").pop() ?? path, path }));
		const sent = await chat.send(text, { ...options.context, ...options.send });
		if (!sent) this.toast(chat.problem?.message ?? "The agent could not be asked.", "error");
		if (options.open !== false) this.openContainer(made.id, made.slug);
		return made;
	}

	/** The room the chat panel shows (see `roomOf`). `org` names the organization in the workspace room's band. */
	chatRoomOf(org: string | null = null): ChatRoom {
		const project = this.chatScope ? (this.containerState?.byId(this.chatScope.containerId) ?? null) : null;
		const canvas = this.chatCanvasId ? (this.sheet ?? null) : null;
		const log = this.chatScope ? null : this.blockLog;
		return roomOf({
			workspace: { name: this.workspace?.name ?? "Workspace", org },
			project: this.chatScope ? { id: this.chatScope.containerId, title: project?.title ?? this.chatScope.title, repos: project?.repos.filter((repo) => !repo.worktreeRemoved).length ?? 0, blocks: project?.links.length ?? 0 } : null,
			canvas: canvas && this.chatCanvasId ? { id: this.chatCanvasId, name: canvas.name || "Canvas" } : null,
			log: log ? { blockId: log.blockId, kind: log.kind, title: log.title } : null,
		});
	}

	/** The canvas whose own chats the panel shows: the open canvas page of the workspace (not a project's). Null elsewhere: the workspace chat. */
	get chatCanvasId(): string | null {
		return !this.chatScope && this.chatLocation?.page === "canvas" && this.sheetId && this.sheet?.kind === "canvas" ? this.sheetId : null;
	}

	/** The chat the sidebar shows, once the tabs know which. Its composer (draft, context, attachments) lives on the controller. */
	get chat(): ChatController | null {
		// A block's log, opened from the block, is shown in place of the workspace's chats until it is closed.
		const log = this.chatScope ? null : this.blockLog;
		if (log) return log.chatId ? this.chats.controller(log.chatId, null) : null;
		const tabs = this.chatTabs;
		if (!tabs.containerId && !tabs.canvasId) return null;
		const id = tabs.roomSelected;
		return id ? this.chats.controller(id, tabs.containerId) : null;
	}

	/**
	 * "Open its log" on a block an agent works on: the block's own chat (a workspace agent chat like any other, with
	 * its messages and tool calls) opens in the chat panel, titled with the block's name. The chat is fetched by
	 * `POST /v1/workspaces/{ws}/block-chats`, which answers the same chat every time: the log is there after a reload.
	 * `kind` is the block's type (`stat`, `prototype`): the chat's context line says "this stat".
	 */
	async openBlockLog(blockId: string, sheetId: string | null, title: string, kind = "stat"): Promise<void> {
		const same = this.blockLog?.blockId === blockId && (this.blockLog.sheetId ?? null) === (sheetId ?? null);
		this.blockLog = { blockId, sheetId, title, kind, chatId: same ? (this.blockLog?.chatId ?? null) : null, error: null };
		this.chatFocus = { kind, title };
		this.layout.setChat("open");
		try {
			const chat = await unwrap(api.POST("/v1/workspaces/{ws}/block-chats", { params: { path: { ws: this.#id } }, body: { blockId, sheetId, title: title.slice(0, 200) } }));
			if (this.#disposed || this.blockLog?.blockId !== blockId) return;
			// A chat already followed here is up to date (`adopt` then does nothing).
			this.chats.controller(chat.id, null).adopt(chat);
			this.blockLog = { ...this.blockLog, chatId: chat.id };
		} catch (err) {
			if (this.blockLog?.blockId === blockId) this.blockLog = { ...this.blockLog, error: errorText(err) };
		}
	}

	/**
	 * An investigation's tab is on screen: its own chat (bound to the tab) is the one the chat column shows, titled
	 * with the question. Leaving the tab gives the workspace's chats back (`closeBlockLog`).
	 */
	openInvestigationChat(sheetId: string, chatId: string | null, title: string): void {
		const blockId = `investigation:${sheetId}`;
		if (this.blockLog?.blockId === blockId && this.blockLog.chatId === chatId) return;
		this.blockLog = { blockId, sheetId, title, kind: "investigation", chatId, error: chatId ? null : "This project's chat is gone." };
		this.chatFocus = { kind: "investigation", title };
	}

	/**
	 * An action's page is on screen: the action's own chat (where its agent changes it, in the workspace's box) is the
	 * one the chat column shows. Leaving the page gives the workspace's chats back (`closeBlockLog`).
	 */
	openActionChat(actionId: string, chatId: string, title: string): void {
		if (this.blockLog?.blockId === actionId && this.blockLog.chatId === chatId) return;
		this.blockLog = { blockId: actionId, sheetId: null, title, kind: "action", chatId, error: null };
		this.chatFocus = { kind: "action", title };
		void this.chats.controller(chatId, null).load();
	}


	/** The log's tab was closed, or another chat was picked: the workspace's chats are back. The block keeps its chat. */
	closeBlockLog(): void {
		if (!this.blockLog) return;
		this.blockLog = null;
		this.chatFocus = null;
	}

	/**
	 * "Add", then "Stat": the form that asks for the database and the question, on the tab on screen. Away from the
	 * board it opens on the first board, once that is shown.
	 */
	addStat(at?: { x: number; y: number }): void {
		const canvas = this.#workspaceCanvas;
		if (canvas?.addStat) return canvas.addStat(at);
		this.onBoard("stat");
	}

	/** Does something on the first board (the repository picker, a new spec, the stat form) once it is on screen. */
	onBoard(what: "stat" | "spec" | "repo"): void {
		this.boardRequest = what;
		void goto(`/${this.orgSlug}/w/${this.workspace?.slug ?? this.slug}`);
	}

	/** "Hide this guide" on Quick start, and "Show the quick start" in the workspace menu. */
	async setQuickStartHidden(hidden: boolean): Promise<boolean> {
		try {
			this.#apply(await unwrap(api.PUT("/v1/workspaces/{ws}/quick-start", { params: { path: { ws: this.#id } }, body: { hidden } })));
			return true;
		} catch (err) {
			this.toast(errorText(err), "error");
			return false;
		}
	}

	/** The container page says which chats go with it; `null` brings the workspace's back. */
	setChatScope(scope: ChatScope | null): void {
		// A block's log belongs to the board: a project's page shows the project's chats.
		if (scope) this.closeBlockLog();
		if ((scope?.containerId ?? null) === (this.chatScope?.containerId ?? null) && scope?.title === this.chatScope?.title) return;
		// See the constructor: the tabs exist before anything derives from them.
		this.chats.tabs(scope?.containerId ?? null);
		this.chatScope = scope;
	}

	// ── The canvas host ─────────────────────────────────────────────────

	/** People on the workspace canvas, for cursors and selection outlines. */
	get canvasPeople(): CanvasPerson[] {
		return this.people.filter((person) => person.view === CANVAS_VIEW);
	}

	/** What `CanvasState` is built with. Getters read this session's state, so the canvas follows it. `container` is a slug, or null for the workspace canvas. */
	readonly #host = (session: WorkspaceSession, container: string | null, snapshot: () => CanvasSnapshot | null): CanvasHost => {
		const workspaceHistory = {
			get commits() {
				return session.history?.commits ?? [];
			},
			restore: async (sha: string) => {
				if (!session.history) throw new Error("The history is not loaded.");
				await session.history.revert(sha);
			},
		};
		return {
		get workspaceId() {
			return session.#id;
		},
		container,
		get docId() {
			return container ? docIds.container(session.#id, container) : docIds.sheet(session.#id, session.sheetId);
		},
		socket: hub,
		get readOnly() {
			return session.readOnly || session.lagging || (!container && session.sheetReadOnly);
		},
		// The sheets this person may open, for "Show on sheet…" and for drawing mirrors. A project's canvas has none.
		get sheets() {
			return container ? undefined : (session.sheets?.items ?? []).map((sheet) => ({ id: sheet.id, name: tabName(sheet), docId: sheet.docId, canEdit: sheet.role !== "viewer" }));
		},
		// A canvas keeps what is added to it in the workspace's library, and links it: every canvas is the whole workspace's.
		gathersInto: container
			? undefined
			: (docId: string) => {
					const id = parseDocId(docId)?.sheet;
					const sheet = id ? session.sheets?.byId(id) : undefined;
					return sheet?.kind === "canvas" ? docIds.workspace(session.#id) : null;
				},
		get showHidden() {
			return !container && session.showHidden;
		},
		setShowHidden: container ? undefined : (on: boolean) => (session.showHidden = on),
		openSheet: container
			? undefined
			: (sheetId: string | null, blockId?: string) => {
					if (blockId) session.showOnCanvasLater(blockId);
					session.openSheet(sheetId);
				},
		// The connection is lagging: the canvas says so (and is read-only, see above) until pings are healthy again.
		get lagging() {
			return session.lagging;
		},
		// The canvas goes read-only on this at once, and reads its document again (see `CanvasState`).
		get runnerOffline() {
			return session.workspace !== null && !session.runnerOnline;
		},
		get runnerOfflineSince() {
			return session.runnerOfflineSince;
		},
		get snapshot() {
			return snapshot();
		},
		get user() {
			return { id: session.user.id, name: session.user.name };
		},
		get people() {
			return container ? session.people.filter((person) => person.view === container) : session.canvasPeople;
		},
		sendPresence: (cursor, selection, drag) => {
			session.#presence = { cursor, selection, drag };
			session.#announce();
		},
		fileUrl: (path, from) => session.fileUrl(path, from ?? container),
		repoFile: (repo, path, line) => {
			const query = new URLSearchParams();
			const own = container ? session.containers.find((c) => c.slug === container)?.repos.find((r) => r.slug === repo && r.mode === "worktree" && !r.worktreeRemoved) : undefined;
			if (own) query.set("tab", "files");
			query.set("root", own ? repo : `repo:${repo}`);
			query.set("path", path);
			if (line) query.set("line", String(line));
			const base = own ? session.containerHref(container!) : `/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}/everything`;
			return { href: `${base}?${query}`, worktree: !!own };
		},
		upload: (file, onProgress) => uploadFile(session.#id, file, { container: container ?? undefined, onProgress }),
		toast: (text, tone, action) => session.toast(text, tone, action),
		createSpec: (blocks, flow) => {
			// "Start work" in the workspace (a prototype block's), and a prototype's "Write spec": the overview's composer, as
			// everywhere else, with the blocks in the context ("Write spec" starts with its spec first).
			const prototypes = blocks.length > 0 && blocks.every((block) => block.type === "prototype");
			if (!container && session.work && (flow === "direct" || (flow === "spec" && prototypes))) {
				session.work.start({ mode: "work", specFirst: flow === "spec", refs: blocks.filter(contextual).map((block) => blockRef(block, session.sheetId, session.titleOf(block))) });
				return;
			}
			session.createSpec(blocks, container, undefined, flow);
		},
		writeSpec: container ? undefined : (block, links, flow) => session.writeSpec(block, links, flow),
		// Stats are the workspace's: a project does not make them. A block's log opens in the workspace's chat panel.
		addStat: container ? undefined : (at) => session.addStat(at),
		// A prototype is started in the workspace, by the workspace agent in a chat of the block's own; a project's agent makes its own when asked in its chat.
		startPrototype: container ? undefined : (blockIds) => session.#workspaceCanvas?.startPrototype?.(blockIds),
		addPrototype: container ? undefined : (at) => session.#workspaceCanvas?.addPrototype?.(at),
		// Goals were removed: no Goal tile in the Add menu, and a goal block left on a canvas opens nothing.
		prototypeHref: container ? undefined : (blockId) => `/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}/prototypes/${encodeURIComponent(blockId)}`,
		askAgent: container ? (text, blockIds) => session.askProject(container, text, blockIds) : undefined,
		get agentWorking() {
			return container ? session.containers.find((c) => c.slug === container)?.agentState === "running" : undefined;
		},
		fileHref: (path, dir) => session.files.fileHref(container ? { scope: "container", container } : { scope: "workspace" }, path, dir),
		openBlockLog: container ? undefined : (blockId, sheetId, title, kind) => void session.openBlockLog(blockId, sheetId, title, kind),
		// "Add", then "Monitor", and "Draft monitors" on selected repositories: the drafting dialog, for the open tab.
		sidebarPins: container
			? undefined
			: {
					isPinned: (block) => session.pins.isPinned({ kind: "block", id: block.id }),
					toggle: (block) => session.pins.toggle({ kind: "block", id: block.id, label: block.title || "Untitled", blockType: block.type, sheetId: session.sheetId }),
				},
		addMonitor: container ? undefined : (_at, repoIds) => monitorUi.draftMonitors({ repoIds, sheetId: session.sheetId }),
		openContainer: (id, slug) => session.openContainer(id, slug),
		askAbout: (ids) => session.askAbout(ids),
		loadMembers: async () => {
			const share = await unwrap(api.GET("/v1/workspaces/{ws}/share", { params: { path: { ws: session.#id } } }));
			return share.members.filter((member) => member.role !== null).map((member) => ({ id: member.userId, name: member.name }));
		},
		// Blocks whose file waits for a decision between two versions get a CONFLICT badge.
		get conflicts() {
			return new Map([...(session.conflicts?.blocksOf(container) ?? new Map()).entries()].map(([blockId, conflict]) => [blockId, { id: conflict.id, path: conflict.path }]));
		},
		openConflict: (id) => session.openConflict(id),
		// The projects, open and closed, and what each links: the workspace canvas draws its "In N projects" and "Done in" labels from these.
		get projects() {
			const state = session.containerState;
			return [...(state?.items ?? []), ...(state?.closed ?? [])].map((item) => {
				const { state: done, label, prs, closed } = projectState(item);
				// For a spec block that mirrors the project: the tone of its status word, and whether its document can be opened yet.
				const tone = done === "done" ? ("ok" as const) : containerStatusInfo(item.status, { direct: item.flow === "direct", agentState: item.agentState }).tone;
				const openable = item.status !== "creating" || item.agentState === "running" || item.agentState === "awaiting_input";
				// Where its plan is, for the project strip of a prototype in it.
				const at = done === "done" ? null : planStep(projectPlan(item));
				return { id: item.id, slug: item.slug, title: item.title, links: item.links ?? [], state: done, statusLabel: label, prs, closed, tone, openable, ...(at ? { step: `step ${at.at} of ${at.of}` } : {}) };
			});
		},
		loadRepos: () => session.loadRepos(),
		addRepo: (id, options) => session.addRepo(id, options),
		// Only a board gives a repository back; a project's own canvas shows what the project was given.
		releaseRepo: container ? undefined : (id) => session.releaseRepo(id),
		get createRepo() {
			return session.createRepo ?? undefined;
		},
		connectRepos: () => session.connectRepos(),
		// The branch a repository is read at is chosen on the workspace canvas; a project works in worktrees of its own.
		loadBranches: container ? undefined : (id) => session.#repos().loadBranches(id),
		setBranch: container ? undefined : (id, branch) => session.#repos().setBranch(id, branch),
		// Projects start from a repository's pull requests and branches on the workspace canvas, where the repo block reads it.
		loadPulls: container ? undefined : (id) => session.#repos().loadPulls(id),
		projectFrom: container ? undefined : (block, source, intent) => session.projectFrom(block, source, intent),
		setRepoReadOnly: container ? undefined : (id, readOnly) => session.#repos().setReadOnly(id, readOnly),
		selectionChanged: (blocks) => session.setSelection(blocks),
		attach: (canvas) => session.files.attach(container, canvas),
		openFile: (path) => session.files.showFile(container ? { scope: "container", container } : { scope: "workspace" }, path),
		get monitorsHref() {
			return `/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}/monitors`;
		},
		linkToContainer: async (id, blockIds) => {
			const containers = session.containerState;
			if (!containers || !(await containers.link(id, blockIds, container ? null : session.sheetId))) throw new Error(containers?.error ?? "The blocks could not be linked.");
			// What the project links now, for the badges: read at once, not when the event about it arrives.
			await containers.refresh(id);
		},
		attachToProjectChat: (id, refs) => void session.attachToProjectChat(id, refs),
		unlinkFromContainer: async (id, blockId) => {
			const containers = session.containerState;
			if (!containers || !(await containers.unlink(id, blockId))) throw new Error(containers?.error ?? "The block could not be unlinked.");
			await containers.refresh(id);
		},
		chatLog: (id) => session.containerState?.chatLog(id) ?? null,
		report: (id, title) => session.reports.view(id, title),
		// A page's own title, description and picture for a link block. Whatever goes wrong, the block just stays as it is.
		linkPreview: async (url) => {
			try {
				return await unwrap(api.POST("/v1/workspaces/{ws}/link-preview", { params: { path: { ws: session.#id } }, body: { url } }));
			} catch {
				return null;
			}
		},
		// The workspace canvas's commits: Undo goes on into them once this session's own steps are older (`timeline.ts`).
		// Other sheets undo their own steps only: the history is the first sheet's.
		get savedHistory() {
			return container || session.sheetId ? undefined : workspaceHistory;
		},
		// "Take into workspace" on a project's own canvas: the runner writes those blocks into the workspace.
		takeIntoWorkspace: container
			? async (blockIds) => {
					const target = session.containerState?.bySlug(container);
					if (!target) throw new Error("The project is not open.");
					// The files of blocks made here move into the workspace with them (linked blocks' files are there already).
					const taken = await session.files.takeBlocks(container, target.id, blockIds);
					session.conflictsArrived(taken.conflicts);
				}
			: undefined,
		unlinkBlock: container
			? async (blockId) => {
					const containers = session.containerState;
					const target = containers?.bySlug(container);
					if (!containers || !target || !(await containers.unlink(target.id, blockId))) throw new Error(containers?.error ?? "The block could not be unlinked.");
				}
			: undefined,
		};
	};

	/** The host of the workspace canvas. The stored copy shown while the runner is offline is the first sheet's. */
	readonly canvasHost: CanvasHost = this.#host(this, null, () => (this.sheetId ? null : this.snapshot));

	/** The host of a container's canvas. `snapshot` supplies the last synced copy while the runner is offline. */
	containerHost(slug: string, snapshot: () => CanvasSnapshot | null = () => null): CanvasHost {
		return this.#host(this, slug, snapshot);
	}
}

const SESSION = Symbol("yard.workspace-session");

/** Called by the workspace layout. The getter returns the session of the workspace in the URL. */
export function provideSession(current: () => WorkspaceSession | null): void {
	setContext(SESSION, current);
}

/**
 * The session of the surrounding workspace layout. Pages are rendered once
 * its workspace is loaded and are recreated when the workspace changes, so
 * the value can be read once at component setup.
 */
export function useSession(): WorkspaceSession {
	const session = getContext<(() => WorkspaceSession | null) | undefined>(SESSION)?.();
	if (!session) throw new Error("useSession() must be called under the workspace layout");
	return session;
}

/**
 * The files of a worktree that conflict now: those of the merge half done in it (`git status`), or else what merging
 * its base would conflict on. Read when a resolve request is written, never from a list kept since.
 */
export async function conflictFilesNow(workspaceId: string, container: string, repo: string, inProgress: boolean): Promise<string[]> {
	const params = { path: { ws: workspaceId }, query: { scope: "worktree" as const, container, repo } };
	if (inProgress) return (await unwrap(api.GET("/v1/workspaces/{ws}/git/status", { params }))).conflicted;
	return (await unwrap(api.GET("/v1/workspaces/{ws}/git/conflicts", { params }))).files;
}
