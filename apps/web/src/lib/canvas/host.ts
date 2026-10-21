import type { Block, CanvasSnapshot } from "@yard/shared/canvas";
import type { WorkRef } from "@yard/shared/ui";
import type { HubSocket } from "@yard/shared/realtime";
import type { CanvasState } from "./canvas.svelte.ts";
import type { ProjectIntent, ProjectSource } from "./repo-refs.ts";
import type { TimelineCommit } from "./timeline.ts";
import type { ReportView } from "#lib/container/report-reader.svelte.ts";

/** An open pull request as the repo block's window lists it. */
export interface RepoPullInfo {
	number: number;
	title: string;
	url: string;
	branch: string;
	base: string;
	author: string | null;
	draft: boolean;
	fork: boolean;
	mergeable: "mergeable" | "conflicting" | "unknown";
	checks: "success" | "failure" | "pending" | null;
	updatedAt: string;
}

/** A sheet of the workspace canvas this person may open. The first one (the workspace canvas itself) has no id. */
export interface CanvasSheet {
	id: string | null;
	name: string;
	/** Its document: `ws:<workspaceId>` or `sheet:<workspaceId>:<id>`. */
	docId: string;
	/** The person may change it (not a viewer there). */
	canEdit: boolean;
}

/** Someone else looking at the same canvas. */
export interface CanvasPerson {
	socketId: string;
	userId: string;
	name: string;
	cursor: { x: number; y: number } | null;
	selection: string[];
	/** Blocks they are dragging right now, by `dx`,`dy` from where they were; older servers leave it out. */
	drag?: { ids: string[]; dx: number; dy: number } | null;
}

/**
 * Everything the canvas needs from the page around it. The workspace page
 * implements this; the canvas never reaches for global state itself.
 * Properties are read reactively (implement them as getters over `$state`).
 */
export interface CanvasHost {
	readonly workspaceId: string;
	/** Container slug when this is a container's canvas; null for the workspace canvas. */
	readonly container: string | null;
	/** Collaborative document id: `ws:<workspaceId>`, `sheet:<workspaceId>:<id>` or `ctr:<workspaceId>:<slug>`. */
	readonly docId: string;
	/**
	 * The sheets of the workspace canvas this person may open, the first one first: "Show on sheet…" offers them, and a
	 * mirror is drawn from its source only when its sheet is among them. Absent on a project's canvas.
	 */
	readonly sheets?: readonly CanvasSheet[];
	/**
	 * The document of the workspace's library (`ws:<workspaceId>`) when the canvas `docId` gathers into it: notes,
	 * files and links added there are made in the workspace, and the canvas shows each as a link (a `mirror` block), so
	 * nothing added belongs to the canvas alone. For a canvas the whole workspace may open; null for a restricted one
	 * (its items would otherwise reach everyone) and the docs' own document. Absent on a project's canvas.
	 */
	gathersInto?(docId: string): string | null;
	/** Mirrors turned off on this sheet are drawn, faded ("Show hidden" in the toolbar). */
	readonly showHidden?: boolean;
	/** "Show hidden" was toggled. Absent: the toggle is not offered. */
	setShowHidden?(on: boolean): void;
	/** "Go to original" on a mirror: the sheet the source is on opens with that block in view. */
	openSheet?(sheetId: string | null, blockId?: string): void;
	readonly socket: HubSocket;
	/** View-only: the person is a viewer, or the runner is offline. */
	readonly readOnly: boolean;
	/**
	 * The connection to the server is judged to be lagging: what is typed may not be getting through. The canvas is
	 * read-only and says so exactly as it does for a runner that is offline. Absent means false.
	 */
	readonly lagging?: boolean;
	/**
	 * The open projects of this workspace and the workspace blocks each links (`Container.links`). The workspace
	 * canvas counts its `IN N PROJECTS` badges from it and offers "Link to project"; a chat log finds its project in it.
	 */
	readonly projects?: readonly CanvasProject[];
	/**
	 * Blocks whose file has an open conflict (two changes that could not be merged), by block id. They carry a
	 * `CONFLICT` badge; pressing it opens the conflict (`openConflict`). Absent means none.
	 */
	readonly conflicts?: ReadonlyMap<string, { id: string; path: string }>;
	/** Opens the review of one conflict. */
	openConflict?(id: string): void;
	/**
	 * The workspace's runner is offline: nothing can be saved. The canvas stops what is in progress, says so when an
	 * edit is tried, and reads its document again so nothing unsaved stays on screen. Absent means "not known": the
	 * canvas then only follows `readOnly`.
	 */
	readonly runnerOffline?: boolean;
	/** Since when the runner has been offline (ISO time), when that is known. */
	readonly runnerOfflineSince?: string | null;
	/** Set while the runner is offline: the last synced copy, shown instead of the live document. */
	readonly snapshot: CanvasSnapshot | null;
	readonly user: { id: string; name: string };
	/** The workspace's members, to tell who made blocks that only kept a first name. Absent: such blocks get no marker. */
	loadMembers?(): Promise<{ id: string; name: string }[]>;
	/** Other people on this canvas, for cursors and selection outlines. */
	readonly people: CanvasPerson[];
	/** Announce this person's cursor (canvas coordinates) and selection. Called at most ~10 times a second. */
	sendPresence(cursor: { x: number; y: number } | null, selection: string[], drag: { ids: string[]; dx: number; dy: number } | null): void;
	/** URL the browser can load a file of this canvas from (images, attachments). `container` reads it from that project instead (a slug). */
	fileUrl(path: string, container?: string): string;
	/**
	 * Where a file of a repository opens from this canvas: in a project with a worktree of `repo`, that worktree, else
	 * the workspace's read-only reference clone (`repos/<repo>`). `worktree` says which one it is.
	 */
	repoFile?(repo: string, path: string, line?: number): { href: string; worktree: boolean };
	/** Uploads a file into the workspace and resolves to its path there. */
	upload(file: File, onProgress?: (fraction: number) => void): Promise<{ path: string; size: number }>;
	/** `action` puts a button on the toast, e.g. "Undo". */
	toast(text: string, tone?: "default" | "error", action?: { label: string; run: () => void }): void;
	/**
	 * "Create spec →" was pressed with these blocks selected; with nothing selected `blocks` is empty, and the new project
	 * gets only the pinned blocks. `flow` is `direct` for "Work →": a project that skips the spec.
	 */
	createSpec(blocks: Block[], flow?: "spec" | "direct"): void;
	/**
	 * "Write spec" on a spec block (or "Start work" in its panel, `flow` `direct`): the host confirms the repositories
	 * and the model, then makes the project from the block (`POST /v1/workspaces/{ws}/containers` with `specBlockId`).
	 * `links` are the blocks the spec is about, for the confirmation to name. Absent: the block only says its state.
	 */
	writeSpec?(block: Block, links: Block[], flow?: "spec" | "direct"): void;
	/**
	 * "Prototype" on a selection: the workspace agent mocks the change from these blocks, and a prototype block
	 * appears connected to them. Absent: the selection bar has no "Prototype" button.
	 */
	startPrototype?(blockIds: string[]): void;
	/** "Add", then "Prototype": asks what to mock and the page it starts from. Absent: the Add menu has no Prototype tile. */
	addPrototype?(at?: { x: number; y: number }): void;
	/**
	 * "Add", then "Goal": the work composer opens in Goal mode with this canvas as context, and the goal set from it gets
	 * a block here (`goal-placement.svelte.ts`). Absent: the Add menu has no Goal tile.
	 */
	addGoal?(): void;
	/** Where a goal's page is (`/<org>/w/<workspace>/g/<goal>`), for a goal block's "Open the goal". Absent: not offered. */
	goalHref?(goalId: string): string;
	/** Where a prototype's page is (`/<org>/w/<workspace>/prototypes/<block>`), for a prototype linked onto a canvas. Absent: not offered. */
	prototypeHref?(blockId: string): string;
	/** "Add", then "Stat": asks for the database and the question. Absent: the Add menu has no Stat tile. */
	addStat?(at?: { x: number; y: number }): void;
	/**
	 * "Add", then "Monitor": the dialog that drafts monitors from repositories (or sets one up by hand). `repoIds`: the
	 * repositories to tick ("Draft monitors" on a selection of repository blocks). Absent: the Monitor tile only offers
	 * a flow, a cron monitor or an environment by hand.
	 */
	addMonitor?(at?: { x: number; y: number }, repoIds?: string[]): void;
	/** The sidebar's Pinned list (the person's own; not the blocks' agent-context `pinned` flag). Absent: no "Pin to the sidebar". */
	sidebarPins?: { isPinned(block: { id: string }): boolean; toggle(block: { id: string; type: string; title: string }): void };
	/**
	 * "Open its log" on a block an agent works on (a stat, a prototype): the block's own chat opens in the chat panel,
	 * titled with the block's name. `sheetId` is the tab the block is on (null: the first), `kind` the block's type
	 * (it picks the words of the chat's context line). Absent: the block does not offer its log.
	 */
	openBlockLog?(blockId: string, sheetId: string | null, title: string, kind?: string): void;
	/**
	 * A project's canvas: writes one message to the project's agent, in this person's chat of the project ("Refine" on
	 * a prototype the project made). Resolves to whether it was sent. Absent on a board, where a block has its own chat.
	 */
	askAgent?(text: string, contextBlockIds?: string[]): Promise<boolean>;
	/** A project's canvas: the project's agent is working right now. Absent means not known. */
	readonly agentWorking?: boolean;
	/** Where a file (or, `dir`, a folder) of this canvas's directory opens in the Files view. Absent: files are not linked. */
	fileHref?(path: string, dir?: boolean): string;
	/** A project was opened ("Open chat" on its chat log, "Open project" on a spec block). */
	openContainer(containerId: string, slug: string): void;
	/** "Ask the agent" on a block: start a chat message about it. */
	askAbout(blockIds: string[]): void;
	/** Repositories that can be added to this canvas (for the repository menu). */
	loadRepos(): Promise<RepoOption[]>;
	/**
	 * Mounts a repository in the workspace; resolves to what the repo block needs.
	 * It waits for the clone unless `wait` is false: then it resolves as soon as the
	 * runner has started cloning, and the repo block shows the progress.
	 */
	addRepo(id: string, options?: MountOptions): Promise<MountedRepoInfo>;
	/**
	 * The repository's last block left this board (`POST …/repos/{id}/release`): the workspace's copy goes too, unless
	 * another board still shows it or a project works in it. `message` names that project.
	 */
	releaseRepo?(id: string): Promise<{ released: boolean; kept: "in_use" | "on_canvas" | null; message: string | null }>;
	/** Creates a new repository on GitHub and mounts it. Absent when that is not possible. */
	createRepo?(name: string, options?: MountOptions): Promise<MountedRepoInfo>;
	/**
	 * Opens the page's "Connect a repository" dialog (GitHub App, account, connect or create), for an organization
	 * with nothing (or not the right thing) connected yet. Resolves when the dialog closes; the repository menu then
	 * lists again. Absent hides the option.
	 */
	connectRepos?(): Promise<void>;
	/**
	 * The branches of a mounted repository and the one that is checked out (`GET /v1/workspaces/{ws}/repos/{id}/branches`),
	 * read when the repo block is ready (its Branches count) and when "Branch it reads" opens; `details` gives each
	 * branch's last commit, newest first. Absent: the branch cannot be changed from the block.
	 */
	loadBranches?(repoId: string): Promise<{ branches: string[]; current: string; details?: { name: string; date: string; subject: string }[] }>;
	/**
	 * Has the runner check another branch out in the workspace's copy of a repository (`PUT …/repos/{id}/branch`);
	 * resolves once it is checked out, to the branch that is. New projects start from it. Rejects with a readable message.
	 */
	setBranch?(repoId: string, branch: string): Promise<{ branch: string }>;
	/**
	 * The open pull requests of a mounted repository (`GET /v1/workspaces/{ws}/repos/{id}/pulls`), for the repo block's
	 * "Pull requests" window. Absent: the block does not offer it.
	 */
	loadPulls?(repoId: string): Promise<RepoPullInfo[]>;
	/**
	 * "New project from this" on a pull request or branch of a repo block: the Create project dialog, with the repo
	 * block as context and the instructions and flow of the intent filled in.
	 */
	projectFrom?(block: Block, source: ProjectSource, intent: ProjectIntent): void;
	/**
	 * Marks a mounted repository read-only in the workspace (a reference: no worktree, no writes, no pushes), or allows
	 * edits again (`PUT …/repos/{id}/read-only`). Rejects with a readable message. Absent: not offered.
	 */
	setRepoReadOnly?(repoId: string, readOnly: boolean): Promise<void>;
	/** The selection changed (the chat uses it as context). */
	selectionChanged(blocks: Block[]): void;
	/**
	 * "Link to project ▸ <name>" on workspace blocks, or blocks dropped on a project's row in the sidebar. The host has
	 * them copied into the project and the link recorded (`POST /v1/containers/{id}/links`); it rejects with a readable message.
	 */
	linkToContainer?(containerId: string, blockIds: string[]): Promise<void>;
	/** Blocks let go with ⌥ on a block that stands for a project: attached to that project's chat for its next message, not linked. */
	attachToProjectChat?(containerId: string, refs: WorkRef[]): void;
	/**
	 * "Unlink from <name>" on a workspace block: the project lets go of its copy (`DELETE /v1/containers/{id}/links/{block}`),
	 * the block stays on the workspace canvas. Rejects with a readable message.
	 */
	unlinkFromContainer?(containerId: string, blockId: string): Promise<void>;
	/**
	 * A project's own canvas: "Take into workspace" on blocks of it. The host has the runner write them into the
	 * workspace (`POST /v1/containers/{id}/sync-back`): a block linked from the workspace updates its original, one
	 * made in the project becomes a workspace block with the same id, in a free place. Rejects with a readable
	 * message. Absent on the workspace canvas.
	 */
	takeIntoWorkspace?(blockIds: string[]): Promise<void>;
	/** "Unlink" on a block of a container canvas: the block leaves the container, its workspace original stays. Rejects with a readable message. */
	unlinkBlock?(blockId: string): Promise<void>;
	/**
	 * OPTIONAL ADDITION (files brief): a canvas was opened on this host. The page's file trees use it to put a
	 * file on the canvas that is on screen. The returned function is called when the canvas goes away.
	 */
	attach?(canvas: CanvasState): () => void;
	/** The drag type a row of a file tree carries. With `dropFile`, such a drag can be dropped on the canvas. */
	readonly fileDragType?: string;
	/** A file row was dropped at this point (canvas coordinates). `payload` is what the tree put on the drag. */
	dropFile?(payload: string, at: { x: number; y: number }): void;
	/** "Open in Files" on an image or file block: shows the file (a path under this canvas's directory) in the Files view. */
	openFile?(path: string): void;
	/** The workspace's Monitors view (`/<org>/w/<workspace>/monitors`): a monitor block opens what it stands for under it. */
	readonly monitorsHref?: string;
	/** What a chat-log block shows: the container's chat, also after the container is gone. Null while unknown. */
	chatLog?(containerId: string): { messages: number; last: { role: string; text: string }[]; deleted: boolean } | null;
	/** What a report block shows: the project's report as HTML, read again when the agent writes a new one. */
	report?(containerId: string, title: string): ReportView;
	/**
	 * What a web page says about itself, for a link block (`POST /v1/workspaces/{ws}/link-preview`: the page is read
	 * inside the workspace's box, never by the browser). Resolves to null when there is nothing to show: the page
	 * could not be read, the runner is away, the address is not one. It never rejects and never says anything to the
	 * person. When absent, link blocks keep what they were made with.
	 */
	linkPreview?(url: string): Promise<LinkPreviewInfo | null>;
	/**
	 * The canvas's saved history (git commits), so Undo and Redo go on past this session's own steps, in the order
	 * things happened (`timeline.ts`). Absent: Undo and Redo are this session's steps only.
	 */
	readonly savedHistory?: CanvasSavedHistory;
}

/** The commits of a canvas and the way back to one of them. */
export interface CanvasSavedHistory {
	/** Newest first. */
	readonly commits: readonly TimelineCommit[];
	/** Puts the canvas back to how it was at `sha`, as a new commit. Rejects with a readable message. */
	restore(sha: string): Promise<void>;
}

/** What a page says about itself. Every part can be missing. */
export interface LinkPreviewInfo {
	title: string | null;
	description: string | null;
	/** Absolute http(s) address of the page's preview picture. */
	image: string | null;
	/** The site's name, or its host. */
	site: string | null;
	/** Whether the page lets other sites show it in a frame; unknown when missing. */
	frameable?: boolean;
}

export interface RepoOption {
	id: string;
	/** `owner/name`. */
	label: string;
	/** One line about it: its description, or its visibility and default branch. */
	description: string;
	private?: boolean;
	/** The repository's own description on GitHub, when it has one. */
	about?: string;
	/** Default branch. */
	branch?: string;
}

/** What a repo block needs to know about a repository mounted in the workspace. */
export interface MountedRepoInfo {
	repoId: string;
	slug: string;
	/** `owner/name`. */
	title: string;
	branch: string;
}

export interface MountOptions {
	/** False: do not wait for the clone to finish. */
	wait?: boolean;
}

/** A project as the workspace canvas knows it. */
export interface CanvasProject {
	/** Container id. */
	id: string;
	slug: string;
	title: string;
	/** Ids of the workspace blocks linked into it. */
	links: readonly string[];
	/** `done` once it is closed, or every pull request of its worktrees is merged or closed (`projectState`). */
	state: "active" | "done";
	/** A short status for the badge's menu: "Working", "Draft", "PR #12 merged", "Closed". */
	statusLabel: string;
	/** Its worktrees' pull requests. */
	prs: readonly { url: string; number: number; state: "open" | "closed" | "merged" }[];
	/** Closed (archived, reopenable): its page is the archived one. */
	closed: boolean;
	/** Where its plan is while it is open: "step 3 of 5". Absent without a plan, or once it is done. */
	step?: string;
	/** The tone of `statusLabel`, for a spec block that shows it. Absent: neutral. */
	tone?: "ok" | "warn" | "danger" | "info" | "neutral";
	/** Its document can be opened (the runner has set it up). Absent: assumed so. A spec block reads the project's spec from it. */
	openable?: boolean;
}

/** Live facts about a project, for the lists that show one (the sidebar). */
export interface ContainerInfo {
	status: "creating" | "draft" | "ready" | "done";
	/** With the status it decides the label (`containerStatusInfo`). */
	agentState: "idle" | "running" | "awaiting_input" | "error" | "background";
	/** A done project with criteria still open (and not accepted) reads N/M · K OPEN. */
	criteria: { done: number; total: number; accepted: boolean };
	direct: boolean;
	agentText: string | null;
	/** A test of a run still going failed: the agent line takes the failing colour. */
	agentFailing: boolean;
	additions: number;
	deletions: number;
	worktrees: number;
	/** e.g. `spec.md · 2/3 criteria`. */
	specLine: string;
}
