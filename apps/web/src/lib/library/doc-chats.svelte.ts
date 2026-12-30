/**
 * The right column of a library: tabs for the chats on its docs, the work started from them (a project, a prototype).
 * A chat belongs to the doc it was started on: opening a doc brings up its chats,
 * a tab of another doc's chat says which doc, and the history lists every chat of the library by doc.
 */
import { untrack } from "svelte";
import { type AgentChoiceState, workspaceAgent } from "#lib/chat/agent-choice.svelte.ts";
import type { ChatController, ChatSummaryDto } from "#lib/chat/chat.svelte.ts";
import { Dictation } from "#lib/chat/dictation.svelte.ts";
import { api, unwrap } from "#lib/api.ts";
import { containerProgress } from "#lib/container/progress.ts";
import { errorText } from "#lib/format/nav.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { relativeTime } from "#lib/workspace/time.ts";
import type { LibraryState } from "./library.svelte.ts";

/** A tab of the right column. */
export type SideTab =
	/** A chat of the workspace agent, on a doc of this library (or on the library, no doc). */
	| { kind: "chat"; id: string }
	/** A project started from the composer (Work): its own chat, with its progress. `docId`: the doc open when its tab was opened. */
	| { kind: "project"; id: string; docId?: string | null }
	/** A prototype's own chat (Prototype, Refine). `docId`: the doc open when its tab was opened. */
	| { kind: "block"; id: string; chatId: string | null; docId?: string | null };

/** A tab saved before tabs kept their doc: which doc it belongs to is not known. */
export const UNKNOWN_DOC = "unknown";

export const tabKey = (tab: SideTab): string => `${tab.kind}:${tab.id}`;

/** The new chat a doc shows before anything is sent: no chat exists until the first message. */
export const NEW_CHAT = "new";

/** The id of a block's own chat (a prototype's): the API answers the same chat every time, made on the first ask. */
export async function blockChatId(ws: string, blockId: string, sheetId: string | null, title: string): Promise<string> {
	return (await unwrap(api.POST("/v1/workspaces/{ws}/block-chats", { params: { path: { ws } }, body: { blockId, sheetId, title: title.slice(0, 200) } }))).id;
}

const storage = {
	get(key: string): string | null {
		try {
			return localStorage.getItem(key);
		} catch {
			return null;
		}
	},
	set(key: string, value: string): void {
		try {
			localStorage.setItem(key, value);
		} catch {
			// Only the tabs this browser had open are lost.
		}
	},
};

export interface DocChatEntry {
	chat: ChatSummaryDto;
	docId: string | null;
	label: string;
	/** "5 messages · now", "Working 3/7 · started 4 min ago". */
	detail: string;
	/** "now", "working 3/7", "yesterday". */
	short: string;
	working: boolean;
	open: boolean;
	fresh: boolean;
}

export class DocChatsState {
	/** The tabs, in the order they were opened. */
	tabs = $state.raw<SideTab[]>([]);
	/** The tab shown: a key (`tabKey`), or `new` for a new chat on the open doc. */
	active = $state<string>(NEW_CHAT);
	historyOpen = $state(false);
	historyQuery = $state("");
	/** Chats whose turn was started from here and has not answered yet: their tab shows a spinner at once. */
	starting = $state.raw<ReadonlySet<string>>(new Set());
	busy = $state(false);
	/** Chats whose tab this person closed on this library: they stay in the history but no longer open by themselves. */
	dismissed = $state.raw<ReadonlySet<string>>(new Set());
	/** Which agent, model and effort messages from this library go to: the same pick as the workspace chat's. */
	readonly agent: AgentChoiceState;
	readonly dictation: Dictation;
	/** What is written in a new chat before it exists: it moves into the chat when the chat is made. */
	draft = $state("");
	#stop: () => void;
	/** A block's chat (a prototype's), found when its tab has none yet. */
	blockChatIds = $state.raw<Record<string, string>>({});
	/** The project tab's chat: the project's own (its first tab). */
	projectChats = $state.raw<Record<string, string>>({});
	/** The storage key the tabs were read from: they are saved under it. */
	#restored: string | null = null;
	/** The doc the chats were last shown for: undefined until the first. */
	#lastDoc: string | null | undefined = undefined;

	constructor(
		readonly session: WorkspaceSession,
		readonly library: LibraryState,
	) {
		const workspace = session.workspace!;
		this.agent = workspaceAgent(this.session);
		void this.agent.load();
		this.dictation = new Dictation(() => this.session.workspace?.orgId ?? null);
		this.#stop = $effect.root(() => {
			// The library's id may only be known once the libraries have loaded: what was saved is read under the real one.
			$effect(() => {
				const key = this.#key;
				untrack(() => this.#restore(key));
			});
			$effect(() => {
				const tabs = this.session.chatTabs;
				untrack(() => {
					if (!tabs.loaded) void tabs.load();
				});
			});
			$effect(() => {
				const tabs = this.tabs;
				untrack(() => this.#restored && storage.set(this.#restored, JSON.stringify(tabs)));
			});
			$effect(() => {
				const dismissed = this.dismissed;
				untrack(() => this.#restored && storage.set(`${this.#restored}:closed`, JSON.stringify([...dismissed])));
			});
			$effect(() => {
				const current = this.activeTab;
				if (current?.kind !== "block" || current.chatId || this.blockChatIds[current.id]) return;
				untrack(() => {
					const block = this.library.canvas.byId.get(current.id);
					void blockChatId(this.session.workspace!.id, current.id, this.session.sheetId, block ? this.library.titleOf(block) : "Prototype").then(
						(chatId) => (this.blockChatIds = { ...this.blockChatIds, [current.id]: chatId }),
						() => {},
					);
				});
			});
			$effect(() => {
				const current = this.activeTab;
				if (current?.kind !== "project" || this.projectChats[current.id]) return;
				untrack(() => {
					const tabs = this.session.chats.tabs(current.id);
					void tabs.load().then(() => {
						if (tabs.selectedId) this.projectChats = { ...this.projectChats, [current.id]: tabs.selectedId };
					});
				});
			});
			// Opening a doc brings up its chats: its newest chat is shown, or a new one when it has none.
			$effect(() => {
				const docId = this.library.docId;
				void this.session.chatTabs.loaded;
				untrack(() => this.#onDoc(docId));
			});
			// The tab shown is read: what arrives while it is shown counts as seen.
			$effect(() => {
				const tab = this.activeTab;
				const tabs = this.session.chatTabs;
				if (tab?.kind === "chat") {
					void tabs.chats;
					untrack(() => tabs.markSeen(tab.id));
				}
			});
		});
	}

	get #key(): string {
		return `yard:library-tabs:${this.session.user.id}:${this.library.host.homeId() ?? "workspace"}`;
	}

	/** Reads the tabs and the chats put away saved for this library. */
	#restore(key: string): void {
		if (this.#restored === key) return;
		this.#restored = key;
		const saved = storage.get(key);
		let tabs: SideTab[] = [];
		if (saved) {
			try {
				// Files used to open here as tabs: an old saved list may still have them.
				tabs = (JSON.parse(saved) as { kind: string }[]).filter((tab): tab is SideTab => tab.kind !== "file");
			} catch {
				// A broken entry: start with no tabs.
			}
		}
		// Tabs opened before the key was known (a prototype's own chat, work started here) are not lost to what was saved.
		const open = this.tabs.filter((tab) => !tabs.some((t) => tabKey(t) === tabKey(tab)));
		this.tabs = [...tabs, ...open];
		let dismissed = new Set<string>();
		const closed = storage.get(`${key}:closed`);
		if (closed) {
			try {
				dismissed = new Set((JSON.parse(closed) as unknown[]).filter((id): id is string => typeof id === "string"));
			} catch {
				// A broken entry: nothing is put away.
			}
		}
		this.dismissed = dismissed;
		// A chat shown before the library was known may not be one of its tabs: show the doc's chats again.
		if (!this.activeTab) this.#onDoc(this.library.docId);
	}

	/** The chat of the tab shown, and the project it is in. Null for a new chat, or while a tab's chat is being found. */
	get controller(): { chat: ChatController; container: string | null } | null {
		const tab = this.activeTab;
		if (!tab) return null;
		if (tab.kind === "chat") return { chat: this.session.chats.controller(tab.id, null), container: null };
		if (tab.kind === "block") {
			const id = tab.chatId ?? this.blockChatIds[tab.id];
			return id ? { chat: this.session.chats.controller(id, null), container: null } : null;
		}
		const id = this.projectChats[tab.id];
		return id ? { chat: this.session.chats.controller(id, tab.id), container: tab.id } : null;
	}

	/** A block's or a project's chat is being found: nothing can be written yet. */
	get waiting(): boolean {
		const tab = this.activeTab;
		return !!tab && tab.kind !== "chat" && !this.controller;
	}

	/** The chat a reply goes to: the one shown, or for a new chat one made now, with what was written moved into it. */
	async ensureChat(): Promise<ChatController | null> {
		const shown = this.controller;
		if (shown) return shown.chat;
		if (this.waiting) return null;
		const id = await this.create();
		if (!id) return null;
		const chat = this.session.chats.controller(id, null);
		chat.draft = this.draft;
		this.draft = "";
		return chat;
	}

	/** A tab as it reads: its words, its icon, what it is doing. */
	label(tab: SideTab): { text: string; icon: "message-square" | "loader" | "file" | "layout-grid" | "layers"; spin: boolean; badge?: string; dot: boolean } {
		if (tab.kind === "project") {
			const project = this.projectOf(tab.id);
			return { text: project?.title ?? "Project", icon: project?.working ? "loader" : "layers", spin: !!project?.working, badge: this.#badge(tab), dot: false };
		}
		if (tab.kind === "block") {
			const block = this.library.canvas.byId.get(tab.id);
			const chatId = tab.chatId ?? this.blockChatIds[tab.id];
			const working = (block?.type === "prototype" && !!this.library.canvas.prototypes.working(block)) || !!(chatId && this.session.chats.peek(chatId)?.running);
			return { text: block ? this.library.titleOf(block) : "Prototype", icon: working ? "loader" : block?.type === "spec" ? "file" : "layout-grid", spin: working, badge: this.#badge(tab), dot: false };
		}
		const chat = this.session.chatTabs.chats.find((c) => c.id === tab.id);
		if (!chat) return { text: "Chat", icon: "message-square", spin: false, dot: false };
		const entry = this.entry(chat);
		return { text: entry.label, icon: entry.working ? "loader" : "message-square", spin: entry.working, badge: this.#badge(tab), dot: entry.fresh && this.active !== tabKey(tab) };
	}

	/** The doc a tab's badge names when it is not on the open doc; "No doc" for a chat on none while a doc is open. */
	#badge(tab: SideTab): string | undefined {
		const docId = this.docOfTab(tab);
		if (docId === this.library.docId || docId === UNKNOWN_DOC) return undefined;
		if (docId) return this.library.docs.find((d) => d.id === docId)?.title || "Untitled";
		return tab.kind === "chat" && this.library.docId ? "No doc" : undefined;
	}

	dispose(): void {
		this.dictation.stop();
		this.#stop();
	}

	// ── Which chats are this library's ─────────────────────────────────────

	/**
	 * The document of docs a chat belongs with: the workspace's own (null), or the one kept apart that keeps its doc
	 * (`sheetId` of a doc's chat). An investigation's goes with its doc. Undefined for a chat of no docs (a canvas's).
	 */
	homeOf(chat: ChatSummaryDto): string | null | undefined {
		if (chat.scope === "canvas" || chat.scope === "project" || chat.scope === "prototype") return undefined;
		if (chat.scope === "investigation") return chat.docId ? (this.session.sheets?.homeOfDoc(chat.docId) ?? null) : undefined;
		return chat.sheetId ?? null;
	}

	/** Every chat of these docs, newest activity first. */
	get chats(): ChatSummaryDto[] {
		const home = this.library.host.homeId();
		return this.session.chatTabs.chats.filter((chat) => !chat.blockId && this.homeOf(chat) === home && (chat.messages > 0 || chat.status === "running")).sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
	}

	docOf(chat: ChatSummaryDto): string | null {
		const docId = chat.docId ?? null;
		return docId && this.library.docs.some((d) => d.id === docId) ? docId : null;
	}

	chatsOn(docId: string | null): ChatSummaryDto[] {
		return this.chats.filter((chat) => this.docOf(chat) === docId);
	}

	entry(chat: ChatSummaryDto): DocChatEntry {
		const working = chat.status === "running" || this.starting.has(chat.id);
		const live = this.session.chats.peek(chat.id)?.live;
		const todos = live?.todos ?? [];
		const done = todos.filter((t) => t.status === "completed").length;
		const progress = todos.length ? `${done}/${todos.length}` : "";
		const fresh = this.session.chatTabs.unread(chat.id) > 0;
		const age = relativeTime(chat.lastActivityAt);
		return {
			chat,
			docId: this.docOf(chat),
			label: chat.title || "New chat",
			detail: working ? `Working${progress ? ` ${progress}` : ""} · started ${relativeTime(chat.createdAt)}` : `${fresh ? `${this.session.chatTabs.unread(chat.id)} new answer${this.session.chatTabs.unread(chat.id) === 1 ? "" : "s"}` : `${chat.messages} message${chat.messages === 1 ? "" : "s"}`} · ${age}`,
			short: working ? `working${progress ? ` ${progress}` : ""}` : age === "just now" ? "now" : age,
			working,
			open: this.tabs.some((tab) => tab.kind === "chat" && tab.id === chat.id),
			fresh,
		};
	}

	/** "All chats by doc": the open doc first, then the library's other docs, then the chats on no doc. */
	get history(): { docId: string | null; title: string; current: boolean; entries: DocChatEntry[] }[] {
		const q = this.historyQuery.trim().toLowerCase();
		const match = (chat: ChatSummaryDto) => !q || (chat.title ?? "").toLowerCase().includes(q);
		const docs = [...this.library.docs].sort((a, b) => (a.id === this.library.docId ? -1 : b.id === this.library.docId ? 1 : a.position - b.position));
		const groups = docs.map((doc) => ({ docId: doc.id as string | null, title: doc.title || "Untitled", current: doc.id === this.library.docId, entries: this.chatsOn(doc.id).filter(match).map((chat) => this.entry(chat)) }));
		groups.push({ docId: null, title: "no doc", current: false, entries: this.chatsOn(null).filter(match).map((chat) => this.entry(chat)) });
		return groups.filter((group) => group.entries.length);
	}

	// ── Tabs ──────────────────────────────────────────────────────────────

	get activeTab(): SideTab | null {
		return this.tabs.find((tab) => tabKey(tab) === this.active) ?? null;
	}

	/**
	 * The doc a tab belongs to: a chat's own doc (null when it is on none, or on a doc not in this library), the doc a
	 * project or prototype tab was opened on, or `UNKNOWN_DOC` for one saved before tabs kept it. Undefined for a chat
	 * not in the list (yet).
	 */
	docOfTab(tab: SideTab): string | null | undefined {
		if (tab.kind === "chat") {
			const chat = this.session.chatTabs.chats.find((c) => c.id === tab.id);
			return chat ? this.docOf(chat) : undefined;
		}
		if (tab.docId === undefined) return UNKNOWN_DOC;
		return tab.docId && this.library.docs.some((d) => d.id === tab.docId) ? tab.docId : null;
	}

	/**
	 * The tab shown when it is not on the open doc: a chat, project or prototype of another doc (`title` is that doc's),
	 * or of no doc (`title` is null). The notice over the reply box says so. Null with no doc open, or while the open
	 * doc or the chat list is still loading.
	 */
	get detached(): { title: string | null } | null {
		const open = this.library.docId;
		const tab = this.activeTab;
		if (!open || !tab || !this.library.docs.some((d) => d.id === open)) return null;
		const docId = this.docOfTab(tab);
		if (docId === undefined || docId === open) return null;
		if (!docId || docId === UNKNOWN_DOC) return { title: null };
		return { title: this.library.docs.find((d) => d.id === docId)?.title || "Untitled" };
	}

	#onDoc(docId: string | null): void {
		const changed = this.#lastDoc !== undefined && this.#lastDoc !== docId;
		if (!this.session.chatTabs.loaded) {
			// Another doc opened before the chats are known: no chat of the doc left is shown meanwhile.
			if (changed) {
				this.#lastDoc = docId;
				this.active = NEW_CHAT;
			}
			return;
		}
		this.#lastDoc = docId;
		const tab = this.activeTab;
		// Already showing a tab of this doc: it stays. With no doc open, work shown (a prototype's page) stays too.
		if (tab && (this.docOfTab(tab) === docId || (docId === null && tab.kind !== "chat"))) return;
		const newest = this.#newestOn(docId);
		if (newest) this.show({ kind: "chat", id: newest.id });
		else this.active = NEW_CHAT;
	}

	/** The doc's newest chat whose tab this person has not closed. */
	#newestOn(docId: string | null): ChatSummaryDto | undefined {
		return this.chatsOn(docId).find((chat) => !this.dismissed.has(chat.id));
	}

	#dismiss(chatId: string, on: boolean): void {
		if (this.dismissed.has(chatId) === on) return;
		const next = new Set(this.dismissed);
		if (on) next.add(chatId);
		else next.delete(chatId);
		this.dismissed = next;
	}

	/**
	 * Shows a tab. A chat shown again (from the history, or by sending in it) is no longer put away. A project or
	 * prototype tab opened now belongs to the doc open; one opened before keeps its doc (one saved without it takes the open doc).
	 */
	show(tab: SideTab): void {
		if (tab.kind === "chat") this.#dismiss(tab.id, false);
		const key = tabKey(tab);
		const at = this.tabs.findIndex((t) => tabKey(t) === key);
		const docId = this.library.docId;
		if (at < 0) this.tabs = [...this.tabs, tab.kind === "chat" || tab.docId !== undefined ? tab : { ...tab, docId }];
		else {
			const open = this.tabs[at]!;
			if (open.kind !== "chat" && open.docId === undefined) this.tabs = this.tabs.map((t, i) => (i === at ? { ...open, docId } : t));
		}
		this.active = key;
		this.historyOpen = false;
	}

	close(key: string): void {
		const at = this.tabs.findIndex((tab) => tabKey(tab) === key);
		if (at < 0) return;
		const tab = this.tabs[at]!;
		// Closing a chat's tab only puts it away: it stays in the history and open on the server.
		if (tab.kind === "chat") this.#dismiss(tab.id, true);
		this.tabs = this.tabs.filter((t) => tabKey(t) !== key);
		if (this.active === key) {
			const beside = this.tabs[at] ?? this.tabs[at - 1];
			this.active = beside ? tabKey(beside) : NEW_CHAT;
		}
	}

	/** "+": a new chat on the open doc. It is made when its first message is sent. */
	newChat(): void {
		this.active = NEW_CHAT;
		this.historyOpen = false;
	}

	/** "<doc>'s chats" in the banner: the open doc's newest chat not put away, or a new one. */
	showDocChats(): void {
		const newest = this.#newestOn(this.library.docId);
		if (newest) this.show({ kind: "chat", id: newest.id });
		else this.newChat();
	}

	/** A chat of this person's own on the open doc, made now. */
	async create(title?: string): Promise<string | null> {
		if (this.busy) return null;
		this.busy = true;
		try {
			const ws = this.session.workspace!.id;
			const home = this.library.host.homeId();
			const body = { ...(this.library.docId ? { docId: this.library.docId, ...(home ? { sheetId: home } : {}) } : {}), ...(title ? { title: title.slice(0, 200) } : {}) };
			const chat = await unwrap((api.POST as unknown as (path: string, init: unknown) => Promise<unknown>)("/v1/workspaces/{ws}/chats", { params: { path: { ws }, query: {} }, body }) as never);
			this.session.chatTabs.add(chat as Parameters<WorkspaceSession["chatTabs"]["add"]>[0], false);
			const id = (chat as { id: string }).id;
			this.show({ kind: "chat", id });
			return id;
		} catch (err) {
			this.session.toast(errorText(err), "error");
			return null;
		} finally {
			this.busy = false;
		}
	}

	/**
	 * The chat a question goes to: the chat shown when it is on the open doc, else a new one on it (never a chat of
	 * another doc or of none). With `fresh` (Ask in the work composer, a conversation of its own) the chat shown is
	 * taken only while nothing is in it.
	 */
	async chatForAsk(fresh = false): Promise<string | null> {
		const tab = this.activeTab;
		if (tab?.kind === "chat") {
			const chat = this.session.chatTabs.chats.find((c) => c.id === tab.id);
			const empty = !!chat && chat.messages === 0 && chat.status !== "running" && !this.session.chats.peek(chat.id)?.queue.length;
			if (chat && this.docOf(chat) === this.library.docId && (!fresh || empty)) return tab.id;
		}
		return this.create();
	}

	markStarting(chatId: string, on: boolean): void {
		// Writing in a chat brings its tab back for good.
		if (on) this.#dismiss(chatId, false);
		const next = new Set(this.starting);
		if (on) next.add(chatId);
		else next.delete(chatId);
		this.starting = next;
	}

	/** What a project tab says: its title and progress; `made` once its directory is there (not while it is being created). */
	projectOf(containerId: string): { title: string; working: boolean; progress: string | null; slug: string; made: boolean } | null {
		const project = this.session.containers.find((c) => c.id === containerId);
		if (!project) return null;
		const progress = containerProgress(project);
		return { title: project.title, working: project.agentState === "running", progress: progress ? `${progress.done}/${progress.total}` : null, slug: project.slug, made: project.status !== "creating" };
	}
}
