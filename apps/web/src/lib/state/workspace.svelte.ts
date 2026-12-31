import { blockTitle, contextual, noteFilePath, type Block, type CanvasSnapshot } from "@yard/shared/canvas";
import { buildConflictPrompt } from "@yard/shared/chat";
import type { FeatureKey } from "@yard/shared/mod";
import { getContext, setContext } from "svelte";
import { goto } from "$app/navigation";
import { api, unwrap } from "#lib/api.ts";
import type { CanvasHost, CanvasPerson } from "#lib/canvas/host.ts";
import type { ChatController, ChatScope, ChatTabs } from "#lib/chat/chat.svelte.ts";
import { roomOf, type ChatRoom } from "#lib/chat/chat-room.ts";
import { dropIntoChat } from "#lib/chat/drop-context.ts";
import { sendContext, type SendContext } from "#lib/chat/send-context.ts";
import type { AgentChoice } from "#lib/chat/chat-model.ts";
import { WORKSPACE_CHAT, WorkspaceChats } from "#lib/workspace/workspace-chat.svelte.ts";
import type { WorkRef } from "@yard/shared/ui";
import { requestAgentTerminal } from "#lib/terminal/list.svelte.ts";
import { workspaceFileHref } from "#lib/uploads.ts";
import { WorkspaceFiles, type AddedFile, type AddToCanvasOptions, type FileRef } from "#lib/files/files.svelte.ts";
import { viewport } from "./viewport.svelte.ts";
import { errorText } from "#lib/format/nav.ts";
import { toasts, type ToastAction } from "./toasts.svelte.ts";
import { buildCanvasHost } from "./workspace-canvas-host.ts";
import { CANVAS_VIEW, WorkspaceSessionCore } from "./workspace-core.svelte.ts";
import type { CanvasBinding, CanvasEntry, ContainerDto, SpecSource, WorkspaceDto, WorkspacePatch } from "./workspace-types.ts";

export type { CanvasBinding, CanvasEntry, ContainerDto, SpecSource, WorkspaceDto, WorkspacePatch } from "./workspace-types.ts";
/** @public Importable from here as before the types moved to `workspace-types.ts`. */
export type { ContainerFlow, OpenTab, PresentPerson, SessionUser, SpecRequest } from "./workspace-types.ts";
export { handOver } from "./workspace-core.svelte.ts";

const NO_FEATURES: ReadonlySet<FeatureKey> = new Set();
const entries = (canvas: CanvasBinding): CanvasEntry[] => canvas.blocks().map((block) => ({ block, title: canvas.titleOf(block) }));
/** A note's first line of text, without its Markdown marks. */
const firstLine = (markdown: string): string =>
	(markdown.split("\n").find((line) => line.trim()) ?? "")
		.replace(/^[\s#>*\-]+|[*_`]/g, "")
		.trim();

/**
 * One open workspace: the row, its live status, who else is here, history,
 * the frame's layout and everything the canvas asks its host for. Created by
 * the workspace layout; `init()` starts it and `dispose()` ends it.
 */
export class WorkspaceSession extends WorkspaceSessionCore {
	/** What the file trees do with a file: put it on a canvas, copy or move it between a project and the workspace. */
	readonly files = new WorkspaceFiles(this);
	/** Yard's features whose mod is off here (plan 05), as the layout's mod loader last read them: what a composer leaves out. */
	featuresOff: () => ReadonlySet<FeatureKey> = () => NO_FEATURES;
	/** Who wants to know that a project was created from a chat's spec card (the chat's cards). */
	#specListeners = new Set<(source: SpecSource, container: ContainerDto) => void>();
	/** The blocks of the first sheet of the workspace canvas, as it last showed them: what the command palette finds from another view. */
	#canvasBlocks = $state.raw<CanvasEntry[] | null>(null);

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
		return this.view === CANVAS_VIEW ? this.boundCanvas : null;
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
		this.compose({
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
		if (this.disposed) return;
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
		return workspaceFileHref(this.workspace?.id ?? "", path, container);
	}

	/** Changes settings (owners only). Throws with a readable message when the API refuses. */
	async update(patch: WorkspacePatch): Promise<WorkspaceDto> {
		const ws = await unwrap(api.PATCH("/v1/workspaces/{ws}", { params: { path: { ws: this.workspace!.id } }, body: patch }));
		this.applyRow(ws);
		return ws;
	}

	async archive(): Promise<void> {
		const ws = await unwrap(api.POST("/v1/workspaces/{ws}/archive", { params: { path: { ws: this.workspace!.id } } }));
		this.applyRow(ws);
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
			this.applyRow(await unwrap(api.POST("/v1/workspaces/{ws}/reset-files", { params: { path: { ws: this.workspace.id } } })));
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
			this.applyRow(await unwrap(api.POST("/v1/workspaces/{ws}/retry", { params: { path: { ws: this.workspace.id } } })));
		} catch (err) {
			this.toast(errorText(err), "error");
		} finally {
			this.retrying = false;
		}
	}

	setView(view: string): void {
		if (this.view === view) return;
		this.view = view;
		this.setPresence({ cursor: null, selection: [], drag: null });
	}

	setSelection(blocks: Block[]): void {
		this.selection = blocks;
	}

	/** The canvas page registers itself so the frame can change the selection. Returns the release function. */
	bindCanvas(binding: CanvasBinding): () => void {
		this.boundCanvas = binding;
		// The page binds after saying which view it is: the first sheet of the workspace canvas, or not.
		const firstSheet = this.view === CANVAS_VIEW && this.sheetId === null;
		return () => {
			// Leaving the first sheet of the workspace canvas: what was on it stays findable from the other views.
			if (firstSheet) this.#canvasBlocks = entries(binding);
			if (this.boundCanvas !== binding) return;
			this.boundCanvas = null;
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
		if (this.boundCanvas) this.boundCanvas.select(rest.map((block) => block.id));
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
		requestAgentTerminal(this.workspaceId, terminalId, chatId, container);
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
	/** The chat a request about this project goes to, read at the moment its button is pressed (see `ChatTabs.ownShown`). */
	chatToAsk(containerId: string): string | null {
		const tabs = this.chats.tabs(containerId);
		return tabs.loaded ? tabs.ownShown : null;
	}

	/**
	 * "Resolve conflicts": the agent is asked in `chatId`, the chat that was shown when the button was pressed (from
	 * `chatToAsk`), not whichever tab is shown once the base has been fetched. Without one, this person's newest chat.
	 */
	async resolveWithAgent(containerId: string, repo: { slug: string; branch: string; base: string }, files: string[], inProgress: boolean, where?: { workspaceId: string; container: string }, chatId?: string | null): Promise<boolean> {
		const tabs = this.chats.tabs(containerId);
		if (!tabs.loaded) await tabs.load();
		const target = chatId && tabs.chats.some((chat) => chat.id === chatId) ? chatId : tabs.mineId;
		if (!target) {
			this.toast("Your chat in this project could not be opened.", "error");
			return false;
		}
		tabs.select(target);
		const chat = this.chats.controller(target, containerId);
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

	/** Puts `text` on this person's own chat's composer, opened at the right, to edit and send (Studio's ✦ Suggestions). */
	draftInChat(text: string): void {
		this.layout.setRightOpen(true);
		const tabs = this.chatTabs;
		void (tabs.loaded ? Promise.resolve(true) : tabs.load()).then(() => {
			if (!tabs.mineId) return;
			tabs.select(tabs.mineId);
			this.chats.controller(tabs.mineId, tabs.containerId).draft = text;
		});
	}

	/**
	 * "Ask in chat" from the request bar: there is no workspace chat, so typed text starts a project with the blocks as
	 * its context (and the files); without any, the blocks go in the context of the work to be said. Resolves to whether
	 * it was taken.
	 */
	async askInChat(refs: { id: string; title: string; sheetId: string | null }[], text: string, attachments: { name: string; path: string }[] = []): Promise<boolean> {
		this.layout.setRightOpen(true);
		this.layout.setChat("open");
		if (text) return !!(await this.askNewProject(text, { context: sendContext(refs.map((ref) => ({ kind: "block" as const, id: ref.id, label: ref.title, sheetId: ref.sheetId }))), attachments: attachments.map((file) => file.path) }));
		this.work?.gather(refs.map((ref) => ({ kind: "block" as const, id: ref.id, label: ref.title, sheetId: ref.sheetId })));
		return true;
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

	/** Everyone's chats of the open project. With none there is none: tabs of no place hold nothing. */
	get chatTabs(): ChatTabs {
		return this.chats.tabs(this.chatScope?.containerId ?? null);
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
	 * empty, the message starts it, and its page opens. A page whose questions start projects of its own agent (Studio)
	 * gives `instructions`, so that agent knows what it is. Null when it could not be made (a toast says why).
	 */
	async askNewProject(text: string, options: { title?: string; instructions?: string; repos?: { repoId: string; mode: "worktree" | "readonly" }[]; context?: SendContext; attachments?: string[]; send?: Record<string, unknown>; open?: boolean } = {}): Promise<ContainerDto | null> {
		const made = await this.containerState?.create({ instructions: options.instructions ?? "", title: (options.title ?? text.split("\n")[0] ?? "New project").slice(0, 80) || "New project", start: false, flow: "direct", blockIds: [], repos: options.repos ?? [], attachments: [] });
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
		const log = this.chatScope ? null : this.blockLog;
		return roomOf({
			workspace: { name: this.workspace?.name ?? "Workspace", org },
			project: this.chatScope ? { id: this.chatScope.containerId, title: project?.title ?? this.chatScope.title, repos: project?.repos.filter((repo) => !repo.worktreeRemoved).length ?? 0, blocks: project?.links.length ?? 0 } : null,
			log: log ? { blockId: log.blockId, kind: log.kind, title: log.title } : null,
			page: this.chatPin?.room ?? null,
		});
	}

	/** The chat the sidebar shows, once the tabs know which. Its composer (draft, context, attachments) lives on the controller. */
	get chat(): ChatController | null {
		// A block's log, opened from the block, is shown in place of the workspace's chats until it is closed.
		const log = this.chatScope ? null : this.blockLog;
		if (log) return log.chatId ? this.chats.controller(log.chatId, null) : null;
		const tabs = this.chatTabs;
		if (!tabs.containerId) return null;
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
			const chat = await unwrap(api.POST("/v1/workspaces/{ws}/block-chats", { params: { path: { ws: this.workspaceId } }, body: { blockId, sheetId, title: title.slice(0, 200) } }));
			if (this.disposed || this.blockLog?.blockId !== blockId) return;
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


	/**
	 * The workspace chat page is on screen with one of this person's workspace chats (`chatId`), or a new one (null: the
	 * page's composer makes it with the first message, `askInWorkspaceChat`).
	 */
	openWorkspaceChat(chatId: string | null, title = "New chat"): void {
		if (!chatId) return this.closeBlockLog();
		if (this.blockLog?.blockId === WORKSPACE_CHAT && this.blockLog.chatId === chatId && this.blockLog.title === title) return;
		this.blockLog = { blockId: WORKSPACE_CHAT, sheetId: null, title, kind: "chat", chatId, error: null };
		this.chatFocus = { kind: "chat", title };
		void this.chats.controller(chatId, null).load();
	}

	/**
	 * Asks in a new workspace chat (Ask mode is gone: what was asked goes here): the chat is made, named from the message,
	 * and the message starts it. Its id, or null (a toast says why).
	 */
	async askInWorkspaceChat(text: string, options: { context?: Partial<SendContext>; attachments?: string[]; choice?: AgentChoice } = {}): Promise<string | null> {
		const made = new WorkspaceChats(this.workspace!.id, () => null);
		const id = await made.create(text);
		if (!id) {
			this.toast(made.error ?? "The chat could not be made.", "error");
			return null;
		}
		const chat = this.chats.controller(id, null);
		if (options.attachments?.length) chat.attachments = options.attachments.map((path, i) => ({ id: `ask-${i}-${path}`, name: path.split("/").pop() ?? path, path }));
		const sent = await chat.send(text, { ...options.choice, ...options.context });
		if (!sent) this.toast(chat.problem?.message ?? "The agent could not be asked.", "error");
		return id;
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
			this.applyRow(await unwrap(api.PUT("/v1/workspaces/{ws}/quick-start", { params: { path: { ws: this.workspaceId } }, body: { hidden } })));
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

	/** What `CanvasState` is built with (`buildCanvasHost`), with the parts of this session it reaches that are not public. */
	readonly #host = (session: WorkspaceSession, container: string | null, snapshot: () => CanvasSnapshot | null): CanvasHost =>
		buildCanvasHost(
			session,
			{
				id: () => session.workspaceId,
				presence: (presence) => session.setPresence(presence),
				workspaceCanvas: () => session.#workspaceCanvas,
				repos: () => session.repoHost(),
			},
			container,
			snapshot,
		);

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
/**
 * The getter of the surrounding session, for a part drawn before the session is there (a mod's page under a project,
 * whose session `projectSession` starts with the page): it returns null until then, and null with no session around.
 */
export function sessionGetter(): () => WorkspaceSession | null {
	const current = getContext<(() => WorkspaceSession | null) | undefined>(SESSION);
	return () => current?.() ?? null;
}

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
