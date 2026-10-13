/**
 * The right column of a board: tabs for the chats on its docs, the work started from them (a project, a prototype)
 * and the files opened beside them. A chat belongs to the doc it was started on: opening a doc brings up its chats,
 * a tab of another doc's chat says which doc, and the history lists every chat of the board by doc.
 */
import { untrack } from "svelte";
import { AgentChoiceState } from "#lib/chat/agent-choice.svelte.ts";
import type { ChatSummaryDto } from "#lib/chat/chat.svelte.ts";
import { Dictation } from "#lib/chat/dictation.svelte.ts";
import { api, unwrap } from "#lib/api.ts";
import { containerProgress } from "#lib/container/progress.ts";
import { errorText } from "#lib/state/nav.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { relativeTime } from "#lib/workspace/time.ts";
import type { BoardState } from "./board.svelte.ts";

/** A tab of the right column. */
export type SideTab =
	/** A chat of the workspace agent, on a doc of this board (or on the board, no doc). */
	| { kind: "chat"; id: string }
	/** A project started from the composer (Work): its own chat, with its progress. */
	| { kind: "project"; id: string }
	/** A prototype's own chat (Prototype, Refine). */
	| { kind: "block"; id: string; chatId: string | null }
	/** A file opened from the side nav or a doc, beside the chats. */
	| { kind: "file"; id: string };

export const tabKey = (tab: SideTab): string => `${tab.kind}:${tab.id}`;

/** The new chat a doc shows before anything is sent: no chat exists until the first message. */
export const NEW_CHAT = "new";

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
	/** Which agent, model and effort messages from this board go to: the same pick as the workspace chat's. */
	readonly agent: AgentChoiceState;
	readonly dictation: Dictation;
	/** What is written in a new chat before it exists: it moves into the chat when the chat is made. */
	draft = $state("");
	#stop: () => void;

	constructor(
		readonly session: WorkspaceSession,
		readonly board: BoardState,
	) {
		const workspace = session.workspace!;
		this.agent = new AgentChoiceState(workspace.id, () => ({ provider: this.session.workspace?.defaultAgent ?? null, model: this.session.workspace?.defaultModel ?? null, effort: this.session.workspace?.defaultEffort ?? null }));
		void this.agent.load();
		this.dictation = new Dictation(() => this.session.workspace?.orgId ?? null);
		const saved = storage.get(this.#key);
		if (saved) {
			try {
				this.tabs = (JSON.parse(saved) as SideTab[]).filter((tab) => tab.kind !== "file");
			} catch {
				// A broken entry: start with no tabs.
			}
		}
		this.#stop = $effect.root(() => {
			$effect(() => {
				const tabs = this.session.chatTabs;
				untrack(() => {
					if (!tabs.loaded) void tabs.load();
				});
			});
			$effect(() => {
				const tabs = this.tabs;
				untrack(() => storage.set(this.#key, JSON.stringify(tabs.filter((tab) => tab.kind !== "file"))));
			});
			// Opening a doc brings up its chats: its newest chat is shown, or a new one when it has none.
			$effect(() => {
				const docId = this.board.docId;
				void this.session.chatTabs.loaded;
				untrack(() => this.#onDoc(docId));
			});
			// A file opened from the side nav or a doc becomes a tab and is shown.
			$effect(() => {
				const opened = this.board.opened;
				const shown = this.board.shown;
				untrack(() => {
					const files = opened.map((id) => ({ kind: "file" as const, id }));
					const others = this.tabs.filter((tab) => tab.kind !== "file");
					const next = [...others, ...files];
					if (next.length !== this.tabs.length || next.some((tab, i) => tabKey(tab) !== tabKey(this.tabs[i]!))) this.tabs = next;
					if (shown) this.active = `file:${shown}`;
				});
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
		return `yard:board-tabs:${this.session.user.id}:${this.board.host.boardId()}`;
	}

	dispose(): void {
		this.dictation.stop();
		this.#stop();
	}

	// ── Which chats are this board's ─────────────────────────────────────

	/** The board a chat is on: what the API says, or for an older chat the board of its tab. */
	boardOf(chat: ChatSummaryDto): string | undefined {
		return chat.boardId ?? this.session.sheets?.boardOf(chat.sheetId ?? null)?.id;
	}

	/** Every chat of this board, newest activity first. */
	get chats(): ChatSummaryDto[] {
		const boardId = this.board.host.boardId();
		return this.session.chatTabs.chats.filter((chat) => !chat.blockId && this.boardOf(chat) === boardId && (chat.messages > 0 || chat.status === "running")).sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
	}

	docOf(chat: ChatSummaryDto): string | null {
		const docId = chat.docId ?? null;
		return docId && this.board.docs.some((d) => d.id === docId) ? docId : null;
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

	/** "All chats by doc": the open doc first, then the board's other docs, then the chats on no doc. */
	get history(): { docId: string | null; title: string; current: boolean; entries: DocChatEntry[] }[] {
		const q = this.historyQuery.trim().toLowerCase();
		const match = (chat: ChatSummaryDto) => !q || (chat.title ?? "").toLowerCase().includes(q);
		const docs = [...this.board.docs].sort((a, b) => (a.id === this.board.docId ? -1 : b.id === this.board.docId ? 1 : a.position - b.position));
		const groups = docs.map((doc) => ({ docId: doc.id as string | null, title: doc.title || "Untitled", current: doc.id === this.board.docId, entries: this.chatsOn(doc.id).filter(match).map((chat) => this.entry(chat)) }));
		groups.push({ docId: null, title: "the board, no doc", current: false, entries: this.chatsOn(null).filter(match).map((chat) => this.entry(chat)) });
		return groups.filter((group) => group.entries.length);
	}

	// ── Tabs ──────────────────────────────────────────────────────────────

	get activeTab(): SideTab | null {
		return this.tabs.find((tab) => tabKey(tab) === this.active) ?? null;
	}

	/** The open tab's chat when it is on another doc than the one open: the banner names it. */
	get elsewhere(): { docId: string; title: string } | null {
		const tab = this.activeTab;
		if (tab?.kind !== "chat") return null;
		const chat = this.session.chatTabs.chats.find((c) => c.id === tab.id);
		const docId = chat ? this.docOf(chat) : null;
		if (!docId || docId === this.board.docId) return null;
		return { docId, title: this.board.docs.find((d) => d.id === docId)?.title || "Untitled" };
	}

	#onDoc(docId: string | null): void {
		if (!this.session.chatTabs.loaded) return;
		const mine = this.chatsOn(docId);
		const tab = this.activeTab;
		// Already showing one of this doc's chats, a file or work started here: it stays.
		if (tab && (tab.kind !== "chat" || mine.some((chat) => chat.id === tab.id))) return;
		const newest = mine[0];
		if (newest) this.show({ kind: "chat", id: newest.id });
		else this.active = NEW_CHAT;
	}

	show(tab: SideTab): void {
		if (!this.tabs.some((t) => tabKey(t) === tabKey(tab))) this.tabs = [...this.tabs, tab];
		this.active = tabKey(tab);
		if (tab.kind === "file") this.board.shown = tab.id;
		else this.board.shown = null;
		this.historyOpen = false;
	}

	close(key: string): void {
		const at = this.tabs.findIndex((tab) => tabKey(tab) === key);
		if (at < 0) return;
		const tab = this.tabs[at]!;
		if (tab.kind === "file") this.board.closeFile(tab.id);
		this.tabs = this.tabs.filter((t) => tabKey(t) !== key);
		if (this.active === key) {
			const beside = this.tabs[at] ?? this.tabs[at - 1];
			this.active = beside ? tabKey(beside) : NEW_CHAT;
			this.board.shown = beside?.kind === "file" ? beside.id : null;
		}
	}

	/** "+": a new chat on the open doc. It is made when its first message is sent. */
	newChat(): void {
		this.active = NEW_CHAT;
		this.board.shown = null;
		this.historyOpen = false;
	}

	/** "<doc>'s chats" in the banner: the open doc's newest chat, or a new one. */
	showDocChats(): void {
		const newest = this.chatsOn(this.board.docId)[0];
		if (newest) this.show({ kind: "chat", id: newest.id });
		else this.newChat();
	}

	/** A chat of this person's own on the open doc, made now. */
	async create(title?: string): Promise<string | null> {
		if (this.busy) return null;
		this.busy = true;
		try {
			const ws = this.session.workspace!.id;
			const body = { boardId: this.board.host.boardId(), ...(this.board.docId ? { docId: this.board.docId } : {}), ...(title ? { title: title.slice(0, 200) } : {}) };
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

	/** The chat a question from the composer goes to: the chat shown when it is on the open doc, else a new one. */
	async chatForAsk(): Promise<string | null> {
		const tab = this.activeTab;
		if (tab?.kind === "chat") {
			const chat = this.session.chatTabs.chats.find((c) => c.id === tab.id);
			if (chat && (this.docOf(chat) === this.board.docId || !this.elsewhere)) return tab.id;
		}
		return this.create();
	}

	markStarting(chatId: string, on: boolean): void {
		const next = new Set(this.starting);
		if (on) next.add(chatId);
		else next.delete(chatId);
		this.starting = next;
	}

	/** What a project tab says: its title and progress. */
	projectOf(containerId: string): { title: string; working: boolean; progress: string | null; slug: string } | null {
		const project = this.session.containers.find((c) => c.id === containerId);
		if (!project) return null;
		const progress = containerProgress(project);
		return { title: project.title, working: project.agentState === "running", progress: progress ? `${progress.done}/${progress.total}` : null, slug: project.slug };
	}
}
