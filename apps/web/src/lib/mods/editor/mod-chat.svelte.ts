/**
 * The mod editor's chat with the agent (plan O33), in the new shell: the mod's project "Mod: <id>" (made by Make a mod,
 * or by the first question asked here), this person's chat in it, and the shared composer (`#lib/composer`). With no
 * project yet, the first message makes it and is sent with the handover (`changeModMessage`); after that what is typed
 * goes as it is. The chat itself is the app's `ChatController` (messages, the live turn, realtime on `chat:<id>`).
 */
import { api, unwrap } from "#lib/api.ts";
import { ChatController } from "#lib/chat/chat-controller.svelte.ts";
import type { ChatHost } from "#lib/chat/chat-model.ts";
import { appComposer } from "#lib/composer/composer-app.ts";
import { ComposerState } from "#lib/composer/composer.svelte.ts";
import { hub } from "#lib/realtime/hub.ts";
import { changeModMessage, modChatTitle } from "../make-mod.ts";

export interface ModChatOptions {
	workspaceId: string;
	modId: string;
	user: () => { id: string; name: string };
	toast: (text: string, tone?: "error") => void;
}

/** One line of the chat as the editor draws it. */
export interface ModChatLine {
	id: string;
	who: "me" | "agent" | "system";
	name: string;
	text: string;
}

export class ModChatState {
	/** The mod's project (its container), once found or made. */
	containerId = $state<string | null>(null);
	chat = $state.raw<ChatController | null>(null);
	loading = $state(true);
	error = $state<string | null>(null);
	readonly composer: ComposerState;
	readonly options: ModChatOptions;
	#off: (() => void) | null = null;

	constructor(options: ModChatOptions) {
		this.options = options;
		this.composer = new ComposerState(appComposer({ workspace: () => options.workspaceId, container: () => this.containerId }));
		this.composer.setKey(`mod-editor:${options.workspaceId}:${options.modId}`);
	}

	get #host(): ChatHost {
		return { workspaceId: () => this.options.workspaceId, user: () => this.options.user() };
	}

	/** The messages, oldest first, with the agent's reply as it is written. */
	get lines(): ModChatLine[] {
		const me = this.options.user().id;
		const out: ModChatLine[] = (this.chat?.messages ?? []).map((m) => ({ id: m.id, who: m.role === "agent" ? "agent" : m.role === "system" ? "system" : m.author?.id === me ? "me" : "agent", name: m.role === "agent" ? "Agent" : (m.author?.name ?? "Someone"), text: m.text }));
		for (const q of this.chat?.queue ?? []) out.push({ id: q.id, who: "me", name: q.author?.name ?? "You", text: q.text });
		const live = this.chat?.live;
		if (live?.text) out.push({ id: `live-${live.turnId}`, who: "agent", name: "Agent", text: live.text });
		return out;
	}

	get working(): boolean {
		return !!this.chat?.working;
	}

	/** Finds the mod's project (the newest named "Mod: <id>") and this person's chat in it. */
	async load(): Promise<void> {
		const ws = this.options.workspaceId;
		this.loading = true;
		this.error = null;
		try {
			const { containers } = await unwrap(api.GET("/v1/workspaces/{ws}/containers", { params: { path: { ws } } }));
			const project = [...containers].reverse().find((c) => c.title === modChatTitle(this.options.modId)) ?? null;
			if (project) await this.#open(project.id);
		} catch (err) {
			this.error = (err as Error).message || "The chat could not be read.";
		} finally {
			this.loading = false;
		}
	}

	async #open(containerId: string): Promise<boolean> {
		const ws = this.options.workspaceId;
		this.containerId = containerId;
		const mine = await unwrap(api.GET("/v1/workspaces/{ws}/chat", { params: { path: { ws }, query: { container: containerId } } }));
		if (!mine) return false;
		this.#off?.();
		this.chat?.dispose();
		const chat = new ChatController(this.#host, mine.id, containerId);
		chat.adopt(mine);
		this.chat = chat;
		this.#off = hub.subscribe(`chat:${mine.id}`, (event) => chat.event(event.name, event.payload));
		return true;
	}

	/** Sends `text` (the composer's, when none is given). With no project yet, it is made and asked with the handover. */
	async send(text?: string): Promise<boolean> {
		const body = (text ?? this.composer.value).trim();
		if (!body) return false;
		const fromComposer = text === undefined;
		this.composer.sending = true;
		try {
			if (!this.chat) {
				const made = await unwrap(
					api.POST("/v1/workspaces/{ws}/containers", {
						params: { path: { ws: this.options.workspaceId } },
						body: { title: modChatTitle(this.options.modId), instructions: "", start: false, flow: "direct", blockIds: [], repos: [], attachments: [] },
					}),
				);
				if (!(await this.#open(made.id)) || !this.chat) {
					this.options.toast("The project was made, but its chat could not be opened.", "error");
					return false;
				}
				const sent = await (this.chat as ChatController).send(changeModMessage(this.options.modId, body));
				if (sent && fromComposer) this.composer.clear();
				return sent;
			}
			const chat: ChatController = this.chat;
			const sent = await chat.send(body);
			if (!sent) this.options.toast(chat.problem?.message ?? "The agent could not be asked.", "error");
			else if (fromComposer) this.composer.clear();
			return sent;
		} catch (err) {
			this.options.toast((err as Error).message || "The agent could not be asked.", "error");
			return false;
		} finally {
			this.composer.sending = false;
		}
	}

	/** "Ask the agent about this file": the composer gets the question started. */
	about(path: string): void {
		this.composer.input(`About ${path} in the mod ${this.options.modId}: `);
	}

	destroy(): void {
		this.#off?.();
		this.#off = null;
		this.chat?.dispose();
		this.composer.saveDraft();
	}
}
