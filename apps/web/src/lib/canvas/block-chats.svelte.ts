/**
 * The chats of the blocks of one tab: a stat or a prototype is made by an agent that works in a chat of the block's
 * own. What a block draws of it is one line (`BlockChatState`): whether its agent works, and what it is doing now.
 * Read per tab (`GET /v1/workspaces/{ws}/block-chats?sheet=`) while the tab holds such a block, and kept live by
 * `block-chat.changed` on the workspace channel. That notice says how a block's agent stands but carries no text (the
 * tab may be restricted): the caption, title and questions are read again from the list, which only holds tabs this
 * person may open. "Open its log" shows the chat itself in the chat panel (`host.openBlockLog`).
 */
import { untrack } from "svelte";
import { SvelteMap } from "svelte/reactivity";
import { parseDocId, type Block } from "@yard/shared/canvas";
import type { components } from "@yard/shared/client";
import type { StatusTone } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import type { CanvasState } from "./canvas.svelte.ts";

export type BlockChatState = components["schemas"]["BlockChatState"];

/** The kinds of block an agent works on in a chat of the block's own. */
export const hasOwnChat = (block: Block): boolean => block.type === "stat" || block.type === "prototype";

export class BlockChats {
	/** By block id. */
	readonly states = new SvelteMap<string, BlockChatState>();
	/** The tab's block chats were read at least once. */
	loaded = $state(false);
	/** Blocks whose agent was just asked from this tab: working, until the server says how it went. */
	readonly #expected = new SvelteMap<string, number>();
	/** When a block was first seen working here (ms), for "Started 20 seconds ago". */
	readonly #since = new SvelteMap<string, number>();
	#off: (() => void) | null = null;
	#reading: ReturnType<typeof setTimeout> | null = null;
	readonly #stop: () => void;

	constructor(private readonly canvas: CanvasState) {
		this.#stop = $effect.root(() => {
			// Followed only while the tab holds a block with a chat of its own, and never on a project's canvas.
			$effect(() => {
				const wanted = !canvas.host.container && !!canvas.host.workspaceId && canvas.blocks.some(hasOwnChat);
				if (!wanted) return;
				untrack(() => this.#listen());
				return () => untrack(() => this.#unlisten());
			});
		});
	}

	/** The tab of this canvas, as the API names it: null is the first tab. */
	get sheetId(): string | null {
		return parseDocId(this.canvas.host.docId)?.sheet ?? null;
	}

	of(blockId: string): BlockChatState | undefined {
		return this.states.get(blockId);
	}

	/** The block's agent is at work (or was asked a moment ago from here). */
	working(blockId: string): boolean {
		return !!this.states.get(blockId)?.working || this.#expected.has(blockId);
	}

	/** What the agent is doing right now, in a few words; null when it does not say. */
	caption(blockId: string): string | null {
		return this.states.get(blockId)?.caption ?? null;
	}

	/**
	 * The agent asked something and waits for the answer: its questions, in words. Null when it does not wait. The
	 * answer is given in the block's chat ("Answer" opens it, with the form).
	 */
	asking(blockId: string): { questions: string[] } | null {
		if (this.working(blockId)) return null;
		const state = this.states.get(blockId);
		return state?.status === "awaiting_input" ? { questions: (state.questions ?? []).map((q) => q.question) } : null;
	}

	/** When this tab first saw the block working, as a time; undefined when it was working already. */
	since(blockId: string): number | undefined {
		return this.#since.get(blockId);
	}

	/**
	 * The state word of a block with a chat of its own, for a list row or an outline: "Working" while its agent
	 * works, "Needs you" when the agent asked a question, "Error" when its turn stopped with one. Undefined otherwise.
	 */
	blockState(blockId: string): { label: string; tone: StatusTone } | undefined {
		if (this.working(blockId)) return { label: "Working", tone: "info" };
		const state = this.states.get(blockId);
		if (state?.status === "awaiting_input") return { label: "Needs you", tone: "warn" };
		if (state?.status === "error") return { label: "Error", tone: "danger" };
		return undefined;
	}

	/** This tab just asked the block's agent: it shows as working until the server's first word about it. */
	expect(blockId: string): void {
		this.#expected.set(blockId, Date.now());
		if (!this.#since.has(blockId)) this.#since.set(blockId, Date.now());
	}

	/** The request that was expected to start the agent failed. */
	unexpect(blockId: string): void {
		this.#expected.delete(blockId);
		if (!this.states.get(blockId)?.working) this.#since.delete(blockId);
	}

	/** "Open its log": the block's chat, in the chat panel, titled with the block's name. */
	openLog(block: Block): void {
		const host = this.canvas.host;
		if (!host.openBlockLog) return host.toast("The log opens from the board.");
		host.openBlockLog(block.id, this.sheetId, this.canvas.titleOf(block) || (block.type === "stat" ? "Stat" : "Block"), block.type);
	}

	/** Stops the turn of the block's agent. */
	async stop(blockId: string): Promise<void> {
		const state = this.states.get(blockId);
		if (!state) return;
		try {
			await unwrap(api.POST("/v1/chats/{id}/cancel", { params: { path: { id: state.chatId } } }));
		} catch (err) {
			this.canvas.host.toast(`The agent could not be stopped: ${(err as Error).message}`, "error");
		}
	}

	async load(): Promise<void> {
		const ws = this.canvas.host.workspaceId;
		if (!ws) return;
		try {
			const { chats } = await unwrap(api.GET("/v1/workspaces/{ws}/block-chats", { params: { path: { ws }, query: { sheet: this.sheetId ?? "first" } } }));
			const seen = new Set<string>();
			for (const chat of chats) {
				seen.add(chat.blockId);
				this.#set(chat);
			}
			for (const id of [...this.states.keys()]) if (!seen.has(id)) this.states.delete(id);
		} catch {
			// The blocks then say nothing of their agents; the next change on the channel is still heard.
		} finally {
			this.loaded = true;
		}
	}

	#set(state: BlockChatState): void {
		const before = this.states.get(state.blockId);
		this.states.set(state.blockId, state);
		// The server has spoken: what this tab expected is no longer a guess.
		if (state.working || (before && before.working)) this.#expected.delete(state.blockId);
		if (state.working && !before?.working && !this.#since.has(state.blockId) && (before || this.loaded)) this.#since.set(state.blockId, Date.now());
		if (!state.working && !this.#expected.has(state.blockId)) this.#since.delete(state.blockId);
	}

	#listen(): void {
		if (this.#off) return;
		const ws = this.canvas.host.workspaceId;
		this.#off = hub.subscribe(
			`ws:${ws}`,
			(event) => {
				if (event.name !== "block-chat.changed") return;
				const payload = event.payload as BlockChatState & { closed?: boolean };
				if ((payload.sheetId ?? null) !== this.sheetId) return;
				if (payload.closed) {
					this.states.delete(payload.blockId);
					this.#expected.delete(payload.blockId);
					this.#since.delete(payload.blockId);
					return;
				}
				const { blockId, sheetId, chatId, status, working } = payload;
				const before = this.states.get(blockId);
				this.#set({ blockId, sheetId, chatId, title: before?.title ?? null, status, working, caption: before?.caption ?? null, questions: before?.questions ?? [] });
				this.#readSoon();
			},
			// On every (re)subscription: what was said meanwhile was not heard.
			{ onReady: () => void this.load() },
		);
	}

	/** The text of a change (what the agent does, what it asks) comes from the list: read once things settle. */
	#readSoon(): void {
		if (this.#reading) return;
		this.#reading = setTimeout(() => {
			this.#reading = null;
			void this.load();
		}, 250);
	}

	#unlisten(): void {
		this.#off?.();
		this.#off = null;
		if (this.#reading) clearTimeout(this.#reading);
		this.#reading = null;
	}

	destroy(): void {
		this.#stop();
		this.#unlisten();
	}
}
