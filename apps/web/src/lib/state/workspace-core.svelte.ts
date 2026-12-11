import type { ChatPlace } from "@yard/shared/contract";
import type { WorkDraft } from "#lib/workspace/work-draft.svelte.ts";
import type { NavBadge } from "#lib/workspace/mod-nav.ts";
import { blockTitle, contextual, type Block, type CanvasSnapshot } from "@yard/shared/canvas";
import { ReportReader } from "#lib/container/report-reader.svelte.ts";
import type { AgentAccountsState } from "./agent-accounts.svelte.ts";
import { goto } from "$app/navigation";
import { untrack } from "svelte";
import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import type { ContainerInfo, MountOptions, RepoOption } from "#lib/canvas/host.ts";
import { ChatRegistry, type ChatScope } from "#lib/chat/chat.svelte.ts";
import { workspaceFileUrl } from "#lib/chat/composer-attachments.svelte.ts";
import type { WorkRef } from "@yard/shared/ui";
import { ChatAttention } from "#lib/chat/attention.svelte.ts";
import { ConflictsState } from "#lib/conflicts/conflicts.svelte.ts";
import { BoardRepos } from "#lib/canvas/board-repos.ts";
import { createRepoHost, type RepoHost } from "#lib/code/repos-host.ts";
import { projectRequest, type ProjectIntent, type ProjectSource } from "#lib/canvas/repo-refs.ts";
import type { WorkspaceFiles } from "#lib/files/files.svelte.ts";
import { ConnectionHealth } from "#lib/realtime/health.svelte.ts";
import { hub } from "#lib/realtime/hub.ts";
import { coalesce, FALLBACK_POLL_MS } from "#lib/realtime/live.ts";
import { openConnectRepos } from "#lib/repos/connect.ts";
import type { ChatPin } from "#lib/workspace/chat-pin.ts";
import { GroupOrder, nextProject } from "#lib/workspace/project-groups.ts";
import { ContainersState } from "./containers.svelte.ts";
import { SheetsState } from "./sheets.svelte.ts";
import { BlockIndex } from "./block-index.svelte.ts";
import { HistoryState } from "./history.svelte.ts";
import { announceOfflineApplied } from "./offline-edits.ts";
import { WorkspaceLayout } from "./layout.svelte.ts";
import { errorText } from "#lib/format/nav.ts";
import { toasts, type ToastAction } from "./toasts.svelte.ts";
import { PinsState } from "./pins.svelte.ts";
import { monitorUi } from "#lib/monitors/ui.svelte.ts";
import { shareRequest } from "#lib/workspace/home.svelte.ts";
import { hotkeys, type Hotkey } from "#lib/hotkeys.svelte.ts";
import { conversationDock, type DockQuote } from "#lib/messages/dock.svelte.ts";
import { type InvestigationUi, investigationUi } from "#lib/workspace/investigation.svelte.ts";
import type { LibraryScreen } from "#lib/library/nav-props.svelte.ts";
import { sourcesOf, type WorkspaceSources } from "#lib/code/sources.svelte.ts";
import type { CanvasBinding, ContainerDto, ContainerFlow, OpenTab, PresentPerson, SessionUser, SpecRequest, WorkspaceDto } from "./workspace-types.ts";

type MountedRepo = { repoId: string; slug: string; title: string; branch: string };

/** This tab's cursor, selection and drag on the canvas, as presence sends them. */
export type Presence = { cursor: { x: number; y: number } | null; selection: string[]; drag: { ids: string[]; dx: number; dy: number } | null };

export const CANVAS_VIEW = "canvas";
/**
 * The row is read again when something it counts changes (projects, monitors, apps, the canvas: the quick start and
 * the sidebar's counts), but not more often than this.
 */
const REFRESH_GAP_MS = 15_000;

/** Workspaces this tab just created, by `org/slug`: their page starts from the row instead of fetching it again. */
const created = new Map<string, WorkspaceDto>();

/** Called by the workspaces list after creating one, right before it opens the workspace's page. */
export function handOver(orgSlug: string, workspace: WorkspaceDto): void {
	created.set(`${orgSlug}/${workspace.slug}`, workspace);
}

/**
 * The state, extension points and lifecycle of `WorkspaceSession` (`workspace.svelte.ts`), which adds the actions and
 * the canvas host. Only `WorkspaceSession` is ever constructed.
 */
export abstract class WorkspaceSessionCore {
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
	readonly chats = new ChatRegistry({ workspaceId: () => this.#id, user: () => this.user, sheetId: () => this.sheetId, place: () => (this.view === "home" && this.quickStart ? "quick-start" : undefined), location: () => this.chatLocation, stats: () => this.chatStats, fileUrl: workspaceFileUrl((path) => this.fileUrl(path)) });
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
	/** What each mod's nav row says beside it (`<mod>/<row>`: a count, or a few words), as the mod said it (`mod-nav.ts`). */
	navBadges = $state.raw<Record<string, NavBadge>>({});
	/** How many of the workspace's own apps run now (the layout follows them). */
	appsRunning = $state(0);
	/**
	 * A mod's row says this beside it now; null says nothing. Mods call it from their effects, so it reads the badges
	 * untracked and writes only a change: otherwise the write would run the calling effect again, without end.
	 */
	setNavBadge(key: string, badge: NavBadge | null): void {
		untrack(() => {
			const { [key]: was, ...rest } = this.navBadges;
			if (was?.count === badge?.count && was?.note === badge?.note && was?.tone === badge?.tone) return;
			this.navBadges = badge ? { ...rest, [key]: badge } : rest;
		});
	}
	/**
	 * Counts the entities of each row's `<mod>.<kind>` matching `where`, and says the count beside the row. The returned
	 * function drops counts that come back after it is called (the person moved on).
	 */
	countNavBadges(workspaceId: string, rows: readonly { key: string; kind: string; where?: string; caller?: string; tone?: NavBadge["tone"] }[]): () => void {
		let stale = false;
		for (const row of rows)
			// `caller`: a row's query reads as the mod, so a kind it may not read (no `read:`, or not allowed yet) counts nothing.
			api.GET("/v1/workspaces/{ws}/entities", { params: { path: { ws: workspaceId }, query: { kind: row.kind, ...(row.where ? { where: row.where } : {}), ...(row.caller ? { caller: row.caller } : {}), limit: 200 } } })
				.then((res) => {
					if (!stale && res.data) this.setNavBadge(row.key, res.data.entities.length ? { count: res.data.entities.length, ...(row.tone ? { tone: row.tone } : {}) } : null);
				})
				.catch(() => {});
		return () => (stale = true);
	}
	/** The Studio's clips, phrases, templates and videos, for `@` in chat (group "Studio"); empty with Studio off. */
	studioAssets = $state.raw<{ id: string; kind: string; title: string }[]>([]);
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
	/** Ping times of this workspace's connection (browser ↔ API ↔ runner), and whether it is lagging. The footer shows it. */
	readonly health = new ConnectionHealth(
		hub,
		() => this.#id,
		() => this.ready && this.runnerOnline,
	);

	/** Set once the row is known. Plain on purpose: the canvas must not reopen its document each time the row is re-read. */
	#id = "";
	#disposers: (() => void)[] = [];
	/** Reads the row again soon, at most every `REFRESH_GAP_MS`; set once the row is known. */
	#refreshSoon: () => void = () => {};
	/** Sockets in the last presence list, to notice someone arriving. */
	#sockets = new Set<string>();
	#greeting: ReturnType<typeof setTimeout> | null = null;
	#snapshotFor: string | null = null;
	protected boundCanvas = $state.raw<CanvasBinding | null>(null);
	#disposed = false;
	#presence: Presence = { cursor: null, selection: [], drag: null };

	constructor(
		readonly orgSlug: string,
		readonly slug: string,
		readonly user: SessionUser,
	) {
	}

	// Defined by `WorkspaceSession`, used here.
	abstract readonly files: WorkspaceFiles;
	abstract toast(text: string, tone?: "default" | "error", action?: ToastAction): void;
	abstract showAgentWork(): void;
	abstract fileUrl(path: string, container?: string | null): string;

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
		this.compose({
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
		this.compose({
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
		this.compose({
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
	protected compose(request: SpecRequest): void {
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
	loadRepos: () => Promise<RepoOption[]> = () => this.repoHost().loadRepos();
	/** Puts a repository in reach of a board: the workspace gets its copy. Waits for the clone unless told not to. */
	addRepo: (id: string, options?: MountOptions) => Promise<MountedRepo> = (id, options) => this.repoHost().addRepo(id, options);
	/** Gives the workspace's copy of a repository back once no board shows it (`lib/canvas/board-repos.ts`). */
	releaseRepo: (id: string) => ReturnType<RepoHost["releaseRepo"]> = (id) => this.repoHost().releaseRepo(id);
	readonly boardRepos = new BoardRepos({ release: (id) => this.releaseRepo(id), mount: (id) => this.repoHost().addRepo(id, { wait: false }) });
	/** Creates a repository on GitHub and mounts it. Null hides the option. */
	createRepo: ((name: string, options?: MountOptions) => Promise<MountedRepo>) | null = (name, options) => this.repoHost().createRepo(name, options);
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

	protected repoHost(): RepoHost {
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
		return this.boundCanvas?.titleOf(block) ?? this.blockIndex.titleOf(block.id) ?? blockTitle(block);
	}

	// ── Lifecycle ───────────────────────────────────────────────────────

	async init(): Promise<void> {
		const key = `${this.orgSlug}/${this.slug}`;
		const fresh = created.get(key);
		if (fresh) {
			// Just created here: show its setup right away; its status events move it on.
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
		if (this.#greeting) clearTimeout(this.#greeting);
		this.#greeting = null;
		this.boundCanvas = null;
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
		// The row too: after a reconnect, and on the first subscription while it is being set up (its status event may
		// have gone out before this tab subscribed).
		let acked = false;
		const ready = () => {
			this.#announce();
			if (this.containerState?.loaded) void this.loadContainers();
			if (acked || this.workspace?.status === "provisioning") void this.refresh();
			acked = true;
		};
		this.#disposers.push(hub.subscribe(`ws:${ws.id}`, (event) => this.#event(event.name, event.payload), { onReady: ready }));
		// Subscribed first, so the pongs say how this workspace's runner is doing.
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
		// What the row counts (the quick start's steps, projects, repositories, whether an agent works) moved with these.
		if ((name === "container.status" && !(payload as { tick?: boolean } | null)?.tick) || name === "canvas.dirty" || name === "monitor.changed" || name === "app.config" || name === "workspace.runners" || name === "repo.progress") this.#refreshSoon();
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

	#announce(): void {
		const id = this.workspace?.id;
		if (id) hub.sendPresence({ workspaceId: id, view: this.view, ...this.#presence });
	}

	// ── For WorkspaceSession: the private state its actions and canvas host reach ──

	/** The workspace's id, once the row is known (see `#id`). */
	protected get workspaceId(): string {
		return this.#id;
	}

	/** `dispose()` was called. */
	protected get disposed(): boolean {
		return this.#disposed;
	}

	/** Takes a fresh copy of the row (see `#apply`). */
	protected applyRow(ws: WorkspaceDto): void {
		this.#apply(ws);
	}

	/** Keeps this tab's presence on the canvas and announces it. */
	protected setPresence(presence: Presence): void {
		this.#presence = presence;
		this.#announce();
	}
}
