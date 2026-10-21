/**
 * Which items of a workspace have a chat that waits for an answer, or one whose agent is at work: a doc, a prototype,
 * a canvas, an investigation. The sidebar marks their rows "Needs input", or with its spinner while they work, on every
 * page (the docs on screen also say it from their own page). It reads every chat of the workspace once (block chats included, which
 * the chat tabs leave out) and follows `chat.status` on the workspace channel after that.
 */
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";

type Summary = components["schemas"]["ChatSummary"];

/** The item kinds a chat can be about, as a row of the sidebar names them. */
export type AttentionKind = "doc" | "prototype" | "research" | "canvas";

/** The item a chat is about, or null for a workspace or project chat. */
export function attentionKey(chat: Pick<Summary, "scope" | "scopeId" | "docId" | "blockId" | "sheetId">): string | null {
	switch (chat.scope) {
		case "doc":
			return chat.scopeId ?? chat.docId ? `doc:${chat.scopeId ?? chat.docId}` : null;
		case "prototype":
			return chat.scopeId ?? chat.blockId ? `prototype:${chat.scopeId ?? chat.blockId}` : null;
		case "investigation":
			return chat.scopeId ?? chat.sheetId ? `research:${chat.scopeId ?? chat.sheetId}` : null;
		case "canvas":
			return chat.scopeId ?? chat.sheetId ? `canvas:${chat.scopeId ?? chat.sheetId}` : null;
		default:
			return null;
	}
}

export class ChatAttention {
	/** Chats that wait for an answer, by chat id, with the item each is about. */
	#waiting = $state.raw<ReadonlyMap<string, string>>(new Map());
	/** Chats whose turn runs, by chat id, with the item each is about. */
	#running = $state.raw<ReadonlyMap<string, string>>(new Map());
	#known = new Map<string, Summary>();
	#off: (() => void) | null = null;
	#loading = false;
	#disposed = false;

	constructor(private readonly workspaceId: () => string | null) {}

	/** The chat of this item waits for an answer. */
	needsInput(kind: AttentionKind, id: string): boolean {
		for (const key of this.#waiting.values()) if (key === `${kind}:${id}`) return true;
		return false;
	}

	/** The chat of this item runs a turn: its agent is at work. */
	working(kind: AttentionKind, id: string): boolean {
		for (const key of this.#running.values()) if (key === `${kind}:${id}`) return true;
		return false;
	}

	/** How many items wait, for a section's header. */
	get count(): number {
		return new Set(this.#waiting.values()).size;
	}

	/** Reads the chats and follows their status; safe to call again. */
	start(): void {
		if (this.#off || this.#disposed) return;
		const ws = this.workspaceId();
		if (!ws) return;
		void this.#load();
		this.#off = hub.subscribe(
			`ws:${ws}`,
			(event) => {
				if (!event.name.startsWith("chat.")) return;
				const p = event.payload as { chatId?: string; status?: Summary["status"] };
				if (event.name === "chat.closed" && p.chatId) return this.#set(p.chatId, null, null);
				if (event.name === "chat.created") return void this.#load();
				if (event.name !== "chat.status" || !p.chatId || !p.status) return;
				const known = this.#known.get(p.chatId);
				if (!known) return void this.#load();
				this.#known.set(p.chatId, { ...known, status: p.status });
				this.#set(p.chatId, p.status, attentionKey(known));
			},
			{ onReady: () => void this.#load() },
		);
	}

	async #load(): Promise<void> {
		const ws = this.workspaceId();
		if (!ws || this.#loading || this.#disposed) return;
		this.#loading = true;
		try {
			const { chats } = await unwrap(api.GET("/v1/workspaces/{ws}/chats", { params: { path: { ws }, query: {} } }));
			if (this.#disposed) return;
			this.#known = new Map(chats.map((chat) => [chat.id, chat]));
			const waiting = new Map<string, string>();
			const running = new Map<string, string>();
			for (const chat of chats) {
				const key = attentionKey(chat);
				if (key && chat.status === "awaiting_input") waiting.set(chat.id, key);
				if (key && chat.status === "running") running.set(chat.id, key);
			}
			this.#waiting = waiting;
			this.#running = running;
		} catch {
			// The rows just carry no mark until the next event.
		} finally {
			this.#loading = false;
		}
	}

	#set(chatId: string, status: Summary["status"] | null, key: string | null): void {
		this.#waiting = put(this.#waiting, chatId, status === "awaiting_input" ? key : null);
		this.#running = put(this.#running, chatId, status === "running" ? key : null);
	}

	dispose(): void {
		this.#disposed = true;
		this.#off?.();
		this.#off = null;
	}
}

/** `map` with the chat set to `key` (null: left out); the same map when nothing changes, so nothing redraws. */
function put(map: ReadonlyMap<string, string>, chatId: string, key: string | null): ReadonlyMap<string, string> {
	if ((map.get(chatId) ?? null) === key) return map;
	const next = new Map(map);
	if (key) next.set(chatId, key);
	else next.delete(chatId);
	return next;
}
