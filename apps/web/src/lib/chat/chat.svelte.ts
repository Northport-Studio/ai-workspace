import { activityText, chatTitle, NOTE_ATTACHMENTS } from "@yard/shared/chat";
import type { ChatLimitsEvent } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { errorText } from "#lib/format/nav.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { ChatController } from "./chat-controller.svelte.ts";
import type { ChatDto, ChatHost, ChatStatus, ChatSummaryDto } from "./chat-model.ts";

export { NOTE_ATTACHMENTS, ChatController };
export type * from "./chat-model.ts";


/**
 * Everyone's chats in the workspace, or in one container: the tabs above the
 * chat. This person can have several of their own, each a conversation the
 * agent keeps apart; the others' are read, and writing into one starts a chat
 * of their own. Kept live by the workspace channel.
 */
export class ChatTabs {
	chats = $state.raw<ChatSummaryDto[]>([]);
	/** The chat shown. Null until the first load decides. */
	selectedId = $state<string | null>(null);
	/** This person's newest chat here. */
	mineId = $state<string | null>(null);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** A chat is being started, closed or cleared. */
	working = $state(false);
	/** How many messages of each chat this tab has shown: the rest are unread. A chat is counted from when it was first listed. */
	#seen = $state<Record<string, number>>({});
	#load: Promise<boolean> | null = null;
	/** Chats closed in this view: a list fetched before the close finished must not bring their tabs back. */
	#closed = new Set<string>();
	#disposed = false;

	constructor(
		private readonly host: ChatHost,
		private readonly registry: ChatRegistry,
		/** Null for the workspace's chats. */
		readonly containerId: string | null,
		/** A canvas (its sheet id): these are that canvas's own chats, which read it whole and nothing else. */
		readonly canvasId: string | null = null,
	) {}

	/** Own chats first (in the order they were started, so a new tab opens at their end), then everyone else's by who was active last. */
	get ordered(): ChatSummaryDto[] {
		const me = this.host.user().id;
		const mine = this.chats.filter((chat) => chat.owner?.id === me).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
		const others = this.chats.filter((chat) => chat.owner?.id !== me).sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
		return [...mine, ...others];
	}


	/** The chat the room shows: the one selected when it is the room's, else this person's own there, else the first. */
	get roomSelected(): string | null {
		const room = this.ordered;
		if (!this.loaded || room.some((chat) => chat.id === this.selectedId)) return this.selectedId;
		const me = this.host.user().id;
		return (room.find((chat) => chat.id === this.mineId) ?? room.find((chat) => chat.owner?.id === me) ?? room[0])?.id ?? null;
	}

	/** Messages in the room's chats not yet seen here: the sidebar's "Workspace chat · 2 new". */
	get roomUnread(): number {
		return this.ordered.reduce((sum, chat) => sum + (chat.id === this.selectedId ? 0 : this.unread(chat.id)), 0);
	}

	/**
	 * The agents at work here: how many chats run a turn, and the step the newest of them is on (or finished last),
	 * when this tab has followed its turn. For the workspace row in the left sidebar.
	 */
	get agents(): { running: number; activity: string | null } {
		const running = this.chats.filter((chat) => chat.status === "running").sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
		for (const chat of running) {
			const step = this.registry.peek(chat.id)?.live?.activity.findLast((entry) => !entry.parent);
			if (step) return { running: running.length, activity: activityText(step) };
		}
		return { running: running.length, activity: null };
	}

	/** Messages in a chat since it was last on screen here. */
	unread(chatId: string): number {
		const chat = this.chats.find((entry) => entry.id === chatId);
		const seen = this.#seen[chatId];
		return chat && seen !== undefined ? Math.max(0, chat.messages - seen) : 0;
	}

	/** The chat is on screen: what it holds now is read. */
	markSeen(chatId: string): void {
		const chat = this.chats.find((entry) => entry.id === chatId);
		if (chat && this.#seen[chatId] !== chat.messages) this.#seen = { ...this.#seen, [chatId]: chat.messages };
	}

	/** Chats listed for the first time start out read: only what arrives while they are not shown counts. */
	#know(chats: ChatSummaryDto[]): void {
		const unknown = chats.filter((chat) => this.#seen[chat.id] === undefined);
		if (unknown.length) this.#seen = { ...this.#seen, ...Object.fromEntries(unknown.map((chat) => [chat.id, chat.messages])) };
	}

	load(): Promise<boolean> {
		return this.#load ?? this.#start(this.#fetch());
	}

	/** Loads again once the fetch already running is done, so what it lists is the state after a change. */
	#reload(): Promise<boolean> {
		const running = this.#load;
		return this.#start(running ? running.then(() => this.#fetch()) : this.#fetch());
	}

	#start(fetch: Promise<boolean>): Promise<boolean> {
		const load = fetch.finally(() => {
			if (this.#load === load) this.#load = null;
		});
		this.#load = load;
		return load;
	}

	async #fetch(): Promise<boolean> {
		const ws = this.host.workspaceId();
		const query = this.containerId ? { container: this.containerId } : this.canvasId ? { canvas: this.canvasId } : {};
		try {
			const [list, mine] = await Promise.all([
				unwrap(api.GET("/v1/workspaces/{ws}/chats", { params: { path: { ws }, query } })),
				// The workspace itself has no chat of its own any more: only a project or a canvas has one of this person's.
				this.containerId || this.canvasId ? unwrap(api.GET("/v1/workspaces/{ws}/chat", { params: { path: { ws }, query } })) : null,
			]);
			if (this.#disposed) return false;
			const known = new Map(list.chats.filter((chat) => !chat.blockId && !this.#closed.has(chat.id)).map((chat) => [chat.id, chat]));
			if (!mine) {
				this.mineId = null;
			} else if (this.#closed.has(mine.id)) {
				// Fetched before the close finished: this person's chat is their newest one still open.
				const me = this.host.user().id;
				this.mineId = [...known.values()].filter((chat) => chat.owner?.id === me).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.id ?? null;
			} else {
				this.registry.controller(mine.id, this.containerId).adopt(mine);
				this.mineId = mine.id;
				if (!known.has(mine.id)) known.set(mine.id, summaryOf(mine));
			}
			this.chats = [...known.values()];
			this.#know(this.chats);
			if (!this.selectedId || !known.has(this.selectedId)) this.selectedId = this.#preferred();
			this.error = null;
			return true;
		} catch (err) {
			if (!this.#disposed) this.error = errorText(err);
			return false;
		} finally {
			this.loaded = true;
		}
	}

	/**
	 * What opens first: this person's own chat, in the workspace always, and
	 * in a project when it has something in it. Otherwise the project chat
	 * that was active last (so a project someone else set up shows its spec
	 * being drafted), and their own empty one when there is none.
	 */
	#preferred(): string | null {
		const me = this.host.user().id;
		const mine = this.chats.find((chat) => chat.id === this.mineId);
		if (!this.containerId || (mine && (mine.messages > 0 || mine.status === "running"))) return this.mineId;
		const active = this.chats.filter((chat) => chat.owner?.id !== me && (chat.messages > 0 || chat.status === "running")).sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt))[0];
		return active?.id ?? this.mineId;
	}

	select(chatId: string): void {
		if (this.chats.some((chat) => chat.id === chatId)) this.selectedId = chatId;
	}

	/** A chat of this person's own was started from another: it joins the tabs and is shown. */
	add(chat: ChatDto, show = true): void {
		this.registry.controller(chat.id, this.containerId).adopt(chat);
		// The socket may have listed it already, with when it was made.
		const known = this.chats.find((entry) => entry.id === chat.id);
		this.#upsert({ ...summaryOf(chat), ...(known ? { createdAt: known.createdAt } : {}) });
		this.mineId = chat.id;
		if (show) this.selectedId = chat.id;
	}

	/** "New chat": another conversation of this person's own, in a new tab. The agent there knows nothing of the others. */
	async create(): Promise<boolean> {
		if (this.working) return false;
		this.working = true;
		try {
			const ws = this.host.workspaceId();
			this.add(await unwrap(api.POST("/v1/workspaces/{ws}/chats", { params: { path: { ws }, query: this.containerId ? { container: this.containerId } : this.canvasId ? { canvas: this.canvasId } : {} } })));
			return true;
		} catch (err) {
			toasts.show(errorText(err), "error");
			return false;
		} finally {
			this.working = false;
		}
	}

	/**
	 * A chat of this person's own with nothing in it, shown: where a request that is a piece of work of its own starts
	 * ("Set up apps", "Draft monitors"), so it does not land in the middle of another conversation. Their empty chat
	 * when they have one, else a new tab. Null when none could be opened.
	 */
	async fresh(): Promise<string | null> {
		if (!this.loaded) await this.load();
		const mine = this.chats.find((chat) => chat.id === this.mineId);
		if (mine && mine.messages === 0 && mine.status !== "running" && !this.registry.peek(mine.id)?.queue.length) {
			this.selectedId = mine.id;
			return mine.id;
		}
		if (!this.mineId || !(await this.create())) return null;
		return this.mineId;
	}

	/** Closes one of this person's own chats: its tab goes away. With none left, an empty one takes its place. */
	async close(chatId: string): Promise<boolean> {
		if (this.working) return false;
		this.working = true;
		this.#closed.add(chatId);
		try {
			await unwrap(api.DELETE("/v1/chats/{id}", { params: { path: { id: chatId } } }));
			this.#remove(chatId);
			return true;
		} catch (err) {
			this.#closed.delete(chatId);
			toasts.show(errorText(err), "error");
			return false;
		} finally {
			this.working = false;
		}
	}

	/** Clears a conversation: an empty chat takes its tab, and the agent starts fresh there. */
	async clear(chatId: string): Promise<string | false> {
		if (this.working) return false;
		this.working = true;
		// Asked now: the socket may take the old tab away before the request returns.
		const shown = this.selectedId === chatId;
		try {
			const fresh = await unwrap(api.POST("/v1/chats/{id}/clear", { params: { path: { id: chatId } } }));
			this.#closed.add(chatId);
			this.add(fresh, shown);
			this.#remove(chatId);
			return fresh.id;
		} catch (err) {
			toasts.show(errorText(err), "error");
			return false;
		} finally {
			this.working = false;
		}
	}

	/** A chat was closed (here or by its owner elsewhere): its tab goes, and the one beside it is shown. */
	#remove(chatId: string): void {
		const order = this.ordered;
		const at = order.findIndex((chat) => chat.id === chatId);
		if (at < 0) return;
		const me = this.host.user().id;
		this.chats = this.chats.filter((chat) => chat.id !== chatId);
		this.registry.forget(chatId);
		const own = this.chats.filter((chat) => chat.owner?.id === me).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
		if (this.mineId === chatId) this.mineId = own[0]?.id ?? null;
		if (this.selectedId === chatId) {
			// The tab beside it, staying among this person's own when it was one of theirs.
			const mine = order[at]!.owner?.id === me;
			const beside = [order[at + 1], order[at - 1]].find((chat) => chat && (!mine || chat.owner?.id === me));
			this.selectedId = beside?.id ?? this.mineId ?? (mine ? null : this.#preferred());
		}
		// Everyone has a chat of their own to write in: the server makes the next one, and it is shown where the closed one was.
		if (!this.mineId) {
			const shown = this.selectedId === null;
			void this.#reload().then(() => {
				if (shown && this.mineId) this.selectedId = this.mineId;
			});
		}
	}

	#upsert(summary: ChatSummaryDto): void {
		if (this.#closed.has(summary.id)) return;
		// A chat someone else started with messages in it: those are new to this person.
		if (this.#seen[summary.id] === undefined) this.#seen = { ...this.#seen, [summary.id]: summary.owner?.id === this.host.user().id ? summary.messages : 0 };
		const at = this.chats.findIndex((chat) => chat.id === summary.id);
		this.chats = at < 0 ? [...this.chats, summary] : this.chats.map((chat, i) => (i === at ? summary : chat));
	}

	#patch(chatId: string, change: Partial<ChatSummaryDto>): boolean {
		const at = this.chats.findIndex((chat) => chat.id === chatId);
		if (at < 0) return false;
		this.chats = this.chats.map((chat, i) => (i === at ? { ...chat, ...change } : chat));
		return true;
	}

	/**
	 * Takes a `chat.*` notice from the workspace channel. It carries no text (a chat may be on a tab someone else may
	 * not open): a title that is not known yet is read with the list, which only holds the chats this person may open.
	 */
	event(name: string, payload: unknown): void {
		if (this.#disposed || !this.loaded) return;
		const p = payload as { chatId?: string; id?: string; containerId?: string | null; status?: ChatStatus; createdAt?: string };
		// A block's own chat (a stat's, a prototype's) is not a tab: it opens from its block ("Open its log").
		if ((payload as { blockId?: string | null }).blockId) return;
		if (name === "chat.created") {
			const notice = payload as ChatSummaryDto;
			if ((notice.containerId ?? null) !== this.containerId) return;
			const known = this.chats.find((chat) => chat.id === notice.id);
			const summary = known && notice.title === null ? { ...notice, title: known.title, blockTitle: known.blockTitle } : notice;
			// A canvas's chats are tabs of that canvas only; the workspace's tabs never show them.
			if (!this.containerId && (this.canvasId ? summary.scope !== "canvas" || summary.scopeId !== this.canvasId : summary.scope === "canvas")) return;
			// An empty chat of someone else's is not a tab until they write in it.
			const mine = summary.owner?.id === this.host.user().id;
			if (mine || summary.messages > 0) {
				this.#upsert(summary);
				if (summary.title === null && summary.messages > 0) void this.#reload();
			}
			// Started in another window: it is the one this person's next work goes to here too.
			if (mine) this.mineId = this.chats.filter((chat) => chat.owner?.id === summary.owner?.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.id ?? summary.id;
			return;
		}
		if (!p.chatId) return;
		if (name === "chat.closed") {
			this.#closed.add(p.chatId);
			this.#remove(p.chatId);
			return;
		}
		if (name === "chat.status" && p.status) {
			if (!this.#patch(p.chatId, { status: p.status }) && (p.containerId ?? null) === this.containerId && p.status === "running") void this.load();
			// This person's own agent started (they pressed Work, or created the project): show it.
			else if (p.status === "running" && p.chatId === this.mineId && this.selectedId !== this.mineId && this.#startedHere) {
				this.#startedHere = false;
				this.selectedId = this.mineId;
			}
		} else if (name === "chat.message") {
			const message = payload as { chatId: string; seq: number; role: string; createdAt: string };
			const known = this.chats.find((chat) => chat.id === message.chatId);
			// A chat that is not a tab yet becomes one when its turn starts (`chat.status` says where it is).
			if (known) this.#patch(message.chatId, { messages: Math.max(known.messages, message.seq), lastActivityAt: message.createdAt });
			// Its first message names the tab: the notice has no text, the list has the title.
			if (known && known.title === null && message.role === "user") void this.#reload();
		}
	}

	#startedHere = false;

	/** This person is about to set their own agent to work here: when it starts, their chat is shown. */
	expectOwnStart(): void {
		this.#startedHere = true;
		if (this.mineId && this.selectedId !== this.mineId) this.selectedId = this.mineId;
	}

	dispose(): void {
		this.#disposed = true;
	}
}

function summaryOf(chat: ChatDto): ChatSummaryDto {
	const last = chat.messages[chat.messages.length - 1];
	const first = chat.hasMore ? undefined : chat.messages.find((message) => message.role === "user");
	return {
		id: chat.id,
		workspaceId: chat.workspaceId,
		containerId: chat.containerId,
		owner: chat.owner,
		forkedFrom: chat.forkedFrom,
		docId: chat.docId,
		scope: chat.scope,
		scopeId: chat.scopeId,
		blockId: chat.blockId,
		sheetId: chat.sheetId,
		blockTitle: chat.blockTitle,
		title: chat.blockId ? chat.blockTitle : first ? chatTitle(first.text) : null,
		status: chat.status,
		messages: last?.seq ?? 0,
		lastActivityAt: last?.createdAt ?? new Date().toISOString(),
		createdAt: last?.createdAt ?? new Date().toISOString(),
	};
}

/**
 * The chats of one open workspace, one controller per chat, so each keeps its
 * composer while another is shown, and one set of tabs per place (the
 * workspace, each container). Owns the subscription that feeds them.
 */
export class ChatRegistry {
	#chats = new Map<string, ChatController>();
	/** Each controller's own channel, `chat:<id>`: its messages, the reply as it comes, its queue. */
	#chatOffs = new Map<string, () => void>();
	#tabs = new Map<string, ChatTabs>();
	#off: (() => void) | null = null;
	/** The person's own channel: their agent account's plan limits. */
	#offUser: (() => void) | null = null;
	/** The subscription has been confirmed once; later confirmations are reconnects. */
	#joined = false;
	#disposed = false;
	readonly #host: ChatHost;

	constructor(host: ChatHost) {
		// A new chat of this person's own, started from another: it opens beside the one it came from, in that chat's room (a project's or a canvas's).
		this.#host = {
			...host,
			forked: (chat) => {
				const from = chat.forkedFrom?.chatId;
				const beside = from ? [...this.#tabs.values()].find((tabs) => tabs.chats.some((entry) => entry.id === from)) : undefined;
				(beside ?? this.tabs(chat.containerId)).add(chat);
			},
		};
	}

	/** The tabs of the workspace's chats (`null`), a container's, or (`canvasId`) one canvas's own chats. */
	tabs(containerId: string | null, canvasId: string | null = null): ChatTabs {
		const key = containerId ?? (canvasId ? `canvas:${canvasId}` : "");
		let tabs = this.#tabs.get(key);
		if (!tabs) {
			tabs = new ChatTabs(this.#host, this, containerId, containerId ? null : canvasId);
			this.#tabs.set(key, tabs);
		}
		this.#listen();
		return tabs;
	}

	/** The controller of one chat. */
	controller(chatId: string, containerId: string | null): ChatController {
		let chat = this.#chats.get(chatId);
		if (!chat) {
			chat = new ChatController(this.#host, chatId, containerId);
			this.#chats.set(chatId, chat);
		}
		this.#listen();
		this.#follow(chatId, chat);
		return chat;
	}

	/** Subscribes a controller to its chat's channel; after a reconnect it reads the chat again (the reply so far included). */
	#follow(chatId: string, chat: ChatController): void {
		if (this.#disposed || this.#chatOffs.has(chatId)) return;
		let joined = false;
		const off = hub.subscribe(`chat:${chatId}`, (event) => chat.event(event.name, event.payload), {
			onReady: () => {
				if (joined && chat.loaded) void chat.load();
				joined = true;
			},
		});
		this.#chatOffs.set(chatId, off);
	}

	/** The controller of one chat if something made it already; never makes one. */
	peek(chatId: string): ChatController | undefined {
		return this.#chats.get(chatId);
	}

	/** A chat was closed: nothing shows it any more. */
	forget(chatId: string): void {
		this.#chats.get(chatId)?.dispose();
		this.#chats.delete(chatId);
		this.#chatOffs.get(chatId)?.();
		this.#chatOffs.delete(chatId);
	}

	#listen(): void {
		const workspaceId = this.#host.workspaceId();
		if (this.#off || this.#disposed || !workspaceId) return;
		const userId = this.#host.user().id;
		if (userId)
			this.#offUser = hub.subscribe(`user:${userId}`, (event) => {
				if (event.name !== "agent.limits") return;
				const payload = event.payload as ChatLimitsEvent;
				this.#chats.get(payload.chatId)?.limitsChanged(payload);
			});
		this.#off = hub.subscribe(
			`ws:${workspaceId}`,
			(event) => {
				// Notices only (no text): the tabs follow them; each open chat hears its own channel (`#follow`).
				if (!event.name.startsWith("chat.")) return;
				for (const tabs of this.#tabs.values()) tabs.event(event.name, event.payload);
			},
			{
				onReady: () => {
					// After a reconnect: whatever was missed is in a fresh copy.
					if (this.#joined) {
						for (const tabs of this.#tabs.values()) if (tabs.loaded) void tabs.load();
					}
					this.#joined = true;
				},
			},
		);
	}

	dispose(): void {
		this.#disposed = true;
		this.#off?.();
		this.#off = null;
		this.#offUser?.();
		this.#offUser = null;
		for (const off of this.#chatOffs.values()) off();
		this.#chatOffs.clear();
		for (const chat of this.#chats.values()) chat.dispose();
		for (const tabs of this.#tabs.values()) tabs.dispose();
		this.#chats.clear();
		this.#tabs.clear();
	}
}
