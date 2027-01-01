/**
 * The item conversation's systems (step W10): the people's conversation on the API and the workspace channel, and the
 * agent side over the chat registry (my chat of the item's box, live). The item's route page makes them and hands
 * them to `ItemConversation`; components never import this.
 */
import { activityText } from "@yard/shared/chat";
import type { ConversationDto, ConversationMessageDto } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { ChatRegistry, type ChatTabs } from "#lib/chat/chat.svelte.ts";
import type { ChatHost } from "#lib/chat/chat-model.ts";
import type { ChatController } from "#lib/chat/chat-controller.svelte.ts";
import { hub } from "#lib/realtime/hub.ts";
import { runCard } from "#lib/runs/run-card.ts";
import type { ItemAgentChat, ItemConversationDeps } from "./conversation.svelte.ts";

export function httpItemConversation(): ItemConversationDeps {
	return {
		open: async ({ itemId, containerId }) =>
			(containerId
				? await unwrap(api.GET("/v1/containers/{id}/conversation", { params: { path: { id: containerId } } }))
				: await unwrap(api.GET("/v1/items/{id}/conversation", { params: { path: { id: itemId } } }))) as ConversationDto,
		messages: async (id) => ((await unwrap(api.GET("/v1/conversations/{id}/messages", { params: { path: { id } } }))) as { messages: ConversationMessageDto[] }).messages,
		post: async (id, body) => (await unwrap(api.POST("/v1/conversations/{id}/messages", { params: { path: { id } }, body: { ...body, alsoInChannel: false } }))) as ConversationMessageDto,
		summaries: async (id) => await unwrap(api.GET("/v1/containers/{id}/summaries", { params: { path: { id } } })),
		follow(conv, onmessage, onready) {
			hub.start();
			return hub.subscribe(
				`ws:${conv.workspaceId}`,
				(event) => {
					if (event.name === "conversation.message" && (event.payload as ConversationMessageDto | null)?.conversationId === conv.id) onmessage(event.payload as ConversationMessageDto);
				},
				{ onReady: onready },
			);
		},
	};
}

/**
 * The agent side of an item's conversation: my chat in the item's box (or the one the room shows), read live through
 * a chat registry of the box's workspace. `open` once the box is known; `chat` is what the conversation reads.
 */
export class ItemAgentSide {
	#registry: ChatRegistry | null = null;
	#workspace: string | null = null;
	/** The box that is open, its tabs, and the opening of it. */
	#box: string | null = null;
	#tabs = $state.raw<ChatTabs | null>(null);
	#opening: Promise<void> = Promise.resolve();
	/** The chat shown, once read. */
	controller = $state.raw<ChatController | null>(null);
	/** `none`: no box is open, or it has no chat. */
	status = $state<"none" | "loading" | "ready" | "failed">("none");

	constructor(
		private readonly user: () => { id: string; name: string } | null,
		private readonly registryOf: (host: ChatHost) => ChatRegistry = (host) => new ChatRegistry(host),
	) {}

	/**
	 * Opens the chat of a box; settles once it is read, or could not be (`status`), and never rejects. The box that is
	 * open already stays as it is (one that failed is tried again); another one's chat goes at once.
	 */
	open(workspaceId: string, containerId: string): Promise<void> {
		const same = this.#box === containerId && this.#workspace === workspaceId;
		if (same && this.status !== "failed") return this.#opening;
		if (!same) this.controller = null;
		if (this.#workspace !== workspaceId) {
			this.#registry?.dispose();
			this.#registry = this.registryOf({ workspaceId: () => workspaceId, user: () => this.user() ?? { id: "", name: "" } });
			this.#workspace = workspaceId;
		}
		this.#box = containerId;
		this.status = "loading";
		const tabs = this.#registry!.tabs(containerId);
		this.#tabs = tabs;
		this.#opening = tabs.load().then(
			(ok) => (ok ? this.show() : this.#settle(tabs, "failed")),
			() => this.#settle(tabs, "failed"),
		);
		return this.#opening;
	}

	#settle(tabs: ChatTabs, status: "none" | "ready" | "failed"): void {
		if (this.#tabs === tabs) this.status = status;
	}

	/** The chat of the box to show, by id: mine, else the one the room shows. Changes when I start another there. */
	get chosen(): string | null {
		const tabs = this.#tabs;
		return tabs?.loaded ? (tabs.mineId ?? tabs.roomSelected) : null;
	}

	/** Shows the chosen chat once it is read; the one before stays until then. */
	async show(): Promise<void> {
		const tabs = this.#tabs;
		const registry = this.#registry;
		if (!tabs || !registry) return;
		const id = this.chosen;
		if (!id) {
			this.controller = null;
			return this.#settle(tabs, "none");
		}
		const controller = registry.controller(id, tabs.containerId);
		if (controller === this.controller && !controller.error) return this.#settle(tabs, "ready");
		const ok = (controller.loaded && !controller.error) || (await controller.load().catch(() => false));
		if (this.#tabs !== tabs || this.chosen !== id) return;
		this.controller = controller;
		this.#settle(tabs, ok ? "ready" : "failed");
	}

	/** No item with a box is open. */
	close(): void {
		this.#box = null;
		this.#tabs = null;
		this.#opening = Promise.resolve();
		this.controller = null;
		this.status = "none";
	}

	chat(): ItemAgentChat | null {
		const c = this.controller;
		if (!c) return null;
		const chatId = c.id;
		const step = c.live?.activity.findLast((entry) => !entry.parent);
		return {
			chatId,
			messages: c.messages.map((m) => ({ ...m, chatId: chatId ?? "" })),
			live: c.status === "running" && c.live ? { text: c.live.text, step: step ? activityText(step) : null, card: runCard({ activity: c.live.activity, subagents: c.live.subagents, live: true }) } : null,
			send: (text, attachments) => c.send(text, { attachments }),
		};
	}

	dispose(): void {
		this.close();
		this.#registry?.dispose();
		this.#registry = null;
		this.#workspace = null;
	}
}
